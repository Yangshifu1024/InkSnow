import {
  ALL_CLOAK_DYES,
  CLOAK_DYE_PALETTE,
  ITEM_TEMPLATES,
  QUEST_DEFS,
  QUEST_ORDER,
  WORLD_NPCS,
  getNpcShopItems,
  type PlayerSelfSnapshot,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame } from '../components/WuxiaChrome.js';
import { NpcShopPanel } from './NpcShopPanel.js';

function isQuestTurnInAtNpc(questNpcId: string, actualNpcId: string): boolean {
  if (questNpcId === actualNpcId) return true;
  if (
    questNpcId === 'gu_qingchuan' &&
    (actualNpcId === 'gu_qingchuan' || actualNpcId === 'lie_qianshan')
  ) {
    return true;
  }
  return false;
}

function isQuestReadyClient(self: PlayerSelfSnapshot, questId: string): boolean {
  const def = QUEST_DEFS[questId];
  const p = self.quests.find((q) => q.questId === questId);
  if (!def || !p || p.status !== 'active') return false;
  return def.objectives.every((obj, idx) => {
    if (obj.type === 'faction') return self.faction !== 'none';
    if (obj.type === 'collect') {
      const count = self.inventory
        .filter((i) => i.itemId === obj.targetId)
        .reduce((s, i) => s + i.quantity, 0);
      return count >= obj.required;
    }
    return (p.counts[idx] ?? 0) >= obj.required;
  });
}

