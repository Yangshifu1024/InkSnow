import type { Client } from '@colyseus/core';
import {
  MAX_PARTY_SIZE,
  type Faction,
  type MapId,
  type PartyMemberDTO,
  type PartyStateDTO,
  type SectId,
} from '@inksnow/shared';

interface PartyMemberRecord extends PartyMemberDTO {
  client?: Client;
}

interface PartyRecord {
  id: string;
  leaderId: string;
  members: Map<string, PartyMemberRecord>;
}

interface OnlineHandle {
  characterId: string;
  name: string;
  sect?: SectId;
  level: number;
  paragonLevel: number;
  faction: Faction;
  mapId: MapId;
  hp: number;
  maxHp: number;
  mp?: number;
  maxMp?: number;
  x?: number;
  z?: number;
  client: Client;
  onPartyChanged?: (partyId: string | null) => void;
}

export class PartyManager {
  private parties = new Map<string, PartyRecord>();
  private characterToParty = new Map<string, string>();
  private online = new Map<string, OnlineHandle>();
  private pendingInvites = new Map<string, { partyId: string; inviterName: string; expiresAt: number }>();
  private dirtyParties = new Set<string>();
  private lastBroadcastAt = new Map<string, number>();

  registerOnlinePlayer(handle: OnlineHandle): void {
    this.online.set(handle.characterId, handle);
    const partyId = this.characterToParty.get(handle.characterId);
    if (partyId) {
      const party = this.parties.get(partyId);
      const member = party?.members.get(handle.characterId);
      if (party && member) {
        member.online = true;
        member.client = handle.client;
        member.sect = handle.sect;
        member.level = handle.level;
        member.paragonLevel = handle.paragonLevel;
        member.faction = handle.faction;
        member.mapId = handle.mapId;
        member.hp = handle.hp;
        member.maxHp = handle.maxHp;
        member.mp = handle.mp;
        member.maxMp = handle.maxMp;
        member.x = handle.x;
        member.z = handle.z;
        handle.onPartyChanged?.(partyId);
        this.broadcastPartyUpdate(party);
      } else {
        this.characterToParty.delete(handle.characterId);
        handle.onPartyChanged?.(null);
      }
    } else {
      handle.onPartyChanged?.(null);
    }
  }

  unregisterOnlinePlayer(characterId: string, client?: Client): void {
    if (client) {
      const current = this.online.get(characterId);
      if (current && current.client !== client) {
        return;
      }
    }
    const partyId = this.characterToParty.get(characterId);
    this.online.delete(characterId);
    if (!partyId) return;
    const party = this.parties.get(partyId);
    if (!party) return;
    const member = party.members.get(characterId);
    if (member && (!client || member.client === client)) {
      member.online = false;
      member.client = undefined;
      this.broadcastPartyUpdate(party);
    }
  }

  updateMemberStats(
    characterId: string,
    patch: Partial<
      Pick<
        PartyMemberDTO,
        | 'sect'
        | 'level'
        | 'paragonLevel'
        | 'faction'
        | 'mapId'
        | 'hp'
        | 'maxHp'
        | 'mp'
        | 'maxMp'
        | 'x'
        | 'z'
      >
    >,
  ): void {
    const h = this.online.get(characterId);
    if (h) Object.assign(h, patch);
    const partyId = this.characterToParty.get(characterId);
    if (!partyId) return;
    const party = this.parties.get(partyId);
    const member = party?.members.get(characterId);
    if (!party || !member) return;
    const changed =
      (patch.sect !== undefined && patch.sect !== member.sect) ||
      (patch.level !== undefined && patch.level !== member.level) ||
      (patch.paragonLevel !== undefined && patch.paragonLevel !== member.paragonLevel) ||
      (patch.faction !== undefined && patch.faction !== member.faction) ||
      (patch.mapId !== undefined && patch.mapId !== member.mapId) ||
      (patch.hp !== undefined && patch.hp !== member.hp) ||
      (patch.maxHp !== undefined && patch.maxHp !== member.maxHp) ||
      (patch.mp !== undefined && patch.mp !== member.mp) ||
      (patch.maxMp !== undefined && patch.maxMp !== member.maxMp) ||
      (patch.x !== undefined && Math.abs(patch.x - (member.x ?? patch.x + 1)) >= 0.5) ||
      (patch.z !== undefined && Math.abs(patch.z - (member.z ?? patch.z + 1)) >= 0.5);
    Object.assign(member, patch);
    if (changed) {
      this.dirtyParties.add(partyId);
    }
  }

  flushDirtyPartyBroadcasts(now = Date.now(), minIntervalMs = 1000): void {
    for (const partyId of Array.from(this.dirtyParties)) {
      const party = this.parties.get(partyId);
      if (!party) {
        this.dirtyParties.delete(partyId);
        this.lastBroadcastAt.delete(partyId);
        continue;
      }
      const last = this.lastBroadcastAt.get(partyId) ?? 0;
      if (now - last >= minIntervalMs) {
        this.broadcastPartyUpdate(party, now);
      }
    }
  }

