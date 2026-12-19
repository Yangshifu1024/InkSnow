import { useState } from 'react';
import { FACTION_LABELS, WORLD_MAPS } from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';

export function PartyModal() {
  const { self, setActiveModal } = useHudStore();
  const [inviteName, setInviteName] = useState('');
  if (!self) return null;

  const party = self.party;
  const isLeader = party?.leaderId === self.id;
  const bonusPct = party
    ? Math.min(50, Math.max(0, (party.members.length - 1) * 10))
    : 0;

  return (
    <ModalFrame
      title="结伴同行 · 江湖小队"
      subtitle="2–6 人组队同图 80m 内每多 1 人总经验池 +10%（上限 +50%），队友免疫彼此 PK 伤害"
      sealText="小队"
      sealTone="azure"
      maxWidthClass="max-w-2xl"
      closeLabel="关闭 (T)"
      onClose={() => setActiveModal(null)}
    >
      <div className="inksnow-scroll space-y-4 overflow-y-auto p-5 text-xs">
        {!party ? (
          <div className="inksnow-lacquer-subcard rounded-xl border-dashed p-8 text-center">
            <p className="text-[#b6aa96]">你目前暂未加入任何江湖小队。</p>
            <button
              type="button"
              onClick={() => zoneClient.sendPartyCreate()}
              className="inksnow-btn-azure mt-4 rounded-xl px-5 py-2 font-semibold"
            >
              创建小队
            </button>
          </div>
        ) : (
          <>
            <div className="inksnow-lacquer-subcard flex items-center justify-between rounded-xl px-4 py-3">
              <div>
                <span className="font-serif-wuxia font-bold text-[#f6dfad]">
                  队伍人数：{party.members.length} / 6
                </span>
                <span className="ml-3 text-[#9ae3c8]">
                  当前同图经验加成：+{bonusPct}%
                </span>
              </div>
              <button
                type="button"
                onClick={() => zoneClient.sendPartyLeave()}
                className="inksnow-btn-vermilion rounded-lg px-3 py-1.5 font-semibold"
              >
                退出队伍
              </button>
            </div>

            {(isLeader || party.members.length < 6) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!inviteName.trim()) return;
                  zoneClient.sendPartyInvite(inviteName.trim());
                  setInviteName('');
                }}
                className="flex gap-2"
              >
                <input
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="输入在线侠客角色名邀请入队..."
                  className="inksnow-input-ink flex-1 rounded-xl px-3 py-2"
                />
                <button
                  type="submit"
                  className="inksnow-btn-azure rounded-xl px-4 py-2 font-semibold"
                >
                  邀请
                </button>
              </form>
            )}

            <div className="space-y-2">
              {party.members.map((m) => (
                <div
                  key={m.characterId}
                  className="inksnow-lacquer-subcard flex items-center justify-between rounded-xl px-4 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2 font-bold text-[#f4ede0]">
                      {m.isLeader && <SealStamp text="队长" tone="gold" size="sm" />}
                      <span>{m.name}</span>
                      <span className="text-[#9de1f5]">Lv.{m.level}</span>
                      {!m.online && <span className="text-[#948977]">(离线)</span>}
                    </div>
                    <div className="mt-1 text-[11px] text-[#b6aa96]">
                      {FACTION_LABELS[m.faction]} ·{' '}
                      {WORLD_MAPS[m.mapId]?.name ?? m.mapId} · 气血 {m.hp}/{m.maxHp}
                    </div>
                  </div>

                  {isLeader && m.characterId !== self.id && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => zoneClient.sendPartyTransfer(m.characterId)}
                        className="inksnow-btn-ink rounded-lg px-2.5 py-1"
                      >
                        移交队长
                      </button>
                      <button
                        type="button"
                        onClick={() => zoneClient.sendPartyKick(m.characterId)}
                        className="inksnow-btn-vermilion rounded-lg px-2.5 py-1"
                      >
                        请离
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </ModalFrame>
  );
}
