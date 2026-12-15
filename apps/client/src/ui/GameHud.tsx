import { useEffect, useRef, useState } from 'react';
import {
  ALL_SKILLS,
  FACTION_LABELS,
  HOTBAR_SKILL_KEYS,
  HP_POTION_ITEM_IDS,
  ITEM_TEMPLATES,
  MP_POTION_ITEM_IDS,
  QUEST_DEFS,
  SECT_LABELS,
  WORLD_MAPS,
  getQinggongSkillForSect,
  isSkillUnlocked,
  type AnySkillId,
} from '@inksnow/shared';
import { zoneClient } from '../net/colyseusClient.js';
import { audioEngine, type AudioSettings } from '../audio/AudioEngine.js';
import { useHudStore } from '../state/hudStore.js';
import {
  CornerOrnaments,
  SealStamp,
  SectEmblem,
} from './components/WuxiaChrome.js';
import { EndgameModal } from './modals/EndgameModal.js';
import { ForgeModal } from './modals/ForgeModal.js';
import { InventoryModal } from './modals/InventoryModal.js';
import { NpcModal } from './modals/NpcModal.js';
import { ParagonModal } from './modals/ParagonModal.js';
import { PartyModal } from './modals/PartyModal.js';
import { QigongModal } from './modals/QigongModal.js';
import { QuestModal } from './modals/QuestModal.js';
import { SkillsModal } from './modals/SkillsModal.js';
import { SocialModal } from './modals/SocialModal.js';
import { StallModal } from './modals/StallModal.js';
import { WorldMapModal } from './modals/WorldMapModal.js';

interface GameHudProps {
  onLeaveWorld: () => Promise<void>;
  onCastSkill: (skillId: AnySkillId) => void;
  onMinimapMove?: (x: number, z: number) => void;
}

const MP_POTION_SHORT_LABELS: Record<string, string> = {
  mp_potion_small: '小蓝药',
  mp_potion_mid: '山参精',
};

const HP_POTION_SHORT_LABELS: Record<string, string> = {
  hp_potion_small: '小红药',
  hp_potion_mid: '中红药',
  hp_potion_large: '九转丹',
};

