import type { HotbarConfig } from './hotbar.js';
import type {
  AccountDTO,
  AnySkillId,
  AutoSettings,
  CharacterSummary,
  ChatMessageDTO,
  CloakDye,
  CombatEvent,
  CosmeticOverrides,
  DerivedStats,
  EquipmentSlot,
  Faction,
  Gender,
  ItemInstance,
  MapId,
  ParagonAllocation,
  PartyStateDTO,
  QuestProgressDTO,
  SectId,
  StallSnapshotDTO,
} from './types.js';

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
  sect?: SectId;
  gender?: Gender;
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
  paragonTier?: number;
}

export interface MoveInputMessage {
  dx: number;
  dz: number;
  yaw: number;
  seq: number;
}

export interface AttackRequestMessage {
  targetType: 'monster' | 'player';
  targetId: string;
  skillId: AnySkillId;
}

export interface ActiveCastDTO {
  kind: 'recall';
  label: string;
  startedAt: number;
  endsAt: number;
}

export interface PlayerSelfSnapshot {
  id: string;
  name: string;
  sect: SectId;
  gender: Gender;
  faction: Faction;
  jobTier: number;
  level: number;
  exp: number;
  expToNext: number;
  isLevelLocked: boolean;
  paragonLevel: number;
  paragonExp: number;
  paragonExpToNext: number;
  paragonPoints: number;
  paragon: ParagonAllocation;
  qigongPoints: number;
  qigong: Record<string, number>;
  gold: number;
  mapId: MapId;
  paragonTier?: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  rage: number;
  isRageActive: boolean;
  isQinggongActive: boolean;
  isMeditating: boolean;
  isDancing: boolean;
  activeCast?: ActiveCastDTO | null;
  recallCooldownEndsAt?: number;
  combatEndsAt?: number;
  pkMode: boolean;
  pkCooldownRemainingMs: number;
  cloakDye: CloakDye;
  hideCloak: boolean;
  cosmeticOverrides?: CosmeticOverrides;
  activeTitle: string;
  equipped: Partial<Record<EquipmentSlot, ItemInstance>>;
  inventory: ItemInstance[];
  quests: QuestProgressDTO[];
  cooldowns: Partial<Record<AnySkillId, number>>;
  stats: DerivedStats;
  shieldHp?: number;
  hotbar: HotbarConfig;
  autoSettings: AutoSettings;
  autoTargetMonsterId?: string | null;
  party: PartyStateDTO | null;
  stall: StallSnapshotDTO | null;
}

export interface EnhanceResultPayload {
  success: boolean;
  message: string;
  itemUid: string;
  newLevel: number;
  blessing: number;
}

export interface CombatEventsPayload {
  events: CombatEvent[];
}

export interface ChatPayload {
  message: ChatMessageDTO;
}
