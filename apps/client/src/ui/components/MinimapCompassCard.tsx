import { memo, useMemo, useState } from 'react';
import { WORLD_MAPS, buildIsoMapData, type MapId } from '@inksnow/shared';
import { audioEngine, type AudioSettings } from '../../audio/AudioEngine.js';
import { useHudStore } from '../../state/hudStore.js';
import { CornerOrnaments } from './WuxiaChrome.js';
import {
  buildProjectedNavPath,
  getIsoMapPixelsPerMeter,
  isoMapPointToWorld,
  isoRadarPointToWorld,
  worldBoundsToIsoDiamondPoints,
  worldRectToIsoPolygonPoints,
  worldToIsoMapPoint,
  worldToIsoRadarPoint,
  yawToIsoMapHeadingDeg,
  type MapPoint2D,
} from './mapProjection.js';

interface MinimapCompassCardProps {
  mapId: MapId;
  paragonTier?: number;
  onOpenMap: () => void;
  onMinimapMove?: (x: number, z: number) => void;
}

type MinimapViewMode = 'close' | 'medium' | 'full';

const MINIMAP_SIZE = 156;
const MINIMAP_HALF = MINIMAP_SIZE / 2;

const VIEW_MODES: ReadonlyArray<{ key: MinimapViewMode; label: string; radius?: number }> = [
  { key: 'close', label: '近', radius: 85 },
  { key: 'medium', label: '中', radius: 130 },
  { key: 'full', label: '全' },
];

