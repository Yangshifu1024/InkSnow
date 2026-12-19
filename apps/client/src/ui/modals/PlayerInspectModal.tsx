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
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';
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

interface PlayerInspectModalProps {
  onWhisperPlayer?: (targetName: string) => void;
}

export function PlayerInspectModal({ onWhisperPlayer }: PlayerInspectModalProps) {
  const { inspectedPlayer, self, friends, setActiveModal, setInspectedPlayer } =
    useHudStore();
  const [selectedSlotUid, setSelectedSlotUid] = useState<string | null>(null);

  if (!inspectedPlayer || !self) return null;

  const profile = inspectedPlayer;
  const equippedList = Object.values(profile.equipped).filter(
    (x): x is NonNullable<typeof x> => Boolean(x),
  );
  const selectedEquippedItem = selectedSlotUid
    ? equippedList.find((x) => x.uid === selectedSlotUid) ?? null
    : null;

  const weaponEnhance = profile.equipped.weapon?.enhanceLevel ?? 0;
  const armorEnhance = Math.max(
    profile.equipped.armor?.enhanceLevel ?? 0,
    profile.equipped.gloves?.enhanceLevel ?? 0,
    profile.equipped.boots?.enhanceLevel ?? 0,
    profile.equipped.accessory?.enhanceLevel ?? 0,
  );
  const weaponGlowSpec = getEnhanceVfxSpec(weaponEnhance, profile.faction);
  const factionLabel =
    profile.faction === 'none' ? '未分宗' : FACTION_LABELS[profile.faction];
  const isSelf = profile.characterId === self.id;
  const isTeammate = Boolean(
    self.party?.id && profile.partyId && profile.partyId === self.party.id,
  );
  const isFriend = friends.some((f) => f.characterId === profile.characterId);

  const handleClose = () => {
    setSelectedSlotUid(null);
    setInspectedPlayer(null);
    setActiveModal(null);
  };

  const { stats } = profile;

  const coreStats: StatCell[] = [
    {
      label: '气血',
      value: `${profile.hp.toLocaleString()}/${profile.maxHp.toLocaleString()}`,
    },
    {
      label: '内力',
      value: `${profile.mp.toLocaleString()}/${profile.maxMp.toLocaleString()}`,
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
    <ModalFrame
      title={profile.name}
      subtitle={`Lv.${profile.level}${profile.paragonLevel > 0 ? ` · 巅${profile.paragonLevel}` : ''} · ${SECT_CONFIGS[profile.sect]?.name ?? profile.sect} · ${profile.jobTier}转${factionLabel}`}
      sealText="查看"
      sealTone="azure"
      onClose={handleClose}
      maxWidthClass="max-w-3xl"
    >
      <div className="inksnow-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-5 text-xs">
        {/* 顶部身份与快捷操作 */}
        <div className="inksnow-lacquer-subcard flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-2.5">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#3f3122]">
              <span>{GENDER_LABELS[profile.gender ?? 'male']}</span>
              {profile.activeTitle && (
                <>
                  <span className="text-[#8a7d68]">·</span>
                  <SealStamp text={profile.activeTitle} tone="jade" size="sm" />
                </>
              )}
              {profile.guildName && (
                <>
                  <span className="text-[#8a7d68]">·</span>
                  <span className="text-[#1f634b]">帮派：{profile.guildName}</span>
                </>
              )}
              {profile.pkMode && (
                <SealStamp text="PK" tone="vermilion" size="sm" />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-[#665540]">
              <span>
                兵器流光：
                <strong className="text-[#1c5e7a]">
                  {weaponEnhance > 0 ? `+${weaponEnhance} ${weaponGlowSpec.label}` : '未淬锋'}
                </strong>
              </span>
              <span>
                防具护体：
                <strong className={armorEnhance >= 7 ? 'text-[#1f634b]' : 'text-[#7b6c58]'}>
                  {armorEnhance >= 7 ? `+${armorEnhance} 已激活` : '防具 +7 激活'}
                </strong>
              </span>
            </div>
          </div>

          {!isSelf && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={isTeammate}
                onClick={() => zoneClient.sendPartyInvite(profile.characterId)}
                className="inksnow-btn-jade rounded-lg px-2.5 py-1 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isTeammate ? '同队' : '邀请组队'}
              </button>
              <button
                type="button"
                disabled={isFriend}
                onClick={() => zoneClient.sendFriendAdd(profile.name)}
                className="inksnow-btn-gold rounded-lg px-2.5 py-1 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isFriend ? '已好友' : '加好友'}
              </button>
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onWhisperPlayer?.(profile.name);
                }}
                className="inksnow-btn-paper rounded-lg px-2.5 py-1 text-[11px] font-semibold"
              >
                私聊
              </button>
              {profile.stallTitle && (
                <button
                  type="button"
                  onClick={() => zoneClient.sendStallInspect(profile.characterId)}
                  className="inksnow-btn-azure rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                >
                  查看摊位
                </button>
              )}
            </div>
          )}
        </div>

        {/* 双栏：左穿戴装备，右角色属性 */}
        <div className="grid gap-4 md:grid-cols-2">
          {/* 左列：已穿戴装备 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-serif-wuxia text-xs font-bold text-[#2b2013]">
                已穿戴装备（6槽）
              </span>
              <span className="text-[10px] text-[#665540]">点击查看装备详情</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {SLOT_LABELS.map(({ slot, label }) => {
                const displayLabel =
                  slot === 'weapon'
                    ? `主手${SECT_CONFIGS[profile.sect]?.weaponLabel ?? '兵器'}`
                    : label;
                const eq = profile.equipped[slot];
                const tpl = eq ? ITEM_TEMPLATES[eq.itemId] : null;
                const active = Boolean(eq && selectedEquippedItem?.uid === eq.uid);
                const iconUrl = eq ? getItemIconUrl(eq.itemId, profile.faction) : null;
                return (
                  <button
                    key={slot}
                    type="button"
                    disabled={!eq}
                    onClick={() =>
                      eq &&
                      setSelectedSlotUid((prev) => (prev === eq.uid ? null : eq.uid))
                    }
                    className={`rounded-xl border px-2.5 py-2 text-left transition ${
                      active
                        ? 'border-[#b8842d] bg-[#f4e2b8]/95 shadow-[0_0_8px_rgba(184,132,45,0.28)]'
                        : eq
                          ? 'inksnow-lacquer-subcard hover:border-[#3f7c66]'
                          : 'border-[rgba(107,82,52,0.22)] bg-[#eae0c9]/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] text-[#6b5a44]">
                      <span className="truncate">{displayLabel}</span>
                      {eq && tpl?.sectReq && (
                        <span className="shrink-0 font-medium text-[#1f634b]">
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
                          {getItemDisplayName(tpl, profile.faction)}
                        </div>
                      </div>
                    ) : (
                      <div className="mt-1 text-[11px] text-[#8a7d68]">未装备</div>
                    )}
                  </button>
                );
              })}
            </div>

            {selectedEquippedItem && (
              <ItemDetailCard
                item={selectedEquippedItem}
                faction={profile.faction}
                equipped={profile.equipped}
                sect={profile.sect}
                interactive={false}
                readOnlyInspect
                onDismiss={() => setSelectedSlotUid(null)}
              />
            )}
          </div>

          {/* 右列：角色属性 */}
          <div className="space-y-2">
            <div className="font-serif-wuxia text-xs font-bold text-[#2b2013]">
              核心属性
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {coreStats.map((row) => (
                <div
                  key={row.label}
                  className="inksnow-lacquer-subcard flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px]"
                >
                  <span className="shrink-0 text-[#665540]">{row.label}</span>
                  <span
                    className={`truncate font-semibold tabular-nums ${
                      row.highlight ? 'text-[#1c5e7a]' : 'text-[#241b12]'
                    }`}
                  >
                    {row.value}
                  </span>
                </div>
              ))}
            </div>

            <div className="font-serif-wuxia pt-1 text-xs font-bold text-[#2b2013]">
              武学与历练属性
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {martialStats.map((row) => (
                <div
                  key={row.label}
                  className="inksnow-lacquer-subcard flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px]"
                >
                  <span className="shrink-0 text-[#665540]">{row.label}</span>
                  <span
                    className={`truncate font-semibold tabular-nums ${
                      row.highlight ? 'text-[#1f634b]' : 'text-[#3f3122]'
                    }`}
                  >
                    {row.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}
