import { useEffect, useState } from 'react';
import {
  FACTION_LABELS,
  ITEM_TEMPLATES,
  PLAYER_TITLE_CATALOG,
  SECT_LABELS,
  type LeaderboardCategory,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';

export function EndgameModal() {
  const { self, leaderboards, unlockedTitles, mails, setActiveModal } = useHudStore();
  const [tab, setTab] = useState<'rank' | 'titles' | 'mail'>('rank');
  const [rankCat, setRankCat] = useState<LeaderboardCategory>('level');

  useEffect(() => {
    zoneClient.sendGetLeaderboard(rankCat);
    zoneClient.sendTitleList();
    zoneClient.sendMailList();
  }, [rankCat]);

  if (!self) return null;

  const board = leaderboards[rankCat];
  const unclaimedCount = mails.filter((m) => !m.claimed).length;

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="flex max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-amber-500/40 bg-slate-900/95 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-bold text-amber-300">墨雪风云 · 榜单 · 称号 · 信箱</h2>
            <div className="flex gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setTab('rank');
                  zoneClient.sendGetLeaderboard(rankCat);
                }}
                className={`rounded-lg px-3 py-1 font-semibold ${
                  tab === 'rank'
                    ? 'bg-amber-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                江湖风云榜
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('titles');
                  zoneClient.sendTitleList();
                }}
                className={`rounded-lg px-3 py-1 font-semibold ${
                  tab === 'titles'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                称号图鉴 ({unlockedTitles.length}/{PLAYER_TITLE_CATALOG.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('mail');
                  zoneClient.sendMailList();
                }}
                className={`rounded-lg px-3 py-1 font-semibold ${
                  tab === 'mail'
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                飞鸽信箱 {unclaimedCount > 0 ? `(${unclaimedCount}封待领)` : ''}
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            关闭
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 text-xs">
          {tab === 'rank' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex gap-2">
                  {(
                    [
                      ['level', '等级 / 巅峰榜'],
                      ['enhance', '神兵淬锋榜'],
                      ['faction', '正邪群英榜'],
                    ] as const
                  ).map(([cat, label]) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setRankCat(cat);
                        zoneClient.sendGetLeaderboard(cat);
                      }}
                      className={`rounded-lg px-3 py-1.5 font-semibold ${
                        rankCat === cat
                          ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/60'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => zoneClient.sendGetLeaderboard(rankCat, true)}
                  className="rounded-lg border border-slate-700 px-3 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                >
                  刷新榜单
                </button>
              </div>

              <div className="space-y-1.5">
                {!board || board.entries.length === 0 ? (
                  <div className="py-8 text-center text-slate-500">暂无上榜侠客</div>
                ) : (
                  board.entries.map((row) => (
                    <div
                      key={`${row.characterId}_${row.rank}`}
                      className={`flex items-center justify-between rounded-xl border px-4 py-2.5 ${
                        row.characterId === self.id
                          ? 'border-amber-400/70 bg-amber-950/25'
                          : 'border-slate-800 bg-slate-950/70'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`flex h-6 w-6 items-center justify-center rounded-full font-bold ${
                            row.rank === 1
                              ? 'bg-amber-500 text-slate-950'
                              : row.rank === 2
                                ? 'bg-slate-300 text-slate-950'
                                : row.rank === 3
                                  ? 'bg-amber-700 text-white'
                                  : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {row.rank}
                        </span>
                        <div>
                          <div className="font-bold text-slate-100">
                            {row.name}
                            <span className="ml-2 text-[10px] text-slate-400">
                              {SECT_LABELS[row.sect]} · {FACTION_LABELS[row.faction]}
                            </span>
                          </div>
                          <div className="text-[11px] text-amber-200">{row.detail}</div>
                        </div>
                      </div>
                      <span className="font-mono text-slate-400">分值 {row.score}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'titles' && (
            <div className="grid gap-3 md:grid-cols-2">
              {PLAYER_TITLE_CATALOG.map((item) => {
                const isUnlocked = unlockedTitles.includes(item.title);
                const isActive = self.activeTitle === item.title;
                return (
                  <div
                    key={item.id}
                    className={`flex items-center justify-between rounded-xl border p-3.5 ${
                      isActive
                        ? 'border-emerald-400 bg-emerald-950/25'
                        : isUnlocked
                          ? 'border-slate-700 bg-slate-950/75'
                          : 'border-slate-800/70 bg-slate-950/40 opacity-65'
                    }`}
                  >
                    <div>
                      <div className="font-bold text-amber-200">{item.title}</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        解锁条件：{item.requirement}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!isUnlocked || isActive}
                      onClick={() => zoneClient.sendEquipTitle(item.title)}
                      className={`rounded-lg px-3 py-1.5 text-[11px] font-bold ${
                        isActive
                          ? 'bg-emerald-700 text-white'
                          : isUnlocked
                            ? 'bg-sky-600 text-white hover:bg-sky-500'
                            : 'bg-slate-800 text-slate-500'
                      }`}
                    >
                      {isActive ? '已佩戴' : isUnlocked ? '立即佩戴' : '未解锁'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'mail' && (
            <div className="space-y-3">
              {mails.length === 0 ? (
                <div className="py-10 text-center text-slate-500">信箱暂无来信</div>
              ) : (
                mails.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl border p-4 ${
                      m.claimed
                        ? 'border-slate-800 bg-slate-950/50 opacity-75'
                        : 'border-sky-500/45 bg-slate-950/85'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-amber-200">{m.title}</span>
                          <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                            发件：{m.senderName}
                          </span>
                          {m.claimed && (
                            <span className="rounded bg-emerald-900/60 px-2 py-0.5 text-[10px] text-emerald-300">
                              已领取
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 leading-relaxed text-slate-300">{m.content}</p>
                        {(m.gold > 0 || m.items.length > 0) && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {m.gold > 0 && (
                              <span className="rounded-md border border-amber-500/40 bg-amber-950/40 px-2 py-1 text-[11px] text-amber-200">
                                碎银 × {m.gold} 两
                              </span>
                            )}
                            {m.items.map((it, idx) => (
                              <span
                                key={`${m.id}_it_${idx}`}
                                className="rounded-md border border-sky-500/40 bg-sky-950/40 px-2 py-1 text-[11px] text-sky-200"
                              >
                                {ITEM_TEMPLATES[it.itemId]?.name ?? it.itemId} × {it.quantity}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col gap-1.5">
                        {!m.claimed ? (
                          <button
                            type="button"
                            onClick={() => zoneClient.sendClaimMail(m.id)}
                            className="rounded-lg bg-emerald-600 px-3.5 py-1.5 font-bold text-white hover:bg-emerald-500"
                          >
                            领取附件
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => zoneClient.sendDeleteMail(m.id)}
                            className="rounded-lg border border-slate-700 px-3 py-1 text-slate-300 hover:bg-rose-800 hover:text-white"
                          >
                            清理
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
