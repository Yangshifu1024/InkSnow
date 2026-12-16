import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { AnySkillId, CharacterSummary, MapId } from '@inksnow/shared';
import { audioEngine } from './audio/AudioEngine.js';
import { WorldCanvas } from './game/WorldCanvas.js';
import type {
  ActiveRendererBackend,
  WorldCallbacks,
  WorldCanvasHandle,
  WorldSelfMeta,
} from './game/types.js';
import { fetchCharacters, getStoredToken, setStoredToken } from './net/apiClient.js';
import { zoneClient, type JoinZoneCallbacks } from './net/colyseusClient.js';
import { useHudStore } from './state/hudStore.js';
import { AuthScreen } from './ui/AuthScreen.js';
import { GameHud } from './ui/GameHud.js';

export function App() {
  const token = useHudStore((s) => s.token);
  const inWorld = useHudStore((s) => s.inWorld);
  const selfId = useHudStore((s) => s.self?.id ?? null);
  const selfMapId = useHudStore((s) => s.self?.mapId ?? null);
  const activeModal = useHudStore((s) => s.activeModal);
  const npcDialogue = useHudStore((s) => s.npcDialogue);
  const setSession = useHudStore((s) => s.setSession);
  const setCharacters = useHudStore((s) => s.setCharacters);
  const enterWorld = useHudStore((s) => s.enterWorld);
  const leaveWorld = useHudStore((s) => s.leaveWorld);
  const setSelf = useHudStore((s) => s.setSelf);
  const setParty = useHudStore((s) => s.setParty);
  const updateHudTick = useHudStore((s) => s.updateHudTick);
  const pushToast = useHudStore((s) => s.pushToast);
  const setNpcDialogue = useHudStore((s) => s.setNpcDialogue);
  const setLastEnhanceResult = useHudStore((s) => s.setLastEnhanceResult);
  const setPendingPartyInvite = useHudStore((s) => s.setPendingPartyInvite);
  const pushChatMessage = useHudStore((s) => s.pushChatMessage);
  const setInspectedStall = useHudStore((s) => s.setInspectedStall);
  const setStallList = useHudStore((s) => s.setStallList);
  const setSocialState = useHudStore((s) => s.setSocialState);
  const setGuild = useHudStore((s) => s.setGuild);
  const setGuildList = useHudStore((s) => s.setGuildList);
  const setLeaderboard = useHudStore((s) => s.setLeaderboard);
  const setUnlockedTitles = useHudStore((s) => s.setUnlockedTitles);
  const setMails = useHudStore((s) => s.setMails);
  const setActiveModal = useHudStore((s) => s.setActiveModal);
  const toggleModal = useHudStore((s) => s.toggleModal);
  const hostRef = useRef<WorldCanvasHandle | null>(null);
  const manualLeaveRef = useRef(false);

  useEffect(() => {
    const unlockAudio = () => audioEngine.unlock();
    window.addEventListener('pointerdown', unlockAudio, { once: true });
    window.addEventListener('keydown', unlockAudio, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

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
    async (
      authToken: string,
      characterId: string,
      mapId: MapId,
      paragonTier?: number,
    ) => {
      manualLeaveRef.current = false;
      const callbacks: JoinZoneCallbacks = {
        onSelfSnapshot: (snap) => {
          hostRef.current?.setSelfMeta({
            sect: snap.sect,
            hotbar: snap.hotbar,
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
          const myId = useHudStore.getState().self?.id;
          for (const ev of events) {
            if (ev.kind === 'levelup' && ev.sourceId === myId) {
              audioEngine.playLevelUp();
            } else if (ev.kind === 'heal' && (ev.sourceId === myId || ev.targetId === myId)) {
              audioEngine.playHeal();
            } else if (ev.kind === 'skill' && ev.sourceId === myId) {
              audioEngine.playSlash();
            } else if (ev.kind === 'damage' && ev.sourceId === myId) {
              audioEngine.playHit(Boolean(ev.isCrit));
            }
          }
        },
        onSystemNotice: (n) => {
          pushToast(n.level, n.message);
          if (n.level === 'info') {
            if (n.message.startsWith('拾取')) {
              audioEngine.playLoot();
            } else if (n.message.includes('购买') || n.message.includes('实得')) {
              audioEngine.playTrade();
            }
          }
        },
        onNpcDialogue: (dlg) => {
          setNpcDialogue(dlg);
        },
        onEnhanceResult: (res) => {
          setLastEnhanceResult(res);
          audioEngine.playEnhance(res.success);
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
        onSocialState: (snap) => {
          setSocialState(snap);
        },
        onGuildState: (g) => {
          setGuild(g);
        },
        onGuildList: (list) => {
          setGuildList(list);
        },
        onLeaderboardData: (snap) => {
          setLeaderboard(snap);
        },
        onTitlesData: (payload) => {
          setUnlockedTitles(payload.unlocked);
        },
        onMailList: (mails) => {
          setMails(mails);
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
            payload.paragonTier,
          );
          hostRef.current?.setLocalSessionId(newRoom.sessionId);
          if (newRoom.state?.players) {
            hostRef.current?.syncZoneState(newRoom.state);
          }
        },
        onDisconnected: (code) => {
          hostRef.current = null;
          leaveWorld(
            code === 4001
              ? '您的账号已在其他位置登录，当前连接已下线'
              : manualLeaveRef.current
                ? null
                : '与服务器连接已断开，请重新选择角色踏入江湖',
          );
        },
      };

      const room = await zoneClient.joinZone({
        token: authToken,
        characterId,
        mapId,
        paragonTier,
        ...callbacks,
      });

      if (room.state?.players) {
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
      setSocialState,
      setGuild,
      setGuildList,
      setLeaderboard,
      setUnlockedTitles,
      setMails,
      setActiveModal,
    ],
  );

  async function handleEnterWorld(character: CharacterSummary) {
    if (!token) return;
    await joinZoneWithCallbacks(token, character.id, character.mapId);
  }

  async function handleLeaveWorld() {
    manualLeaveRef.current = true;
    hostRef.current = null;
    await zoneClient.leave();
    leaveWorld(null);
    if (token) {
      fetchCharacters(token)
        .then((list) => setCharacters(list))
        .catch(() => {});
    }
  }

  const handleCastSkill = useCallback((skillId: AnySkillId) => {
    hostRef.current?.triggerSkillHotkey(skillId);
  }, []);

  const handleMinimapMove = useCallback((x: number, z: number) => {
    hostRef.current?.moveToWorld(x, z);
  }, []);

  const worldCallbacks = useMemo<WorldCallbacks>(
    () => ({
      onMoveInput: (input) => zoneClient.sendMoveInput(input),
      onHudTick: (coords, count, detail) =>
        updateHudTick(
          coords,
          count,
          detail?.selectedTarget ?? null,
          detail?.minimapDots ?? [],
          detail?.nearestLootId ?? null,
          detail?.yaw,
          detail?.castBar ?? null,
        ),
      onAttackRequest: (req) => zoneClient.sendAttack(req),
      onToggleQinggong: () => zoneClient.sendToggleQinggong(),
      onActivateRage: () => zoneClient.sendActivateRage(),
      onToggleMeditate: () => zoneClient.sendToggleMeditate(),
      onToggleDance: () => zoneClient.sendToggleDance(),
      onPickupLoot: (lootId) => zoneClient.sendPickupLoot(lootId),
      onNpcInteract: (npcId) => zoneClient.sendNpcInteract(npcId),
      onStallInspect: (ownerId) => zoneClient.sendStallInspect(ownerId),
      onQuickUseItem: (itemId) => zoneClient.sendUseItem(itemId),
      onHotkeyPanel: (panel) => toggleModal(panel),
    }),
    [toggleModal, updateHudTick],
  );

  const initialSelfMeta = useMemo<WorldSelfMeta>(() => {
    const snap = useHudStore.getState().self;
    return {
      sect: snap?.sect ?? 'blade',
      hotbar: snap?.hotbar,
      moveSpeed: snap?.stats.moveSpeed ?? 6,
      isAutoHunt: snap?.autoSettings.autoHunt ?? false,
      isDead: snap ? snap.hp <= 0 : false,
      isStalling: Boolean(snap?.stall),
    };
  }, [inWorld, selfId]);

  const initialSpawn = useMemo(() => {
    const snap = useHudStore.getState().self;
    return { x: snap?.x ?? 0, z: snap?.z ?? 0 };
  }, [inWorld, selfId]);

  const handleWorldReady = useCallback((handle: WorldCanvasHandle) => {
    hostRef.current = handle;
    const snap = useHudStore.getState().self;
    if (snap) {
      handle.setSelfMeta({
        sect: snap.sect,
        hotbar: snap.hotbar,
        moveSpeed: snap.stats.moveSpeed,
        isAutoHunt: snap.autoSettings.autoHunt,
        isDead: snap.hp <= 0,
        isStalling: Boolean(snap.stall),
      });
    }
    const room = zoneClient.currentRoom;
    if (room) {
      handle.setLocalSessionId(room.sessionId);
      if (room.state) {
        handle.syncZoneState(room.state);
      }
    }
  }, []);

  const handleBackendChange = useCallback((backend: ActiveRendererBackend) => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.rendererBackend = backend;
    }
  }, []);

  useEffect(() => {
    const tryOnOpen =
      inWorld &&
      (activeModal === 'inventory' ||
        (activeModal === 'npc' && Boolean(npcDialogue?.services.includes('dye'))));
    hostRef.current?.setTryOnCameraMode(tryOnOpen);
  }, [inWorld, activeModal, npcDialogue]);

  return (
    <div className="relative h-full w-full select-none overflow-hidden bg-[#141a1d]">
      {inWorld && selfMapId ? (
        <WorldCanvas
          ref={hostRef}
          mapId={selfMapId}
          localSessionId={zoneClient.currentRoom?.sessionId ?? ''}
          initialX={initialSpawn.x}
          initialZ={initialSpawn.z}
          initialSelfMeta={initialSelfMeta}
          callbacks={worldCallbacks}
          onBackendChange={handleBackendChange}
          onReady={handleWorldReady}
        />
      ) : null}
      {inWorld ? (
        <GameHud
          onLeaveWorld={handleLeaveWorld}
          onCastSkill={handleCastSkill}
          onMinimapMove={handleMinimapMove}
        />
      ) : (
        <AuthScreen onEnterWorld={handleEnterWorld} />
      )}
    </div>
  );
}
