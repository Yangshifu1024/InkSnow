import { useEffect, useRef } from 'react';
import type { CharacterSummary } from '@inksnow/shared';
import { EngineHost } from './game/EngineHost.js';
import { fetchCharacters, getStoredToken, setStoredToken } from './net/apiClient.js';
import { zoneClient } from './net/colyseusClient.js';
import { useHudStore } from './state/hudStore.js';
import { AuthScreen } from './ui/AuthScreen.js';
import { GameHud } from './ui/GameHud.js';

export function App() {
  const { token, inWorld, self, setSession, enterWorld, leaveWorld, setSelf, updateHudTick } =
    useHudStore();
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

  async function handleEnterWorld(character: CharacterSummary) {
    if (!token) return;
    const room = await zoneClient.joinZone({
      token,
      characterId: character.id,
      mapId: character.mapId,
      onSelfSnapshot: (snap) => {
        if (!useHudStore.getState().inWorld) {
          enterWorld(snap);
        } else {
          setSelf(snap);
        }
      },
      onStateChange: (state) => {
        hostRef.current?.syncZoneState(state);
      },
      onDisconnected: (code) => {
        hostRef.current?.dispose();
        hostRef.current = null;
        leaveWorld(
          code === 4001 ? '您的账号已在其他位置登录，当前连接已下线' : null,
        );
      },
    });

    if (room.state && canvasRef.current) {
      hostRef.current?.syncZoneState(room.state);
    }
  }

  async function handleLeaveWorld() {
    hostRef.current?.dispose();
    hostRef.current = null;
    await zoneClient.leave();
    leaveWorld(null);
  }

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
      onHudTick: (coords, count) => updateHudTick(coords, count),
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
  }, [inWorld, self?.id, updateHudTick]);

  return (
    <div className="relative h-full w-full">
      <canvas
        ref={canvasRef}
        className={`block h-full w-full outline-none ${inWorld ? '' : 'hidden'}`}
      />
      {inWorld ? (
        <GameHud onLeaveWorld={handleLeaveWorld} />
      ) : (
        <AuthScreen onEnterWorld={handleEnterWorld} />
      )}
    </div>
  );
}
