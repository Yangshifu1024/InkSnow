import { useCallback, useEffect, useRef } from 'react';
import type { BladeSkillId, CharacterSummary, MapId } from '@inksnow/shared';
import { EngineHost } from './game/EngineHost.js';
import { fetchCharacters, getStoredToken, setStoredToken } from './net/apiClient.js';
import { zoneClient, type JoinZoneCallbacks } from './net/colyseusClient.js';
import { useHudStore } from './state/hudStore.js';
import { AuthScreen } from './ui/AuthScreen.js';
import { GameHud } from './ui/GameHud.js';

export function App() {
  const {
    token,
    inWorld,
    self,
    setSession,
    enterWorld,
    leaveWorld,
    setSelf,
    setParty,
    updateHudTick,
    pushToast,
    setNpcDialogue,
    setLastEnhanceResult,
    setPendingPartyInvite,
    pushChatMessage,
    setInspectedStall,
    setStallList,
    setActiveModal,
    toggleModal,
  } = useHudStore();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hostRef = useRef<EngineHost | null>(null);

  useEffect(() => {
    const saved = getStoredToken();
    if (!saved) return;
    fetchCharacters(saved)
      .then((characters) => {
        setSession(
          saved,
          { id: 'restored', username: '江湖侠客', createdAt: Date.now() },
          characters,
        );
      })
      .catch(() => {
        setStoredToken(null);
      });
  }, [setSession]);

  const joinZoneWithCallbacks = useCallback(
    async (authToken: string, characterId: string, mapId: MapId) => {
      const callbacks: JoinZoneCallbacks = {
        onSelfSnapshot: (snap) => {
          hostRef.current?.setSelfMeta({
            moveSpeed: snap.stats.moveSpeed,
            isAutoHunt: snap.autoSettings.autoHunt,
            isDead: snap.hp <= 0,
            isStalling: Boolean(snap.stall),
          });
          if (!useHudStore.getState().inWorld) {
            enterWorld(snap);
          } else {
            setSelf(snap);
          }
        },
        onStateChange: (state) => {
          hostRef.current?.syncZoneState(state);
        },
        onCombatEvents: (events) => {
          hostRef.current?.handleCombatEvents(events);
        },
        onSystemNotice: (n) => {
          pushToast(n.level, n.message);
        },
        onNpcDialogue: (dlg) => {
          setNpcDialogue(dlg);
        },
        onEnhanceResult: (res) => {
          setLastEnhanceResult(res);
          pushToast(res.success ? 'info' : 'error', res.message);
        },
        onPartyUpdate: (party) => {
          setParty(party);
        },
        onPartyInvite: (inv) => {
          setPendingPartyInvite(inv);
        },
        onChatMessage: (msg) => {
          pushChatMessage(msg);
        },
        onStallData: (stall) => {
          setInspectedStall(stall);
          if (stall) {
            setActiveModal('stall');
          }
        },
        onStallList: (stalls) => {
          setStallList(stalls);
        },
        onMapTransfer: async (payload) => {
          const curSelf = useHudStore.getState().self;
          const curToken = useHudStore.getState().token;
          if (!curSelf || !curToken) return;
          hostRef.current?.rebuildMap(
            payload.mapId,
            '',
            payload.x,
            payload.z,
          );
          const newRoom = await joinZoneWithCallbacks(
            curToken,
            curSelf.id,
            payload.mapId,
          );
          hostRef.current?.setLocalSessionId(newRoom.sessionId);
          if (newRoom.state?.players) {
            hostRef.current?.syncZoneState(newRoom.state);
          }
        },
        onDisconnected: (code) => {
          hostRef.current?.dispose();
          hostRef.current = null;
          leaveWorld(
            code === 4001 ? '您的账号已在其他位置登录，当前连接已下线' : null,
          );
        },
      };

      const room = await zoneClient.joinZone({
        token: authToken,
        characterId,
        mapId,
        ...callbacks,
      });

      if (room.state?.players && canvasRef.current) {
        hostRef.current?.syncZoneState(room.state);
      }
      return room;
    },
    [
      enterWorld,
      leaveWorld,
      pushChatMessage,
      pushToast,
      setLastEnhanceResult,
      setNpcDialogue,
      setParty,
      setPendingPartyInvite,
      setSelf,
      setInspectedStall,
      setStallList,
      setActiveModal,
    ],
  );

  async function handleEnterWorld(character: CharacterSummary) {
    if (!token) return;
    await joinZoneWithCallbacks(token, character.id, character.mapId);
  }

  async function handleLeaveWorld() {
    hostRef.current?.dispose();
    hostRef.current = null;
    await zoneClient.leave();
    leaveWorld(null);
  }

  const handleCastSkill = useCallback((skillId: BladeSkillId) => {
    hostRef.current?.triggerSkillHotkey(skillId);
  }, []);

  useEffect(() => {
    if (!inWorld || !self || !canvasRef.current) return;
    const room = zoneClient.currentRoom;
    if (!room) return;

    const host = new EngineHost({
      canvas: canvasRef.current,
      mapId: self.mapId,
      localSessionId: room.sessionId,
      initialX: self.x,
      initialZ: self.z,
      onMoveInput: (input) => zoneClient.sendMoveInput(input),
      onHudTick: (coords, count, detail) =>
        updateHudTick(
          coords,
          count,
          detail?.selectedTarget ?? null,
          detail?.minimapDots ?? [],
          detail?.nearestLootId ?? null,
        ),
      onAttackRequest: (req) => zoneClient.sendAttack(req),
      onToggleQinggong: () => zoneClient.sendToggleQinggong(),
      onActivateRage: () => zoneClient.sendActivateRage(),
      onToggleMeditate: () => zoneClient.sendToggleMeditate(),
      onPickupLoot: (lootId) => zoneClient.sendPickupLoot(lootId),
      onNpcInteract: (npcId) => zoneClient.sendNpcInteract(npcId),
      onStallInspect: (ownerId) => zoneClient.sendStallInspect(ownerId),
      onQuickUseItem: (itemId) => zoneClient.sendUseItem(itemId),
      onHotkeyPanel: (panel) => toggleModal(panel),
    });
    host.setSelfMeta({
      moveSpeed: self.stats.moveSpeed,
      isAutoHunt: self.autoSettings.autoHunt,
      isDead: self.hp <= 0,
      isStalling: Boolean(self.stall),
    });
    hostRef.current = host;
    if (room.state) {
      host.syncZoneState(room.state);
    }

    return () => {
      host.dispose();
      if (hostRef.current === host) {
        hostRef.current = null;
      }
    };
  }, [inWorld, self?.id, toggleModal, updateHudTick]);

  return (
    <div className="relative h-full w-full select-none overflow-hidden bg-slate-950">
      <canvas
        ref={canvasRef}
        className={`block h-full w-full outline-none ${inWorld ? '' : 'hidden'}`}
      />
      {inWorld ? (
        <GameHud onLeaveWorld={handleLeaveWorld} onCastSkill={handleCastSkill} />
      ) : (
        <AuthScreen onEnterWorld={handleEnterWorld} />
      )}
    </div>
  );
}