export function NpcModal() {
  const { self, npcDialogue, setNpcDialogue, setActiveModal } = useHudStore();
  if (!self || !npcDialogue) return null;

  const npc = WORLD_NPCS[npcDialogue.npcId];
  const shopItems = getNpcShopItems(npcDialogue.npcId, self.sect);
  const isShopNpc = shopItems.length > 0;
  const isDyeNpc = npcDialogue.services.includes('dye');
  const hasQuickServices =
    npcDialogue.services.includes('heal') ||
    npcDialogue.services.includes('forge') ||
    npcDialogue.services.includes('teleport');
  const showTransferCard = Boolean(
    npc?.services.includes('transfer') && self.level >= 10 && self.faction === 'none',
  );

  const turnInQuests = QUEST_ORDER.map((qId) => QUEST_DEFS[qId]).filter(
    (q) =>
      q &&
      isQuestTurnInAtNpc(q.turnInNpcId, npcDialogue.npcId) &&
      self.quests.some((p) => p.questId === q.id && p.status === 'active'),
  );

  const availableQuests = QUEST_ORDER.map((qId) => QUEST_DEFS[qId]).filter((q) => {
    if (!q || !isQuestTurnInAtNpc(q.giverNpcId, npcDialogue.npcId)) return false;
    if (self.level < q.minLevel) return false;
    if (q.requiredJobTier !== undefined) {
      if (q.category === 'transfer' && self.jobTier !== q.requiredJobTier) return false;
      if (q.category !== 'transfer' && self.jobTier < q.requiredJobTier) return false;
    }
    const existing = self.quests.find((p) => p.questId === q.id);
    if (existing?.status === 'active') return false;
    if (existing?.status === 'completed' && !q.repeatable) return false;
    if (q.prereqQuestId) {
      const pre = self.quests.find((p) => p.questId === q.prereqQuestId);
      if (!pre || (pre.status !== 'completed' && pre.completedCount <= 0)) return false;
    }
    return true;
  });

  const hasTopSections =
    hasQuickServices ||
    showTransferCard ||
    isDyeNpc ||
    turnInQuests.length > 0 ||
    availableQuests.length > 0;

  const topSections = hasTopSections ? (
    <>
      {/* 快捷服务功能按钮 */}
      {hasQuickServices && (
        <div className="flex flex-wrap gap-2">
          {npcDialogue.services.includes('heal') && (
            <button
              type="button"
              onClick={() => zoneClient.sendHealAtNpc(npcDialogue.npcId)}
              className="inksnow-btn-jade rounded-xl px-4 py-2 font-semibold"
            >
              免费喝茶疗伤（气血/内力全满）
            </button>
          )}
          {npcDialogue.services.includes('forge') && (
            <button
              type="button"
              onClick={() => setActiveModal('forge')}
              className="inksnow-btn-gold rounded-xl px-4 py-2 font-bold"
            >
              打开百炼坊淬锋台
            </button>
          )}
          {npcDialogue.services.includes('teleport') && (
            <button
              type="button"
              onClick={() => setActiveModal('map')}
              className="inksnow-btn-azure rounded-xl px-4 py-2 font-semibold"
            >
              驿站传送前往其他地图
            </button>
          )}
        </div>
      )}

        {/* Lv.10 一转阵营择定 */}
        {npc?.services.includes('transfer') &&
          self.level >= 10 &&
          self.faction === 'none' && (
            <div className="rounded-xl border border-[#2f7f9e]/45 bg-[#e6f1f6] p-4">
              <div className="font-serif-wuxia text-sm font-bold text-[#9de1f5]">
                Lv.10 一转分宗 · 择定正邪阵营（永久绑定战袍风格与技能光效）
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => zoneClient.sendChooseFaction('righteous')}
                  className="inksnow-btn-azure rounded-xl px-4 py-2 font-semibold"
                >
                  加入「青云正盟」（晴雪银蓝刀光）
                </button>
                <button
                  type="button"
                  onClick={() => zoneClient.sendChooseFaction('evil')}
                  className="inksnow-btn-vermilion rounded-xl px-4 py-2 font-semibold"
                >
                  加入「赤霄豪盟」（赤霄墨焰红光）
                </button>
              </div>
            </div>
          )}

        {/* 披风染坊 11 色双盟色板 */}
        {isDyeNpc && (
          <div className="inksnow-lacquer-subcard space-y-3 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-serif-wuxia font-bold text-[#f6dfad]">
                  苏锦娘 · 披风染坊（11 色双盟色板）
                </div>
                <div className="mt-0.5 text-[11px] text-[#b6aa96]">
                  穿戴「侠客披风」后实时呈现于角色背部，右键走动即可查看八向切面与飘动效果
                </div>
              </div>
              <button
                type="button"
                onClick={() => zoneClient.sendSetHideCloak(!self.hideCloak)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                  self.hideCloak ? 'inksnow-btn-ink text-[#d6cbb7]' : 'inksnow-btn-azure'
                }`}
              >
                {self.hideCloak ? '显示披风' : '隐藏披风'}
              </button>
            </div>

            {!self.equipped.cloak && (
              <div className="rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                当前尚未穿戴「侠客披风」，染色方案将预先保存；完成一转任务、在桃溪行商花小满处购买或通过 GM 面板装备披风后即可实时显现。
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {ALL_CLOAK_DYES.map((dye) => {
                const spec = CLOAK_DYE_PALETTE[dye];
                const locked =
                  spec.faction !== 'any' && spec.faction !== self.faction;
                const active = self.cloakDye === dye;
                const factionTag =
                  spec.faction === 'righteous'
                    ? '青云'
                    : spec.faction === 'evil'
                      ? '赤霄'
                      : '全盟';
                return (
                  <button
                    key={dye}
                    type="button"
                    disabled={locked}
                    onClick={() => zoneClient.sendDyeCloak(dye)}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                      active
                        ? 'border-[#f2cf82] bg-[#d9a74a]/18 text-[#fff8ea]'
                        : locked
                          ? 'border-[rgba(107,82,52,0.2)] bg-[#ebe2cd]/75 text-[#6d6150] opacity-65'
                          : 'inksnow-lacquer-subcard text-[#dcd1bf] hover:border-[rgba(242,207,130,0.45)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/40"
                        style={{ backgroundColor: spec.hex }}
                      />
                      <span className="truncate font-semibold">{spec.label}</span>
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] ${
                        spec.faction === 'righteous'
                          ? 'bg-[#38bdf8]/15 text-[#7dd3fc]'
                          : spec.faction === 'evil'
                            ? 'bg-[#ef4444]/15 text-[#fca5a5]'
                            : 'bg-[#94a3b8]/15 text-[#cbd5e1]'
                      }`}
                    >
                      {factionTag}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 可交付任务 */}
        {turnInQuests.length > 0 && (
          <div className="space-y-2">
            <div className="font-serif-wuxia font-bold text-[#f2cf82]">
              进行中 / 可交付任务
            </div>
            {turnInQuests.map((q) => {
              const ready = isQuestReadyClient(self, q.id);
              const p = self.quests.find((x) => x.questId === q.id);
              return (
                <div
                  key={q.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#b8842d]/50 bg-[#f6e8c5] p-3.5"
                >
                  <div>
                    <div className="flex items-center gap-1.5 font-bold text-[#f6dfad]">
                      <img
                        src="./assets/iso/effects/quest_done_icon.png"
                        alt=""
                        className="h-4 w-4 shrink-0 object-contain"
                      />
                      <span>
                        [{q.code}] {q.title}
                      </span>
                    </div>
                    <div className="mt-1 text-[#dcd1bf]">
                      {q.objectives.map((o, idx) => {
                        const liveCount =
                          o.type === 'collect'
                            ? Math.min(
                                o.required,
                                self.inventory
                                  .filter((i) => i.itemId === o.targetId)
                                  .reduce((s, i) => s + i.quantity, 0),
                              )
                            : o.type === 'faction'
                              ? self.faction !== 'none'
                                ? 1
                                : 0
                              : p?.counts[idx] ?? 0;
                        return (
                          <span key={idx} className="mr-3">
                            {o.label} ({liveCount}/{o.required})
                          </span>
                        );
                      })}
                    </div>
                    <div className="mt-1 text-[11px] text-[#f2cf82]">
                      奖励：{q.rewardExp} 经验 · {q.rewardGold} 碎银
                      {q.rewardItems && q.rewardItems.length > 0
                        ? ` · ${q.rewardItems.map((r) => `${ITEM_TEMPLATES[r.itemId]?.name ?? r.itemId}×${r.count}`).join('、')}`
                        : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!ready}
                    onClick={() =>
                      zoneClient.sendCompleteQuest(q.id, npcDialogue.npcId)
                    }
                    className={`shrink-0 rounded-lg px-3.5 py-1.5 font-bold ${
                      ready
                        ? 'inksnow-btn-gold'
                        : 'inksnow-btn-ink text-[#787064]'
                    }`}
                  >
                    {ready ? '交付任务' : '尚未达成'}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* 可接取任务 */}
        {availableQuests.length > 0 && (
          <div className="space-y-2">
            <div className="font-serif-wuxia font-bold text-[#9ae3c8]">可接取任务</div>
            {availableQuests.map((q) => (
              <div
                key={q.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#3f7c66]/45 bg-[#e4f1ea] p-3.5"
              >
                <div>
                  <div className="flex items-center gap-1.5 font-bold text-[#9ae3c8]">
                    <img
                      src={
                        q.category === 'bounty'
                          ? './assets/iso/effects/green_quest_ready_icon.png'
                          : './assets/iso/effects/quest_ready_icon.png'
                      }
                      alt=""
                      className="h-4 w-4 shrink-0 object-contain"
                    />
                    <span>
                      [{q.code}] {q.title}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[#b6aa96]">{q.description}</div>
                  <div className="mt-1 text-[11px] text-[#f2cf82]">
                    奖励：{q.rewardExp} 经验 · {q.rewardGold} 碎银
                    {q.rewardItems && q.rewardItems.length > 0
                      ? ` · ${q.rewardItems.map((r) => `${ITEM_TEMPLATES[r.itemId]?.name ?? r.itemId}×${r.count}`).join('、')}`
                      : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => zoneClient.sendAcceptQuest(q.id)}
                  className="inksnow-btn-jade shrink-0 rounded-lg px-3.5 py-1.5 font-semibold"
                >
                  接取
                </button>
              </div>
            ))}
          </div>
        )}

        {/* NPC 商店 */}
    </>
  ) : null;

  return (
    <ModalFrame
      title={`${npcDialogue.name} · ${npcDialogue.title}`}
      subtitle={`「${npcDialogue.greeting}」`}
      sealText="江湖"
      sealTone="vermilion"
      maxWidthClass={isDyeNpc ? 'max-w-xl' : 'max-w-3xl'}
      heightClass={isShopNpc ? 'h-[min(680px,84vh)]' : undefined}
      placement={isDyeNpc ? 'right-dock' : 'center'}
      closeLabel="离开"
      onClose={() => setNpcDialogue(null)}
    >
      {isShopNpc ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-5 text-xs">
          {topSections && (
            <div className="inksnow-scroll max-h-40 shrink-0 space-y-3 overflow-y-auto pr-1">
              {topSections}
            </div>
          )}
          <NpcShopPanel
            npcId={npcDialogue.npcId}
            shopItems={shopItems}
            self={self}
          />
        </div>
      ) : (
        <div className="inksnow-scroll space-y-4 overflow-y-auto p-5 text-xs">
          {topSections}
        </div>
      )}
    </ModalFrame>
  );
}
