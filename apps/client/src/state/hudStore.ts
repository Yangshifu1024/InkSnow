import { create, type StoreApi, type UseBoundStore } from 'zustand';
import type {
  AccountDTO,
  BlacklistEntryDTO,
  CharacterSummary,
  ChatMessageDTO,
  FriendEntryDTO,
  GuildInfoDTO,
  GuildSummaryDTO,
  LeaderboardCategory,
  LeaderboardSnapshotDTO,
  MailDTO,
  PartyStateDTO,
  PlayerInspectDTO,
  PlayerSelfSnapshot,
  StallSnapshotDTO,
  StallSummaryDTO,
} from '@inksnow/shared';
import type {
  CastBarHudState,
  MinimapEntityDot,
  SelectedTargetHud,
} from '../game/types.js';
import type {
  EnhanceResultPayload,
  NpcDialoguePayload,
  PartyInvitePayload,
} from '../net/colyseusClient.js';
import {
  MAX_COMBAT_LOG_ENTRIES,
  type CombatLogEntry,
} from '../ui/combatLogFormatter.js';

export type FpsCapOption = 120 | 0 | 60;

const FPS_CAP_STORAGE_KEY = 'inksnow_fps_cap';

function loadInitialFpsCap(): FpsCapOption {
  if (typeof localStorage === 'undefined') return 120;
  try {
    const raw = localStorage.getItem(FPS_CAP_STORAGE_KEY);
    if (raw === '0') return 0;
    if (raw === '60') return 60;
    if (raw === '120') return 120;
  } catch {
    // ignore storage errors
  }
  return 120;
}

export type ActiveModalType =
  | null
  | 'inventory'
  | 'forge'
  | 'skills'
  | 'qigong'
  | 'paragon'
  | 'quests'
  | 'party'
  | 'social'
  | 'endgame'
  | 'map'
  | 'npc'
  | 'stall'
  | 'inspect'
  | 'auto_hunt'
  | 'gm';

export interface ToastNotice {
  id: string;
  level: 'info' | 'error';
  message: string;
}

interface HudStoreState {
  token: string | null;
  account: AccountDTO | null;
  characters: CharacterSummary[];
  inWorld: boolean;
  self: PlayerSelfSnapshot | null;
  visiblePlayerCount: number;
  coords: { x: number; z: number };
  playerYaw: number;
  selectedTarget: SelectedTargetHud | null;
  minimapDots: MinimapEntityDot[];
  nearestLootId: string | null;
  castBar: CastBarHudState | null;
  navPath: Array<{ x: number; z: number }>;

  notice: string | null;
  toasts: ToastNotice[];
  activeModal: ActiveModalType;
  characterPanelOpen: boolean;
  inventoryPanelOpen: boolean;
  worldMapInitialTab: 'zone' | 'world';
  npcDialogue: NpcDialoguePayload | null;
  lastEnhanceResult: EnhanceResultPayload | null;
  pendingPartyInvite: PartyInvitePayload | null;
  chatMessages: ChatMessageDTO[];
  combatLogs: CombatLogEntry[];
  inspectedStall: StallSnapshotDTO | null;
  stallList: StallSummaryDTO[];
  inspectedPlayer: PlayerInspectDTO | null;
  friends: FriendEntryDTO[];
  blacklist: BlacklistEntryDTO[];
  guild: GuildInfoDTO | null;
  guildList: GuildSummaryDTO[];
  leaderboards: Partial<Record<LeaderboardCategory, LeaderboardSnapshotDTO>>;
  unlockedTitles: string[];
  mails: MailDTO[];
  fpsCap: FpsCapOption;
  currentFps: number;

