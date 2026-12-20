import type {
  ActiveCastDTO,
  AnySkillId,
  AttackRequestMessage,
  CloakDye,
  CombatEvent,
  Faction,
  Gender,
  HotbarConfig,
  ItemInstance,
  MapId,
  MoveInputMessage,
  QuestProgressDTO,
  SectId,
} from '@inksnow/shared';
import type { ZoneStateLike } from '../net/colyseusClient.js';

export type ActiveRendererBackend = 'pixi-iso-2d' | 'webgpu' | 'webgl';

export interface MinimapEntityDot {
  id: string;
  kind: 'player' | 'monster' | 'npc';
  name: string;
  x: number;
  z: number;
  isBoss?: boolean;
  isAggressive?: boolean;
}

export interface SelectedTargetHud {
  kind: 'monster' | 'player' | 'npc';
  id: string;
  name: string;
  level: number;
  hp: number;
  maxHp: number;
  isBoss?: boolean;
  isAggressive?: boolean;
  faction?: string;
  sect?: SectId;
  jobTier?: number;
  partyId?: string;
  pkMode?: boolean;
  stallTitle?: string;
  activeTitle?: string;
}

export interface CastBarHudState {
  label: string;
  startedAt: number;
  endsAt: number;
}

export interface EngineHudSnapshot {
  coords: { x: number; z: number };
  yaw: number;
  visiblePlayerCount: number;
  selectedTarget: SelectedTargetHud | null;
  minimapDots: MinimapEntityDot[];
  nearestLootId: string | null;
  castBar?: CastBarHudState | null;
  navPath?: Array<{ x: number; z: number }>;
  fps?: number;
}

export interface WorldSelfMeta {
  sect?: SectId;
  hotbar?: HotbarConfig;
  moveSpeed: number;
  isAutoHunt: boolean;
  autoTargetMonsterId?: string | null;
  isDead: boolean;
  isStalling?: boolean;
  level?: number;
  jobTier?: number;
  faction?: Faction;
  pkMode?: boolean;
  partyId?: string | null;
  mp?: number;
  cooldowns?: Partial<Record<AnySkillId, number>>;
  qigong?: Record<string, number>;
  isRageActive?: boolean;
  quests?: QuestProgressDTO[];
  inventory?: ItemInstance[];
  activeCast?: ActiveCastDTO | null;
}

export interface WorldCallbacks {
  onMoveInput: (input: MoveInputMessage) => void;
  onHudTick: (
    coords: { x: number; z: number },
    visibleCount: number,
    detail?: EngineHudSnapshot,
  ) => void;
  onAttackRequest?: (req: AttackRequestMessage) => void;
  onToggleQinggong?: () => void;
  onActivateRage?: () => void;
  onToggleMeditate?: () => void;
  onToggleDance?: () => void;
  onPickupLoot?: (lootId: string) => void;
  onNpcInteract?: (npcId: string) => void;
  onWaypointInteract?: (waypointId: string) => void;
  onStallInspect?: (ownerCharacterId: string) => void;
  onQuickUseItem?: (itemId: string) => void;
  onCastRecall?: () => void;
  onClientNotice?: (level: 'info' | 'error', message: string) => void;
  onHotkeyPanel?: (
    panel: 'inventory' | 'skills' | 'qigong' | 'quests' | 'party' | 'map' | 'paragon',
  ) => void;
}

export interface WorldCanvasHandle {
  setSelfMeta: (meta: WorldSelfMeta) => void;
  syncZoneState: (state: ZoneStateLike) => void;
  handleCombatEvents: (events: CombatEvent[]) => void;
  rebuildMap: (mapId: MapId, localSessionId: string, x: number, z: number) => void;
  setLocalSessionId: (localSessionId: string) => void;
  setTryOnCameraMode: (enabled: boolean) => void;
  triggerSkillHotkey: (skillId: AnySkillId) => void;
  moveToWorld: (x: number, z: number) => void;
  clearSelectedTarget: () => void;
  selectPlayerTarget: (characterId: string) => boolean;
  setFpsCap?: (fpsCap: number) => void;
}

export interface CharacterPreviewState {
  sect: SectId;
  gender: Gender;
  jobTier: number;
  faction: Faction;
  weaponItemId?: string;
  weaponEnhance?: number;
  cloakId?: string;
  cloakDye?: CloakDye;
  hideCloak?: boolean;
}
