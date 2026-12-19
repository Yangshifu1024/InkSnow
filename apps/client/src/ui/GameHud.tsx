import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ALL_SKILLS,
  FACTION_LABELS,
  HOTBAR_SKILL_KEYS,
  ITEM_TEMPLATES,
  QUEST_DEFS,
  SECT_LABELS,
  WORLD_MAPS,
  formatPoolAmount,
  getQinggongSkillForSect,
  getUsableHpPotionIds,
  getUsableMpPotionIds,
  isSkillUnlocked,
  resolveMonsterLevelThreat,
  type AnySkillId,
} from '@inksnow/shared';
import { zoneClient } from '../net/colyseusClient.js';
import { isQuestReadyForTurnIn } from '../game/iso/npcQuestIndicator.js';
import { useHudStore } from '../state/hudStore.js';
import { ACTION_SKILL_ICON_URLS, getSkillIconUrl } from './skillIcons.js';
import { getItemIconUrl } from './itemIcons.js';
import {
  DEFAULT_CHAT_HEIGHT,
  DEFAULT_CHAT_WIDTH,
  clampChatBoxSize,
  loadSavedChatBoxSize,
  saveChatBoxSize,
  type ChatBoxSize,
} from './chatBoxSize.js';
import { formatCombatLogTime } from './combatLogFormatter.js';
import { isOpenGmPanelCommand } from './gmCommands.js';
import { MinimapCompassCard } from './components/MinimapCompassCard.js';
import {
  ActionTooltipCard,
  SkillTooltipCard,
  WuxiaFloatingTooltip,
  type TooltipSealTone,
} from './components/SkillTooltip.js';
import {
  CornerOrnaments,
  SealStamp,
  SectEmblem,
} from './components/WuxiaChrome.js';
import { BagWorkspaceOverlay } from './modals/BagWorkspaceOverlay.js';
import { EndgameModal } from './modals/EndgameModal.js';
import { ForgeModal } from './modals/ForgeModal.js';
import { GmModal } from './modals/GmModal.js';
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
  mp_potion_mid: '中蓝药',
  mp_potion_large: '百年参',
  mp_potion_xlarge: '雪参露',
  mp_potion_supreme: '凝神膏',
  mp_pool_1m: '聚灵壶',
  mp_pool_10m: '太清鼎',
};

const HP_POTION_SHORT_LABELS: Record<string, string> = {
  hp_potion_small: '小红药',
  hp_potion_mid: '中红药',
  hp_potion_large: '大红药',
  hp_potion_xlarge: '九转丹',
  hp_potion_supreme: '雪莲丹',
  hp_pool_1m: '生机壶',
  hp_pool_10m: '鸿蒙鼎',
};

type HudBarTooltip =
  | { kind: 'skill'; skillId: AnySkillId; hotkeyLabel: string }
  | {
      kind: 'action';
      title: string;
      hotkey?: string;
      badge?: { text: string; tone?: TooltipSealTone };
      description: string;
      meta?: Array<{ label: string; value: string; tone?: TooltipSealTone }>;
      footerHint?: string;
    };

