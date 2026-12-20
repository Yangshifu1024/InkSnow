import { memo, useMemo, useState } from 'react';
import {
  WORLD_MAPS,
  buildIsoMapData,
  getSpawnZonesForMap,
  type MapId,
} from '@inksnow/shared';
import { audioEngine, type AudioSettings } from '../../audio/AudioEngine.js';
import { useHudStore } from '../../state/hudStore.js';
import {
  CALIBRATED_2TO1_MAPS,
  buildProjectedNavPath,
  computeCalibratedImageRect,
  getIsoMapPixelsPerMeter,
  isoMapPointToWorld,
  isoMapPointToWorld2To1,
  isoRadarPointToWorld,
  isoRadarPointToWorld2To1,
  worldBoundsToIsoDiamondPoints,
  worldRectToIsoPolygonPoints,
  worldToIsoMapPoint,
  worldToIsoMapPoint2To1,
  worldToIsoRadarPoint,
  worldToIsoRadarPoint2To1,
  yawToIsoMapHeadingDeg,
  type MapPoint2D,
} from './mapProjection.js';
import {
  CompassZoomIcon,
  MusicIcon,
  NavMedallionIcon,
  SoundIcon,
} from './WuxiaHudIcons.js';

interface MinimapCompassCardProps {
  mapId: MapId;
  paragonTier?: number;
  onOpenMap: () => void;
  onMinimapMove?: (x: number, z: number) => void;
}

type MinimapViewMode = 'close' | 'medium' | 'full';

const MINIMAP_SIZE = 166;
const MINIMAP_HALF = MINIMAP_SIZE / 2;
const MINIMAP_RADIUS = MINIMAP_HALF - 2;

const VIEW_MODES: ReadonlyArray<{ key: MinimapViewMode; label: string; radius?: number }> = [
  { key: 'close', label: '近', radius: 85 },
  { key: 'medium', label: '中', radius: 130 },
  { key: 'full', label: '全' },
];

const HAND_PAINTED_MINIMAPS: Partial<Record<MapId, string>> = {
  starter_village: './assets/iso/ui/starter_village_map.png',
  taoxi_road: './assets/iso/ui/taoxi_road_map.png',
  cuisong_forest: './assets/iso/ui/cuisong_forest_map.png',
  redmaple_valley: './assets/iso/ui/redmaple_valley_map.png',
  waterfall_plank: './assets/iso/ui/waterfall_plank_map.png',
  bamboo_mist: './assets/iso/ui/bamboo_mist_map.png',
  herb_marsh: './assets/iso/ui/herb_marsh_map.png',
  crimson_forge: './assets/iso/ui/crimson_forge_map.png',
  snowlisten_pass: './assets/iso/ui/snowlisten_pass_map.png',
  snow_summit: './assets/iso/ui/snow_summit_map.png',
  paragon_realm: './assets/iso/ui/paragon_realm_map.png',
};