  cycleFpsCap: () => void;
  setSession: (
    token: string | null,
    account: AccountDTO | null,
    characters?: CharacterSummary[],
  ) => void;
  setCharacters: (characters: CharacterSummary[]) => void;
  enterWorld: (self: PlayerSelfSnapshot) => void;
  leaveWorld: (notice?: string | null) => void;
  setSelf: (self: PlayerSelfSnapshot) => void;
  setParty: (party: PartyStateDTO | null) => void;
  updateHudTick: (
    coords: { x: number; z: number },
    visiblePlayerCount: number,
    selectedTarget?: SelectedTargetHud | null,
    minimapDots?: MinimapEntityDot[],
    nearestLootId?: string | null,
    playerYaw?: number,
    castBar?: CastBarHudState | null,
    navPath?: Array<{ x: number; z: number }>,
    currentFps?: number,
  ) => void;
  setNotice: (notice: string | null) => void;
  pushToast: (level: 'info' | 'error', message: string) => void;
  dismissToast: (id: string) => void;
  setActiveModal: (modal: ActiveModalType) => void;
  setCharacterPanelOpen: (open: boolean) => void;
  setInventoryPanelOpen: (open: boolean) => void;
  toggleBagPair: () => void;
  closeBagPanels: () => void;
  openWorldMap: (tab?: 'zone' | 'world') => void;
  toggleModal: (modal: Exclude<ActiveModalType, null>) => void;
  setNpcDialogue: (dlg: NpcDialoguePayload | null) => void;
  setLastEnhanceResult: (res: EnhanceResultPayload | null) => void;
  setPendingPartyInvite: (inv: PartyInvitePayload | null) => void;
  pushChatMessage: (msg: ChatMessageDTO) => void;
  pushCombatLogs: (entries: CombatLogEntry[]) => void;
  clearCombatLogs: () => void;
  setInspectedStall: (stall: StallSnapshotDTO | null) => void;
  setStallList: (stalls: StallSummaryDTO[]) => void;
  setInspectedPlayer: (profile: PlayerInspectDTO | null) => void;
  setSocialState: (payload: {
    friends: FriendEntryDTO[];
    blacklist: BlacklistEntryDTO[];
  }) => void;
  setGuild: (guild: GuildInfoDTO | null) => void;
  setGuildList: (guilds: GuildSummaryDTO[]) => void;
  setLeaderboard: (snapshot: LeaderboardSnapshotDTO) => void;
  setUnlockedTitles: (titles: string[]) => void;
  setMails: (mails: MailDTO[]) => void;
}

type HudStoreData = {
  [K in keyof HudStoreState as HudStoreState[K] extends (...args: never[]) => unknown ? never : K]: HudStoreState[K];
};

type HudStoreActions = {
  [K in keyof HudStoreState as HudStoreState[K] extends (...args: never[]) => unknown ? K : never]: HudStoreState[K];
};

function buildInitialHudState(): HudStoreData {
  return {
    token: null as string | null,
    account: null as AccountDTO | null,
    characters: [] as CharacterSummary[],
    inWorld: false,
    self: null as PlayerSelfSnapshot | null,
    visiblePlayerCount: 1,
    coords: { x: 0, z: 0 },
    playerYaw: 0,
    selectedTarget: null as SelectedTargetHud | null,
    minimapDots: [] as MinimapEntityDot[],
    nearestLootId: null as string | null,
    castBar: null as CastBarHudState | null,
    navPath: [] as Array<{ x: number; z: number }>,
    notice: null as string | null,
    toasts: [] as ToastNotice[],
    activeModal: null as ActiveModalType,
    characterPanelOpen: false,
    inventoryPanelOpen: false,
    worldMapInitialTab: 'zone' as 'zone' | 'world',
    npcDialogue: null as NpcDialoguePayload | null,
    lastEnhanceResult: null as EnhanceResultPayload | null,
    pendingPartyInvite: null as PartyInvitePayload | null,
    chatMessages: [] as ChatMessageDTO[],
    combatLogs: [] as CombatLogEntry[],
    inspectedStall: null as StallSnapshotDTO | null,
    stallList: [] as StallSummaryDTO[],
    inspectedPlayer: null as PlayerInspectDTO | null,
    friends: [] as FriendEntryDTO[],
    blacklist: [] as BlacklistEntryDTO[],
    guild: null as GuildInfoDTO | null,
    guildList: [] as GuildSummaryDTO[],
    leaderboards: {} as Partial<Record<LeaderboardCategory, LeaderboardSnapshotDTO>>,
    unlockedTitles: ['初入青墨'],
    mails: [] as MailDTO[],
    fpsCap: loadInitialFpsCap(),
    currentFps: 0,
  };
}

