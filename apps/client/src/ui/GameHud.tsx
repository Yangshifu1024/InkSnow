import { useEffect, useState } from 'react';
import {
  ALL_SKILLS,
  FACTION_LABELS,
  QUEST_DEFS,
  SECT_LABELS,
  SKILL_ORDER_BY_SECT,
  WORLD_MAPS,
  type AnySkillId,
} from '@inksnow/shared';
import { zoneClient } from '../net/colyseusClient.js';
import { audioEngine, type AudioSettings } from '../audio/AudioEngine.js';
import { useHudStore } from '../state/hudStore.js';
import { EndgameModal } from './modals/EndgameModal.js';
import { ForgeModal } from './modals/ForgeModal.js';
import { InventoryModal } from './modals/InventoryModal.js';
import { NpcModal } from './modals/NpcModal.js';
import { ParagonModal } from './modals/ParagonModal.js';
import { PartyModal } from './modals/PartyModal.js';
import { QigongModal } from './modals/QigongModal.js';
import { QuestModal } from './modals/QuestModal.js';
import { SocialModal } from './modals/SocialModal.js';
import { StallModal } from './modals/StallModal.js';
import { WorldMapModal } from './modals/WorldMapModal.js';

interface GameHudProps {
  onLeaveWorld: () => Promise<void>;
  onCastSkill: (skillId: AnySkillId) => void;
  onMinimapMove?: (x: number, z: number) => void;
}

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
  const [chatChannel, setChatChannel] = useState<'world' | 'party' | 'guild'>('world');
  const [chatInput, setChatInput] = useState('');
  const [audioCfg, setAudioCfg] = useState<AudioSettings>(() => audioEngine.getSettings());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 100);
    return () => window.clearInterval(id);
  }, []);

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

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3 text-slate-100">
      {/* 顶部栏：左侧角色信息 + 中央选中目标 & 公告 + 右侧小地图与菜单 */}
      <div className="flex items-start justify-between gap-3">
        {/* 左上角色框 */}
        <div className="pointer-events-auto relative w-80 rounded-2xl border border-slate-700/80 bg-slate-950/80 p-3 shadow-xl backdrop-blur-md">
          <div className="flex items-center justify-between">
            <div>
              <span className="font-bold text-amber-200">{self.name}</span>
              <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-emerald-300">
                {self.activeTitle}
              </span>
            </div>
            <span className="text-xs font-semibold text-sky-300">
              Lv.{self.level}
              {self.paragonLevel > 0 ? ` · 巅峰${self.paragonLevel}` : ''}
            </span>
          </div>

          <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-400">
            <span>
              {SECT_LABELS[self.sect]} · {self.jobTier}转 · {FACTION_LABELS[self.faction]}
            </span>
            <span className="text-amber-300">{self.gold.toLocaleString()} 两</span>
          </div>

          <div className="mt-2 space-y-1.5 text-[11px]">
            <div>
              <div className="mb-0.5 flex justify-between text-rose-200">
                <span>
                  气血
                  {(self.shieldHp ?? 0) > 0 && (
                    <span className="ml-1.5 rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] text-cyan-200">
                      护盾 +{self.shieldHp}
                    </span>
                  )}
                </span>
                <span>
                  {self.hp} / {self.maxHp}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-gradient-to-r from-rose-600 to-rose-400 transition-all"
                  style={{ width: `${hpPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="mb-0.5 flex justify-between text-sky-200">
                <span>内力</span>
                <span>
                  {self.mp} / {self.maxMp}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-gradient-to-r from-sky-600 to-cyan-400 transition-all"
                  style={{ width: `${mpPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="mb-0.5 flex justify-between text-orange-200">
                <span>墨焰怒气 {self.isRageActive ? '(沸血狂暴中!)' : ''}</span>
                <span>{ragePct}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-gradient-to-r from-amber-500 to-orange-500 transition-all"
                  style={{ width: `${ragePct}%` }}
                />
              </div>
            </div>
          </div>

          {/* PK 开关 / 自动喝药 / 一键挂机 */}
          <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => zoneClient.sendTogglePk(!self.pkMode)}
              className={`rounded-lg border px-2 py-1 font-semibold transition ${
                self.pkMode
                  ? 'border-rose-400 bg-rose-600/35 text-rose-100'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
              }`}
              title="开启后经验+50% / 爆率+20%，仅限桃溪古道且已分宗侠客"
            >
              {self.pkMode
                ? `PK中 (+50%经验)${pkRemainSec > 0 ? ` ${Math.floor(pkRemainSec / 60)}:${String(pkRemainSec % 60).padStart(2, '0')}` : ''}`
                : '和平模式'}
            </button>

            <button
              type="button"
              onClick={() => setShowAutoConfig((v) => !v)}
              className="rounded-lg border border-emerald-500/40 bg-emerald-950/50 px-2 py-1 font-semibold text-emerald-200 hover:bg-emerald-900/60"
            >
              自动吃药 ({self.autoSettings.autoPotionHpPct}%)
            </button>

            <button
              type="button"
              onClick={() =>
                zoneClient.sendUpdateAutoSettings({
                  autoHunt: !self.autoSettings.autoHunt,
                })
              }
              className={`rounded-lg border px-2 py-1 font-semibold transition ${
                self.autoSettings.autoHunt
                  ? 'border-amber-400 bg-amber-500 text-slate-950'
                  : 'border-slate-700 bg-slate-900 text-amber-200 hover:border-amber-500/60'
              }`}
            >
              {self.autoSettings.autoHunt ? '停止挂机' : '一键挂机'}
            </button>
          </div>

          {showAutoConfig && (
            <div className="mt-2 rounded-xl border border-slate-700 bg-slate-900 p-2.5 text-[11px]">
              <label className="block">
                气血低于 {self.autoSettings.autoPotionHpPct}% 自动补血：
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
                  className="mt-1 w-full"
                />
              </label>
              <label className="mt-1 block">
                内力低于 {self.autoSettings.autoPotionMpPct}% 自动回蓝：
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
                  className="mt-1 w-full"
                />
              </label>
            </div>
          )}
        </div>

        {/* 中上目标条与系统提示气泡 */}
        <div className="flex flex-1 flex-col items-center gap-2">
          {selectedTarget && (
            <div className="pointer-events-auto w-72 rounded-xl border border-slate-700 bg-slate-950/85 px-4 py-2 backdrop-blur-md">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-amber-200">
                  {selectedTarget.isBoss
                    ? '★首领 '
                    : selectedTarget.kind === 'monster'
                      ? selectedTarget.isAggressive
                        ? '[主动] '
                        : '[被动] '
                      : ''}
                  {selectedTarget.name}
                </span>
                <span className="text-slate-300">Lv.{selectedTarget.level}</span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-rose-500 transition-all"
                  style={{
                    width: `${Math.max(0, Math.min(100, (selectedTarget.hp / Math.max(1, selectedTarget.maxHp)) * 100))}%`,
                  }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-col items-center gap-1">
            {toasts.map((t) => (
              <div
                key={t.id}
                className={`rounded-lg border px-3.5 py-1.5 text-xs shadow-lg backdrop-blur-md ${
                  t.level === 'error'
                    ? 'border-rose-500/60 bg-rose-950/85 text-rose-100'
                    : 'border-amber-500/50 bg-slate-900/90 text-amber-100'
                }`}
              >
                {t.message}
              </div>
            ))}
          </div>
        </div>

        {/* 右上小地图与系统面板入口 */}
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className="flex items-center gap-3 rounded-2xl border border-slate-700/80 bg-slate-950/80 p-2.5 shadow-xl backdrop-blur-md">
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
              className="cursor-pointer rounded-xl border border-slate-700 bg-slate-900 hover:border-sky-400/70"
            >
              <title>左键点击小地图自动寻路</title>
              <circle
                cx={mapCfg.safeZone.x * minimapScale}
                cy={-mapCfg.safeZone.z * minimapScale}
                r={mapCfg.safeZone.radius * minimapScale}
                fill="rgba(56,189,248,0.12)"
                stroke="rgba(56,189,248,0.45)"
                strokeWidth="0.8"
              />
              {minimapDots.map((d) => (
                <circle
                  key={`${d.kind}_${d.id}`}
                  cx={d.x * minimapScale}
                  cy={-d.z * minimapScale}
                  r={d.kind === 'npc' ? 2.4 : d.isBoss ? 3 : 1.6}
                  fill={
                    d.kind === 'npc'
                      ? '#fde047'
                      : d.kind === 'player'
                        ? '#38bdf8'
                        : d.isBoss
                          ? '#f59e0b'
                          : d.isAggressive
                            ? '#f87171'
                            : '#86efac'
                  }
                />
              ))}
              <circle
                cx={coords.x * minimapScale}
                cy={-coords.z * minimapScale}
                r={2.8}
                fill="#ffffff"
                stroke="#0284c7"
                strokeWidth="1"
              />
            </svg>

            <div className="space-y-1 text-right text-xs">
              <div className="flex items-center justify-end gap-1.5">
                <span className="font-bold text-emerald-300">
                  {mapCfg.name}
                  {self.mapId === 'paragon_realm' && self.paragonTier
                    ? ` · T${self.paragonTier}`
                    : ''}
                </span>
                <button
                  type="button"
                  onClick={() => setAudioCfg(audioEngine.toggleMute())}
                  className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-amber-400"
                  title="开关战斗与交易音效"
                >
                  {audioCfg.muted ? '静音' : '音效'}
                </button>
                <button
                  type="button"
                  onClick={() => setAudioCfg(audioEngine.toggleBgm())}
                  className={`rounded border px-1.5 py-0.5 text-[10px] ${
                    audioCfg.bgmEnabled && !audioCfg.muted
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                  title="开关五声音阶江湖雅乐"
                >
                  雅乐
                </button>
              </div>
              <div className="text-[11px] text-slate-400">
                ({coords.x}, {coords.z}) · 同屏 {visiblePlayerCount} 人
              </div>
              <div className="grid grid-cols-4 gap-1 pt-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => toggleModal('inventory')}
                  className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
                >
                  背包
                </button>
                <button
                  type="button"
                  onClick={() => toggleModal('forge')}
                  className="rounded bg-amber-500/20 px-2 py-1 text-amber-200 hover:bg-amber-500/30"
                >
                  百炼
                </button>
                <button
                  type="button"
                  onClick={() => toggleModal('qigong')}
                  className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
                >
                  气功
                </button>
                <button
                  type="button"
                  onClick={() => toggleModal('paragon')}
                  className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
                >
                  巅峰
                </button>
                <button
                  type="button"
                  onClick={() => toggleModal('quests')}
                  className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
                >
                  任务
                </button>
                <button
                  type="button"
                  onClick={() => toggleModal('party')}
                  className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
                >
                  组队
                </button>
                <button
                  type="button"
                  onClick={() => toggleModal('social')}
                  className="rounded bg-sky-500/20 px-2 py-1 text-sky-200 hover:bg-sky-500/30"
                >
                  社交
                </button>
                <button
                  type="button"
                  onClick={() => toggleModal('endgame')}
                  className="relative rounded bg-amber-500/20 px-2 py-1 text-amber-200 hover:bg-amber-500/30"
                >
                  风云
                  {unclaimedMailCount > 0 && (
                    <span className="ml-0.5 rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                      {unclaimedMailCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => toggleModal('map')}
                  className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
                >
                  舆图
                </button>
                <button
                  type="button"
                  onClick={() => toggleModal('stall')}
                  className={`rounded px-2 py-1 ${
                    self.stall
                      ? 'bg-amber-500 font-semibold text-slate-950'
                      : 'bg-slate-800 hover:bg-slate-700'
                  }`}
                >
                  摆摊
                </button>
                <button
                  type="button"
                  onClick={() => void onLeaveWorld()}
                  className="rounded bg-rose-950/70 px-2 py-1 text-rose-200 hover:bg-rose-900"
                >
                  选角
                </button>
              </div>
            </div>
          </div>

          {/* 右侧任务追踪 & 队伍快览 */}
          {activeQuests.length > 0 && (
            <div className="w-64 rounded-xl border border-slate-700/70 bg-slate-950/75 p-2.5 text-[11px] backdrop-blur-md">
              <div className="mb-1 font-bold text-amber-300">任务追踪</div>
              {activeQuests.map((q) => {
                const def = QUEST_DEFS[q.questId];
                if (!def) return null;
                return (
                  <div key={q.questId} className="mt-1 border-t border-slate-800 pt-1">
                    <div className="font-semibold text-slate-200">
                      [{def.code}] {def.title}
                    </div>
                    {def.objectives.map((o, i) => (
                      <div key={i} className="text-slate-400">
                        · {o.label}: {q.counts[i] ?? 0}/{o.required}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}

          {pendingPartyInvite && (
            <div className="w-64 rounded-xl border border-sky-400 bg-slate-900/95 p-3 text-xs shadow-xl">
              <div className="font-semibold text-sky-200">
                「{pendingPartyInvite.inviterName}」邀请你加入江湖小队
              </div>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    zoneClient.sendPartyAccept(pendingPartyInvite.partyId);
                    setPendingPartyInvite(null);
                  }}
                  className="flex-1 rounded-lg bg-sky-600 py-1 font-semibold text-white hover:bg-sky-500"
                >
                  同意
                </button>
                <button
                  type="button"
                  onClick={() => {
                    zoneClient.sendPartyDecline();
                    setPendingPartyInvite(null);
                  }}
                  className="flex-1 rounded-lg bg-slate-800 py-1 text-slate-300 hover:bg-slate-700"
                >
                  婉拒
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 底部：左下聊天框 + 中央七键技能栏与经验条 */}
      <div className="flex items-end justify-between gap-4">
        {/* 聊天与 GM 指令框 */}
        <div className="pointer-events-auto w-80 rounded-2xl border border-slate-700/80 bg-slate-950/80 p-2.5 text-xs backdrop-blur-md">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setChatChannel('world')}
              className={`rounded px-2 py-0.5 ${
                chatChannel === 'world'
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              世界
            </button>
            <button
              type="button"
              onClick={() => setChatChannel('party')}
              className={`rounded px-2 py-0.5 ${
                chatChannel === 'party'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              队伍
            </button>
            <button
              type="button"
              onClick={() => setChatChannel('guild')}
              className={`rounded px-2 py-0.5 ${
                chatChannel === 'guild'
                  ? 'bg-amber-600 text-white'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              帮派
            </button>
            <span className="ml-auto text-[10px] text-slate-500">支持 /gm 指令</span>
          </div>

          <div className="h-24 space-y-1 overflow-y-auto pr-1 text-[11px]">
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
                  ? 'text-pink-300'
                  : msg.channel === 'guild'
                    ? 'text-emerald-300'
                    : msg.channel === 'party'
                      ? 'text-sky-300'
                      : 'text-amber-300';
              return (
                <div key={msg.id} className="leading-snug text-slate-200">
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
            className="mt-1.5 flex gap-1.5"
          >
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="聊天或输入 /gm level 10..."
              className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs outline-none focus:border-sky-400"
            />
            <button
              type="submit"
              className="rounded-lg bg-sky-600 px-3 py-1 font-semibold text-white hover:bg-sky-500"
            >
              发送
            </button>
          </form>
        </div>

        {/* 中下招式技能栏 + 快捷药水 + 经验条 */}
        <div className="pointer-events-auto flex flex-1 flex-col items-center gap-1.5">
          {self.isLevelLocked && (
            <div className="rounded-full border border-amber-400 bg-amber-950/90 px-4 py-1 text-xs font-bold text-amber-200">
              已达 Lv.{self.level} 转职瓶颈！请前往墨雪堂「沈青崖 / 顾清川 / 烈千山」完成转职试炼解锁上限
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-slate-700/80 bg-slate-950/85 p-2 shadow-xl backdrop-blur-md">
            {SKILL_ORDER_BY_SECT[self.sect].map((skillId) => {
              const sk = ALL_SKILLS[skillId];
              if (!sk) return null;
              const unlocked =
                self.level >= sk.unlockLevel && self.jobTier >= sk.requiredJobTier;
              const cdRemain = Math.max(0, (self.cooldowns[skillId] ?? 0) - nowMs);
              const isToggleActive =
                (sk.isToggle && self.isQinggongActive) ||
                (sk.isBurst && self.isRageActive);

              return (
                <button
                  key={skillId}
                  type="button"
                  disabled={!unlocked}
                  onClick={() => onCastSkill(skillId)}
                  title={`${sk.name} (MP:${sk.mpCost}) - ${sk.description}`}
                  className={`relative flex h-12 w-14 flex-col items-center justify-center rounded-xl border text-[10px] transition ${
                    isToggleActive
                      ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                      : unlocked
                        ? 'border-slate-700 bg-slate-900 text-slate-100 hover:border-sky-400'
                        : 'border-slate-800 bg-slate-950 text-slate-600'
                  }`}
                >
                  <span className="absolute left-1 top-0.5 text-[9px] text-amber-300">
                    {sk.hotkey}
                  </span>
                  <span className="truncate px-1 font-semibold">
                    {sk.name.slice(0, 4)}
                  </span>
                  {cdRemain > 0 && (
                    <span className="absolute inset-0 flex items-center justify-center overflow-hidden rounded-xl bg-slate-950/60 text-xs font-bold text-sky-300">
                      <span
                        className="absolute inset-x-0 bottom-0 bg-slate-950/80 transition-[height] duration-100"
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

            <div className="mx-1 h-8 w-px bg-slate-800" />

            <button
              type="button"
              onClick={() => zoneClient.sendToggleMeditate()}
              className={`h-12 rounded-xl border px-2.5 text-[10px] font-semibold ${
                self.isMeditating
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300'
              }`}
            >
              [Z] 打坐
            </button>

            {nearestLootId && (
              <button
                type="button"
                onClick={() => zoneClient.sendPickupLoot(nearestLootId)}
                className="h-12 rounded-xl border border-amber-400 bg-amber-500/25 px-2.5 text-[10px] font-bold text-amber-200"
              >
                一键拾取附近 (G)
              </button>
            )}

            <button
              type="button"
              onClick={() => zoneClient.sendUseItem('hp_potion_small')}
              className="h-12 rounded-xl border border-slate-700 bg-slate-900 px-2 text-[10px] text-rose-300 hover:border-rose-400"
            >
              [7] 红药
            </button>
            <button
              type="button"
              onClick={() => zoneClient.sendUseItem('mp_potion_small')}
              className="h-12 rounded-xl border border-slate-700 bg-slate-900 px-2 text-[10px] text-sky-300 hover:border-sky-400"
            >
              [8] 蓝药
            </button>
            <button
              type="button"
              onClick={() => zoneClient.sendUseItem('return_scroll')}
              className="h-12 rounded-xl border border-slate-700 bg-slate-900 px-2 text-[10px] text-emerald-300 hover:border-emerald-400"
            >
              [9] 回城
            </button>
          </div>

          <div className="w-full max-w-2xl rounded-full border border-slate-800 bg-slate-950/85 px-3 py-1">
            <div className="mb-0.5 flex justify-between text-[10px] text-amber-200">
              <span>
                {self.level >= 100
                  ? `巅峰经验 (${self.paragonExp.toLocaleString()} / ${self.paragonExpToNext.toLocaleString()})`
                  : `经验 (${self.exp.toLocaleString()} / ${self.expToNext.toLocaleString()})`}
              </span>
              <span>{expPct.toFixed(1)}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-gradient-to-r from-amber-400 to-yellow-300 transition-all"
                style={{ width: `${expPct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="hidden w-44 xl:block" />
      </div>

      {/* 重伤倒地回城复活弹窗 */}
      {self.hp <= 0 && (
        <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-rose-500/50 bg-slate-900 p-6 text-center shadow-2xl">
            <h3 className="text-xl font-bold text-rose-300">重伤力竭</h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              《墨雪盟约》护持：阵亡仅扣除当前升级经验槽 1%，绝不掉级、绝不掉落身上任何神兵装备。
            </p>
            <button
              type="button"
              onClick={() => zoneClient.sendRespawn()}
              className="mt-5 w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-500"
            >
              回城复原（气血内力全满）
            </button>
          </div>
        </div>
      )}

      {activeModal === 'inventory' && <InventoryModal />}
      {activeModal === 'forge' && <ForgeModal />}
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