export function GameHud({ onLeaveWorld, onCastSkill, onMinimapMove }: GameHudProps) {
  const self = useHudStore((s) => s.self);
  const selectedTarget = useHudStore((s) => s.selectedTarget);
  const castBar = useHudStore((s) => s.castBar);
  const nearestLootId = useHudStore((s) => s.nearestLootId);
  const toasts = useHudStore((s) => s.toasts);
  const dismissToast = useHudStore((s) => s.dismissToast);
  const activeModal = useHudStore((s) => s.activeModal);
  const characterPanelOpen = useHudStore((s) => s.characterPanelOpen);
  const inventoryPanelOpen = useHudStore((s) => s.inventoryPanelOpen);
  const setActiveModal = useHudStore((s) => s.setActiveModal);
  const openWorldMap = useHudStore((s) => s.openWorldMap);
  const toggleModal = useHudStore((s) => s.toggleModal);
  const pendingPartyInvite = useHudStore((s) => s.pendingPartyInvite);
  const setPendingPartyInvite = useHudStore((s) => s.setPendingPartyInvite);
  const chatMessages = useHudStore((s) => s.chatMessages);
  const combatLogs = useHudStore((s) => s.combatLogs);
  const mails = useHudStore((s) => s.mails);

  const [nowMs, setNowMs] = useState(Date.now());
  const [showAutoConfig, setShowAutoConfig] = useState(false);
  const [chatCollapsed, setChatCollapsed] = useState(false);
  const [chatTab, setChatTab] = useState<'world' | 'party' | 'guild' | 'combat'>('world');
  const [chatInput, setChatInput] = useState('');
  const [potionPicker, setPotionPicker] = useState<'mp' | 'hp' | null>(null);
  const [barTooltip, setBarTooltip] = useState<{ rect: DOMRect; data: HudBarTooltip } | null>(
    null,
  );
  const [showKeyHints, setShowKeyHints] = useState(true);
  const [chatSize, setChatSize] = useState<ChatBoxSize>(() => loadSavedChatBoxSize());
  const [resizingChat, setResizingChat] = useState(false);
  const potionAreaRef = useRef<HTMLDivElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatWasNearBottomRef = useRef(true);
  const chatResizeCleanupRef = useRef<(() => void) | null>(null);
  const handleOpenMap = useCallback(() => openWorldMap('zone'), [openWorldMap]);

  useEffect(() => {
    const onResize = () => {
      setChatSize((prev) =>
        clampChatBoxSize(prev, {
          width: window.innerWidth,
          height: window.innerHeight,
        }),
      );
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      chatResizeCleanupRef.current?.();
      chatResizeCleanupRef.current = null;
    };
  }, []);

  const startChatResize = useCallback(
    (axis: 'n' | 'e' | 'ne', e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      chatResizeCleanupRef.current?.();

      const startX = e.clientX;
      const startY = e.clientY;
      const startW = chatSize.width;
      const startH = chatSize.height;
      let latestSize: ChatBoxSize = { width: startW, height: startH };

      const prevUserSelect = document.body.style.userSelect;
      const prevCursor = document.body.style.cursor;
      document.body.style.userSelect = 'none';
      document.body.style.cursor =
        axis === 'n' ? 'ns-resize' : axis === 'e' ? 'ew-resize' : 'nesw-resize';
      setResizingChat(true);

      const onPointerMove = (ev: PointerEvent) => {
        const nextW = axis === 'n' ? startW : startW + (ev.clientX - startX);
        const nextH = axis === 'e' ? startH : startH + (startY - ev.clientY);
        latestSize = clampChatBoxSize(
          { width: nextW, height: nextH },
          { width: window.innerWidth, height: window.innerHeight },
        );
        setChatSize(latestSize);
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerEnd);
        window.removeEventListener('pointercancel', onPointerEnd);
        document.body.style.userSelect = prevUserSelect;
        document.body.style.cursor = prevCursor;
        chatResizeCleanupRef.current = null;
      };

      const onPointerEnd = () => {
        cleanup();
        setResizingChat(false);
        saveChatBoxSize(latestSize);
      };

      chatResizeCleanupRef.current = cleanup;
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerEnd);
      window.addEventListener('pointercancel', onPointerEnd);
    },
    [chatSize.height, chatSize.width],
  );

  useEffect(() => {
    if (activeModal !== null || characterPanelOpen || inventoryPanelOpen || potionPicker !== null) {
      setBarTooltip(null);
    }
  }, [activeModal, characterPanelOpen, inventoryPanelOpen, potionPicker]);

  const showBarTip = useCallback((el: HTMLElement, data: HudBarTooltip) => {
    setBarTooltip({ rect: el.getBoundingClientRect(), data });
  }, []);

  const hideBarTip = useCallback(() => {
    setBarTooltip(null);
  }, []);

  useEffect(() => {
    if (chatCollapsed || !chatScrollRef.current) return;
    chatWasNearBottomRef.current = true;
    chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
  }, [chatTab, chatCollapsed]);

  useEffect(() => {
    if (chatCollapsed || !chatScrollRef.current || !chatWasNearBottomRef.current) return;
    chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
  }, [chatMessages.length, combatLogs.length, chatCollapsed]);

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
    const maxCdEnd = Math.max(
      self?.activeCast?.endsAt ?? 0,
      self?.recallCooldownEndsAt ?? 0,
      self?.combatEndsAt ?? 0,
      castBar?.endsAt ?? 0,
      self ? Math.max(0, ...Object.values(self.cooldowns)) : 0,
    );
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
    }, 60);
    return () => window.clearInterval(id);
  }, [
    self?.cooldowns,
    self?.activeCast?.endsAt,
    self?.recallCooldownEndsAt,
    self?.combatEndsAt,
    castBar?.endsAt,
  ]);

  useEffect(() => {
    if (toasts.length === 0) return;
    const t = window.setTimeout(() => {
      dismissToast(toasts[0].id);
    }, 4200);
    return () => window.clearTimeout(t);
  }, [toasts, dismissToast]);

  if (!self) return null;

  const hpPct = Math.max(0, Math.min(100, (self.hp / Math.max(1, self.maxHp)) * 100));
  const mpPct = Math.max(0, Math.min(100, (self.mp / Math.max(1, self.maxMp)) * 100));
  const ragePct = Math.max(0, Math.min(100, self.rage));
  const expPct =
    self.level >= 100
      ? Math.min(100, (self.paragonExp / Math.max(1, self.paragonExpToNext)) * 100)
      : Math.min(100, (self.exp / Math.max(1, self.expToNext)) * 100);

  const activeQuests = self.quests.filter((q) => q.status === 'active').slice(0, 3);
  const pkRemainSec = Math.ceil(self.pkCooldownRemainingMs / 1000);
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

          {/* 气血 / 内力 / 墨焰怒气 / 修为经验条 */}
          <div className="mt-3 space-y-1.5 text-[11px]">
            <div className="inksnow-gauge-track relative h-5 overflow-hidden rounded-full">
              <div
                className="inksnow-gauge-hp h-full transition-all duration-150"
                style={{ width: `${hpPct}%` }}
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-end gap-1.5 px-2.5 text-[11px] leading-none text-[#fff5f2] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                {(self.shieldHp ?? 0) > 0 && (
                  <span className="inksnow-seal inksnow-seal-azure px-1.5 py-px text-[9px]">
                    护盾 +{self.shieldHp}
                  </span>
                )}
                <span className="font-medium">气血</span>
                <span className="tabular-nums font-semibold">
                  {self.hp} / {self.maxHp}
                </span>
              </div>
            </div>

            <div className="inksnow-gauge-track relative h-5 overflow-hidden rounded-full">
              <div
                className="inksnow-gauge-mp h-full transition-all duration-150"
                style={{ width: `${mpPct}%` }}
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-end gap-1.5 px-2.5 text-[11px] leading-none text-[#eefbff] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                <span className="font-medium">内力</span>
                <span className="tabular-nums font-semibold">
                  {self.mp} / {self.maxMp}
                </span>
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

            <div>
              <div className="mb-0.5 flex items-center justify-between gap-2 text-[#f2cf82]">
                <span className="truncate font-medium">
                  {self.level >= 100
                    ? `墨雪巅峰经验（${self.paragonExp.toLocaleString()}/${self.paragonExpToNext.toLocaleString()}）`
                    : `修为经验（${self.exp.toLocaleString()}/${self.expToNext.toLocaleString()}）`}
                </span>
                <span className="shrink-0 tabular-nums">{expPct.toFixed(1)}%</span>
              </div>
              <div className="inksnow-gauge-track h-1.5 overflow-hidden rounded-full">
                <div
                  className="inksnow-gauge-exp h-full transition-all duration-150"
                  style={{ width: `${expPct}%` }}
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
          {selectedTarget &&
            (() => {
              const targetThreat =
                selectedTarget.kind === 'monster'
                  ? resolveMonsterLevelThreat(self.level, selectedTarget.level)
                  : null;
              const lvDelta = selectedTarget.level - self.level;
              return (
                <div className="inksnow-lacquer-panel inksnow-fade-up pointer-events-auto relative w-80 rounded-2xl px-4 py-2.5">
                  <CornerOrnaments tone="gold" />
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {targetThreat === 'dangerous' && (
                        <SealStamp text="险" tone="vermilion" size="sm" />
                      )}
                      {selectedTarget.isBoss ? (
                        <SealStamp text="首领" tone="gold" size="sm" />
                      ) : selectedTarget.kind === 'monster' ? (
                        <SealStamp
                          text={selectedTarget.isAggressive ? '主动' : '被动'}
                          tone={selectedTarget.isAggressive ? 'vermilion' : 'jade'}
                          size="sm"
                        />
                      ) : selectedTarget.kind === 'npc' ? (
                        <SealStamp text="江湖" tone="jade" size="sm" />
                      ) : (
                        <SealStamp text="侠客" tone="azure" size="sm" />
                      )}
                      <span
                        className={`font-serif-wuxia truncate font-bold ${
                          targetThreat === 'dangerous'
                            ? 'text-[#f87171]'
                            : targetThreat === 'elevated'
                              ? 'text-[#fb923c]'
                              : targetThreat === 'trivial'
                                ? 'text-[#9ca3af]'
                                : 'text-[#fff8ea]'
                        }`}
                      >
                        {selectedTarget.name}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 text-[11px] font-semibold ${
                        targetThreat === 'dangerous'
                          ? 'text-[#f87171]'
                          : targetThreat === 'elevated'
                            ? 'text-[#fb923c]'
                            : targetThreat === 'trivial'
                              ? 'text-[#9ca3af]'
                              : 'text-[#d6cbb7]'
                      }`}
                    >
                      Lv.{selectedTarget.level}
                    </span>
                  </div>

                  <div className="inksnow-gauge-track relative mt-1.5 h-5 overflow-hidden rounded-full">
                    <div
                      className="inksnow-gauge-hp h-full transition-all duration-150"
                      style={{
                        width: `${Math.max(0, Math.min(100, (selectedTarget.hp / Math.max(1, selectedTarget.maxHp)) * 100))}%`,
                      }}
                    />
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-end gap-1.5 px-2.5 text-[11px] leading-none text-[#fff5f2] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                      <span className="font-medium">气血</span>
                      <span className="tabular-nums font-semibold">
                        {selectedTarget.hp} / {selectedTarget.maxHp}
                      </span>
                    </div>
                  </div>

                  {targetThreat === 'dangerous' && (
                    <div className="mt-1.5 rounded-md border border-[#e05a47]/50 bg-[#4c1712]/70 px-2 py-0.5 text-center text-[10px] font-semibold text-[#ffb4a9]">
                      境界压制（高出 {lvDelta} 级）· 命中/伤害骤降且无经验掉落
                    </div>
                  )}
                  {targetThreat === 'elevated' && (
                    <div className="mt-1.5 rounded-md border border-[#fb923c]/45 bg-[#3b2210]/65 px-2 py-0.5 text-center text-[10px] font-semibold text-[#fdba74]">
                      境界略高（+{lvDelta} 级）· 攻防受轻度压制
                    </div>
                  )}
                  {targetThreat === 'trivial' && (
                    <div className="mt-1.5 rounded-md border border-[#6b7280]/40 bg-[#1f2428]/70 px-2 py-0.5 text-center text-[10px] text-[#9ca3af]">
                      等级过低（低出 {Math.abs(lvDelta)} 级）· 击杀无经验与掉落
                    </div>
                  )}
                </div>
              );
            })()}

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
          <MinimapCompassCard
            mapId={self.mapId}
            paragonTier={self.paragonTier}
            onOpenMap={handleOpenMap}
            onMinimapMove={onMinimapMove}
          />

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
                  const ready = isQuestReadyForTurnIn(self, q.questId);
                  return (
                    <div key={q.questId} className="space-y-0.5">
                      <div className="flex items-center gap-1 font-semibold text-[#f4ede0]">
                        {ready && (
                          <img
                            src="./assets/iso/effects/quest_done_icon.png"
                            alt="可交付"
                            className="h-3.5 w-3.5 shrink-0 object-contain"
                          />
                        )}
                        <span>
                          <span className="text-[#d9a74a]">[{def.code}]</span> {def.title}
                        </span>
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
        {/* 聊天与 GM 指令框（支持顶边/右边/右上角自由缩放） */}
        <div
          style={{
            width: `${chatSize.width}px`,
            ...(chatCollapsed ? {} : { height: `${chatSize.height}px` }),
          }}
          className={`inksnow-lacquer-panel pointer-events-auto relative flex shrink-0 flex-col rounded-2xl p-3 text-xs ${
            resizingChat ? 'ring-1 ring-[#f2cf82]/60' : ''
          }`}
        >
          {/* 右边缘缩放抓手 */}
          <div
            onPointerDown={(e) => startChatResize('e', e)}
            title="左右拖动调整聊天框宽度"
            className="group absolute inset-y-3 -right-1 z-10 flex w-2.5 cursor-ew-resize items-center justify-center"
          >
            <span className="h-10 w-[2px] rounded-full bg-transparent transition group-hover:bg-[#f2cf82]/70" />
          </div>

          {!chatCollapsed && (
            <>
              {/* 顶边缘缩放抓手 */}
              <div
                onPointerDown={(e) => startChatResize('n', e)}
                title="上下拖动调整聊天框高度"
                className="group absolute inset-x-3 -top-1 z-10 flex h-2.5 cursor-ns-resize items-center justify-center"
              >
                <span className="h-[2px] w-10 rounded-full bg-transparent transition group-hover:bg-[#f2cf82]/70" />
              </div>

              {/* 右上角双向缩放抓手（双击恢复默认） */}
              <div
                onPointerDown={(e) => startChatResize('ne', e)}
                onDoubleClick={() => {
                  const reset = clampChatBoxSize(
                    { width: DEFAULT_CHAT_WIDTH, height: DEFAULT_CHAT_HEIGHT },
                    { width: window.innerWidth, height: window.innerHeight },
                  );
                  setChatSize(reset);
                  saveChatBoxSize(reset);
                }}
                title="拖动调整聊天框宽高（双击恢复默认尺寸）"
                className="absolute right-1 top-1 z-20 flex h-4 w-4 cursor-nesw-resize items-center justify-center text-[#d6cbb7]/55 transition hover:text-[#f2cf82]"
              >
                <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" aria-hidden="true">
                  <path
                    d="M3 1L11 9M7 1L11 5"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
            </>
          )}

          <div className="flex shrink-0 items-center gap-1 pr-3 text-[11px]">
            {(
              [
                ['world', '世', '世界频道', 'inksnow-btn-azure'],
                ['party', '队', '队伍频道', 'inksnow-btn-jade'],
                ['guild', '帮', '帮派频道', 'inksnow-btn-gold'],
                ['combat', '战', '战斗记录', 'inksnow-btn-vermilion'],
              ] as const
            ).map(([ch, label, fullLabel, activeCls]) => (
              <button
                key={ch}
                type="button"
                title={fullLabel}
                aria-label={fullLabel}
                onClick={() => setChatTab(ch)}
                className={`shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 font-semibold transition ${
                  chatTab === ch ? activeCls : 'inksnow-btn-ink text-[#b6aa96]'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setActiveModal('gm')}
              className="ml-auto shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold text-[#f2cf82] transition hover:bg-white/10 hover:text-[#fff8ea]"
              title="呼出可视化 GM 调试面板"
            >
              GM
            </button>
            <button
              type="button"
              onClick={() => setChatCollapsed((v) => !v)}
              aria-label={chatCollapsed ? '展开聊天框' : '收起聊天框'}
              title={chatCollapsed ? '展开聊天框' : '收起聊天框'}
              className="inksnow-btn-ink inline-flex h-5 w-6 shrink-0 items-center justify-center rounded text-[#d6cbb7] transition hover:text-[#fff8ea]"
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 12 12"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d={chatCollapsed ? 'M3 7.5L6 4.5L9 7.5' : 'M3 4.5L6 7.5L9 4.5'}
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>

          {!chatCollapsed && (
            <>
              <div
                ref={chatScrollRef}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  chatWasNearBottomRef.current =
                    el.scrollHeight - el.scrollTop - el.clientHeight < 28;
                }}
                className="inksnow-scroll mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto pr-1 text-[11px]"
              >
                {chatTab === 'combat' ? (
                  combatLogs.length === 0 ? (
                    <div className="pt-8 text-center text-[10px] text-[#948977]">
                      暂无战斗记录，攻击与受击信息将显示在此（最多保留 1000 条）
                    </div>
                  ) : (
                    combatLogs.map((entry) => {
                      const tag =
                        entry.tone === 'dealt'
                          ? '攻'
                          : entry.tone === 'taken'
                            ? '伤'
                            : entry.tone === 'heal'
                              ? '疗'
                              : entry.tone === 'death'
                                ? '败'
                                : '战';
                      const colorCls =
                        entry.tone === 'dealt'
                          ? 'text-[#f6dfad]'
                          : entry.tone === 'taken'
                            ? 'text-[#ffb4a9]'
                            : entry.tone === 'heal'
                              ? 'text-[#9ae3c8]'
                              : entry.tone === 'death'
                                ? 'text-[#f87171]'
                                : 'text-[#9de1f5]';
                      return (
                        <div key={entry.id} className="leading-snug text-[#eee5d4]">
                          <span className="mr-1 text-[10px] text-[#7f7668] tabular-nums">
                            [{formatCombatLogTime(entry.timestamp)}]
                          </span>
                          <span className={`mr-1 font-semibold ${colorCls}`}>[{tag}]</span>
                          <span className={`break-words ${colorCls}`}>{entry.text}</span>
                        </div>
                      );
                    })
                  )
                ) : (
                  chatMessages.map((msg) => {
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
                        <span className="whitespace-pre-wrap break-words">{msg.content}</span>
                      </div>
                    );
                  })
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = chatInput.trim();
                  if (!trimmed) return;
                  if (isOpenGmPanelCommand(trimmed)) {
                    setActiveModal('gm');
                    setChatInput('');
                    return;
                  }
                  zoneClient.sendChat(chatTab === 'combat' ? 'world' : chatTab, trimmed);
                  setChatInput('');
                }}
                className="mt-2 flex gap-1.5"
              >
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="江湖传音或输入 /gm 呼出调试面板..."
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
        <div className="flex min-w-0 flex-1 flex-col items-center gap-2">
          {self.isLevelLocked && (
            <div className="inksnow-lacquer-panel rounded-full border-[#d9a74a]/70 px-4 py-1 text-xs font-bold text-[#f6dfad]">
              已达 Lv.{self.level} 转职瓶颈 · 请前往墨雪堂「沈青崖 / 顾清川 / 烈千山」完成转职试炼
            </div>
          )}

          {(() => {
            const activeDisplayCast =
              self.activeCast && nowMs < self.activeCast.endsAt
                ? self.activeCast
                : castBar && nowMs < castBar.endsAt
                  ? castBar
                  : null;
            if (!activeDisplayCast) return null;
            const isReturnCast = activeDisplayCast.label.includes('回城');
            return (
              <div
                className={`inksnow-lacquer-panel w-68 rounded-full px-3.5 py-1.5 ${
                  isReturnCast ? 'border-[#38bdf8]/65 shadow-[0_0_18px_rgba(56,189,248,0.28)]' : ''
                }`}
              >
                <div className="mb-0.5 flex items-center justify-between gap-2 text-[10px] font-semibold text-[#f6dfad]">
                  <span className="flex items-center gap-1.5">
                    {isReturnCast && (
                      <img
                        src="./assets/iso/effects/gowaypoint_icon.png"
                        alt=""
                        className="h-3.5 w-5 object-contain"
                      />
                    )}
                    <span className={isReturnCast ? 'text-[#9de1f5]' : ''}>
                      {activeDisplayCast.label}
                    </span>
                  </span>
                  <span className="tabular-nums">
                    {((activeDisplayCast.endsAt - nowMs) / 1000).toFixed(1)}s
                  </span>
                </div>
                <div className="inksnow-gauge-track h-1.5 overflow-hidden rounded-full">
                  <div
                    className={`h-full ${
                      isReturnCast
                        ? 'bg-gradient-to-r from-[#38bdf8] to-[#99f6e4]'
                        : 'bg-gradient-to-r from-[#d9a74a] to-[#fef08a]'
                    }`}
                    style={{
                      width: `${Math.max(
                        0,
                        Math.min(
                          100,
                          ((nowMs - activeDisplayCast.startedAt) /
                            Math.max(
                              1,
                              activeDisplayCast.endsAt - activeDisplayCast.startedAt,
                            )) *
                            100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
              </div>
            );
          })()}

          {/* 两行纯动作条：第一行 1-5 自由武功，第二行 ZXCV 固定功能 + Q 轻功 / E 拾取 */}
          <div className="inksnow-lacquer-panel pointer-events-auto flex flex-col items-center gap-1.5 rounded-2xl px-3 py-2">
            {/* 第一行：1-5 主动武功动作槽 */}
            <div className="flex items-center justify-center gap-1.5">
              {HOTBAR_SKILL_KEYS.map((keyLabel, idx) => {
                const skillId = self.hotbar.skills[idx] ?? null;
                const sk = skillId ? ALL_SKILLS[skillId] : null;
                const factionSlotClass =
                  self.faction === 'righteous'
                    ? 'inksnow-skill-slot-faction-righteous'
                    : self.faction === 'evil'
                      ? 'inksnow-skill-slot-faction-evil'
                      : 'inksnow-skill-slot-faction-none';
                if (!skillId || !sk) {
                  return (
                    <button
                      key={keyLabel}
                      type="button"
                      onClick={() => toggleModal('skills')}
                      onMouseEnter={(e) =>
                        showBarTip(e.currentTarget, {
                          kind: 'action',
                          title: '空武功槽位',
                          hotkey: keyLabel,
                          badge: { text: '未装配', tone: 'gold' },
                          description: '此快捷槽位尚未装配主动武功招式。',
                          footerHint: '点击槽位或按 [J] 打开武功秘籍拖拽装配',
                        })
                      }
                      onMouseLeave={hideBarTip}
                      className="group flex h-13 w-16 flex-col items-center justify-between rounded-xl border border-dashed border-[rgba(216,178,108,0.28)] bg-[#11181c]/70 px-1 py-1 text-[10px] text-[#7f7668] transition duration-150 hover:-translate-y-0.5 hover:border-[rgba(242,207,130,0.68)] hover:bg-[#162026]/85 hover:text-[#d6cbb7]"
                    >
                      <div className="flex w-full items-center justify-between px-0.5 text-[9px]">
                        <span className="rounded bg-[#0b1014]/75 px-1 font-bold text-[#d9a74a] transition-colors group-hover:bg-[#f2cf82] group-hover:text-[#1b1407]">
                          {keyLabel}
                        </span>
                      </div>
                      <span className="font-serif-wuxia text-[11px]">空</span>
                      <span className="text-[8px] text-[#847a6c]">点击配置</span>
                    </button>
                  );
                }

                const unlocked = isSkillUnlocked(skillId, self.level, self.jobTier);
                const cdRemain = Math.max(0, (self.cooldowns[skillId] ?? 0) - nowMs);
                const iconUrl = getSkillIconUrl(skillId);
                return (
                  <div
                    key={keyLabel}
                    className="inline-flex"
                    onMouseEnter={(e) =>
                      showBarTip(e.currentTarget, {
                        kind: 'skill',
                        skillId,
                        hotkeyLabel: keyLabel,
                      })
                    }
                    onMouseLeave={hideBarTip}
                  >
                    <button
                      type="button"
                      disabled={!unlocked}
                      onClick={() => onCastSkill(skillId)}
                      className={`group relative flex h-13 w-16 flex-col items-center justify-between overflow-hidden rounded-xl px-1 py-1 text-[10px] ${
                        unlocked
                          ? `inksnow-skill-slot ${factionSlotClass} text-[#f4ede0]`
                          : 'inksnow-skill-slot-locked border'
                      }`}
                    >
                      {iconUrl && (
                        <>
                          <img
                            src={iconUrl}
                            alt={sk.name}
                            className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition duration-200 ease-out ${
                              unlocked
                                ? 'group-hover:scale-110 group-hover:brightness-115'
                                : 'opacity-55 grayscale'
                            }`}
                          />
                          <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090d10]/90 via-[#090d10]/15 to-[#090d10]/60 transition-colors duration-200 group-hover:via-[#090d10]/5" />
                        </>
                      )}
                      {unlocked && <span aria-hidden="true" className="inksnow-slot-sheen" />}
                      <div className="relative z-10 flex w-full items-center justify-between px-0.5 text-[9px] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                        <span
                          className={`rounded px-1 font-bold transition-colors ${
                            unlocked
                              ? 'bg-[#0b1014]/75 text-[#f2cf82] group-hover:bg-[#f2cf82] group-hover:text-[#1b1407]'
                              : 'text-[#8e8474]'
                          }`}
                        >
                          {keyLabel}
                        </span>
                        {sk.mpCost > 0 && (
                          <span className="text-[#8ad0e8]">{sk.mpCost}</span>
                        )}
                      </div>
                      {!iconUrl ? (
                        <>
                          <span className="font-serif-wuxia relative z-10 w-full truncate text-center text-[11px] font-semibold">
                            {sk.name.slice(0, 4)}
                          </span>
                          <span className="relative z-10 text-[8px] text-[#9e9482]">
                            {unlocked ? `${sk.cooldownSec}s` : `Lv.${sk.unlockLevel}`}
                          </span>
                        </>
                      ) : (
                        <span className="font-serif-wuxia relative z-10 w-full truncate text-center text-[10px] font-semibold text-[#fff8ea] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                          {unlocked ? sk.name.slice(0, 4) : `Lv.${sk.unlockLevel}`}
                        </span>
                      )}

                      {cdRemain > 0 && (
                        <span className="absolute inset-0 z-20 flex items-center justify-center overflow-hidden rounded-xl bg-[#0c1114]/70 text-xs font-bold text-[#f6dfad]">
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
                  </div>
                );
              })}
            </div>

            {/* 第二行：Z 打坐 / X 回城 / C 蓝药 / V 红药 | Q 轻功 / E 拾取 */}
            <div ref={potionAreaRef} className="relative flex items-center justify-center gap-1.5">
              {(() => {
                const countItem = (itemId: string) =>
                  self.inventory
                    .filter((i) => i.itemId === itemId)
                    .reduce((acc, i) => acc + i.quantity, 0);
                const recallCdMs = Math.max(0, (self.recallCooldownEndsAt ?? 0) - nowMs);
                const recallInCombat = (self.combatEndsAt ?? 0) > nowMs;
                const isRecalling = Boolean(
                  self.activeCast && self.activeCast.kind === 'recall' && nowMs < self.activeCast.endsAt,
                );
                const recallMapName = WORLD_MAPS[self.mapId]?.name ?? '当前地图';
                const mpPotionId = self.hotbar.mpPotionId;
                const hpPotionId = self.hotbar.hpPotionId;
                const mpTpl = ITEM_TEMPLATES[mpPotionId];
                const hpTpl = ITEM_TEMPLATES[hpPotionId];
                const mpCount = countItem(mpPotionId);
                const hpCount = countItem(hpPotionId);
                const sumPoolRemaining = (itemId: string) => {
                  const cap = ITEM_TEMPLATES[itemId]?.poolCapacity ?? 0;
                  if (cap <= 0) return 0;
                  return self.inventory
                    .filter((x) => x.itemId === itemId)
                    .reduce((acc, x) => acc + Math.max(0, x.poolRemaining ?? cap), 0);
                };
                const isMpPool = Boolean(mpTpl?.poolCapacity && mpTpl.poolCapacity > 0);
                const isHpPool = Boolean(hpTpl?.poolCapacity && hpTpl.poolCapacity > 0);
                const mpPoolTotal = isMpPool ? sumPoolRemaining(mpPotionId) : 0;
                const hpPoolTotal = isHpPool ? sumPoolRemaining(hpPotionId) : 0;
                const mpIconUrl = getItemIconUrl(mpPotionId, self.faction);
                const hpIconUrl = getItemIconUrl(hpPotionId, self.faction);
                const qinggongId = getQinggongSkillForSect(self.sect);
                const qinggongSkill = qinggongId ? ALL_SKILLS[qinggongId] : null;
                const qinggongUnlocked = qinggongId
                  ? isSkillUnlocked(qinggongId, self.level, self.jobTier)
                  : false;
                const qinggongIconUrl = getSkillIconUrl(qinggongId);
                const row2FactionSlotClass =
                  self.faction === 'righteous'
                    ? 'inksnow-skill-slot-faction-righteous'
                    : self.faction === 'evil'
                      ? 'inksnow-skill-slot-faction-evil'
                      : 'inksnow-skill-slot-faction-none';
                const qinggongFlowClass =
                  self.faction === 'righteous'
                    ? 'inksnow-slot-flow-azure'
                    : self.faction === 'evil'
                      ? 'inksnow-slot-flow-ember'
                      : 'inksnow-slot-flow-gold';

                return (
                  <>
                    <button
                      type="button"
                      onClick={() => zoneClient.sendToggleMeditate()}
                      onMouseEnter={(e) =>
                        showBarTip(e.currentTarget, {
                          kind: 'action',
                          title: '盘膝打坐',
                          hotkey: 'Z',
                          badge: self.isMeditating
                            ? { text: '调息中', tone: 'jade' }
                            : { text: '快速回气', tone: 'azure' },
                          description:
                            '盘膝静心运转内息，每秒恢复 5% 气血与内力（受击、移动或出招打断）。',
                          footerHint: self.isMeditating
                            ? '移动、出招或再按 [Z] 结束打坐'
                            : '点击或按 [Z] 立即打坐调息',
                        })
                      }
                      onMouseLeave={hideBarTip}
                      className={`group relative flex h-11 w-14 flex-col items-center justify-between overflow-hidden rounded-xl px-1 py-1 text-[10px] font-semibold ${
                        self.isMeditating
                          ? 'inksnow-skill-slot border-[#6ee7b7]/65 text-[#ecfdf5] shadow-[0_0_14px_rgba(52,211,153,0.48)]'
                          : 'inksnow-skill-slot text-[#dcd1bf]'
                      }`}
                    >
                      <img
                        src={ACTION_SKILL_ICON_URLS.meditate}
                        alt="打坐"
                        className="pointer-events-none absolute inset-0 h-full w-full object-cover transition duration-200 ease-out group-hover:scale-110 group-hover:brightness-115"
                      />
                      <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090d10]/88 via-[#090d10]/20 to-[#090d10]/55" />
                      {self.isMeditating && (
                        <span
                          aria-hidden="true"
                          className="inksnow-slot-flow-ring inksnow-slot-flow-jade"
                        />
                      )}
                      <span className="relative z-10 self-start rounded bg-[#0b1014]/75 px-1 text-[9px] font-bold text-[#f2cf82] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] transition-colors group-hover:bg-[#f2cf82] group-hover:text-[#1b1407]">
                        Z
                      </span>
                      <span className="font-serif-wuxia relative z-10 pb-0.5 text-[11px] text-[#f4ede0] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                        打坐
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => zoneClient.sendCastRecall()}
                      onMouseEnter={(e) =>
                        showBarTip(e.currentTarget, {
                          kind: 'action',
                          title: '回城',
                          hotkey: 'X',
                          badge: isRecalling
                            ? { text: '吟唱中', tone: 'azure' }
                            : recallCdMs > 0
                              ? { text: '冷却中', tone: 'gold' }
                              : recallInCombat
                                ? { text: '战斗中不可用', tone: 'vermilion' }
                                : { text: '可施展', tone: 'azure' },
                          meta: [
                            { label: '施法', value: '5.0 秒', tone: 'gold' },
                            {
                              label: '冷却',
                              value:
                                recallCdMs > 0
                                  ? `剩余 ${Math.ceil(recallCdMs / 1000)} 秒`
                                  : '60 秒',
                              tone: recallCdMs > 0 ? 'vermilion' : 'azure',
                            },
                            {
                              label: '目标',
                              value: `${recallMapName}主城`,
                              tone: 'azure',
                            },
                          ],
                          description:
                            '吟唱 5 秒返回当前地图主城安全区；战斗中无法施展，吟唱期间移动、出招或受击将打断且不进入冷却。',
                          footerHint: '点击或按 [X] 施展回城',
                        })
                      }
                      onMouseLeave={hideBarTip}
                      className={`inksnow-skill-slot group relative flex h-11 w-14 flex-col items-center justify-between overflow-hidden rounded-xl px-1 py-1 text-[10px] font-medium text-[#9ae3c8] ${
                        isRecalling
                          ? 'border-[#7dd3fc]/70 bg-[#0f2936]/90 shadow-[0_0_14px_rgba(56,189,248,0.52)]'
                          : recallCdMs > 0 || recallInCombat
                            ? 'opacity-65'
                            : ''
                      }`}
                    >
                      <img
                        src={ACTION_SKILL_ICON_URLS.recall}
                        alt="回城"
                        className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition duration-200 ease-out ${
                          recallCdMs > 0 || recallInCombat
                            ? 'grayscale opacity-65'
                            : 'group-hover:scale-110 group-hover:brightness-115'
                        }`}
                      />
                      <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090d10]/88 via-[#090d10]/20 to-[#090d10]/55" />
                      {isRecalling && (
                        <span
                          aria-hidden="true"
                          className="inksnow-slot-flow-ring inksnow-slot-flow-azure"
                        />
                      )}
                      <div className="relative z-10 flex w-full items-center justify-between px-0.5 text-[9px]">
                        <span className="rounded bg-[#0b1014]/75 px-1 font-bold text-[#f2cf82] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] transition-colors group-hover:bg-[#f2cf82] group-hover:text-[#1b1407]">
                          X
                        </span>
                        <span
                          className={
                            recallCdMs > 0
                              ? 'tabular-nums font-bold text-[#f2cf82] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]'
                              : recallInCombat
                                ? 'font-bold text-[#ff8f80] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]'
                                : 'text-[#b6aa96]'
                          }
                        >
                          {recallCdMs > 0
                            ? `${Math.ceil(recallCdMs / 1000)}s`
                            : recallInCombat
                              ? '战斗'
                              : ''}
                        </span>
                      </div>
                      <span className="font-serif-wuxia relative z-10 pb-0.5 text-[11px] text-[#f4ede0] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                        回城
                      </span>
                    </button>

                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => zoneClient.sendUseItem(mpPotionId)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setPotionPicker((cur) => (cur === 'mp' ? null : 'mp'));
                        }}
                        onMouseEnter={(e) => {
                          if (potionPicker) return;
                          showBarTip(e.currentTarget, {
                            kind: 'action',
                            title: mpTpl?.name ?? mpPotionId,
                            hotkey: 'C',
                            badge: { text: '绑定蓝药', tone: 'azure' },
                            meta: isMpPool
                              ? [
                                  {
                                    label: '补给方式',
                                    value: '按缺口补满内力',
                                    tone: 'azure',
                                  },
                                  {
                                    label: '剩余储备',
                                    value: mpPoolTotal.toLocaleString(),
                                    tone: mpPoolTotal > 0 ? 'gold' : 'vermilion',
                                  },
                                ]
                              : [
                                  {
                                    label: '恢复内力',
                                    value: `+${(mpTpl?.healMp ?? 0).toLocaleString()}`,
                                    tone: 'azure',
                                  },
                                  {
                                    label: '使用等级',
                                    value: `Lv.${mpTpl?.levelReq ?? 1}`,
                                    tone: self.level >= (mpTpl?.levelReq ?? 1) ? 'jade' : 'vermilion',
                                  },
                                  {
                                    label: '库存',
                                    value: `${mpCount} 瓶`,
                                    tone: mpCount > 0 ? 'gold' : 'vermilion',
                                  },
                                ],
                            description: mpTpl?.description ?? '饮用后立即恢复内力。',
                            footerHint: '点击或按 [C] 饮用 · 右键或点 ▾ 切换蓝药品级',
                          });
                        }}
                        onMouseLeave={hideBarTip}
                        className={`inksnow-skill-slot group flex h-11 w-16 flex-col items-center justify-between rounded-xl px-1 py-1 text-[10px] font-medium text-[#9de1f5] ${
                          mpCount === 0 ? 'opacity-65' : ''
                        }`}
                      >
                        <div className="flex w-full items-center justify-between px-0.5 text-[9px]">
                          <span className="rounded bg-[#0b1014]/65 px-1 font-bold text-[#f2cf82] transition-colors group-hover:bg-[#f2cf82] group-hover:text-[#1b1407]">
                            C
                          </span>
                          <span className="text-[#bce7f5] tabular-nums">
                            {isMpPool ? formatPoolAmount(mpPoolTotal) : `×${mpCount}`}
                          </span>
                        </div>
                        <div className="flex w-full items-center justify-center gap-0.5 pr-2.5 pb-0.5">
                          {mpIconUrl && (
                            <img
                              src={mpIconUrl}
                              alt=""
                              className="h-4 w-4 shrink-0 object-contain"
                            />
                          )}
                          <span className="font-serif-wuxia truncate text-[9.5px] font-semibold">
                            {MP_POTION_SHORT_LABELS[mpPotionId] ?? '蓝药'}
                          </span>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label="切换绑定蓝药"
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
                          <div className="inksnow-lacquer-panel w-56 rounded-xl p-1.5 text-xs shadow-2xl">
                            <div className="px-2 py-1 text-[10px] font-bold text-[#9de1f5]">
                              选择 [C] 绑定蓝药
                            </div>
                            {getUsableMpPotionIds(self.level).map((pid) => {
                              const tpl = ITEM_TEMPLATES[pid];
                              const cnt = countItem(pid);
                              const active = pid === mpPotionId;
                              const isPool = Boolean(tpl?.poolCapacity && tpl.poolCapacity > 0);
                              const pIcon = getItemIconUrl(pid, self.faction);
                              const poolRem = isPool ? sumPoolRemaining(pid) : 0;
                              return (
                                <button
                                  key={pid}
                                  type="button"
                                  onClick={() => {
                                    zoneClient.sendUpdateHotbar({ mpPotionId: pid });
                                    setPotionPicker(null);
                                  }}
                                  className={`flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-left text-[11px] transition ${
                                    active
                                      ? 'bg-[#5ec2dc]/20 font-bold text-[#fff8ea]'
                                      : 'text-[#dcd1bf] hover:bg-white/5'
                                  }`}
                                >
                                  <span className="flex min-w-0 items-center gap-1.5">
                                    {pIcon && (
                                      <img src={pIcon} alt="" className="h-4 w-4 shrink-0 object-contain" />
                                    )}
                                    <span className="truncate">{tpl?.name ?? pid}</span>
                                    <span className="shrink-0 text-[9px] text-[#8ad0e8]">
                                      {isPool
                                        ? '补满'
                                        : `+${(tpl?.healMp ?? 0).toLocaleString()}`}
                                    </span>
                                  </span>
                                  <span className="shrink-0 text-[10px] tabular-nums text-[#b6aa96]">
                                    {isPool ? formatPoolAmount(poolRem) : `×${cnt}`}
                                  </span>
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
                        onMouseEnter={(e) => {
                          if (potionPicker) return;
                          showBarTip(e.currentTarget, {
                            kind: 'action',
                            title: hpTpl?.name ?? hpPotionId,
                            hotkey: 'V',
                            badge: { text: '绑定红药', tone: 'vermilion' },
                            meta: isHpPool
                              ? [
                                  {
                                    label: '补给方式',
                                    value: '按缺口补满气血',
                                    tone: 'vermilion',
                                  },
                                  {
                                    label: '剩余储备',
                                    value: hpPoolTotal.toLocaleString(),
                                    tone: hpPoolTotal > 0 ? 'gold' : 'vermilion',
                                  },
                                ]
                              : [
                                  {
                                    label: '恢复气血',
                                    value: `+${(hpTpl?.healHp ?? 0).toLocaleString()}`,
                                    tone: 'vermilion',
                                  },
                                  {
                                    label: '使用等级',
                                    value: `Lv.${hpTpl?.levelReq ?? 1}`,
                                    tone: self.level >= (hpTpl?.levelReq ?? 1) ? 'jade' : 'vermilion',
                                  },
                                  {
                                    label: '库存',
                                    value: `${hpCount} 瓶`,
                                    tone: hpCount > 0 ? 'gold' : 'vermilion',
                                  },
                                ],
                            description: hpTpl?.description ?? '饮用后立即恢复气血。',
                            footerHint: '点击或按 [V] 饮用 · 右键或点 ▾ 切换红药品级',
                          });
                        }}
                        onMouseLeave={hideBarTip}
                        className={`inksnow-skill-slot group flex h-11 w-16 flex-col items-center justify-between rounded-xl px-1 py-1 text-[10px] font-medium text-[#f8b4aa] ${
                          hpCount === 0 ? 'opacity-65' : ''
                        }`}
                      >
                        <div className="flex w-full items-center justify-between px-0.5 text-[9px]">
                          <span className="rounded bg-[#0b1014]/65 px-1 font-bold text-[#f2cf82] transition-colors group-hover:bg-[#f2cf82] group-hover:text-[#1b1407]">
                            V
                          </span>
                          <span className="text-[#f8d0ca] tabular-nums">
                            {isHpPool ? formatPoolAmount(hpPoolTotal) : `×${hpCount}`}
                          </span>
                        </div>
                        <div className="flex w-full items-center justify-center gap-0.5 pr-2.5 pb-0.5">
                          {hpIconUrl && (
                            <img
                              src={hpIconUrl}
                              alt=""
                              className="h-4 w-4 shrink-0 object-contain"
                            />
                          )}
                          <span className="font-serif-wuxia truncate text-[9.5px] font-semibold">
                            {HP_POTION_SHORT_LABELS[hpPotionId] ?? '红药'}
                          </span>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label="切换绑定红药"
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
                          <div className="inksnow-lacquer-panel w-56 rounded-xl p-1.5 text-xs shadow-2xl">
                            <div className="px-2 py-1 text-[10px] font-bold text-[#f8b4aa]">
                              选择 [V] 绑定红药
                            </div>
                            {getUsableHpPotionIds(self.level).map((pid) => {
                              const tpl = ITEM_TEMPLATES[pid];
                              const cnt = countItem(pid);
                              const active = pid === hpPotionId;
                              const isPool = Boolean(tpl?.poolCapacity && tpl.poolCapacity > 0);
                              const pIcon = getItemIconUrl(pid, self.faction);
                              const poolRem = isPool ? sumPoolRemaining(pid) : 0;
                              return (
                                <button
                                  key={pid}
                                  type="button"
                                  onClick={() => {
                                    zoneClient.sendUpdateHotbar({ hpPotionId: pid });
                                    setPotionPicker(null);
                                  }}
                                  className={`flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-left text-[11px] transition ${
                                    active
                                      ? 'bg-[#e05a47]/22 font-bold text-[#fff8ea]'
                                      : 'text-[#dcd1bf] hover:bg-white/5'
                                  }`}
                                >
                                  <span className="flex min-w-0 items-center gap-1.5">
                                    {pIcon && (
                                      <img src={pIcon} alt="" className="h-4 w-4 shrink-0 object-contain" />
                                    )}
                                    <span className="truncate">{tpl?.name ?? pid}</span>
                                    <span className="shrink-0 text-[9px] text-[#f8b4aa]">
                                      {isPool
                                        ? '补满'
                                        : `+${(tpl?.healHp ?? 0).toLocaleString()}`}
                                    </span>
                                  </span>
                                  <span className="shrink-0 text-[10px] tabular-nums text-[#b6aa96]">
                                    {isPool ? formatPoolAmount(poolRem) : `×${cnt}`}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="mx-0.5 h-8 w-px bg-[rgba(216,178,108,0.22)]" />

                    <div
                      className="inline-flex"
                      onMouseEnter={(e) => {
                        if (qinggongId) {
                          showBarTip(e.currentTarget, {
                            kind: 'skill',
                            skillId: qinggongId,
                            hotkeyLabel: 'Q',
                          });
                        } else {
                          showBarTip(e.currentTarget, {
                            kind: 'action',
                            title: '门派轻功',
                            hotkey: 'Q',
                            badge: { text: '轻功身法', tone: 'azure' },
                            description: '开启或关闭门派轻功以大幅提升移动速度。',
                          });
                        }
                      }}
                      onMouseLeave={hideBarTip}
                    >
                      <button
                        type="button"
                        disabled={!qinggongUnlocked}
                        onClick={() => zoneClient.sendToggleQinggong()}
                        className={`group relative flex h-11 w-14 flex-col items-center justify-between overflow-hidden rounded-xl px-1 py-1 text-[10px] font-semibold ${
                          self.isQinggongActive
                            ? `inksnow-skill-slot-active ${row2FactionSlotClass} text-[#fff6df]`
                            : qinggongUnlocked
                              ? `inksnow-skill-slot ${row2FactionSlotClass} text-[#9de1f5]`
                              : 'inksnow-skill-slot-locked border'
                        }`}
                      >
                        {qinggongIconUrl && (
                          <>
                            <img
                              src={qinggongIconUrl}
                              alt={qinggongSkill?.name ?? '轻功'}
                              className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition duration-200 ease-out ${
                                qinggongUnlocked
                                  ? 'group-hover:scale-110 group-hover:brightness-115'
                                  : 'opacity-55 grayscale'
                              }`}
                            />
                            <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090d10]/90 via-[#090d10]/20 to-[#090d10]/60 transition-colors duration-200 group-hover:via-[#090d10]/5" />
                          </>
                        )}
                        {qinggongUnlocked && (
                          <span aria-hidden="true" className="inksnow-slot-sheen" />
                        )}
                        {self.isQinggongActive && (
                          <span
                            aria-hidden="true"
                            className={`inksnow-slot-flow-ring ${qinggongFlowClass}`}
                          />
                        )}
                        <span
                          className={`relative z-10 self-start rounded px-1 text-[9px] font-bold drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] transition-colors ${
                            qinggongUnlocked
                              ? 'bg-[#0b1014]/75 text-[#f2cf82] group-hover:bg-[#f2cf82] group-hover:text-[#1b1407]'
                              : 'text-[#8e8474]'
                          }`}
                        >
                          Q
                        </span>
                        <span className="font-serif-wuxia relative z-10 pb-0.5 text-[11px] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                          轻功
                        </span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => zoneClient.sendPickupLoot(nearestLootId ?? '')}
                      onMouseEnter={(e) =>
                        showBarTip(e.currentTarget, {
                          kind: 'action',
                          title: '一键拾取',
                          hotkey: 'E',
                          badge: nearestLootId
                            ? { text: '有掉落', tone: 'gold' }
                            : { text: '扫荡战利品', tone: 'jade' },
                          description:
                            '瞬间拾取角色周围 8m 范围内的所有掉落碎银与神兵道具（受他人归属保护期约束的除外）。',
                          footerHint: nearestLootId
                            ? '附近已有战利品 · 按 [E] 或点击一键全拾'
                            : '点击或按 [E] 拾取周围 8m 掉落物',
                        })
                      }
                      onMouseLeave={hideBarTip}
                      className={`group relative flex h-11 w-14 flex-col items-center justify-between overflow-hidden rounded-xl px-1 py-1 text-[10px] font-semibold transition duration-150 hover:-translate-y-0.5 ${
                        nearestLootId
                          ? 'border border-[#f2cf82] shadow-[0_0_12px_rgba(242,207,130,0.45)]'
                          : 'inksnow-skill-slot text-[#dcd1bf]'
                      }`}
                    >
                      <img
                        src={ACTION_SKILL_ICON_URLS.pickup}
                        alt="拾取"
                        className="pointer-events-none absolute inset-0 h-full w-full object-cover transition duration-200 ease-out group-hover:scale-110 group-hover:brightness-115"
                      />
                      <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090d10]/88 via-[#090d10]/20 to-[#090d10]/55" />
                      {nearestLootId && (
                        <span
                          aria-hidden="true"
                          className="inksnow-slot-flow-ring inksnow-slot-flow-gold"
                        />
                      )}
                      <span
                        className={`relative z-10 self-start rounded px-1 text-[9px] font-bold drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] transition-colors ${
                          nearestLootId
                            ? 'bg-[#f2cf82] text-[#1b1407]'
                            : 'bg-[#0b1014]/75 text-[#f2cf82] group-hover:bg-[#f2cf82] group-hover:text-[#1b1407]'
                        }`}
                      >
                        E
                      </span>
                      <span className="font-serif-wuxia relative z-10 pb-0.5 text-[11px] text-[#f4ede0] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                        拾取
                      </span>
                    </button>
                  </>
                );
              })()}
            </div>
          </div>
        </div>

        {/* 右下角：江湖百阁功能菜单（背包、百炼、武功等） */}
        <div className="flex w-[296px] shrink-0 flex-col items-end gap-1.5 xl:w-[316px]">
          {showKeyHints ? (
            <div className="inksnow-lacquer-panel pointer-events-auto flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1 text-[10px] text-[#d6cbb7]">
              <span className="truncate">
                左键选中 · 右键移动/交互/攻击 · Tab切怪 · 1-5招式 · R爆发 · 滚轮缩放
              </span>
              <button
                type="button"
                onClick={() => setShowKeyHints(false)}
                className="shrink-0 text-[#948977] hover:text-[#f2cf82]"
                title="收起键位提示"
              >
                ✕
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowKeyHints(true)}
              className="inksnow-lacquer-panel pointer-events-auto rounded-lg px-2 py-0.5 text-[10px] text-[#f2cf82]"
            >
              键位提示
            </button>
          )}
          <div className="inksnow-lacquer-panel pointer-events-auto relative w-full rounded-2xl p-3">
          <CornerOrnaments tone="gold" />
          <div className="mb-2 flex items-center justify-between border-b border-[rgba(216,178,108,0.18)] pb-1.5 text-[11px]">
            <span className="font-serif-wuxia font-bold text-[#f2cf82]">江湖百阁</span>
            <span className="text-[10px] text-[#948977]">功能总览</span>
          </div>

          <div className="grid grid-cols-4 gap-1.5 text-[11px]">
            {navButtons.map((btn) => {
              const isActive =
                btn.key === 'inventory'
                  ? characterPanelOpen || inventoryPanelOpen
                  : activeModal === btn.key;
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

      <BagWorkspaceOverlay />
      {activeModal === 'forge' && <ForgeModal />}
      {activeModal === 'skills' && <SkillsModal />}
      {activeModal === 'qigong' && <QigongModal />}
      {activeModal === 'paragon' && <ParagonModal />}
      {activeModal === 'quests' && <QuestModal />}
      {activeModal === 'party' && <PartyModal />}
      {activeModal === 'social' && <SocialModal />}
      {activeModal === 'endgame' && <EndgameModal />}
      {activeModal === 'map' && <WorldMapModal onMoveToWorld={onMinimapMove} />}
      {activeModal === 'npc' && <NpcModal />}
      {activeModal === 'stall' && <StallModal />}
      {activeModal === 'gm' && <GmModal />}

      <WuxiaFloatingTooltip
        anchorRect={
          barTooltip &&
          activeModal === null &&
          !characterPanelOpen &&
          !inventoryPanelOpen &&
          potionPicker === null
            ? barTooltip.rect
            : null
        }
      >
        {barTooltip?.data.kind === 'skill' && ALL_SKILLS[barTooltip.data.skillId] ? (
          <SkillTooltipCard
            skill={ALL_SKILLS[barTooltip.data.skillId]!}
            hotkeyLabel={barTooltip.data.hotkeyLabel}
            faction={self.faction}
            unlocked={isSkillUnlocked(barTooltip.data.skillId, self.level, self.jobTier)}
            cooldownRemainMs={Math.max(
              0,
              (self.cooldowns[barTooltip.data.skillId] ?? 0) - nowMs,
            )}
            currentMp={self.mp}
            playerJobTier={self.jobTier}
            isQinggongActive={self.isQinggongActive}
          />
        ) : barTooltip?.data.kind === 'action' ? (
          <ActionTooltipCard
            title={barTooltip.data.title}
            hotkey={barTooltip.data.hotkey}
            badge={barTooltip.data.badge}
            description={barTooltip.data.description}
            meta={barTooltip.data.meta}
            footerHint={barTooltip.data.footerHint}
          />
        ) : null}
      </WuxiaFloatingTooltip>
    </div>
  );
}
