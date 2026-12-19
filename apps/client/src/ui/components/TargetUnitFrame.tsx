import { useEffect, useState } from 'react';
import {
  FACTION_LABELS,
  SECT_LABELS,
  resolveMonsterLevelThreat,
  type Faction,
} from '@inksnow/shared';
import type { SelectedTargetHud } from '../../game/types.js';
import { SealStamp } from './WuxiaChrome.js';

interface TargetUnitFrameProps {
  target: SelectedTargetHud;
  playerLevel: number;
  selfPartyId?: string | null;
  selfFaction?: Faction;
  friendIds?: Set<string>;
  onInspectPlayer?: (characterId: string) => void;
  onInviteParty?: (characterId: string) => void;
  onAddFriend?: (playerName: string) => void;
  onWhisperPlayer?: (playerName: string) => void;
  onInspectStall?: (characterId: string) => void;
  onBlacklistPlayer?: (playerName: string) => void;
  onClearTarget?: () => void;
}

function InspectPillIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <path
        d="M2.5 12s3.8-6.5 9.5-6.5S21.5 12 21.5 12s-3.8 6.5-9.5 6.5S2.5 12 2.5 12Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="2.8" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

function PartyPillIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <circle cx="9.2" cy="8.5" r="3" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M3.8 18.8c.6-3.2 2.6-5.1 5.4-5.1s4.8 1.9 5.4 5.1"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M15.6 6.4a2.5 2.5 0 0 1 0 4.8M17.2 14.3c1.6.5 2.7 1.8 3.2 4.1"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