/**
 * 方案 B 右上角圆形竹木玉盘罗盘小地图：
 * 青绿山水暖宣纸舆图 + 顶部木质飞檐牌匾 + 沿盘外缘 5 枚竹玉圆钮 + 极简坐标微标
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
  const currentFps = useHudStore((s) => s.currentFps);
  const cycleFpsCap = useHudStore((s) => s.cycleFpsCap);
  const [audioCfg, setAudioCfg] = useState<AudioSettings>(() => audioEngine.getSettings());
  const [viewMode, setViewMode] = useState<MinimapViewMode>('medium');

  const mapCfg = WORLD_MAPS[mapId];
  const isoMapData = useMemo(() => buildIsoMapData(mapId), [mapId]);
  const spawnZones = useMemo(() => getSpawnZonesForMap(mapId), [mapId]);
  const waypointObjects = useMemo(
    () => isoMapData.gameObjects.filter((g) => g.kind === 'waypoint' || g.kind === 'portal'),
    [isoMapData],
  );

  const activeMode = VIEW_MODES.find((m) => m.key === viewMode) ?? VIEW_MODES[1]!;
  const activeRadius = activeMode.radius ?? 130;
  const pxPerMeter =
    viewMode === 'full'
      ? getIsoMapPixelsPerMeter(mapCfg.halfExtent, MINIMAP_SIZE)
      : MINIMAP_HALF / activeRadius;

  const cycleViewMode = () => {
    setViewMode((cur) => (cur === 'close' ? 'medium' : cur === 'medium' ? 'full' : 'close'));
  };

  const calibrated2To1 = CALIBRATED_2TO1_MAPS[mapId];
  const project = (x: number, z: number): MapPoint2D =>
    viewMode === 'full'
      ? calibrated2To1
        ? worldToIsoMapPoint2To1(x, z, mapCfg.halfExtent, MINIMAP_SIZE)
        : worldToIsoMapPoint(x, z, mapCfg.halfExtent, MINIMAP_SIZE)
      : calibrated2To1
        ? worldToIsoRadarPoint2To1(x, z, coords.x, coords.z, activeRadius, MINIMAP_SIZE)
        : worldToIsoRadarPoint(x, z, coords.x, coords.z, activeRadius, MINIMAP_SIZE);

  const selfMapPt = project(coords.x, coords.z);
  const selfHeadingDeg = yawToIsoMapHeadingDeg(playerYaw);
  const safeZonePt = project(mapCfg.safeZone.x, mapCfg.safeZone.z);
  const paintedMinimapUrl = calibrated2To1?.url ?? HAND_PAINTED_MINIMAPS[mapId];
  const mapDiamondPoints = paintedMinimapUrl
    ? ''
    : worldBoundsToIsoDiamondPoints(mapCfg.halfExtent, project);
  const projectedNavPath = buildProjectedNavPath(coords, navPath, project);
  const paintedBounds = (() => {
    const ext = mapCfg.halfExtent;
    const pTop = project(-ext, -ext);
    const pRight = project(ext, -ext);
    const pBottom = project(ext, ext);
    const pLeft = project(-ext, ext);
    const minX = Math.min(pTop.mx, pRight.mx, pBottom.mx, pLeft.mx);
    const maxX = Math.max(pTop.mx, pRight.mx, pBottom.mx, pLeft.mx);
    const minY = Math.min(pTop.my, pRight.my, pBottom.my, pLeft.my);
    const maxY = Math.max(pTop.my, pRight.my, pBottom.my, pLeft.my);
    return calibrated2To1
      ? computeCalibratedImageRect(minX, maxX, minY, maxY, calibrated2To1.uv)
      : { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  })();

  return (
    <div className="relative flex flex-col items-center pt-3">
      {/* 顶部木质飞檐牌匾（显示地图名） */}
      <button
        type="button"
        onClick={onOpenMap}
        title="点击打开区域大地图 (M)"
        className="inksnow-compass-plaque font-serif-wuxia relative z-20 -mb-2.5 flex items-center gap-1.5 rounded-md px-3.5 py-0.5 text-[13px] font-bold tracking-widest transition hover:brightness-110"
      >
        <span className="h-1.5 w-1.5 rotate-45 bg-[#f2cf82]" />
        <span>
          {mapCfg.name}
          {mapId === 'paragon_realm' && paragonTier ? ` · T${paragonTier}` : ''}
        </span>
        <span className="h-1.5 w-1.5 rotate-45 bg-[#f2cf82]" />
      </button>

      {/* 圆形竹木玉盘罗盘本体 + 5 枚外缘卫星圆钮 */}
      <div className="relative flex h-[182px] w-[182px] items-center justify-center">
        {/* 外圈青玉雕花竹木盘框 */}
        <div
          className="relative flex h-[176px] w-[176px] items-center justify-center rounded-full border-[3px] border-[#6b5234] p-[2px] shadow-[0_0_0_1.5px_#d8be89,0_0_0_3px_#3f7c66,0_10px_24px_rgba(24,20,14,0.42)]"
          style={{
            background:
              'conic-gradient(from 0deg, #b89152, #e5cc96, #7a5c32, #d4b072, #8e6c3d, #b89152)',
          }}
        >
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
                  ? calibrated2To1
                    ? isoMapPointToWorld2To1(svgX, svgY, mapCfg.halfExtent, MINIMAP_SIZE)
                    : isoMapPointToWorld(svgX, svgY, mapCfg.halfExtent, MINIMAP_SIZE)
                  : calibrated2To1
                    ? isoRadarPointToWorld2To1(
                        svgX,
                        svgY,
                        coords.x,
                        coords.z,
                        activeRadius,
                        MINIMAP_SIZE,
                        mapCfg.halfExtent,
                      )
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
            className="cursor-pointer rounded-full bg-[#efe4cb] shadow-[inset_0_2px_10px_rgba(40,32,20,0.28)]"
          >
            <defs>
              <clipPath id="minimapCompassClip">
                <circle cx={0} cy={0} r={MINIMAP_RADIUS} />
              </clipPath>
              <linearGradient id="minimapFacingCone" x1="0" y1="0" x2="0" y2="-1">
                <stop offset="0%" stopColor="rgba(214, 152, 46, 0.56)" />
                <stop offset="100%" stopColor="rgba(214, 152, 46, 0)" />
              </linearGradient>
              <radialGradient id="minimapPaperVignette" cx="50%" cy="50%" r="55%">
                <stop offset="72%" stopColor="rgba(108, 86, 52, 0)" />
                <stop offset="100%" stopColor="rgba(86, 68, 42, 0.34)" />
              </radialGradient>
            </defs>
            <title>左键点击小地图自动寻路（按 M 打开古卷大地图 · 与 2.5D 画面方向一致）</title>

            <g clipPath="url(#minimapCompassClip)">
              {/* 宣纸底纹 */}
              <image
                href="./assets/iso/ui/xuan_paper_map_bg.png"
                x={-MINIMAP_HALF}
                y={-MINIMAP_HALF}
                width={MINIMAP_SIZE}
                height={MINIMAP_SIZE}
                preserveAspectRatio="xMidYMid slice"
              />

              {paintedMinimapUrl ? (
                /* 1:1 真实坐标对齐的青绿山水手绘宣纸舆图底图 */
                <image
                  href={paintedMinimapUrl}
                  x={paintedBounds.x}
                  y={paintedBounds.y}
                  width={paintedBounds.w}
                  height={paintedBounds.h}
                  preserveAspectRatio="none"
                />
              ) : (
                <>
                  {/* 2.5D 地图边界菱形（青绿山水暖草底色） */}
                  <polygon
                    points={mapDiamondPoints}
                    fill="rgba(182, 206, 154, 0.58)"
                    stroke="rgba(79, 114, 78, 0.58)"
                    strokeWidth={1.2}
                  />

                  {/* 生态刷怪区淡彩印记（竹林 / 松坡 / 湿地） */}
                  {spawnZones.map((sz) => {
                    const cx = (sz.xMin + sz.xMax) * 0.5;
                    const cz = (sz.zMin + sz.zMax) * 0.5;
                    const w = Math.max(8, sz.xMax - sz.xMin);
                    const d = Math.max(8, sz.zMax - sz.zMin);
                    const polyPts = worldRectToIsoPolygonPoints(cx, cz, w, d, project);
                    const isBamboo =
                      sz.id === 'sv_boar_se' ||
                      sz.id === 'sv_boar_sw' ||
                      sz.name.includes('竹');
                    const isPine = sz.name.includes('松');
                    return (
                      <polygon
                        key={`mini_sz_${sz.id}`}
                        points={polyPts}
                        fill={
                          isBamboo
                            ? 'rgba(102, 162, 112, 0.34)'
                            : isPine
                              ? 'rgba(84, 132, 102, 0.28)'
                              : 'rgba(176, 188, 132, 0.2)'
                        }
                      />
                    );
                  })}

                  {/* 2.5D 地貌层：湿地、广场、道路、溪流、木桥 */}
                  {isoMapData.decals.map((d, idx) => {
                    if (d.kind === 'creek' && d.points && d.points.length >= 2) {
                      const pts = d.points
                        .map((p) => {
                          const mp = project(p.x, p.z);
                          return `${mp.mx.toFixed(1)},${mp.my.toFixed(1)}`;
                        })
                        .join(' ');
                      const strokeW = Math.max(2.6, d.w * pxPerMeter);
                      return (
                        <g key={`decal_${idx}`}>
                          <polyline
                            points={pts}
                            fill="none"
                            stroke="#4f8b92"
                            strokeWidth={strokeW + 1.4}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            opacity={0.7}
                          />
                          <polyline
                            points={pts}
                            fill="none"
                            stroke="#7ec4cc"
                            strokeWidth={strokeW}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </g>
                      );
                    }

                    const polyPts = worldRectToIsoPolygonPoints(d.x, d.z, d.w, d.d, project);
                    if (d.kind === 'wetland') {
                      return (
                        <polygon
                          key={`decal_${idx}`}
                          points={polyPts}
                          fill="rgba(116, 168, 118, 0.38)"
                        />
                      );
                    }
                    if (d.kind === 'plaza' || d.kind === 'camp_pad') {
                      return (
                        <polygon
                          key={`decal_${idx}`}
                          points={polyPts}
                          fill="rgba(229, 212, 174, 0.82)"
                          stroke="rgba(146, 120, 82, 0.42)"
                          strokeWidth={0.7}
                        />
                      );
                    }
                    if (d.kind === 'road') {
                      return (
                        <polygon
                          key={`decal_${idx}`}
                          points={polyPts}
                          fill="rgba(224, 206, 168, 0.78)"
                        />
                      );
                    }
                    if (d.kind === 'creek') {
                      return (
                        <polygon
                          key={`decal_${idx}`}
                          points={polyPts}
                          fill="#7ec4cc"
                        />
                      );
                    }
                    if (d.kind === 'bridge') {
                      return (
                        <polygon
                          key={`decal_${idx}`}
                          points={polyPts}
                          fill="#b85d3d"
                          stroke="#592817"
                          strokeWidth={0.65}
                        />
                      );
                    }
                    return null;
                  })}

                  {/* 青瓦古风建筑与城门轮廓 */}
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
                        fill="#4f6b73"
                        stroke="#28393e"
                        strokeWidth={0.7}
                      />
                    ))}
                </>
              )}

              {/* 安全区淡青云虚线环 */}
              <circle
                cx={safeZonePt.mx}
                cy={safeZonePt.my}
                r={mapCfg.safeZone.radius * pxPerMeter}
                fill="rgba(90, 176, 176, 0.06)"
                stroke="rgba(54, 130, 146, 0.56)"
                strokeDasharray="3 2.5"
                strokeWidth={0.95}
              />

              {/* 驿碑 / 传送点 */}
              {waypointObjects.map((g) => {
                  const gp = project(g.x, g.z);
                  return (
                    <polygon
                      key={g.id}
                      points={`${gp.mx},${gp.my - 3.6} ${gp.mx + 3.6},${gp.my} ${gp.mx},${gp.my + 3.6} ${gp.mx - 3.6},${gp.my}`}
                      fill="#2fa184"
                      stroke="#fff7e2"
                      strokeWidth={0.8}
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
                        fill="rgba(210, 74, 46, 0.28)"
                      />
                    )}
                    <circle
                      cx={pt.mx}
                      cy={pt.my}
                      r={
                        d.kind === 'npc'
                          ? 2.8
                          : d.kind === 'player'
                            ? 2.3
                            : d.isBoss
                              ? 3.3
                              : 1.9
                      }
                      fill={
                        d.kind === 'npc'
                          ? '#e0a42b'
                          : d.kind === 'player'
                            ? '#277fa2'
                            : d.isBoss
                              ? '#c43a24'
                              : d.isAggressive
                                ? '#cf4f38'
                                : '#3f8a62'
                      }
                      stroke={d.kind === 'npc' || d.isBoss ? '#3b240c' : 'rgba(255,250,238,0.65)'}
                      strokeWidth={d.kind === 'npc' || d.isBoss ? 0.7 : 0.45}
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
                    stroke="rgba(28, 54, 46, 0.65)"
                    strokeWidth={3.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polyline
                    points={projectedNavPath.pointsAttr}
                    fill="none"
                    stroke="#63e5b8"
                    strokeWidth={1.7}
                    strokeDasharray="3.5 2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle
                    cx={projectedNavPath.dest.mx}
                    cy={projectedNavPath.dest.my}
                    r={4}
                    fill="rgba(99, 229, 184, 0.34)"
                    stroke="#246e55"
                    strokeWidth={1.1}
                  />
                  <circle
                    cx={projectedNavPath.dest.mx}
                    cy={projectedNavPath.dest.my}
                    r={1.8}
                    fill="#f2cf82"
                    stroke="#36220a"
                    strokeWidth={0.6}
                  />
                </g>
              )}

              {/* 本地玩家实时位置与 2.5D 屏幕朝向锥 */}
              <g transform={`translate(${selfMapPt.mx}, ${selfMapPt.my}) rotate(${selfHeadingDeg})`}>
                <path
                  d="M 0 0 L -10 -19 A 21 21 0 0 1 10 -19 Z"
                  fill="url(#minimapFacingCone)"
                />
                <path
                  d="M 0 -5.8 L 4.3 4.1 L 0 1.8 L -4.3 4.1 Z"
                  fill="#fffaf0"
                  stroke="#b83324"
                  strokeWidth={1.2}
                  strokeLinejoin="round"
                />
              </g>

              {/* 宣纸边缘微暗晕圈 */}
              <circle
                cx={0}
                cy={0}
                r={MINIMAP_RADIUS}
                fill="url(#minimapPaperVignette)"
                className="pointer-events-none"
              />
            </g>

            {/* 罗盘方位微字（严格对齐 2.5D 等距 45° 方位） */}
            <g className="pointer-events-none font-bold" fontSize={8.5} textAnchor="middle">
              <text
                x={50}
                y={-47}
                fill="#9e2a1f"
                stroke="rgba(255,250,236,0.9)"
                strokeWidth={2}
                paintOrder="stroke"
              >
                北
              </text>
              <text
                x={50}
                y={53}
                fill="#4a3c2b"
                stroke="rgba(255,250,236,0.85)"
                strokeWidth={1.8}
                paintOrder="stroke"
              >
                东
              </text>
              <text
                x={-50}
                y={53}
                fill="#4a3c2b"
                stroke="rgba(255,250,236,0.85)"
                strokeWidth={1.8}
                paintOrder="stroke"
              >
                南
              </text>
              <text
                x={-50}
                y={-47}
                fill="#4a3c2b"
                stroke="rgba(255,250,236,0.85)"
                strokeWidth={1.8}
                paintOrder="stroke"
              >
                西
              </text>
            </g>
          </svg>
        </div>

        {/* 沿圆形罗盘外缘弧线排布的 5 枚竹玉小圆钮 */}
        <button
          type="button"
          onClick={onOpenMap}
          title="打开古卷大地图 (M)"
          className="inksnow-hud-medallion absolute -right-1 top-3 z-20 flex h-7 w-7 items-center justify-center rounded-full"
        >
          <NavMedallionIcon icon="map" className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={cycleViewMode}
          title={`切换小地图视野（当前：${activeMode.label}${activeMode.radius ? ` ${activeMode.radius}m` : ' 全图'}）`}
          className="inksnow-hud-medallion absolute -right-2.5 top-[58px] z-20 flex h-7 w-7 items-center justify-center rounded-full"
        >
          <CompassZoomIcon className="h-3.5 w-3.5" />
          <span className="absolute -bottom-1 -right-0.5 rounded bg-[#f8f0dc] px-1 text-[8px] font-bold leading-tight text-[#2a1f12] shadow-sm">
            {activeMode.label}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setAudioCfg(audioEngine.toggleMute())}
          title={audioCfg.muted ? '开启战斗与交易音效' : '静音音效'}
          className={`absolute -right-1 bottom-[26px] z-20 flex h-7 w-7 items-center justify-center rounded-full ${
            audioCfg.muted ? 'inksnow-hud-medallion-paper' : 'inksnow-hud-medallion'
          }`}
        >
          <SoundIcon muted={audioCfg.muted} className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setAudioCfg(audioEngine.toggleBgm())}
          title="开关五声音阶江湖雅乐"
          className={`absolute bottom-0 right-[34px] z-20 flex h-7 w-7 items-center justify-center rounded-full ${
            audioCfg.bgmEnabled && !audioCfg.muted
              ? 'inksnow-hud-medallion-active'
              : 'inksnow-hud-medallion-paper'
          }`}
        >
          <MusicIcon active={audioCfg.bgmEnabled && !audioCfg.muted} className="h-3.5 w-3.5" />
        </button>

        <div className="absolute bottom-0 left-[28px] z-20 flex flex-col items-center gap-0.5">
          <div
            data-testid="live-fps-badge"
            className={`pointer-events-none whitespace-nowrap rounded-full border border-[rgba(107,82,52,0.42)] bg-[#f7efdc]/92 px-1.5 py-[2px] text-[9px] font-bold leading-none tabular-nums shadow-sm ${
              currentFps >= 50
                ? 'text-[#2d6a4f]'
                : currentFps >= 30
                  ? 'text-[#b45309]'
                  : currentFps > 0
                    ? 'text-[#b91c1c]'
                    : 'text-[#6b5a42]'
            }`}
          >
            {currentFps > 0 ? `${currentFps} FPS` : '-- FPS'}
          </div>
          <button
            type="button"
            onClick={cycleFpsCap}
            title="切换渲染帧率上限（120帧 / 原刷 / 60帧）"
            className="inksnow-hud-medallion-paper flex h-7 w-9 items-center justify-center rounded-full text-[9px] font-bold leading-none tabular-nums"
          >
            {fpsCap === 0 ? '原刷' : `${fpsCap}`}
          </button>
        </div>
      </div>

      {/* 盘底极简半透明坐标与同屏人数水印 */}
      <div className="mt-1 flex items-center gap-1.5 rounded-full border border-[rgba(107,82,52,0.38)] bg-[#f7efdc]/94 px-2.5 py-0.5 text-[10px] font-semibold text-[#3f311f] shadow-sm">
        <span className="tabular-nums">
          ({coords.x}, {coords.z})
        </span>
        <span className="text-[#9e8a6b]">·</span>
        <span className="tabular-nums">同屏 {visiblePlayerCount} 人</span>
      </div>
    </div>
  );
});
