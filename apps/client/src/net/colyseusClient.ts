import { Client, type Room } from 'colyseus.js';
import type {
  AnyQigongId,
  AnySkillId,
  AttackRequestMessage,
  AutoSettings,
  BatchSalvageMaxRarity,
  BlacklistEntryDTO,
  ChatMessageDTO,
  CloakDye,
  CombatEvent,
  EquipmentSlot,
  FriendEntryDTO,
  GuildInfoDTO,
  GuildRank,
  GuildSummaryDTO,
  HotbarConfig,
  LeaderboardCategory,
  LeaderboardSnapshotDTO,
  MailDTO,
  MapId,
  MoveInputMessage,
  NpcServiceType,
  ParagonAllocation,
  PartyStateDTO,
  PlayerInspectDTO,
  PlayerSelfSnapshot,
  StallSnapshotDTO,
  StallSummaryDTO,
} from '@inksnow/shared';

export interface ZoneStateLike {
  mapId: string;
  serverTime: number;
  players: Map<
    string,
    {
      id: string;
      name: string;
      sect: string;
      gender?: string;
      faction: string;
      jobTier: number;
      level: number;
      paragonLevel: number;
      x: number;
      z: number;
      yaw: number;
      hp: number;
      maxHp: number;
      mp?: number;
      maxMp?: number;
      pkMode: boolean;
      cloakId: string;
      cloakDye: string;
      hideCloak?: boolean;
      weaponItemId: string;
      weaponEnhance: number;
      armorEnhance?: number;
      isQinggong: boolean;
      isRage: boolean;
      isMeditating: boolean;
      isDancing?: boolean;
      partyId: string;
      activeTitle: string;
      stallTitle?: string;
    }
  >;
  monsters?: Map<
    string,
    {
      id: string;
      templateId: string;
      name: string;
      level: number;
      x: number;
      z: number;
      yaw: number;
      hp: number;
      maxHp: number;
      isBoss: boolean;
      isAggressive: boolean;
      state: string;
      targetId: string;
    }
  >;
  loots?: Map<
    string,
    {
      id: string;
      itemId: string;
      quantity: number;
      gold: number;
      rarity: string;
      x: number;
      z: number;
      isPublic: boolean;
      ownerIdsJson: string;
    }
  >;
}

export interface NpcDialoguePayload {
  npcId: string;
  name: string;
  title: string;
  greeting: string;
  services: NpcServiceType[];
}

export interface EnhanceResultPayload {
  itemUid: string;
  success: boolean;
  message: string;
  newLevel: number;
  blessing: number;
}

export interface PartyInvitePayload {
  partyId: string;
  inviterId: string;
  inviterName: string;
}

export interface JoinZoneCallbacks {
  onSelfSnapshot: (snapshot: PlayerSelfSnapshot) => void;
  onStateChange: (state: ZoneStateLike, sessionId: string) => void;
  onCombatEvents: (events: CombatEvent[]) => void;
  onSystemNotice: (notice: { level: 'info' | 'error'; message: string }) => void;
  onNpcDialogue: (dlg: NpcDialoguePayload) => void;
  onEnhanceResult: (res: EnhanceResultPayload) => void;
  onPartyUpdate: (party: PartyStateDTO | null) => void;
  onPartyInvite: (invite: PartyInvitePayload) => void;
  onChatMessage: (msg: ChatMessageDTO) => void;
  onStallData?: (stall: StallSnapshotDTO | null) => void;
  onStallList?: (stalls: StallSummaryDTO[]) => void;
  onPlayerInspect?: (profile: PlayerInspectDTO | null) => void;
  onSocialState?: (payload: {
    friends: FriendEntryDTO[];
    blacklist: BlacklistEntryDTO[];
  }) => void;
  onGuildState?: (guild: GuildInfoDTO | null) => void;
  onGuildList?: (guilds: GuildSummaryDTO[]) => void;
  onLeaderboardData?: (snapshot: LeaderboardSnapshotDTO) => void;
  onTitlesData?: (payload: { unlocked: string[]; activeTitle: string }) => void;
  onMailList?: (mails: MailDTO[]) => void;
  onMapTransfer: (payload: { mapId: MapId; x: number; z: number; paragonTier?: number }) => void;
  onDisconnected: (code: number, reason?: string) => void;
}

