import type { AccountDTO, CharacterSummary, CloakDye, Faction, MapId } from './types.js';

export interface RegisterRequest {
  username: string;
  password: string;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface AuthResponse {
  token: string;
  account: AccountDTO;
}

export interface CreateCharacterRequest {
  name: string;
}

export interface CharactersListResponse {
  characters: CharacterSummary[];
}

export interface CreateCharacterResponse {
  character: CharacterSummary;
}

export interface ZoneJoinOptions {
  token: string;
  characterId: string;
  mapId: MapId;
}

export interface MoveInputMessage {
  dx: number;
  dz: number;
  yaw: number;
  seq: number;
}

export interface PlayerSelfSnapshot {
  id: string;
  name: string;
  sect: 'blade';
  faction: Faction;
  jobTier: number;
  level: number;
  exp: number;
  paragonLevel: number;
  paragonExp: number;
  paragonPoints: number;
  qigongPoints: number;
  gold: number;
  mapId: MapId;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  rage: number;
  pkMode: boolean;
  cloakDye: CloakDye;
  activeTitle: string;
}
