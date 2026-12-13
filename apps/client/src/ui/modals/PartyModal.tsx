import { useState } from 'react';
import { FACTION_LABELS, WORLD_MAPS } from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';

export function PartyModal() {
  const { self, setActiveModal } = useHudStore();
  const [inviteName, setInviteName] = useState('');
  if (!self) return null;

  const party = self.party;
  const isLeader = party?.leaderId === self.id;
  const bonusPct = party
    ? Math.min(50, Math.max(0, (party.members.length - 1) * 10))
    : 0;

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-sky-500/40 bg-slate-900/95 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-lg font-bold text-sky-300">结伴同行 · 江湖小队</h2>
            <p className="text-xs text-slate-400">
              2–6 人组队同图 80m 内每多 1 人总经验池 +10%（上限 +50%），队友免疫彼此 PK 伤害
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            关闭 (T)
          </button>
        </div>

        <div className="space-y-4 p-5 text-xs">
          {!party ? (
            <div className="rounded-xl border border-dashed border-slate-700 p-6 text-center">
              <p className="text-slate-400">你目前暂未加入任何江湖小队。</p>
              <button
                type="button"
                onClick={() => zoneClient.sendPartyCreate()}
                className="mt-3 rounded-xl bg-sky-600 px-5 py-2 font-semibold text-white hover:bg-sky-500"
              >
                创建小队
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between rounded-xl bg-slate-950/80 px-4 py-3">
                <div>
                  <span className="font-bold text-amber-200">
                    队伍人数：{party.members.length} / 6
                  </span>
                  <span className="ml-3 text-emerald-300">
                    当前同图经验加成：+{bonusPct}%
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => zoneClient.sendPartyLeave()}
                  className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 font-semibold text-rose-200 hover:bg-rose-900/50"
                >
                  退出队伍
                </button>
              </div>

              {(isLeader || party.members.length < 6) && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!inviteName.trim()) return;
                    zoneClient.sendPartyInvite(inviteName.trim());
                    setInviteName('');
                  }}
                  className="flex gap-2"
                >
                  <input
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="输入在线侠客角色名邀请入队..."
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-sky-400"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-500"
                  >
                    邀请
                  </button>
                </form>
              )}

              <div className="space-y-2">
                {party.members.map((m) => (
                  <div
                    key={m.characterId}
                    className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/75 px-4 py-2.5"
                  >
                    <div>
                      <div className="font-bold text-slate-100">
                        {m.isLeader ? '👑 ' : ''}
                        {m.name}{' '}
                        <span className="ml-1 text-sky-300">Lv.{m.level}</span>
                        {!m.online && (
                          <span className="ml-2 text-slate-500">(离线)</span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {FACTION_LABELS[m.faction]} ·{' '}
                        {WORLD_MAPS[m.mapId]?.name ?? m.mapId} · 气血 {m.hp}/{m.maxHp}
                      </div>
                    </div>

                    {isLeader && m.characterId !== self.id && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => zoneClient.sendPartyTransfer(m.characterId)}
                          className="rounded-lg bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
                        >
                          移交队长
                        </button>
                        <button
                          type="button"
                          onClick={() => zoneClient.sendPartyKick(m.characterId)}
                          className="rounded-lg bg-rose-900/70 px-2.5 py-1 text-rose-200 hover:bg-rose-800"
                        >
                          请离
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
