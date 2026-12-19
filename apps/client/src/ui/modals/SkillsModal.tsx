import { useState, type DragEvent } from 'react';
import {
  ALL_SKILLS,
  HOTBAR_SKILL_KEYS,
  SECT_LABELS,
  SKILL_ORDER_BY_SECT,
  assignSkillToHotbarSlot,
  createDefaultHotbar,
  getActiveMartialSkillsForSect,
  getBurstSkillForSect,
  getQinggongSkillForSect,
  isSkillUnlocked,
  swapHotbarSlots,
  type AnySkillId,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';
import { getSkillIconUrl } from '../skillIcons.js';
import { SkillTooltipCard, WuxiaFloatingTooltip } from '../components/SkillTooltip.js';

type DragPayload =
  | { kind: 'skill'; skillId: AnySkillId }
  | { kind: 'slot'; slotIndex: number };

const DRAG_MIME = 'application/x-inksnow-skill';

function readDragPayload(e: DragEvent): DragPayload | null {
  const raw =
    e.dataTransfer.getData(DRAG_MIME) || e.dataTransfer.getData('text/plain');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DragPayload>;
    if (parsed.kind === 'skill' && typeof parsed.skillId === 'string') {
      return { kind: 'skill', skillId: parsed.skillId as AnySkillId };
    }
    if (parsed.kind === 'slot' && typeof parsed.slotIndex === 'number') {
      return { kind: 'slot', slotIndex: parsed.slotIndex };
    }
  } catch {
    return null;
  }
  return null;
}