export function GameHud({ onLeaveWorld, onCastSkill, onMinimapMove }: GameHudProps) {
  const {
    self,
    coords,
    visiblePlayerCount,
    selectedTarget,
    minimapDots,
    nearestLootId,
    toasts,
    dismissToast,
    activeModal,
    toggleModal,
    pendingPartyInvite,
    setPendingPartyInvite,
    chatMessages,
    mails,
  } = useHudStore();

  const [nowMs, setNowMs] = useState(Date.now());
  const [showAutoConfig, setShowAutoConfig] = useState(false);
  const [chatCollapsed, setChatCollapsed] = useState(false);
  const [chatChannel, setChatChannel] = useState<'world' | 'party' | 'guild'>('world');
  const [chatInput, setChatInput] = useState('');
  const [audioCfg, setAudioCfg] = useState<AudioSettings>(() => audioEngine.getSettings());
  const [potionPicker, setPotionPicker] = useState<'mp' | 'hp' | null>(null);
  const potionAreaRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!potionPicker) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        potionAreaRef.current &&
        !potionAreaRef.current.contains(e.target as Node)
      ) {
        setPotionPicker(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [potionPicker]);

  useEffect(() => {
    const maxCdEnd = self ? Math.max(0, ...Object.values(self.cooldowns)) : 0;
    if (maxCdEnd <= Date.now()) {
      return;
    }
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (now > maxCdEnd + 150) {
        window.clearInterval(id);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [self?.cooldowns]);

  useEffect(() => {
    if (toasts.length === 0) return;
    const t = window.setTimeout(() => {
      dismissToast(toasts[0].id);
    }, 4200);
    return () => window.clearTimeout(t);
  }, [toasts, dismissToast]);

  if (!self) return null;

  const mapCfg = WORLD_MAPS[self.mapId];
  const hpPct = Math.max(0, Math.min(100, (self.hp / Math.max(1, self.maxHp)) * 100));
  const mpPct = Math.max(0, Math.min(100, (self.mp / Math.max(1, self.maxMp)) * 100));
  const ragePct = Math.max(0, Math.min(100, self.rage));
  const expPct =
    self.level >= 100
      ? Math.min(100, (self.paragonExp / Math.max(1, self.paragonExpToNext)) * 100)
      : Math.min(100, (self.exp / Math.max(1, self.expToNext)) * 100);

  const activeQuests = self.quests.filter((q) => q.status === 'active').slice(0, 3);
  const pkRemainSec = Math.ceil(self.pkCooldownRemainingMs / 1000);
  const minimapScale = 112 / Math.max(1, mapCfg.halfExtent * 2);
  const unclaimedMailCount = mails.filter((m) => !m.claimed).length;

  const medallionRingCls =
    self.faction === 'righteous'
      ? 'border-[#5ec2dc] bg-[#16313d] text-[#9de1f5]'
      : self.faction === 'evil'
        ? 'border-[#e05a47] bg-[#361715] text-[#ffb4a9]'
        : 'border-[#d9a74a] bg-[#2a2214] text-[#f6dfad]';

  const navButtons: Array<{
    key: Parameters<typeof toggleModal>[0];
    label: string;
    hotkey?: string;
    accent?: 'gold' | 'azure' | 'jade';
    badge?: number;
  }> = [
    { key: 'inventory', label: '背包', hotkey: 'B' },
    { key: 'forge', label: '百炼', accent: 'gold' },
    { key: 'skills', label: '武功', hotkey: 'J', accent: 'gold' },
    { key: 'qigong', label: '气功', hotkey: 'K' },
    { key: 'paragon', label: '巅峰', hotkey: 'P' },
    { key: 'quests', label: '任务', hotkey: 'L' },
    { key: 'party', label: '组队', hotkey: 'T' },
    { key: 'social', label: '社交', accent: 'azure' },
    { key: 'endgame', label: '风云', accent: 'gold', badge: unclaimedMailCount },
    { key: 'map', label: '舆图', hotkey: 'M', accent: 'jade' },
    { key: 'stall', label: '摆摊' },
  ];

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3.5 text-[#f4ede0]">
      {/* 顶部栏：左侧角色铭牌 + 中央目标条/传音公告 + 右侧罗盘小地图与功能坊 */}
      <div className="flex items-start justify-between gap-3">
        {/* 左上角色漆器铭牌 */}
        <div className="inksnow-lacquer-panel pointer-events-auto relative w-[340px] rounded-2xl p-3.5">
          <CornerOrnaments tone="gold" />

          <div className="flex items-center gap-3">
            {/* 门派圆徽 + 等级角标 */}
            <div className="relative shrink-0">
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-full border-2 shadow-inner ${medallionRingCls}`}
              >
                <SectEmblem sect={self.sect} className="h-6 w-6" />
              </div>
              <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded-full border border-[#f2cf82]/60 bg-[#141a1d] px-1.5 py-px text-[10px] font-bold text-[#f6dfad]">
                Lv.{self.level}
              </span>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="font-serif-wuxia truncate text-base font-bold text-[#f6dfad]">
                    {self.name}
                  </span>
                  <SealStamp text={self.activeTitle} tone="jade" size="sm" />
                </div>
                {self.paragonLevel > 0 && (
                  <span className="shrink-0 text-[11px] font-semibold text-[#9de1f5]">
                    巅{self.paragonLevel}
                  </span>
                )}
              </div>

              <div className="mt-1 flex items-center justify-between text-[11px] text-[#b6aa96]">
                <span className="truncate">
                  {SECT_LABELS[self.sect]} · {self.jobTier}转 · {FACTION_LABELS[self.faction]}
                </span>
                <span className="shrink-0 font-semibold text-[#f2cf82]">
                  {self.gold.toLocaleString()} 两
                </span>
              </div>
            </div>
          </div>

          {/* 气血 / 内力 / 墨焰怒气条 */}
          <div className="mt-3 space-y-1.5 text-[11px]">
            <div>
              <div className="mb-0.5 flex items-center justify-between text-[#f8d0ca]">
                <span className="flex items-center gap-1.5 font-medium">
                  气血
                  {(self.shieldHp ?? 0) > 0 && (
                    <span className="inksnow-seal inksnow-seal-azure px-1.5 py-px text-[9px]">
                      护盾 +{self.shieldHp}
                    </span>
                  )}
                </span>
                <span className="tabular-nums">
                  {self.hp} / {self.maxHp}
                </span>
              </div>
              <div className="inksnow-gauge-track h-2.5 overflow-hidden rounded-full">
                <div
                  className="inksnow-gauge-hp h-full transition-all duration-150"
                  style={{ width: `${hpPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="mb-0.5 flex items-center justify-between text-[#bce7f5]">
                <span className="font-medium">内力</span>
                <span className="tabular-nums">
                  {self.mp} / {self.maxMp}
                </span>
              </div>
              <div className="inksnow-gauge-track h-2 overflow-hidden rounded-full">
                <div
                  className="inksnow-gauge-mp h-full transition-all duration-150"
                  style={{ width: `${mpPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="mb-0.5 flex items-center justify-between text-[#f7ce86]">
                <span className="font-medium">
                  墨焰怒气{self.isRageActive ? '（自动爆发中）' : '（满100%自动爆发）'}
                </span>
                <span className="tabular-nums">{ragePct}%</span>
              </div>
              <div className="inksnow-gauge-track h-1.5 overflow-hidden rounded-full">
                <div
                  className="inksnow-gauge-rage h-full transition-all duration-150"
                  style={{ width: `${ragePct}%` }}
                />
              </div>
            </div>
          </div>

          {/* PK 开关 / 自动吃药 / 一键挂机 */}
          <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => zoneClient.sendTogglePk(!self.pkMode)}
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                self.pkMode ? 'inksnow-btn-vermilion' : 'inksnow-btn-ink'
              }`}
              title="开启后经验+50% / 爆率+20%，仅限非安全区且已分宗侠客"
            >
              {self.pkMode
                ? `PK中 (+50%经验)${pkRemainSec > 0 ? ` ${Math.floor(pkRemainSec / 60)}:${String(pkRemainSec % 60).padStart(2, '0')}` : ''}`
                : '和平模式'}
            </button>

            <button
              type="button"
              onClick={() => setShowAutoConfig((v) => !v)}
              className={`rounded-lg px-2.5 py-1 font-semibold ${
                showAutoConfig ? 'inksnow-btn-jade' : 'inksnow-btn-ink text-[#9ae3c8]'
              }`}
            >
              吃药 ({self.autoSettings.autoPotionHpPct}%)
            </button>

            <button
              type="button"
              onClick={() =>
                zoneClient.sendUpdateAutoSettings({
                  autoHunt: !self.autoSettings.autoHunt,
                })
              }
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                self.autoSettings.autoHunt
                  ? 'inksnow-btn-gold'
                  : 'inksnow-btn-ink text-[#f2cf82]'
              }`}
            >
              {self.autoSettings.autoHunt ? '停止挂机' : '一键挂机'}
            </button>
          </div>

          {showAutoConfig && (
            <div className="inksnow-lacquer-subcard mt-2.5 rounded-xl p-3 text-[11px]">
              <label className="block text-[#dcd1bf]">
                气血低于 <span className="font-bold text-[#f8d0ca]">{self.autoSettings.autoPotionHpPct}%</span> 自动补血：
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
                  className="mt-1 w-full accent-[#d9a74a]"
                />
              </label>
              <label className="mt-2 block text-[#dcd1bf]">
                内力低于 <span className="font-bold text-[#bce7f5]">{self.autoSettings.autoPotionMpPct}%</span> 自动回蓝：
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
                  className="mt-1 w-full accent-[#5ec2dc]"
                />
              </label>
            </div>
          )}
        </div>

        {/* 中上目标条与系统飞鸽提示 */}
        <div className="flex flex-1 flex-col items-center gap-2">
          {selectedTarget && (
            <div className="inksnow-lacquer-panel inksnow-fade-up pointer-events-auto relative w-80 rounded-2xl px-4 py-2.5">
              <CornerOrnaments tone="gold" />
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex min-w-0 items-center gap-1.5">
                  {selectedTarget.isBoss ? (
                    <SealStamp text="首领" tone="gold" size="sm" />
                  ) : selectedTarget.kind === 'monster' ? (
                    <SealStamp
                      text={selectedTarget.isAggressive ? '主动' : '被动'}
                      tone={selectedTarget.isAggressive ? 'vermilion' : 'jade'}
                      size="sm"
                    />
                  ) : (
                    <SealStamp text="侠客" tone="azure" size="sm" />
                  )}
                  <span className="font-serif-wuxia truncate font-bold text-[#fff8ea]">
                    {selectedTarget.name}
                  </span>
                </div>
                <span className="shrink-0 text-[11px] font-semibold text-[#d6cbb7]">
                  Lv.{selectedTarget.level}
                </span>
              </div>

              <div className="mt-1.5 flex items-center gap-2">
                <div className="inksnow-gauge-track h-2 flex-1 overflow-hidden rounded-full">
                  <div
                    className="inksnow-gauge-hp h-full transition-all duration-150"
                    style={{
                      width: `${Math.max(0, Math.min(100, (selectedTarget.hp / Math.max(1, selectedTarget.maxHp)) * 100))}%`,
                    }}
                  />
                </div>
                <span className="w-20 text-right text-[10px] tabular-nums text-[#d6cbb7]">
                  {selectedTarget.hp}/{selectedTarget.maxHp}
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-col items-center gap-1.5">
            {toasts.map((t) => (
              <div
                key={t.id}
                className={`inksnow-fade-up rounded-xl border px-4 py-1.5 text-xs font-medium shadow-xl backdrop-blur-md ${
                  t.level === 'error'
                    ? 'border-[#e05a47]/65 bg-[#321512]/90 text-[#ffd6d0]'
                    : 'border-[#d9a74a]/55 bg-[#192227]/90 text-[#f6dfad]'
                }`}
              >
                {t.message}
              </div>
            ))}
          </div>
        </div>

        {/* 右上区域、罗盘小地图与江湖任务 */}
        <div className="pointer-events-auto flex flex-col items-end gap-2.5">
          <div className="inksnow-lacquer-panel relative flex w-68 flex-col items-center gap-2 rounded-2xl p-3">
            <CornerOrnaments tone="gold" />

            <div className="flex w-full items-center justify-between gap-2 text-xs">
              <span className="font-serif-wuxia truncate text-sm font-bold text-[#9ae3c8]">
                {mapCfg.name}
                {self.mapId === 'paragon_realm' && self.paragonTier
                  ? ` · T${self.paragonTier}`
                  : ''}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setAudioCfg(audioEngine.toggleMute())}
                  className="inksnow-btn-ink rounded px-1.5 py-0.5 text-[10px]"
                  title="开关战斗与交易音效"
                >
                  {audioCfg.muted ? '静音' : '音效'}
                </button>
                <button
                  type="button"
                  onClick={() => setAudioCfg(audioEngine.toggleBgm())}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    audioCfg.bgmEnabled && !audioCfg.muted
                      ? 'inksnow-btn-gold'
                      : 'inksnow-btn-ink text-[#948977]'
                  }`}
                  title="开关五声音阶江湖雅乐"
                >
                  雅乐
                </button>
              </div>
            </div>

            <div className="flex w-full items-center justify-between text-[11px] text-[#b6aa96]">
              <span>
                坐标 ({coords.x}, {coords.z})
              </span>
              <span>同屏 {visiblePlayerCount} 人</span>
            </div>

            {/* 指南罗盘小地图（保留 112x112 坐标投影） */}
            <div className="relative shrink-0 p-1.5">
              <span className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 text-[9px] font-bold text-[#d9a74a]">
                北
              </span>
              <span className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 text-[9px] text-[#948977]">
                南
              </span>
              <span className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 text-[9px] text-[#948977]">
                西
              </span>
              <span className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 text-[9px] text-[#948977]">
                东
              </span>

              <svg
                width={112}
                height={112}
                viewBox="-56 -56 112 112"
                onClick={(e) => {
                  if (!onMinimapMove) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const svgX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 112 - 56;
                  const svgY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 112 - 56;
                  onMinimapMove(svgX / minimapScale, -svgY / minimapScale);
                }}
                className="cursor-pointer rounded-xl border border-[rgba(216,178,108,0.4)] bg-[#132022] transition hover:border-[#f2cf82]"
              >
                <title>左键点击小地图自动寻路</title>
                <circle
                  cx={mapCfg.safeZone.x * minimapScale}
                  cy={-mapCfg.safeZone.z * minimapScale}
                  r={mapCfg.safeZone.radius * minimapScale}
                  fill="rgba(94,194,220,0.12)"
                  stroke="rgba(94,194,220,0.52)"
                  strokeDasharray="2.5 2"
                  strokeWidth="0.9"
                />
                {minimapDots.map((d) => (
                  <circle
                    key={`${d.kind}_${d.id}`}
                    cx={d.x * minimapScale}
                    cy={-d.z * minimapScale}
                    r={d.kind === 'npc' ? 2.4 : d.isBoss ? 3 : 1.6}
                    fill={
                      d.kind === 'npc'
                        ? '#f2cf82'
                        : d.kind === 'player'
                          ? '#5ec2dc'
                          : d.isBoss
                            ? '#f59e0b'
                            : d.isAggressive
                              ? '#e05a47'
                              : '#6ec6a6'
                    }
                  />
                ))}
                <circle
                  cx={coords.x * minimapScale}
                  cy={-coords.z * minimapScale}
                  r={3}
                  fill="#fffbf2"
                  stroke="#c84333"
                  strokeWidth="1.2"
                />
              </svg>
            </div>
          </div>

          {/* 右侧任务追踪竹简 */}
          {activeQuests.length > 0 && (
            <div className="inksnow-lacquer-panel w-68 rounded-2xl p-3 text-[11px]">
              <div className="flex items-center justify-between border-b border-[rgba(216,178,108,0.18)] pb-1.5">
                <span className="font-serif-wuxia font-bold text-[#f2cf82]">江湖任务追踪</span>
                <button
                  type="button"
                  onClick={() => toggleModal('quests')}
                  className="text-[10px] text-[#b6aa96] hover:text-[#f6dfad]"
                >
                  详情 (L)
                </button>
              </div>
              <div className="mt-1.5 space-y-2">
                {activeQuests.map((q) => {
                  const def = QUEST_DEFS[q.questId];
                  if (!def) return null;
                  return (
                    <div key={q.questId} className="space-y-0.5">
                      <div className="font-semibold text-[#f4ede0]">
                        <span className="text-[#d9a74a]">[{def.code}]</span> {def.title}
                      </div>
                      {def.objectives.map((o, i) => {
                        const cur = q.counts[i] ?? 0;
                        const done = cur >= o.required;
                        return (
                          <div
                            key={i}
                            className={`pl-2 ${done ? 'text-[#9ae3c8]' : 'text-[#b6aa96]'}`}
                          >
                            · {o.label}：{cur}/{o.required}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {pendingPartyInvite && (
            <div className="inksnow-lacquer-panel inksnow-fade-up w-68 rounded-2xl border-[#5ec2dc]/60 p-3.5 text-xs">
              <div className="flex items-center gap-2 font-semibold text-[#9de1f5]">
                <SealStamp text="邀约" tone="azure" size="sm" />
                <span>「{pendingPartyInvite.inviterName}」邀你结伴同行</span>
              </div>
              <div className="mt-2.5 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    zoneClient.sendPartyAccept(pendingPartyInvite.partyId);
                    setPendingPartyInvite(null);
                  }}
                  className="inksnow-btn-azure flex-1 rounded-lg py-1.5 font-semibold"
                >
                  欣然入队
                </button>
                <button
                  type="button"
                  onClick={() => {
                    zoneClient.sendPartyDecline();
                    setPendingPartyInvite(null);
                  }}
                  className="inksnow-btn-ink flex-1 rounded-lg py-1.5"
                >
                  婉拒
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 底部：左下传音卷轴 + 中央两行纯动作条与经验条 + 右下江湖功能菜单 */}
      <div className="flex items-end justify-between gap-4">
        {/* 聊天与 GM 指令框 */}
        <div className="inksnow-lacquer-panel pointer-events-auto w-[310px] shrink-0 rounded-2xl p-3 text-xs xl:w-[340px]">
          <div className="flex items-center gap-1.5 text-[11px]">
            {(
              [
                ['world', '世界', 'inksnow-btn-azure'],
                ['party', '队伍', 'inksnow-btn-jade'],
                ['guild', '帮派', 'inksnow-btn-gold'],
              ] as const
            ).map(([ch, label, activeCls]) => (
              <button
                key={ch}
                type="button"
                onClick={() => setChatChannel(ch)}
                className={`rounded-md px-2 py-0.5 font-semibold transition ${
                  chatChannel === ch ? activeCls : 'inksnow-btn-ink text-[#b6aa96]'
                }`}
              >
                {label}
              </button>
            ))}
            <span className="ml-auto text-[10px] text-[#948977]">/gm 调试</span>
            <button
              type="button"
              onClick={() => setChatCollapsed((v) => !v)}
              className="inksnow-btn-ink rounded px-1.5 py-0.5 text-[10px]"
            >
              {chatCollapsed ? '展开' : '收起'}
            </button>
          </div>

          {!chatCollapsed && (
            <>
              <div className="inksnow-scroll mt-2 h-24 space-y-1 overflow-y-auto pr-1 text-[11px]">
                {chatMessages.map((msg) => {
                  const tag =
                    msg.channel === 'party'
                      ? '队'
                      : msg.channel === 'guild'
                        ? '帮'
                        : msg.channel === 'whisper'
                          ? '密'
                          : msg.channel === 'system'
                            ? '传'
                            : '世';
                  const colorCls =
                    msg.channel === 'whisper'
                      ? 'text-[#f6a5b8]'
                      : msg.channel === 'guild'
                        ? 'text-[#9ae3c8]'
                        : msg.channel === 'party'
                          ? 'text-[#9de1f5]'
                          : 'text-[#f2cf82]';
                  return (
                    <div key={msg.id} className="leading-snug text-[#eee5d4]">
                      <span className={`font-semibold ${colorCls}`}>
                        [{tag}]{' '}
                        {msg.channel === 'whisper' && msg.recipientName
                          ? `${msg.senderName} → ${msg.recipientName}`
                          : msg.senderName}
                        ：
                      </span>
                      <span>{msg.content}</span>
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!chatInput.trim()) return;
                  zoneClient.sendChat(chatChannel, chatInput.trim());
                  setChatInput('');
                }}
                className="mt-2 flex gap-1.5"
              >
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="江湖传音或输入 /gm level 10..."
                  className="inksnow-input-ink flex-1 rounded-lg px-2.5 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  className="inksnow-btn-gold rounded-lg px-3 py-1.5 text-xs font-bold"
                >
                  发送
                </button>
              </form>
            </>
          )}
        </div>

        {/* 中下招式技能栏 + 快捷丹药 + 经验刻度条 */}
        <div className="pointer-events-auto flex min-w-0 flex-1 flex-col items-center gap-2">
          {self.isLevelLocked && (
            <div className="inksnow-lacquer-panel rounded-full border-[#d9a74a]/70 px-4 py-1 text-xs font-bold text-[#f6dfad]">
              已达 Lv.{self.level} 转职瓶颈 · 请前往墨雪堂「沈青崖 / 顾清川 / 烈千山」完成转职试炼
            </div>
          )}

          {/* 两行纯动作条：第一行 ASDFG 自由武功，第二行 ZXCV 固定功能 + Q 轻功 / E 拾取 */}
          <div className="inksnow-lacquer-panel flex flex-col items-center gap-1.5 rounded-2xl px-3 py-2">
            {/* 第一行：A S D F G 主动武功动作槽 + 武功配置入口 */}
            <div className="flex items-center justify-center gap-1.5">
              {HOTBAR_SKILL_KEYS.map((keyLabel, idx) => {
                const skillId = self.hotbar.skills[idx] ?? null;
                const sk = skillId ? ALL_SKILLS[skillId] : null;
                if (!skillId || !sk) {
                  return (
                    <button
                      key={keyLabel}
                      type="button"
                      onClick={() => toggleModal('skills')}
                      title={`[${keyLabel}] 空动作槽，点击打开武功面板配置 (J)`}
                      className="flex h-13 w-16 flex-col items-center justify-between rounded-xl border border-dashed border-[rgba(216,178,108,0.28)] bg-[#11181c]/70 px-1 py-1 text-[10px] text-[#7f7668] transition hover:border-[rgba(242,207,130,0.55)] hover:text-[#d6cbb7]"
                    >
                      <div className="flex w-full items-center justify-between px-0.5 text-[9px]">
                        <span className="font-bold text-[#d9a74a]">{keyLabel}</span>
                      </div>
                      <span className="font-serif-wuxia text-[11px]">空</span>
                      <span className="text-[8px] text-[#847a6c]">点击配置</span>
                    </button>
                  );
                }

                const unlocked = isSkillUnlocked(skillId, self.level, self.jobTier);
                const cdRemain = Math.max(0, (self.cooldowns[skillId] ?? 0) - nowMs);
                return (
                  <button
                    key={keyLabel}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => onCastSkill(skillId)}
                    title={`[${keyLabel}] ${sk.name} (MP:${sk.mpCost}) - ${sk.description}`}
                    className={`relative flex h-13 w-16 flex-col items-center justify-between rounded-xl px-1 py-1 text-[10px] ${
                      unlocked
                        ? 'inksnow-skill-slot text-[#f4ede0]'
                        : 'inksnow-skill-slot-locked border'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between px-0.5 text-[9px]">
                      <span className="font-bold text-[#f2cf82]">{keyLabel}</span>
                      {sk.mpCost > 0 && (
                        <span className="text-[#8ad0e8]">{sk.mpCost}</span>
                      )}
                    </div>
                    <span className="font-serif-wuxia w-full truncate text-center text-[11px] font-semibold">
                      {sk.name.slice(0, 4)}
                    </span>
                    <span className="text-[8px] text-[#9e9482]">
                      {unlocked ? `${sk.cooldownSec}s` : `Lv.${sk.unlockLevel}`}
                    </span>

                    {cdRemain > 0 && (
                      <span className="absolute inset-0 flex items-center justify-center overflow-hidden rounded-xl bg-[#0c1114]/70 text-xs font-bold text-[#f6dfad]">
                        <span
                          className="absolute inset-x-0 bottom-0 bg-[#0a0e11]/85 transition-[height] duration-100"
                          style={{
                            height: `${Math.min(100, Math.max(0, (cdRemain / Math.max(100, sk.cooldownSec * 1000)) * 100))}%`,
                          }}
                        />
                        <span className="relative z-10">{(cdRemain / 1000).toFixed(1)}</span>
                      </span>
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => toggleModal('skills')}
                title="打开武功配置面板 (J)"
                className={`flex h-13 w-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold ${
                  activeModal === 'skills'
                    ? 'inksnow-btn-gold'
                    : 'inksnow-btn-ink text-[#f2cf82]'
                }`}
              >
                <span className="font-serif-wuxia text-[11px]">武功</span>
                <span className="text-[9px] text-[#b6aa96]">[J]</span>
              </button>
            </div>

            {/* 第二行：Z 打坐 / X 回城 / C 蓝药 / V 红药 | Q 轻功 / E 拾取 */}
            <div ref={potionAreaRef} className="relative flex items-center justify-center gap-1.5">
              {(() => {
                const countItem = (itemId: string) =>
                  self.inventory
                    .filter((i) => i.itemId === itemId)
                    .reduce((acc, i) => acc + i.quantity, 0);
                const returnCount = countItem('return_scroll');
                const mpPotionId = self.hotbar.mpPotionId;
                const hpPotionId = self.hotbar.hpPotionId;
                const mpTpl = ITEM_TEMPLATES[mpPotionId];
                const hpTpl = ITEM_TEMPLATES[hpPotionId];
                const mpCount = countItem(mpPotionId);
                const hpCount = countItem(hpPotionId);
                const qinggongId = getQinggongSkillForSect(self.sect);
                const qinggongSkill = qinggongId ? ALL_SKILLS[qinggongId] : null;
                const qinggongUnlocked = qinggongId
                  ? isSkillUnlocked(qinggongId, self.level, self.jobTier)
                  : false;

                return (
                  <>
                    <button
                      type="button"
                      onClick={() => zoneClient.sendToggleMeditate()}
                      title="[Z] 盘膝打坐调息，快速恢复气血与内力"
                      className={`flex h-11 w-14 flex-col items-center justify-between rounded-xl px-1 py-1 text-[10px] font-semibold ${
                        self.isMeditating
                          ? 'inksnow-btn-jade'
                          : 'inksnow-skill-slot text-[#dcd1bf]'
                      }`}
                    >
                      <span className="self-start px-0.5 text-[9px] font-bold text-[#f2cf82]">Z</span>
                      <span className="font-serif-wuxia text-[11px]">打坐</span>
                      <span className="text-[8px] text-[#9e9482]">
                        {self.isMeditating ? '调息中' : '回血蓝'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => zoneClient.sendUseItem('return_scroll')}
                      title="[X] 使用青墨回城符返回青墨镇安全广场"
                      className={`inksnow-skill-slot flex h-11 w-14 flex-col items-center justify-between rounded-xl px-1 py-1 text-[10px] font-medium text-[#9ae3c8] ${
                        returnCount === 0 ? 'opacity-60' : ''
                      }`}
                    >
                      <div className="flex w-full items-center justify-between px-0.5 text-[9px]">
                        <span className="font-bold text-[#f2cf82]">X</span>
                        <span className="text-[#b6aa96]">×{returnCount}</span>
                      </div>
                      <span className="font-serif-wuxia text-[11px]">回城</span>
                      <span className="text-[8px] text-[#7c9c90]">回城符</span>
                    </button>

                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => zoneClient.sendUseItem(mpPotionId)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setPotionPicker((cur) => (cur === 'mp' ? null : 'mp'));
                        }}
                        title={`[C] 使用 ${mpTpl?.name ?? mpPotionId}（右键或点 ▾ 切换蓝药品级）`}
                        className={`inksnow-skill-slot flex h-11 w-16 flex-col items-center justify-between rounded-xl px-1 py-1 text-[10px] font-medium text-[#9de1f5] ${
                          mpCount === 0 ? 'opacity-65' : ''
                        }`}
                      >
                        <div className="flex w-full items-center justify-between px-0.5 text-[9px]">
                          <span className="font-bold text-[#f2cf82]">C</span>
                          <span className="text-[#bce7f5]">×{mpCount}</span>
                        </div>
                        <span className="font-serif-wuxia w-full truncate text-center text-[10px] font-semibold">
                          {MP_POTION_SHORT_LABELS[mpPotionId] ?? '蓝药'}
                        </span>
                        <span className="text-[8px] text-[#7fa4b3]">蓝药</span>
                      </button>
                      <button
                        type="button"
                        aria-label="切换绑定蓝药"
                        title="切换绑定蓝药品级"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPotionPicker((cur) => (cur === 'mp' ? null : 'mp'));
                        }}
                        className="absolute right-0.5 bottom-0.5 rounded px-1 text-[9px] leading-tight text-[#9de1f5] hover:bg-[#5ec2dc]/25"
                      >
                        ▾
                      </button>

                      {potionPicker === 'mp' && (
                        <div className="absolute bottom-full left-0 z-30 mb-2">
                          <div className="inksnow-lacquer-panel w-44 rounded-xl p-1.5 text-xs shadow-2xl">
                            <div className="px-2 py-1 text-[10px] font-bold text-[#9de1f5]">
                              选择 [C] 绑定蓝药
                            </div>
                            {MP_POTION_ITEM_IDS.map((pid) => {
                              const tpl = ITEM_TEMPLATES[pid];
                              const cnt = countItem(pid);
                              const active = pid === mpPotionId;
                              return (
                                <button
                                  key={pid}
                                  type="button"
                                  onClick={() => {
                                    zoneClient.sendUpdateHotbar({ mpPotionId: pid });
                                    setPotionPicker(null);
                                  }}
                                  className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] transition ${
                                    active
                                      ? 'bg-[#5ec2dc]/20 font-bold text-[#fff8ea]'
                                      : 'text-[#dcd1bf] hover:bg-white/5'
                                  }`}
                                >
                                  <span>
                                    {tpl?.name ?? pid}
                                    <span className="ml-1 text-[9px] text-[#8ad0e8]">
                                      +{tpl?.healMp ?? 0}
                                    </span>
                                  </span>
                                  <span className="text-[10px] text-[#b6aa96]">×{cnt}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => zoneClient.sendUseItem(hpPotionId)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setPotionPicker((cur) => (cur === 'hp' ? null : 'hp'));
                        }}
                        title={`[V] 使用 ${hpTpl?.name ?? hpPotionId}（右键或点 ▾ 切换红药品级）`}
                        className={`inksnow-skill-slot flex h-11 w-16 flex-col items-center justify-between rounded-xl px-1 py-1 text-[10px] font-medium text-[#f8b4aa] ${
                          hpCount === 0 ? 'opacity-65' : ''
                        }`}
                      >
                        <div className="flex w-full items-center justify-between px-0.5 text-[9px]">
                          <span className="font-bold text-[#f2cf82]">V</span>
                          <span className="text-[#f8d0ca]">×{hpCount}</span>
                        </div>
                        <span className="font-serif-wuxia w-full truncate text-center text-[10px] font-semibold">
                          {HP_POTION_SHORT_LABELS[hpPotionId] ?? '红药'}
                        </span>
                        <span className="text-[8px] text-[#b08782]">红药</span>
                      </button>
                      <button
                        type="button"
                        aria-label="切换绑定红药"
                        title="切换绑定红药品级"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPotionPicker((cur) => (cur === 'hp' ? null : 'hp'));
                        }}
                        className="absolute right-0.5 bottom-0.5 rounded px-1 text-[9px] leading-tight text-[#f8b4aa] hover:bg-[#e05a47]/25"
                      >
                        ▾
                      </button>

                      {potionPicker === 'hp' && (
                        <div className="absolute bottom-full left-0 z-30 mb-2">
                          <div className="inksnow-lacquer-panel w-48 rounded-xl p-1.5 text-xs shadow-2xl">
                            <div className="px-2 py-1 text-[10px] font-bold text-[#f8b4aa]">
                              选择 [V] 绑定红药
                            </div>
                            {HP_POTION_ITEM_IDS.map((pid) => {
                              const tpl = ITEM_TEMPLATES[pid];
                              const cnt = countItem(pid);
                              const active = pid === hpPotionId;
                              return (
                                <button
                                  key={pid}
                                  type="button"
                                  onClick={() => {
                                    zoneClient.sendUpdateHotbar({ hpPotionId: pid });
                                    setPotionPicker(null);
                                  }}
                                  className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] transition ${
                                    active
                                      ? 'bg-[#e05a47]/22 font-bold text-[#fff8ea]'
                                      : 'text-[#dcd1bf] hover:bg-white/5'
                                  }`}
                                >
                                  <span>
                                    {tpl?.name ?? pid}
                                    <span className="ml-1 text-[9px] text-[#f8b4aa]">
                                      +{tpl?.healHp ?? 0}
                                    </span>
                                  </span>
                                  <span className="text-[10px] text-[#b6aa96]">×{cnt}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="mx-0.5 h-8 w-px bg-[rgba(216,178,108,0.22)]" />

                    <button
                      type="button"
                      disabled={!qinggongUnlocked}
                      onClick={() => zoneClient.sendToggleQinggong()}
                      title={
                        qinggongSkill
                          ? `[Q] ${qinggongSkill.name} - ${qinggongSkill.description}`
                          : '[Q] 轻功开关'
                      }
                      className={`flex h-11 w-14 flex-col items-center justify-between rounded-xl px-1 py-1 text-[10px] font-semibold ${
                        self.isQinggongActive
                          ? 'inksnow-skill-slot-active text-[#fff6df]'
                          : qinggongUnlocked
                            ? 'inksnow-skill-slot text-[#9de1f5]'
                            : 'inksnow-skill-slot-locked border'
                      }`}
                    >
                      <span className="self-start px-0.5 text-[9px] font-bold text-[#f2cf82]">Q</span>
                      <span className="font-serif-wuxia text-[11px]">轻功</span>
                      <span className="text-[8px] text-[#9e9482]">
                        {qinggongUnlocked
                          ? self.isQinggongActive
                            ? '御风中'
                            : '开关'
                          : `Lv.${qinggongSkill?.unlockLevel ?? 20}`}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => zoneClient.sendPickupLoot(nearestLootId ?? '')}
                      title="[E] 一键拾取周围 8m 内的掉落碎银与物品"
                      className={`flex h-11 w-14 flex-col items-center justify-between rounded-xl px-1 py-1 text-[10px] font-semibold ${
                        nearestLootId
                          ? 'inksnow-btn-gold'
                          : 'inksnow-skill-slot text-[#dcd1bf]'
                      }`}
                    >
                      <span
                        className={`self-start px-0.5 text-[9px] font-bold ${
                          nearestLootId ? 'text-[#2b1d07]' : 'text-[#f2cf82]'
                        }`}
                      >
                        E
                      </span>
                      <span className="font-serif-wuxia text-[11px]">拾取</span>
                      <span
                        className={`text-[8px] ${
                          nearestLootId ? 'text-[#3c290a]' : 'text-[#9e9482]'
                        }`}
                      >
                        {nearestLootId ? '有掉落' : '附近'}
                      </span>
                    </button>
                  </>
                );
              })()}
            </div>
          </div>

          {/* 经验刻度条 */}
          <div className="inksnow-lacquer-panel w-full max-w-2xl rounded-xl px-3.5 py-1.5">
            <div className="mb-1 flex justify-between text-[10px] text-[#f2cf82]">
              <span className="font-medium">
                {self.level >= 100
                  ? `墨雪巅峰经验 (${self.paragonExp.toLocaleString()} / ${self.paragonExpToNext.toLocaleString()})`
                  : `修为经验 (${self.exp.toLocaleString()} / ${self.expToNext.toLocaleString()})`}
              </span>
              <span className="font-semibold tabular-nums">{expPct.toFixed(1)}%</span>
            </div>
            <div className="inksnow-gauge-track relative h-2 overflow-hidden rounded-full">
              <div
                className="inksnow-gauge-exp h-full transition-all duration-150"
                style={{ width: `${expPct}%` }}
              />
              <div className="pointer-events-none absolute inset-0 flex justify-evenly">
                {Array.from({ length: 9 }).map((_, idx) => (
                  <span key={idx} className="h-full w-px bg-[#0b0f12]/55" />
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 右下角：江湖百阁功能菜单（背包、百炼、武功等） */}
        <div className="inksnow-lacquer-panel pointer-events-auto relative w-[296px] shrink-0 rounded-2xl p-3 xl:w-[316px]">
          <CornerOrnaments tone="gold" />
          <div className="mb-2 flex items-center justify-between border-b border-[rgba(216,178,108,0.18)] pb-1.5 text-[11px]">
            <span className="font-serif-wuxia font-bold text-[#f2cf82]">江湖百阁</span>
            <span className="text-[10px] text-[#948977]">功能总览</span>
          </div>

          <div className="grid grid-cols-4 gap-1.5 text-[11px]">
            {navButtons.map((btn) => {
              const isActive = activeModal === btn.key;
              const isStallActive = btn.key === 'stall' && Boolean(self.stall);
              const cls =
                isActive || isStallActive
                  ? 'inksnow-btn-gold font-bold'
                  : btn.accent === 'gold'
                    ? 'inksnow-btn-ink text-[#f2cf82]'
                    : btn.accent === 'azure'
                      ? 'inksnow-btn-ink text-[#9de1f5]'
                      : btn.accent === 'jade'
                        ? 'inksnow-btn-ink text-[#9ae3c8]'
                        : 'inksnow-btn-ink';
              return (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => toggleModal(btn.key)}
                  className={`relative whitespace-nowrap rounded-lg px-1.5 py-1.5 ${cls}`}
                >
                  {btn.label}
                  {btn.hotkey ? `(${btn.hotkey})` : ''}
                  {btn.badge && btn.badge > 0 ? (
                    <span className="ml-0.5 rounded-full bg-[#c84333] px-1 text-[9px] font-bold text-[#fff8ee]">
                      {btn.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => zoneClient.sendToggleDance()}
              className={`whitespace-nowrap rounded-lg px-1.5 py-1.5 ${
                self.isDancing ? 'inksnow-btn-gold font-bold' : 'inksnow-btn-ink text-[#f2cf82]'
              }`}
            >
              {self.isDancing ? '停舞(N)' : '起舞(N)'}
            </button>
            <button
              type="button"
              onClick={() => void onLeaveWorld()}
              className="inksnow-btn-ink col-span-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-[#f0a599] hover:border-[#e05a47]/65"
            >
              返回选角
            </button>
          </div>
        </div>
      </div>

      {/* 重伤力竭 · 墨雪盟约回城复原弹窗 */}
      {self.hp <= 0 && (
        <div className="inksnow-modal-backdrop pointer-events-auto fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="inksnow-modal-shell inksnow-fade-up relative w-full max-w-sm rounded-2xl p-6 text-center">
            <CornerOrnaments tone="gold" />
            <div className="mb-3 flex justify-center">
              <SealStamp text="盟约" tone="vermilion" />
            </div>
            <h3 className="font-serif-wuxia text-xl font-bold text-[#f8d0ca]">
              暂且退避 · 气血枯竭
            </h3>
            <p className="mt-2.5 text-xs leading-relaxed text-[#d6cbb7]">
              《墨雪盟约》护持：阵亡仅扣除当前升级经验槽 1%，绝不掉级、绝不掉落身上任何神兵装备。
            </p>
            <button
              type="button"
              onClick={() => zoneClient.sendRespawn()}
              className="inksnow-btn-jade mt-5 w-full rounded-xl py-2.5 text-sm font-bold"
            >
              回城复原（气血内力全满）
            </button>
          </div>
        </div>
      )}

      {activeModal === 'inventory' && <InventoryModal />}
      {activeModal === 'forge' && <ForgeModal />}
      {activeModal === 'skills' && <SkillsModal />}
      {activeModal === 'qigong' && <QigongModal />}
      {activeModal === 'paragon' && <ParagonModal />}
      {activeModal === 'quests' && <QuestModal />}
      {activeModal === 'party' && <PartyModal />}
      {activeModal === 'social' && <SocialModal />}
      {activeModal === 'endgame' && <EndgameModal />}
      {activeModal === 'map' && <WorldMapModal />}
      {activeModal === 'npc' && <NpcModal />}
      {activeModal === 'stall' && <StallModal />}
    </div>
  );
}
