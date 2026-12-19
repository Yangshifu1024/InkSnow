import { useMemo, useState } from 'react';
import {
  CLOAK_DYE_PALETTE,
  FACTION_LABELS,
  ITEM_TEMPLATES,
  MAX_ENHANCE_LEVEL,
  MAX_LEVEL,
  RARITY_LABELS,
  SECT_CONFIGS,
  getEnhanceVfxSpec,
  getItemDisplayName,
  type EquipmentSlot,
  type ItemRarity,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';
import { getItemIconUrl } from '../itemIcons.js';
import { PAPER_RARITY_COLORS } from '../rarityColors.js';

type GmTabKey = 'level' | 'transfer' | 'weapon' | 'cloak' | 'gold' | 'enhance';

const GM_TABS: Array<{ key: GmTabKey; label: string }> = [
  { key: 'level', label: '等级' },
  { key: 'transfer', label: '转数' },
  { key: 'weapon', label: '武器' },
  { key: 'cloak', label: '披风' },
  { key: 'gold', label: '金币' },
  { key: 'enhance', label: '强化等级' },
];

const LEVEL_PRESETS = [1, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100] as const;

const GOLD_DELTAS = [1_000, 10_000, 50_000, 100_000, 1_000_000, -10_000] as const;

const ENHANCE_SLOTS: Array<{ slot: Exclude<EquipmentSlot, 'cloak'>; label: string }> = [
  { slot: 'weapon', label: '主手兵器' },
  { slot: 'armor', label: '江湖战袍' },
  { slot: 'gloves', label: '护腕臂铠' },
  { slot: 'boots', label: '疾风战靴' },
  { slot: 'accessory', label: '护心玉佩' },
];

const RARITY_OPTIONS: Array<{ value: '' | ItemRarity; label: string }> = [
  { value: '', label: '默认品质' },
  { value: 'common', label: RARITY_LABELS.common },
  { value: 'uncommon', label: RARITY_LABELS.uncommon },
  { value: 'rare', label: RARITY_LABELS.rare },
  { value: 'epic', label: RARITY_LABELS.epic },
  { value: 'legendary', label: RARITY_LABELS.legendary },
];

function sendGm(cmd: string): void {
  zoneClient.sendChat('world', cmd);
}

export function GmModal() {
  const { self, setActiveModal } = useHudStore();
  const [tab, setTab] = useState<GmTabKey>('level');
  const [customLevel, setCustomLevel] = useState(() => String(self?.level ?? 10));
  const [customGold, setCustomGold] = useState('50000');
  const [weaponRarity, setWeaponRarity] = useState<'' | ItemRarity>('');
  const [showAllSects, setShowAllSects] = useState(false);
  const [enhanceSlot, setEnhanceSlot] =
    useState<Exclude<EquipmentSlot, 'cloak'>>('weapon');

  const weaponList = useMemo(() => {
    const sect = self?.sect ?? 'blade';
    return Object.values(ITEM_TEMPLATES)
      .filter((tpl) => {
        if (tpl.category !== 'weapon') return false;
        if (showAllSects) return true;
        const ownerSect = tpl.sectReq ?? 'blade';
        return ownerSect === sect;
      })
      .sort((a, b) => a.levelReq - b.levelReq || a.buyPrice - b.buyPrice);
  }, [self?.sect, showAllSects]);

  const cloakList = useMemo(() => {
    return Object.values(ITEM_TEMPLATES)
      .filter((tpl) => tpl.category === 'cloak')
      .sort((a, b) => a.levelReq - b.levelReq || a.buyPrice - b.buyPrice);
  }, []);

  if (!self) return null;

  const currentWeaponTpl = self.equipped.weapon
    ? ITEM_TEMPLATES[self.equipped.weapon.itemId]
    : null;
  const currentWeaponEnhance = self.equipped.weapon?.enhanceLevel ?? 0;
  const selectedEnhanceEq = self.equipped[enhanceSlot];
  const selectedEnhanceTpl = selectedEnhanceEq
    ? ITEM_TEMPLATES[selectedEnhanceEq.itemId]
    : null;

  return (
    <ModalFrame
      title="GM 调试面板"
      subtitle="试穿近景已开启，点击即可实时生效并同步角色外观"
      sealText="天工"
      sealTone="gold"
      closeLabel="关闭"
      maxWidthClass="max-w-xl"
      placement="right-dock"
      onClose={() => setActiveModal(null)}
    >
      {/* 当前状态速览 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(107,82,52,0.22)] bg-[#eadbc0]/75 px-5 py-2.5 text-[11px] text-[#3a2e20]">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-semibold text-[#f2cf82]">Lv.{self.level}</span>
          <span className="text-[#6f675a]">·</span>
          <span className="text-[#9de1f5]">
            {self.jobTier}转 · {FACTION_LABELS[self.faction]}
          </span>
          <span className="text-[#6f675a]">·</span>
          <span>
            {currentWeaponTpl ? getItemDisplayName(currentWeaponTpl, self.faction) : '未持兵'}
            {currentWeaponEnhance > 0 ? ` (+${currentWeaponEnhance})` : ''}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[#f6dfad]">
            {self.gold.toLocaleString()} 两
          </span>
          <button
            type="button"
            onClick={() => sendGm('/gm heal')}
            className="inksnow-btn-jade rounded-md px-2 py-0.5 text-[10px] font-semibold"
          >
            满血满怒
          </button>
        </div>
      </div>

      {/* 五大分类标签页 */}
      <div className="flex flex-wrap gap-1.5 border-b border-[rgba(216,178,108,0.16)] px-5 pt-3 pb-2.5 text-xs">
        {GM_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-3.5 py-1.5 font-semibold transition ${
              tab === t.key
                ? 'bg-[#d9a74a] text-[#141a1d] shadow-[0_0_12px_rgba(217,167,74,0.3)]'
                : 'inksnow-btn-ink text-[#dcd1bf]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="inksnow-scroll flex-1 space-y-4 overflow-y-auto p-5 text-xs">
        {/* 1. 等级 */}
        {tab === 'level' && (
          <div className="space-y-4">
            <div className="inksnow-lacquer-subcard rounded-xl p-4">
              <div className="mb-2.5 font-serif-wuxia font-bold text-[#f2cf82]">
                常用等级快捷设定（自动补齐气功点并回满状态）
              </div>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                {LEVEL_PRESETS.map((lv) => {
                  const active = self.level === lv;
                  return (
                    <button
                      key={lv}
                      type="button"
                      onClick={() => {
                        setCustomLevel(String(lv));
                        sendGm(`/gm level ${lv}`);
                      }}
                      className={`rounded-lg border py-2 font-semibold transition ${
                        active
                          ? 'border-[#f2cf82] bg-[#d9a74a]/22 text-[#fff8ea]'
                          : 'inksnow-lacquer-subcard text-[#dcd1bf] hover:border-[rgba(242,207,130,0.45)]'
                      }`}
                    >
                      Lv.{lv}
                    </button>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = Math.max(
                  1,
                  Math.min(MAX_LEVEL, Math.floor(Number(customLevel) || 1)),
                );
                setCustomLevel(String(parsed));
                sendGm(`/gm level ${parsed}`);
              }}
              className="inksnow-lacquer-subcard flex items-center gap-2.5 rounded-xl p-4"
            >
              <span className="shrink-0 font-semibold text-[#b6aa96]">
                自定义等级 (1–{MAX_LEVEL})
              </span>
              <input
                type="number"
                min={1}
                max={MAX_LEVEL}
                value={customLevel}
                onChange={(e) => setCustomLevel(e.target.value)}
                className="inksnow-input-ink w-28 rounded-lg px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="inksnow-btn-gold rounded-lg px-4 py-1.5 font-bold"
              >
                设定等级
              </button>
            </form>
          </div>
        )}

        {/* 2. 转数 */}
        {tab === 'transfer' && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => sendGm('/gm transfer 0')}
              className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition ${
                self.jobTier === 0
                  ? 'border-[#f2cf82] bg-[#d9a74a]/18 text-[#fff8ea]'
                  : 'inksnow-lacquer-subcard text-[#dcd1bf] hover:border-[rgba(242,207,130,0.45)]'
              }`}
            >
              <div>
                <div className="font-serif-wuxia font-bold text-[#f2cf82]">
                  0 转 · 初入江湖常服
                </div>
                <div className="mt-0.5 text-[11px] text-[#b6aa96]">
                  重置为未分宗无阵营常服（{SECT_CONFIGS[self.sect]?.name}）
                </div>
              </div>
              {self.jobTier === 0 && <SealStamp text="当前" tone="gold" size="sm" />}
            </button>

            <div className="space-y-2">
              {([1, 2, 3, 4, 5] as const).map((tier) => {
                const minLv = [1, 10, 20, 40, 60, 80][tier];
                const isRighteous =
                  self.jobTier === tier && self.faction === 'righteous';
                const isEvil = self.jobTier === tier && self.faction === 'evil';
                return (
                  <div
                    key={tier}
                    className="inksnow-lacquer-subcard flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-2.5"
                  >
                    <div>
                      <div className="font-serif-wuxia font-bold text-[#f4ede0]">
                        {tier} 转宗门形态
                      </div>
                      <div className="text-[11px] text-[#b6aa96]">
                        解锁 Lv.{minLv}+ 对应服装、招式与气功档位
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => sendGm(`/gm transfer ${tier} zheng`)}
                        className={`rounded-lg border px-3 py-1.5 font-semibold transition ${
                          isRighteous
                            ? 'border-[#38bdf8] bg-[#38bdf8]/25 text-[#e0f2fe] shadow-[0_0_10px_rgba(56,189,248,0.28)]'
                            : 'inksnow-btn-azure'
                        }`}
                      >
                        青云正盟
                      </button>
                      <button
                        type="button"
                        onClick={() => sendGm(`/gm transfer ${tier} xie`)}
                        className={`rounded-lg border px-3 py-1.5 font-semibold transition ${
                          isEvil
                            ? 'border-[#f43f5e] bg-[#f43f5e]/28 text-[#ffe4e6] shadow-[0_0_10px_rgba(244,63,94,0.28)]'
                            : 'border-[#e05a47]/45 bg-[#6b2019]/50 text-[#ffd5ce] hover:border-[#f43f5e]'
                        }`}
                      >
                        赤霄豪盟
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 3. 武器 */}
        {tab === 'weapon' && (
          <div className="space-y-3">
            <div className="inksnow-lacquer-subcard flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#b6aa96]">发放品质：</span>
                {RARITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value || 'default'}
                    type="button"
                    onClick={() => setWeaponRarity(opt.value)}
                    className={`rounded-md px-2 py-0.5 text-[11px] transition ${
                      weaponRarity === opt.value
                        ? 'bg-[#d9a74a] font-bold text-[#141a1d]'
                        : 'bg-[#ebe0c7] text-[#3b2f21] hover:bg-[#e1d2b2]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowAllSects((v) => !v)}
                className="rounded-md border border-[rgba(216,178,108,0.25)] px-2 py-0.5 text-[11px] text-[#dcd1bf] hover:border-[#f2cf82]"
              >
                {showAllSects
                  ? '显示全门派兵器'
                  : `仅看本门派 (${SECT_CONFIGS[self.sect]?.weaponLabel ?? '兵器'})`}
              </button>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {weaponList.map((tpl) => {
                const iconUrl = getItemIconUrl(tpl.id, self.faction);
                const isEquipped = self.equipped.weapon?.itemId === tpl.id;
                const rarityArg = weaponRarity ? ` ${weaponRarity}` : '';
                return (
                  <div
                    key={tpl.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 transition ${
                      isEquipped
                        ? 'border-[#f2cf82] bg-[#d9a74a]/14 shadow-[0_0_12px_rgba(217,167,74,0.18)]'
                        : 'inksnow-lacquer-subcard'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {iconUrl ? (
                        <img
                          src={iconUrl}
                          alt=""
                          className="h-8 w-8 shrink-0 rounded border border-[rgba(107,82,52,0.32)] bg-[#efe4cb] p-0.5 object-contain"
                        />
                      ) : (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-[rgba(107,82,52,0.28)] bg-[#efe4cb] text-[10px] text-[#6d5c46]">
                          兵
                        </div>
                      )}
                      <div className="min-w-0">
                        <div
                          className="truncate font-semibold"
                          style={{ color: PAPER_RARITY_COLORS[tpl.rarity] }}
                        >
                          {getItemDisplayName(tpl, self.faction)}
                        </div>
                        <div className="text-[10px] text-[#b6aa96]">
                          Lv.{tpl.levelReq} · 攻 {tpl.atkMin}–{tpl.atkMax}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col gap-1">
                      <button
                        type="button"
                        onClick={() => sendGm(`/gm equip ${tpl.id}${rarityArg}`)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                          isEquipped
                            ? 'bg-[#d9a74a] text-[#141a1d]'
                            : 'inksnow-btn-azure'
                        }`}
                      >
                        {isEquipped ? '已装备' : '立即装备'}
                      </button>
                      <button
                        type="button"
                        onClick={() => sendGm(`/gm item ${tpl.id} 1${rarityArg}`)}
                        className="inksnow-btn-ink rounded-md px-2.5 py-0.5 text-[10px] text-[#b6aa96]"
                      >
                        发至背包
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 4. 披风 */}
        {tab === 'cloak' && (
          <div className="space-y-3">
            <div className="inksnow-lacquer-subcard flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#dcd1bf]">
                <span>
                  当前披风：
                  <strong className="ml-1 text-[#f2cf82]">
                    {self.equipped.cloak
                      ? getItemDisplayName(
                          ITEM_TEMPLATES[self.equipped.cloak.itemId] ?? {
                            id: self.equipped.cloak.itemId,
                            name: self.equipped.cloak.itemId,
                          },
                          self.faction,
                        )
                      : '未穿戴'}
                  </strong>
                </span>
                <span className="text-[#6f675a]">·</span>
                <span className="text-[#b6aa96]">
                  染色：{CLOAK_DYE_PALETTE[self.cloakDye]?.label ?? '素雪本色'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {self.cloakDye !== 'default' && (
                  <button
                    type="button"
                    onClick={() => zoneClient.sendDyeCloak('default')}
                    className="inksnow-btn-ink rounded-md px-2.5 py-1 text-[11px] font-semibold text-[#f2cf82]"
                  >
                    恢复本色
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => zoneClient.sendSetHideCloak(!self.hideCloak)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                    self.hideCloak ? 'inksnow-btn-ink text-[#d6cbb7]' : 'inksnow-btn-azure'
                  }`}
                >
                  {self.hideCloak ? '已隐藏 · 点击显示' : '显示中 · 点击隐藏'}
                </button>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {cloakList.map((tpl) => {
                const iconUrl = getItemIconUrl(tpl.id, self.faction);
                const isEquipped = self.equipped.cloak?.itemId === tpl.id;
                const statSummary = [
                  tpl.hpBonus ? `气血+${tpl.hpBonus}` : '',
                  tpl.moveSpeedPct ? `移速+${tpl.moveSpeedPct}%` : '',
                  tpl.damageReductionPct ? `减伤+${tpl.damageReductionPct}%` : '',
                  tpl.dodgeBonus ? `闪避+${tpl.dodgeBonus}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <div
                    key={tpl.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 transition ${
                      isEquipped
                        ? 'border-[#f2cf82] bg-[#d9a74a]/14 shadow-[0_0_12px_rgba(217,167,74,0.18)]'
                        : 'inksnow-lacquer-subcard'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {iconUrl ? (
                        <img
                          src={iconUrl}
                          alt=""
                          className="h-9 w-9 shrink-0 rounded border border-[rgba(107,82,52,0.32)] bg-[#efe4cb] p-0.5 object-contain"
                        />
                      ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-[rgba(107,82,52,0.28)] bg-[#efe4cb] text-[10px] text-[#6d5c46]">
                          披
                        </div>
                      )}
                      <div className="min-w-0">
                        <div
                          className="truncate font-semibold"
                          style={{ color: PAPER_RARITY_COLORS[tpl.rarity] }}
                        >
                          {getItemDisplayName(tpl, self.faction)}
                        </div>
                        <div className="truncate text-[10px] text-[#b6aa96]">
                          Lv.{tpl.levelReq}
                          {statSummary ? ` · ${statSummary}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col gap-1">
                      <button
                        type="button"
                        onClick={() => sendGm(`/gm equip ${tpl.id}`)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                          isEquipped
                            ? 'bg-[#d9a74a] text-[#141a1d]'
                            : 'inksnow-btn-azure'
                        }`}
                      >
                        {isEquipped ? '已装备' : '立即装备'}
                      </button>
                      <button
                        type="button"
                        onClick={() => sendGm(`/gm item ${tpl.id} 1`)}
                        className="inksnow-btn-ink rounded-md px-2.5 py-0.5 text-[10px] text-[#b6aa96]"
                      >
                        发至背包
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 5. 金币 */}
        {tab === 'gold' && (
          <div className="space-y-4">
            <div className="inksnow-lacquer-subcard flex items-center justify-between rounded-xl px-4 py-3.5">
              <div>
                <div className="text-[11px] text-[#b6aa96]">当前持有碎银</div>
                <div className="mt-0.5 font-serif-wuxia text-xl font-bold text-[#f2cf82]">
                  {self.gold.toLocaleString()} 两
                </div>
              </div>
              <SealStamp text="银两" tone="gold" size="sm" />
            </div>

            <div className="inksnow-lacquer-subcard rounded-xl p-4">
              <div className="mb-2.5 font-serif-wuxia font-bold text-[#f2cf82]">
                快捷增减碎银
              </div>
              <div className="grid grid-cols-3 gap-2">
                {GOLD_DELTAS.map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    onClick={() => sendGm(`/gm gold ${delta}`)}
                    className={`rounded-lg border py-2 font-semibold transition ${
                      delta < 0
                        ? 'border-[#e05a47]/45 bg-[#6b2019]/40 text-[#ffb4a9] hover:border-[#e05a47]'
                        : 'inksnow-lacquer-subcard text-[#f6dfad] hover:border-[#f2cf82]'
                    }`}
                  >
                    {delta > 0 ? `+${delta.toLocaleString()}` : delta.toLocaleString()} 两
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = Math.floor(Number(customGold) || 0);
                if (!Number.isFinite(parsed) || parsed === 0) return;
                sendGm(`/gm gold ${parsed}`);
              }}
              className="inksnow-lacquer-subcard flex items-center gap-2.5 rounded-xl p-4"
            >
              <span className="shrink-0 font-semibold text-[#b6aa96]">自定义数额</span>
              <input
                type="number"
                value={customGold}
                onChange={(e) => setCustomGold(e.target.value)}
                placeholder="支持正负数"
                className="inksnow-input-ink w-36 rounded-lg px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="inksnow-btn-gold rounded-lg px-4 py-1.5 font-bold"
              >
                执行变更
              </button>
            </form>
          </div>
        )}

        {/* 5. 强化等级 */}
        {tab === 'enhance' && (
          <div className="space-y-4">
            <div className="inksnow-lacquer-subcard space-y-2.5 rounded-xl p-4">
              <div className="font-serif-wuxia font-bold text-[#f2cf82]">
                选择要调节强化等级的已穿戴部位
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {ENHANCE_SLOTS.map(({ slot, label }) => {
                  const eq = self.equipped[slot];
                  const tpl = eq ? ITEM_TEMPLATES[eq.itemId] : null;
                  const iconUrl = eq ? getItemIconUrl(eq.itemId, self.faction) : null;
                  const active = enhanceSlot === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setEnhanceSlot(slot)}
                      className={`rounded-xl border p-2 text-left transition ${
                        active
                          ? 'border-[#f2cf82] bg-[#d9a74a]/18'
                          : 'inksnow-lacquer-subcard hover:border-[rgba(242,207,130,0.45)]'
                      }`}
                    >
                      <div className="text-[10px] text-[#b6aa96]">{label}</div>
                      {eq && tpl ? (
                        <div className="mt-1 flex items-center gap-1.5">
                          {iconUrl && (
                            <img
                              src={iconUrl}
                              alt=""
                              className="h-5 w-5 shrink-0 object-contain"
                            />
                          )}
                          <span className="truncate font-semibold text-[#f4ede0]">
                            +{eq.enhanceLevel} {getItemDisplayName(tpl, self.faction)}
                          </span>
                        </div>
                      ) : (
                        <div className="mt-1 text-[#6f675a]">未装备</div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {selectedEnhanceEq && selectedEnhanceTpl ? (
              <div className="inksnow-lacquer-subcard rounded-xl p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="font-serif-wuxia font-bold text-[#f4ede0]">
                    当前：{getItemDisplayName(selectedEnhanceTpl, self.faction)} (+{selectedEnhanceEq.enhanceLevel})
                  </span>
                  <span className="text-[11px] text-[#9de1f5]">
                    {
                      getEnhanceVfxSpec(
                        selectedEnhanceEq.enhanceLevel,
                        self.faction,
                      ).label
                    }
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {Array.from(
                    { length: MAX_ENHANCE_LEVEL + 1 },
                    (_, lvl) => lvl,
                  ).map((lvl) => {
                    const active = selectedEnhanceEq.enhanceLevel === lvl;
                    const spec = getEnhanceVfxSpec(lvl, self.faction);
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => sendGm(`/gm enhance ${enhanceSlot} ${lvl}`)}
                        className={`rounded-lg border px-2 py-2 text-center transition ${
                          active
                            ? 'border-[#f2cf82] bg-[#d9a74a]/22 text-[#fff8ea] shadow-[0_0_10px_rgba(217,167,74,0.24)]'
                            : 'inksnow-lacquer-subcard text-[#dcd1bf] hover:border-[rgba(242,207,130,0.45)]'
                        }`}
                      >
                        <div className="font-bold">+{lvl}</div>
                        <div
                          className="truncate text-[10px]"
                          style={{
                            color: lvl > 0 ? spec.primaryHex : '#948977',
                          }}
                        >
                          {lvl === 0 ? '无流光' : spec.label}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="inksnow-lacquer-subcard rounded-xl border-dashed p-6 text-center text-[#948977]">
                当前部位尚未穿戴装备，请先在「武器」页签装备武器或在行囊穿戴该部位后再调节强化等级。
              </div>
            )}
          </div>
        )}
      </div>
    </ModalFrame>
  );
}
