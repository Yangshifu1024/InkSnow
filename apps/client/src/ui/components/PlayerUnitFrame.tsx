import { useEffect, useState } from 'react';
import {
  FACTION_LABELS,
  SECT_LABELS,
  type PlayerSelfSnapshot,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { SealStamp, SectEmblem } from './WuxiaChrome.js';
import {
  AutoHuntIcon,
  CoinIcon,
  PeaceSwordIcon,
  PotionGourdIcon,
} from './WuxiaHudIcons.js';

interface PlayerUnitFrameProps {
  self: PlayerSelfSnapshot;
  showAutoConfig: boolean;
  onToggleAutoConfig: () => void;
}

function getHeroPortraitUrl(sect: PlayerSelfSnapshot['sect'], gender: PlayerSelfSnapshot['gender']): string | null {
  if (sect === 'blade') {
    return gender === 'female'
      ? './assets/iso/ui/portrait_blade_female.png'
      : './assets/iso/ui/portrait_blade_male.png';
  }
  return null;
}

/**
 * 方案 B 左上角非对称角色铭牌：
 * 圆盘雕花头像 + 弧形墨焰怒气环 + Lv 菱徽 + 右侧斜切宣纸气血/内力/怒气/修为经验 + 3枚竹玉徽钮
 */
export function PlayerUnitFrame({
  self,
  showAutoConfig,
  onToggleAutoConfig,
}: PlayerUnitFrameProps) {
  const hpPct = Math.max(0, Math.min(100, (self.hp / Math.max(1, self.maxHp)) * 100));
  const mpPct = Math.max(0, Math.min(100, (self.mp / Math.max(1, self.maxMp)) * 100));
  const ragePct = Math.max(0, Math.min(100, self.rage));
  const expPct =
    self.level >= 100
      ? Math.min(100, (self.paragonExp / Math.max(1, self.paragonExpToNext)) * 100)
      : Math.min(100, (self.exp / Math.max(1, self.expToNext)) * 100);

  // 受击白血延迟残影条
  const [trailHpPct, setTrailHpPct] = useState(hpPct);
  useEffect(() => {
    if (hpPct >= trailHpPct) {
      setTrailHpPct(hpPct);
      return;
    }
    const timer = window.setTimeout(() => setTrailHpPct(hpPct), 140);
    return () => window.clearTimeout(timer);
  }, [hpPct, trailHpPct]);

  const portraitUrl = getHeroPortraitUrl(self.sect, self.gender);
  const pkRemainSec = Math.ceil(self.pkCooldownRemainingMs / 1000);

  // 外圈弧形墨焰怒气环 SVG 几何参数（半径 41，周长 ≈ 257.6，铺展左侧 225° 弧段）
  const r = 41;
  const arcLen = (225 / 360) * 2 * Math.PI * r;
  const rageDash = (ragePct / 100) * arcLen;

  const rimFactionCls =
    self.faction === 'righteous'
      ? 'border-[#3d8fae]'
      : self.faction === 'evil'
        ? 'border-[#c45632]'
        : 'border-[#c89438]';

  return (
    <div className="pointer-events-auto relative flex flex-col items-start">
      <div className="relative flex items-start">
        {/* 右侧斜切暖宣纸竹木铭牌主体（向左衔接至头像盘下方） */}
        <div className="inksnow-bevel-plate ml-[42px] mt-1.5 flex w-[286px] flex-col gap-1 py-2 pl-12 pr-5">
          {/* 第一行：名号 + 称号印章 + 碎银 */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="font-serif-wuxia truncate text-[15px] font-bold tracking-wide text-[#241b12]">
                {self.name}
              </span>
              <SealStamp text={self.activeTitle} tone="jade" size="sm" />
            </div>
            {self.paragonLevel > 0 && (
              <span className="shrink-0 rounded bg-[#1f627e]/15 px-1 text-[10px] font-bold text-[#1b5a75]">
                巅{self.paragonLevel}
              </span>
            )}
          </div>

          {/* 第二行：门派 · 转职 · 阵营 + 铜钱碎银 */}
          <div className="flex items-center justify-between gap-1 text-[10.5px] leading-none text-[#5d4e3b]">
            <span className="truncate font-medium">
              {SECT_LABELS[self.sect]} · {self.jobTier}转 · {FACTION_LABELS[self.faction]}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 font-bold text-[#8a5b12] tabular-nums">
              <CoinIcon className="h-3.5 w-3.5" />
              {self.gold.toLocaleString()} 两
            </span>
          </div>

          {/* 斜切气血条（含延迟白血残影与护盾标） */}
          <div className="inksnow-bevel-bar relative mt-0.5 h-[19px] w-full overflow-hidden">
            <div
              className="inksnow-gauge-trail absolute inset-y-0 left-0"
              style={{ width: `${trailHpPct}%` }}
            />
            <div
              className="inksnow-gauge-hp absolute inset-y-0 left-0 transition-[width] duration-150"
              style={{ width: `${hpPct}%` }}
            />
            <div className="pointer-events-none relative z-10 flex h-full items-center justify-between px-2 pr-3 text-[10.5px] leading-none text-[#fff9f2] drop-shadow-[0_1px_1.5px_rgba(32,12,8,0.95)]">
              <span className="flex items-center gap-1 font-semibold">
                <span>气血</span>
                {(self.shieldHp ?? 0) > 0 && (
                  <span className="rounded bg-[#2b7fa0]/90 px-1 py-px text-[9px] font-bold text-[#eefbff]">
                    +{self.shieldHp}
                  </span>
                )}
              </span>
              <span className="font-bold tabular-nums">
                {self.hp}/{self.maxHp}
              </span>
            </div>
          </div>

          {/* 斜切内力条 */}
          <div className="inksnow-bevel-bar relative h-[16px] w-[95%] overflow-hidden">
            <div
              className="inksnow-gauge-mp absolute inset-y-0 left-0 transition-[width] duration-150"
              style={{ width: `${mpPct}%` }}
            />
            <div className="pointer-events-none relative z-10 flex h-full items-center justify-between px-2 pr-3 text-[10px] leading-none text-[#eefbff] drop-shadow-[0_1px_1.5px_rgba(12,28,38,0.95)]">
              <span className="font-semibold">内力</span>
              <span className="font-bold tabular-nums">
                {self.mp}/{self.maxMp}
              </span>
            </div>
          </div>

          {/* 墨焰怒气细槽 */}
          <div className="mt-0.5 flex items-center gap-1.5 text-[9.5px] leading-none">
            <span className="w-[54px] shrink-0 font-bold text-[#8a4c14]">
              墨焰怒气
            </span>
            <div className="inksnow-bevel-bar relative h-[9px] flex-1 overflow-hidden">
              <div
                className="inksnow-gauge-rage h-full transition-[width] duration-150"
                style={{ width: `${ragePct}%` }}
              />
            </div>
            <span className="w-[34px] shrink-0 text-right font-bold text-[#7c410d] tabular-nums">
              {self.isRageActive ? '爆发' : `${ragePct}%`}
            </span>
          </div>

          {/* 修为经验细槽（严格保留在左上角墨焰怒气下方） */}
          <div className="flex items-center gap-1.5 text-[9.5px] leading-none">
            <span className="w-[54px] shrink-0 font-bold text-[#7d5a17]">
              {self.level >= 100 ? '巅峰经验' : '修为经验'}
            </span>
            <div className="inksnow-bevel-bar relative h-[9px] flex-1 overflow-hidden">
              <div
                className="inksnow-gauge-exp h-full transition-[width] duration-150"
                style={{ width: `${expPct}%` }}
              />
            </div>
            <span className="w-[34px] shrink-0 text-right font-bold text-[#6e4c0f] tabular-nums">
              {expPct.toFixed(1)}%
            </span>
          </div>
        </div>

        {/* 左侧雕花圆盘头像 + 外圈弧形墨焰怒气环 + 等级菱徽 */}
        <div className="pointer-events-none absolute -left-0.5 top-0 flex h-[88px] w-[88px] items-center justify-center">
          {/* 弧形墨焰怒气充能环 */}
          <svg
            viewBox="0 0 92 92"
            className="absolute inset-0 h-full w-full drop-shadow-[0_2px_6px_rgba(24,18,12,0.35)]"
            aria-hidden="true"
          >
            <g transform="rotate(115 46 46)">
              <circle
                cx="46"
                cy="46"
                r={r}
                fill="none"
                stroke="rgba(48, 36, 24, 0.55)"
                strokeWidth="5"
                strokeDasharray={`${arcLen} ${2 * Math.PI * r}`}
                strokeLinecap="round"
              />
              <circle
                cx="46"
                cy="46"
                r={r}
                fill="none"
                stroke={self.isRageActive ? '#f7cf62' : '#e07d24'}
                strokeWidth="4"
                strokeDasharray={`${rageDash} ${2 * Math.PI * r}`}
                strokeLinecap="round"
                className="transition-[stroke-dasharray] duration-200"
              />
            </g>
          </svg>

          {/* 雕花竹木铜框头像本体 */}
          <div
            className={`relative h-[74px] w-[74px] overflow-hidden rounded-full border-[3px] ${rimFactionCls} bg-[#f3ead6] shadow-[0_0_0_2px_#5c4427,inset_0_2px_6px_rgba(40,30,18,0.22),0_6px_14px_rgba(24,18,12,0.4)]`}
          >
            {portraitUrl ? (
              <img
                src={portraitUrl}
                alt={self.name}
                className="h-full w-full scale-[1.08] object-cover object-top"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-[#eaf0e6] to-[#d6e2d6] text-[#295947]">
                <SectEmblem sect={self.sect} className="h-9 w-9" />
              </div>
            )}
          </div>

          {/* 左下朱砂铜边等级菱徽 */}
          <div className="absolute bottom-0.5 left-0 flex h-8 w-8 items-center justify-center">
            <span className="h-6 w-6 rotate-45 rounded-[4px] border-[1.5px] border-[#f2dfb2] bg-gradient-to-br from-[#d84f3d] to-[#9b271c] shadow-[0_0_0_1px_#541d15,0_2px_6px_rgba(28,12,8,0.45)]" />
            <span className="font-serif-wuxia absolute text-[10px] font-bold leading-none text-[#fff8ee] tabular-nums">
              {self.level}
            </span>
          </div>
        </div>
      </div>

      {/* 正下方 3 枚竹玉小徽钮：和平/PK、自动吃药、一键挂机 */}
      <div className="ml-[86px] mt-1.5 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => zoneClient.sendTogglePk(!self.pkMode)}
          title="开启后经验+50% / 爆率+20%，仅限非安全区且已分宗侠客"
          className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-bold leading-none ${
            self.pkMode
              ? 'inksnow-hud-medallion-danger'
              : 'inksnow-hud-medallion'
          }`}
        >
          <PeaceSwordIcon pkMode={self.pkMode} className="h-3.5 w-3.5" />
          <span>
            {self.pkMode
              ? `PK${pkRemainSec > 0 ? ` ${Math.floor(pkRemainSec / 60)}:${String(pkRemainSec % 60).padStart(2, '0')}` : ''}`
              : '和平'}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleAutoConfig}
          title="设置气血/内力自动补药阈值"
          className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-bold leading-none ${
            showAutoConfig
              ? 'inksnow-hud-medallion-active'
              : 'inksnow-hud-medallion'
          }`}
        >
          <PotionGourdIcon className="h-3.5 w-3.5" />
          <span>吃药 {self.autoSettings.autoPotionHpPct}%</span>
        </button>

        <button
          type="button"
          onClick={() =>
            zoneClient.sendUpdateAutoSettings({
              autoHunt: !self.autoSettings.autoHunt,
            })
          }
          title="开启/停止围绕当前坐标 35m 范围自动挂机"
          className={`relative flex items-center gap-1 overflow-hidden rounded-full px-2.5 py-1 text-[10.5px] font-bold leading-none ${
            self.autoSettings.autoHunt
              ? 'inksnow-hud-medallion-active'
              : 'inksnow-hud-medallion'
          }`}
        >
          {self.autoSettings.autoHunt && (
            <span
              aria-hidden="true"
              className="inksnow-slot-flow-ring inksnow-slot-flow-gold rounded-full"
            />
          )}
          <AutoHuntIcon className="h-3.5 w-3.5" />
          <span>{self.autoSettings.autoHunt ? '挂机中' : '挂机'}</span>
        </button>
      </div>

      {/* 自动吃药宣纸小浮笺 */}
      {showAutoConfig && (
        <div className="inksnow-paper-panel inksnow-fade-up ml-[86px] mt-1.5 w-[238px] rounded-xl p-3 text-[11px] text-[#2c2218]">
          <label className="block font-medium">
            气血低于{' '}
            <span className="font-bold text-[#a82d20] tabular-nums">
              {self.autoSettings.autoPotionHpPct}%
            </span>{' '}
            自动补血
            <input
              type="range"
              min={0}
              max={90}
              step={5}
              value={self.autoSettings.autoPotionHpPct}
              onChange={(e) =>
                zoneClient.sendUpdateAutoSettings({
                  autoPotionHpPct: Number(e.target.value),
                })
              }
              className="mt-1 w-full accent-[#b83324]"
            />
          </label>
          <label className="mt-2 block font-medium">
            内力低于{' '}
            <span className="font-bold text-[#1d637f] tabular-nums">
              {self.autoSettings.autoPotionMpPct}%
            </span>{' '}
            自动回蓝
            <input
              type="range"
              min={0}
              max={90}
              step={5}
              value={self.autoSettings.autoPotionMpPct}
              onChange={(e) =>
                zoneClient.sendUpdateAutoSettings({
                  autoPotionMpPct: Number(e.target.value),
                })
              }
              className="mt-1 w-full accent-[#2f7f9e]"
            />
          </label>
        </div>
      )}
    </div>
  );
}