function resolveWsEndpoint(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export class ColyseusZoneClient {
  private readonly sdk = new Client(resolveWsEndpoint());
  private room: Room<ZoneStateLike> | null = null;
  private isSwitchingMap = false;
  private activeCallbacks: JoinZoneCallbacks | null = null;
  private inspectBoundRooms?: WeakSet<Room<ZoneStateLike>>;

  get currentRoom(): Room<ZoneStateLike> | null {
    return this.room;
  }

  syncCallbacks(callbacks: JoinZoneCallbacks): void {
    this.activeCallbacks = callbacks;
    if (this.room) {
      this.ensurePlayerInspectListener(this.room);
    }
  }

  private ensurePlayerInspectListener(room: Room<ZoneStateLike>): void {
    this.inspectBoundRooms ??= new WeakSet();
    if (this.inspectBoundRooms.has(room)) return;
    this.inspectBoundRooms.add(room);
    room.onMessage('player_inspect', (payload: { profile: PlayerInspectDTO | null }) => {
      this.activeCallbacks?.onPlayerInspect?.(payload?.profile ?? null);
    });
  }

  async joinZone(params: {
    token: string;
    characterId: string;
    mapId: MapId;
    paragonTier?: number;
  } & JoinZoneCallbacks): Promise<Room<ZoneStateLike>> {
    this.isSwitchingMap = true;
    await this.leave();
    this.isSwitchingMap = false;

    this.activeCallbacks = params;

    const joinOpts: { token: string; characterId: string; mapId: MapId; paragonTier?: number } = {
      token: params.token,
      characterId: params.characterId,
      mapId: params.mapId,
    };
    if (params.mapId === 'paragon_realm' && params.paragonTier) {
      joinOpts.paragonTier = params.paragonTier;
    }

    const room = await this.sdk.joinOrCreate<ZoneStateLike>('zone', joinOpts);
    this.room = room;

    room.onMessage('player_self', (snapshot: PlayerSelfSnapshot) => {
      this.activeCallbacks?.onSelfSnapshot(snapshot);
    });
    room.onMessage('combat_events', (payload: { events: CombatEvent[] }) => {
      if (payload?.events) this.activeCallbacks?.onCombatEvents(payload.events);
    });
    room.onMessage(
      'system_notice',
      (payload: { level: 'info' | 'error'; message: string }) => {
        if (payload?.message) this.activeCallbacks?.onSystemNotice(payload);
      },
    );
    room.onMessage('npc_dialogue', (dlg: NpcDialoguePayload) => {
      this.activeCallbacks?.onNpcDialogue(dlg);
    });
    room.onMessage('enhance_result', (res: EnhanceResultPayload) => {
      this.activeCallbacks?.onEnhanceResult(res);
    });
    room.onMessage('party_update', (payload: { party: PartyStateDTO | null }) => {
      this.activeCallbacks?.onPartyUpdate(payload?.party ?? null);
    });
    room.onMessage('party_invite', (invite: PartyInvitePayload) => {
      this.activeCallbacks?.onPartyInvite(invite);
    });
    room.onMessage('chat_message', (payload: { message: ChatMessageDTO }) => {
      if (payload?.message) this.activeCallbacks?.onChatMessage(payload.message);
    });
    room.onMessage('stall_data', (payload: { stall: StallSnapshotDTO | null }) => {
      this.activeCallbacks?.onStallData?.(payload?.stall ?? null);
    });
    room.onMessage('stall_list', (payload: { stalls: StallSummaryDTO[] }) => {
      this.activeCallbacks?.onStallList?.(payload?.stalls ?? []);
    });
    this.ensurePlayerInspectListener(room);
    room.onMessage(
      'social_state',
      (payload: { friends: FriendEntryDTO[]; blacklist: BlacklistEntryDTO[] }) => {
        this.activeCallbacks?.onSocialState?.(payload ?? { friends: [], blacklist: [] });
      },
    );
    room.onMessage('guild_state', (payload: { guild: GuildInfoDTO | null }) => {
      this.activeCallbacks?.onGuildState?.(payload?.guild ?? null);
    });
    room.onMessage('guild_list_data', (payload: { guilds: GuildSummaryDTO[] }) => {
      this.activeCallbacks?.onGuildList?.(payload?.guilds ?? []);
    });
    room.onMessage('leaderboard_data', (payload: LeaderboardSnapshotDTO) => {
      if (payload?.category) this.activeCallbacks?.onLeaderboardData?.(payload);
    });
    room.onMessage(
      'titles_data',
      (payload: { unlocked: string[]; activeTitle: string }) => {
        this.activeCallbacks?.onTitlesData?.(payload ?? { unlocked: [], activeTitle: '' });
      },
    );
    room.onMessage('mail_list_data', (payload: { mails: MailDTO[] }) => {
      this.activeCallbacks?.onMailList?.(payload?.mails ?? []);
    });
    room.onMessage(
      'map_transfer',
      (payload: { mapId: MapId; x: number; z: number; paragonTier?: number }) => {
        this.activeCallbacks?.onMapTransfer(payload);
      },
    );

    room.onStateChange((state) => {
      this.activeCallbacks?.onStateChange(state, room.sessionId);
    });

    room.onLeave((code) => {
      if (this.room === room) {
        this.room = null;
      }
      if (!this.isSwitchingMap) {
        this.activeCallbacks?.onDisconnected(code);
      }
    });

    room.send('client_ready', {});
    return room;
  }

  sendMoveInput(input: MoveInputMessage): void {
    this.room?.send('move_input', input);
  }
  sendAttack(req: AttackRequestMessage): void {
    this.room?.send('attack', req);
  }
  sendToggleQinggong(skillId?: AnySkillId): void {
    this.room?.send('toggle_skill', skillId ? { skillId } : {});
  }
  sendActivateRage(): void {
    this.room?.send('activate_rage', {});
  }
  sendToggleMeditate(): void {
    this.room?.send('meditate', {});
  }
  sendToggleDance(): void {
    this.room?.send('dance', {});
  }
  sendNpcInteract(npcId: string): void {
    this.room?.send('npc_interact', { npcId });
  }
  sendAcceptQuest(questId: string): void {
    this.room?.send('accept_quest', { questId });
  }
  sendCompleteQuest(questId: string, npcId: string): void {
    this.room?.send('complete_quest', { questId, npcId });
  }
  sendChooseFaction(faction: 'righteous' | 'evil'): void {
    this.room?.send('choose_faction', { faction });
  }
  sendUpgradeQigong(qigongId: AnyQigongId): void {
    this.room?.send('upgrade_qigong', { qigongId });
  }
  sendResetQigong(): void {
    this.room?.send('reset_qigong', {});
  }
  sendAllocateParagon(stat: keyof ParagonAllocation, points = 1): void {
    this.room?.send('allocate_paragon', { stat, points });
  }
  sendResetParagon(): void {
    this.room?.send('reset_paragon', {});
  }
  sendEnhance(params: {
    itemUid: string;
    useProtectCharm?: boolean;
    luckCharmItemId?: 'luck_charm_small' | 'luck_charm_mid' | 'luck_charm_large' | null;
  }): void {
    this.room?.send('enhance', params);
  }
  sendInherit(sourceUid: string, targetUid: string): void {
    this.room?.send('inherit', { sourceUid, targetUid });
  }
  sendSalvage(itemUid: string): void {
    this.room?.send('salvage', { itemUid });
  }
  sendBatchSalvage(maxRarity: BatchSalvageMaxRarity = 'rare', otherSectOnly = false): void {
    this.room?.send('batch_salvage', { maxRarity, otherSectOnly });
  }
  sendCraftStone(count = 1): void {
    this.room?.send('craft_stone', { count });
  }
  sendRerollAffix(itemUid: string, slotIndex: number): void {
    this.room?.send('reroll_affix', { itemUid, slotIndex });
  }
  sendBuyItem(npcId: string, itemId: string, quantity = 1): void {
    this.room?.send('buy_item', { npcId, itemId, quantity });
  }
  sendSellItem(itemUid: string, quantity?: number): void {
    this.room?.send('sell_item', { itemUid, quantity });
  }
  sendSellJunkItems(): void {
    this.room?.send('sell_junk_items', {});
  }
  sendToggleItemLock(itemUid: string, locked?: boolean): void {
    this.room?.send('toggle_item_lock', { itemUid, locked });
  }
  sendEquipItem(itemUid: string): void {
    this.room?.send('equip_item', { itemUid });
  }
  sendUnequipSlot(slot: EquipmentSlot): void {
    this.room?.send('unequip_slot', { slot });
  }
  sendUseItem(itemId: string): void {
    this.room?.send('use_item', { itemId });
  }
  sendCastRecall(): void {
    this.room?.send('cast_recall', {});
  }
  sendDyeCloak(dye: CloakDye): void {
    this.room?.send('dye_cloak', { dye });
  }
  sendSetHideCloak(hide: boolean): void {
    this.room?.send('set_hide_cloak', { hide });
  }
  sendHealAtNpc(npcId: string): void {
    this.room?.send('heal_at_npc', { npcId });
  }
  sendSwitchMap(targetMapId: MapId, paragonTier?: number): void {
    this.room?.send('switch_map', {
      targetMapId,
      ...(paragonTier ? { paragonTier } : {}),
    });
  }
  sendRespawn(): void {
    this.room?.send('respawn', {});
  }
  sendPickupLoot(lootId?: string): void {
    this.room?.send('pickup_loot', lootId ? { lootId } : {});
  }
  sendUpdateAutoSettings(patch: Partial<AutoSettings>): void {
    this.room?.send('update_auto_settings', patch);
  }
  sendUpdateHotbar(patch: Partial<HotbarConfig>): void {
    this.room?.send('update_hotbar', patch);
  }
  sendChat(channel: 'world' | 'party' | 'guild', content: string): void {
    this.room?.send('chat', { channel, content });
  }
  sendSocialSync(): void {
    this.room?.send('social_sync', {});
  }
  sendFriendAdd(targetName: string): void {
    this.room?.send('friend_add', { targetName });
  }
  sendFriendRemove(characterId: string): void {
    this.room?.send('friend_remove', { characterId });
  }
  sendBlacklistAdd(targetName: string): void {
    this.room?.send('blacklist_add', { targetName });
  }
  sendBlacklistRemove(characterId: string): void {
    this.room?.send('blacklist_remove', { characterId });
  }
  sendWhisper(targetName: string, content: string): void {
    this.room?.send('whisper_send', { targetName, content });
  }
  sendGuildList(): void {
    this.room?.send('guild_list', {});
  }
  sendGuildCreate(name: string): void {
    this.room?.send('guild_create', { name });
  }
  sendGuildJoin(guildId: string): void {
    this.room?.send('guild_join', { guildId });
  }
  sendGuildLeave(): void {
    this.room?.send('guild_leave', {});
  }
  sendGuildKick(characterId: string): void {
    this.room?.send('guild_kick', { characterId });
  }
  sendGuildRank(characterId: string, rank: GuildRank): void {
    this.room?.send('guild_rank', { characterId, rank });
  }
  sendGuildNotice(notice: string): void {
    this.room?.send('guild_notice', { notice });
  }
  sendGuildCheckin(): void {
    this.room?.send('guild_checkin', {});
  }
  sendGetLeaderboard(category: LeaderboardCategory, forceRefresh = false): void {
    this.room?.send('leaderboard_get', { category, forceRefresh });
  }
  sendTitleList(): void {
    this.room?.send('title_list', {});
  }
  sendEquipTitle(title: string): void {
    this.room?.send('title_equip', { title });
  }
  sendMailList(): void {
    this.room?.send('mail_list', {});
  }
  sendClaimMail(mailId: string): void {
    this.room?.send('mail_claim', { mailId });
  }
  sendDeleteMail(mailId: string): void {
    this.room?.send('mail_delete', { mailId });
  }
  sendTogglePk(enable: boolean): void {
    this.room?.send('toggle_pk', { enable });
  }
  sendPartyCreate(): void {
    this.room?.send('party_create', {});
  }
  sendPartyInvite(target: string): void {
    this.room?.send('party_invite', { target });
  }
  sendPartyAccept(partyId?: string): void {
    this.room?.send('party_accept', { partyId });
  }
  sendPartyDecline(): void {
    this.room?.send('party_decline', {});
  }
  sendPartyLeave(): void {
    this.room?.send('party_leave', {});
  }
  sendPartyKick(characterId: string): void {
    this.room?.send('party_kick', { characterId });
  }
  sendPartyTransfer(characterId: string): void {
    this.room?.send('party_transfer', { characterId });
  }
  sendStallOpen(title?: string): void {
    this.room?.send('stall_open', { title });
  }
  sendStallClose(): void {
    this.room?.send('stall_close', {});
  }
  sendStallAddItem(itemUid: string, price: number, quantity?: number): void {
    this.room?.send('stall_add_item', { itemUid, price, quantity });
  }
  sendStallRemoveItem(slotIndex: number): void {
    this.room?.send('stall_remove_item', { slotIndex });
  }
  sendStallInspect(ownerCharacterId: string): void {
    this.room?.send('stall_inspect', { ownerCharacterId });
  }
  sendStallBuy(ownerCharacterId: string, slotIndex: number): void {
    this.room?.send('stall_buy', { ownerCharacterId, slotIndex });
  }
  sendStallList(): void {
    this.room?.send('stall_list', {});
  }
  sendInspectPlayer(characterId: string): void {
    this.room?.send('inspect_player', { characterId });
  }

  async leave(): Promise<void> {
    if (this.room) {
      const target = this.room;
      this.room = null;
      await target.leave(true);
    }
  }
}

const ZONE_CLIENT_GLOBAL_KEY = Symbol.for('inksnow.zoneClient');

function getOrCreateZoneClient(): ColyseusZoneClient {
  const scope = globalThis as Record<PropertyKey, unknown>;
  const existing = scope[ZONE_CLIENT_GLOBAL_KEY] as ColyseusZoneClient | undefined;
  if (existing) {
    Object.setPrototypeOf(existing, ColyseusZoneClient.prototype);
    return existing;
  }
  const created = new ColyseusZoneClient();
  scope[ZONE_CLIENT_GLOBAL_KEY] = created;
  return created;
}

export const zoneClient: ColyseusZoneClient = getOrCreateZoneClient();
