import { useEffect, useMemo, useState } from 'react';
import {
  MAP_ORDER,
  MONSTER_TEMPLATES,
  WORLD_MAPS,
  buildIsoMapData,
  getNpcsForMap,
  getSpawnZonesForMap,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';
import {
  buildProjectedNavPath,
  formatCompassDirection,
  getIsoMapPixelsPerMeter,
  isoMapPointToWorld,
  worldBoundsToIsoDiamondPoints,
  worldRectToIsoPolygonPoints,
  worldToIsoMapPoint,
  yawToIsoMapHeadingDeg,
  yawToMapHeadingDeg,
} from '../components/mapProjection.js';

const LARGE_MAP_SIZE = 500;
const LARGE_MAP_HALF = LARGE_MAP_SIZE / 2;

const PARADIGM_LABELS: Record<string, string> = {
  city: '主城枢纽',
  A: '中心营地 · 四向环带',
  B: '南麓营地 · 纵深推进',
  C: '盘山雪阶 · 绝巅双台',
  paragon: '公共无限秘境 · 同层共战',
};

const ZONE_LABEL_OFFSETS: Record<string, { dx: number; dy: number }> = {
  sv_wolf_west_1: { dx: -24, dy: 8 },
  sv_wolf_west_2: { dx: -20, dy: -14 },
  sv_wolf_west_3: { dx: 26, dy: 2 },
  sv_wolf_west_4: { dx: -16, dy: 18 },
};

const NPC_LABEL_OFFSETS: Record<string, { dx: number; dy: number }> = {
  shen_qingya: { dx: 0, dy: -18 },
  gu_qingchuan: { dx: -22, dy: -6 },
  lie_qianshan: { dx: 22, dy: -6 },
  qian_manguan: { dx: 20, dy: 12 },
  tie_qianchui: { dx: -22, dy: 12 },
  liu_ruyan: { dx: -18, dy: 14 },
  su_jinniang: { dx: -24, dy: -14 },
  shen_xingyuan: { dx: 24, dy: -14 },
};

interface WorldMapModalProps {
  onMoveToWorld?: (x: number, z: number) => void;
}

/**
 * 方案 B 双轴宣纸古卷大地图：
 * - 当前区域：2.5D 菱形青绿山水手绘宣纸舆图 + 实时晴玉寻路虚线 + 无缝竹纹宣纸边栏
 * - 九州十域：《九州十域山河舆图》水墨底衬 + 城池传送卷卡 + 无极雪境层数选择
 */
export function WorldMapModal({ onMoveToWorld }: WorldMapModalProps) {
  const { self, coords, playerYaw, minimapDots, navPath, worldMapInitialTab, setActiveModal } =
    useHudStore();
  const [activeTab, setActiveTab] = useState<'zone' | 'world'>(worldMapInitialTab);

  useEffect(() => {
    setActiveTab(worldMapInitialTab);
  }, [worldMapInitialTab]);

  const [hoverWorld, setHoverWorld] = useState<{ x: number; z: number } | null>(null);
  const [selectedTier, setSelectedTier] = useState<number>(
    Math.max(1, self?.paragonTier || 1),
  );

  const mapId = self?.mapId ?? 'starter_village';
  const mapCfg = WORLD_MAPS[mapId];
  const zoneNpcs = useMemo(() => getNpcsForMap(mapId), [mapId]);
  const spawnZones = useMemo(() => getSpawnZonesForMap(mapId), [mapId]);
  const isoMapData = useMemo(() => buildIsoMapData(mapId), [mapId]);

  if (!self) return null;

  const isoScale = getIsoMapPixelsPerMeter(mapCfg.halfExtent, LARGE_MAP_SIZE);
  const project = (x: number, z: number) =>
    worldToIsoMapPoint(x, z, mapCfg.halfExtent, LARGE_MAP_SIZE);

  const selfMapPt = project(coords.x, coords.z);
  const selfIsoHeadingDeg = yawToIsoMapHeadingDeg(playerYaw);
  const compassBearingDeg = yawToMapHeadingDeg(playerYaw);
  const compassDirLabel = formatCompassDirection(playerYaw);
  const safeZonePt = project(mapCfg.safeZone.x, mapCfg.safeZone.z);
  const projectedNavPath = buildProjectedNavPath(coords, navPath, project);
  const activeDest = navPath.length > 0 ? navPath[navPath.length - 1]! : null;
  const mapDiamondPoints = worldBoundsToIsoDiamondPoints(mapCfg.halfExtent, project);
  const gridSteps = [-200, -100, 0, 100, 200].filter(
    (v) => Math.abs(v) < mapCfg.halfExtent,
  );

  const navigateTo = (x: number, z: number) => {
    onMoveToWorld?.(x, z);
  };

  const clientPointToWorld = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX =
      ((e.clientX - rect.left) / Math.max(1, rect.width)) * LARGE_MAP_SIZE - LARGE_MAP_HALF;
    const svgY =
      ((e.clientY - rect.top) / Math.max(1, rect.height)) * LARGE_MAP_SIZE - LARGE_MAP_HALF;
    return isoMapPointToWorld(svgX, svgY, mapCfg.halfExtent, LARGE_MAP_SIZE);
  };

  return (
    <ModalFrame
      title={
        activeTab === 'zone'
          ? `${mapCfg.name}${self.mapId === 'paragon_realm' && self.paragonTier ? ` · T${self.paragonTier}` : ''} · 区域大地图`
          : '墨雪九州 · 十域与无极雪境舆图'
      }
      subtitle={
        activeTab === 'zone'
          ? '左键点击地图任意位置或右侧人物 / 刷怪区可自动寻路，与 2.5D 画面方向 1:1 对齐（右上为正北 -Z）'
          : '完成 Lv.10 一转分宗后可经由驿站传送阵前往江湖十域与巅峰「无极雪境」'
      }
      sealText="舆图"
      sealTone="vermilion"
      maxWidthClass="max-w-5xl"
      closeLabel="关闭 (M)"
      headerActions={
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('zone')}
            className={`rounded-t-lg border-x border-t px-3 py-1.5 text-xs font-bold transition ${
              activeTab === 'zone'
                ? 'inksnow-btn-jade border-[#2c5d4b]'
                : 'inksnow-paper-btn border-[#96774d] text-[#4c3c29]'
            }`}
          >
            当前区域大地图
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('world')}
            className={`rounded-t-lg border-x border-t px-3 py-1.5 text-xs font-bold transition ${
              activeTab === 'world'
                ? 'inksnow-btn-gold border-[#9e7221]'
                : 'inksnow-paper-btn border-[#96774d] text-[#4c3c29]'
            }`}
          >
            九州十域传送
          </button>
        </div>
      }
      onClose={() => setActiveModal(null)}
    >
      {activeTab === 'zone' ? (
        <div className="inksnow-scroll flex flex-1 flex-col overflow-y-auto lg:flex-row">
          {/* 左侧 70%：青绿山水宣纸古卷大地图画布 */}
          <div className="flex flex-1 flex-col justify-between p-4 lg:p-5">
            <div className="relative overflow-hidden rounded-xl border border-[rgba(107,82,52,0.36)] bg-[#f2e8d0]/80 p-2.5 shadow-[inset_0_2px_10px_rgba(92,70,40,0.14)]">
              {/* 四角书法方位标 */}
              <span className="pointer-events-none absolute right-3 top-2 z-10 text-center leading-tight">
                <span className="font-serif-wuxia block text-sm font-bold text-[#9e2a1f]">北</span>
                <span className="text-[9px] font-semibold text-[#6f5d47]">(-Z)</span>
              </span>
              <span className="pointer-events-none absolute bottom-2 right-3 z-10 text-center leading-tight">
                <span className="font-serif-wuxia block text-sm font-bold text-[#4a3c2b]">东</span>
                <span className="text-[9px] font-semibold text-[#6f5d47]">(+X)</span>
              </span>
              <span className="pointer-events-none absolute bottom-2 left-3 z-10 text-center leading-tight">
                <span className="font-serif-wuxia block text-sm font-bold text-[#4a3c2b]">南</span>
                <span className="text-[9px] font-semibold text-[#6f5d47]">(+Z)</span>
              </span>
              <span className="pointer-events-none absolute left-3 top-2 z-10 text-center leading-tight">
                <span className="font-serif-wuxia block text-sm font-bold text-[#4a3c2b]">西</span>
                <span className="text-[9px] font-semibold text-[#6f5d47]">(-X)</span>
              </span>

              <svg
                viewBox={`${-LARGE_MAP_HALF} ${-LARGE_MAP_HALF} ${LARGE_MAP_SIZE} ${LARGE_MAP_SIZE}`}
                onClick={(e) => {
                  const pt = clientPointToWorld(e);
                  navigateTo(pt.x, pt.z);
                }}
                onPointerMove={(e) => {
                  const pt = clientPointToWorld(e);
                  setHoverWorld({
                    x: Math.round(pt.x),
                    z: Math.round(pt.z),
                  });
                }}
                onPointerLeave={() => setHoverWorld(null)}
                className="mx-auto aspect-square w-full max-w-[530px] cursor-crosshair"
              >
                <defs>
                  <linearGradient id="worldMapFacingCone" x1="0" y1="0" x2="0" y2="-1">
                    <stop offset="0%" stopColor="rgba(214, 152, 46, 0.56)" />
                    <stop offset="100%" stopColor="rgba(214, 152, 46, 0)" />
                  </linearGradient>
                  <linearGradient id="wmLandGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="rgba(168, 198, 148, 0.72)" />
                    <stop offset="50%" stopColor="rgba(196, 214, 166, 0.78)" />
                    <stop offset="100%" stopColor="rgba(154, 188, 138, 0.72)" />
                  </linearGradient>
                </defs>

                {/* 2.5D 菱形宣纸青绿舆图底板 */}
                <polygon
                  points={mapDiamondPoints}
                  fill="url(#wmLandGrad)"
                  stroke="#6b5234"
                  strokeWidth={2}
                />

                {/* 极淡古风经纬虚线 */}
                {gridSteps.map((v) => {
                  const xA = project(v, -mapCfg.halfExtent);
                  const xB = project(v, mapCfg.halfExtent);
                  const zA = project(-mapCfg.halfExtent, v);
                  const zB = project(mapCfg.halfExtent, v);
                  return (
                    <g
                      key={v}
                      stroke="rgba(96, 78, 52, 0.14)"
                      strokeDasharray={v === 0 ? undefined : '4 5'}
                      strokeWidth={v === 0 ? 1.1 : 0.75}
                      className="pointer-events-none"
                    >
                      <line x1={xA.mx} y1={xA.my} x2={xB.mx} y2={xB.my} />
                      <line x1={zA.mx} y1={zA.my} x2={zB.mx} y2={zB.my} />
                    </g>
                  );
                })}

                {/* 刷怪生态区柔和青绿晕染（竹林 / 松林 / 山坡） */}
                <g className="pointer-events-none">
                  {spawnZones.map((zone) => {
                    const cx = (zone.xMin + zone.xMax) * 0.5;
                    const cz = (zone.zMin + zone.zMax) * 0.5;
                    const zw = Math.max(8, Math.abs(zone.xMax - zone.xMin));
                    const zd = Math.max(8, Math.abs(zone.zMax - zone.zMin));
                    const center = project(cx, cz);
                    const polyPts = worldRectToIsoPolygonPoints(cx, cz, zw, zd, project);
                    const tpl = MONSTER_TEMPLATES[zone.monsterId];
                    const isAggr = Boolean(tpl && tpl.aggroRange > 0);
                    const isBamboo =
                      zone.id === 'sv_boar_se' ||
                      zone.id === 'sv_boar_sw' ||
                      zone.name.includes('竹');
                    const isPine = zone.name.includes('松');
                    return (
                      <g key={`eco_${zone.id}`}>
                        <polygon
                          points={polyPts}
                          fill={
                            isBamboo
                              ? 'rgba(92, 152, 102, 0.34)'
                              : isPine
                                ? 'rgba(72, 122, 92, 0.28)'
                                : isAggr
                                  ? 'rgba(196, 118, 86, 0.16)'
                                  : 'rgba(116, 168, 122, 0.18)'
                          }
                          stroke={
                            isAggr ? 'rgba(176, 72, 52, 0.38)' : 'rgba(66, 118, 84, 0.36)'
                          }
                          strokeDasharray="3.5 3"
                          strokeWidth={0.9}
                        />
                        {isBamboo && (
                          <g transform={`translate(${center.mx - 12}, ${center.my - 10})`} opacity={0.45}>
                            <path d="M0 14V0M6 14V2M12 14V1" stroke="#2d5f41" strokeWidth="1.3" strokeLinecap="round" />
                            <path d="M-2 5l4-2M4 7l4-2M10 4l4-2" stroke="#2d5f41" strokeWidth="1.1" strokeLinecap="round" />
                          </g>
                        )}
                        {isPine && (
                          <g transform={`translate(${center.mx + 14}, ${center.my - 12})`} opacity={0.4}>
                            <path d="M0 12L4 2L8 12ZM-6 14L-2 6L2 14Z" fill="#2d5742" />
                          </g>
                        )}
                      </g>
                    );
                  })}
                </g>

                {/* 全域 2.5D 地貌与路网（湿地、广场、营地、道路、溪流、朱栏拱桥） */}
                <g className="pointer-events-none">
                  {isoMapData.decals.map((d, idx) => {
                    if (d.kind === 'creek' && d.points && d.points.length >= 2) {
                      const pts = d.points
                        .map((p) => {
                          const mp = project(p.x, p.z);
                          return `${mp.mx.toFixed(1)},${mp.my.toFixed(1)}`;
                        })
                        .join(' ');
                      const strokeW = Math.max(5.5, d.w * isoScale);
                      return (
                        <g key={`wm_decal_${idx}`}>
                          <polyline
                            points={pts}
                            fill="none"
                            stroke="#4d868c"
                            strokeWidth={strokeW + 2.2}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            opacity={0.75}
                          />
                          <polyline
                            points={pts}
                            fill="none"
                            stroke="#80c7ce"
                            strokeWidth={strokeW}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <polyline
                            points={pts}
                            fill="none"
                            stroke="rgba(232, 250, 252, 0.55)"
                            strokeWidth={Math.max(1.2, strokeW * 0.25)}
                            strokeDasharray="10 14"
                            strokeLinecap="round"
                          />
                        </g>
                      );
                    }
                    const polyPts = worldRectToIsoPolygonPoints(d.x, d.z, d.w, d.d, project);
                    if (d.kind === 'wetland') {
                      return (
                        <polygon
                          key={`wm_decal_${idx}`}
                          points={polyPts}
                          fill="rgba(116, 168, 118, 0.36)"
                        />
                      );
                    }
                    if (d.kind === 'plaza' || d.kind === 'camp_pad') {
                      return (
                        <polygon
                          key={`wm_decal_${idx}`}
                          points={polyPts}
                          fill="rgba(232, 214, 178, 0.88)"
                          stroke="rgba(136, 108, 68, 0.45)"
                          strokeWidth={0.95}
                        />
                      );
                    }
                    if (d.kind === 'road') {
                      return (
                        <polygon
                          key={`wm_decal_${idx}`}
                          points={polyPts}
                          fill="rgba(226, 208, 170, 0.82)"
                        />
                      );
                    }
                    if (d.kind === 'creek') {
                      return (
                        <polygon
                          key={`wm_decal_${idx}`}
                          points={polyPts}
                          fill="#80c7ce"
                        />
                      );
                    }
                    if (d.kind === 'bridge') {
                      return (
                        <polygon
                          key={`wm_decal_${idx}`}
                          points={polyPts}
                          fill="#b85b3a"
                          stroke="#592817"
                          strokeWidth={1}
                        />
                      );
                    }
                    return null;
                  })}

                  {/* 青瓦建筑与城门 */}
                  {isoMapData.props
                    .filter((p) => p.kind === 'building' || p.kind === 'gate')
                    .map((p) => {
                      const center = project(p.x, p.z);
                      return (
                        <g key={p.id}>
                          <polygon
                            points={worldRectToIsoPolygonPoints(
                              p.x,
                              p.z,
                              p.w,
                              p.d,
                              project,
                              p.rotationYaw ?? 0,
                            )}
                            fill="#4d6870"
                            stroke="#27393e"
                            strokeWidth={1.1}
                          />
                          {p.kind === 'building' && p.label && (
                            <text
                              x={center.mx}
                              y={center.my + 3}
                              textAnchor="middle"
                              fontSize={8.2}
                              fontWeight={700}
                              fill="#241b12"
                              stroke="rgba(250, 243, 226, 0.92)"
                              strokeWidth={2.6}
                              paintOrder="stroke"
                            >
                              {p.label}
                            </text>
                          )}
                        </g>
                      );
                    })}

                  {/* 驿碑 / 传送点 */}
                  {isoMapData.gameObjects
                    .filter((g) => g.kind === 'waypoint' || g.kind === 'portal')
                    .map((g) => {
                      const gp = project(g.x, g.z);
                      return (
                        <g key={g.id}>
                          <polygon
                            points={`${gp.mx},${gp.my - 5.5} ${gp.mx + 5.5},${gp.my} ${gp.mx},${gp.my + 5.5} ${gp.mx - 5.5},${gp.my}`}
                            fill="#2e9d81"
                            stroke="#fff7e2"
                            strokeWidth={1.2}
                          />
                          <text
                            x={gp.mx}
                            y={gp.my + 13}
                            textAnchor="middle"
                            fontSize={8}
                            fontWeight={700}
                            fill="#1d5f49"
                            stroke="rgba(250, 243, 226, 0.92)"
                            strokeWidth={2.2}
                            paintOrder="stroke"
                          >
                            {g.name}
                          </text>
                        </g>
                      );
                    })}
                </g>

                {/* 刷怪分区书法印签名称 */}
                {spawnZones.map((zone) => {
                  const cx = (zone.xMin + zone.xMax) * 0.5;
                  const cz = (zone.zMin + zone.zMax) * 0.5;
                  const center = project(cx, cz);
                  const tpl = MONSTER_TEMPLATES[zone.monsterId];
                  const isAggr = Boolean(tpl && tpl.aggroRange > 0);
                  const offset = ZONE_LABEL_OFFSETS[zone.id] ?? { dx: 0, dy: 0 };
                  return (
                    <g key={`lbl_${zone.id}`} className="pointer-events-none">
                      <text
                        x={center.mx + offset.dx}
                        y={center.my - 2 + offset.dy}
                        textAnchor="middle"
                        fontSize={8.2}
                        fontWeight={700}
                        fill={isAggr ? '#8e281d' : '#1f543d'}
                        stroke="rgba(251, 245, 230, 0.92)"
                        strokeWidth={2.6}
                        paintOrder="stroke"
                      >
                        {zone.name}
                      </text>
                      {tpl && (
                        <text
                          x={center.mx + offset.dx}
                          y={center.my + 8 + offset.dy}
                          textAnchor="middle"
                          fontSize={7.2}
                          fontWeight={600}
                          fill="#4d3d2c"
                          stroke="rgba(251, 245, 230, 0.9)"
                          strokeWidth={2.2}
                          paintOrder="stroke"
                        >
                          {tpl.name} Lv.{tpl.level}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* 安全区青云虚线环 */}
                <g className="pointer-events-none">
                  <circle
                    cx={safeZonePt.mx}
                    cy={safeZonePt.my}
                    r={mapCfg.safeZone.radius * isoScale}
                    fill="rgba(88, 178, 186, 0.08)"
                    stroke="#2d7f91"
                    strokeDasharray="6 4"
                    strokeWidth={1.5}
                    opacity={0.78}
                  />
                  <text
                    x={safeZonePt.mx}
                    y={safeZonePt.my - mapCfg.safeZone.radius * isoScale + 12}
                    textAnchor="middle"
                    fontSize={9}
                    fontWeight={700}
                    fill="#1b5e70"
                    stroke="rgba(251, 245, 230, 0.94)"
                    strokeWidth={2.6}
                    paintOrder="stroke"
                  >
                    安全区 R={mapCfg.safeZone.radius}m
                  </text>
                </g>

                {/* 实时怪物、首领与其他侠客 */}
                {minimapDots
                  .filter((d) => d.kind !== 'npc')
                  .map((d) => {
                    const pt = project(d.x, d.z);
                    return (
                      <circle
                        key={`${d.kind}_${d.id}`}
                        cx={pt.mx}
                        cy={pt.my}
                        r={d.kind === 'player' ? 4 : d.isBoss ? 5.2 : 2.7}
                        fill={
                          d.kind === 'player'
                            ? '#277fa2'
                            : d.isBoss
                              ? '#c43a24'
                              : d.isAggressive
                                ? '#cf4f38'
                                : '#3f8a62'
                        }
                        stroke="#fff8e8"
                        strokeWidth={0.9}
                      >
                        <title>{d.name}</title>
                      </circle>
                    );
                  })}

                {/* 固定 NPC 暖金灯标与深墨名牌 */}
                {zoneNpcs.map((npc) => {
                  const pt = project(npc.x, npc.z);
                  const noff = NPC_LABEL_OFFSETS[npc.id] ?? { dx: 0, dy: -9 };
                  return (
                    <g
                      key={npc.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        navigateTo(npc.x, npc.z);
                      }}
                      className="cursor-pointer"
                    >
                      <circle
                        cx={pt.mx}
                        cy={pt.my}
                        r={5}
                        fill="#e6a82e"
                        stroke="#4c2e0a"
                        strokeWidth={1.3}
                      />
                      <circle cx={pt.mx} cy={pt.my} r={1.8} fill="#fff8de" />
                      <text
                        x={pt.mx + noff.dx}
                        y={pt.my + noff.dy}
                        textAnchor="middle"
                        fontSize={8.5}
                        fontWeight={700}
                        fill="#261b10"
                        stroke="rgba(255, 250, 236, 0.95)"
                        strokeWidth={2.8}
                        paintOrder="stroke"
                      >
                        {npc.name}
                      </text>
                    </g>
                  );
                })}

                {/* 自动寻路实时路线、拐点与目标十字标 */}
                {projectedNavPath && (
                  <g className="pointer-events-none">
                    <polyline
                      points={projectedNavPath.pointsAttr}
                      fill="none"
                      stroke="rgba(22, 54, 42, 0.7)"
                      strokeWidth={4.8}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <polyline
                      points={projectedNavPath.pointsAttr}
                      fill="none"
                      stroke="#66ebb9"
                      strokeWidth={2.4}
                      strokeDasharray="6 4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {projectedNavPath.points.slice(1, -1).map((pt, idx) => (
                      <circle
                        key={`nav_wp_${idx}`}
                        cx={pt.mx}
                        cy={pt.my}
                        r={2.5}
                        fill="#f2cf82"
                        stroke="#36220a"
                        strokeWidth={0.9}
                      />
                    ))}
                    <g
                      transform={`translate(${projectedNavPath.dest.mx}, ${projectedNavPath.dest.my})`}
                    >
                      <circle
                        r={7.5}
                        fill="rgba(102, 235, 185, 0.28)"
                        stroke="#236b52"
                        strokeWidth={1.6}
                      />
                      <path d="M -9.5 0 H 9.5 M 0 -9.5 V 9.5" stroke="#236b52" strokeWidth={1.3} />
                      <circle r={2.3} fill="#f2cf82" stroke="#36220a" strokeWidth={0.8} />
                    </g>
                  </g>
                )}

                {/* 当前玩家位置与 2.5D 实时朝向扇形锥 */}
                <g
                  transform={`translate(${selfMapPt.mx}, ${selfMapPt.my}) rotate(${selfIsoHeadingDeg})`}
                  className="pointer-events-none"
                >
                  <path
                    d="M 0 0 L -21 -38 A 43 43 0 0 1 21 -38 Z"
                    fill="url(#worldMapFacingCone)"
                  />
                  <path
                    d="M 0 -10.5 L 7.4 7.5 L 0 3.4 L -7.4 7.5 Z"
                    fill="#fffaf0"
                    stroke="#b83324"
                    strokeWidth={1.8}
                    strokeLinejoin="round"
                  />
                </g>
              </svg>

              {/* 底部纸边内嵌极简坐标栏 */}
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-[rgba(107,82,52,0.22)] px-1 pt-1.5 text-[11px] text-[#564734]">
                <span>
                  悬停坐标：
                  {hoverWorld ? (
                    <span className="font-mono font-bold text-[#241b12]">
                      ({hoverWorld.x}, {hoverWorld.z})
                    </span>
                  ) : (
                    '移动鼠标查看坐标'
                  )}
                </span>
                {activeDest && (
                  <span className="font-semibold text-[#1e6a4f]">
                    寻路目标：
                    <span className="font-mono">
                      ({activeDest.x}, {activeDest.z})
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 右侧 30%：无缝融入古卷的竹纹细线边栏 */}
          <div className="flex w-full shrink-0 flex-col border-t border-[rgba(107,82,52,0.26)] bg-[#efe3c6]/50 px-5 py-4 lg:w-[272px] lg:border-l lg:border-t-0">
            {/* 朝向与坐标 */}
            <div className="border-b border-[rgba(107,82,52,0.24)] pb-3 text-center">
              <div className="flex items-center justify-center gap-2">
                <SealStamp text={`${compassDirLabel}`} tone="vermilion" size="sm" />
                <span className="font-serif-wuxia text-lg font-bold text-[#261c12]">
                  {Math.round(compassBearingDeg)}°
                </span>
              </div>
              <div className="mt-1 font-mono text-xs font-bold text-[#1e6a4f]">
                ({coords.x}, {coords.z})
              </div>
              <div className="mt-0.5 text-[11px] text-[#665540]">
                ±{mapCfg.halfExtent}m · Lv.{mapCfg.recommendedLevelMin}–{mapCfg.recommendedLevelMax}
              </div>
            </div>

            {/* 本域人物 */}
            <div className="border-b border-[rgba(107,82,52,0.24)] py-3 text-xs">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-serif-wuxia text-[13px] font-bold text-[#261c12]">
                  本域人物 ({zoneNpcs.length})
                </span>
                <span className="text-[10px] text-[#6e5d48]">点名寻路</span>
              </div>
              <div className="inksnow-scroll max-h-40 space-y-1 overflow-y-auto pr-1">
                {zoneNpcs.map((n) => (
                  <div
                    key={n.id}
                    className="flex items-center justify-between gap-2 border-b border-[rgba(107,82,52,0.12)] py-1 text-[11px] last:border-b-0"
                  >
                    <button
                      type="button"
                      onClick={() => navigateTo(n.x, n.z)}
                      className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-left font-bold text-[#2c2218] hover:text-[#1f634b]"
                      title={`寻路至 ${n.name} (${n.x}, ${n.z})`}
                    >
                      <span className="h-2 w-2 shrink-0 rounded-full border border-[#5a3b0f] bg-[#e6a82e]" />
                      <span className="truncate">{n.name}</span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => navigateTo(n.x, n.z)}
                        className="text-[10px] font-semibold text-[#1f634b] hover:underline"
                      >
                        寻路
                      </button>
                      <button
                        type="button"
                        onClick={() => zoneClient.sendNpcInteract(n.id)}
                        className="inksnow-paper-btn rounded px-1.5 py-0.5 text-[10px] font-semibold"
                      >
                        交互
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 刷怪分布 */}
            <div className="border-b border-[rgba(107,82,52,0.24)] py-3 text-xs">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-serif-wuxia text-[13px] font-bold text-[#261c12]">
                  刷怪分布 ({spawnZones.length})
                </span>
                <span className="text-[10px] text-[#6e5d48]">点往中心</span>
              </div>
              <div className="inksnow-scroll max-h-44 space-y-1 overflow-y-auto pr-1">
                {spawnZones.map((zone) => {
                  const tpl = MONSTER_TEMPLATES[zone.monsterId];
                  const cx = Math.round((zone.xMin + zone.xMax) / 2);
                  const cz = Math.round((zone.zMin + zone.zMax) / 2);
                  const isAggr = Boolean(tpl && tpl.aggroRange > 0);
                  return (
                    <button
                      key={zone.id}
                      type="button"
                      onClick={() => navigateTo(cx, cz)}
                      className="flex w-full items-center justify-between gap-2 rounded px-1 py-1 text-left text-[11px] transition hover:bg-[#3f7c66]/10"
                    >
                      <span className="truncate font-semibold text-[#2e2419]">{zone.name}</span>
                      <span
                        className={`shrink-0 text-[10px] font-bold ${
                          isAggr ? 'text-[#9e2b1f]' : 'text-[#1f634b]'
                        }`}
                      >
                        {tpl ? `${tpl.name} Lv.${tpl.level}` : zone.monsterId}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 紧凑图例 */}
            <div className="pt-3 text-[10.5px] text-[#4e3f2e]">
              <div className="flex flex-wrap gap-x-3 gap-y-1.5 font-semibold">
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rotate-45 border border-[#b83324] bg-[#fffaf0]" />
                  玩家
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full border border-[#4c2e0a] bg-[#e6a82e]" />
                  NPC
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#3f8a62]" />
                  被动怪
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#cf4f38]" />
                  主动怪
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#c43a24]" />
                  首领
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full border border-dashed border-[#2d7f91]" />
                  安全区
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-0.5 w-3.5 rounded bg-[#36b385]" />
                  寻路路线
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* 九州十域传送：《九州十域山河舆图》水墨底衬 + 宣纸竹木传送卷卡 */
        <div
          className="inksnow-scroll relative flex-1 overflow-y-auto p-5"
          style={{
            backgroundImage:
              "linear-gradient(180deg, rgba(247,240,222,0.58), rgba(238,226,198,0.7)), url('./assets/iso/ui/jiuzhou_world_map.png')",
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        >
          <div className="grid gap-3.5 md:grid-cols-2 lg:grid-cols-3">
            {MAP_ORDER.map((mId) => {
              const cfg = WORLD_MAPS[mId];
              const isCurrent = self.mapId === mId;
              const npcs = getNpcsForMap(mId);
              const canEnter =
                self.level >= cfg.minLevelReq &&
                (!cfg.requiresTransfer1 || self.jobTier >= 1);
              const isParagon = mId === 'paragon_realm';

              return (
                <div
                  key={mId}
                  className={`flex flex-col justify-between rounded-xl border p-4 shadow-sm backdrop-blur-[4px] transition ${
                    isCurrent
                      ? 'border-[#3f7c66] bg-[#eef7f2]/90 ring-1 ring-[#3f7c66]/35'
                      : isParagon
                        ? 'border-[#317c98] bg-[#ebf4f8]/90'
                        : 'border-[rgba(107,82,52,0.4)] bg-[#fbf5e6]/86'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-serif-wuxia text-sm font-bold text-[#241b12]">
                        {cfg.name}
                      </h3>
                      <SealStamp
                        text={
                          isCurrent
                            ? isParagon && self.paragonTier
                              ? `当前 T${self.paragonTier}`
                              : '当前所在'
                            : isParagon
                              ? '巅峰 1+'
                              : `Lv.${cfg.recommendedLevelMin}–${cfg.recommendedLevelMax}`
                        }
                        tone={isCurrent ? 'jade' : isParagon ? 'azure' : 'gold'}
                        size="sm"
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-[#5e4f3c]">{cfg.subtitle}</p>
                    <div className="mt-2.5 space-y-1 text-[11px] text-[#3a2f23]">
                      <div className="flex items-center justify-between text-[#5a4b38]">
                        <span>地形：{PARADIGM_LABELS[cfg.terrainParadigm]}</span>
                        <span>
                          {cfg.allMonstersPassive ? '安全区外被动怪' : '含主动怪 · 可PK'}
                        </span>
                      </div>
                      <div className="pt-1 text-[#5e4f3c]">本地图 NPC ({npcs.length} 位)：</div>
                      <div className="flex flex-wrap gap-1">
                        {npcs.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            disabled={!isCurrent}
                            onClick={() => zoneClient.sendNpcInteract(n.id)}
                            className="inksnow-paper-btn rounded px-1.5 py-0.5 text-[10px] font-semibold disabled:opacity-55"
                          >
                            {n.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    {isParagon && (
                      <div className="mt-3 rounded-lg border border-[#317c98]/40 bg-[#e2f0f5]/90 p-2.5 text-[11px]">
                        <div className="mb-1.5 flex items-center justify-between font-semibold text-[#1a566e]">
                          <span>选择雪境层数 (Lv.{100 + 10 * (selectedTier - 1)})</span>
                          <span className="font-mono font-bold">T{selectedTier}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          {[1, 2, 5, 10].map((t) => (
                            <button
                              key={t}
                              type="button"
                              onClick={() => setSelectedTier(t)}
                              className={`flex-1 rounded px-1.5 py-1 text-[10px] font-bold ${
                                selectedTier === t
                                  ? 'inksnow-btn-azure'
                                  : 'inksnow-paper-btn'
                              }`}
                            >
                              T{t}
                            </button>
                          ))}
                          <input
                            type="number"
                            min={1}
                            max={999}
                            value={selectedTier}
                            onChange={(e) =>
                              setSelectedTier(
                                Math.max(1, Math.min(999, Math.floor(Number(e.target.value) || 1))),
                              )
                            }
                            className="inksnow-input-paper w-14 rounded px-1.5 py-1 text-center text-[10px] font-bold"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={
                      (!isParagon && isCurrent) ||
                      (isParagon && isCurrent && (self.paragonTier || 1) === selectedTier) ||
                      !canEnter
                    }
                    onClick={() => {
                      zoneClient.sendSwitchMap(mId, isParagon ? selectedTier : undefined);
                      setActiveModal(null);
                    }}
                    className={`mt-3 w-full rounded-lg py-2 text-xs font-bold disabled:opacity-45 ${
                      isParagon ? 'inksnow-btn-azure' : 'inksnow-btn-jade'
                    }`}
                  >
                    {isParagon
                      ? !canEnter
                        ? '需 Lv.100 且一转后解锁'
                        : isCurrent && (self.paragonTier || 1) === selectedTier
                          ? `当前正在 T${selectedTier}`
                          : isCurrent
                            ? `切换至雪境 第 ${selectedTier} 层`
                            : `进入无极雪境 第 ${selectedTier} 层`
                      : isCurrent
                        ? '已在此地'
                        : canEnter
                          ? `传送至「${cfg.name}」`
                          : `需 Lv.${cfg.minLevelReq} 且一转解锁`}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </ModalFrame>
  );
}
