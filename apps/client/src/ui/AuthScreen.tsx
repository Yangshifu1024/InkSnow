import { useState, type FormEvent } from 'react';
import {
  ALL_SECT_IDS,
  FACTION_LABELS,
  GAME_TITLE,
  MAX_CHARACTERS_PER_ACCOUNT,
  SECT_CONFIGS,
  SECT_LABELS,
  WORLD_MAPS,
  type CharacterSummary,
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

interface AuthScreenProps {
  onEnterWorld: (character: CharacterSummary) => Promise<void>;
}

export function AuthScreen({ onEnterWorld }: AuthScreenProps) {
  const { token, account, characters, notice, setSession, setCharacters } =
    useHudStore();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [newCharName, setNewCharName] = useState('');
  const [selectedSect, setSelectedSect] = useState<SectId>('blade');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(notice);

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
      await createCharacter(token, newCharName, selectedSect);
      setNewCharName('');
      const list = await fetchCharacters(token);
      setCharacters(list);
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
      const list = await fetchCharacters(token);
      setCharacters(list);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function handleLogout() {
    setStoredToken(null);
    setSession(null, null, []);
  }

  return (
    <div className="relative flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_top,_#1e3a5f_0%,_#090d16_70%)] p-6">
      <div className="w-full max-w-2xl rounded-2xl border border-sky-400/20 bg-slate-900/85 p-8 shadow-2xl backdrop-blur-md">
        <div className="mb-6 text-center">
          <h1 className="text-3xl font-bold tracking-widest text-sky-200">
            《{GAME_TITLE}》
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            阳光青野 · 少年豪气 · Q版武侠 3D 网页网游
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-rose-500/40 bg-rose-950/50 px-4 py-2 text-sm text-rose-200">
            {error}
          </div>
        )}

        {!token || !account ? (
          <div>
            <div className="mb-5 flex gap-2 rounded-lg bg-slate-800/80 p-1">
              <button
                type="button"
                onClick={() => setMode('login')}
                className={`flex-1 rounded-md py-2 text-sm font-medium transition ${
                  mode === 'login'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                账号登录
              </button>
              <button
                type="button"
                onClick={() => setMode('register')}
                className={`flex-1 rounded-md py-2 text-sm font-medium transition ${
                  mode === 'register'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                注册新账号
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs text-slate-300">
                  账号名（3–16位中英文或数字）
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-sky-400"
                  placeholder="请输入账号名"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">
                  密码（至少6位）
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-sky-400"
                  placeholder="请输入密码"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-sky-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
              >
                {busy
                  ? '处理中...'
                  : mode === 'login'
                    ? '登录江湖'
                    : '注册并登录'}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <span className="text-xs text-slate-400">当前账号：</span>
                <span className="font-semibold text-sky-300">
                  {account.username}
                </span>
                <span className="ml-3 text-xs text-slate-400">
                  角色槽位 {characters.length}/{MAX_CHARACTERS_PER_ACCOUNT}
                </span>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="rounded border border-slate-700 px-3 py-1 text-xs text-slate-300 hover:border-slate-500 hover:text-white"
              >
                切换账号
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {characters.map((char) => (
                <div
                  key={char.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-700/80 bg-slate-950/70 p-4"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-base font-bold text-amber-200">
                        {char.name}
                      </span>
                      <span className="rounded bg-sky-500/20 px-2 py-0.5 text-xs text-sky-300">
                        Lv.{char.level}
                        {char.paragonLevel > 0
                          ? ` · 巅峰${char.paragonLevel}`
                          : ''}
                      </span>
                    </div>
                    <div className="mt-2 space-y-0.5 text-xs text-slate-400">
                      <div>
                        门派：{SECT_LABELS[char.sect]} ·{' '}
                        {FACTION_LABELS[char.faction]}
                      </div>
                      <div>所在：{WORLD_MAPS[char.mapId]?.name ?? char.mapId}</div>
                    </div>
                  </div>
                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onEnterWorld(char)}
                      className="flex-1 rounded-lg bg-amber-500 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      踏入江湖
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteCharacter(char.id)}
                      className="rounded-lg border border-rose-500/40 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-950/60"
                    >
                      删除
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {characters.length < MAX_CHARACTERS_PER_ACCOUNT && (
              <form
                onSubmit={handleCreateCharacter}
                className="space-y-3 border-t border-slate-800 pt-4"
              >
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-slate-300">
                    选择拜入门派（六大门派各有专精 · Lv.10 一转分青云/赤霄）
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {ALL_SECT_IDS.map((sectId) => {
                      const cfg = SECT_CONFIGS[sectId];
                      const active = selectedSect === sectId;
                      return (
                        <button
                          key={sectId}
                          type="button"
                          onClick={() => setSelectedSect(sectId)}
                          className={`rounded-xl border p-2.5 text-left transition ${
                            active
                              ? 'border-amber-400 bg-amber-500/15 shadow-sm'
                              : 'border-slate-700/80 bg-slate-950/70 hover:border-slate-500'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span className={active ? 'text-amber-200' : 'text-slate-100'}>
                              {cfg.name}
                            </span>
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300">
                              {cfg.weaponLabel}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-slate-400">
                            {cfg.summary}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={newCharName}
                    onChange={(e) => setNewCharName(e.target.value)}
                    placeholder={`输入新角色名（2–10位 · ${SECT_LABELS[selectedSect]}）`}
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                  >
                    创建{SECT_LABELS[selectedSect]}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
