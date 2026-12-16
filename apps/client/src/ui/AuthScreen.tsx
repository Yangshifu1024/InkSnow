import { useMemo, useRef, useState, type FormEvent } from 'react';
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
  type CharacterSummary,
  type Gender,
  type ResolvedCharacterModel,
  type SectId,
} from '@inksnow/shared';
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
  const previewRef = useRef<CharacterPreviewHandle | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(notice);

  const isAuthed = Boolean(token && account);

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const auth =
        mode === 'login'
          ? await loginAccount(username, password)
          : await registerAccount(username, password);
      const list = await fetchCharacters(auth.token);
      setSession(auth.token, auth.account, list);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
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
      setPreviewCharId(created.id);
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

  const activeSectCfg = SECT_CONFIGS[selectedSect];
  const selectedChar =
    !isCreating && characters.length > 0
      ? (characters.find((c) => c.id === previewCharId) ?? characters[0] ?? null)
      : null;

  const previewState = useMemo(() => {
    if (selectedChar) {
      return {
        sect: selectedChar.sect,
        gender: selectedChar.gender ?? 'male',
        jobTier: selectedChar.jobTier,
        faction: selectedChar.faction,
        weaponItemId:
          selectedChar.weaponItemId ?? SECT_CONFIGS[selectedChar.sect].starterWeaponId,
        weaponEnhance: selectedChar.weaponEnhance ?? 0,
        cloakId: selectedChar.cloakId ?? (selectedChar.jobTier >= 1 ? 'cloak_lv10' : ''),
        cloakDye: selectedChar.cloakDye,
        hideCloak: selectedChar.hideCloak,
      };
    }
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
  }, [selectedChar, selectedSect, selectedGender, previewTier, previewFaction]);

  return (
    <div className="relative h-full w-full overflow-y-auto overflow-x-hidden bg-[#141a1d] inksnow-scroll">
      {/* 定制晴雪春野背景画作 + 微幅呼吸动效 */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <img
          src={isAuthed ? './assets/ui/character_bg.webp' : './assets/ui/login_bg.webp'}
          alt=""
          className="inksnow-bg-drift h-full w-full object-cover object-center"
        />
        <div
          className="absolute inset-0"
          style={{
            background: isAuthed
              ? 'linear-gradient(180deg, rgba(16, 22, 26, 0.56) 0%, rgba(16, 22, 26, 0.34) 45%, rgba(15, 20, 24, 0.68) 100%)'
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
                <p className="font-serif-wuxia mt-3 text-xl tracking-[0.28em] text-[#f4e4c1] drop-shadow-[0_2px_10px_rgba(10,16,20,0.7)] sm:text-2xl">
                  春野映雪，墨染江湖
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-sm text-[#f4ede0]/95 drop-shadow">
                <span className="font-serif-wuxia tracking-wider">青墨晴野</span>
                <span className="text-[#d9a74a]">·</span>
                <span className="font-serif-wuxia tracking-wider">六宗武谱</span>
                <span className="text-[#d9a74a]">·</span>
                <span className="font-serif-wuxia tracking-wider">百炼无损</span>
              </div>

              <div className="max-w-lg border-l-2 border-[#d9a74a]/75 pl-4 text-sm leading-relaxed text-[#f4ede0]/90 drop-shadow-[0_2px_8px_rgba(10,16,20,0.7)]">
                「镇内煮酒摆摊，镇外快意论剑。」
                <br />
                从四季桃花的青墨镇启程，择定青云正盟或赤霄豪盟，执六绝神兵闯荡十域江湖。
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
                    <p className="mt-0.5 text-xs text-[#665d50]">
                      青墨驿站通行令 · 支持四位侠客存档
                    </p>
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

                <form onSubmit={handleAuthSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="inksnow-username"
                      className="mb-1.5 block text-xs font-semibold text-[#3f382e]"
                    >
                      江湖名号（3–16 位中英文或数字）
                    </label>
                    <input
                      id="inksnow-username"
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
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
                        id="inksnow-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="inksnow-input-paper w-full rounded-xl py-2.5 pl-3.5 pr-14 text-sm"
                        placeholder="请输入密码"
                      />
                      <button
                        type="button"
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

                <div className="mt-5 border-t border-[rgba(154,114,54,0.24)] pt-3 text-center text-[11px] text-[#6a6052]">
                  《墨雪盟约》护持 · 淬锋永不碎装 · 同部位 0 碎银无损继承
                </div>
              </div>
            </section>
          </div>
        </main>
      ) : (
        /* ===== 墨雪堂 · 选角与六大门派拜师殿 ===== */
        <main className="relative z-10 mx-auto flex min-h-full w-full max-w-[1440px] flex-col justify-center gap-4 px-6 py-5">
          {/* 顶部松烟漆器账号栏 */}
          <header className="inksnow-lacquer-panel inksnow-fade-up flex flex-wrap items-center justify-between gap-4 rounded-2xl px-7 py-4">
            <CornerOrnaments tone="gold" />
            <div className="flex items-center gap-3.5">
              <SealStamp text="墨雪" tone="vermilion" />
              <div>
                <h1 className="font-serif-wuxia text-2xl font-bold tracking-wider text-[#f6dfad]">
                  墨雪堂 · 侠客名录
                </h1>
                <p className="text-xs text-[#b6aa96]">
                  通行令：<span className="font-semibold text-[#f4ede0]">{account?.username}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2 text-xs text-[#d6cbb7]">
                <span>名录席位</span>
                <div className="flex items-center gap-1" aria-label={`角色槽位 ${characters.length}/${MAX_CHARACTERS_PER_ACCOUNT}`}>
                  {Array.from({ length: MAX_CHARACTERS_PER_ACCOUNT }).map((_, idx) => (
                    <span
                      key={idx}
                      className={`h-2.5 w-2.5 rounded-sm border ${
                        idx < characters.length
                          ? 'border-[#f6dfad] bg-[#d9a74a]'
                          : 'border-[rgba(216,178,108,0.35)] bg-transparent'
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
                className="inksnow-btn-ink rounded-lg px-3.5 py-1.5 text-xs font-medium"
              >
                切换账号
              </button>
            </div>
          </header>

          {error && (
            <div
              role="alert"
              className="inksnow-lacquer-panel rounded-xl border-[#e05a47]/65 px-4 py-2.5 text-xs font-medium text-[#ffb4a9]"
            >
              {error}
            </div>
          )}

          {isCreating ? (
            /* ===== 状态 C：竖排择宗 + C 位大尺寸 3D 拜师试看 ===== */
            <div className="grid gap-5 lg:grid-cols-12">
              <section className="inksnow-paper-card flex flex-col justify-between rounded-2xl p-4 sm:p-5 lg:col-span-4">
                <CornerOrnaments tone="bronze" />
                <div>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(154,114,54,0.25)] pb-3">
                    <div>
                      <h2 className="font-serif-wuxia text-base font-bold text-[#1f272b]">
                        六大门派 · 择宗
                      </h2>
                      <p className="text-[11px] text-[#665d50]">点选门派，右侧即刻试穿</p>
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

                  <div className="flex flex-col gap-2">
                    {ALL_SECT_IDS.map((sectId) => {
                      const cfg = SECT_CONFIGS[sectId];
                      const active = selectedSect === sectId;
                      return (
                        <button
                          key={sectId}
                          type="button"
                          onClick={() => setSelectedSect(sectId)}
                          className={`flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition ${
                            active
                              ? 'border-[#c84333] bg-[#fffaf0] shadow-[0_6px_16px_rgba(200,67,51,0.16)]'
                              : 'border-[rgba(154,114,54,0.28)] bg-[#f7efde]/70 hover:border-[rgba(154,114,54,0.62)] hover:bg-[#fffaf0]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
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
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[rgba(154,114,54,0.22)] pt-3">
                  <button
                    id="inksnow-back-to-roster"
                    type="button"
                    onClick={() => setIsCreating(false)}
                    className="inksnow-btn-paper rounded-lg px-3 py-1.5 text-xs font-semibold"
                  >
                    {characters.length > 0 ? '← 返回侠客选角' : '← 返回提示页'}
                  </button>
                  <span className="text-[11px] text-[#665d50]">Lv.10 分青云 / 赤霄</span>
                </div>
              </section>

              <section className="inksnow-lacquer-panel flex flex-col justify-between rounded-2xl p-4 sm:p-5 lg:col-span-8">
                <CornerOrnaments tone="gold" />
                <div>
                  <div className="mb-3 flex flex-wrap items-start justify-between gap-3 border-b border-[rgba(216,178,108,0.2)] pb-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-serif-wuxia text-lg font-bold text-[#f6dfad]">
                          拜师试看 · {GENDER_LABELS[selectedGender]} {SECT_LABELS[selectedSect]}
                        </h2>
                        <span className="rounded-md border border-[rgba(216,178,108,0.34)] bg-[#141b1f]/80 px-2 py-0.5 text-[11px] text-[#e5d5b3]">
                          专精兵器：{activeSectCfg.weaponLabel}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#b6aa96]">{activeSectCfg.summary}</p>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-0.5 rounded-r-lg border-l-2 border-[#c84333]/70 bg-[#f3ead6]/80 px-3 py-2 font-serif-wuxia text-[13px] tracking-[0.14em] text-[#2b241c]">
                      <span>{activeSectCfg.poem[0]}</span>
                      <span>{activeSectCfg.poem[1]}</span>
                    </div>
                    <p className="mt-2 leading-relaxed text-[#5c5448]">{activeSectCfg.summary}</p>
                  </div>

                  <div className="flex flex-col gap-2.5 sm:flex-row">
                    <input
                      id="inksnow-new-char-name"
                      type="text"
                      required
                      value={newCharName}
                      onChange={(e) => setNewCharName(e.target.value)}
                      placeholder={`输入侠客名号（2–10 位 · ${SECT_LABELS[selectedSect]}）`}
                      className="inksnow-input-paper flex-1 rounded-xl px-3.5 py-2.5 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => previewRef.current?.playSlashShowcase()}
                      className="inksnow-btn-gold shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-bold"
                    >
                      演示招式
                    </button>
                  </div>

                  <div className="relative h-[440px] w-full overflow-hidden rounded-xl border border-[rgba(216,178,108,0.32)] bg-[#141e25] sm:h-[500px] lg:h-[540px]">
                    <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-1 rounded-xl border border-[rgba(216,178,108,0.22)] bg-[#0f161a]/75 p-1.5 backdrop-blur-sm">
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

                    <div className="pointer-events-none absolute right-3.5 top-3.5 z-10 hidden rounded-lg bg-[#0f161a]/65 px-2.5 py-1 text-[11px] text-[#b6aa96] backdrop-blur-sm sm:block">
                      左右拖拽 8向转身 · 点击切换动作
                    </div>

                    <CharacterPreviewCanvas
                      ref={previewRef}
                      state={previewState}
                      onResolvedChange={setResolvedPreview}
                    />
                    {resolvedPreview?.isFallback && (
                      <div className="pointer-events-none absolute left-3.5 top-14 z-10 rounded-lg border border-[rgba(216,178,108,0.32)] bg-[#10161a]/80 px-3 py-1 text-[11px] text-[#e5d5b3] backdrop-blur-sm">
                        当前使用「{resolvedPreview.key}」试看（专属模型「{resolvedPreview.requestedKey}」入库后自动替换）
                      </div>
                    )}
                  </div>
                </div>

                <form
                  onSubmit={handleCreateCharacter}
                  className="mt-4 flex flex-col gap-2.5 border-t border-[rgba(216,178,108,0.18)] pt-3.5 sm:flex-row"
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
          ) : characters.length === 0 ? (
            /* ===== 状态 A：名录尚空 · 无角色提示创建 ===== */
            <div className="mx-auto w-full max-w-2xl py-4">
              <section className="inksnow-paper-card inksnow-fade-up rounded-2xl p-8 text-center sm:p-10">
                <CornerOrnaments tone="bronze" />
                <div className="mb-3 flex justify-center">
                  <SealStamp text="初入" tone="vermilion" />
                </div>
                <h2 className="font-serif-wuxia text-2xl font-bold tracking-wider text-[#1f272b]">
                  名录尚空 · 尚未创建江湖侠客
                </h2>
                <p className="mx-auto mt-2.5 max-w-md text-xs leading-relaxed text-[#5b554b] sm:text-sm">
                  当前通行令「{account?.username}」下暂无已名录侠客。请前往六大门派拜师殿，自由试看男女侠客与多阶战袍后题名入江湖。
                </p>

                <div className="mx-auto mt-6 grid max-w-md grid-cols-4 gap-2.5">
                  {(['壹', '贰', '叁', '肆'] as const).map((label) => (
                    <div
                      key={label}
                      className="rounded-xl border border-dashed border-[rgba(154,114,54,0.42)] bg-[#f7efde]/60 py-3 text-center"
                    >
                      <div className="text-xs font-bold text-[#8c672a]">虚位 · {label}</div>
                      <div className="mt-0.5 text-[10px] text-[#7a7060]">待题名</div>
                    </div>
                  ))}
                </div>

                <div className="mt-7 flex justify-center">
                  <button
                    id="inksnow-start-create-char"
                    type="button"
                    onClick={() => setIsCreating(true)}
                    className="inksnow-btn-vermilion rounded-xl px-8 py-3 text-sm font-bold tracking-[0.14em]"
                  >
                    ＋ 立即创建第一位侠客
                  </button>
                </div>
              </section>
            </div>
          ) : selectedChar ? (
            /* ===== 状态 B：已有角色 · 左侧名录点选 + 右侧专属选中试看 ===== */
            <div className="grid gap-5 lg:min-h-[660px] lg:grid-cols-12">
              <section className="inksnow-lacquer-panel flex flex-col justify-between rounded-2xl p-6 lg:col-span-4">
                <CornerOrnaments tone="gold" />
                <div>
                  <div className="mb-4 flex items-center justify-between border-b border-[rgba(216,178,108,0.2)] pb-3">
                    <h2 className="font-serif-wuxia text-lg font-bold tracking-wide text-[#f6dfad]">
                      已名录侠客
                    </h2>
                    <span className="text-[11px] text-[#b6aa96]">点击试看 · 一键出征</span>
                  </div>

                  <div className="grid gap-3">
                    {characters.map((char) => {
                      const factionTone =
                        char.faction === 'righteous'
                          ? 'azure'
                          : char.faction === 'evil'
                            ? 'vermilion'
                            : 'gold';
                      const isConfirming = confirmDeleteId === char.id;
                      const isSelected = selectedChar.id === char.id;
                      return (
                        <div
                          key={char.id}
                          onClick={() => setPreviewCharId(char.id)}
                          className={`inksnow-lacquer-subcard flex cursor-pointer flex-col justify-between rounded-xl p-3.5 transition ${
                            isSelected
                              ? 'border-[#f2cf82] bg-[#d9a74a]/14 shadow-[0_0_16px_rgba(217,167,74,0.2)]'
                              : 'hover:border-[rgba(242,207,130,0.46)]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex items-center gap-2.5">
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[rgba(216,178,108,0.38)] bg-[#141b1f] text-[#f2cf82]">
                                <SectEmblem sect={char.sect} className="h-5 w-5" />
                              </div>
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-serif-wuxia text-base font-bold text-[#fff8ea]">
                                    {char.name}
                                  </span>
                                  {isSelected && (
                                    <span className="rounded bg-[#f2cf82]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#f6dfad]">
                                      当前试看
                                    </span>
                                  )}
                                  <SealStamp
                                    text={FACTION_LABELS[char.faction]}
                                    tone={factionTone}
                                    size="sm"
                                  />
                                </div>
                                <div className="mt-1 text-xs text-[#b6aa96]">
                                  {GENDER_LABELS[char.gender ?? 'male']} · {SECT_LABELS[char.sect]} ·{' '}
                                  {WORLD_MAPS[char.mapId]?.name ?? char.mapId}
                                </div>
                              </div>
                            </div>

                            <span className="inksnow-seal inksnow-seal-gold shrink-0 px-2 py-0.5 text-[11px]">
                              Lv.{char.level}
                              {char.paragonLevel > 0 ? ` · 巅${char.paragonLevel}` : ''}
                            </span>
                          </div>

                          <div
                            className="mt-3 flex items-center gap-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleEnterCharacter(char)}
                              className="inksnow-btn-gold flex-1 rounded-lg py-1.5 text-xs font-bold tracking-wider disabled:opacity-50"
                            >
                              踏入江湖
                            </button>

                            {isConfirming ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleDeleteCharacter(char.id)}
                                  className="inksnow-btn-vermilion rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                                >
                                  确认删除
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="inksnow-btn-ink rounded-lg px-2.5 py-1.5 text-xs"
                                >
                                  取消
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteId(char.id)}
                                className="inksnow-btn-ink rounded-lg px-3 py-1.5 text-xs text-[#e08b7e] hover:border-[#e05a47]/60 hover:text-[#ffb4a9]"
                              >
                                删除
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {characters.length < MAX_CHARACTERS_PER_ACCOUNT && (
                  <div className="mt-4 border-t border-[rgba(216,178,108,0.18)] pt-4">
                    <button
                      id="inksnow-start-create-char"
                      type="button"
                      onClick={() => setIsCreating(true)}
                      className="inksnow-btn-vermilion w-full rounded-xl py-3 text-sm font-bold tracking-wider"
                    >
                      ＋ 创建新侠客（还可建 {MAX_CHARACTERS_PER_ACCOUNT - characters.length} 位）
                    </button>
                  </div>
                )}
              </section>

              <section className="inksnow-lacquer-panel flex flex-col justify-between rounded-2xl p-6 lg:col-span-8">
                <CornerOrnaments tone="gold" />
                <div className="flex flex-1 flex-col">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(216,178,108,0.2)] pb-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-serif-wuxia text-xl font-bold text-[#f6dfad]">
                          选中试看 · {selectedChar.name}
                        </h2>
                        <span className="rounded-md border border-[rgba(216,178,108,0.34)] bg-[#141b1f]/80 px-2 py-0.5 text-[11px] text-[#e5d5b3]">
                          {selectedChar.activeTitle}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#b6aa96]">
                        {GENDER_LABELS[selectedChar.gender ?? 'male']} · {SECT_LABELS[selectedChar.sect]} ·{' '}
                        {selectedChar.jobTier === 0 ? '0转初入' : `${selectedChar.jobTier}转`} ·{' '}
                        {FACTION_LABELS[selectedChar.faction]} · Lv.{selectedChar.level}
                        {selectedChar.paragonLevel > 0 ? ` · 巅峰${selectedChar.paragonLevel}` : ''} ·{' '}
                        {WORLD_MAPS[selectedChar.mapId]?.name ?? selectedChar.mapId}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => previewRef.current?.playSlashShowcase()}
                      className="inksnow-btn-gold rounded-lg px-4 py-2 text-xs font-bold"
                    >
                      演示招式
                    </button>
                  </div>

                  <div className="relative min-h-[420px] w-full flex-1 overflow-hidden rounded-xl border border-[rgba(216,178,108,0.32)] bg-[#141e25] sm:min-h-[500px] lg:min-h-[540px]">
                    <CharacterPreviewCanvas
                      ref={previewRef}
                      state={previewState}
                      onResolvedChange={setResolvedPreview}
                    />
                    {resolvedPreview?.isFallback && (
                      <div className="pointer-events-none absolute left-3.5 top-3.5 z-10 rounded-lg border border-[rgba(216,178,108,0.32)] bg-[#10161a]/80 px-3 py-1 text-[11px] text-[#e5d5b3] backdrop-blur-sm">
                        当前使用「{resolvedPreview.key}」试看（专属模型「{resolvedPreview.requestedKey}」入库后自动升级）
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[rgba(216,178,108,0.18)] pt-4">
                  <span className="text-xs text-[#b6aa96]">
                    鼠标拖拽 360° 旋转观赏 · 滚轮缩放 · 已实时同步当前战袍与主手神兵
                  </span>
                  <button
                    id="inksnow-enter-world-btn"
                    type="button"
                    disabled={busy}
                    onClick={() => void handleEnterCharacter(selectedChar)}
                    className="inksnow-btn-gold rounded-xl px-8 py-2.5 text-sm font-bold tracking-wider disabled:opacity-50"
                  >
                    以「{selectedChar.name}」踏入江湖
                  </button>
                </div>
              </section>
            </div>
          ) : null}
        </main>
      )}
    </div>
  );
}
