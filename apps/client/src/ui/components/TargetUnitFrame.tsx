import { useEffect, useState } from 'react';
import { resolveMonsterLevelThreat } from '@inksnow/shared';
import type { SelectedTargetHud } from '../../game/types.js';
import { SealStamp } from './WuxiaChrome.js';

interface TargetUnitFrameProps {
  target: SelectedTargetHud;
  playerLevel: number;
}

/**
 * 方案 B 中上双轴小卷轴对称目标框：含受击白血延迟条与越级压制提示笺
 */
export function TargetUnitFrame({ target, playerLevel }: TargetUnitFrameProps) {
  const hpPct = Math.max(0, Math.min(100, (target.hp / Math.max(1, target.maxHp)) * 100));
  const [trailPct, setTrailPct] = useState(hpPct);

  useEffect(() => {
    setTrailPct((prev) => (target.id ? (hpPct >= prev ? hpPct : prev) : hpPct));
    if (hpPct >= trailPct) return;
    const t = window.setTimeout(() => setTrailPct(hpPct), 140);
    return () => window.clearTimeout(t);
  }, [hpPct, target.id, trailPct]);

  useEffect(() => {
    setTrailPct(hpPct);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.id]);

  const targetThreat =
    target.kind === 'monster' ? resolveMonsterLevelThreat(playerLevel, target.level) : null;
  const lvDelta = target.level - playerLevel;

  return (
    <div className="inksnow-fade-up pointer-events-auto relative flex flex-col items-center">
      <div className="flex items-stretch">
        {/* 左小木轴 */}
        <div
          aria-hidden="true"
          className="my-0.5 w-2.5 shrink-0 rounded-l-md border border-[#4c361d] bg-gradient-to-r from-[#6c4f2b] via-[#d2ae70] to-[#7a5a32] shadow-md"
        />

        {/* 宣纸横幅目标主体 */}
        <div className="inksnow-paper-panel w-[290px] rounded-none border-x-0 px-3.5 py-2">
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
            <span
              className={`shrink-0 text-[11px] font-bold tabular-nums ${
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
