import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ALL_GENDERS,
  ALL_SECT_IDS,
  FACTION_LABELS,
  GAME_TITLE,
  GENDER_LABELS,
  ITEM_TEMPLATES,
  MAX_CHARACTERS_PER_ACCOUNT,
  SECT_CONFIGS,
  SECT_LABELS,
  WORLD_MAPS,
  getItemDisplayName,
  type CharacterSummary,
  type Gender,
  type ResolvedCharacterModel,
  type SectId,
} from '@inksnow/shared';
import type { IsoCharacterStateKey } from '../game/iso/IsoSpriteRegistry.js';
import {
  createCharacter,
  deleteCharacter,
  fetchCharacters,
  loginAccount,
  registerAccount,
  setStoredToken,
} from '../net/apiClient.js';
import { useHudStore } from '../state/hudStore.js';
import {
  CharacterPreviewCanvas,
  type CharacterPreviewHandle,
} from './components/CharacterPreviewCanvas.js';
import {
  CharacterStageCanvas,
  type CharacterStageHandle,
} from './components/CharacterStageCanvas.js';
import { DIR_LABELS, PREVIEW_ANIM_STATES } from './components/characterSheetLoader.js';
import { STAGE_SEATS } from './components/characterStageLayout.js';
import {
  CornerOrnaments,
  FloatingPetals,
  SealStamp,
  SectEmblem,
} from './components/WuxiaChrome.js';

interface AuthScreenProps {
  onEnterWorld: (character: CharacterSummary) => Promise<void>;
}

