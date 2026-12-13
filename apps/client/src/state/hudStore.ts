import { create } from 'zustand';
import type {
  AccountDTO,
  CharacterSummary,
  PlayerSelfSnapshot,
} from '@inksnow/shared';

interface HudStoreState {
  token: string | null;
  account: AccountDTO | null;
  characters: CharacterSummary[];
  inWorld: boolean;
  self: PlayerSelfSnapshot | null;
  visiblePlayerCount: number;
  coords: { x: number; z: number };
  notice: string | null;

  setSession: (
    token: string | null,
    account: AccountDTO | null,
    characters?: CharacterSummary[],
  ) => void;
  setCharacters: (characters: CharacterSummary[]) => void;
  enterWorld: (self: PlayerSelfSnapshot) => void;
  leaveWorld: (notice?: string | null) => void;
  setSelf: (self: PlayerSelfSnapshot) => void;
  updateHudTick: (coords: { x: number; z: number }, visiblePlayerCount: number) => void;
  setNotice: (notice: string | null) => void;
}

export const useHudStore = create<HudStoreState>((set) => ({
  token: null,
  account: null,
  characters: [],
  inWorld: false,
  self: null,
  visiblePlayerCount: 1,
  coords: { x: 0, z: 0 },
  notice: null,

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
    }),

  leaveWorld: (notice = null) =>
    set({
      inWorld: false,
      self: null,
      notice,
    }),

  setSelf: (self) => set({ self }),

  updateHudTick: (coords, visiblePlayerCount) =>
    set({ coords, visiblePlayerCount }),

  setNotice: (notice) => set({ notice }),
}));