export function SkillsModal() {
  const { self, setActiveModal } = useHudStore();
  const [selectedSkillId, setSelectedSkillId] = useState<AnySkillId | null>(null);
  const [selectedSlotIndex, setSelectedSlotIndex] = useState<number | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState<number | null>(null);
  const [hoveredSlotTip, setHoveredSlotTip] = useState<{
    rect: DOMRect;
    skillId: AnySkillId;
    hotkeyLabel: string;
  } | null>(null);

  if (!self) return null;

  const activeSkills = getActiveMartialSkillsForSect(self.sect);
  const qinggongId = getQinggongSkillForSect(self.sect);
  const burstId = getBurstSkillForSect(self.sect);
  const basicAttackId =
    (SKILL_ORDER_BY_SECT[self.sect] ?? []).find(
      (id) => ALL_SKILLS[id]?.hotkey === 'A',
    ) ?? null;
  const qinggongDef = qinggongId ? ALL_SKILLS[qinggongId] : null;
  const burstDef = burstId ? ALL_SKILLS[burstId] : null;
  const basicAttackDef = basicAttackId ? ALL_SKILLS[basicAttackId] : null;
  const qinggongIconUrl = getSkillIconUrl(qinggongId);
  const burstIconUrl = getSkillIconUrl(burstId);
  const basicAttackIconUrl = getSkillIconUrl(basicAttackId);
  const slots = self.hotbar.skills;

  const commitSkills = (nextSkills: typeof slots) => {
    zoneClient.sendUpdateHotbar({ skills: nextSkills });
  };

  const handleDropOnSlot = (targetIdx: number, e: DragEvent) => {
    e.preventDefault();
    setDragOverSlot(null);
    const payload = readDragPayload(e);
    if (!payload) return;
    if (payload.kind === 'skill') {
      if (!isSkillUnlocked(payload.skillId, self.level, self.jobTier)) return;
      commitSkills(assignSkillToHotbarSlot(slots, targetIdx, payload.skillId));
      setSelectedSkillId(null);
      setSelectedSlotIndex(null);
    } else if (payload.kind === 'slot') {
      commitSkills(swapHotbarSlots(slots, payload.slotIndex, targetIdx));
      setSelectedSkillId(null);
      setSelectedSlotIndex(null);
    }
  };

  const handleSlotClick = (idx: number) => {
    if (selectedSkillId) {
      if (isSkillUnlocked(selectedSkillId, self.level, self.jobTier)) {
        commitSkills(assignSkillToHotbarSlot(slots, idx, selectedSkillId));
      }
      setSelectedSkillId(null);
      setSelectedSlotIndex(null);
      return;
    }
    if (selectedSlotIndex !== null) {
      if (selectedSlotIndex !== idx) {
        commitSkills(swapHotbarSlots(slots, selectedSlotIndex, idx));
      }
      setSelectedSlotIndex(null);
      return;
    }
    if (slots[idx]) {
      setSelectedSlotIndex(idx);
    }
  };

  return (
    <ModalFrame
      title={`${SECT_LABELS[self.sect]}武功秘籍与动作条配置`}
      subtitle="将已领悟的主动武功拖拽或点选装配至第一行动作条（1 / 2 / 3 / 4 / 5），同门绝学不可重复装配"
      sealText="武功"
      sealTone="vermilion"
      closeLabel="关闭 (J)"
      onClose={() => setActiveModal(null)}
      headerActions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const def = createDefaultHotbar(self.sect, self.level, self.jobTier);
              commitSkills(def.skills);
              setSelectedSkillId(null);
              setSelectedSlotIndex(null);
            }}
            className="inksnow-btn-ink rounded-lg px-3 py-1.5 text-xs font-semibold text-[#f2cf82]"
          >
            恢复默认
          </button>
          <button
            type="button"
            onClick={() => {
              commitSkills([null, null, null, null, null]);
              setSelectedSkillId(null);
              setSelectedSlotIndex(null);
            }}
            className="inksnow-btn-ink rounded-lg px-3 py-1.5 text-xs font-semibold text-[#e08b7e] hover:border-[#e05a47]/60"
          >
            清空动作条
          </button>
        </div>
      }
    >
      <div className="inksnow-scroll flex-1 space-y-4 overflow-y-auto p-5">
        {/* 本门派主动武功 */}
        <section>
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="font-serif-wuxia text-sm font-bold text-[#f6dfad]">
              本门派主动武功（可装配至 1 / 2 / 3 / 4 / 5）
            </h3>
            <span className="text-[11px] text-[#b6aa96]">
              已解锁招式可直接拖入下方槽位，或点击选中后再点槽位
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {activeSkills.map((skillId) => {
              const sk = ALL_SKILLS[skillId];
              if (!sk) return null;
              const unlocked = isSkillUnlocked(skillId, self.level, self.jobTier);
              const boundIndex = slots.indexOf(skillId);
              const isSelected = selectedSkillId === skillId;

              return (
                <div
                  key={skillId}
                  draggable={unlocked}
                  onDragStart={(e) => {
                    if (!unlocked) return;
                    const payload = JSON.stringify({ kind: 'skill', skillId });
                    e.dataTransfer.setData(DRAG_MIME, payload);
                    e.dataTransfer.setData('text/plain', payload);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onClick={() => {
                    if (!unlocked) return;
                    setSelectedSlotIndex(null);
                    setSelectedSkillId((cur) => (cur === skillId ? null : skillId));
                  }}
                  className={`inksnow-lacquer-subcard flex flex-col justify-between rounded-xl p-3.5 transition ${
                    !unlocked
                      ? 'cursor-not-allowed opacity-55'
                      : isSelected
                        ? 'cursor-pointer border-[#f2cf82] bg-[#d9a74a]/14 shadow-[0_0_16px_rgba(217,167,74,0.2)]'
                        : 'cursor-grab hover:border-[rgba(242,207,130,0.5)] active:cursor-grabbing'
                  }`}
                >
                  <div>
                    {(() => {
                      const iconUrl = getSkillIconUrl(skillId);
                      return (
                        <div className="flex items-start gap-3">
                          {iconUrl && (
                            <img
                              src={iconUrl}
                              alt={sk.name}
                              className="h-12 w-12 shrink-0 rounded-lg border border-[rgba(242,207,130,0.45)] object-cover shadow-md"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-serif-wuxia text-sm font-bold text-[#f6dfad]">
                                {sk.name}
                              </span>
                              {boundIndex >= 0 ? (
                                <SealStamp
                                  text={`${HOTBAR_SKILL_KEYS[boundIndex]} 槽`}
                                  tone="gold"
                                  size="sm"
                                />
                              ) : unlocked ? (
                                <SealStamp text="已领悟" tone="jade" size="sm" />
                              ) : (
                                <SealStamp text={`Lv.${sk.unlockLevel}`} tone="vermilion" size="sm" />
                              )}
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#b6aa96]">
                              <span>
                                {sk.requiredJobTier}转 · Lv.{sk.unlockLevel}
                              </span>
                              <span className="text-[#8ad0e8]">内力 {sk.mpCost}</span>
                              <span>调息 {sk.cooldownSec}s</span>
                              {sk.aoeRadius > 0 ? (
                                <span className="text-[#9ae3c8]">群攻 {sk.aoeRadius}m</span>
                              ) : (
                                <span>距离 {sk.range}m</span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    <p className="mt-2 text-xs leading-relaxed text-[#dcd1bf]">
                      {sk.description}
                    </p>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between border-t border-[rgba(216,178,108,0.14)] pt-2 text-[10px]">
                    <span className="text-[#9e9482]">
                      倍率 {(sk.multiplier * Math.max(1, sk.hits) * 100).toFixed(0)}%
                      {sk.hits > 1 ? `（${sk.hits}段）` : ''}
                    </span>
                    <span
                      className={
                        isSelected
                          ? 'font-bold text-[#f6dfad]'
                          : unlocked
                            ? 'text-[#d9a74a]'
                            : 'text-[#8c8273]'
                      }
                    >
                      {isSelected
                        ? '已选中 · 请点击下方槽位'
                        : unlocked
                          ? '点击或拖拽装配'
                          : '尚未解锁'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 门派固定机制 */}
        <section>
          <h3 className="font-serif-wuxia mb-2 text-sm font-bold text-[#f6dfad]">
            门派固定机制（不占主动槽）
          </h3>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {qinggongDef && (
              <div className="inksnow-lacquer-subcard rounded-xl p-3 text-xs">
                <div className="flex items-start gap-3">
                  {qinggongIconUrl && (
                    <img
                      src={qinggongIconUrl}
                      alt={qinggongDef.name}
                      className="h-12 w-12 shrink-0 rounded-lg border border-[rgba(242,207,130,0.45)] object-cover shadow-md"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-serif-wuxia font-bold text-[#9de1f5]">
                        {qinggongDef.name}
                      </span>
                      <SealStamp text="Q 键开关" tone="azure" size="sm" />
                    </div>
                    <div className="mt-1 text-[10px] text-[#b6aa96]">
                      {qinggongDef.requiredJobTier}转 · Lv.{qinggongDef.unlockLevel} · 固定于第二行 [Q]
                    </div>
                  </div>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-[#dcd1bf]">
                  {qinggongDef.description}
                </p>
              </div>
            )}

            {burstDef && (
              <div className="inksnow-lacquer-subcard rounded-xl p-3 text-xs">
                <div className="flex items-start gap-3">
                  {burstIconUrl && (
                    <img
                      src={burstIconUrl}
                      alt={burstDef.name}
                      className="h-12 w-12 shrink-0 rounded-lg border border-[rgba(242,207,130,0.45)] object-cover shadow-md"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-serif-wuxia font-bold text-[#f7ce86]">
                        {burstDef.name}
                      </span>
                      <SealStamp text="自动触发" tone="gold" size="sm" />
                    </div>
                    <div className="mt-1 text-[10px] text-[#b6aa96]">
                      怒气积满 100% 自动激荡 · 无需手动按键
                    </div>
                  </div>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-[#dcd1bf]">
                  {burstDef.description}
                </p>
              </div>
            )}

            <div className="inksnow-lacquer-subcard rounded-xl p-3 text-xs">
              <div className="flex items-start gap-3">
                {basicAttackIconUrl && (
                  <img
                    src={basicAttackIconUrl}
                    alt={basicAttackDef?.name ?? '门派普攻'}
                    className="h-12 w-12 shrink-0 rounded-lg border border-[rgba(242,207,130,0.45)] object-cover shadow-md"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-serif-wuxia font-bold text-[#f4ede0]">
                      {basicAttackDef?.name ?? '门派普攻'}
                    </span>
                    <SealStamp text="右键自动" tone="jade" size="sm" />
                  </div>
                  <div className="mt-1 text-[10px] text-[#b6aa96]">
                    不占用动作条 · 左键点怪自动持续挥击
                  </div>
                </div>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-[#dcd1bf]">
                {basicAttackDef?.description ??
                  '鼠标左键点选怪物后自动靠近并连续施展普通攻击，攒积怒气并触发追击连招。'}
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* 底部第一行动作条装配器 (1 2 3 4 5) */}
      <div className="border-t border-[rgba(107,82,52,0.26)] bg-[#eadbc0]/82 px-5 py-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-serif-wuxia font-bold text-[#f6dfad]">
            第一行动作条装配（1 / 2 / 3 / 4 / 5）
          </span>
          <span className="text-[11px] text-[#b6aa96]">
            {selectedSkillId && ALL_SKILLS[selectedSkillId]
              ? `已选中「${ALL_SKILLS[selectedSkillId].name}」，请点击下方 1–5 槽位完成装配`
              : selectedSlotIndex !== null
                ? `已选中 [${HOTBAR_SKILL_KEYS[selectedSlotIndex]}] 槽位，点击另一槽位互换位置`
                : '支持从上方拖入、槽位间互换，右键或点 × 可卸下武功'}
          </span>
        </div>

        <div className="grid grid-cols-5 gap-2.5">
          {HOTBAR_SKILL_KEYS.map((keyLabel, idx) => {
            const boundId = slots[idx];
            const boundSkill = boundId ? ALL_SKILLS[boundId] : null;
            const isOver = dragOverSlot === idx;
            const isSlotSelected = selectedSlotIndex === idx;

            return (
              <div
                key={keyLabel}
                draggable={Boolean(boundSkill)}
                onDragStart={(e) => {
                  if (!boundSkill) return;
                  setHoveredSlotTip(null);
                  const payload = JSON.stringify({ kind: 'slot', slotIndex: idx });
                  e.dataTransfer.setData(DRAG_MIME, payload);
                  e.dataTransfer.setData('text/plain', payload);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onMouseEnter={(e) => {
                  if (boundId && boundSkill) {
                    setHoveredSlotTip({
                      rect: e.currentTarget.getBoundingClientRect(),
                      skillId: boundId,
                      hotkeyLabel: keyLabel,
                    });
                  }
                }}
                onMouseLeave={() => setHoveredSlotTip(null)}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverSlot !== idx) setDragOverSlot(idx);
                }}
                onDragLeave={() => {
                  if (dragOverSlot === idx) setDragOverSlot(null);
                }}
                onDrop={(e) => handleDropOnSlot(idx, e)}
                onClick={() => handleSlotClick(idx)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (!boundId) return;
                  commitSkills(assignSkillToHotbarSlot(slots, idx, null));
                  setSelectedSlotIndex(null);
                }}
                className={`group relative flex h-20 cursor-pointer flex-col justify-between rounded-xl border p-2.5 transition ${
                  isOver || isSlotSelected
                    ? 'border-[#b8842d] bg-[#f5e3b8] shadow-[0_0_12px_rgba(184,132,45,0.28)]'
                    : boundSkill
                      ? 'inksnow-lacquer-subcard border-[rgba(107,82,52,0.42)] bg-[#faf2df] shadow-[0_2px_6px_rgba(64,48,26,0.12)] hover:border-[#b8842d]'
                      : 'border-dashed border-[rgba(107,82,52,0.42)] bg-[#f4ebda]/80 hover:border-[#3f7c66]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="rounded border border-[rgba(148,107,38,0.45)] bg-[#efe1be] px-1.5 py-0.5 text-[10px] font-bold text-[#5e3d0a] shadow-sm">
                    {keyLabel}
                  </span>
                  {boundSkill && (
                    <button
                      type="button"
                      title="卸下此武功"
                      onClick={(e) => {
                        e.stopPropagation();
                        commitSkills(assignSkillToHotbarSlot(slots, idx, null));
                        if (selectedSlotIndex === idx) setSelectedSlotIndex(null);
                      }}
                      className="rounded px-1 text-xs leading-none text-[#7a6448] hover:bg-[#c84333]/18 hover:text-[#9e261a]"
                    >
                      ×
                    </button>
                  )}
                </div>

                {boundSkill ? (
                  <>
                    <div className="flex items-center justify-center gap-1.5">
                      {getSkillIconUrl(boundId) && (
                        <img
                          src={getSkillIconUrl(boundId)!}
                          alt={boundSkill.name}
                          className="h-7 w-7 shrink-0 rounded-md border border-[rgba(107,82,52,0.35)] object-cover transition-transform duration-200 group-hover:scale-110"
                        />
                      )}
                      <div className="font-serif-wuxia truncate text-center text-xs font-bold text-[#241b12]">
                        {boundSkill.name}
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-[#5e4e3a]">
                      <span className="font-semibold text-[#1b6482]">内 {boundSkill.mpCost}</span>
                      <span>{boundSkill.cooldownSec}s</span>
                    </div>
                  </>
                ) : (
                  <div className="my-auto text-center text-[11px] text-[#7c7366]">
                    空槽位
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <WuxiaFloatingTooltip anchorRect={hoveredSlotTip ? hoveredSlotTip.rect : null}>
        {hoveredSlotTip && ALL_SKILLS[hoveredSlotTip.skillId] ? (
          <SkillTooltipCard
            skill={ALL_SKILLS[hoveredSlotTip.skillId]!}
            hotkeyLabel={hoveredSlotTip.hotkeyLabel}
            faction={self.faction}
            unlocked={isSkillUnlocked(hoveredSlotTip.skillId, self.level, self.jobTier)}
            currentMp={self.mp}
            playerJobTier={self.jobTier}
            isQinggongActive={self.isQinggongActive}
          />
        ) : null}
      </WuxiaFloatingTooltip>
    </ModalFrame>
  );
}