export function AuthScreen({ onEnterWorld }: AuthScreenProps) {
  const { token, account, characters, notice, setSession, setCharacters } =
    useHudStore();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [newCharName, setNewCharName] = useState('');
  const [selectedSect, setSelectedSect] = useState<SectId>('blade');
  const [selectedGender, setSelectedGender] = useState<Gender>('male');
  const [previewCharId, setPreviewCharId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [previewTier, setPreviewTier] = useState<0 | 1 | 2 | 3 | 4 | 5>(0);
  const [previewFaction, setPreviewFaction] = useState<'righteous' | 'evil'>('righteous');
  const [resolvedPreview, setResolvedPreview] = useState<ResolvedCharacterModel | null>(null);
  const [stageDirIndex, setStageDirIndex] = useState(0);
  const [stageAnim, setStageAnim] = useState<IsoCharacterStateKey>('idle');
  const stageRef = useRef<CharacterStageHandle | null>(null);
  const previewRef = useRef<CharacterPreviewHandle | null>(null);
  const authFormRef = useRef<HTMLFormElement | null>(null);
  const usernameInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const busyRef = useRef(false);
  const submitAuthRef = useRef<() => Promise<void>>(async () => {});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(notice);

  const isAuthed = Boolean(token && account);

  const activeSectCfg = SECT_CONFIGS[selectedSect];
  const selectedChar =
    !isCreating && characters.length > 0
      ? (characters.find((c) => c.id === previewCharId) ?? characters[0] ?? null)
      : null;

  function selectCharacterOnStage(charId: string, showcase = false) {
    const idx = characters.findIndex((c) => c.id === charId);
    setPreviewCharId(charId);
    setConfirmDeleteId(null);
    setStageAnim('idle');
    setStageDirIndex(STAGE_SEATS[idx]?.defaultDir ?? 0);
    if (showcase) {
      stageRef.current?.playSlashShowcase();
    }
  }

  async function submitAuth() {
    if (busyRef.current) return;
    const currentUsername = (usernameInputRef.current?.value ?? username).trim();
    const currentPassword = passwordInputRef.current?.value ?? password;
    if (!currentUsername) {
      setError('请输入江湖名号');
      usernameInputRef.current?.focus();
      return;
    }
    if (!currentPassword) {
      setError('请输入密令口诀');
      passwordInputRef.current?.focus();
      return;
    }
    if (currentUsername !== username) setUsername(currentUsername);
    if (currentPassword !== password) setPassword(currentPassword);
    busyRef.current = true;
    setError(null);
    setBusy(true);
    try {
      const auth =
        mode === 'login'
          ? await loginAccount(currentUsername, currentPassword)
          : await registerAccount(currentUsername, currentPassword);
      const list = await fetchCharacters(auth.token);
      setSession(auth.token, auth.account, list);
      if (list[0]) {
        setPreviewCharId(list[0].id);
        setStageDirIndex(STAGE_SEATS[0]?.defaultDir ?? 0);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  submitAuthRef.current = submitAuth;

  function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    void submitAuth();
  }

  async function handleCreateCharacter(e: FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError(null);
    setBusy(true);
    try {
      const created = await createCharacter(token, newCharName, selectedSect, selectedGender);
      setNewCharName('');
      const list = await fetchCharacters(token);
      setCharacters(list);
      setIsCreating(false);
      const createdIdx = list.findIndex((c) => c.id === created.id);
      setPreviewCharId(created.id);
      setStageAnim('idle');
      setStageDirIndex(STAGE_SEATS[createdIdx]?.defaultDir ?? 0);
      setTimeout(() => stageRef.current?.playSlashShowcase(), 60);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteCharacter(characterId: string) {
    if (!token) return;
    setError(null);
    setBusy(true);
    try {
      await deleteCharacter(token, characterId);
      setConfirmDeleteId(null);
      const list = await fetchCharacters(token);
      setCharacters(list);
      if (list.length === 0) {
        setIsCreating(false);
        setPreviewCharId(null);
      } else if (previewCharId === characterId) {
        setPreviewCharId(list[0]?.id ?? null);
        setStageDirIndex(STAGE_SEATS[0]?.defaultDir ?? 0);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleEnterCharacter(char: CharacterSummary) {
    setError(null);
    setBusy(true);
    try {
      await onEnterWorld(char);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function handleLogout() {
    setConfirmDeleteId(null);
    setIsCreating(false);
    setPreviewCharId(null);
    setStoredToken(null);
    setSession(null, null, []);
  }

  // Submit login/register form on Enter even when focus is outside inputs
  useEffect(() => {
    if (isAuthed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key !== 'Enter' && e.code !== 'NumpadEnter') return;
      if (e.isComposing || e.repeat || busyRef.current) return;
      const active = document.activeElement as HTMLElement | null;
      if (active?.id === 'inksnow-auth-submit') return;
      e.preventDefault();
      void submitAuthRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAuthed]);

  // Keyboard shortcuts on the authenticated courtyard stage
  useEffect(() => {
    if (!isAuthed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        return;
      }

      if (isCreating) {
        if (e.key === 'Escape') {
          setIsCreating(false);
        }
        return;
      }

      if (e.key === 'Escape') {
        if (confirmDeleteId) {
          setConfirmDeleteId(null);
        }
        return;
      }

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (characters.length <= 1) return;
        e.preventDefault();
        const currentIdx = Math.max(
          0,
          characters.findIndex((c) => c.id === selectedChar?.id),
        );
        const delta = e.key === 'ArrowLeft' ? -1 : 1;
        const nextIdx = (currentIdx + delta + characters.length) % characters.length;
        const target = characters[nextIdx];
        if (target) {
          selectCharacterOnStage(target.id, true);
        }
        return;
      }

      if (e.key >= '1' && e.key <= '6') {
        const idx = Number(e.key) - 1;
        if (idx >= MAX_CHARACTERS_PER_ACCOUNT) return;
        const target = characters[idx];
        if (target) {
          selectCharacterOnStage(target.id, true);
        } else if (characters.length < MAX_CHARACTERS_PER_ACCOUNT) {
          setIsCreating(true);
        }
        return;
      }

      if (e.key === 'Enter' && selectedChar && !confirmDeleteId && !busy) {
        e.preventDefault();
        void handleEnterCharacter(selectedChar);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAuthed, isCreating, characters, selectedChar, confirmDeleteId, busy]);

  const creationPreviewState = useMemo(() => {
    const tierLv = [1, 10, 20, 40, 60, 100][previewTier];
    const candidateWp = `${selectedSect}_wp_lv${tierLv}`;
    return {
      sect: selectedSect,
      gender: selectedGender,
      jobTier: previewTier,
      faction: previewTier === 0 ? ('none' as const) : previewFaction,
      weaponItemId:
        previewTier >= 1 && ITEM_TEMPLATES[candidateWp]
          ? candidateWp
          : SECT_CONFIGS[selectedSect].starterWeaponId,
      weaponEnhance: [0, 3, 5, 7, 10, 13][previewTier],
      cloakId:
        previewTier === 0
          ? ''
          : previewTier >= 5
            ? 'cloak_lv80'
            : previewTier >= 3
              ? 'cloak_lv40'
              : 'cloak_lv10',
      cloakDye:
        previewTier === 0
          ? ('default' as const)
          : previewFaction === 'righteous'
            ? ('qingyun_blue' as const)
            : ('chixiao_red' as const),
      hideCloak: false,
    };
  }, [selectedSect, selectedGender, previewTier, previewFaction]);

  const selectedWeaponName = selectedChar
    ? getItemDisplayName(
        ITEM_TEMPLATES[
          selectedChar.weaponItemId ?? SECT_CONFIGS[selectedChar.sect].starterWeaponId
        ],
        selectedChar.faction,
      ) || SECT_CONFIGS[selectedChar.sect].weaponLabel
    : '';

  const selectedFactionTone = selectedChar
    ? selectedChar.faction === 'righteous'
      ? 'azure'
      : selectedChar.faction === 'evil'
        ? 'vermilion'
        : 'gold'
    : 'gold';

  return (
    <div
      className={`relative h-full w-full overflow-x-hidden bg-[#141a1d] ${
        isAuthed ? 'overflow-hidden' : 'overflow-y-auto inksnow-scroll'
      }`}
    >
      {/* 定制晴雪春野背景画作（登录页保留微幅呼吸动效；演武台静止锁定石砖脚位） */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <img
          src={isAuthed ? './assets/ui/character_bg.webp' : './assets/ui/login_bg.webp'}
          alt=""
          className={`h-full w-full object-cover object-center ${
            !isAuthed ? 'inksnow-bg-drift' : ''
          }`}
        />
        <div
          className="absolute inset-0"
          style={{
            background: isAuthed
              ? 'linear-gradient(180deg, rgba(16, 22, 26, 0.34) 0%, rgba(16, 22, 26, 0.04) 22%, rgba(16, 22, 26, 0.02) 74%, rgba(15, 20, 24, 0.44) 100%)'
              : 'linear-gradient(95deg, rgba(15, 22, 26, 0.72) 0%, rgba(16, 23, 27, 0.42) 48%, rgba(18, 25, 29, 0.28) 100%)',
          }}
        />
        <FloatingPetals />
      </div>

      {!isAuthed ? (
        /* ===== 登录 / 注册双栏宣纸画卷布局 ===== */
        <main className="relative z-10 mx-auto flex min-h-full w-full max-w-6xl items-center px-6 py-10">
          <div className="grid w-full items-center gap-10 lg:grid-cols-12">
            {/* 左侧主题题款与世界观引语 */}
            <section className="space-y-6 text-[#fffbf2] lg:col-span-7">
              <div className="flex items-center gap-3">
                <SealStamp text="墨雪" tone="vermilion" />
                <span className="font-serif-wuxia text-sm tracking-[0.22em] text-[#f6dfad] drop-shadow">
                  第十届墨雪论剑 · 盛世武林
                </span>
              </div>

              <div>
                <h1 className="font-calligraphy text-6xl tracking-[0.12em] text-[#fffcf5] drop-shadow-[0_6px_22px_rgba(10,16,20,0.68)] sm:text-7xl">
                  {GAME_TITLE}
                </h1>
              </div>
            </section>

            {/* 右侧宣纸登录 / 注册卷轴卡 */}
            <section className="lg:col-span-5">
              <div className="inksnow-paper-card inksnow-fade-up rounded-2xl p-7 sm:p-8">
                <CornerOrnaments tone="bronze" />
                <div className="mb-5 flex items-center justify-between border-b border-[rgba(154,114,54,0.28)] pb-3">
                  <div>
                    <h2 className="font-serif-wuxia text-xl font-bold tracking-wider text-[#1f272b]">
                      {mode === 'login' ? '少侠登榜入镇' : '名录立号启程'}
                    </h2>
                  </div>
                  <SealStamp text={mode === 'login' ? '入籍' : '立契'} tone="vermilion" size="sm" />
                </div>

                {error && (
                  <div
                    role="alert"
                    className="mb-4 rounded-lg border border-[#c84333]/45 bg-[#c84333]/10 px-3.5 py-2 text-xs font-medium text-[#8f2317]"
                  >
                    {error}
                  </div>
                )}

                <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-xl border border-[rgba(154,114,54,0.28)] bg-[#ebe1cd]/80 p-1">
                  <button
                    id="inksnow-tab-login"
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                    }}
                    className={`rounded-lg py-2 text-xs font-semibold tracking-wider transition ${
                      mode === 'login'
                        ? 'inksnow-btn-vermilion'
                        : 'text-[#4f473c] hover:text-[#1f272b]'
                    }`}
                  >
                    账号登录
                  </button>
                  <button
                    id="inksnow-tab-register"
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError(null);
                    }}
                    className={`rounded-lg py-2 text-xs font-semibold tracking-wider transition ${
                      mode === 'register'
                        ? 'inksnow-btn-vermilion'
                        : 'text-[#4f473c] hover:text-[#1f272b]'
                    }`}
                  >
                    注册新账号
                  </button>
                </div>

                <form ref={authFormRef} noValidate onSubmit={handleAuthSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="inksnow-username"
                      className="mb-1.5 block text-xs font-semibold text-[#3f382e]"
                    >
                      江湖名号（3–16 位中英文或数字）
                    </label>
                    <input
                      ref={usernameInputRef}
                      id="inksnow-username"
                      type="text"
                      required
                      autoFocus
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          (e.key === 'Enter' || e.nativeEvent.code === 'NumpadEnter') &&
                          !e.nativeEvent.isComposing &&
                          !e.repeat
                        ) {
                          e.preventDefault();
                          e.stopPropagation();
                          if (!(passwordInputRef.current?.value ?? password)) {
                            passwordInputRef.current?.focus();
                          } else {
                            void submitAuth();
                          }
                        }
                      }}
                      className="inksnow-input-paper w-full rounded-xl px-3.5 py-2.5 text-sm"
                      placeholder="请输入账号名"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="inksnow-password"
                      className="mb-1.5 block text-xs font-semibold text-[#3f382e]"
                    >
                      密令口诀（至少 6 位）
                    </label>
                    <div className="relative">
                      <input
                        ref={passwordInputRef}
                        id="inksnow-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onKeyDown={(e) => {
                          if (
                            (e.key === 'Enter' || e.nativeEvent.code === 'NumpadEnter') &&
                            !e.nativeEvent.isComposing &&
                            !e.repeat
                          ) {
                            e.preventDefault();
                            e.stopPropagation();
                            void submitAuth();
                          }
                        }}
                        className="inksnow-input-paper w-full rounded-xl py-2.5 pl-3.5 pr-14 text-sm"
                        placeholder="请输入密码"
                      />
                      <button
                        type="button"
                        tabIndex={-1}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-[11px] font-medium text-[#6e6456] hover:bg-[#e5dac4] hover:text-[#1f272b]"
                      >
                        {showPassword ? '隐藏' : '显示'}
                      </button>
                    </div>
                  </div>

                  <button
                    id="inksnow-auth-submit"
                    type="submit"
                    disabled={busy}
                    className="inksnow-btn-vermilion w-full rounded-xl py-3 text-sm font-bold tracking-[0.14em] disabled:opacity-50"
                  >
                    {busy
                      ? '驿站核验中...'
                      : mode === 'login'
                        ? '踏入青墨镇'
                        : '立名入江湖'}
                  </button>
                </form>
              </div>
            </section>
          </div>
        </main>
      ) : !isCreating ? (
        /* ===== 状态 A & B：晴雪演武台「六席同台」实景选角舞台 ===== */
        <div className="relative h-full w-full">
          {/* 全屏 2.5D 多席位演武台画布 */}
          <div className="absolute inset-0 z-10">
            <CharacterStageCanvas
              ref={stageRef}
              characters={characters}
              selectedCharId={selectedChar?.id ?? null}
              dirIndex={stageDirIndex}
              animState={stageAnim}
              onDirChange={setStageDirIndex}
              onSelectChar={(id) => selectCharacterOnStage(id, false)}
              onEnterChar={(c) => void handleEnterCharacter(c)}
              onClickEmptySlot={() => {
                if (characters.length < MAX_CHARACTERS_PER_ACCOUNT) {
                  setError(null);
                  setIsCreating(true);
                }
              }}
              onSelectedResolvedChange={setResolvedPreview}
            />
          </div>

          {/* 轻量化周边浮层（不遮挡青石演武台主体） */}
          <div className="pointer-events-none relative z-20 flex h-full w-full flex-col justify-between px-4 py-3 sm:px-6 sm:py-4">
            {/* 顶部精简通栏 */}
            <header className="pointer-events-auto inksnow-stage-glass inksnow-fade-up mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-2.5">
              <CornerOrnaments tone="gold" />
              <div className="flex items-center gap-3">
                <SealStamp text="墨雪" tone="vermilion" size="sm" />
                <div>
                  <h1 className="font-serif-wuxia text-lg font-bold tracking-wider text-[#f6dfad] sm:text-xl">
                    墨雪堂 · 侠客演武台
                  </h1>
                  <p className="text-[11px] text-[#c7bca7]">
                    通行令：<span className="font-semibold text-[#fff8ea]">{account?.username}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2 text-xs text-[#e0d5c1]">
                  <span className="hidden sm:inline">名录席位</span>
                  <div
                    className="flex items-center gap-1"
                    aria-label={`角色槽位 ${characters.length}/${MAX_CHARACTERS_PER_ACCOUNT}`}
                  >
                    {Array.from({ length: MAX_CHARACTERS_PER_ACCOUNT }).map((_, idx) => (
                      <span
                        key={idx}
                        className={`h-2.5 w-2.5 rounded-sm border ${
                          idx < characters.length
                            ? 'border-[#f6dfad] bg-[#d9a74a]'
                            : 'border-[rgba(216,178,108,0.4)] bg-transparent'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="font-semibold text-[#f6dfad]">
                    {characters.length}/{MAX_CHARACTERS_PER_ACCOUNT}
                  </span>
                </div>

                <button
                  id="inksnow-logout-btn"
                  type="button"
                  onClick={handleLogout}
                  className="inksnow-btn-ink rounded-lg px-3 py-1.5 text-xs font-medium"
                >
                  切换账号
                </button>
              </div>
            </header>

            {error && (
              <div
                role="alert"
                className="pointer-events-auto inksnow-stage-glass mx-auto mt-2 max-w-xl rounded-xl border-[#e05a47]/70 px-4 py-2 text-xs font-medium text-[#ffb4a9]"
              >
                {error}
              </div>
            )}

            {/* 中部：空名录轻引导 OR 右侧「侠客行卷」浮卡 */}
            {characters.length === 0 ? (
              <div className="pointer-events-none flex flex-1 flex-col items-center justify-between py-4">
                <div className="inksnow-stage-glass inksnow-fade-up rounded-full px-5 py-2 text-xs font-medium tracking-wider text-[#f6dfad]">
                  名录尚空 · 点击演武台任意虚位拜入六大门派
                </div>

                <div className="pointer-events-auto pb-2">
                  <button
                    id="inksnow-start-create-char"
                    type="button"
                    onClick={() => {
                      setError(null);
                      setIsCreating(true);
                    }}
                    className="inksnow-btn-vermilion rounded-xl px-8 py-3 text-sm font-bold tracking-[0.14em]"
                  >
                    ＋ 拜入江湖 · 创建第一位侠客
                  </button>
                </div>
              </div>
            ) : selectedChar ? (
              <>
                <div className="flex min-h-0 flex-1 items-center justify-end py-2">
                  <aside className="pointer-events-auto inksnow-stage-glass inksnow-fade-up flex max-h-full w-[296px] flex-col gap-3 overflow-y-auto rounded-2xl p-4 xl:w-[316px] inksnow-scroll">
                    <CornerOrnaments tone="gold" />

                    {/* 侠客首行身份 */}
                    <div className="flex items-start justify-between gap-2 border-b border-[rgba(216,178,108,0.2)] pb-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[rgba(216,178,108,0.42)] bg-[#141b1f]/85 text-[#f2cf82]">
                          <SectEmblem sect={selectedChar.sect} className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h2 className="font-serif-wuxia truncate text-base font-bold text-[#fff8ea]">
                              {selectedChar.name}
                            </h2>
                            <SealStamp
                              text={FACTION_LABELS[selectedChar.faction]}
                              tone={selectedFactionTone}
                              size="sm"
                            />
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#cbbda4]">
                            <span className="rounded border border-[rgba(216,178,108,0.3)] bg-[#141b1f]/75 px-1.5 py-0.5 text-[#e8d7b5]">
                              {selectedChar.activeTitle}
                            </span>
                          </div>
                        </div>
                      </div>

                      <span className="inksnow-seal inksnow-seal-gold shrink-0 px-2 py-0.5 text-[11px]">
                        Lv.{selectedChar.level}
                        {selectedChar.paragonLevel > 0 ? ` · 巅${selectedChar.paragonLevel}` : ''}
                      </span>
                    </div>

                    {/* 2×2 精简侠客档案 */}
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl border border-[rgba(216,178,108,0.18)] bg-[#12191d]/65 px-2.5 py-2">
                        <div className="text-[10px] text-[#9e9483]">门派性别</div>
                        <div className="mt-0.5 truncate font-semibold text-[#f4ede0]">
                          {GENDER_LABELS[selectedChar.gender ?? 'male']} · {SECT_LABELS[selectedChar.sect]}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[rgba(216,178,108,0.18)] bg-[#12191d]/65 px-2.5 py-2">
                        <div className="text-[10px] text-[#9e9483]">武学境界</div>
                        <div className="mt-0.5 truncate font-semibold text-[#f4ede0]">
                          {selectedChar.jobTier === 0 ? '0转初入' : `${selectedChar.jobTier}转`}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[rgba(216,178,108,0.18)] bg-[#12191d]/65 px-2.5 py-2">
                        <div className="text-[10px] text-[#9e9483]">当前大域</div>
                        <div className="mt-0.5 truncate font-semibold text-[#f4ede0]">
                          {WORLD_MAPS[selectedChar.mapId]?.name ?? selectedChar.mapId}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[rgba(216,178,108,0.18)] bg-[#12191d]/65 px-2.5 py-2">
                        <div className="text-[10px] text-[#9e9483]">主手神兵</div>
                        <div className="mt-0.5 truncate font-semibold text-[#f6dfad]">
                          {selectedWeaponName}
                          {selectedChar.weaponEnhance ? ` +${selectedChar.weaponEnhance}` : ''}
                        </div>
                      </div>
                    </div>

                    {resolvedPreview?.isFallback && (
                      <div className="rounded-lg border border-[rgba(216,178,108,0.28)] bg-[#10161a]/75 px-2.5 py-1.5 text-[11px] leading-relaxed text-[#dfd0b1]">
                        当前以「{resolvedPreview.key}」试看（专属「{resolvedPreview.requestedKey}」入库后自动升级）
                      </div>
                    )}

                    {/* 统一朝向与姿态控制 */}
                    <div className="space-y-2 border-t border-[rgba(216,178,108,0.18)] pt-2.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1 rounded-lg border border-[rgba(216,178,108,0.26)] bg-[#12191d]/75 px-1.5 py-0.5">
                          <button
                            type="button"
                            onClick={() => setStageDirIndex((d) => (d + 7) % 8)}
                            className="rounded px-1.5 py-0.5 text-[#f2cf82] hover:bg-white/10"
                            title="逆时针转身"
                          >
                            ↺
                          </button>
                          <span className="min-w-9 text-center font-medium text-[#eee5d4]">
                            {DIR_LABELS[stageDirIndex]}
                          </span>
                          <button
                            type="button"
                            onClick={() => setStageDirIndex((d) => (d + 1) % 8)}
                            className="rounded px-1.5 py-0.5 text-[#f2cf82] hover:bg-white/10"
                            title="顺时针转身"
                          >
                            ↻
                          </button>
                        </div>
                        <span className="text-[10px] text-[#afa38e]">
                          拖拽转身 · 双击进服
                        </span>
                      </div>

                      <div className="grid grid-cols-4 gap-1 rounded-xl border border-[rgba(216,178,108,0.24)] bg-[#12191d]/75 p-1 text-[11px]">
                        {PREVIEW_ANIM_STATES.map((st) => (
                          <button
                            key={st.key}
                            type="button"
                            onClick={() => {
                              setStageAnim(st.key);
                              if (st.key === 'slash') {
                                stageRef.current?.playSlashShowcase();
                              }
                            }}
                            className={`rounded-lg py-1 transition ${
                              stageAnim === st.key
                                ? 'bg-[#d9a74a] font-bold text-[#141a1d]'
                                : 'text-[#ddd2be] hover:bg-white/10'
                            }`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 删除侠客二次确认 */}
                    <div className="border-t border-[rgba(216,178,108,0.16)] pt-2.5">
                      {confirmDeleteId === selectedChar.id ? (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-[#ffb4a9]">确认移除名录？</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeleteCharacter(selectedChar.id)}
                              className="inksnow-btn-vermilion rounded-lg px-2.5 py-1 text-xs font-semibold"
                            >
                              确认删除
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmDeleteId(null)}
                              className="inksnow-btn-ink rounded-lg px-2.5 py-1 text-xs"
                            >
                              取消
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[#8e8474]">键位 ←/→ · 1–6 · Enter</span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteId(selectedChar.id)}
                            className="rounded px-2 py-1 text-[#e08b7e] transition hover:bg-[#c84333]/15 hover:text-[#ffb4a9]"
                          >
                            删除侠客
                          </button>
                        </div>
                      )}
                    </div>
                  </aside>
                </div>

                {/* 底部唯一居中主出征按钮 */}
                <footer className="pointer-events-none flex justify-center pb-3">
                  <button
                    id="inksnow-enter-world-btn"
                    type="button"
                    disabled={busy}
                    onClick={() => void handleEnterCharacter(selectedChar)}
                    className="pointer-events-auto inksnow-btn-enter-world font-serif-wuxia relative inline-flex items-center gap-3 overflow-hidden rounded-2xl px-12 py-3.5 text-base font-extrabold tracking-[0.16em] text-[#fff9ec] disabled:opacity-50 sm:text-lg"
                  >
                    <span aria-hidden="true" className="text-xs text-[#f6dfad]">◆</span>
                    <span>以「{selectedChar.name}」踏入江湖</span>
                    <span aria-hidden="true" className="text-xs text-[#f6dfad]">◆</span>
                  </button>
                </footer>
              </>
            ) : null}
          </div>
        </div>
      ) : (
        /* ===== 状态 C：六宗拜师殿 · 透明演武台试穿创角 ===== */
        <main className="relative z-20 mx-auto flex h-full w-full max-w-[1440px] flex-col gap-3 px-4 py-3 sm:px-6 sm:py-4">
          <header className="inksnow-stage-glass inksnow-fade-up flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-2.5">
            <CornerOrnaments tone="gold" />
            <div className="flex items-center gap-3">
              <SealStamp text="墨雪" tone="vermilion" size="sm" />
              <div>
                <h1 className="font-serif-wuxia text-lg font-bold tracking-wider text-[#f6dfad] sm:text-xl">
                  墨雪堂 · 六宗拜师殿
                </h1>
                <p className="text-[11px] text-[#c7bca7]">
                  通行令：<span className="font-semibold text-[#fff8ea]">{account?.username}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2 text-xs text-[#e0d5c1]">
                <span className="hidden sm:inline">名录席位</span>
                <div
                  className="flex items-center gap-1"
                  aria-label={`角色槽位 ${characters.length}/${MAX_CHARACTERS_PER_ACCOUNT}`}
                >
                  {Array.from({ length: MAX_CHARACTERS_PER_ACCOUNT }).map((_, idx) => (
                    <span
                      key={idx}
                      className={`h-2.5 w-2.5 rounded-sm border ${
                        idx < characters.length
                          ? 'border-[#f6dfad] bg-[#d9a74a]'
                          : 'border-[rgba(216,178,108,0.4)] bg-transparent'
                      }`}
                    />
                  ))}
                </div>
                <span className="font-semibold text-[#f6dfad]">
                  {characters.length}/{MAX_CHARACTERS_PER_ACCOUNT}
                </span>
              </div>

              <button
                id="inksnow-logout-btn"
                type="button"
                onClick={handleLogout}
                className="inksnow-btn-ink rounded-lg px-3 py-1.5 text-xs font-medium"
              >
                切换账号
              </button>
            </div>
          </header>

          {error && (
            <div
              role="alert"
              className="inksnow-stage-glass rounded-xl border-[#e05a47]/70 px-4 py-2 text-xs font-medium text-[#ffb4a9]"
            >
              {error}
            </div>
          )}

          <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
            {/* 左侧浮卡：择宗与男女侠切换 */}
            <section className="inksnow-paper-card inksnow-scroll flex w-full shrink-0 flex-col justify-between overflow-y-auto rounded-2xl p-4 lg:w-[348px] xl:w-[368px]">
              <CornerOrnaments tone="bronze" />
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(154,114,54,0.25)] pb-2.5">
                  <div>
                    <h2 className="font-serif-wuxia text-base font-bold text-[#1f272b]">
                      六大门派 · 择宗
                    </h2>
                    <p className="text-[11px] text-[#665d50]">点选门派，演武台即刻试穿</p>
                  </div>
                  <div className="flex items-center gap-1 rounded-xl border border-[rgba(154,114,54,0.3)] bg-[#ebe1cd]/80 p-1">
                    {ALL_GENDERS.map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setSelectedGender(g)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                          selectedGender === g
                            ? 'inksnow-btn-vermilion'
                            : 'text-[#5a5042] hover:text-[#1f272b]'
                        }`}
                      >
                        {GENDER_LABELS[g]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  {ALL_SECT_IDS.map((sectId) => {
                    const cfg = SECT_CONFIGS[sectId];
                    const active = selectedSect === sectId;
                    return (
                      <button
                        key={sectId}
                        type="button"
                        onClick={() => setSelectedSect(sectId)}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                          active
                            ? 'border-[#c84333] bg-[#fffaf0] shadow-[0_6px_16px_rgba(200,67,51,0.16)]'
                            : 'border-[rgba(154,114,54,0.28)] bg-[#f7efde]/70 hover:border-[rgba(154,114,54,0.62)] hover:bg-[#fffaf0]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                              active
                                ? 'border-[#c84333]/40 bg-[#c84333]/10 text-[#c84333]'
                                : 'border-[rgba(154,114,54,0.28)] bg-[#efe5d1] text-[#8c672a]'
                            }`}
                          >
                            <SectEmblem sect={sectId} className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-[#1f272b]">{cfg.name}</div>
                            <div className="line-clamp-1 text-[11px] text-[#60574a]">
                              {cfg.summary}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold ${
                            active
                              ? 'bg-[#c84333]/12 text-[#a72f22]'
                              : 'bg-[#e7dcc4] text-[#5e5548]'
                          }`}
                        >
                          {cfg.weaponLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* 选中门派诗诀与简介（单次清晰渲染） */}
                <div className="mt-3 rounded-xl border border-[rgba(154,114,54,0.24)] bg-[#f3ead6]/80 p-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-l-2 border-[#c84333]/75 pl-2.5 font-serif-wuxia text-xs font-semibold tracking-[0.12em] text-[#2b241c]">
                    <span>{activeSectCfg.poem[0]}</span>
                    <span>{activeSectCfg.poem[1]}</span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#4a4236]">
                    {activeSectCfg.summary}
                  </p>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-[rgba(154,114,54,0.22)] pt-3">
                <button
                  id="inksnow-back-to-roster"
                  type="button"
                  onClick={() => setIsCreating(false)}
                  className="inksnow-btn-paper rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  ← 返回演武台
                </button>
                <span className="text-[11px] text-[#665d50]">Lv.10 分青云 / 赤霄</span>
              </div>
            </section>

            {/* 右侧透明晴雪演武台试穿舞台 */}
            <section className="flex min-h-0 flex-1 flex-col justify-between gap-2">
              {/* 顶部转职与阵营试穿条 */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inksnow-stage-glass flex flex-wrap items-center gap-1 rounded-xl p-1.5">
                  {(
                    [
                      [0, '0转初入'],
                      [1, '一转'],
                      [2, '二转'],
                      [3, '三转'],
                      [4, '四转'],
                      [5, '五转'],
                    ] as const
                  ).map(([t, label]) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setPreviewTier(t)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                        previewTier === t
                          ? t === 0
                            ? 'inksnow-btn-gold'
                            : previewFaction === 'righteous'
                              ? 'inksnow-btn-azure'
                              : 'inksnow-btn-vermilion'
                          : 'inksnow-btn-ink text-[#d6cbb7]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  <span className="mx-0.5 h-4 w-px bg-[rgba(216,178,108,0.28)]" />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewFaction('righteous');
                      if (previewTier === 0) setPreviewTier(1);
                    }}
                    className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                      previewTier >= 1 && previewFaction === 'righteous'
                        ? 'inksnow-btn-azure'
                        : 'inksnow-btn-ink text-[#9de1f5]'
                    }`}
                  >
                    青云
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewFaction('evil');
                      if (previewTier === 0) setPreviewTier(1);
                    }}
                    className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                      previewTier >= 1 && previewFaction === 'evil'
                        ? 'inksnow-btn-vermilion'
                        : 'inksnow-btn-ink text-[#f8b4a9]'
                    }`}
                  >
                    赤霄
                  </button>
                </div>

                <div className="inksnow-stage-glass hidden items-center gap-2 rounded-xl px-3 py-1.5 text-[11px] text-[#e6dac4] sm:flex">
                  <span className="font-semibold text-[#f6dfad]">
                    {GENDER_LABELS[selectedGender]} · {SECT_LABELS[selectedSect]}
                  </span>
                  <span className="text-[#9e9483]">|</span>
                  <span>左右拖拽 8向转身</span>
                </div>
              </div>

              {/* 中部透明演武台人物展示（无黑盒子） */}
              <div className="relative min-h-[260px] flex-1">
                <CharacterPreviewCanvas
                  ref={previewRef}
                  state={creationPreviewState}
                  transparent
                  showControls
                  onResolvedChange={setResolvedPreview}
                />
                {resolvedPreview?.isFallback && (
                  <div className="pointer-events-none inksnow-stage-glass absolute left-2 top-2 z-10 rounded-lg px-3 py-1 text-[11px] text-[#e5d5b3]">
                    当前使用「{resolvedPreview.key}」试看（专属「{resolvedPreview.requestedKey}」入库后自动升级）
                  </div>
                )}
              </div>

              {/* 底部题名拜入表单（唯一 name 输入框） */}
              <form
                onSubmit={handleCreateCharacter}
                className="inksnow-stage-glass flex flex-col gap-2.5 rounded-2xl p-3 sm:flex-row"
              >
                <input
                  id="inksnow-new-char-name"
                  type="text"
                  required
                  value={newCharName}
                  onChange={(e) => setNewCharName(e.target.value)}
                  placeholder={`输入侠客名号（2–10 位 · ${GENDER_LABELS[selectedGender]} ${SECT_LABELS[selectedSect]}）`}
                  className="inksnow-input-ink flex-1 rounded-xl px-4 py-2.5 text-sm"
                />
                <button
                  id="inksnow-create-char-submit"
                  type="submit"
                  disabled={busy}
                  className="inksnow-btn-vermilion rounded-xl px-7 py-2.5 text-sm font-bold tracking-wider disabled:opacity-50"
                >
                  确认拜入「{SECT_LABELS[selectedSect]}」
                </button>
              </form>
            </section>
          </div>
        </main>
      )}
    </div>
  );
}