function FriendPillIcon({
  added = false,
  className = 'h-3.5 w-3.5',
}: {
  added?: boolean;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <circle cx="9.5" cy="8.2" r="3.1" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M4 18.8c.6-3.2 2.7-5 5.5-5s4.9 1.8 5.5 5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      {added ? (
        <path
          d="M15.5 11.4 17.4 13.3 21 9.5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <path
          d="M18 8.2v5.4M15.3 10.9h5.4"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

function WhisperPillIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <path
        d="M4.5 6.5h15a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 3.5V17h-1A1.5 1.5 0 0 1 3 15.5V8a1.5 1.5 0 0 1 1.5-1.5Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function StallPillIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <path
        d="M4 9.5 6 5h12l2 4.5M4 9.5a2.6 2.6 0 0 0 5.3 0 2.6 2.6 0 0 0 5.4 0 2.6 2.6 0 0 0 5.3 0M5.5 11.8V19h13v-7.2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * 方案 B 中上双轴小卷轴对称目标框：含受击白血延迟条、越级压制提示笺与侠客交互操作条
 */
export function TargetUnitFrame({
  target,
  playerLevel,
  selfPartyId,
  selfFaction,
  friendIds,
  onInspectPlayer,
  onInviteParty,
  onAddFriend,
  onWhisperPlayer,
  onInspectStall,
  onBlacklistPlayer,
  onClearTarget,
}: TargetUnitFrameProps) {
  const hpPct = Math.max(0, Math.min(100, (target.hp / Math.max(1, target.maxHp)) * 100));
  const [trailPct, setTrailPct] = useState(hpPct);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    setTrailPct((prev) => (target.id ? (hpPct >= prev ? hpPct : prev) : hpPct));
    if (hpPct >= trailPct) return;
    const t = window.setTimeout(() => setTrailPct(hpPct), 140);
    return () => window.clearTimeout(t);
  }, [hpPct, target.id, trailPct]);

  useEffect(() => {
    setTrailPct(hpPct);
    setMoreOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.id]);

  const targetThreat =
    target.kind === 'monster' ? resolveMonsterLevelThreat(playerLevel, target.level) : null;
  const lvDelta = target.level - playerLevel;

  const isPlayer = target.kind === 'player';
  const isTeammate = Boolean(isPlayer && selfPartyId && target.partyId === selfPartyId);
  const isHostilePk = Boolean(
    isPlayer &&
      target.pkMode &&
      ((selfFaction === 'righteous' && target.faction === 'evil') ||
        (selfFaction === 'evil' && target.faction === 'righteous')),
  );
  const isFriend = Boolean(isPlayer && friendIds?.has(target.id));
  const playerSubLabel =
    isPlayer && target.sect
      ? `${SECT_LABELS[target.sect]}${
          target.faction && target.faction !== 'none'
            ? ` · ${FACTION_LABELS[target.faction as Faction] ?? ''}`
            : ''
        }`
      : null;

  return (
    <div className="inksnow-fade-up pointer-events-auto relative flex flex-col items-center">
      <div className="flex items-stretch">
        {/* 左小木轴 */}
        <div
          aria-hidden="true"
          className="my-0.5 w-2.5 shrink-0 rounded-l-md border border-[#4c361d] bg-gradient-to-r from-[#6c4f2b] via-[#d2ae70] to-[#7a5a32] shadow-md"
        />

        {/* 宣纸横幅目标主体 */}
        <div className="inksnow-paper-panel w-[308px] rounded-none border-x-0 px-3.5 py-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex min-w-0 items-center gap-1.5">
              {targetThreat === 'dangerous' && (
                <SealStamp text="险" tone="vermilion" size="sm" />
              )}
              {target.isBoss ? (
                <SealStamp text="首领" tone="gold" size="sm" />
              ) : target.kind === 'monster' ? (
                <SealStamp
                  text={target.isAggressive ? '主动' : '被动'}
                  tone={target.isAggressive ? 'vermilion' : 'jade'}
                  size="sm"
                />
              ) : target.kind === 'npc' ? (
                <SealStamp text="江湖" tone="jade" size="sm" />
              ) : isTeammate ? (
                <SealStamp text="队友" tone="jade" size="sm" />
              ) : isHostilePk ? (
                <SealStamp text="敌对" tone="vermilion" size="sm" />
              ) : (
                <SealStamp text="侠客" tone="azure" size="sm" />
              )}
              <span
                className={`font-serif-wuxia truncate text-[13px] font-bold ${
                  targetThreat === 'dangerous'
                    ? 'text-[#b5271d]'
                    : targetThreat === 'elevated'
                      ? 'text-[#b85a14]'
                      : targetThreat === 'trivial'
                        ? 'text-[#6e675d]'
                        : 'text-[#241b12]'
                }`}
              >
                {target.name}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {playerSubLabel && (
                <span className="text-[10px] font-medium text-[#6b5a44]">{playerSubLabel}</span>
              )}
              <span
                className={`text-[11px] font-bold tabular-nums ${
                  targetThreat === 'dangerous'
                    ? 'text-[#b5271d]'
                    : targetThreat === 'elevated'
                      ? 'text-[#b85a14]'
                      : targetThreat === 'trivial'
                        ? 'text-[#6e675d]'
                        : 'text-[#5b4b38]'
                }`}
              >
                Lv.{target.level}
              </span>
              {onClearTarget && (
                <button
                  type="button"
                  onClick={onClearTarget}
                  title="取消选中 (Esc)"
                  aria-label="取消选中"
                  className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-[#6b5234]/35 bg-[#efe4cb]/90 text-[9px] font-bold leading-none text-[#5b4b38] transition hover:border-[#b83324]/60 hover:bg-[#f9e1dd] hover:text-[#9e261a]"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          <div className="inksnow-bevel-bar-sym relative mt-1.5 h-[18px] w-full overflow-hidden rounded-[3px]">
            <div
              className="inksnow-gauge-trail absolute inset-y-0 left-0"
              style={{ width: `${trailPct}%` }}
            />
            <div
              className="inksnow-gauge-hp absolute inset-y-0 left-0 transition-[width] duration-150"
              style={{ width: `${hpPct}%` }}
            />
            <div className="pointer-events-none relative z-10 flex h-full items-center justify-between px-2.5 text-[10.5px] leading-none text-[#fff9f2] drop-shadow-[0_1px_1.5px_rgba(32,12,8,0.95)]">
              <span className="font-semibold">气血</span>
              <span className="font-bold tabular-nums">
                {target.hp} / {target.maxHp}
              </span>
            </div>
          </div>
        </div>

        {/* 右小木轴 */}
        <div
          aria-hidden="true"
          className="my-0.5 w-2.5 shrink-0 rounded-r-md border border-[#4c361d] bg-gradient-to-r from-[#7a5a32] via-[#d2ae70] to-[#6c4f2b] shadow-md"
        />
      </div>

      {isPlayer && (
        <div className="relative mt-1.5 flex flex-wrap items-center justify-center gap-1.5">
          <button
            type="button"
            onClick={() => onInspectPlayer?.(target.id)}
            className="inksnow-hud-medallion flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-bold leading-none"
          >
            <InspectPillIcon className="h-3.5 w-3.5" />
            <span>查看</span>
          </button>
          <button
            type="button"
            disabled={isTeammate}
            onClick={() => onInviteParty?.(target.id)}
            className="inksnow-hud-medallion flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-bold leading-none disabled:cursor-not-allowed disabled:opacity-65"
          >
            <PartyPillIcon className="h-3.5 w-3.5" />
            <span>{isTeammate ? '同队' : '组队'}</span>
          </button>
          <button
            type="button"
            disabled={isFriend}
            onClick={() => onAddFriend?.(target.name)}
            className="inksnow-hud-medallion flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-bold leading-none disabled:cursor-not-allowed disabled:opacity-65"
          >
            <FriendPillIcon added={isFriend} className="h-3.5 w-3.5" />
            <span>{isFriend ? '已好友' : '加好友'}</span>
          </button>
          <button
            type="button"
            onClick={() => onWhisperPlayer?.(target.name)}
            className="inksnow-hud-medallion flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-bold leading-none"
          >
            <WhisperPillIcon className="h-3.5 w-3.5" />
            <span>私聊</span>
          </button>
          {target.stallTitle && (
            <button
              type="button"
              onClick={() => onInspectStall?.(target.id)}
              className="inksnow-hud-medallion-active flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-bold leading-none"
            >
              <StallPillIcon className="h-3.5 w-3.5" />
              <span>看摊</span>
            </button>
          )}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              title="更多操作"
              aria-label="更多操作"
              className={`${
                moreOpen ? 'inksnow-hud-medallion-active' : 'inksnow-hud-medallion'
              } flex items-center justify-center rounded-full px-2 py-1 text-[10.5px] font-bold leading-none`}
            >
              ···
            </button>
            {moreOpen && (
              <div className="inksnow-paper-panel absolute right-0 top-full z-30 mt-1 min-w-[96px] overflow-hidden rounded-lg py-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    onBlacklistPlayer?.(target.name);
                  }}
                  className="block w-full px-3 py-1.5 text-left text-[11px] font-semibold text-[#8f2217] transition hover:bg-[#f6dad6]"
                >
                  加入黑名单
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    onClearTarget?.();
                  }}
                  className="block w-full px-3 py-1.5 text-left text-[11px] font-medium text-[#4f4030] transition hover:bg-[#eadbc0]"
                >
                  取消选中
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {targetThreat === 'dangerous' && (
        <div className="mt-1 rounded border border-[#b5271d]/55 bg-[#f9e1dd]/95 px-2.5 py-0.5 text-[10px] font-bold text-[#942018] shadow-sm">
          境界压制（高出 {lvDelta} 级）· 命中/伤害骤降且无经验掉落
        </div>
      )}
      {targetThreat === 'elevated' && (
        <div className="mt-1 rounded border border-[#b85a14]/50 bg-[#faecd8]/95 px-2.5 py-0.5 text-[10px] font-bold text-[#8c430d] shadow-sm">
          境界略高（+{lvDelta} 级）· 攻防受轻度压制
        </div>
      )}
      {targetThreat === 'trivial' && (
        <div className="mt-1 rounded border border-[#7c7161]/45 bg-[#eee7d8]/92 px-2.5 py-0.5 text-[10px] font-medium text-[#5c5347] shadow-sm">
          等级过低（低出 {Math.abs(lvDelta)} 级）· 击杀无经验与掉落
        </div>
      )}
    </div>
  );
}