function buildHudStoreActions(set: StoreApi<HudStoreState>['setState']): HudStoreActions {
  return {
  cycleFpsCap: () =>
    set((state) => {
      const next: FpsCapOption = state.fpsCap === 120 ? 0 : state.fpsCap === 0 ? 60 : 120;
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(FPS_CAP_STORAGE_KEY, String(next));
        } catch {
          // ignore storage errors
        }
      }
      return { fpsCap: next };
    }),

  setSession: (token, account, characters = []) =>
    set({
      token,
      account,
      characters,
      inWorld: false,
      self: null,
    }),

  setCharacters: (characters) => set({ characters }),

  enterWorld: (self) =>
    set({
      inWorld: true,
      self,
      coords: { x: self.x, z: self.z },
      playerYaw: 0,
      notice: null,
      activeModal: null,
      characterPanelOpen: false,
      inventoryPanelOpen: false,
      worldMapInitialTab: 'zone',
      combatLogs: [],
      navPath: [],
      currentFps: 0,
    }),

  leaveWorld: (notice = null) =>
    set({
      inWorld: false,
      self: null,
      playerYaw: 0,
      notice,
      activeModal: null,
      characterPanelOpen: false,
      inventoryPanelOpen: false,
      worldMapInitialTab: 'zone',
      npcDialogue: null,
      pendingPartyInvite: null,
      combatLogs: [],
      navPath: [],
      inspectedStall: null,
      stallList: [],
      inspectedPlayer: null,
      friends: [],
      blacklist: [],
      guild: null,
      guildList: [],
      leaderboards: {},
      unlockedTitles: ['初入青墨'],
      mails: [],
      currentFps: 0,
    }),

  setSelf: (self) => set({ self }),

  setParty: (party) =>
    set((state) => (state.self ? { self: { ...state.self, party } } : state)),

  updateHudTick: (
    coords,
    visiblePlayerCount,
    selectedTarget = null,
    minimapDots = [],
    nearestLootId = null,
    playerYaw,
    castBar = null,
    navPath,
    currentFps,
  ) =>
    set((state) => ({
      coords,
      visiblePlayerCount,
      selectedTarget,
      minimapDots,
      nearestLootId,
      playerYaw: playerYaw ?? state.playerYaw,
      castBar,
      ...(navPath !== undefined ? { navPath } : {}),
      ...(typeof currentFps === 'number' && currentFps !== state.currentFps
        ? { currentFps }
        : {}),
    })),

  setNotice: (notice) => set({ notice }),

  pushToast: (level, message) =>
    set((state) => ({
      toasts: [
        ...state.toasts.slice(-4),
        { id: `${Date.now()}_${Math.random()}`, level, message },
      ],
    })),

  dismissToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),

  setActiveModal: (activeModal) =>
    set(() => {
      if (activeModal === 'inventory') {
        return {
          activeModal: null,
          characterPanelOpen: true,
          inventoryPanelOpen: true,
        };
      }
      if (activeModal !== null) {
        return {
          activeModal,
          characterPanelOpen: false,
          inventoryPanelOpen: false,
        };
      }
      return { activeModal: null };
    }),

  setCharacterPanelOpen: (open) =>
    set((state) => ({
      characterPanelOpen: open,
      ...(open ? { activeModal: null } : { activeModal: state.activeModal }),
    })),

  setInventoryPanelOpen: (open) =>
    set((state) => ({
      inventoryPanelOpen: open,
      ...(open ? { activeModal: null } : { activeModal: state.activeModal }),
    })),

  toggleBagPair: () =>
    set((state) => {
      if (state.characterPanelOpen || state.inventoryPanelOpen) {
        return { characterPanelOpen: false, inventoryPanelOpen: false };
      }
      return {
        characterPanelOpen: true,
        inventoryPanelOpen: true,
        activeModal: null,
      };
    }),

  closeBagPanels: () =>
    set({ characterPanelOpen: false, inventoryPanelOpen: false }),

  openWorldMap: (tab = 'zone') =>
    set({
      worldMapInitialTab: tab,
      activeModal: 'map',
      characterPanelOpen: false,
      inventoryPanelOpen: false,
    }),

  toggleModal: (modal) =>
    set((state) => {
      if (modal === 'inventory') {
        if (state.characterPanelOpen || state.inventoryPanelOpen) {
          return { characterPanelOpen: false, inventoryPanelOpen: false };
        }
        return {
          characterPanelOpen: true,
          inventoryPanelOpen: true,
          activeModal: null,
        };
      }
      const nextModal = state.activeModal === modal ? null : modal;
      return {
        ...(modal === 'map' && state.activeModal !== 'map'
          ? { worldMapInitialTab: 'zone' as const }
          : {}),
        activeModal: nextModal,
        ...(nextModal !== null
          ? { characterPanelOpen: false, inventoryPanelOpen: false }
          : {}),
      };
    }),

  setNpcDialogue: (npcDialogue) =>
    set((state) => ({
      npcDialogue,
      activeModal: npcDialogue ? 'npc' : null,
      ...(npcDialogue
        ? { characterPanelOpen: false, inventoryPanelOpen: false }
        : {
            characterPanelOpen: state.characterPanelOpen,
            inventoryPanelOpen: state.inventoryPanelOpen,
          }),
    })),

  setLastEnhanceResult: (lastEnhanceResult) => set({ lastEnhanceResult }),

  setPendingPartyInvite: (pendingPartyInvite) => set({ pendingPartyInvite }),

  pushChatMessage: (msg) =>
    set((state) => ({
      chatMessages: [...state.chatMessages.slice(-59), msg],
    })),

  pushCombatLogs: (entries) =>
    set((state) => {
      if (entries.length === 0) return state;
      const combined =
        state.combatLogs.length + entries.length <= MAX_COMBAT_LOG_ENTRIES
          ? [...state.combatLogs, ...entries]
          : [...state.combatLogs, ...entries].slice(-MAX_COMBAT_LOG_ENTRIES);
      return { combatLogs: combined };
    }),

  clearCombatLogs: () => set({ combatLogs: [] }),

  setInspectedStall: (inspectedStall) => set({ inspectedStall }),

  setStallList: (stallList) => set({ stallList }),

  setInspectedPlayer: (inspectedPlayer) => set({ inspectedPlayer }),

  setSocialState: ({ friends, blacklist }) => set({ friends, blacklist }),

  setGuild: (guild) => set({ guild }),

  setGuildList: (guildList) => set({ guildList }),

  setLeaderboard: (snapshot) =>
    set((state) => ({
      leaderboards: { ...state.leaderboards, [snapshot.category]: snapshot },
    })),

  setUnlockedTitles: (unlockedTitles) => set({ unlockedTitles }),

  setMails: (mails) => set({ mails }),
  };
}

type HudStoreHook = UseBoundStore<StoreApi<HudStoreState>>;
const HUD_STORE_GLOBAL_KEY = Symbol.for('inksnow.hudStore');

function getOrCreateHudStore(): HudStoreHook {
  const scope = globalThis as Record<PropertyKey, unknown>;
  const existing = scope[HUD_STORE_GLOBAL_KEY] as HudStoreHook | undefined;
  if (existing) {
    // Preserve live runtime state across Vite HMR / duplicate ?t= module graphs,
    // backfill any newly added state fields, and refresh action bindings.
    existing.setState((prev) => ({
      ...buildInitialHudState(),
      ...prev,
      ...buildHudStoreActions(existing.setState),
    }));
    return existing;
  }
  const created = create<HudStoreState>((set) => ({
    ...buildInitialHudState(),
    ...buildHudStoreActions(set),
  }));
  scope[HUD_STORE_GLOBAL_KEY] = created;
  return created;
}

export const useHudStore: HudStoreHook = getOrCreateHudStore();