/**
 * 独立订阅高频坐标/朝向/小地图点位的 2.5D 实时地形雷达罗盘，隔离 GameHud 主树重渲染。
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
  const navPath = useHudStore((s) => s.navPath);
  const fpsCap = useHudStore((s) => s.fpsCap);
  const cycleFpsCap = useHudStore((s) => s.cycleFpsCap);
  const [audioCfg, setAudioCfg] = useState<AudioSettings>(() => audioEngine.getSettings());
  const [viewMode, setViewMode] = useState<MinimapViewMode>('medium');

  const mapCfg = WORLD_MAPS[mapId];
  const isoMapData = useMemo(() => buildIsoMapData(mapId), [mapId]);

  const activeRadius = viewMode === 'close' ? 85 : 130;
  const pxPerMeter =
    viewMode === 'full'
      ? getIsoMapPixelsPerMeter(mapCfg.halfExtent, MINIMAP_SIZE)
      : MINIMAP_HALF / activeRadius;

  const project = (x: number, z: number): MapPoint2D =>
    viewMode === 'full'
      ? worldToIsoMapPoint(x, z, mapCfg.halfExtent, MINIMAP_SIZE)
      : worldToIsoRadarPoint(x, z, coords.x, coords.z, activeRadius, MINIMAP_SIZE);

  const selfMapPt = project(coords.x, coords.z);
  const selfHeadingDeg = yawToIsoMapHeadingDeg(playerYaw);
  const safeZonePt = project(mapCfg.safeZone.x, mapCfg.safeZone.z);
  const mapDiamondPoints = worldBoundsToIsoDiamondPoints(mapCfg.halfExtent, project);
  const projectedNavPath = buildProjectedNavPath(coords, navPath, project);

  return (
    <div className="inksnow-lacquer-panel relative flex w-68 flex-col items-center gap-1.5 rounded-2xl p-3">
      <CornerOrnaments tone="gold" />

      <div className="flex w-full items-center justify-between gap-2 text-xs">
        <button
          type="button"
          onClick={onOpenMap}
          className="inksnow-btn-ink rounded px-1.5 py-0.5 text-[10px] text-[#9ae3c8]"
          title="打开区域大地图 (M)"
        >
          大地图(M)
        </button>
        <div className="flex shrink-0 items-center gap-1">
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
        <div className="flex items-center gap-2">
          <span>同屏 {visiblePlayerCount} 人</span>
          <div className="flex items-center rounded-md border border-[rgba(216,178,108,0.28)] bg-[#0f171a]/90 p-0.5 text-[10px]">
            {VIEW_MODES.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setViewMode(m.key)}
                title={m.radius ? `以自身为中心半径 ${m.radius}m` : '2.5D 菱形全图'}
                className={`rounded px-1.5 py-0.5 leading-none transition ${
                  viewMode === m.key
                    ? 'bg-[#d9a74a] font-bold text-[#141a1d]'
                    : 'text-[#b6aa96] hover:text-[#fff8ea]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 2.5D 等距屏幕朝向对齐的实时地形雷达小地图 */}
      <div className="relative shrink-0 p-1">
        <span className="pointer-events-none absolute right-0 top-0 rounded bg-[#0c1416]/85 px-1 text-[9px] font-bold text-[#d9a74a]">
          北
        </span>
        <span className="pointer-events-none absolute bottom-0 right-0 rounded bg-[#0c1416]/85 px-1 text-[9px] text-[#948977]">
          东
        </span>
        <span className="pointer-events-none absolute bottom-0 left-0 rounded bg-[#0c1416]/85 px-1 text-[9px] text-[#948977]">
          南
        </span>
        <span className="pointer-events-none absolute left-0 top-0 rounded bg-[#0c1416]/85 px-1 text-[9px] text-[#948977]">
          西
        </span>

        <svg
          width={MINIMAP_SIZE}
          height={MINIMAP_SIZE}
          viewBox={`${-MINIMAP_HALF} ${-MINIMAP_HALF} ${MINIMAP_SIZE} ${MINIMAP_SIZE}`}
          onClick={(e) => {
            if (!onMinimapMove) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const svgX =
              ((e.clientX - rect.left) / Math.max(1, rect.width)) * MINIMAP_SIZE -
              MINIMAP_HALF;
            const svgY =
              ((e.clientY - rect.top) / Math.max(1, rect.height)) * MINIMAP_SIZE -
              MINIMAP_HALF;
            const worldPt =
              viewMode === 'full'
                ? isoMapPointToWorld(svgX, svgY, mapCfg.halfExtent, MINIMAP_SIZE)
                : isoRadarPointToWorld(
                    svgX,
                    svgY,
                    coords.x,
                    coords.z,
                    activeRadius,
                    MINIMAP_SIZE,
                    mapCfg.halfExtent,
                  );
            onMinimapMove(worldPt.x, worldPt.z);
          }}
          className="cursor-pointer rounded-xl border border-[rgba(216,178,108,0.42)] bg-[#0d1618] transition hover:border-[#f2cf82]"
        >
          <defs>
            <clipPath id="minimapClip">
              <rect
                x={-MINIMAP_HALF}
                y={-MINIMAP_HALF}
                width={MINIMAP_SIZE}
                height={MINIMAP_SIZE}
                rx={10}
              />
            </clipPath>
            <linearGradient id="minimapFacingCone" x1="0" y1="0" x2="0" y2="-1">
              <stop offset="0%" stopColor="rgba(242, 207, 130, 0.52)" />
              <stop offset="100%" stopColor="rgba(242, 207, 130, 0)" />
            </linearGradient>
          </defs>
          <title>左键点击小地图自动寻路（按 M 打开大地图 · 与 2.5D 画面方向一致）</title>

          <g clipPath="url(#minimapClip)">
            {/* 2.5D 地图边界菱形底板 */}
            <polygon
              points={mapDiamondPoints}
              fill="#172726"
              stroke="rgba(216, 178, 108, 0.34)"
              strokeWidth={1}
            />

            {/* 2.5D 地貌层：湿地、广场、营地、道路、溪流、木桥 */}
            {isoMapData.decals.map((d, idx) => {
              if (d.kind === 'creek' && d.points && d.points.length >= 2) {
                const pts = d.points
                  .map((p) => {
                    const mp = project(p.x, p.z);
                    return `${mp.mx.toFixed(1)},${mp.my.toFixed(1)}`;
                  })
                  .join(' ');
                return (
                  <polyline
                    key={`decal_${idx}`}
                    points={pts}
                    fill="none"
                    stroke="rgba(74, 178, 214, 0.62)"
                    strokeWidth={Math.max(2.2, d.w * pxPerMeter)}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              }

              const polyPts = worldRectToIsoPolygonPoints(d.x, d.z, d.w, d.d, project);
              if (d.kind === 'wetland') {
                return (
                  <polygon
                    key={`decal_${idx}`}
                    points={polyPts}
                    fill="rgba(88, 148, 102, 0.28)"
                  />
                );
              }
              if (d.kind === 'plaza' || d.kind === 'camp_pad') {
                return (
                  <polygon
                    key={`decal_${idx}`}
                    points={polyPts}
                    fill="rgba(208, 189, 154, 0.24)"
                    stroke="rgba(216, 178, 108, 0.25)"
                    strokeWidth={0.7}
                  />
                );
              }
              if (d.kind === 'road') {
                return (
                  <polygon
                    key={`decal_${idx}`}
                    points={polyPts}
                    fill="rgba(198, 178, 142, 0.26)"
                  />
                );
              }
              if (d.kind === 'creek') {
                return (
                  <polygon
                    key={`decal_${idx}`}
                    points={polyPts}
                    fill="rgba(74, 178, 214, 0.62)"
                  />
                );
              }
              if (d.kind === 'bridge') {
                return (
                  <polygon
                    key={`decal_${idx}`}
                    points={polyPts}
                    fill="rgba(176, 128, 76, 0.85)"
                  />
                );
              }
              return null;
            })}

            {/* 安全区范围 */}
            <circle
              cx={safeZonePt.mx}
              cy={safeZonePt.my}
              r={mapCfg.safeZone.radius * pxPerMeter}
              fill="rgba(94, 194, 220, 0.1)"
              stroke="rgba(94, 194, 220, 0.52)"
              strokeDasharray="2.5 2"
              strokeWidth={0.9}
            />

            {/* 2.5D 建筑与城门轮廓 */}
            {isoMapData.props
              .filter((p) => p.kind === 'building' || p.kind === 'gate')
              .map((p) => (
                <polygon
                  key={p.id}
                  points={worldRectToIsoPolygonPoints(
                    p.x,
                    p.z,
                    p.w,
                    p.d,
                    project,
                    p.rotationYaw ?? 0,
                  )}
                  fill="rgba(217, 167, 74, 0.34)"
                  stroke="rgba(242, 207, 130, 0.68)"
                  strokeWidth={0.7}
                />
              ))}

            {/* 驿碑 / 传送点 */}
            {isoMapData.gameObjects
              .filter((g) => g.kind === 'waypoint' || g.kind === 'portal')
              .map((g) => {
                const gp = project(g.x, g.z);
                return (
                  <polygon
                    key={g.id}
                    points={`${gp.mx},${gp.my - 3} ${gp.mx + 3},${gp.my} ${gp.mx},${gp.my + 3} ${gp.mx - 3},${gp.my}`}
                    fill="#6ec6a6"
                    stroke="#0c1416"
                    strokeWidth={0.6}
                  />
                );
              })}

            {/* 实时实体点位 */}
            {minimapDots.map((d) => {
              const pt = project(d.x, d.z);
              if (
                viewMode !== 'full' &&
                (Math.abs(pt.mx) > 90 || Math.abs(pt.my) > 90)
              ) {
                return null;
              }
              return (
                <g key={`${d.kind}_${d.id}`}>
                  {d.isBoss && (
                    <circle
                      cx={pt.mx}
                      cy={pt.my}
                      r={5}
                      fill="rgba(245, 158, 11, 0.25)"
                    />
                  )}
                  <circle
                    cx={pt.mx}
                    cy={pt.my}
                    r={
                      d.kind === 'npc'
                        ? 2.6
                        : d.kind === 'player'
                          ? 2.2
                          : d.isBoss
                            ? 3.2
                            : d.isAggressive
                              ? 1.9
                              : 1.8
                    }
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
                </g>
              );
            })}

            {/* 自动寻路实时路线与终点标记 */}
            {projectedNavPath && (
              <g className="pointer-events-none">
                <polyline
                  points={projectedNavPath.pointsAttr}
                  fill="none"
                  stroke="rgba(12, 20, 22, 0.78)"
                  strokeWidth={3.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <polyline
                  points={projectedNavPath.pointsAttr}
                  fill="none"
                  stroke="#7ef0c8"
                  strokeWidth={1.6}
                  strokeDasharray="3.5 2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle
                  cx={projectedNavPath.dest.mx}
                  cy={projectedNavPath.dest.my}
                  r={3.8}
                  fill="rgba(110, 198, 166, 0.28)"
                  stroke="#7ef0c8"
                  strokeWidth={1.1}
                />
                <circle
                  cx={projectedNavPath.dest.mx}
                  cy={projectedNavPath.dest.my}
                  r={1.7}
                  fill="#f2cf82"
                  stroke="#0c1416"
                  strokeWidth={0.6}
                />
              </g>
            )}

            {/* 本地玩家实时位置与 2.5D 屏幕朝向锥 */}
            <g transform={`translate(${selfMapPt.mx}, ${selfMapPt.my}) rotate(${selfHeadingDeg})`}>
              <path
                d="M 0 0 L -9.5 -18 A 20 20 0 0 1 9.5 -18 Z"
                fill="url(#minimapFacingCone)"
              />
              <path
                d="M 0 -5.6 L 4.1 4 L 0 1.8 L -4.1 4 Z"
                fill="#fffbf2"
                stroke="#c84333"
                strokeWidth={1.1}
                strokeLinejoin="round"
              />
            </g>
          </g>
        </svg>
      </div>

      <div className="flex w-full items-center justify-center pt-0.5">
        <span className="font-serif-wuxia truncate text-sm font-bold tracking-wider text-[#9ae3c8]">
          {mapCfg.name}
          {mapId === 'paragon_realm' && paragonTier ? ` · T${paragonTier}` : ''}
        </span>
      </div>
    </div>
  );
});
