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

export type ItemCategory =
  | 'weapon'
  | 'armor'
  | 'gloves'
  | 'boots'
  | 'accessory'
  | 'cloak'
  | 'consumable'
  | 'material'
  | 'quest';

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
  slotType: ItemCategory;
  equippedSlot: EquipmentSlot | null;
  quantity: number;
  rarity: ItemRarity;
  enhanceLevel: number;
  blessing: number;
  affixes: Affix[];
  legendaryAffixId: LegendaryAffixId | null;
  lockedRerollIndex: number | null;
}

export interface ItemTemplate {
  id: string;
  name: string;
  category: ItemCategory;
  rarity: ItemRarity;
  levelReq: number;
  buyPrice: number;
  sellPrice: number;
  stackable: boolean;
  maxStack: number;
  enhanceable: boolean;
  description: string;
  atkMin?: number;
  atkMax?: number;
  def?: number;
  hpBonus?: number;
  mpBonus?: number;
  hitBonus?: number;
  dodgeBonus?: number;
  critRateBonus?: number;
  moveSpeedPct?: number;
  damageReductionPct?: number;
  healHp?: number;
  healMp?: number;
  consumableEffect?:
    | 'potion'
    | 'return_scroll'
    | 'enhance_stone'
    | 'refined_iron'
    | 'cold_crystal'
    | 'enhance_fragment'
    | 'reroll_stone'
    | 'protect_charm_mid'
    | 'protect_charm_high'
    | 'luck_charm_small'
    | 'luck_charm_mid'
    | 'luck_charm_large'
    | 'transfer_token_3'
    | 'transfer_token_4'
    | 'transfer_token_5'
    | 'boss_chest_10'
    | 'boss_chest_20';
}

export interface SkillDef {
  id: BladeSkillId;
  hotkey: string;
  name: string;
  description: string;
  unlockLevel: number;
  requiredJobTier: number;
  mpCost: number;
  mpCostTier4?: number;
  cooldownSec: number;
  range: number;
  aoeRadius: number;
  multiplier: number;
  hits: number;
  extraCritPct?: number;
  isToggle?: boolean;
  isBurst?: boolean;
}

export interface QigongDef {
  id: BladeQigongId;
  name: string;
  unlockLevel: number;
  requiredJobTier: number;
  maxLevel: number;
  description: string;
}

export type NpcServiceType =
  | 'quests'
  | 'transfer'
  | 'shop'
  | 'forge'
  | 'heal'
  | 'dye'
  | 'teleport';

export interface NpcDef {
  id: string;
  name: string;
  title: string;
  mapId: MapId;
  x: number;
  z: number;
  services: NpcServiceType[];
  greeting: string;
  factionScope?: 'righteous' | 'evil';
}

export interface DropEntry {
  itemId: string;
  chance: number;
  minQty?: number;
  maxQty?: number;
  rarityRoll?: 'monster_default' | 'rare_or_epic' | 'epic_or_legendary';
}

export interface MonsterTemplate {
  id: string;
  name: string;
  level: number;
  maxHp: number;
  atk: number;
  def: number;
  aggroRange: number;
  attackRange: number;
  leashRange: number;
  moveSpeed: number;
  attackCooldownSec: number;
  respawnSec: number;
  exp: number;
  goldMin: number;
  goldMax: number;
  isBoss: boolean;
  scale: number;
  primaryColor: string;
  accentColor: string;
  drops: DropEntry[];
}

export interface SpawnZoneDef {
  id: string;
  name: string;
  mapId: MapId;
  monsterId: string;
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  count: number;
}

export type QuestCategory = 'main' | 'transfer' | 'bounty';

export type QuestObjectiveType = 'talk' | 'kill' | 'collect' | 'enhance' | 'faction';

export interface QuestObjectiveDef {
  type: QuestObjectiveType;
  targetId: string;
  label: string;
  required: number;
}

export interface QuestDef {
  id: string;
  code: string;
  title: string;
  category: QuestCategory;
  description: string;
  giverNpcId: string;
  turnInNpcId: string;
  minLevel: number;
  prereqQuestId?: string;
  requiredJobTier?: number;
  repeatable?: boolean;
  silverCost?: number;
  grantsJobTier?: number;
  objectives: QuestObjectiveDef[];
  rewardExp: number;
  rewardGold: number;
  rewardItems?: Array<{ itemId: string; count: number; rarity?: ItemRarity }>;
  rewardTitle?: string;
}

export interface QuestProgressDTO {
  questId: string;
  status: 'active' | 'completed';
  counts: number[];
  completedCount: number;
}

export interface ParagonAllocation {
  vitality: number;
  might: number;
  fortune: number;
}

export interface AutoSettings {
  autoPotionHpPct: number;
  autoPotionMpPct: number;
  autoHunt: boolean;
}

export interface DerivedStats {
  maxHp: number;
  maxMp: number;
  atkMin: number;
  atkMax: number;
  def: number;
  hit: number;
  dodge: number;
  critRate: number;
  critDamage: number;
  moveSpeed: number;
  comboChance: number;
  rageGainMult: number;
  rageDurationBonusSec: number;
  reflectChance: number;
  armorPenChance: number;
  skillDamageBonus: number;
  lifestealPct: number;
  damageReduction: number;
  cooldownReduction: number;
  goldBonusPct: number;
  dropBonusPct: number;
  aoeRadiusBonus: number;
  extraQigongLevels: number;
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
  minLevelReq: number;
  requiresTransfer1: boolean;
  halfExtent: number;
  safeZone: SafeZoneConfig;
  spawnPoint: { x: number; z: number };
  allMonstersPassive: boolean;
  pkAllowed: boolean;
}

export interface PartyMemberDTO {
  characterId: string;
  name: string;
  level: number;
  paragonLevel: number;
  faction: Faction;
  mapId: MapId;
  hp: number;
  maxHp: number;
  isLeader: boolean;
  online: boolean;
}

export interface PartyStateDTO {
  id: string;
  leaderId: string;
  members: PartyMemberDTO[];
}

export interface ChatMessageDTO {
  id: string;
  channel: 'world' | 'party' | 'system';
  senderId: string;
  senderName: string;
  faction?: Faction;
  content: string;
  timestamp: number;
}

export interface CombatEvent {
  id: string;
  mapId: MapId;
  kind: 'damage' | 'heal' | 'skill' | 'levelup' | 'loot' | 'death';
  sourceId: string;
  targetId?: string;
  skillId?: BladeSkillId;
  faction?: Faction;
  x: number;
  z: number;
  amount?: number;
  isCrit?: boolean;
  isMiss?: boolean;
  label?: string;
}

export interface HealthStatus {
  ok: boolean;
  playersOnline: number;
  roomsActive: number;
  uptime: number;
  avgTickMs?: number;
}

export interface StallSlotDTO {
  slotIndex: number;
  item: ItemInstance;
  price: number;
}

export interface StallSnapshotDTO {
  ownerCharacterId: string;
  ownerName: string;
  ownerLevel: number;
  title: string;
  mapId: MapId;
  x: number;
  z: number;
  slots: StallSlotDTO[];
}

export interface StallSummaryDTO {
  ownerCharacterId: string;
  ownerName: string;
  ownerLevel: number;
  title: string;
  itemCount: number;
  x: number;
  z: number;
}
