import type { Client } from '@colyseus/core';
import type { ChatMessageDTO, Faction } from '@inksnow/shared';
import type { PartyManager } from './partyManager.js';

export class ChatBus {
  private clients = new Map<string, Client>();

  registerClient(characterId: string, client: Client): void {
    this.clients.set(characterId, client);
  }

  unregisterClient(characterId: string, client?: Client): void {
    if (client && this.clients.get(characterId) !== client) {
      return;
    }
    this.clients.delete(characterId);
  }

  isOnline(characterId: string): boolean {
    return this.clients.has(characterId);
  }

  getOnlineCharacterIds(): Set<string> {
    return new Set(this.clients.keys());
  }

  sendToCharacter(characterId: string, type: string, payload: unknown): void {
    this.clients.get(characterId)?.send(type, payload);
  }

  sendWorld(params: {
    senderId: string;
    senderName: string;
    faction: Faction;
    content: string;
    shouldSkipRecipient?: (recipientCharId: string) => boolean;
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
    for (const [cid, c] of this.clients.entries()) {
      if (params.shouldSkipRecipient?.(cid)) continue;
      c.send('chat_message', { message: msg });
    }
    return msg;
  }

  sendGuild(params: {
    memberIds: string[];
    senderId: string;
    senderName: string;
    faction: Faction;
    content: string;
  }): ChatMessageDTO {
    const msg: ChatMessageDTO = {
      id: crypto.randomUUID(),
      channel: 'guild',
      senderId: params.senderId,
      senderName: params.senderName,
      faction: params.faction,
      content: params.content,
      timestamp: Date.now(),
    };
    for (const cid of params.memberIds) {
      this.clients.get(cid)?.send('chat_message', { message: msg });
    }
    return msg;
  }

  sendWhisper(params: {
    senderId: string;
    senderName: string;
    faction: Faction;
    recipientId: string;
    recipientName: string;
    content: string;
  }): { ok: boolean; message?: ChatMessageDTO; error?: string } {
    const recipientClient = this.clients.get(params.recipientId);
    if (!recipientClient) {
      return { ok: false, error: `「${params.recipientName}」当前不在线` };
    }
    const msg: ChatMessageDTO = {
      id: crypto.randomUUID(),
      channel: 'whisper',
      senderId: params.senderId,
      senderName: params.senderName,
      recipientId: params.recipientId,
      recipientName: params.recipientName,
      faction: params.faction,
      content: params.content,
      timestamp: Date.now(),
    };
    this.clients.get(params.senderId)?.send('chat_message', { message: msg });
    if (params.recipientId !== params.senderId) {
      recipientClient.send('chat_message', { message: msg });
    }
    return { ok: true, message: msg };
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
