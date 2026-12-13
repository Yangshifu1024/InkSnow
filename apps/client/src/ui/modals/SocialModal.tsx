import { useEffect, useState } from 'react';
import {
  FACTION_LABELS,
  GUILD_CHECKIN_CONTRIB,
  GUILD_CHECKIN_GOLD_REWARD,
  GUILD_CREATE_GOLD_COST,
  GUILD_RANK_LABELS,
  SECT_LABELS,
  WORLD_MAPS,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';

export function SocialModal() {
  const { self, friends, blacklist, guild, guildList, setActiveModal } = useHudStore();
  const [tab, setTab] = useState<'friends' | 'guild'>('friends');
  const [friendName, setFriendName] = useState('');
  const [blockName, setBlockName] = useState('');
  const [whisperTarget, setWhisperTarget] = useState('');
  const [whisperText, setWhisperText] = useState('');
  const [newGuildName, setNewGuildName] = useState('');
  const [noticeDraft, setNoticeDraft] = useState('');

  useEffect(() => {
    zoneClient.sendSocialSync();
  }, []);

  useEffect(() => {
    if (guild?.notice) {
      setNoticeDraft(guild.notice);
    }
  }, [guild?.notice]);

  if (!self) return null;

  const myMember = guild?.members.find((m) => m.characterId === self.id);
  const canManageGuild = myMember?.rank === 'leader' || myMember?.rank === 'vice';
  const isLeader = myMember?.rank === 'leader';

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="flex max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-sky-500/40 bg-slate-900/95 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-bold text-sky-300">江湖社交 · 门庭</h2>
            <div className="flex gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setTab('friends')}
                className={`rounded-lg px-3 py-1 font-semibold ${
                  tab === 'friends'
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                好友与黑名单 ({friends.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('guild');
                  zoneClient.sendGuildList();
                }}
                className={`rounded-lg px-3 py-1 font-semibold ${
                  tab === 'guild'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                帮派门庭 {guild ? `· ${guild.name}` : ''}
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
          {tab === 'friends' ? (
            <div className="grid gap-4 md:grid-cols-2">
              {/* 好友列表与私聊 */}
              <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                <div className="font-bold text-sky-200">江湖好友</div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!friendName.trim()) return;
                    zoneClient.sendFriendAdd(friendName.trim());
                    setFriendName('');
                  }}
                  className="flex gap-2"
                >
                  <input
                    value={friendName}
                    onChange={(e) => setFriendName(e.target.value)}
                    placeholder="输入少侠名号添加好友..."
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 outline-none focus:border-sky-400"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-500"
                  >
                    加好友
                  </button>
                </form>

                <div className="max-h-60 space-y-1.5 overflow-y-auto">
                  {friends.length === 0 ? (
                    <div className="py-4 text-center text-slate-500">
                      暂未结交好友，输入侠客名号即可互相传书
                    </div>
                  ) : (
                    friends.map((f) => (
                      <div
                        key={f.characterId}
                        className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2"
                      >
                        <div>
                          <div className="flex items-center gap-1.5 font-semibold text-amber-100">
                            <span
                              className={`h-2 w-2 rounded-full ${
                                f.online ? 'bg-emerald-400' : 'bg-slate-600'
                              }`}
                            />
                            <span>{f.name}</span>
                            <span className="text-[10px] text-slate-400">
                              Lv.{f.level} {SECT_LABELS[f.sect]}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            {f.online
                              ? `在线 · ${WORLD_MAPS[f.mapId]?.name ?? f.mapId}`
                              : '离线'}
                          </div>
                        </div>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            disabled={!f.online}
                            onClick={() => setWhisperTarget(f.name)}
                            className="rounded bg-pink-600/80 px-2 py-1 text-[10px] text-white hover:bg-pink-500 disabled:opacity-40"
                          >
                            私聊
                          </button>
                          <button
                            type="button"
                            disabled={!f.online}
                            onClick={() => zoneClient.sendPartyInvite(f.name)}
                            className="rounded bg-emerald-700 px-2 py-1 text-[10px] text-white hover:bg-emerald-600 disabled:opacity-40"
                          >
                            组队
                          </button>
                          <button
                            type="button"
                            onClick={() => zoneClient.sendFriendRemove(f.characterId)}
                            className="rounded bg-slate-800 px-2 py-1 text-[10px] text-slate-300 hover:bg-rose-700 hover:text-white"
                          >
                            删除
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* 跨图千里传音私聊 */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!whisperTarget.trim() || !whisperText.trim()) return;
                    zoneClient.sendWhisper(whisperTarget.trim(), whisperText.trim());
                    setWhisperText('');
                  }}
                  className="space-y-2 border-t border-slate-800 pt-3"
                >
                  <div className="font-semibold text-pink-300">千里传音（跨图私聊）</div>
                  <div className="flex gap-2">
                    <input
                      value={whisperTarget}
                      onChange={(e) => setWhisperTarget(e.target.value)}
                      placeholder="收信人名号"
                      className="w-28 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 outline-none focus:border-pink-400"
                    />
                    <input
                      value={whisperText}
                      onChange={(e) => setWhisperText(e.target.value)}
                      placeholder="输入私聊内容..."
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 outline-none focus:border-pink-400"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-pink-600 px-3 py-1 font-semibold text-white hover:bg-pink-500"
                    >
                      传音
                    </button>
                  </div>
                </form>
              </div>

              {/* 黑名单 */}
              <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                <div className="font-bold text-rose-200">黑名单屏蔽</div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!blockName.trim()) return;
                    zoneClient.sendBlacklistAdd(blockName.trim());
                    setBlockName('');
                  }}
                  className="flex gap-2"
                >
                  <input
                    value={blockName}
                    onChange={(e) => setBlockName(e.target.value)}
                    placeholder="输入需屏蔽的少侠名号..."
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 outline-none focus:border-rose-400"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-rose-700 px-3 py-1.5 font-semibold text-white hover:bg-rose-600"
                  >
                    拉黑
                  </button>
                </form>
                <div className="max-h-72 space-y-1.5 overflow-y-auto">
                  {blacklist.length === 0 ? (
                    <div className="py-4 text-center text-slate-500">
                      黑名单为空，屏蔽后将自动过滤对方世界喊话与私聊
                    </div>
                  ) : (
                    blacklist.map((b) => (
                      <div
                        key={b.characterId}
                        className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2"
                      >
                        <span className="text-slate-200">{b.name}</span>
                        <button
                          type="button"
                          onClick={() => zoneClient.sendBlacklistRemove(b.characterId)}
                          className="rounded bg-slate-800 px-2.5 py-1 text-[10px] text-slate-300 hover:bg-emerald-700 hover:text-white"
                        >
                          解除屏蔽
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : guild ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-emerald-300">{guild.name}</h3>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-amber-200">
                      {FACTION_LABELS[guild.faction]}
                    </span>
                    <span className="text-[11px] text-slate-300">
                      成员 {guild.members.length} 人 · 总贡献 {guild.totalContribution}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-300">{guild.notice}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={myMember?.checkedInToday}
                    onClick={() => zoneClient.sendGuildCheckin()}
                    className="rounded-xl bg-amber-600 px-3.5 py-2 font-bold text-white hover:bg-amber-500 disabled:bg-slate-800 disabled:text-slate-500"
                  >
                    {myMember?.checkedInToday
                      ? '今日已签到'
                      : `每日签到 (+${GUILD_CHECKIN_GOLD_REWARD}两 / +${GUILD_CHECKIN_CONTRIB}帮贡)`}
                  </button>
                  <button
                    type="button"
                    onClick={() => zoneClient.sendGuildLeave()}
                    className="rounded-xl border border-rose-500/50 px-3 py-2 text-rose-200 hover:bg-rose-950"
                  >
                    退出帮派
                  </button>
                </div>
              </div>

              {canManageGuild && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!noticeDraft.trim()) return;
                    zoneClient.sendGuildNotice(noticeDraft.trim());
                  }}
                  className="flex gap-2"
                >
                  <input
                    value={noticeDraft}
                    onChange={(e) => setNoticeDraft(e.target.value)}
                    placeholder="编辑门庭公告（最多 120 字）..."
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 outline-none focus:border-emerald-400"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-emerald-600 px-4 py-1.5 font-semibold text-white hover:bg-emerald-500"
                  >
                    保存公告
                  </button>
                </form>
              )}

              <div className="max-h-72 space-y-1.5 overflow-y-auto">
                {guild.members.map((m) => (
                  <div
                    key={m.characterId}
                    className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/75 px-4 py-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          m.online ? 'bg-emerald-400' : 'bg-slate-600'
                        }`}
                      />
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                        {GUILD_RANK_LABELS[m.rank]}
                      </span>
                      <span className="font-bold text-slate-100">{m.name}</span>
                      <span className="text-slate-400">
                        Lv.{m.level} {SECT_LABELS[m.sect]} · 贡献 {m.contribution}
                      </span>
                    </div>
                    {m.characterId !== self.id && canManageGuild && (
                      <div className="flex gap-1.5">
                        {isLeader && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                zoneClient.sendGuildRank(
                                  m.characterId,
                                  m.rank === 'vice' ? 'member' : 'vice',
                                )
                              }
                              className="rounded bg-sky-700 px-2 py-1 text-[10px] text-white hover:bg-sky-600"
                            >
                              {m.rank === 'vice' ? '卸副帮主' : '升副帮主'}
                            </button>
                            <button
                              type="button"
                              onClick={() => zoneClient.sendGuildRank(m.characterId, 'leader')}
                              className="rounded bg-amber-700 px-2 py-1 text-[10px] text-white hover:bg-amber-600"
                            >
                              传位
                            </button>
                          </>
                        )}
                        {m.rank !== 'leader' && (
                          <button
                            type="button"
                            onClick={() => zoneClient.sendGuildKick(m.characterId)}
                            className="rounded bg-rose-800 px-2 py-1 text-[10px] text-white hover:bg-rose-700"
                          >
                            请离
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                <div className="font-bold text-emerald-300">自立门庭（创立帮派）</div>
                <p className="text-slate-400">
                  达到 Lv.10 并完成一转分宗后，可消耗 {GUILD_CREATE_GOLD_COST} 两碎银创立同阵营门庭。
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newGuildName.trim()) return;
                    zoneClient.sendGuildCreate(newGuildName.trim());
                    setNewGuildName('');
                  }}
                  className="flex gap-2"
                >
                  <input
                    value={newGuildName}
                    onChange={(e) => setNewGuildName(e.target.value)}
                    placeholder="输入帮派名号 (2-12字)..."
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 outline-none focus:border-emerald-400"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-emerald-600 px-4 py-1.5 font-bold text-white hover:bg-emerald-500"
                  >
                    创建
                  </button>
                </form>
              </div>

              <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-200">江湖门庭名录</span>
                  <button
                    type="button"
                    onClick={() => zoneClient.sendGuildList()}
                    className="rounded border border-slate-700 px-2 py-0.5 text-[10px] hover:bg-slate-800"
                  >
                    刷新
                  </button>
                </div>
                <div className="max-h-64 space-y-2 overflow-y-auto">
                  {guildList.length === 0 ? (
                    <div className="py-4 text-center text-slate-500">
                      暂无已创立的江湖帮派，欢迎少侠率先开宗立派！
                    </div>
                  ) : (
                    guildList.map((g) => (
                      <div
                        key={g.id}
                        className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2"
                      >
                        <div>
                          <div className="font-bold text-emerald-200">
                            {g.name}
                            <span className="ml-2 text-[10px] text-amber-300">
                              {FACTION_LABELS[g.faction]}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-400">
                            帮主：{g.leaderName} · 成员 {g.memberCount} · 总贡献 {g.totalContribution}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => zoneClient.sendGuildJoin(g.id)}
                          className="rounded bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                        >
                          加入
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
