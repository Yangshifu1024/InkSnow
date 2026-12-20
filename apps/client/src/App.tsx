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
import {
  fetchCharacters,
  getStoredToken,
  parseAccountFromToken,
  setStoredToken,
} from './net/apiClient.js';
import { zoneClient, type JoinZoneCallbacks, type ZoneStateLike } from './net/colyseusClient.js';
import { useHudStore } from './state/hudStore.js';
import { AuthScreen } from './ui/AuthScreen.js';
import {
  formatCombatEventToLog,
  type CombatLogEntry,
} from './ui/combatLogFormatter.js';
import { GameHud } from './ui/GameHud.js';
import { shouldSuppressNativeContextMenu } from './ui/contextMenuGuard.js';

export function App() {
  const inWorld = useHudStore((s) => s.inWorld);
  const selfId = useHudStore((s) => s.self?.id ?? null);
  const selfMapId = useHudStore((s) => s.self?.mapId ?? null);
  const activeModal = useHudStore((s) => s.activeModal);
  const characterPanelOpen = useHudStore((s) => s.characterPanelOpen);
  const inventoryPanelOpen = useHudStore((s) => s.inventoryPanelOpen);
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
  const pushCombatLogs = useHudStore((s) => s.pushCombatLogs);
  const setInspectedStall = useHudStore((s) => s.setInspectedStall);
  const setStallList = useHudStore((s) => s.setStallList);
  const setInspectedPlayer = useHudStore((s) => s.setInspectedPlayer);
  const setSocialState = useHudStore((s) => s.setSocialState);
  const setGuild = useHudStore((s) => s.setGuild);
  const setGuildList = useHudStore((s) => s.setGuildList);
  const setLeaderboard = useHudStore((s) => s.setLeaderboard);
  const setUnlockedTitles = useHudStore((s) => s.setUnlockedTitles);
  const setMails = useHudStore((s) => s.setMails);
  const setActiveModal = useHudStore((s) => s.setActiveModal);
  const openWorldMap = useHudStore((s) => s.openWorldMap);
  const toggleModal = useHudStore((s) => s.toggleModal);
  const hostRef = useRef<WorldCanvasHandle | null>(null);
  const manualLeaveRef = useRef(false);
  const entityNameCacheRef = useRef<Map<string, string>>(new Map());

  const updateEntityNameCache = useCallback((state: ZoneStateLike | undefined | null) => {
    if (!state) return;
    const cache = entityNameCacheRef.current;
    state.players?.forEach((p, sid) => {
      if (p.name) {
        cache.set(sid, p.name);
        if (p.id) cache.set(p.id, p.name);
      }
    });
    state.monsters?.forEach((m, mid) => {
      if (m.name) {
        cache.set(mid, m.name);
        if (m.id) cache.set(m.id, m.name);
      }
    });
  }, []);

  useEffect(() => {
    const unlockAudio = () => {
      audioEngine.unlock();
      if (audioEngine.isRunning()) {
        window.removeEventListener('pointerdown', unlockAudio, true);
        window.removeEventListener('keydown', unlockAudio, true);
      }
    };
    window.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
    window.addEventListener('keydown', unlockAudio, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockAudio, true);
      window.removeEventListener('keydown', unlockAudio, true);
    };
  }, []);

  useEffect(() => {
    const saved = getStoredToken();
    if (!saved) return;
    let cancelled = false;
    fetchCharacters(saved)
      .then((characters) => {
        if (cancelled) return;
        if (getStoredToken() !== saved) return;
        const currentToken = useHudStore.getState().token;
        if (currentToken && currentToken !== saved) return;
        const restoredAccount = parseAccountFromToken(saved) ?? {
          id: 'restored',
          username: '江湖侠客',
          createdAt: Date.now(),
        };
        setSession(saved, restoredAccount, characters);
      })
      .catch(() => {
        if (cancelled) return;
        if (getStoredToken() === saved) {
          setStoredToken(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [setSession]);

  const buildZoneCallbacks = useCallback(
    (): JoinZoneCallbacks => ({
        onSelfSnapshot: (snap) => {
          hostRef.current?.setSelfMeta({
            sect: snap.sect,
            hotbar: snap.hotbar,
            moveSpeed: snap.stats.moveSpeed,
            isAutoHunt: snap.autoSettings.autoHunt,
            autoTargetMonsterId: snap.autoTargetMonsterId ?? null,
            isDead: snap.hp <= 0,
            isStalling: Boolean(snap.stall),
            level: snap.level,
            jobTier: snap.jobTier,
            faction: snap.faction,
            pkMode: snap.pkMode,
            partyId: snap.party?.id ?? null,
            mp: snap.mp,
            cooldowns: snap.cooldowns,
            qigong: snap.qigong,
            isRageActive: snap.isRageActive,
            quests: snap.quests,
            inventory: snap.inventory,
            activeCast: snap.activeCast ?? null,
          });
          if (!useHudStore.getState().inWorld) {
            enterWorld(snap);
          } else {
            setSelf(snap);
          }
        },
        onStateChange: (state) => {
          updateEntityNameCache(state);
          hostRef.current?.syncZoneState(state);
        },
        onCombatEvents: (events) => {
          hostRef.current?.handleCombatEvents(events);
          const myId = useHudStore.getState().self?.id;
          const logs: CombatLogEntry[] = [];
          const resolveName = (id?: string) => {
            if (!id) return '未知目标';
            if (id === myId) return '你';
            return entityNameCacheRef.current.get(id) ?? '未知目标';
          };
          for (const ev of events) {
            if (ev.kind === 'levelup' && ev.sourceId === myId) {
              audioEngine.playLevelUp();
            } else if (ev.kind === 'heal' && (ev.sourceId === myId || ev.targetId === myId)) {
              audioEngine.playHeal();
            } else if (ev.kind === 'skill' && ev.sourceId === myId) {
              if (ev.skillId === 'blade_duanshan_zhongpi') {
                audioEngine.playHeavyCleave();
              } else if (ev.skillId === 'blade_duanxue_liedizhan') {
                audioEngine.playDuanxueLiedi();
              } else if (ev.skillId === 'blade_jifeng_sanlianzhan') {
                audioEngine.playJifengSanlian();
              } else if (ev.skillId === 'blade_jingxue_tucizhan') {
                audioEngine.playJingxueTuci();
              } else if (ev.skillId === 'blade_zhenyue_zhanhou') {
                audioEngine.playZhenyueZhanhou();
              } else if (ev.skillId === 'blade_moxue_xuanfengzhan') {
                audioEngine.playMoxueXuanfeng();
              } else if (ev.skillId === 'blade_moyan_feixue') {
                audioEngine.playMoyanFeixue();
              } else {
                audioEngine.playSlash();
              }
            } else if (ev.kind === 'damage' && ev.sourceId === myId) {
              audioEngine.playHit(Boolean(ev.isCrit));
            }
            if (myId) {
              const entry = formatCombatEventToLog(ev, { myId, resolveName });
              if (entry) logs.push(entry);
            }
          }
          if (logs.length > 0) {
            pushCombatLogs(logs);
          }
        },
        onSystemNotice: (n) => {
          pushToast(n.level, n.message);
          if (n.level === 'info') {
            if (n.message.startsWith('拾取')) {
              audioEngine.playLoot();
              pushCombatLogs([
                {
                  id: `loot_${Date.now()}_${Math.random()}`,
                  timestamp: Date.now(),
                  tone: 'system',
                  text: n.message,
                },
              ]);
            } else if (n.message.includes('无经验与掉落')) {
              pushCombatLogs([
                {
                  id: `notice_${Date.now()}_${Math.random()}`,
                  timestamp: Date.now(),
                  tone: 'system',
                  text: n.message,
                },
              ]);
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
        onPlayerInspect: (profile) => {
          setInspectedPlayer(profile);
          if (profile) {
            setActiveModal('inspect');
          }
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
          entityNameCacheRef.current.clear();
          hostRef.current?.rebuildMap(
            payload.mapId,
            '',
            payload.x,
            payload.z,
          );
          const newRoom = (await joinZoneWithCallbacksRef.current?.(
            curToken,
            curSelf.id,
            payload.mapId,
            payload.paragonTier,
          )) as { sessionId?: string; state?: ZoneStateLike } | undefined;
          if (newRoom?.sessionId) {
            hostRef.current?.setLocalSessionId(newRoom.sessionId);
          }
          if (newRoom?.state?.players) {
            updateEntityNameCache(newRoom.state);
            hostRef.current?.syncZoneState(newRoom.state);
          }
        },
        onDisconnected: (code) => {
          entityNameCacheRef.current.clear();
          hostRef.current = null;
          leaveWorld(
            code === 4001
              ? '您的账号已在其他位置登录，当前连接已下线'
              : manualLeaveRef.current
                ? null
                : '与服务器连接已断开，请重新选择角色踏入江湖',
          );
        },
    }),
    [
      enterWorld,
      leaveWorld,
      pushChatMessage,
      pushCombatLogs,
      pushToast,
      updateEntityNameCache,
      setLastEnhanceResult,
      setNpcDialogue,
      setParty,
      setPendingPartyInvite,
      setSelf,
      setInspectedStall,
      setStallList,
      setInspectedPlayer,
      setSocialState,
      setGuild,
      setGuildList,
      setLeaderboard,
      setUnlockedTitles,
      setMails,
      setActiveModal,
    ],
  );

  const joinZoneWithCallbacksRef = useRef<
    | ((
        authToken: string,
        characterId: string,
        mapId: MapId,
        paragonTier?: number,
      ) => Promise<unknown>)
    | null
  >(null);

  const joinZoneWithCallbacks = useCallback(
    async (
      authToken: string,
      characterId: string,
      mapId: MapId,
      paragonTier?: number,
    ) => {
      manualLeaveRef.current = false;
      const room = await zoneClient.joinZone({
        token: authToken,
        characterId,
        mapId,
        paragonTier,
        ...buildZoneCallbacks(),
      });

      if (room.state?.players) {
        updateEntityNameCache(room.state);
        hostRef.current?.syncZoneState(room.state);
      }
      return room;
    },
    [buildZoneCallbacks, updateEntityNameCache],
  );

  joinZoneWithCallbacksRef.current = joinZoneWithCallbacks;

  useEffect(() => {
    if (inWorld) {
      zoneClient.syncCallbacks(buildZoneCallbacks());
    }
  }, [inWorld, buildZoneCallbacks]);

  async function handleEnterWorld(character: CharacterSummary) {
    audioEngine.unlock();
    const activeToken = useHudStore.getState().token ?? getStoredToken();
    if (!activeToken) {
      throw new Error('登录状态已失效，请重新登录');
    }
    await joinZoneWithCallbacks(activeToken, character.id, character.mapId);
  }

  async function handleLeaveWorld() {
    manualLeaveRef.current = true;
    entityNameCacheRef.current.clear();
    hostRef.current = null;
    await zoneClient.leave();
    leaveWorld(null);
    const activeToken = useHudStore.getState().token ?? getStoredToken();
    if (activeToken) {
      fetchCharacters(activeToken)
        .then((list) => setCharacters(list))
        .catch(() => {});
    }
  }

  const handleCastSkill = useCallback((skillId: AnySkillId) => {
    audioEngine.unlock();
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
          detail?.navPath ?? [],
          detail?.fps,
        ),
      onAttackRequest: (req) => zoneClient.sendAttack(req),
      onToggleQinggong: () => zoneClient.sendToggleQinggong(),
      onActivateRage: () => zoneClient.sendActivateRage(),
      onToggleMeditate: () => zoneClient.sendToggleMeditate(),
      onToggleDance: () => zoneClient.sendToggleDance(),
      onPickupLoot: (lootId) => zoneClient.sendPickupLoot(lootId),
      onNpcInteract: (npcId) => zoneClient.sendNpcInteract(npcId),
      onWaypointInteract: () => openWorldMap('world'),
      onStallInspect: (ownerId) => zoneClient.sendStallInspect(ownerId),
      onQuickUseItem: (itemId) => zoneClient.sendUseItem(itemId),
      onCastRecall: () => zoneClient.sendCastRecall(),
      onClientNotice: (level, message) => pushToast(level, message),
      onHotkeyPanel: (panel) => toggleModal(panel),
    }),
    [openWorldMap, pushToast, toggleModal, updateHudTick],
  );

  const initialSelfMeta = useMemo<WorldSelfMeta>(() => {
    const snap = useHudStore.getState().self;
    return {
      sect: snap?.sect ?? 'blade',
      hotbar: snap?.hotbar,
      moveSpeed: snap?.stats.moveSpeed ?? 6,
      isAutoHunt: snap?.autoSettings.autoHunt ?? false,
      autoTargetMonsterId: snap?.autoTargetMonsterId ?? null,
      isDead: snap ? snap.hp <= 0 : false,
      isStalling: Boolean(snap?.stall),
      level: snap?.level ?? 1,
      jobTier: snap?.jobTier ?? 0,
      faction: snap?.faction ?? 'none',
      pkMode: snap?.pkMode ?? false,
      partyId: snap?.party?.id ?? null,
      mp: snap?.mp ?? 0,
      cooldowns: snap?.cooldowns ?? {},
      qigong: snap?.qigong ?? {},
      isRageActive: snap?.isRageActive ?? false,
      quests: snap?.quests ?? [],
      inventory: snap?.inventory ?? [],
      activeCast: snap?.activeCast ?? null,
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
        autoTargetMonsterId: snap.autoTargetMonsterId ?? null,
        isDead: snap.hp <= 0,
        isStalling: Boolean(snap.stall),
        level: snap.level,
        jobTier: snap.jobTier,
        faction: snap.faction,
        pkMode: snap.pkMode,
        partyId: snap.party?.id ?? null,
        mp: snap.mp,
        cooldowns: snap.cooldowns,
        qigong: snap.qigong,
        isRageActive: snap.isRageActive,
        quests: snap.quests,
        inventory: snap.inventory,
        activeCast: snap.activeCast ?? null,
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
    const onWindowContextMenu = (e: MouseEvent) => {
      if (shouldSuppressNativeContextMenu(e.target)) {
        e.preventDefault();
      }
    };
    window.addEventListener('contextmenu', onWindowContextMenu);
    return () => window.removeEventListener('contextmenu', onWindowContextMenu);
  }, []);

  useEffect(() => {
    const tryOnOpen =
      inWorld &&
      (characterPanelOpen ||
        inventoryPanelOpen ||
        activeModal === 'gm' ||
        (activeModal === 'npc' && Boolean(npcDialogue?.services.includes('dye'))));
    hostRef.current?.setTryOnCameraMode(tryOnOpen);
  }, [inWorld, activeModal, characterPanelOpen, inventoryPanelOpen, npcDialogue]);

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
          onClearTarget={() => hostRef.current?.clearSelectedTarget()}
          onSelectPlayer={(characterId) =>
            hostRef.current?.selectPlayerTarget(characterId) ?? false
          }
        />
      ) : (
        <AuthScreen onEnterWorld={handleEnterWorld} />
      )}
    </div>
  );
}
