import type { Client } from '@colyseus/core';
import type { ChatMessageDTO, Faction } from '@inksnow/shared';
import type { PartyManager } from './partyManager.js';

export class ChatBus {
  private clients = new Map<string, Client>();

  registerClient(characterId: string, client: Client): void {
    this.clients.set(characterId, client);
  }

  unregisterClient(characterId: string): void {
    this.clients.delete(characterId);
  }

  sendWorld(params: {
    senderId: string;
    senderName: string;
    faction: Faction;
    content: string;
  }): ChatMessageDTO {
    const msg: ChatMessageDTO = {
      id: crypto.randomUUID(),
      channel: 'world',
      senderId: params.senderId,
      senderName: params.senderName,
      faction: params.faction,
      content: params.content,
      timestamp: Date.now(),
    };
    for (const c of this.clients.values()) {
      c.send('chat_message', { message: msg });
    }
    return msg;
  }

  sendParty(params: {
    parties: PartyManager;
    partyId: string | null;
    senderId: string;
    senderName: string;
    faction: Faction;
    content: string;
  }): { ok: boolean; message?: ChatMessageDTO; error?: string } {
    if (!params.partyId) {
      return { ok: false, error: '当前未加入任何队伍，无法发送队伍频道消息' };
    }
    const msg: ChatMessageDTO = {
      id: crypto.randomUUID(),
      channel: 'party',
      senderId: params.senderId,
      senderName: params.senderName,
      faction: params.faction,
      content: params.content,
      timestamp: Date.now(),
    };
    const memberIds = params.parties.getOnlineMemberCharacterIds(params.partyId);
    for (const cid of memberIds) {
      this.clients.get(cid)?.send('chat_message', { message: msg });
    }
    return { ok: true, message: msg };
  }

  sendSystemGlobal(content: string): ChatMessageDTO {
    const msg: ChatMessageDTO = {
      id: crypto.randomUUID(),
      channel: 'system',
      senderId: 'system',
      senderName: '江湖传闻',
      content,
      timestamp: Date.now(),
    };
    for (const c of this.clients.values()) {
      c.send('chat_message', { message: msg });
    }
    return msg;
  }
}
