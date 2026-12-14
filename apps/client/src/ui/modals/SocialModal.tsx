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
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';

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
    <ModalFrame
      title="江湖社交 · 门庭"
      subtitle="金兰好友 · 千里传音 · 门庭帮派"
      sealText="门庭"
      sealTone="azure"
      onClose={() => setActiveModal(null)}
    >
      <div className="flex gap-2 border-b border-[rgba(216,178,108,0.18)] bg-[#10161a]/80 px-6 py-2.5 text-xs">
        <button
          type="button"
          onClick={() => setTab('friends')}
          className={`rounded-lg px-3.5 py-1.5 font-semibold transition ${
            tab === 'friends' ? 'inksnow-btn-azure' : 'inksnow-btn-ink text-[#b6aa96]'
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
          className={`rounded-lg px-3.5 py-1.5 font-semibold transition ${
            tab === 'guild' ? 'inksnow-btn-jade' : 'inksnow-btn-ink text-[#b6aa96]'
          }`}
        >
          帮派门庭 {guild ? `· ${guild.name}` : ''}
        </button>
      </div>

      <div className="inksnow-scroll flex-1 overflow-y-auto p-5 text-xs">
        {tab === 'friends' ? (
          <div className="grid gap-4 md:grid-cols-2">
            {/* 好友列表与私聊 */}
            <div className="inksnow-lacquer-subcard space-y-3 rounded-xl p-4">
              <div className="font-serif-wuxia text-sm font-bold text-[#9de1f5]">
                江湖好友
              </div>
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
                  className="inksnow-input-ink flex-1 rounded-lg px-2.5 py-1.5"
                />
                <button
                  type="submit"
                  className="inksnow-btn-azure rounded-lg px-3 py-1.5 font-semibold"
                >
                  加好友
                </button>
              </form>

              <div className="inksnow-scroll max-h-60 space-y-1.5 overflow-y-auto pr-1">
                {friends.length === 0 ? (
                  <div className="py-5 text-center text-[#948977]">
                    暂未结交好友，输入侠客名号即可互相传书
                  </div>
                ) : (
                  friends.map((f) => (
                    <div
                      key={f.characterId}
                      className="flex items-center justify-between rounded-lg border border-[rgba(216,178,108,0.18)] bg-[#11171a] px-3 py-2"
                    >
                      <div>
                        <div className="flex items-center gap-1.5 font-semibold text-[#f6dfad]">
                          <span
                            className={`h-2 w-2 rounded-full ${
                              f.online ? 'bg-[#6ec6a6]' : 'bg-[#5a544a]'
                            }`}
                          />
                          <span>{f.name}</span>
                          <span className="text-[10px] text-[#b6aa96]">
                            Lv.{f.level} {SECT_LABELS[f.sect]}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-[#b6aa96]">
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
                          className="inksnow-btn-vermilion rounded px-2 py-1 text-[10px] disabled:opacity-40"
                        >
                          私聊
                        </button>
                        <button
                          type="button"
                          disabled={!f.online}
                          onClick={() => zoneClient.sendPartyInvite(f.name)}
                          className="inksnow-btn-jade rounded px-2 py-1 text-[10px] disabled:opacity-40"
                        >
                          组队
                        </button>
                        <button
                          type="button"
                          onClick={() => zoneClient.sendFriendRemove(f.characterId)}
                          className="inksnow-btn-ink rounded px-2 py-1 text-[10px] text-[#ffb4a9]"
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
                className="space-y-2 border-t border-[rgba(216,178,108,0.16)] pt-3"
              >
                <div className="font-semibold text-[#f6a5b8]">千里传音（跨图私聊）</div>
                <div className="flex gap-2">
                  <input
                    value={whisperTarget}
                    onChange={(e) => setWhisperTarget(e.target.value)}
                    placeholder="收信人名号"
                    className="inksnow-input-ink w-28 rounded-lg px-2 py-1.5"
                  />
                  <input
                    value={whisperText}
                    onChange={(e) => setWhisperText(e.target.value)}
                    placeholder="输入私聊内容..."
                    className="inksnow-input-ink flex-1 rounded-lg px-2.5 py-1.5"
                  />
                  <button
                    type="submit"
                    className="inksnow-btn-vermilion rounded-lg px-3 py-1.5 font-semibold"
                  >
                    传音
                  </button>
                </div>
              </form>
            </div>

            {/* 黑名单 */}
            <div className="inksnow-lacquer-subcard space-y-3 rounded-xl p-4">
              <div className="font-serif-wuxia text-sm font-bold text-[#f8c2ba]">
                黑名单屏蔽
              </div>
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
                  className="inksnow-input-ink flex-1 rounded-lg px-2.5 py-1.5"
                />
                <button
                  type="submit"
                  className="inksnow-btn-vermilion rounded-lg px-3 py-1.5 font-semibold"
                >
                  拉黑
                </button>
              </form>
              <div className="inksnow-scroll max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {blacklist.length === 0 ? (
                  <div className="py-5 text-center text-[#948977]">
                    黑名单为空，屏蔽后将自动过滤对方世界喊话与私聊
                  </div>
                ) : (
                  blacklist.map((b) => (
                    <div
                      key={b.characterId}
                      className="flex items-center justify-between rounded-lg border border-[rgba(216,178,108,0.18)] bg-[#11171a] px-3 py-2"
                    >
                      <span className="text-[#f4ede0]">{b.name}</span>
                      <button
                        type="button"
                        onClick={() => zoneClient.sendBlacklistRemove(b.characterId)}
                        className="inksnow-btn-jade rounded px-2.5 py-1 text-[10px]"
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
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#6ec6a6]/38 bg-[#162822]/55 p-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-serif-wuxia text-base font-bold text-[#9ae3c8]">
                    {guild.name}
                  </h3>
                  <SealStamp
                    text={FACTION_LABELS[guild.faction]}
                    tone={guild.faction === 'righteous' ? 'azure' : 'vermilion'}
                    size="sm"
                  />
                  <span className="text-[11px] text-[#dcd1bf]">
                    成员 {guild.members.length} 人 · 总贡献 {guild.totalContribution}
                  </span>
                </div>
                <p className="mt-1.5 text-[#dcd1bf]">{guild.notice}</p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={myMember?.checkedInToday}
                  onClick={() => zoneClient.sendGuildCheckin()}
                  className="inksnow-btn-gold rounded-xl px-3.5 py-2 font-bold disabled:opacity-45"
                >
                  {myMember?.checkedInToday
                    ? '今日已签到'
                    : `每日签到 (+${GUILD_CHECKIN_GOLD_REWARD}两 / +${GUILD_CHECKIN_CONTRIB}帮贡)`}
                </button>
                <button
                  type="button"
                  onClick={() => zoneClient.sendGuildLeave()}
                  className="inksnow-btn-vermilion rounded-xl px-3 py-2 font-semibold"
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
                  className="inksnow-input-ink flex-1 rounded-lg px-3 py-1.5"
                />
                <button
                  type="submit"
                  className="inksnow-btn-jade rounded-lg px-4 py-1.5 font-semibold"
                >
                  保存公告
                </button>
              </form>
            )}

            <div className="inksnow-scroll max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {guild.members.map((m) => (
                <div
                  key={m.characterId}
                  className="inksnow-lacquer-subcard flex items-center justify-between rounded-xl px-4 py-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        m.online ? 'bg-[#6ec6a6]' : 'bg-[#5a544a]'
                      }`}
                    />
                    <SealStamp text={GUILD_RANK_LABELS[m.rank]} tone="gold" size="sm" />
                    <span className="font-bold text-[#f4ede0]">{m.name}</span>
                    <span className="text-[#b6aa96]">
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
                            className="inksnow-btn-azure rounded px-2 py-1 text-[10px]"
                          >
                            {m.rank === 'vice' ? '卸副帮主' : '升副帮主'}
                          </button>
                          <button
                            type="button"
                            onClick={() => zoneClient.sendGuildRank(m.characterId, 'leader')}
                            className="inksnow-btn-gold rounded px-2 py-1 text-[10px] font-semibold"
                          >
                            传位
                          </button>
                        </>
                      )}
                      {m.rank !== 'leader' && (
                        <button
                          type="button"
                          onClick={() => zoneClient.sendGuildKick(m.characterId)}
                          className="inksnow-btn-vermilion rounded px-2 py-1 text-[10px]"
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
            <div className="inksnow-lacquer-subcard space-y-3 rounded-xl p-4">
              <div className="font-serif-wuxia text-sm font-bold text-[#9ae3c8]">
                自立门庭（创立帮派）
              </div>
              <p className="text-[#b6aa96]">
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
                  className="inksnow-input-ink flex-1 rounded-lg px-3 py-1.5"
                />
                <button
                  type="submit"
                  className="inksnow-btn-jade rounded-lg px-4 py-1.5 font-bold"
                >
                  创建
                </button>
              </form>
            </div>

            <div className="inksnow-lacquer-subcard space-y-3 rounded-xl p-4">
              <div className="flex items-center justify-between">
                <span className="font-serif-wuxia text-sm font-bold text-[#f6dfad]">
                  江湖门庭名录
                </span>
                <button
                  type="button"
                  onClick={() => zoneClient.sendGuildList()}
                  className="inksnow-btn-ink rounded px-2.5 py-0.5 text-[10px]"
                >
                  刷新
                </button>
              </div>
              <div className="inksnow-scroll max-h-64 space-y-2 overflow-y-auto pr-1">
                {guildList.length === 0 ? (
                  <div className="py-5 text-center text-[#948977]">
                    暂无已创立的江湖帮派，欢迎少侠率先开宗立派！
                  </div>
                ) : (
                  guildList.map((g) => (
                    <div
                      key={g.id}
                      className="flex items-center justify-between rounded-lg border border-[rgba(216,178,108,0.18)] bg-[#11171a] px-3 py-2"
                    >
                      <div>
                        <div className="font-bold text-[#9ae3c8]">
                          {g.name}
                          <span className="ml-2 text-[10px] text-[#f2cf82]">
                            {FACTION_LABELS[g.faction]}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#b6aa96]">
                          帮主：{g.leaderName} · 成员 {g.memberCount} · 总贡献 {g.totalContribution}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => zoneClient.sendGuildJoin(g.id)}
                        className="inksnow-btn-jade rounded px-3 py-1 text-[11px] font-semibold"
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
    </ModalFrame>
  );
}