  getPartyId(characterId: string): string | null {
    return this.characterToParty.get(characterId) ?? null;
  }

  getPartyDTOForCharacter(characterId: string): PartyStateDTO | null {
    const pid = this.characterToParty.get(characterId);
    if (!pid) return null;
    const party = this.parties.get(pid);
    return party ? this.toPartyDTO(party) : null;
  }

  getOnlineMemberCharacterIds(partyId: string): string[] {
    const party = this.parties.get(partyId);
    if (!party) return [];
    const ids: string[] = [];
    for (const m of party.members.values()) {
      if (m.online) ids.push(m.characterId);
    }
    return ids;
  }

  createParty(leaderCharId: string): { ok: boolean; message: string; party?: PartyStateDTO } {
    if (this.characterToParty.has(leaderCharId)) {
      return { ok: false, message: '您已在队伍中，请先离队' };
    }
    const handle = this.online.get(leaderCharId);
    if (!handle) {
      return { ok: false, message: '角色不在线' };
    }

    const partyId = `party_${crypto.randomUUID()}`;
    const party: PartyRecord = {
      id: partyId,
      leaderId: leaderCharId,
      members: new Map([
        [
          leaderCharId,
          {
            characterId: handle.characterId,
            name: handle.name,
            sect: handle.sect,
            level: handle.level,
            paragonLevel: handle.paragonLevel,
            faction: handle.faction,
            mapId: handle.mapId,
            hp: handle.hp,
            maxHp: handle.maxHp,
            mp: handle.mp,
            maxMp: handle.maxMp,
            x: handle.x,
            z: handle.z,
            isLeader: true,
            online: true,
            client: handle.client,
          },
        ],
      ]),
    };

    this.parties.set(partyId, party);
    this.characterToParty.set(leaderCharId, partyId);
    handle.onPartyChanged?.(partyId);
    this.broadcastPartyUpdate(party);
    return { ok: true, message: '已创建江湖小队', party: this.toPartyDTO(party) };
  }

  invitePlayer(
    inviterCharId: string,
    targetNameOrId: string,
  ): { ok: boolean; message: string } {
    let partyId = this.characterToParty.get(inviterCharId);
    if (!partyId) {
      const created = this.createParty(inviterCharId);
      if (!created.ok || !created.party) return { ok: false, message: created.message };
      partyId = created.party.id;
    }

    const party = this.parties.get(partyId);
    if (!party) return { ok: false, message: '队伍不存在' };
    if (party.leaderId !== inviterCharId) {
      return { ok: false, message: '仅队长可以发出组队邀请' };
    }
    if (party.members.size >= MAX_PARTY_SIZE) {
      return { ok: false, message: `队伍人数已达上限（${MAX_PARTY_SIZE} 人）` };
    }

    const target = this.findOnlineByNameOrId(targetNameOrId);
    if (!target) {
      return { ok: false, message: `未找到在线侠客「${targetNameOrId}」` };
    }
    if (target.characterId === inviterCharId) {
      return { ok: false, message: '不能邀请自己' };
    }
    if (this.characterToParty.has(target.characterId)) {
      return { ok: false, message: `「${target.name}」已有队伍` };
    }

    const inviter = this.online.get(inviterCharId);
    this.pendingInvites.set(target.characterId, {
      partyId,
      inviterName: inviter?.name ?? '侠客',
      expiresAt: Date.now() + 30_000,
    });
    target.client.send('party_invite', {
      partyId,
      inviterId: inviterCharId,
      inviterName: inviter?.name ?? '侠客',
    });
    return { ok: true, message: `已向「${target.name}」发送组队邀请` };
  }

  acceptInvite(characterId: string, partyId?: string): { ok: boolean; message: string } {
    if (this.characterToParty.has(characterId)) {
      return { ok: false, message: '您已在队伍中，无法加入其他队伍' };
    }
    const invite = this.pendingInvites.get(characterId);
    const targetPartyId = partyId ?? invite?.partyId;
    if (!targetPartyId || (invite && Date.now() > invite.expiresAt)) {
      this.pendingInvites.delete(characterId);
      return { ok: false, message: '组队邀请已失效' };
    }
    const party = this.parties.get(targetPartyId);
    if (!party) {
      this.pendingInvites.delete(characterId);
      return { ok: false, message: '队伍已解散' };
    }
    if (party.members.size >= MAX_PARTY_SIZE) {
      return { ok: false, message: '对方队伍已满员' };
    }
    const handle = this.online.get(characterId);
    if (!handle) {
      return { ok: false, message: '角色不在线' };
    }

    this.pendingInvites.delete(characterId);
    party.members.set(characterId, {
      characterId: handle.characterId,
      name: handle.name,
      sect: handle.sect,
      level: handle.level,
      paragonLevel: handle.paragonLevel,
      faction: handle.faction,
      mapId: handle.mapId,
      hp: handle.hp,
      maxHp: handle.maxHp,
      mp: handle.mp,
      maxMp: handle.maxMp,
      x: handle.x,
      z: handle.z,
      isLeader: false,
      online: true,
      client: handle.client,
    });
    this.characterToParty.set(characterId, party.id);
    handle.onPartyChanged?.(party.id);
    this.broadcastPartyUpdate(party);
    return { ok: true, message: '已加入队伍，同图 80m 内同享经验池加成' };
  }

