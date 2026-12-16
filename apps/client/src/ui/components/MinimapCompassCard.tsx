import { memo, useState } from 'react';
import { WORLD_MAPS, type MapId } from '@inksnow/shared';
import { audioEngine, type AudioSettings } from '../../audio/AudioEngine.js';
import { useHudStore } from '../../state/hudStore.js';
import { CornerOrnaments } from './WuxiaChrome.js';
import {
  mapPointToWorld,
  worldToMapPoint,
  yawToMapHeadingDeg,
} from './mapProjection.js';

interface MinimapCompassCardProps {
  mapId: MapId;
  paragonTier?: number;
  onOpenMap: () => void;
  onMinimapMove?: (x: number, z: number) => void;
}

/**
 * 独立订阅高频坐标/朝向/小地图点位的罗盘组件，隔离 GameHud 主树重渲染。
 */
export const MinimapCompassCard = memo(function MinimapCompassCard({
  mapId,
  paragonTier,
  onOpenMap,
  onMinimapMove,
}: MinimapCompassCardProps) {
  const coords = useHudStore((s) => s.coords);
  const playerYaw = useHudStore((s) => s.playerYaw);
  const visiblePlayerCount = useHudStore((s) => s.visiblePlayerCount);
  const minimapDots = useHudStore((s) => s.minimapDots);
  const fpsCap = useHudStore((s) => s.fpsCap);
  const cycleFpsCap = useHudStore((s) => s.cycleFpsCap);
  const [audioCfg, setAudioCfg] = useState<AudioSettings>(() => audioEngine.getSettings());

  const mapCfg = WORLD_MAPS[mapId];
  const minimapScale = 112 / Math.max(1, mapCfg.halfExtent * 2);
  const selfMapPt = worldToMapPoint(coords.x, coords.z, mapCfg.halfExtent, 112);
  const selfHeadingDeg = yawToMapHeadingDeg(playerYaw);
  const safeZonePt = worldToMapPoint(
    mapCfg.safeZone.x,
    mapCfg.safeZone.z,
    mapCfg.halfExtent,
    112,
  );

  return (
    <div className="inksnow-lacquer-panel relative flex w-68 flex-col items-center gap-2 rounded-2xl p-3">
      <CornerOrnaments tone="gold" />

      <div className="flex w-full items-center justify-between gap-2 text-xs">
        <span className="font-serif-wuxia truncate text-sm font-bold text-[#9ae3c8]">
          {mapCfg.name}
          {mapId === 'paragon_realm' && paragonTier ? ` · T${paragonTier}` : ''}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onOpenMap}
            className="inksnow-btn-ink rounded px-1.5 py-0.5 text-[10px] text-[#9ae3c8]"
            title="打开区域大地图 (M)"
          >
            大地图(M)
          </button>
          <button
            type="button"
            onClick={cycleFpsCap}
            className="inksnow-btn-ink rounded px-1.5 py-0.5 text-[10px] text-[#f2cf82]"
            title="切换渲染帧率上限（120帧 / 原刷 / 60帧）"
          >
            {fpsCap === 0 ? '原刷' : `${fpsCap}帧`}
          </button>
          <button
            type="button"
            onClick={() => setAudioCfg(audioEngine.toggleMute())}
            className="inksnow-btn-ink rounded px-1.5 py-0.5 text-[10px]"
            title="开关战斗与交易音效"
          >
            {audioCfg.muted ? '静音' : '音效'}
          </button>
          <button
            type="button"
            onClick={() => setAudioCfg(audioEngine.toggleBgm())}
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
              audioCfg.bgmEnabled && !audioCfg.muted
                ? 'inksnow-btn-gold'
                : 'inksnow-btn-ink text-[#948977]'
            }`}
            title="开关五声音阶江湖雅乐"
          >
            雅乐
          </button>
        </div>
      </div>

      <div className="flex w-full items-center justify-between text-[11px] text-[#b6aa96]">
        <span>
          坐标 ({coords.x}, {coords.z})
        </span>
        <span>同屏 {visiblePlayerCount} 人</span>
      </div>

      {/* 指南罗盘小地图（保留 112x112 坐标投影） */}
      <div className="relative shrink-0 p-1.5">
        <span className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 text-[9px] font-bold text-[#d9a74a]">
          北
        </span>
        <span className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 text-[9px] text-[#948977]">
          南
        </span>
        <span className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 text-[9px] text-[#948977]">
          西
        </span>
        <span className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 text-[9px] text-[#948977]">
          东
        </span>

        <svg
          width={112}
          height={112}
          viewBox="-56 -56 112 112"
          onClick={(e) => {
            if (!onMinimapMove) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const svgX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 112 - 56;
            const svgY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 112 - 56;
            const worldPt = mapPointToWorld(svgX, svgY, mapCfg.halfExtent, 112);
            onMinimapMove(worldPt.x, worldPt.z);
          }}
          className="cursor-pointer rounded-xl border border-[rgba(216,178,108,0.4)] bg-[#132022] transition hover:border-[#f2cf82]"
        >
          <defs>
            <linearGradient id="minimapFacingCone" x1="0" y1="0" x2="0" y2="-1">
              <stop offset="0%" stopColor="rgba(242, 207, 130, 0.48)" />
              <stop offset="100%" stopColor="rgba(242, 207, 130, 0)" />
            </linearGradient>
          </defs>
          <title>左键点击小地图自动寻路（按 M 打开大地图）</title>
          <circle
            cx={safeZonePt.mx}
            cy={safeZonePt.my}
            r={mapCfg.safeZone.radius * minimapScale}
            fill="rgba(94,194,220,0.12)"
            stroke="rgba(94,194,220,0.52)"
            strokeDasharray="2.5 2"
            strokeWidth="0.9"
          />
          {minimapDots.map((d) => {
            const pt = worldToMapPoint(d.x, d.z, mapCfg.halfExtent, 112);
            return (
              <circle
                key={`${d.kind}_${d.id}`}
                cx={pt.mx}
                cy={pt.my}
                r={d.kind === 'npc' ? 2.4 : d.isBoss ? 3 : 1.6}
                fill={
                  d.kind === 'npc'
                    ? '#f2cf82'
                    : d.kind === 'player'
                      ? '#5ec2dc'
                      : d.isBoss
                        ? '#f59e0b'
                        : d.isAggressive
                          ? '#e05a47'
                          : '#6ec6a6'
                }
              />
            );
          })}
          <g transform={`translate(${selfMapPt.mx}, ${selfMapPt.my}) rotate(${selfHeadingDeg})`}>
            <path
              d="M 0 0 L -8.5 -15.5 A 17 17 0 0 1 8.5 -15.5 Z"
              fill="url(#minimapFacingCone)"
            />
            <path
              d="M 0 -5.4 L 3.9 3.8 L 0 1.7 L -3.9 3.8 Z"
              fill="#fffbf2"
              stroke="#c84333"
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
          </g>
        </svg>
      </div>
    </div>
  );
});
