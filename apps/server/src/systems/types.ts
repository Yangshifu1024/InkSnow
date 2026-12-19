import type {
  AnySkillId,
  AutoSettings,
  CloakDye,
  CombatEvent,
  CosmeticOverrides,
  DerivedStats,
  EquipmentSlot,
  Faction,
  Gender,
  HotbarConfig,
  ItemInstance,
  MapId,
  ParagonAllocation,
  QuestProgressDTO,
  SectId,
  StallSlotDTO,
} from '@inksnow/shared';
import type { Client } from '@colyseus/core';

export interface ServerPlayerRuntime {
  sessionId: string;
  client: Client;
  accountId: string;
  characterId: string;
  name: string;
  sect: SectId;
  gender: Gender;
  faction: Faction;
  jobTier: number;
  level: number;
  exp: number;
  paragonLevel: number;
  paragonExp: number;
  paragonPoints: number;
  paragon: ParagonAllocation;
  qigongPoints: number;
  qigong: Record<string, number>;
  gold: number;
  mapId: MapId;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  mp: number;
  rage: number;
  isRageActive: boolean;
  rageEndsAt: number;
  isQinggongActive: boolean;
  lastQinggongDrainAt: number;
  isMeditating: boolean;
  isDancing: boolean;
  lastMeditateTickAt: number;
  lastCombatAt?: number;
  battleShoutBuffEndsAt: number;
  shieldHp: number;
  shieldEndsAt: number;
  guaranteedCritEndsAt: number;
  dodgeCounterEndsAt: number;
  pkMode: boolean;
  pkEnabledAt: number;
  cloakDye: CloakDye;
  hideCloak: boolean;
  cosmeticOverrides: CosmeticOverrides;
  activeTitle: string;
  equipped: Partial<Record<EquipmentSlot, ItemInstance>>;
  inventory: ItemInstance[];
  quests: QuestProgressDTO[];
  cooldowns: Partial<Record<AnySkillId, number>>;
  stats: DerivedStats;
  hotbar: HotbarConfig;
  autoSettings: AutoSettings;
  autoTargetMonsterId: string | null;
  autoHuntOrigin?: { x: number; z: number } | null;
  autoHuntReturning?: boolean;
  lastAutoAttackAt: number;
  lastAutoPotionAt: number;
  lastAutoBuyAt?: number;
  lastAutoBuyWarnAt?: number;
  lastAutoLootFullAt?: number;
  lastUnderlevelWarnAt?: number;
  partyId: string | null;
  pendingMove: { dx: number; dz: number; yaw: number; updatedAt: number } | null;
  moveWindowStartAt?: number;
  moveWindowDist?: number;
  stall: { title: string; slots: StallSlotDTO[] } | null;
  lastStallMoveWarnAt?: number;
  activeCast?: {
    kind: 'recall';
    label: string;
    startedAt: number;
    endsAt: number;
  } | null;
  recallCooldownEndsAt?: number;
  dirty: boolean;
  isDead: boolean;
}

export type MonsterAIState = 'idle' | 'walk' | 'chase' | 'attack' | 'return' | 'dead';

export interface ServerMonsterRuntime {
  id: string;
  templateId: string;
  zoneId: string;
  mapId: MapId;
  packId?: string;
  packCenterX?: number;
  packCenterZ?: number;
  spawnX: number;
  spawnZ: number;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  state: MonsterAIState;
  targetPlayerSessionId: string | null;
  patrolTargetX: number;
  patrolTargetZ: number;
  nextPatrolAt: number;
  lastAttackAt: number;
  respawnAt: number;
  debuffDefUntil: number;
  damageByPlayerId: Map<string, number>;
}

export interface ServerLootRuntime {
  id: string;
  mapId: MapId;
  itemInstance: ItemInstance | null;
  gold: number;
  x: number;
  z: number;
  ownerIds: string[];
  protectUntil: number;
  expiresAt: number;
  isPublic: boolean;
}

export interface RoomActionContext {
  mapId: MapId;
  paragonTier: number;
  now: () => number;
  rng?: () => number;
  players: Map<string, ServerPlayerRuntime>;
  monsters: Map<string, ServerMonsterRuntime>;
  loots: Map<string, ServerLootRuntime>;
  emitCombatEvent: (ev: CombatEvent) => void;
  sendNotice: (player: ServerPlayerRuntime, message: string) => void;
  sendError: (player: ServerPlayerRuntime, message: string) => void;
  syncPlayerState: (player: ServerPlayerRuntime, flushImmediate?: boolean) => void;
}
