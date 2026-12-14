import { create } from 'zustand';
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
  PlayerSelfSnapshot,
  StallSnapshotDTO,
  StallSummaryDTO,
} from '@inksnow/shared';
import type {
  MinimapEntityDot,
  SelectedTargetHud,
} from '../game/EngineHost.js';
import type {
  EnhanceResultPayload,
  NpcDialoguePayload,
  PartyInvitePayload,
} from '../net/colyseusClient.js';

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
  | 'stall';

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
  selectedTarget: SelectedTargetHud | null;
  minimapDots: MinimapEntityDot[];
  nearestLootId: string | null;

  notice: string | null;
  toasts: ToastNotice[];
  activeModal: ActiveModalType;
  npcDialogue: NpcDialoguePayload | null;
  lastEnhanceResult: EnhanceResultPayload | null;
  pendingPartyInvite: PartyInvitePayload | null;
  chatMessages: ChatMessageDTO[];
  inspectedStall: StallSnapshotDTO | null;
  stallList: StallSummaryDTO[];
  friends: FriendEntryDTO[];
  blacklist: BlacklistEntryDTO[];
  guild: GuildInfoDTO | null;
  guildList: GuildSummaryDTO[];
  leaderboards: Partial<Record<LeaderboardCategory, LeaderboardSnapshotDTO>>;
  unlockedTitles: string[];
  mails: MailDTO[];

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
  ) => void;
  setNotice: (notice: string | null) => void;
  pushToast: (level: 'info' | 'error', message: string) => void;
  dismissToast: (id: string) => void;
  setActiveModal: (modal: ActiveModalType) => void;
  toggleModal: (modal: Exclude<ActiveModalType, null>) => void;
  setNpcDialogue: (dlg: NpcDialoguePayload | null) => void;
  setLastEnhanceResult: (res: EnhanceResultPayload | null) => void;
  setPendingPartyInvite: (inv: PartyInvitePayload | null) => void;
  pushChatMessage: (msg: ChatMessageDTO) => void;
  setInspectedStall: (stall: StallSnapshotDTO | null) => void;
  setStallList: (stalls: StallSummaryDTO[]) => void;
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

export const useHudStore = create<HudStoreState>((set) => ({
  token: null,
  account: null,
  characters: [],
  inWorld: false,
  self: null,
  visiblePlayerCount: 1,
  coords: { x: 0, z: 0 },
  selectedTarget: null,
  minimapDots: [],
  nearestLootId: null,
  notice: null,
  toasts: [],
  activeModal: null,
  npcDialogue: null,
  lastEnhanceResult: null,
  pendingPartyInvite: null,
  chatMessages: [],
  inspectedStall: null,
  stallList: [],
  friends: [],
  blacklist: [],
  guild: null,
  guildList: [],
  leaderboards: {},
  unlockedTitles: ['初入青墨'],
  mails: [],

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
      notice: null,
      activeModal: null,
    }),

  leaveWorld: (notice = null) =>
    set({
      inWorld: false,
      self: null,
      notice,
      activeModal: null,
      npcDialogue: null,
      pendingPartyInvite: null,
      inspectedStall: null,
      stallList: [],
      friends: [],
      blacklist: [],
      guild: null,
      guildList: [],
      leaderboards: {},
      unlockedTitles: ['初入青墨'],
      mails: [],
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
  ) =>
    set({
      coords,
      visiblePlayerCount,
      selectedTarget,
      minimapDots,
      nearestLootId,
    }),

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

  setActiveModal: (activeModal) => set({ activeModal }),

  toggleModal: (modal) =>
    set((state) => ({
      activeModal: state.activeModal === modal ? null : modal,
    })),

  setNpcDialogue: (npcDialogue) =>
    set({ npcDialogue, activeModal: npcDialogue ? 'npc' : null }),

  setLastEnhanceResult: (lastEnhanceResult) => set({ lastEnhanceResult }),

  setPendingPartyInvite: (pendingPartyInvite) => set({ pendingPartyInvite }),

  pushChatMessage: (msg) =>
    set((state) => ({
      chatMessages: [...state.chatMessages.slice(-59), msg],
    })),

  setInspectedStall: (inspectedStall) => set({ inspectedStall }),

  setStallList: (stallList) => set({ stallList }),

  setSocialState: ({ friends, blacklist }) => set({ friends, blacklist }),

  setGuild: (guild) => set({ guild }),

  setGuildList: (guildList) => set({ guildList }),

  setLeaderboard: (snapshot) =>
    set((state) => ({
      leaderboards: { ...state.leaderboards, [snapshot.category]: snapshot },
    })),

  setUnlockedTitles: (unlockedTitles) => set({ unlockedTitles }),

  setMails: (mails) => set({ mails }),
}));
