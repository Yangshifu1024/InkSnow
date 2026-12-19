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
    const svgX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * LARGE_MAP_SIZE - LARGE_MAP_HALF;
    const svgY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * LARGE_MAP_SIZE - LARGE_MAP_HALF;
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
          ? '左键点击地图任意位置或右侧 NPC / 刷怪区可自动寻路，与 2.5D 画面方向 1:1 对齐（右上为正北 -Z）'
          : '完成 Lv.10 一转分宗后可经由驿站传送阵按等级阶梯自由前往江湖十域与巅峰「无极雪境」'
      }
      sealText="舆图"
      sealTone="jade"
      maxWidthClass="max-w-5xl"
      closeLabel="关闭 (M)"
      headerActions={
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('zone')}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              activeTab === 'zone' ? 'inksnow-btn-jade' : 'inksnow-btn-ink text-[#dcd1bf]'
            }`}
          >
            当前区域大地图
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('world')}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              activeTab === 'world' ? 'inksnow-btn-gold' : 'inksnow-btn-ink text-[#dcd1bf]'
            }`}
          >
            九州十域传送
          </button>
        </div>
      }
      onClose={() => setActiveModal(null)}
    >
      {activeTab === 'zone' ? (
        <div className="inksnow-scroll flex flex-1 flex-col gap-4 overflow-y-auto p-5 lg:flex-row">
          {/* 左侧交互大地图画布 */}
          <div className="flex flex-1 flex-col gap-2.5">
            <div className="relative overflow-hidden rounded-2xl border border-[rgba(216,178,108,0.35)] bg-[#0f1a1d] p-3 shadow-inner">
              <span className="pointer-events-none absolute right-2 top-1.5 rounded bg-[#0c1416]/85 px-2 py-0.5 text-[10px] font-bold text-[#f2cf82]">
                北 (-Z)
              </span>
              <span className="pointer-events-none absolute bottom-1.5 right-2 rounded bg-[#0c1416]/85 px-2 py-0.5 text-[10px] text-[#b6aa96]">
                东 (+X)
              </span>
              <span className="pointer-events-none absolute bottom-1.5 left-2 rounded bg-[#0c1416]/85 px-2 py-0.5 text-[10px] text-[#b6aa96]">
                南 (+Z)
              </span>
              <span className="pointer-events-none absolute left-2 top-1.5 rounded bg-[#0c1416]/85 px-2 py-0.5 text-[10px] text-[#b6aa96]">
                西 (-X)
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
                className="mx-auto aspect-square w-full max-w-[540px] cursor-crosshair rounded-xl border border-[rgba(216,178,108,0.22)] bg-[#0e1719]"
              >
                <defs>
                  <linearGradient id="worldMapFacingCone" x1="0" y1="0" x2="0" y2="-1">
                    <stop offset="0%" stopColor="rgba(242, 207, 130, 0.55)" />
                    <stop offset="100%" stopColor="rgba(242, 207, 130, 0)" />
                  </linearGradient>
                </defs>

                {/* 2.5D 菱形边界底板 */}
                <polygon
                  points={mapDiamondPoints}
                  fill="#152426"
                  stroke="rgba(216, 178, 108, 0.42)"
                  strokeWidth={1.2}
                />

                {/* 2.5D 等距经纬网格 */}
                {gridSteps.map((v) => {
                  const xA = project(v, -mapCfg.halfExtent);
                  const xB = project(v, mapCfg.halfExtent);
                  const zA = project(-mapCfg.halfExtent, v);
                  const zB = project(mapCfg.halfExtent, v);
                  return (
                    <g
                      key={v}
                      stroke="rgba(216, 178, 108, 0.10)"
                      strokeWidth={v === 0 ? 1.1 : 0.7}
                      className="pointer-events-none"
                    >
                      <line x1={xA.mx} y1={xA.my} x2={xB.mx} y2={xB.my} />
                      <line x1={zA.mx} y1={zA.my} x2={zB.mx} y2={zB.my} />
                    </g>
                  );
                })}

                {/* 全域 2.5D 地貌与路网（湿地、广场、营地、道路、溪流、木桥） */}
                <g className="pointer-events-none">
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
                          key={`wm_decal_${idx}`}
                          points={pts}
                          fill="none"
                          stroke="rgba(64, 169, 214, 0.48)"
                          strokeWidth={Math.max(5, d.w * isoScale)}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      );
                    }
                    const polyPts = worldRectToIsoPolygonPoints(d.x, d.z, d.w, d.d, project);
                    if (d.kind === 'wetland') {
                      return (
                        <polygon
                          key={`wm_decal_${idx}`}
                          points={polyPts}
                          fill="rgba(88, 148, 102, 0.24)"
                        />
                      );
                    }
                    if (d.kind === 'plaza' || d.kind === 'camp_pad') {
                      return (
                        <polygon
                          key={`wm_decal_${idx}`}
                          points={polyPts}
                          fill="rgba(212, 185, 140, 0.22)"
                          stroke="rgba(216, 178, 108, 0.24)"
                          strokeWidth={0.8}
                        />
                      );
                    }
                    if (d.kind === 'road') {
                      return (
                        <polygon
                          key={`wm_decal_${idx}`}
                          points={polyPts}
                          fill="rgba(212, 185, 140, 0.23)"
                        />
                      );
                    }
                    if (d.kind === 'creek') {
                      return (
                        <polygon
                          key={`wm_decal_${idx}`}
                          points={polyPts}
                          fill="rgba(64, 169, 214, 0.48)"
                        />
                      );
                    }
                    if (d.kind === 'bridge') {
                      return (
                        <polygon
                          key={`wm_decal_${idx}`}
                          points={polyPts}
                          fill="rgba(176, 128, 76, 0.85)"
                        />
                      );
                    }
                    return null;
                  })}

                  {/* 2.5D 建筑与城门 */}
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
                            fill="rgba(217, 167, 74, 0.22)"
                            stroke="rgba(242, 207, 130, 0.56)"
                            strokeWidth={0.9}
                          />
                          {p.kind === 'building' && p.label && (
                            <text
                              x={center.mx}
                              y={center.my + 3}
                              textAnchor="middle"
                              fontSize={8.2}
                              fontWeight={600}
                              fill="#e8dcc6"
                              stroke="#0c1416"
                              strokeWidth={2}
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
                            points={`${gp.mx},${gp.my - 5} ${gp.mx + 5},${gp.my} ${gp.mx},${gp.my + 5} ${gp.mx - 5},${gp.my}`}
                            fill="#6ec6a6"
                            stroke="#0c1416"
                            strokeWidth={1}
                          />
                          <text
                            x={gp.mx}
                            y={gp.my + 13}
                            textAnchor="middle"
                            fontSize={7.8}
                            fill="#9ae3c8"
                          >
                            {g.name}
                          </text>
                        </g>
                      );
                    })}
                </g>

                {/* 刷怪分区范围与名称（2.5D 菱形投影） */}
                {spawnZones.map((zone) => {
                  const cx = (zone.xMin + zone.xMax) * 0.5;
                  const cz = (zone.zMin + zone.zMax) * 0.5;
                  const zw = Math.max(8, Math.abs(zone.xMax - zone.xMin));
                  const zd = Math.max(8, Math.abs(zone.zMax - zone.zMin));
                  const center = project(cx, cz);
                  const polyPts = worldRectToIsoPolygonPoints(cx, cz, zw, zd, project);
                  const tpl = MONSTER_TEMPLATES[zone.monsterId];
                  const isAggr = Boolean(tpl && tpl.aggroRange > 0);
                  const offset = ZONE_LABEL_OFFSETS[zone.id] ?? { dx: 0, dy: 0 };
                  return (
                    <g key={zone.id} className="pointer-events-none">
                      <polygon
                        points={polyPts}
                        fill={
                          isAggr ? 'rgba(224, 90, 71, 0.08)' : 'rgba(110, 198, 166, 0.07)'
                        }
                        stroke={
                          isAggr ? 'rgba(224, 90, 71, 0.28)' : 'rgba(110, 198, 166, 0.25)'
                        }
                        strokeDasharray="3 2.5"
                        strokeWidth={0.8}
                      />
                      <text
                        x={center.mx + offset.dx}
                        y={center.my - 2 + offset.dy}
                        textAnchor="middle"
                        fontSize={8.0}
                        fontWeight={600}
                        fill={isAggr ? 'rgba(255, 196, 186, 0.9)' : 'rgba(176, 238, 214, 0.9)'}
                        stroke="#0c1416"
                        strokeWidth={2}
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
                          fill="rgba(220, 209, 191, 0.78)"
                          stroke="#0c1416"
                          strokeWidth={1.6}
                          paintOrder="stroke"
                        >
                          {tpl.name} Lv.{tpl.level}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* 安全区圆圈 */}
                <g className="pointer-events-none">
                  <circle
                    cx={safeZonePt.mx}
                    cy={safeZonePt.my}
                    r={mapCfg.safeZone.radius * isoScale}
                    fill="rgba(94, 194, 220, 0.09)"
                    stroke="rgba(94, 194, 220, 0.55)"
                    strokeDasharray="5 3.5"
                    strokeWidth={1.3}
                  />
                  <text
                    x={safeZonePt.mx}
                    y={safeZonePt.my - mapCfg.safeZone.radius * isoScale + 12}
                    textAnchor="middle"
                    fontSize={9}
                    fontWeight={600}
                    fill="#9de1f5"
                  >
                    安全区 (R={mapCfg.safeZone.radius}m)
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
                            ? '#5ec2dc'
                            : d.isBoss
                              ? '#f59e0b'
                              : d.isAggressive
                                ? '#e05a47'
                                : '#6ec6a6'
                        }
                        stroke="#0c1315"
                        strokeWidth={0.7}
                      >
                        <title>{d.name}</title>
                      </circle>
                    );
                  })}

                {/* 固定 NPC 坐标与姓名 */}
                {zoneNpcs.map((npc) => {
                  const pt = project(npc.x, npc.z);
                  const noff = NPC_LABEL_OFFSETS[npc.id] ?? { dx: 0, dy: -8 };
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
                        fill="#f2cf82"
                        stroke="#2b1d07"
                        strokeWidth={1.3}
                      />
                      <text
                        x={pt.mx + noff.dx}
                        y={pt.my + noff.dy}
                        textAnchor="middle"
                        fontSize={8.4}
                        fontWeight={700}
                        fill="#fff1cc"
                        stroke="#0c1416"
                        strokeWidth={2.2}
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
                      stroke="rgba(12, 20, 22, 0.82)"
                      strokeWidth={4.6}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <polyline
                      points={projectedNavPath.pointsAttr}
                      fill="none"
                      stroke="#7ef0c8"
                      strokeWidth={2.2}
                      strokeDasharray="6 4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {projectedNavPath.points.slice(1, -1).map((pt, idx) => (
                      <circle
                        key={`nav_wp_${idx}`}
                        cx={pt.mx}
                        cy={pt.my}
                        r={2.2}
                        fill="#f2cf82"
                        stroke="#0c1416"
                        strokeWidth={0.8}
                      />
                    ))}
                    <g
                      transform={`translate(${projectedNavPath.dest.mx}, ${projectedNavPath.dest.my})`}
                    >
                      <circle
                        r={7}
                        fill="rgba(110, 198, 166, 0.18)"
                        stroke="#7ef0c8"
                        strokeWidth={1.4}
                      />
                      <path d="M -9 0 H 9 M 0 -9 V 9" stroke="#7ef0c8" strokeWidth={1.1} />
                      <circle
                        r={2.2}
                        fill="#f2cf82"
                        stroke="#0c1416"
                        strokeWidth={0.8}
                      />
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
                    fill="#fffbf2"
                    stroke="#c84333"
                    strokeWidth={1.7}
                    strokeLinejoin="round"
                  />
                </g>
              </svg>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[#b6aa96]">
                <span>
                  悬停坐标：
                  {hoverWorld ? (
                    <span className="font-mono text-[#f6dfad]">
                      ({hoverWorld.x}, {hoverWorld.z})
                    </span>
                  ) : (
                    '移动鼠标查看坐标'
                  )}
                </span>
                {activeDest && (
                  <span className="text-[#9ae3c8]">
                    寻路目标：({activeDest.x}, {activeDest.z})
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 右侧信息、快捷寻路与图例栏 */}
          <div className="flex w-full shrink-0 flex-col gap-3 lg:w-72">
            <div className="inksnow-lacquer-subcard rounded-xl p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-serif-wuxia text-sm font-bold text-[#f6dfad]">
                  当前位置与朝向
                </span>
                <SealStamp text={`${compassDirLabel} · ${Math.round(compassBearingDeg)}°`} tone="gold" size="sm" />
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-[#dcd1bf]">
                <span>世界坐标</span>
                <span className="font-mono text-[#9ae3c8]">
                  ({coords.x}, {coords.z})
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-[#b6aa96]">
                <span>地图范围</span>
                <span>
                  ±{mapCfg.halfExtent}m · Lv.{mapCfg.recommendedLevelMin}–{mapCfg.recommendedLevelMax}
                </span>
              </div>
            </div>

            <div className="inksnow-lacquer-subcard rounded-xl p-3 text-xs">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-serif-wuxia font-bold text-[#f2cf82]">
                  本域人物 ({zoneNpcs.length})
                </span>
                <span className="text-[10px] text-[#948977]">点击名录自动寻路</span>
              </div>
              <div className="inksnow-scroll max-h-36 space-y-1 overflow-y-auto pr-1">
                {zoneNpcs.map((n) => (
                  <div
                    key={n.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-[#0d1518]/65 px-2 py-1 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => navigateTo(n.x, n.z)}
                      className="min-w-0 flex-1 truncate text-left font-medium text-[#f6dfad] hover:text-[#9ae3c8]"
                      title={`寻路至 ${n.name} (${n.x}, ${n.z})`}
                    >
                      {n.name}
                      <span className="ml-1 text-[10px] text-[#948977]">
                        ({n.x}, {n.z})
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => zoneClient.sendNpcInteract(n.id)}
                      className="inksnow-btn-ink shrink-0 rounded px-1.5 py-0.5 text-[10px] text-[#9de1f5]"
                    >
                      交互
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="inksnow-lacquer-subcard rounded-xl p-3 text-xs">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-serif-wuxia font-bold text-[#9ae3c8]">
                  练级点与妖兽分布 ({spawnZones.length})
                </span>
                <span className="text-[10px] text-[#948977]">点击前往中心</span>
              </div>
              <div className="inksnow-scroll max-h-40 space-y-1 overflow-y-auto pr-1">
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
                      className="flex w-full items-center justify-between gap-2 rounded-lg bg-[#0d1518]/65 px-2 py-1 text-left text-[11px] hover:bg-white/5"
                    >
                      <span className="truncate text-[#dcd1bf]">{zone.name}</span>
                      <span
                        className={`shrink-0 text-[10px] font-semibold ${
                          isAggr ? 'text-[#f0a599]' : 'text-[#9ae3c8]'
                        }`}
                      >
                        {tpl ? `${tpl.name} Lv.${tpl.level}` : zone.monsterId}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="inksnow-lacquer-subcard rounded-xl p-3 text-[11px] text-[#b6aa96]">
              <div className="mb-1.5 font-semibold text-[#dcd1bf]">图例说明</div>
              <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rotate-45 border border-[#c84333] bg-[#fffbf2]" />
                  自身位置与朝向
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#f2cf82]" />
                  江湖 NPC
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#6ec6a6]" />
                  被动怪
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#e05a47]" />
                  主动怪
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#f59e0b]" />
                  区域首领
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#5ec2dc]" />
                  其他侠客
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="inksnow-scroll grid flex-1 gap-3.5 overflow-y-auto p-5 md:grid-cols-2 lg:grid-cols-3">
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
                className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                  isCurrent
                    ? 'border-[#6ec6a6] bg-[#162822]/55'
                    : isParagon
                      ? 'border-[#5ec2dc]/50 bg-[#14252e]/55'
                      : 'inksnow-lacquer-subcard'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-serif-wuxia text-sm font-bold text-[#f6dfad]">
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
                  <p className="mt-1 text-[11px] text-[#b6aa96]">{cfg.subtitle}</p>
                  <div className="mt-2.5 space-y-1 text-[11px] text-[#dcd1bf]">
                    <div className="flex items-center justify-between text-[#b6aa96]">
                      <span>地形：{PARADIGM_LABELS[cfg.terrainParadigm]}</span>
                      <span>
                        {cfg.allMonstersPassive ? '安全区外被动怪' : '含主动怪 · 可PK'}
                      </span>
                    </div>
                    <div className="pt-1 text-[#b6aa96]">本地图 NPC ({npcs.length} 位)：</div>
                    <div className="flex flex-wrap gap-1">
                      {npcs.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          disabled={!isCurrent}
                          onClick={() => zoneClient.sendNpcInteract(n.id)}
                          className="inksnow-btn-ink rounded px-1.5 py-0.5 text-[10px] text-[#f6dfad] disabled:opacity-55"
                        >
                          {n.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  {isParagon && (
                    <div className="mt-3 rounded-xl border border-[#5ec2dc]/35 bg-[#101c22]/85 p-2.5 text-[11px]">
                      <div className="mb-1.5 flex items-center justify-between text-[#bce7f5]">
                        <span>选择雪境层数 (Lv.{100 + 10 * (selectedTier - 1)})</span>
                        <span className="font-mono font-bold text-[#9de1f5]">T{selectedTier}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        {[1, 2, 5, 10].map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setSelectedTier(t)}
                            className={`flex-1 rounded px-1.5 py-1 text-[10px] font-semibold ${
                              selectedTier === t
                                ? 'inksnow-btn-azure'
                                : 'inksnow-btn-ink text-[#dcd1bf]'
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
                          className="inksnow-input-ink w-14 rounded px-1.5 py-1 text-center text-[10px]"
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
                  className={`mt-3 w-full rounded-xl py-2 text-xs font-bold disabled:opacity-45 ${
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
      )}
    </ModalFrame>
  );
}
