import { useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ALL_GENDERS,
  ALL_SECT_IDS,
  FACTION_LABELS,
  GAME_TITLE,
  GENDER_LABELS,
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
  const [previewStage, setPreviewStage] = useState<'t0' | 't1_righteous' | 't1_evil'>('t0');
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
      if (previewCharId === characterId) {
        setPreviewCharId(null);
      }
      const list = await fetchCharacters(token);
      setCharacters(list);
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
    setPreviewCharId(null);
    setStoredToken(null);
    setSession(null, null, []);
  }

  const activeSectCfg = SECT_CONFIGS[selectedSect];
  const previewChar = previewCharId
    ? characters.find((c) => c.id === previewCharId) ?? null
    : null;

  const previewState = useMemo(() => {
    if (previewChar) {
      return {
        sect: previewChar.sect,
        gender: previewChar.gender ?? 'male',
        jobTier: previewChar.jobTier,
        faction: previewChar.faction,
        weaponItemId: SECT_CONFIGS[previewChar.sect].starterWeaponId,
        cloakId: previewChar.jobTier >= 1 ? 'cloak_lv10' : '',
        cloakDye: previewChar.cloakDye,
        hideCloak: previewChar.hideCloak,
      };
    }
    return {
      sect: selectedSect,
      gender: selectedGender,
      jobTier: previewStage === 't0' ? 0 : 1,
      faction:
        previewStage === 't1_righteous'
          ? ('righteous' as const)
          : previewStage === 't1_evil'
            ? ('evil' as const)
            : ('none' as const),
      weaponItemId: SECT_CONFIGS[selectedSect].starterWeaponId,
      cloakId: previewStage === 't0' ? '' : 'cloak_lv10',
      cloakDye:
        previewStage === 't1_righteous'
          ? ('qingyun_blue' as const)
          : previewStage === 't1_evil'
            ? ('chixiao_red' as const)
            : ('default' as const),
      hideCloak: false,
    };
  }, [previewChar, selectedSect, selectedGender, previewStage]);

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
        <main className="relative z-10 mx-auto flex min-h-full w-full max-w-6xl flex-col justify-center gap-3.5 px-5 py-3.5">
          {/* 顶部松烟漆器账号栏 */}
          <header className="inksnow-lacquer-panel inksnow-fade-up flex flex-wrap items-center justify-between gap-4 rounded-2xl px-6 py-4">
            <CornerOrnaments tone="gold" />
            <div className="flex items-center gap-3.5">
              <SealStamp text="墨雪" tone="vermilion" />
              <div>
                <h1 className="font-serif-wuxia text-xl font-bold tracking-wider text-[#f6dfad]">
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

          {/* 主体布局：左列已有角色名录 + 右侧 3D 展示台 & 六大门派创角殿 */}
          <div className="grid gap-4 lg:grid-cols-12">
            <section className="inksnow-lacquer-panel rounded-2xl p-5 lg:col-span-4">
              <CornerOrnaments tone="gold" />
              <div className="mb-4 flex items-center justify-between border-b border-[rgba(216,178,108,0.2)] pb-3">
                <h2 className="font-serif-wuxia text-base font-bold tracking-wide text-[#f6dfad]">
                  已名录侠客
                </h2>
                <span className="text-[11px] text-[#b6aa96]">点选预览 · 踏入江湖</span>
              </div>

              {characters.length === 0 ? (
                <div className="inksnow-lacquer-subcard rounded-xl p-8 text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[rgba(216,178,108,0.35)] bg-[#1d272c] text-[#f2cf82]">
                    <SectEmblem sect={selectedSect} className="h-6 w-6" />
                  </div>
                  <p className="font-serif-wuxia text-sm font-bold text-[#f4ede0]">
                    名录尚空，静候少侠题名
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#b6aa96]">
                    请在右侧六大门派择一拜入，即可携初阶兵器与行囊踏入阳光青野「青墨镇」。
                  </p>
                </div>
              ) : (
                <div className="grid gap-3">
                  {characters.map((char) => {
                    const factionTone =
                      char.faction === 'righteous'
                        ? 'azure'
                        : char.faction === 'evil'
                          ? 'vermilion'
                          : 'gold';
                    const isConfirming = confirmDeleteId === char.id;
                    const isPreviewing = previewCharId === char.id;
                    return (
                      <div
                        key={char.id}
                        onClick={() => setPreviewCharId(char.id)}
                        className={`inksnow-lacquer-subcard flex cursor-pointer flex-col justify-between rounded-xl p-4 transition ${
                          isPreviewing
                            ? 'border-[#f2cf82] bg-[#d9a74a]/12 shadow-[0_0_14px_rgba(217,167,74,0.18)]'
                            : 'hover:border-[rgba(242,207,130,0.46)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[rgba(216,178,108,0.38)] bg-[#141b1f] text-[#f2cf82]">
                              <SectEmblem sect={char.sect} className="h-5 w-5" />
                            </div>
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-serif-wuxia text-base font-bold text-[#fff8ea]">
                                  {char.name}
                                </span>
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
                          className="mt-3.5 flex items-center gap-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleEnterCharacter(char)}
                            className="inksnow-btn-gold flex-1 rounded-lg py-2 text-xs font-bold tracking-wider disabled:opacity-50"
                          >
                            踏入江湖
                          </button>

                          {isConfirming ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeleteCharacter(char.id)}
                                className="inksnow-btn-vermilion rounded-lg px-2.5 py-2 text-xs font-semibold"
                              >
                                确认删除
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteId(null)}
                                className="inksnow-btn-ink rounded-lg px-2.5 py-2 text-xs"
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmDeleteId(char.id)}
                              className="inksnow-btn-ink rounded-lg px-3 py-2 text-xs text-[#e08b7e] hover:border-[#e05a47]/60 hover:text-[#ffb4a9]"
                            >
                              删除
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 右侧：3D 侠客演武展台 + 拜师创角区 */}
            <div className="flex flex-col gap-3.5 lg:col-span-8">
              <section className="inksnow-lacquer-panel rounded-2xl p-4 sm:p-5">
                <CornerOrnaments tone="gold" />
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(216,178,108,0.2)] pb-2.5">
                  <div>
                    <h2 className="font-serif-wuxia text-base font-bold text-[#f6dfad]">
                      {previewChar
                        ? `侠客风采 · ${previewChar.name}`
                        : `拜师试看 · ${GENDER_LABELS[selectedGender]} ${SECT_LABELS[selectedSect]}`}
                    </h2>
                    <p className="text-[11px] text-[#b6aa96]">
                      鼠标拖拽可 360° 旋转观赏 · 滚轮缩放 · 转职后解锁青云/赤霄双盟战袍
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!previewChar && (
                      <>
                        {(
                          [
                            ['t0', '0转初入'],
                            ['t1_righteous', '一转 · 青云'],
                            ['t1_evil', '一转 · 赤霄'],
                          ] as const
                        ).map(([stageKey, stageLabel]) => (
                          <button
                            key={stageKey}
                            type="button"
                            onClick={() => setPreviewStage(stageKey)}
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                              previewStage === stageKey
                                ? stageKey === 't1_righteous'
                                  ? 'inksnow-btn-azure'
                                  : stageKey === 't1_evil'
                                    ? 'inksnow-btn-vermilion'
                                    : 'inksnow-btn-gold'
                                : 'inksnow-btn-ink text-[#d6cbb7]'
                            }`}
                          >
                            {stageLabel}
                          </button>
                        ))}
                      </>
                    )}
                    {previewChar && characters.length < MAX_CHARACTERS_PER_ACCOUNT && (
                      <button
                        type="button"
                        onClick={() => setPreviewCharId(null)}
                        className="inksnow-btn-ink rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                      >
                        切回新建预览
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => previewRef.current?.playSlashShowcase()}
                      className="inksnow-btn-gold rounded-lg px-3 py-1 text-[11px] font-bold"
                    >
                      演示招式
                    </button>
                  </div>
                </div>

                <div className="relative h-52 w-full overflow-hidden rounded-xl border border-[rgba(216,178,108,0.28)] bg-gradient-to-b from-[#172329]/90 to-[#0f161a]/95 sm:h-56">
                  <CharacterPreviewCanvas
                    ref={previewRef}
                    state={previewState}
                    onResolvedChange={setResolvedPreview}
                  />
                  {resolvedPreview?.isFallback && (
                    <div className="pointer-events-none absolute bottom-2.5 left-2.5 rounded-lg border border-[rgba(216,178,108,0.32)] bg-[#10161a]/80 px-2.5 py-1 text-[10px] text-[#e5d5b3] backdrop-blur-sm">
                      当前使用基准素体预览（待专属模型「{resolvedPreview.requestedKey}」入库后自动热替换）
                    </div>
                  )}
                </div>
              </section>

              {characters.length < MAX_CHARACTERS_PER_ACCOUNT && (
                <section className="inksnow-paper-card rounded-2xl p-4 sm:p-5">
                  <CornerOrnaments tone="bronze" />
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(154,114,54,0.25)] pb-3">
                    <div>
                      <h2 className="font-serif-wuxia text-lg font-bold text-[#1f272b]">
                        六大门派 · 拜师入门
                      </h2>
                      <p className="mt-0.5 text-xs text-[#665d50]">
                        全门派百级武学与绝世神兵均已贯通 · Lv.10 一转分青云正盟 / 赤霄豪盟
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 rounded-xl border border-[rgba(154,114,54,0.3)] bg-[#ebe1cd]/80 p-1">
                      {ALL_GENDERS.map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => {
                            setSelectedGender(g);
                            setPreviewCharId(null);
                          }}
                          className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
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

                  <form onSubmit={handleCreateCharacter} className="space-y-4">
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      {ALL_SECT_IDS.map((sectId) => {
                        const cfg = SECT_CONFIGS[sectId];
                        const active = selectedSect === sectId;
                        return (
                          <button
                            key={sectId}
                            type="button"
                            onClick={() => {
                              setSelectedSect(sectId);
                              setPreviewCharId(null);
                            }}
                            className={`flex flex-col justify-between rounded-xl border p-3 text-left transition ${
                              active
                                ? 'border-[#c84333] bg-[#fffaf0] shadow-[0_6px_18px_rgba(200,67,51,0.16)]'
                                : 'border-[rgba(154,114,54,0.28)] bg-[#f7efde]/70 hover:border-[rgba(154,114,54,0.62)] hover:bg-[#fffaf0]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="flex items-center gap-1.5 text-xs font-bold text-[#1f272b]">
                                <span
                                  className={
                                    active ? 'text-[#c84333]' : 'text-[#8c672a]'
                                  }
                                >
                                  <SectEmblem sect={sectId} className="h-4 w-4" />
                                </span>
                                {cfg.name}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                  active
                                    ? 'bg-[#c84333]/12 text-[#a72f22]'
                                    : 'bg-[#e7dcc4] text-[#5e5548]'
                                }`}
                              >
                                {cfg.weaponLabel}
                              </span>
                            </div>
                            <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-[#60574a]">
                              {cfg.summary}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    {/* 当前选中门派详情卷条 */}
                    <div className="rounded-xl border border-[rgba(154,114,54,0.3)] bg-[#f9f3e6] px-4 py-3 text-xs text-[#3b352c]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-bold text-[#1f272b]">
                          <span className="text-[#c84333]">
                            <SectEmblem sect={selectedSect} className="h-4 w-4" />
                          </span>
                          <span>
                            {GENDER_LABELS[selectedGender]} · {activeSectCfg.name}
                          </span>
                          <span className="text-[#8c672a]">· 专精兵器：{activeSectCfg.weaponLabel}</span>
                        </div>
                        <span className="text-[11px] text-[#665d50]">出生地：青墨镇（绝对安全区）</span>
                      </div>
                      <p className="mt-1 leading-relaxed text-[#5c5448]">{activeSectCfg.summary}</p>
                    </div>

                    <div className="flex flex-col gap-2.5 sm:flex-row">
                      <input
                        id="inksnow-new-char-name"
                        type="text"
                        required
                        value={newCharName}
                        onChange={(e) => setNewCharName(e.target.value)}
                        placeholder={`输入侠客名号（2–10 位 · ${GENDER_LABELS[selectedGender]} ${SECT_LABELS[selectedSect]}）`}
                        className="inksnow-input-paper flex-1 rounded-xl px-3.5 py-2.5 text-sm"
                      />
                      <button
                        id="inksnow-create-char-submit"
                        type="submit"
                        disabled={busy}
                        className="inksnow-btn-vermilion rounded-xl px-6 py-2.5 text-sm font-bold tracking-wider disabled:opacity-50"
                      >
                        拜入「{SECT_LABELS[selectedSect]}」
                      </button>
                    </div>
                  </form>
                </section>
              )}
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
