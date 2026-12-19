import { useEffect, useState } from 'react';
import {
  FACTION_LABELS,
  ITEM_TEMPLATES,
  PLAYER_TITLE_CATALOG,
  SECT_LABELS,
  getItemDisplayName,
  type LeaderboardCategory,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';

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
    <ModalFrame
      title="墨雪风云 · 榜单 · 称号 · 信箱"
      subtitle="十年墨雪论剑群英谱 · 荣誉称号与飞鸽来信"
      sealText="风云"
      sealTone="gold"
      onClose={() => setActiveModal(null)}
    >
      <div className="flex flex-wrap gap-2 border-b border-[rgba(216,178,108,0.18)] bg-[#10161a]/80 px-6 py-2.5 text-xs">
        <button
          type="button"
          onClick={() => {
            setTab('rank');
            zoneClient.sendGetLeaderboard(rankCat);
          }}
          className={`rounded-lg px-3.5 py-1.5 font-semibold transition ${
            tab === 'rank' ? 'inksnow-btn-gold' : 'inksnow-btn-ink text-[#b6aa96]'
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
          className={`rounded-lg px-3.5 py-1.5 font-semibold transition ${
            tab === 'titles' ? 'inksnow-btn-jade' : 'inksnow-btn-ink text-[#b6aa96]'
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
          className={`rounded-lg px-3.5 py-1.5 font-semibold transition ${
            tab === 'mail' ? 'inksnow-btn-azure' : 'inksnow-btn-ink text-[#b6aa96]'
          }`}
        >
          飞鸽信箱 {unclaimedCount > 0 ? `(${unclaimedCount}封待领)` : ''}
        </button>
      </div>

      <div className="inksnow-scroll flex-1 overflow-y-auto p-5 text-xs">
        {tab === 'rank' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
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
                    className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                      rankCat === cat
                        ? 'inksnow-btn-gold'
                        : 'inksnow-btn-ink text-[#dcd1bf]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => zoneClient.sendGetLeaderboard(rankCat, true)}
                className="inksnow-btn-ink rounded-lg px-3 py-1 text-[11px]"
              >
                刷新榜单
              </button>
            </div>

            <div className="space-y-2">
              {!board || board.entries.length === 0 ? (
                <div className="py-10 text-center text-[#948977]">暂无上榜侠客</div>
              ) : (
                board.entries.map((row) => (
                  <div
                    key={`${row.characterId}_${row.rank}`}
                    className={`flex items-center justify-between rounded-xl border px-4 py-2.5 ${
                      row.characterId === self.id
                        ? 'border-[#f2cf82]/75 bg-[#2a2214]/65'
                        : 'inksnow-lacquer-subcard'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-full font-bold ${
                          row.rank === 1
                            ? 'bg-[#ecc676] text-[#1f1709]'
                            : row.rank === 2
                              ? 'bg-[#d4dce0] text-[#141a1d]'
                              : row.rank === 3
                                ? 'bg-[#b5673e] text-[#fff8ee]'
                                : 'bg-[#1d272c] text-[#b6aa96]'
                        }`}
                      >
                        {row.rank}
                      </span>
                      <div>
                        <div className="font-bold text-[#f4ede0]">
                          {row.name}
                          <span className="ml-2 text-[10px] text-[#b6aa96]">
                            {SECT_LABELS[row.sect]} · {FACTION_LABELS[row.faction]}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#f2cf82]">{row.detail}</div>
                      </div>
                    </div>
                    <span className="font-mono text-[#b6aa96]">分值 {row.score}</span>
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
                  className={`flex items-center justify-between rounded-xl border p-4 ${
                    isActive
                      ? 'border-[#6ec6a6] bg-[#162822]/55'
                      : isUnlocked
                        ? 'inksnow-lacquer-subcard'
                        : 'inksnow-lacquer-subcard opacity-60'
                  }`}
                >
                  <div>
                    <div className="font-serif-wuxia text-sm font-bold text-[#f6dfad]">
                      {item.title}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#b6aa96]">
                      解锁条件：{item.requirement}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!isUnlocked || isActive}
                    onClick={() => zoneClient.sendEquipTitle(item.title)}
                    className={`rounded-lg px-3 py-1.5 text-[11px] font-bold ${
                      isActive
                        ? 'inksnow-btn-jade'
                        : isUnlocked
                          ? 'inksnow-btn-azure'
                          : 'inksnow-btn-ink text-[#787064]'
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
              <div className="py-10 text-center text-[#948977]">信箱暂无来信</div>
            ) : (
              mails.map((m) => (
                <div
                  key={m.id}
                  className={`inksnow-lacquer-subcard rounded-xl p-4 ${
                    m.claimed ? 'opacity-70' : 'border-[#5ec2dc]/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-serif-wuxia text-sm font-bold text-[#f6dfad]">
                          {m.title}
                        </span>
                        <SealStamp text={`发件：${m.senderName}`} tone="gold" size="sm" />
                        {m.claimed && (
                          <SealStamp text="已领取" tone="jade" size="sm" />
                        )}
                      </div>
                      <p className="mt-1.5 leading-relaxed text-[#dcd1bf]">{m.content}</p>
                      {(m.gold > 0 || m.items.length > 0) && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {m.gold > 0 && (
                            <span className="inksnow-seal inksnow-seal-gold px-2 py-1 text-[11px]">
                              碎银 × {m.gold} 两
                            </span>
                          )}
                          {m.items.map((it, idx) => (
                            <span
                              key={`${m.id}_it_${idx}`}
                              className="inksnow-seal inksnow-seal-azure px-2 py-1 text-[11px]"
                            >
                              {ITEM_TEMPLATES[it.itemId]
                                ? getItemDisplayName(ITEM_TEMPLATES[it.itemId], self.faction)
                                : it.itemId}{' '}
                              × {it.quantity}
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
                          className="inksnow-btn-jade rounded-lg px-3.5 py-1.5 font-bold"
                        >
                          领取附件
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => zoneClient.sendDeleteMail(m.id)}
                          className="inksnow-btn-ink rounded-lg px-3 py-1 text-[#ffb4a9]"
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
    </ModalFrame>
  );
}
