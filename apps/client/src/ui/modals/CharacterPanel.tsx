import { useState } from 'react';
import {
  FACTION_LABELS,
  GENDER_LABELS,
  ITEM_TEMPLATES,
  SECT_CONFIGS,
  SECT_LABELS,
  getEnhanceVfxSpec,
  getItemDisplayName,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { CornerOrnaments, SealStamp } from '../components/WuxiaChrome.js';
import { getItemIconUrl } from '../itemIcons.js';
import { PAPER_RARITY_COLORS } from '../rarityColors.js';
import {
  ItemDetailCard,
  SLOT_LABELS,
  getItemFallbackGlyph,
} from './bagItemShared.js';

interface StatCell {
  label: string;
  value: string;
  highlight?: boolean;
}

export function CharacterPanel() {
  const { self, setCharacterPanelOpen, setActiveModal } = useHudStore();
  const [selectedSlotUid, setSelectedSlotUid] = useState<string | null>(null);

  if (!self) return null;

  const equippedList = Object.values(self.equipped).filter(
    (x): x is NonNullable<typeof x> => Boolean(x),
  );
  const selectedEquippedItem = selectedSlotUid
    ? equippedList.find((x) => x.uid === selectedSlotUid) ?? null
    : null;

  const weaponEnhance = self.equipped.weapon?.enhanceLevel ?? 0;
  const armorEnhance = Math.max(
    self.equipped.armor?.enhanceLevel ?? 0,
    self.equipped.gloves?.enhanceLevel ?? 0,
    self.equipped.boots?.enhanceLevel ?? 0,
    self.equipped.accessory?.enhanceLevel ?? 0,
  );
  const weaponGlowSpec = getEnhanceVfxSpec(weaponEnhance, self.faction);
  const factionLabel =
    self.faction === 'none' ? '未分宗' : FACTION_LABELS[self.faction];

  const { stats } = self;

  const coreStats: StatCell[] = [
    {
      label: '气血',
      value: `${self.hp.toLocaleString()}/${stats.maxHp.toLocaleString()}`,
    },
    {
      label: '内力',
      value: `${self.mp.toLocaleString()}/${stats.maxMp.toLocaleString()}`,
    },
    { label: '攻击力', value: `${stats.atkMin}–${stats.atkMax}` },
    { label: '防御力', value: `${stats.def}` },
    { label: '命中', value: `${stats.hit}` },
    { label: '闪避', value: `${stats.dodge}` },
    {
      label: '暴击率',
      value: `${stats.critRate.toFixed(1)}%`,
      highlight: stats.critRate > 6,
    },
    {
      label: '暴击伤害',
      value: `${Math.round(stats.critDamage * 100)}%`,
      highlight: stats.critDamage > 1.65,
    },
    {
      label: '移动速度',
      value: `${stats.moveSpeed.toFixed(1)} m/s`,
      highlight: stats.moveSpeed > 6,
    },
    {
      label: '连击概率',
      value: `${(stats.comboChance * 100).toFixed(1)}%`,
      highlight: stats.comboChance > 0,
    },
  ];

  const martialStats: StatCell[] = [
    {
      label: '伤害减免',
      value: `${(stats.damageReduction * 100).toFixed(1)}%`,
      highlight: stats.damageReduction > 0,
    },
    {
      label: '冷却缩减',
      value: `${(stats.cooldownReduction * 100).toFixed(1)}%`,
      highlight: stats.cooldownReduction > 0,
    },
    {
      label: '武功增伤',
      value: `+${(stats.skillDamageBonus * 100).toFixed(1)}%`,
      highlight: stats.skillDamageBonus > 0,
    },
    {
      label: '破甲概率',
      value: `${(stats.armorPenChance * 100).toFixed(1)}%`,
      highlight: stats.armorPenChance > 0,
    },
    {
      label: '气血吸取',
      value: `${(stats.lifestealPct * 100).toFixed(1)}%`,
      highlight: stats.lifestealPct > 0,
    },
    {
      label: '伤害反弹',
      value: `${(stats.reflectChance * 100).toFixed(1)}%`,
      highlight: stats.reflectChance > 0,
    },
    {
      label: '怒气获取',
      value: `${Math.round(stats.rageGainMult * 100)}%`,
      highlight: stats.rageGainMult > 1,
    },
    {
      label: '怒气延长',
      value: `+${Number(stats.rageDurationBonusSec.toFixed(1))}秒`,
      highlight: stats.rageDurationBonusSec > 0,
    },
    {
      label: '碎银加成',
      value: `+${Number(stats.goldBonusPct.toFixed(1))}%`,
      highlight: stats.goldBonusPct > 0,
    },
    {
      label: '掉宝加成',
      value: `+${Number(stats.dropBonusPct.toFixed(1))}%`,
      highlight: stats.dropBonusPct > 0,
    },
    ...(stats.aoeRadiusBonus > 0
      ? [
          {
            label: '群攻范围',
            value: `+${stats.aoeRadiusBonus.toFixed(1)}m`,
            highlight: true,
          },
        ]
      : []),
    ...(stats.extraQigongLevels > 0
      ? [
          {
            label: '气功额外等级',
            value: `+${stats.extraQigongLevels}级`,
            highlight: true,
          },
        ]
      : []),
  ];

  return (
    <section
      role="dialog"
      aria-label="人物面板"
      className="inksnow-scroll-modal inksnow-theme-paper inksnow-fade-up pointer-events-auto relative flex h-[min(600px,calc(100vh-168px))] w-[356px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-xl border-x-[3px] border-[#6c5132]"
    >
      <CornerOrnaments tone="jade" />

      <div className="relative flex shrink-0 items-center justify-between gap-2 border-b border-[rgba(107,82,52,0.26)] bg-gradient-to-b from-[#efe3c6]/90 to-[#e7d6b1]/60 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <SealStamp text="人物" tone="azure" />
          <div className="min-w-0">
            <h2 className="font-serif-wuxia truncate text-base font-bold tracking-wide text-[#241b12]">
              {self.name}
            </h2>
            <p className="mt-0.5 truncate text-[11px] text-[#665540]">
              Lv.{self.level}
              {self.paragonLevel > 0 ? ` · 巅${self.paragonLevel}` : ''} ·{' '}
              {SECT_CONFIGS[self.sect]?.name ?? self.sect} · {self.jobTier}转
              {factionLabel}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCharacterPanelOpen(false)}
          aria-label="关闭人物面板"
          className="inksnow-close-seal h-7 w-7 shrink-0 rounded-full text-xs font-bold leading-none"
        >
          ✕
        </button>
      </div>

      <div className="inksnow-scroll min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {/* 身份与外观摘要 */}
        <div className="inksnow-lacquer-subcard space-y-2 rounded-xl px-3 py-2.5 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[#f6dfad]">
              <span className="font-semibold">
                {GENDER_LABELS[self.gender ?? 'male']}
              </span>
              <span className="text-[#8a7d68]">·</span>
              <SealStamp text={self.activeTitle} tone="jade" size="sm" />
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => zoneClient.sendSetHideCloak(!self.hideCloak)}
                className={`rounded-md px-2 py-1 text-[10px] font-semibold transition ${
                  self.hideCloak
                    ? 'inksnow-btn-ink text-[#d6cbb7]'
                    : 'inksnow-btn-azure'
                }`}
              >
                {self.hideCloak ? '显示披风' : '隐藏披风'}
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('forge')}
                className="inksnow-btn-gold rounded-md px-2 py-1 text-[10px] font-bold"
              >
                百炼淬锋
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-[#b6aa96]">
            <span>
              兵器流光：
              <strong className="text-[#9de1f5]">
                {weaponEnhance > 0 ? `+${weaponEnhance} ${weaponGlowSpec.label}` : '未淬锋'}
              </strong>
            </span>
            <span>
              防具护体：
              <strong className={armorEnhance >= 7 ? 'text-[#9ae3c8]' : 'text-[#948977]'}>
                {armorEnhance >= 7 ? `+${armorEnhance} 已激活` : '防具 +7 激活'}
              </strong>
            </span>
          </div>
        </div>

        {/* 已穿戴六槽 */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-serif-wuxia text-xs font-bold text-[#f2cf82]">
              已穿戴装备（6槽）
            </span>
            <span className="text-[10px] text-[#948977]">点击查看或卸下</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {SLOT_LABELS.map(({ slot, label }) => {
              const displayLabel =
                slot === 'weapon'
                  ? `主手${SECT_CONFIGS[self.sect]?.weaponLabel ?? '兵器'}`
                  : label;
              const eq = self.equipped[slot];
              const tpl = eq ? ITEM_TEMPLATES[eq.itemId] : null;
              const active = Boolean(eq && selectedEquippedItem?.uid === eq.uid);
              const iconUrl = eq ? getItemIconUrl(eq.itemId, self.faction) : null;
              return (
                <button
                  key={slot}
                  type="button"
                  disabled={!eq}
                  onClick={() =>
                    eq && setSelectedSlotUid((prev) => (prev === eq.uid ? null : eq.uid))
                  }
                  className={`rounded-xl border px-2.5 py-2 text-left transition ${
                    active
                      ? 'border-[#b8842d] bg-[#f4e2b8]/95 shadow-[0_0_8px_rgba(184,132,45,0.28)]'
                      : eq
                        ? 'inksnow-lacquer-subcard hover:border-[#3f7c66]'
                        : 'border-[rgba(107,82,52,0.22)] bg-[#eae0c9]/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[10px] text-[#9f9380]">
                    <span className="flex min-w-0 items-center gap-1 truncate">
                      <span className="truncate">{displayLabel}</span>
                      {eq?.locked && (
                        <span
                          aria-label="已锁定"
                          className="shrink-0 rounded border border-[#b8842d]/60 bg-[#f5e3b8] px-1 py-px text-[9px] font-bold leading-none text-[#784e0e]"
                        >
                          锁
                        </span>
                      )}
                    </span>
                    {eq && tpl?.sectReq && (
                      <span className="shrink-0 text-[#9ae3c8]">
                        {SECT_LABELS[tpl.sectReq]}
                      </span>
                    )}
                  </div>
                  {eq && tpl ? (
                    <div className="mt-1 flex items-center gap-1.5">
                      {iconUrl ? (
                        <img
                          src={iconUrl}
                          alt=""
                          className="h-6 w-6 shrink-0 object-contain"
                        />
                      ) : (
                        <span
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[rgba(107,82,52,0.35)] bg-[#efe4cb] font-serif-wuxia text-[10px] font-bold"
                          style={{ color: PAPER_RARITY_COLORS[eq.rarity] }}
                        >
                          {getItemFallbackGlyph(tpl.category)}
                        </span>
                      )}
                      <div
                        className="min-w-0 truncate text-[11px] font-bold"
                        style={{ color: PAPER_RARITY_COLORS[eq.rarity] }}
                      >
                        {eq.enhanceLevel > 0 ? `+${eq.enhanceLevel} ` : ''}
                        {getItemDisplayName(tpl, self.faction)}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-1 text-[11px] text-[#5e564a]">未装备</div>
                  )}
                </button>
              );
            })}
          </div>

          {selectedEquippedItem && (
            <ItemDetailCard
              item={selectedEquippedItem}
              faction={self.faction}
              equipped={self.equipped}
              sect={self.sect}
              onDismiss={() => setSelectedSlotUid(null)}
            />
          )}
        </div>

        {/* 角色属性 */}
        <div className="space-y-2">
          <div className="font-serif-wuxia text-xs font-bold text-[#f2cf82]">
            核心属性
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {coreStats.map((row) => (
              <div
                key={row.label}
                className="inksnow-lacquer-subcard flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px]"
              >
                <span className="shrink-0 text-[#b6aa96]">{row.label}</span>
                <span
                  className={`truncate font-semibold tabular-nums ${
                    row.highlight ? 'text-[#9de1f5]' : 'text-[#f4ede0]'
                  }`}
                >
                  {row.value}
                </span>
              </div>
            ))}
          </div>

          <div className="font-serif-wuxia pt-1 text-xs font-bold text-[#f2cf82]">
            武学与历练属性
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {martialStats.map((row) => (
              <div
                key={row.label}
                className="inksnow-lacquer-subcard flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px]"
              >
                <span className="shrink-0 text-[#b6aa96]">{row.label}</span>
                <span
                  className={`truncate font-semibold tabular-nums ${
                    row.highlight ? 'text-[#9ae3c8]' : 'text-[#d6cbb7]'
                  }`}
                >
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
