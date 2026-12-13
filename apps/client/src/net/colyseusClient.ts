import { Client, type Room } from 'colyseus.js';
import type { MapId, MoveInputMessage, PlayerSelfSnapshot } from '@inksnow/shared';

export interface ZoneStateLike {
  mapId: string;
  serverTime: number;
  players: Map<
    string,
    {
      id: string;
      name: string;
      sect: string;
      faction: string;
      jobTier: number;
      level: number;
      paragonLevel: number;
      x: number;
      z: number;
      yaw: number;
      hp: number;
      maxHp: number;
      pkMode: boolean;
      cloakId: string;
      cloakDye: string;
      weaponItemId: string;
      weaponEnhance: number;
      isQinggong: boolean;
      isRage: boolean;
      isMeditating: boolean;
      partyId: string;
      activeTitle: string;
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

function resolveWsEndpoint(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}`;
}

export class ColyseusZoneClient {
  private readonly sdk = new Client(resolveWsEndpoint());
  private room: Room<ZoneStateLike> | null = null;

  get currentRoom(): Room<ZoneStateLike> | null {
    return this.room;
  }

  async joinZone(params: {
    token: string;
    characterId: string;
    mapId: MapId;
    onSelfSnapshot: (snapshot: PlayerSelfSnapshot) => void;
    onStateChange: (state: ZoneStateLike, sessionId: string) => void;
    onDisconnected: (code: number, reason?: string) => void;
  }): Promise<Room<ZoneStateLike>> {
    await this.leave();

    const room = await this.sdk.joinOrCreate<ZoneStateLike>('zone', {
      token: params.token,
      characterId: params.characterId,
      mapId: params.mapId,
    });
    this.room = room;

    room.onMessage('player_self', (snapshot: PlayerSelfSnapshot) => {
      params.onSelfSnapshot(snapshot);
    });

    room.onStateChange((state) => {
      params.onStateChange(state, room.sessionId);
    });

    room.onLeave((code) => {
      if (this.room === room) {
        this.room = null;
      }
      params.onDisconnected(code);
    });

    return room;
  }

  sendMoveInput(input: MoveInputMessage): void {
    this.room?.send('move_input', input);
  }

  async leave(): Promise<void> {
    if (this.room) {
      const target = this.room;
      this.room = null;
      await target.leave(true);
    }
  }
}

export const zoneClient = new ColyseusZoneClient();
