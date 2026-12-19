import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Faction, GenericSkillDef, SkillDef } from '@inksnow/shared';

export type TooltipSkillDef = SkillDef | GenericSkillDef;
import { getSkillIconUrl } from '../skillIcons.js';
import { CornerOrnaments, SealStamp } from './WuxiaChrome.js';

export type TooltipSealTone = 'gold' | 'azure' | 'jade' | 'vermilion';

export interface SkillTagMeta {
  label: string;
  tone: TooltipSealTone;
  subtitle: string;
}

/**
 * 根据技能机制归类墨漆浮窗上的印章标签与副标题
 */
export function classifySkillTag(skill: TooltipSkillDef): SkillTagMeta {
  if (skill.isToggle) {
    return {
      label: '轻功身法',
      tone: 'azure',
      subtitle: '开关增益 · 持续提速',
    };
  }
  if (skill.isBurst) {
    return {
      label: '怒气爆发',
      tone: 'vermilion',
      subtitle: '满怒 100% 自动激荡',
    };
  }
  if (skill.hotkey === 'A') {
    return {
      label: '门派普攻',
      tone: 'jade',
      subtitle: '右键自动连续挥击',
    };
  }
  if (skill.aoeRadius > 0 && skill.requiredJobTier >= 5) {
    return {
      label: '宗师群攻',
      tone: 'gold',
      subtitle: `群体范围 ${skill.aoeRadius}m`,
    };
  }
  if (skill.aoeRadius > 0) {
    return {
      label: '群体武功',
      tone: 'jade',
      subtitle: `群体范围 ${skill.aoeRadius}m`,
    };
  }
  if (skill.range >= 6.5) {
    return {
      label: '突进绝学',
      tone: 'azure',
      subtitle: `远程突进 ${skill.range}m`,
    };
  }
  if (skill.hits > 1) {
    return {
      label: '连斩武功',
      tone: 'gold',
      subtitle: `${skill.hits} 段连续打击`,
    };
  }
  return {
    label: '单体武功',
    tone: 'gold',
    subtitle: `近战距离 ${skill.range}m`,
  };
}

/**
 * 解析技能实际内力消耗（轻功四转进阶后减半）
 */
export function resolveSkillEffectiveMpCost(skill: TooltipSkillDef, jobTier = 0): number {
  return skill.mpCostTier4 !== undefined && jobTier >= 4 ? skill.mpCostTier4 : skill.mpCost;
}

interface WuxiaFloatingTooltipProps {
  anchorRect: DOMRect | null;
  width?: number;
  children: ReactNode;
}

/**
 * 统一挂载至 body 顶层的国风墨漆悬浮卡片容器，自动居中锚定并夹紧左右视口边界
 */
export function WuxiaFloatingTooltip({
  anchorRect,
  width = 304,
  children,
}: WuxiaFloatingTooltipProps) {
  if (!anchorRect || typeof document === 'undefined') return null;

  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 720;
  const cardWidth = Math.min(width, Math.max(220, viewportW - 24));
  const anchorCenterX = anchorRect.left + anchorRect.width / 2;
  const left = Math.max(
    12,
    Math.min(viewportW - cardWidth - 12, anchorCenterX - cardWidth / 2),
  );
  const bottom = Math.max(12, viewportH - anchorRect.top + 12);
  const arrowLeft = Math.max(20, Math.min(cardWidth - 20, anchorCenterX - left));

  return createPortal(
    <div
      role="tooltip"
      style={{ left, bottom, width: cardWidth }}
      className="pointer-events-none fixed z-[95]"
    >
      <div className="inksnow-paper-panel inksnow-theme-paper inksnow-tooltip-enter relative rounded-xl p-3.5 shadow-[0_14px_34px_rgba(24,20,14,0.34)]">
        <CornerOrnaments tone="jade" />
        {children}
        <span
          aria-hidden="true"
          style={{ left: arrowLeft - 5 }}
          className="absolute -bottom-[5px] h-2.5 w-2.5 rotate-45 border-r border-b border-[#6b5234] bg-[#ede2c8]"
        />
      </div>
    </div>,
    document.body,
  );
}

interface SkillTooltipCardProps {
  skill: TooltipSkillDef;
  hotkeyLabel?: string;
  faction?: Faction;
  unlocked: boolean;
  cooldownRemainMs?: number;
  currentMp?: number;
  playerJobTier?: number;
  isQinggongActive?: boolean;
}

