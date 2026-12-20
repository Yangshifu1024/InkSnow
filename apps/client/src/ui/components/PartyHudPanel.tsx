import { useState } from 'react';
import {
  WORLD_MAPS,
  type MapId,
  type PartyStateDTO,
} from '@inksnow/shared';
import type { SelectedTargetHud } from '../../game/types.js';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { SealStamp, SectEmblem } from './WuxiaChrome.js';

interface PartyHudPanelProps {
  party: PartyStateDTO;
  selfId: string;
  selfMapId: MapId;
  selectedTarget: SelectedTargetHud | null;
  friendIds: Set<string>;
  onSelectTeammate: (characterId: string) => boolean;
  onInspectPlayer: (characterId: string) => void;
  onNavigateToTeammate?: (x: number, z: number) => void;
  onWhisperPlayer: (playerName: string) => void;
  onAddFriend: (playerName: string) => void;
  onOpenPartyModal: () => void;
}

export function PartyHudPanel({
  party,
  selfId,
  selfMapId,
  selectedTarget,
  friendIds,
  onSelectTeammate,
  onInspectPlayer,
  onNavigateToTeammate,
  onWhisperPlayer,
  onAddFriend,
  onOpenPartyModal,
}: PartyHudPanelProps) {
  const selfCoords = useHudStore((s) => s.coords);
  const [collapsed, setCollapsed] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState('');

  const isLeader = party.leaderId === selfId;
  const bonusPct = Math.min(50, Math.max(0, (party.members.length - 1) * 10));
  const teammates = party.members.filter((m) => m.characterId !== selfId);
  const memberIdSet = new Set(party.members.map((m) => m.characterId));
  const invitableTarget =
    selectedTarget?.kind === 'player' && !memberIdSet.has(selectedTarget.id)
      ? selectedTarget
      : null;

  return (
    <div className="inksnow-paper-quest pointer-events-auto w-[264px] rounded-lg px-2.5 py-2 text-[11px] text-[#271f17]">
      {/* 顶部标题与快捷操作 */}
      <div className="flex items-center justify-between gap-1 border-b border-[rgba(107,82,52,0.22)] pb-1">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="flex min-w-0 items-center gap-1 text-left"
          title={collapsed ? '展开小队面板' : '收起小队面板'}
        >
          <SealStamp text="队" tone="azure" size="sm" />
          <span className="font-serif-wuxia truncate text-[12.5px] font-bold text-[#241b12]">
            江湖小队
          </span>
          <span className="shrink-0 text-[10px] font-semibold text-[#5b4b38] tabular-nums">
            ({party.members.length}/6)
          </span>
          {bonusPct > 0 && (
            <span className="shrink-0 rounded bg-[#d5ece1] px-1 py-0.5 text-[9px] font-bold leading-none text-[#1a6247] tabular-nums">
              +{bonusPct}%
            </span>
          )}
        </button>

        <div className="flex shrink-0 items-center gap-1 text-[10px]">
          {isLeader && party.members.length < 6 && !collapsed && (
            <button
              type="button"
              onClick={() => setInviteOpen((v) => !v)}
              className={`rounded px-1.5 py-0.5 font-semibold transition ${
                inviteOpen
                  ? 'bg-[#3f7c66] text-[#fff9ec]'
                  : 'bg-[#e8dcc2] text-[#2d2217] hover:bg-[#3f7c66]/20 hover:text-[#175740]'
              }`}
            >
              邀请
            </button>
          )}
          <button
            type="button"
            onClick={onOpenPartyModal}
            title="打开组队面板 (T)"
            className="rounded px-1 py-0.5 font-semibold text-[#5b4b38] transition hover:bg-[#3f7c66]/12 hover:text-[#1f634b]"
          >
            详情
          </button>
          <button
            type="button"
            onClick={() => zoneClient.sendPartyLeave()}
            title="退出当前队伍"
            className="rounded px-1 py-0.5 font-semibold text-[#9e261a] transition hover:bg-[#f6dad6]"
          >
            离队
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            title={collapsed ? '展开' : '收起'}
            className="rounded px-1 py-0.5 font-bold text-[#6b5234] transition hover:bg-[#e7d8ba]"
          >
            {collapsed ? '▾' : '▴'}
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          {/* 快捷邀请栏（仅队长且未满员） */}
          {isLeader && inviteOpen && party.members.length < 6 && (
            <div className="mt-1.5 space-y-1.5 rounded-md border border-[rgba(107,82,52,0.28)] bg-[#f4ead1]/90 p-2">
              {invitableTarget && (
                <button
                  type="button"
                  onClick={() => {
                    zoneClient.sendPartyInvite(invitableTarget.id);
                    setInviteOpen(false);
                  }}
                  className="inksnow-btn-jade w-full truncate rounded px-2 py-1 text-[10.5px] font-semibold"
                >
                  邀请当前目标「{invitableTarget.name}」
                </button>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = inviteName.trim();
                  if (!clean) return;
                  zoneClient.sendPartyInvite(clean);
                  setInviteName('');
                  setInviteOpen(false);
                }}
                className="flex gap-1"
              >
                <input
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="输入角色名..."
                  className="inksnow-input-paper min-w-0 flex-1 rounded px-2 py-0.5 text-[10.5px]"
                />
                <button
                  type="submit"
                  className="inksnow-btn-azure shrink-0 rounded px-2 py-0.5 text-[10.5px] font-semibold"
                >
                  发送
                </button>
              </form>
            </div>
          )}

          {/* 队友列表（不含自己） */}
          <div className="inksnow-scroll mt-1.5 max-h-[calc(100vh-440px)] space-y-1.5 overflow-y-auto pr-0.5">
            {teammates.length === 0 ? (
              <div className="rounded-md border border-dashed border-[rgba(107,82,52,0.3)] bg-[#faf3e2]/70 px-2.5 py-2.5 text-center text-[10.5px] text-[#6b5a44]">
                暂无其他队友，可点击「邀请」或左键选中侠客组队
              </div>
            ) : (
              teammates.map((m) => {
                const sameMap = m.online && m.mapId === selfMapId;
                const hasCoords =
                  sameMap && typeof m.x === 'number' && typeof m.z === 'number';
                const dist = hasCoords
                  ? Math.hypot(m.x! - selfCoords.x, m.z! - selfCoords.z)
                  : null;
                const hpPct = Math.max(
                  0,
                  Math.min(100, (m.hp / Math.max(1, m.maxHp)) * 100),
                );
                const hasMp =
                  typeof m.mp === 'number' && typeof m.maxMp === 'number' && m.maxMp > 0;
                const mpPct = hasMp
                  ? Math.max(0, Math.min(100, (m.mp! / Math.max(1, m.maxMp!)) * 100))
                  : 100;
                const isFriend = friendIds.has(m.characterId);
                const isSelected =
                  selectedTarget?.kind === 'player' &&
                  selectedTarget.id === m.characterId;

                return (
                  <div
                    key={m.characterId}
                    className={`rounded-md border px-2 py-1.5 transition ${
                      isSelected
                        ? 'border-[#3f7c66] bg-[#e9f4ee]/92 shadow-[0_0_0_1px_rgba(63,124,102,0.28)]'
                        : 'border-[rgba(107,82,52,0.28)] bg-[#faf3e2]/90'
                    } ${!m.online ? 'opacity-65' : ''}`}
                  >
                    {/* 上部点击区域：选中队友 */}
                    <button
                      type="button"
                      onClick={() => {
                        if (m.online) {
                          onSelectTeammate(m.characterId);
                        }
                      }}
                      title={sameMap ? '点击选中该队友' : m.online ? '跨图队友' : '离线队友'}
                      className="block w-full text-left"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex min-w-0 items-center gap-1">
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              m.online ? 'bg-[#2e8a66]' : 'bg-[#8c8378]'
                            }`}
                          />
                          {m.isLeader && <SealStamp text="长" tone="gold" size="sm" />}
                          {m.sect && (
                            <span className="shrink-0 text-[#295947]">
                              <SectEmblem sect={m.sect} className="h-3.5 w-3.5" />
                            </span>
                          )}
                          <span className="font-serif-wuxia truncate text-[11.5px] font-bold text-[#241b12]">
                            {m.name}
                          </span>
                          <span className="shrink-0 text-[10px] font-semibold text-[#5b4b38] tabular-nums">
                            Lv.{m.level}
                          </span>
                        </div>
                        <span
                          className={`shrink-0 text-[9.5px] font-semibold tabular-nums ${
                            !m.online
                              ? 'text-[#7e7467]'
                              : !sameMap
                                ? 'text-[#6b5a44]'
                                : dist !== null && dist > 80
                                  ? 'text-[#b85a14]'
                                  : 'text-[#1e6a4f]'
                          }`}
                        >
                          {!m.online
                            ? '离线'
                            : !sameMap
                              ? WORLD_MAPS[m.mapId]?.name.split('·')[0].trim() ?? m.mapId
                              : dist !== null
                                ? `${Math.round(dist)}m`
                                : '同图'}
                        </span>
                      </div>

                      {/* 气血条 */}
                      <div className="inksnow-bevel-bar-sym relative mt-1 h-[13px] w-full overflow-hidden rounded-[2px]">
                        <div
                          className="inksnow-gauge-hp absolute inset-y-0 left-0 transition-[width] duration-200"
                          style={{ width: `${hpPct}%` }}
                        />
                        <div className="pointer-events-none relative z-10 flex h-full items-center justify-end px-1.5 text-[9.5px] font-bold leading-none text-[#fff9f2] tabular-nums drop-shadow-[0_1px_1.5px_rgba(32,12,8,0.95)]">
                          {m.hp} / {m.maxHp}
                        </div>
                      </div>

                      {/* 细内力条 */}
                      {hasMp && (
                        <div className="mt-0.5 h-[4px] w-full overflow-hidden rounded-[2px] bg-[#2a313a]/75">
                          <div
                            className="inksnow-gauge-mp h-full transition-[width] duration-200"
                            style={{ width: `${mpPct}%` }}
                          />
                        </div>
                      )}
                    </button>

                    {/* 下方常驻小操作按钮 */}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        disabled={!sameMap}
                        onClick={() => onInspectPlayer(m.characterId)}
                        className="rounded-full border border-[#6b5234]/40 bg-[#efe3c6] px-1.5 py-0.5 text-[9.5px] font-semibold leading-none text-[#2c2013] transition hover:border-[#2f7f9e] hover:bg-[#dceef5] hover:text-[#164e63] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        查看
                      </button>
                      <button
                        type="button"
                        disabled={!hasCoords || !onNavigateToTeammate}
                        onClick={() =>
                          hasCoords && onNavigateToTeammate?.(m.x!, m.z!)
                        }
                        title={
                          hasCoords
                            ? '自动寻路至队友身边'
                            : sameMap
                              ? '正在同步队友坐标'
                              : '仅支持同图寻路'
                        }
                        className="rounded-full border border-[#6b5234]/40 bg-[#efe3c6] px-1.5 py-0.5 text-[9.5px] font-semibold leading-none text-[#2c2013] transition hover:border-[#3f7c66] hover:bg-[#d7eee3] hover:text-[#175740] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        寻路
                      </button>
                      <button
                        type="button"
                        disabled={!m.online}
                        onClick={() => onWhisperPlayer(m.name)}
                        className="rounded-full border border-[#6b5234]/40 bg-[#efe3c6] px-1.5 py-0.5 text-[9.5px] font-semibold leading-none text-[#2c2013] transition hover:border-[#b8842d] hover:bg-[#f6e6c2] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        私聊
                      </button>
                      {!isFriend && (
                        <button
                          type="button"
                          disabled={!m.online}
                          onClick={() => onAddFriend(m.name)}
                          className="rounded-full border border-[#6b5234]/40 bg-[#efe3c6] px-1.5 py-0.5 text-[9.5px] font-semibold leading-none text-[#2c2013] transition hover:border-[#b8842d] hover:bg-[#f6e6c2] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          好友
                        </button>
                      )}
                      {isLeader && (
                        <>
                          <button
                            type="button"
                            onClick={() => zoneClient.sendPartyTransfer(m.characterId)}
                            title="移交队长"
                            className="rounded-full border border-[#b8842d]/55 bg-[#f4e2b8] px-1.5 py-0.5 text-[9.5px] font-semibold leading-none text-[#6e460d] transition hover:bg-[#edd292]"
                          >
                            转长
                          </button>
                          <button
                            type="button"
                            onClick={() => zoneClient.sendPartyKick(m.characterId)}
                            title="请离队伍"
                            className="rounded-full border border-[#b83324]/50 bg-[#f9e1dd] px-1.5 py-0.5 text-[9.5px] font-semibold leading-none text-[#942018] transition hover:bg-[#f4c6bf]"
                          >
                            请离
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}
