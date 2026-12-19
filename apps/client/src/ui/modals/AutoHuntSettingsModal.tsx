import {
  ITEM_TEMPLATES,
  createDefaultAutoSettings,
  resolveAutoPotionItemId,
  type AutoEquipAction,
  type AutoLootMinRarity,
  type AutoOutOfSupplyAction,
  type AutoPotionTierChoice,
  type AutoSettings,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';

const POTION_TIER_OPTIONS: ReadonlyArray<{ value: AutoPotionTierChoice; label: string }> = [
  { value: 'auto', label: '自动推荐' },
  { value: 'small', label: '小' },
  { value: 'mid', label: '中' },
  { value: 'large', label: '大' },
  { value: 'xlarge', label: '特大' },
  { value: 'supreme', label: '极品' },
];

const EQUIP_POLICY_ROWS: ReadonlyArray<{
  key: 'common' | 'uncommon' | 'rare';
  label: string;
  tagColor: string;
}> = [
  { key: 'common', label: '普通装备（白）', tagColor: 'text-[#52493f]' },
  { key: 'uncommon', label: '优秀装备（绿）', tagColor: 'text-[#216944]' },
  { key: 'rare', label: '精良装备（蓝）', tagColor: 'text-[#1c5e8a]' },
];

const EQUIP_ACTIONS: ReadonlyArray<{ value: AutoEquipAction; label: string; activeCls: string }> = [
  { value: 'keep', label: '保留', activeCls: 'inksnow-btn-jade' },
  { value: 'salvage', label: '分解', activeCls: 'inksnow-btn-gold' },
  { value: 'sell', label: '卖出', activeCls: 'bg-[#9d372a] text-[#fff8ee] border-[#6b2017]' },
];

const LOOT_RARITY_OPTIONS: ReadonlyArray<{ value: AutoLootMinRarity; label: string }> = [
  { value: 'all', label: '全部拾取' },
  { value: 'uncommon', label: '优秀及以上' },
  { value: 'rare', label: '精良及以上' },
];

const OUT_OF_SUPPLY_OPTIONS: ReadonlyArray<{
  value: AutoOutOfSupplyAction;
  label: string;
  desc: string;
}> = [
  { value: 'stop', label: '停止挂机', desc: '安全停手并提示' },
  { value: 'recall', label: '读条回城', desc: '停手并 5 秒回城' },
  { value: 'none', label: '继续挂机', desc: '保持当前状态' },
];

function SwitchRow({
  label,
  hint,
  checked,
  onToggle,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onToggle: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onToggle(!checked)}
      className="flex w-full items-center justify-between gap-2 rounded-lg border border-[rgba(107,82,52,0.22)] bg-[rgba(255,250,236,0.72)] px-2.5 py-2 text-left transition hover:bg-[rgba(255,250,236,0.95)]"
    >
      <div className="min-w-0">
        <div className="text-xs font-bold text-[#2b2016]">{label}</div>
        {hint && <div className="mt-0.5 text-[10.5px] leading-snug text-[#665541]">{hint}</div>}
      </div>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition ${
          checked
            ? 'border-[#255d49] bg-[#367a62]'
            : 'border-[#8f7c64] bg-[#c7baa6]'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[#fffaf0] shadow transition ${
            checked ? 'translate-x-[17px]' : 'translate-x-[2px]'
          }`}
        />
      </span>
    </button>
  );
}

/**
 * 方案 B 宣纸风「一键挂机设置」面板：
 * 三栏覆盖：补给买药 / 拾取与清包（即时分解卖出） / 战斗与安全策略，修改实时下发并持久落盘。
 */
export function AutoHuntSettingsModal() {
  const self = useHudStore((s) => s.self);
  const setActiveModal = useHudStore((s) => s.setActiveModal);

  if (!self) return null;
  const cfg = self.autoSettings;

  const update = (patch: Partial<AutoSettings>) => {
    zoneClient.sendUpdateAutoSettings(patch);
  };

  const resolvedHpId = resolveAutoPotionItemId('hp', cfg.autoBuyHpTier, self.level);
  const resolvedMpId = resolveAutoPotionItemId('mp', cfg.autoBuyMpTier, self.level);
  const resolvedHpTpl = ITEM_TEMPLATES[resolvedHpId];
  const resolvedMpTpl = ITEM_TEMPLATES[resolvedMpId];

  const handleReset = () => {
    const def = createDefaultAutoSettings();
    update({
      ...def,
      autoHunt: cfg.autoHunt,
    });
  };

  return (
    <ModalFrame
      title="一键挂机与自动补给"
      subtitle="配置随角色自动保存并跨图生效；重登时挂机开关自动复位以防意外受击"
      sealText="挂机"
      sealTone="jade"
      maxWidthClass="max-w-5xl"
      heightClass="h-[min(660px,90vh)]"
      closeLabel="关闭"
      onClose={() => setActiveModal(null)}
    >
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-4 lg:grid-cols-3">
        {/* ① 补给买药 */}
        <section className="flex flex-col gap-2.5 rounded-xl border border-[rgba(107,82,52,0.28)] bg-[rgba(248,240,222,0.72)] p-3.5">
          <div className="flex items-center justify-between border-b border-[rgba(107,82,52,0.2)] pb-1.5">
            <h4 className="font-serif-wuxia text-sm font-bold text-[#2b2016]">补给与买药</h4>
            <SealStamp text="原价代购" tone="gold" size="sm" />
          </div>

          <div className="rounded-lg border border-[rgba(107,82,52,0.18)] bg-[rgba(255,250,236,0.75)] p-2.5">
            <div className="flex items-center justify-between text-xs font-bold text-[#3a2c1d]">
              <span>气血低于此值自动吃红药</span>
              <span className="text-[#a82d20] tabular-nums">{cfg.autoPotionHpPct}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={90}
              step={5}
              value={cfg.autoPotionHpPct}
              onChange={(e) => update({ autoPotionHpPct: Number(e.target.value) })}
              className="mt-1.5 w-full accent-[#b83324]"
            />
            <div className="mt-2.5 flex items-center justify-between text-xs font-bold text-[#3a2c1d]">
              <span>内力低于此值自动吃蓝药</span>
              <span className="text-[#1d637f] tabular-nums">{cfg.autoPotionMpPct}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={90}
              step={5}
              value={cfg.autoPotionMpPct}
              onChange={(e) => update({ autoPotionMpPct: Number(e.target.value) })}
              className="mt-1.5 w-full accent-[#2f7f9e]"
            />
          </div>

          {/* 随身远程买红药 */}
          <div className="space-y-1.5 rounded-lg border border-[rgba(168,45,32,0.2)] bg-[rgba(255,248,242,0.72)] p-2.5">
            <SwitchRow
              label="自动购买气血药"
              hint={
                resolvedHpTpl
                  ? `当前：${resolvedHpTpl.name}（${resolvedHpTpl.buyPrice} 两/瓶）`
                  : '按商店原价扣除碎银'
              }
              checked={cfg.autoBuyHpPotion}
              onToggle={(v) => update({ autoBuyHpPotion: v })}
            />
            {cfg.autoBuyHpPotion && (
              <div className="space-y-1.5 pt-1 text-[11px] text-[#453526]">
                <div className="flex flex-wrap gap-1">
                  {POTION_TIER_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => update({ autoBuyHpTier: opt.value })}
                      className={`rounded border px-1.5 py-0.5 font-semibold transition ${
                        cfg.autoBuyHpTier === opt.value
                          ? 'inksnow-btn-jade border-[#255d49]'
                          : 'inksnow-paper-btn border-[#a58a66] text-[#4a3b2a]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1">
                    低于
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={cfg.autoBuyHpMinQty}
                      onChange={(e) => update({ autoBuyHpMinQty: Number(e.target.value) })}
                      className="w-12 rounded border border-[#9d815c] bg-[#fffaf0] px-1 py-0.5 text-center font-bold tabular-nums"
                    />
                  </label>
                  <label className="flex items-center gap-1">
                    补至
                    <input
                      type="number"
                      min={10}
                      max={99}
                      value={cfg.autoBuyHpTargetQty}
                      onChange={(e) => update({ autoBuyHpTargetQty: Number(e.target.value) })}
                      className="w-12 rounded border border-[#9d815c] bg-[#fffaf0] px-1 py-0.5 text-center font-bold tabular-nums"
                    />
                    瓶
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* 随身远程买蓝药 */}
          <div className="space-y-1.5 rounded-lg border border-[rgba(29,99,127,0.2)] bg-[rgba(242,249,252,0.72)] p-2.5">
            <SwitchRow
              label="自动购买内力药"
              hint={
                resolvedMpTpl
                  ? `当前：${resolvedMpTpl.name}（${resolvedMpTpl.buyPrice} 两/瓶）`
                  : '按商店原价扣除碎银'
              }
              checked={cfg.autoBuyMpPotion}
              onToggle={(v) => update({ autoBuyMpPotion: v })}
            />
            {cfg.autoBuyMpPotion && (
              <div className="space-y-1.5 pt-1 text-[11px] text-[#453526]">
                <div className="flex flex-wrap gap-1">
                  {POTION_TIER_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => update({ autoBuyMpTier: opt.value })}
                      className={`rounded border px-1.5 py-0.5 font-semibold transition ${
                        cfg.autoBuyMpTier === opt.value
                          ? 'inksnow-btn-jade border-[#255d49]'
                          : 'inksnow-paper-btn border-[#a58a66] text-[#4a3b2a]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1">
                    低于
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={cfg.autoBuyMpMinQty}
                      onChange={(e) => update({ autoBuyMpMinQty: Number(e.target.value) })}
                      className="w-12 rounded border border-[#9d815c] bg-[#fffaf0] px-1 py-0.5 text-center font-bold tabular-nums"
                    />
                  </label>
                  <label className="flex items-center gap-1">
                    补至
                    <input
                      type="number"
                      min={10}
                      max={99}
                      value={cfg.autoBuyMpTargetQty}
                      onChange={(e) => update({ autoBuyMpTargetQty: Number(e.target.value) })}
                      className="w-12 rounded border border-[#9d815c] bg-[#fffaf0] px-1 py-0.5 text-center font-bold tabular-nums"
                    />
                    瓶
                  </label>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ② 拾取与清包（拾取入包时即时处理） */}
        <section className="flex flex-col gap-2.5 rounded-xl border border-[rgba(107,82,52,0.28)] bg-[rgba(248,240,222,0.72)] p-3.5">
          <div className="flex items-center justify-between border-b border-[rgba(107,82,52,0.2)] pb-1.5">
            <h4 className="font-serif-wuxia text-sm font-bold text-[#2b2016]">拾取与即时清包</h4>
            <SealStamp text="拾取触发" tone="jade" size="sm" />
          </div>

          <SwitchRow
            label="挂机自动拾取"
            hint="任务收集物、强化材料与药水始终优先拾取"
            checked={cfg.autoLootEnabled}
            onToggle={(v) => update({ autoLootEnabled: v })}
          />

          {cfg.autoLootEnabled && (
            <div className="rounded-lg border border-[rgba(107,82,52,0.18)] bg-[rgba(255,250,236,0.72)] p-2">
              <div className="mb-1.5 text-[11px] font-bold text-[#4a3b2a]">装备拾取品质过滤</div>
              <div className="grid grid-cols-3 gap-1">
                {LOOT_RARITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => update({ autoLootMinRarity: opt.value })}
                    className={`rounded border py-1 text-[11px] font-bold transition ${
                      cfg.autoLootMinRarity === opt.value
                        ? 'inksnow-btn-jade border-[#255d49]'
                        : 'inksnow-paper-btn border-[#a58a66] text-[#4a3b2a]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5 rounded-lg border border-[rgba(107,82,52,0.18)] bg-[rgba(255,250,236,0.75)] p-2.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#3a2c1d]">
              <span>新拾取装备即时处理</span>
              <span className="text-[10px] font-normal text-[#7a6448]">史诗 / 绝世强制保留</span>
            </div>
            {EQUIP_POLICY_ROWS.map((row) => (
              <div key={row.key} className="flex items-center justify-between gap-2 pt-1">
                <span className={`text-[11.5px] font-bold ${row.tagColor}`}>{row.label}</span>
                <div className="flex gap-1">
                  {EQUIP_ACTIONS.map((act) => {
                    const active = cfg.autoEquipPolicy[row.key] === act.value;
                    return (
                      <button
                        key={act.value}
                        type="button"
                        onClick={() =>
                          update({
                            autoEquipPolicy: {
                              ...cfg.autoEquipPolicy,
                              [row.key]: act.value,
                            },
                          })
                        }
                        className={`rounded border px-2 py-0.5 text-[11px] font-bold transition ${
                          active
                            ? act.activeCls
                            : 'inksnow-paper-btn border-[#b09673] text-[#4f4030]'
                        }`}
                      >
                        {act.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <SwitchRow
            label="仅处理非本门派装备"
            hint="保护本门派与本护甲系别装备不被误拆误卖"
            checked={cfg.autoProcessOtherSectOnly}
            onToggle={(v) => update({ autoProcessOtherSectOnly: v })}
          />

          <SwitchRow
            label="自动卖出普通战利品杂物"
            hint="仅卖白品战利品，自动跳过当前任务所需材料"
            checked={cfg.autoSellJunk}
            onToggle={(v) => update({ autoSellJunk: v })}
          />

          <div className="mt-auto rounded-lg border border-[rgba(40,98,76,0.28)] bg-[rgba(232,245,239,0.85)] px-2.5 py-2 text-[10.5px] font-medium leading-relaxed text-[#1e5440]">
            安全保护：已穿戴、已锁定、已强化(+1及以上)、含绝世词缀的装备绝不会自动分解或卖出。
          </div>
        </section>

        {/* ③ 战斗与安全 */}
        <section className="flex flex-col gap-2.5 rounded-xl border border-[rgba(107,82,52,0.28)] bg-[rgba(248,240,222,0.72)] p-3.5">
          <div className="flex items-center justify-between border-b border-[rgba(107,82,52,0.2)] pb-1.5">
            <h4 className="font-serif-wuxia text-sm font-bold text-[#2b2016]">战斗与安全</h4>
            <SealStamp text="巡狩" tone="vermilion" size="sm" />
          </div>

          <div className="rounded-lg border border-[rgba(107,82,52,0.18)] bg-[rgba(255,250,236,0.75)] p-2.5">
            <div className="mb-1.5 text-xs font-bold text-[#3a2c1d]">挂机巡逻范围</div>
            <div className="grid grid-cols-3 gap-1.5">
              {([20, 35, 50] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => update({ autoHuntRadius: r })}
                  className={`rounded-lg border py-1.5 text-xs font-bold transition ${
                    cfg.autoHuntRadius === r
                      ? 'inksnow-btn-jade border-[#255d49]'
                      : 'inksnow-paper-btn border-[#a58a66] text-[#4a3b2a]'
                  }`}
                >
                  {r}m
                </button>
              ))}
            </div>
          </div>

          <SwitchRow
            label="自动施放动作条武功"
            hint="按 1–5 快捷槽顺序自动施展已解锁绝学"
            checked={cfg.autoUseSkills}
            onToggle={(v) => update({ autoUseSkills: v })}
          />

          {cfg.autoUseSkills && (
            <div className="rounded-lg border border-[rgba(107,82,52,0.18)] bg-[rgba(255,250,236,0.75)] p-2.5">
              <div className="flex items-center justify-between text-xs font-bold text-[#3a2c1d]">
                <span>省蓝切普攻阈值</span>
                <span className="text-[#1d637f] tabular-nums">{cfg.autoSkillMinMpPct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={80}
                step={5}
                value={cfg.autoSkillMinMpPct}
                onChange={(e) => update({ autoSkillMinMpPct: Number(e.target.value) })}
                className="mt-1.5 w-full accent-[#2f7f9e]"
              />
              <div className="mt-1 text-[10.5px] text-[#665541]">
                内力低于此比例时暂改普攻输出，避免空蓝罚站
              </div>
            </div>
          )}

          <div className="rounded-lg border border-[rgba(107,82,52,0.18)] bg-[rgba(255,250,236,0.75)] p-2.5">
            <div className="mb-1.5 text-xs font-bold text-[#3a2c1d]">补给耗尽保护</div>
            <div className="flex flex-col gap-1.5">
              {OUT_OF_SUPPLY_OPTIONS.map((opt) => {
                const active = cfg.autoOutOfSupplyAction === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => update({ autoOutOfSupplyAction: opt.value })}
                    className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left transition ${
                      active
                        ? 'border-[#255d49] bg-[#e2f2eb] text-[#1a4a39]'
                        : 'border-[rgba(107,82,52,0.22)] bg-[#fffaf0] text-[#4a3b2a] hover:bg-[#f8efe0]'
                    }`}
                  >
                    <span className="text-xs font-bold">{opt.label}</span>
                    <span className="text-[10.5px] opacity-80">{opt.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-auto text-[10.5px] leading-relaxed text-[#6b5a45]">
            提示：挂机自动避开高出自身超过 5 级的危险怪物；手动移动或摆摊时会自动停止。
          </div>
        </section>
      </div>

      {/* 底部操作栏 */}
      <div className="flex items-center justify-between border-t border-[rgba(107,82,52,0.22)] bg-[rgba(241,231,210,0.72)] px-4 py-2.5">
        <button
          type="button"
          onClick={handleReset}
          className="inksnow-paper-btn rounded-lg border border-[#96774d] px-3 py-1.5 text-xs font-bold text-[#4c3c29]"
        >
          恢复默认
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              update({
                autoHunt: !cfg.autoHunt,
              })
            }
            className={`rounded-lg px-4 py-1.5 text-xs font-bold ${
              cfg.autoHunt ? 'inksnow-btn-gold' : 'inksnow-btn-jade'
            }`}
          >
            {cfg.autoHunt ? '停止挂机' : '立即开启挂机'}
          </button>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="inksnow-paper-btn rounded-lg border border-[#96774d] px-4 py-1.5 text-xs font-bold text-[#3f3122]"
          >
            完成
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}