export function SkillTooltipCard({
  skill,
  hotkeyLabel,
  faction = 'none',
  unlocked,
  cooldownRemainMs = 0,
  currentMp,
  playerJobTier = 0,
  isQinggongActive = false,
}: SkillTooltipCardProps) {
  const iconUrl = getSkillIconUrl(skill.id);
  const tag = classifySkillTag(skill);
  const effectiveMp = resolveSkillEffectiveMpCost(skill, playerJobTier);
  const notEnoughMp = currentMp !== undefined && effectiveMp > 0 && currentMp < effectiveMp;
  const cdSec = Math.max(0, cooldownRemainMs / 1000);
  const totalPct = Math.round(skill.multiplier * Math.max(1, skill.hits) * 100);

  const factionHint =
    faction === 'righteous'
      ? { text: '青云晴雪光效', cls: 'text-[#7dd3fc]' }
      : faction === 'evil'
        ? { text: '赤霄墨焰光效', cls: 'text-[#fb923c]' }
        : null;

  const stats: Array<{ label: string; value: string; cls: string }> = skill.isToggle
    ? [
        {
          label: '移速加成',
          value: playerJobTier >= 4 ? '+65% · 御风踏雪' : '+45%',
          cls: 'text-[#9de1f5]',
        },
        {
          label: '内力消耗',
          value: `${effectiveMp} / 秒`,
          cls: notEnoughMp ? 'text-[#f87171]' : 'text-[#8ad0e8]',
        },
        {
          label: '当前状态',
          value: isQinggongActive ? '御风中' : '未开启',
          cls: isQinggongActive ? 'text-[#9ae3c8]' : 'text-[#dcd1bf]',
        },
        {
          label: '调息时间',
          value: `${skill.cooldownSec.toFixed(1)} 秒`,
          cls: 'text-[#f6dfad]',
        },
      ]
    : skill.isBurst
      ? [
          { label: '触发条件', value: '满怒 100%', cls: 'text-[#fb923c]' },
          { label: '基础增益', value: '+25% 全攻防', cls: 'text-[#f6dfad]' },
          { label: '持续机制', value: '怒气自动激荡', cls: 'text-[#9ae3c8]' },
          {
            label: '调息时间',
            value: `${skill.cooldownSec.toFixed(1)} 秒`,
            cls: 'text-[#f6dfad]',
          },
        ]
      : [
          {
            label: '伤害倍率',
            value:
              skill.hits > 1
                ? `${totalPct}%（${skill.hits}段）`
                : skill.extraCritPct
                  ? `${totalPct}%（+${skill.extraCritPct}%暴）`
                  : `${totalPct}%`,
            cls: 'text-[#f6dfad]',
          },
          {
            label: '内力消耗',
            value: effectiveMp > 0 ? `${effectiveMp}` : '无消耗',
            cls: notEnoughMp ? 'text-[#f87171]' : 'text-[#8ad0e8]',
          },
          {
            label: '调息时间',
            value: `${skill.cooldownSec.toFixed(1)} 秒`,
            cls: cdSec > 0 ? 'text-[#fbbf24]' : 'text-[#dcd1bf]',
          },
          {
            label: skill.aoeRadius > 0 ? '群体范围' : '施展距离',
            value: skill.aoeRadius > 0 ? `${skill.aoeRadius}m` : `${skill.range}m`,
            cls: skill.aoeRadius > 0 ? 'text-[#9ae3c8]' : 'text-[#dcd1bf]',
          },
        ];

  let statusDot = 'bg-[#4ade80]';
  let statusText = hotkeyLabel ? `已就绪 · 按 [${hotkeyLabel}] 或点击施展` : '已就绪 · 可点击或装配施展';
  let statusCls = 'text-[#9ae3c8]';

  if (!unlocked) {
    statusDot = 'bg-[#f87171]';
    statusText = `尚未领悟 · 需 ${skill.requiredJobTier}转 Lv.${skill.unlockLevel}`;
    statusCls = 'text-[#fca5a5]';
  } else if (cdSec > 0) {
    statusDot = 'bg-[#fbbf24]';
    statusText = `调息冷却中 · 剩余 ${cdSec.toFixed(1)}s`;
    statusCls = 'text-[#fde68a]';
  } else if (skill.isToggle && isQinggongActive) {
    statusDot = 'bg-[#38bdf8] animate-pulse';
    statusText = hotkeyLabel ? `轻功御风中 · 按 [${hotkeyLabel}] 关闭` : '轻功御风中';
    statusCls = 'text-[#9de1f5]';
  } else if (notEnoughMp) {
    statusDot = 'bg-[#fb7185]';
    statusText = `内力不足（需 ${effectiveMp}，当前 ${currentMp}）`;
    statusCls = 'text-[#fda4af]';
  }

  return (
    <div className="space-y-2.5 text-xs">
      {/* 头部：图标 + 招式名 + 印章 */}
      <div className="flex items-start gap-2.5">
        {iconUrl ? (
          <img
            src={iconUrl}
            alt={skill.name}
            className={`h-12 w-12 shrink-0 rounded-lg border border-[rgba(242,207,130,0.55)] object-cover shadow-md ${
              unlocked ? '' : 'opacity-65 grayscale'
            }`}
          />
        ) : (
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-[rgba(242,207,130,0.45)] bg-[#141c21] font-serif-wuxia text-base font-bold text-[#f2cf82]">
            {skill.name.slice(0, 1)}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="font-serif-wuxia truncate text-sm font-bold text-[#fff8ea]">
                {skill.name}
              </span>
              {hotkeyLabel && (
                <span className="shrink-0 rounded border border-[rgba(242,207,130,0.45)] bg-[#0b1014] px-1.5 py-0.2 text-[10px] font-bold text-[#f2cf82]">
                  {hotkeyLabel}
                </span>
              )}
            </div>
            <SealStamp text={tag.label} tone={tag.tone} size="sm" />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[10px] text-[#b6aa96]">
            <span>
              {skill.requiredJobTier}转 · Lv.{skill.unlockLevel}
            </span>
            <span>·</span>
            <span>{tag.subtitle}</span>
          </div>
        </div>
      </div>

      {/* 2x2 关键数值面板 */}
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-lg border border-[rgba(216,178,108,0.18)] bg-[#0d1317]/75 px-2.5 py-2 text-[11px]">
        {stats.map((st) => (
          <div key={st.label} className="flex items-center justify-between gap-1">
            <span className="text-[#8e8577]">{st.label}</span>
            <span className={`font-semibold tabular-nums ${st.cls}`}>{st.value}</span>
          </div>
        ))}
      </div>

      {/* 心法描述 */}
      <p className="text-[11px] leading-relaxed text-[#dcd1bf]">{skill.description}</p>

      {/* 动态底栏状态 */}
      <div className="flex items-center justify-between gap-2 border-t border-[rgba(216,178,108,0.18)] pt-2 text-[10px]">
        <span className={`flex items-center gap-1.5 font-medium ${statusCls}`}>
          <span className={`inline-block h-1.5 w-1.5 rounded-full ${statusDot}`} />
          {statusText}
        </span>
        {factionHint && !skill.isToggle && (
          <span className={`shrink-0 ${factionHint.cls}`}>{factionHint.text}</span>
        )}
      </div>
    </div>
  );
}

interface ActionTooltipCardProps {
  title: string;
  hotkey?: string;
  badge?: { text: string; tone?: TooltipSealTone };
  description: string;
  meta?: Array<{ label: string; value: string; tone?: TooltipSealTone }>;
  footerHint?: string;
}

const META_TONE_CLASS: Record<TooltipSealTone, string> = {
  gold: 'text-[#f6dfad]',
  azure: 'text-[#9de1f5]',
  jade: 'text-[#9ae3c8]',
  vermilion: 'text-[#f8b4aa]',
};

/**
 * 轻量墨漆操作提示卡（适用于空技能槽、打坐、回城技能、红蓝药水与一键拾取）
 */
export function ActionTooltipCard({
  title,
  hotkey,
  badge,
  description,
  meta,
  footerHint,
}: ActionTooltipCardProps) {
  return (
    <div className="space-y-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="font-serif-wuxia truncate text-sm font-bold text-[#fff8ea]">
            {title}
          </span>
          {hotkey && (
            <span className="shrink-0 rounded border border-[rgba(242,207,130,0.45)] bg-[#0b1014] px-1.5 py-0.2 text-[10px] font-bold text-[#f2cf82]">
              {hotkey}
            </span>
          )}
        </div>
        {badge && <SealStamp text={badge.text} tone={badge.tone ?? 'gold'} size="sm" />}
      </div>

      {meta && meta.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[rgba(216,178,108,0.16)] bg-[#0d1317]/75 px-2.5 py-1.5 text-[11px]">
          {meta.map((item) => (
            <span key={item.label} className="flex items-center gap-1">
              <span className="text-[#8e8577]">{item.label}</span>
              <span className={`font-semibold ${META_TONE_CLASS[item.tone ?? 'gold']}`}>
                {item.value}
              </span>
            </span>
          ))}
        </div>
      )}

      <p className="text-[11px] leading-relaxed text-[#dcd1bf]">{description}</p>

      {footerHint && (
        <div className="border-t border-[rgba(216,178,108,0.16)] pt-1.5 text-[10px] text-[#9e9482]">
          {footerHint}
        </div>
      )}
    </div>
  );
}
