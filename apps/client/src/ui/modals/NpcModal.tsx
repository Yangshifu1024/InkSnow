import {
  CLOAK_DYE_LABELS,
  ITEM_TEMPLATES,
  NPC_SHOPS,
  QUEST_DEFS,
  QUEST_ORDER,
  WORLD_NPCS,
  type CloakDye,
  type PlayerSelfSnapshot,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame } from '../components/WuxiaChrome.js';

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
  const shopItems = NPC_SHOPS[npcDialogue.npcId] ?? [];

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

  return (
    <ModalFrame
      title={`${npcDialogue.name} · ${npcDialogue.title}`}
      subtitle={`「${npcDialogue.greeting}」`}
      sealText="江湖"
      sealTone="vermilion"
      maxWidthClass="max-w-3xl"
      closeLabel="离开"
      onClose={() => setNpcDialogue(null)}
    >
      <div className="inksnow-scroll space-y-4 overflow-y-auto p-5 text-xs">
        {/* 快捷服务功能按钮 */}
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

        {/* Lv.10 一转阵营择定 */}
        {npc?.services.includes('transfer') &&
          self.level >= 10 &&
          self.faction === 'none' && (
            <div className="rounded-xl border border-[#5ec2dc]/45 bg-[#14252e]/65 p-4">
              <div className="font-serif-wuxia text-sm font-bold text-[#9de1f5]">
                Lv.10 一转分宗 · 择定正邪阵营（永久绑定技能光效）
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

        {/* 披风染坊 */}
        {npcDialogue.services.includes('dye') && (
          <div className="inksnow-lacquer-subcard rounded-xl p-4">
            <div className="font-serif-wuxia mb-2 font-bold text-[#f6dfad]">
              苏锦娘 · 披风染制
            </div>
            <div className="flex flex-wrap gap-2">
              {(['default', 'qingyun_blue', 'chixiao_red'] as CloakDye[]).map(
                (dye) => (
                  <button
                    key={dye}
                    type="button"
                    onClick={() => zoneClient.sendDyeCloak(dye)}
                    className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                      self.cloakDye === dye
                        ? 'inksnow-btn-gold'
                        : 'inksnow-btn-ink text-[#dcd1bf]'
                    }`}
                  >
                    {CLOAK_DYE_LABELS[dye]}
                  </button>
                ),
              )}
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
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#d9a74a]/45 bg-[#2a2214]/55 p-3.5"
                >
                  <div>
                    <div className="font-bold text-[#f6dfad]">
                      [{q.code}] {q.title}
                    </div>
                    <div className="mt-1 text-[#dcd1bf]">
                      {q.objectives.map((o, idx) => (
                        <span key={idx} className="mr-3">
                          {o.label} ({p?.counts[idx] ?? 0}/{o.required})
                        </span>
                      ))}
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
                className="flex items-center justify-between gap-3 rounded-xl border border-[#6ec6a6]/40 bg-[#162822]/50 p-3.5"
              >
                <div>
                  <div className="font-bold text-[#9ae3c8]">
                    [{q.code}] {q.title}
                  </div>
                  <div className="mt-0.5 text-[#b6aa96]">{q.description}</div>
                  <div className="mt-1 text-[11px] text-[#f2cf82]">
                    奖励：{q.rewardExp} 经验 · {q.rewardGold} 碎银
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
        {shopItems.length > 0 && (
          <div className="space-y-2">
            <div className="font-serif-wuxia font-bold text-[#9de1f5]">
              商铺货物（当前碎银 {self.gold.toLocaleString()} 两）
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {shopItems.map((itemId) => {
                const tpl = ITEM_TEMPLATES[itemId];
                if (!tpl) return null;
                return (
                  <div
                    key={itemId}
                    className="inksnow-lacquer-subcard flex items-center justify-between gap-2 rounded-xl p-3"
                  >
                    <div>
                      <div className="font-semibold text-[#f4ede0]">{tpl.name}</div>
                      <div className="text-[11px] text-[#b6aa96]">
                        {tpl.buyPrice} 碎银 · {tpl.description}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={self.gold < tpl.buyPrice}
                      onClick={() =>
                        zoneClient.sendBuyItem(npcDialogue.npcId, itemId, 1)
                      }
                      className="inksnow-btn-azure shrink-0 rounded-lg px-3 py-1.5 font-semibold disabled:opacity-40"
                    >
                      购买
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </ModalFrame>
  );
}
