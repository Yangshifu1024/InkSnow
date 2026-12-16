import { useMemo, useState } from 'react';
import {
  MAP_ORDER,
  MONSTER_TEMPLATES,
  WORLD_MAPS,
  getNpcsForMap,
  getSpawnZonesForMap,
  getStarterVillageCreekCenterX,
} from '@inksnow/shared';
import { STARTER_VILLAGE_BUILDINGS } from '../../game/ZoneSceneBuilder.js';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';
import {
  formatCompassDirection,
  mapPointToWorld,
  worldToMapPoint,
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

interface WorldMapModalProps {
  onMoveToWorld?: (x: number, z: number) => void;
}

export function WorldMapModal({ onMoveToWorld }: WorldMapModalProps) {
  const { self, coords, playerYaw, minimapDots, setActiveModal } = useHudStore();
  const [activeTab, setActiveTab] = useState<'zone' | 'world'>('zone');
  const [hoverWorld, setHoverWorld] = useState<{ x: number; z: number } | null>(null);
  const [destPin, setDestPin] = useState<{ x: number; z: number } | null>(null);
  const [selectedTier, setSelectedTier] = useState<number>(
    Math.max(1, self?.paragonTier || 1),
  );

  const mapId = self?.mapId ?? 'starter_village';
  const mapCfg = WORLD_MAPS[mapId];
  const zoneNpcs = useMemo(() => getNpcsForMap(mapId), [mapId]);
  const spawnZones = useMemo(() => getSpawnZonesForMap(mapId), [mapId]);

  const creekPolylinePoints = useMemo(() => {
    if (mapId !== 'starter_village') return '';
    const pts: string[] = [];
    for (let z = -mapCfg.halfExtent; z <= mapCfg.halfExtent; z += 12) {
      const cx = getStarterVillageCreekCenterX(z);
      const pt = worldToMapPoint(cx, z, mapCfg.halfExtent, LARGE_MAP_SIZE);
      pts.push(`${pt.mx.toFixed(1)},${pt.my.toFixed(1)}`);
    }
    return pts.join(' ');
  }, [mapId, mapCfg.halfExtent]);

  if (!self) return null;

  const scale = LARGE_MAP_SIZE / Math.max(1, mapCfg.halfExtent * 2);
  const selfMapPt = worldToMapPoint(coords.x, coords.z, mapCfg.halfExtent, LARGE_MAP_SIZE);
  const selfHeadingDeg = yawToMapHeadingDeg(playerYaw);
  const compassDirLabel = formatCompassDirection(playerYaw);
  const safeZonePt = worldToMapPoint(
    mapCfg.safeZone.x,
    mapCfg.safeZone.z,
    mapCfg.halfExtent,
    LARGE_MAP_SIZE,
  );
  const destMapPt = destPin
    ? worldToMapPoint(destPin.x, destPin.z, mapCfg.halfExtent, LARGE_MAP_SIZE)
    : null;

  const navigateTo = (x: number, z: number) => {
    setDestPin({ x: Number(x.toFixed(1)), z: Number(z.toFixed(1)) });
    onMoveToWorld?.(x, z);
  };

  const clientPointToWorld = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * LARGE_MAP_SIZE - LARGE_MAP_HALF;
    const svgY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * LARGE_MAP_SIZE - LARGE_MAP_HALF;
    return mapPointToWorld(svgX, svgY, mapCfg.halfExtent, LARGE_MAP_SIZE);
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
          ? '左键点击地图任意位置或右侧 NPC / 刷怪区可自动寻路，金色扇形指示当前人物朝向'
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
              <span className="pointer-events-none absolute left-1/2 top-1 -translate-x-1/2 rounded bg-[#0c1416]/80 px-2 py-0.5 text-[10px] font-bold text-[#f2cf82]">
                北 (-Z)
              </span>
              <span className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 rounded bg-[#0c1416]/80 px-2 py-0.5 text-[10px] text-[#b6aa96]">
                南 (+Z)
              </span>
              <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 rounded bg-[#0c1416]/80 px-1.5 py-0.5 text-[10px] text-[#b6aa96]">
                西
              </span>
              <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 rounded bg-[#0c1416]/80 px-1.5 py-0.5 text-[10px] text-[#b6aa96]">
                东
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
                className="mx-auto aspect-square w-full max-w-[540px] cursor-crosshair rounded-xl border border-[rgba(216,178,108,0.22)] bg-[#132022]"
              >
                <defs>
                  <linearGradient id="worldMapFacingCone" x1="0" y1="0" x2="0" y2="-1">
                    <stop offset="0%" stopColor="rgba(242, 207, 130, 0.55)" />
                    <stop offset="100%" stopColor="rgba(242, 207, 130, 0)" />
                  </linearGradient>
                </defs>

                {/* 经纬网格 */}
                {[-150, -75, 0, 75, 150].map((v) => (
                  <g key={v} stroke="rgba(216, 178, 108, 0.09)" strokeWidth={v === 0 ? 1.1 : 0.7}>
                    <line x1={v} y1={-LARGE_MAP_HALF} x2={v} y2={LARGE_MAP_HALF} />
                    <line x1={-LARGE_MAP_HALF} y1={v} x2={LARGE_MAP_HALF} y2={v} />
                  </g>
                ))}

                {/* 新手村地形水系与主街道 */}
                {mapId === 'starter_village' && (
                  <g className="pointer-events-none">
                    <line
                      x1={0}
                      y1={-110 * scale}
                      x2={0}
                      y2={135 * scale}
                      stroke="rgba(212, 185, 140, 0.24)"
                      strokeWidth={11 * scale}
                      strokeLinecap="round"
                    />
                    <line
                      x1={-125 * scale}
                      y1={0}
                      x2={145 * scale}
                      y2={0}
                      stroke="rgba(212, 185, 140, 0.24)"
                      strokeWidth={11 * scale}
                      strokeLinecap="round"
                    />
                    {creekPolylinePoints && (
                      <polyline
                        points={creekPolylinePoints}
                        fill="none"
                        stroke="rgba(64, 169, 214, 0.45)"
                        strokeWidth={14 * scale}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    {STARTER_VILLAGE_BUILDINGS.map((b) => {
                      const pt = worldToMapPoint(b.x, b.z, mapCfg.halfExtent, LARGE_MAP_SIZE);
                      const rw = Math.max(8, b.w * scale);
                      const rd = Math.max(6, b.d * scale);
                      return (
                        <g key={b.assetKey}>
                          <rect
                            x={pt.mx - rw / 2}
                            y={pt.my - rd / 2}
                            width={rw}
                            height={rd}
                            rx={2.5}
                            fill="rgba(217, 167, 74, 0.18)"
                            stroke="rgba(242, 207, 130, 0.48)"
                            strokeWidth={0.9}
                          />
                          <text
                            x={pt.mx}
                            y={pt.my + rd / 2 + 8}
                            textAnchor="middle"
                            fontSize={8.5}
                            fill="#dcd1bf"
                          >
                            {b.label}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                )}

                {/* 刷怪分区范围与名称 */}
                {spawnZones.map((zone) => {
                  const minPt = worldToMapPoint(
                    zone.xMin,
                    zone.zMin,
                    mapCfg.halfExtent,
                    LARGE_MAP_SIZE,
                  );
                  const maxPt = worldToMapPoint(
                    zone.xMax,
                    zone.zMax,
                    mapCfg.halfExtent,
                    LARGE_MAP_SIZE,
                  );
                  const x = Math.min(minPt.mx, maxPt.mx);
                  const y = Math.min(minPt.my, maxPt.my);
                  const w = Math.max(8, Math.abs(maxPt.mx - minPt.mx));
                  const h = Math.max(8, Math.abs(maxPt.my - minPt.my));
                  const tpl = MONSTER_TEMPLATES[zone.monsterId];
                  const isAggr = Boolean(tpl && tpl.aggroRange > 0);
                  return (
                    <g key={zone.id} className="pointer-events-none">
                      <rect
                        x={x}
                        y={y}
                        width={w}
                        height={h}
                        rx={4}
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
                        x={x + w / 2}
                        y={y + h / 2 - 2}
                        textAnchor="middle"
                        fontSize={8.2}
                        fontWeight={600}
                        fill={isAggr ? 'rgba(255, 196, 186, 0.85)' : 'rgba(176, 238, 214, 0.85)'}
                      >
                        {zone.name}
                      </text>
                      {tpl && (
                        <text
                          x={x + w / 2}
                          y={y + h / 2 + 8}
                          textAnchor="middle"
                          fontSize={7.2}
                          fill="rgba(220, 209, 191, 0.68)"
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
                    r={mapCfg.safeZone.radius * scale}
                    fill="rgba(94, 194, 220, 0.09)"
                    stroke="rgba(94, 194, 220, 0.55)"
                    strokeDasharray="5 3.5"
                    strokeWidth={1.3}
                  />
                  <text
                    x={safeZonePt.mx}
                    y={safeZonePt.my - mapCfg.safeZone.radius * scale + 12}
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
                    const pt = worldToMapPoint(d.x, d.z, mapCfg.halfExtent, LARGE_MAP_SIZE);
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
                  const pt = worldToMapPoint(npc.x, npc.z, mapCfg.halfExtent, LARGE_MAP_SIZE);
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
                        x={pt.mx}
                        y={pt.my - 8}
                        textAnchor="middle"
                        fontSize={9.2}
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

                {/* 目标寻路十字标 */}
                {destMapPt && (
                  <g
                    transform={`translate(${destMapPt.mx}, ${destMapPt.my})`}
                    className="pointer-events-none"
                  >
                    <circle
                      r={7}
                      fill="rgba(110, 198, 166, 0.18)"
                      stroke="#6ec6a6"
                      strokeWidth={1.4}
                    />
                    <path d="M -9 0 H 9 M 0 -9 V 9" stroke="#6ec6a6" strokeWidth={1.1} />
                  </g>
                )}

                {/* 当前玩家位置与实时朝向扇形锥 */}
                <g
                  transform={`translate(${selfMapPt.mx}, ${selfMapPt.my}) rotate(${selfHeadingDeg})`}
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
                {destPin && (
                  <span className="text-[#9ae3c8]">
                    寻路目标：({destPin.x}, {destPin.z})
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
                <SealStamp text={`${compassDirLabel} · ${Math.round(selfHeadingDeg)}°`} tone="gold" size="sm" />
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
              <div className="grid grid-cols-2 gap-1.5">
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