  declineInvite(characterId: string): { ok: boolean; message: string } {
    this.pendingInvites.delete(characterId);
    return { ok: true, message: '已婉拒组队邀请' };
  }

  leaveParty(characterId: string): { ok: boolean; message: string } {
    const partyId = this.characterToParty.get(characterId);
    if (!partyId) return { ok: false, message: '您当前未在队伍中' };
    const party = this.parties.get(partyId);
    if (!party) {
      this.characterToParty.delete(characterId);
      return { ok: true, message: '已离开队伍' };
    }

    party.members.delete(characterId);
    this.characterToParty.delete(characterId);
    const leavingHandle = this.online.get(characterId);
    leavingHandle?.onPartyChanged?.(null);
    leavingHandle?.client.send('party_update', { party: null });

    if (party.members.size === 0) {
      this.parties.delete(party.id);
      this.dirtyParties.delete(party.id);
      this.lastBroadcastAt.delete(party.id);
      return { ok: true, message: '已离开队伍（队伍已解散）' };
    }

    if (party.leaderId === characterId) {
      const nextLeader =
        Array.from(party.members.values()).find((m) => m.online) ??
        Array.from(party.members.values())[0];
      party.leaderId = nextLeader.characterId;
      for (const m of party.members.values()) {
        m.isLeader = m.characterId === party.leaderId;
      }
    }
    this.broadcastPartyUpdate(party);
    return { ok: true, message: '已离开队伍' };
  }

  kickMember(leaderCharId: string, targetCharId: string): { ok: boolean; message: string } {
    const partyId = this.characterToParty.get(leaderCharId);
    if (!partyId) return { ok: false, message: '您不在队伍中' };
    const party = this.parties.get(partyId);
    if (!party || party.leaderId !== leaderCharId) {
      return { ok: false, message: '仅队长可执行请离操作' };
    }
    if (targetCharId === leaderCharId) {
      return { ok: false, message: '不能请离自己，请使用退出队伍' };
    }
    if (!party.members.has(targetCharId)) {
      return { ok: false, message: '目标不在本队中' };
    }

    const removedName = party.members.get(targetCharId)?.name ?? '';
    party.members.delete(targetCharId);
    this.characterToParty.delete(targetCharId);
    const targetHandle = this.online.get(targetCharId);
    targetHandle?.onPartyChanged?.(null);
    targetHandle?.client.send('party_update', { party: null });
    this.broadcastPartyUpdate(party);
    return { ok: true, message: `已将「${removedName}」请离队伍` };
  }

  transferLeader(leaderCharId: string, targetCharId: string): { ok: boolean; message: string } {
    const partyId = this.characterToParty.get(leaderCharId);
    if (!partyId) return { ok: false, message: '您不在队伍中' };
    const party = this.parties.get(partyId);
    if (!party || party.leaderId !== leaderCharId) {
      return { ok: false, message: '仅队长可移交队长' };
    }
    const next = party.members.get(targetCharId);
    if (!next) return { ok: false, message: '目标成员不在队中' };
    party.leaderId = targetCharId;
    for (const m of party.members.values()) {
      m.isLeader = m.characterId === targetCharId;
    }
    this.broadcastPartyUpdate(party);
    return { ok: true, message: `已将队长移交予「${next.name}」` };
  }

  toPartyDTO(party: PartyRecord): PartyStateDTO {
    return {
      id: party.id,
      leaderId: party.leaderId,
      members: Array.from(party.members.values()).map((m) => ({
        characterId: m.characterId,
        name: m.name,
        sect: m.sect,
        level: m.level,
        paragonLevel: m.paragonLevel,
        faction: m.faction,
        mapId: m.mapId,
        hp: m.hp,
        maxHp: m.maxHp,
        mp: m.mp,
        maxMp: m.maxMp,
        x: m.x,
        z: m.z,
        isLeader: m.isLeader,
        online: m.online,
      })),
    };
  }

  private findOnlineByNameOrId(nameOrId: string): OnlineHandle | undefined {
    const direct = this.online.get(nameOrId);
    if (direct) return direct;
    for (const h of this.online.values()) {
      if (h.name === nameOrId) return h;
    }
    return undefined;
  }

  private broadcastPartyUpdate(party: PartyRecord, now = Date.now()): void {
    this.dirtyParties.delete(party.id);
    this.lastBroadcastAt.set(party.id, now);
    const dto = this.toPartyDTO(party);
    for (const m of party.members.values()) {
      m.client?.send('party_update', { party: dto });
    }
  }
}
