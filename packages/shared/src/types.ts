export type SectId = 'blade';

export type Faction = 'none' | 'righteous' | 'evil';

export type MapId = 'starter_village' | 'taoxi_road';

export type EquipmentSlot =
  | 'weapon'
  | 'armor'
  | 'gloves'
  | 'boots'
  | 'accessory'
  | 'cloak';

export type ItemRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export type CloakDye = 'default' | 'qingyun_blue' | 'chixiao_red';

export type BladeSkillId =
  | 'blade_putong_zhanji'
  | 'blade_duanshan_zhongpi'
  | 'blade_jifeng_sanlianzhan'
  | 'blade_jingxue_tucizhan'
  | 'blade_zhenyue_zhanhou'
  | 'blade_moxue_xuanfengzhan'
  | 'blade_duanxue_liedizhan'
  | 'blade_taxue_qinggong'
  | 'blade_moyan_feixue';

export type BladeQigongId =
  | 'bl_liba_qianjun'
  | 'bl_xueren_ningshen'
  | 'bl_dielang_liandao'
  | 'bl_ranxue_kuangchao'
  | 'bl_houtu_tiequ'
  | 'bl_jieli_dali'
  | 'bl_jixing_daoyi'
  | 'bl_pojia_guanhong'
  | 'bl_zhenwu_jueji'
  | 'bl_shixue_daomang'
  | 'bl_anying_juesha'
  | 'bl_sihai_zhenyue';

export type LegendaryAffixId =
  | 'kuanglan_juanxue'
  | 'xuezhan_bafang'
  | 'yidao_duanyue'
  | 'daohun_rusheng';

export type AffixType =
  | 'atk'
  | 'crit_rate'
  | 'crit_dmg'
  | 'hit'
  | 'hp'
  | 'def'
  | 'dodge'
  | 'move_speed'
  | 'drop_bonus';

export interface Affix {
  type: AffixType;
  value: number;
  isAncient?: boolean;
}

export interface ItemInstance {
  uid: string;
  itemId: string;
  slotType: EquipmentSlot | 'consumable' | 'material' | 'quest';
  equippedSlot: EquipmentSlot | null;
  quantity: number;
  rarity: ItemRarity;
  enhanceLevel: number;
  blessing: number;
  affixes: Affix[];
  legendaryAffixId: LegendaryAffixId | null;
  lockedRerollIndex: number | null;
}

export interface ParagonAllocation {
  vitality: number;
  might: number;
  fortune: number;
}

export interface AccountDTO {
  id: string;
  username: string;
  createdAt: number;
}

export interface CharacterSummary {
  id: string;
  accountId: string;
  name: string;
  sect: SectId;
  faction: Faction;
  jobTier: number;
  level: number;
  paragonLevel: number;
  cloakDye: CloakDye;
  mapId: MapId;
  activeTitle: string;
  updatedAt: number;
}

export interface SafeZoneConfig {
  x: number;
  z: number;
  radius: number;
}

export interface MapConfig {
  id: MapId;
  name: string;
  subtitle: string;
  recommendedLevelMin: number;
  recommendedLevelMax: number;
  halfExtent: number;
  safeZone: SafeZoneConfig;
  spawnPoint: { x: number; z: number };
  allMonstersPassive: boolean;
  pkAllowed: boolean;
}

export interface HealthStatus {
  ok: boolean;
  playersOnline: number;
  roomsActive: number;
  uptime: number;
}
