export type SectId = 'blade' | 'sword' | 'spear' | 'medic' | 'bow' | 'twinblade';

export type ArmorClass = 'heavy' | 'light' | 'robe';

export type Faction = 'none' | 'righteous' | 'evil';

export type MapId =
  | 'starter_village'
  | 'taoxi_road'
  | 'cuisong_forest'
  | 'redmaple_valley'
  | 'waterfall_plank'
  | 'bamboo_mist'
  | 'herb_marsh'
  | 'crimson_forge'
  | 'snowlisten_pass'
  | 'snow_summit'
  | 'paragon_realm';

export type TerrainParadigm = 'city' | 'A' | 'B' | 'C' | 'paragon';

export interface MapThemePalette {
  skyHex: string;
  groundHex: string;
  accentHex: string;
  foliageHex: string;
  waterHex?: string;
}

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

export type Gender = 'male' | 'female';

export type ItemRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export type CloakDye =
  | 'default'
  | 'qingyun_blue'
  | 'qingyun_crane_blue'
  | 'qingyun_emerald'
  | 'qingyun_silver_snow'
  | 'qingyun_starlight'
  | 'chixiao_red'
  | 'chixiao_amber_gold'
  | 'chixiao_bronze_flame'
  | 'chixiao_violet_flame'
  | 'chixiao_sovereign';

export interface CosmeticOverrides {
  characterModelKey?: string | null;
  weaponVisualId?: string | null;
  cloakVisualId?: string | null;
}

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

export type SwordSkillId =
  | 'sword_basic'
  | 'sword_feihong'
  | 'sword_yanfan'
  | 'sword_lingbo'
  | 'sword_wanjian'
  | 'sword_feixian'
  | 'sword_qinggong'
  | 'sword_jianxin_tongming';

export type SpearSkillId =
  | 'spear_basic'
  | 'spear_lingshe'
  | 'spear_longyin'
  | 'spear_chongfeng'
  | 'spear_hengsao'
  | 'spear_pozhen'
  | 'spear_qinggong'
  | 'spear_canglong_pozhen';

export type MedicSkillId =
  | 'medic_basic'
  | 'medic_huichun'
  | 'medic_bagua'
  | 'medic_lingdun'
  | 'medic_chunfeng'
  | 'medic_tianhua'
  | 'medic_qinggong'
  | 'medic_yidao_tongshen';

export type BowSkillId =
  | 'bow_basic'
  | 'bow_chuanxin'
  | 'bow_lianzhu'
  | 'bow_houtiao'
  | 'bow_jianyu'
  | 'bow_luoyue'
  | 'bow_qinggong'
  | 'bow_liuxing_zhuiyue';

export type TwinbladeSkillId =
  | 'twinblade_basic'
  | 'twinblade_yingxi'
  | 'twinblade_wulian'
  | 'twinblade_shanying'
  | 'twinblade_renfeng'
  | 'twinblade_xiuluo'
  | 'twinblade_qinggong'
  | 'twinblade_wuying_xiuluo';

export type AnySkillId =
  | BladeSkillId
  | SwordSkillId
  | SpearSkillId
  | MedicSkillId
  | BowSkillId
  | TwinbladeSkillId;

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

export type SwordQigongId =
  | 'sw_changhong'
  | 'sw_baibian'
  | 'sw_lianhuan'
  | 'sw_qingming'
  | 'sw_taixu'
  | 'sw_yihua'
  | 'sw_zhuifeng'
  | 'sw_hushen'
  | 'sw_benlei'
  | 'sw_huifeng'
  | 'sw_pokong'
  | 'sw_wuwo';

export type SpearQigongId =
  | 'sp_jinzhong'
  | 'sp_henglian'
  | 'sp_qiankun'
  | 'sp_lingjia'
  | 'sp_kuangfeng'
  | 'sp_mori'
  | 'sp_benlei'
  | 'sp_zhuanshou'
  | 'sp_chuanyun'
  | 'sp_huima'
  | 'sp_lingtian'
  | 'sp_zhenye';

export type MedicQigongId =
  | 'md_tixue'
  | 'md_yunqi'
  | 'md_taiji'
  | 'md_dianxue'
  | 'md_xisui'
  | 'md_changgong'
  | 'md_chunfeng'
  | 'md_lingdun'
  | 'md_xixing'
  | 'md_shennong'
  | 'md_xuanyin'
  | 'md_tianren';

export type BowQigongId =
  | 'bw_baibu'
  | 'bw_lieying'
  | 'bw_ningshen'
  | 'bw_wanjian'
  | 'bw_linghou'
  | 'bw_zhengben'
  | 'bw_fengchi'
  | 'bw_zhiming'
  | 'bw_wuming'
  | 'bw_ruijian'
  | 'bw_tianyu'
  | 'bw_liuguang';

export type TwinbladeQigongId =
  | 'b2_jingke'
  | 'b2_xinshen'
  | 'b2_kuaidao'
  | 'b2_suixing'
  | 'b2_jingzhun'
  | 'b2_xushi'
  | 'b2_canying'
  | 'b2_sanhua'
  | 'b2_pozhan'
  | 'b2_lianhuan'
  | 'b2_shunying'
  | 'b2_wuying';

export type AnyQigongId =
  | BladeQigongId
  | SwordQigongId
  | SpearQigongId
  | MedicQigongId
  | BowQigongId
  | TwinbladeQigongId;

export type BladeLegendaryAffixId =
  | 'kuanglan_juanxue'
  | 'xuezhan_bafang'
  | 'yidao_duanyue'
  | 'daohun_rusheng';

export type LegendaryAffixId =
  | BladeLegendaryAffixId
  | 'liuyun_huanying'
  | 'wanjian_qingcheng'
  | 'qingfeng_zhuyue'
  | 'jianyi_tongxuan'
  | 'longhun_pozhen'
  | 'qiangchu_rulong'
  | 'qianjun_piyi'
  | 'qiangwang_gaishi'
  | 'chunfeng_shili'
  | 'shengshou_lingguang'
  | 'taiji_shengsheng'
  | 'xinglin_shengxin'
  | 'xingluo_wujin'
  | 'chuanyang_guanri'
  | 'lingying_tuotu'
  | 'jianshen_guiwei'
  | 'qianji_yingsha'
  | 'shunxi_suoming'
  | 'jifeng_zhouren'
  | 'anying_zongshi';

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
  /** 背包/装备保护锁：锁定后禁止卖店、一键售出、拆解、强化、继承、洗练、摆摊与自动消耗 */
  locked?: boolean;
  /** 仅池子类药品使用：当前剩余可补充的气血/内力储备量 */
  poolRemaining?: number;
}

export interface ItemTemplate {
  id: string;
  name: string;
  factionNames?: {
    righteous: string;
    evil: string;
  };
  category: ItemCategory;
  rarity: ItemRarity;
  levelReq: number;
  buyPrice: number;
  sellPrice: number;
  stackable: boolean;
  maxStack: number;
  enhanceable: boolean;
  description: string;
  sectReq?: SectId;
  armorClassReq?: ArmorClass;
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
  /** 仅池子类药品使用：满额容量上限 */
  poolCapacity?: number;
  consumableEffect?:
    | 'potion'
    | 'hp_pool'
    | 'mp_pool'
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

export interface GenericSkillDef {
  id: AnySkillId;
  sect: SectId;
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
  extraArmorPenPct?: number;
  bossDamageBonusPct?: number;
  healSelfPct?: number;
  healAllyPct?: number;
  shieldMaxHpPct?: number;
  guaranteedCritSec?: number;
  dodgeCounterSec?: number;
  backstepMeters?: number;
  isToggle?: boolean;
  isBurst?: boolean;
}

export interface GenericQigongDef {
  id: AnyQigongId;
  sect: SectId;
  name: string;
  unlockLevel: number;
  requiredJobTier: number;
  maxLevel: number;
  description: string;
}

export interface SectConfig {
  id: SectId;
  name: string;
  weaponLabel: string;
  armorClass: ArmorClass;
  poem: [string, string];
  summary: string;
  starterWeaponId: string;
  starterArmorId: string;
  baseHp: number;
  hpPerLv: number;
  baseMp: number;
  mpPerLv: number;
  baseAtkMin: number;
  atkMinPerLv: number;
  baseAtkMax: number;
  atkMaxPerLv: number;
  baseDef: number;
  defPerLv: number;
  baseHit: number;
  hitPerLv: number;
  baseDodge: number;
  dodgePerLv: number;
  baseCritPct: number;
  basicIntervalSec: number;
  basicRange: number;
  qinggongTier2Pct: number;
  qinggongTier4Pct: number;
  vfxRighteous: [string, string];
  vfxEvil: [string, string];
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
  /** 可选多物品随机池（如全六大门派同阶装备）；命中掉落时从中均匀随机抽取 1 件，缺省则使用 itemId */
  itemPool?: string[];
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
  /** 可选：显式指定该片区的刷怪波数（未指定时按默认每波 6~8 只自动拆分） */
  packCount?: number;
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

export type AutoEquipAction = 'keep' | 'salvage' | 'sell';
export type AutoLootMinRarity = 'all' | 'uncommon' | 'rare';
export type AutoOutOfSupplyAction = 'stop' | 'recall' | 'none';
export type AutoPotionTierChoice =
  | 'auto'
  | 'small'
  | 'mid'
  | 'large'
  | 'xlarge'
  | 'supreme';

export interface AutoEquipPolicy {
  common: AutoEquipAction;
  uncommon: AutoEquipAction;
  rare: AutoEquipAction;
}

export interface AutoSettings {
  autoPotionHpPct: number;
  autoPotionMpPct: number;
  autoHunt: boolean;

  // 随身远程自动买药（按原价扣碎银）
  autoBuyHpPotion: boolean;
  autoBuyHpTier: AutoPotionTierChoice;
  autoBuyHpMinQty: number;
  autoBuyHpTargetQty: number;
  autoBuyMpPotion: boolean;
  autoBuyMpTier: AutoPotionTierChoice;
  autoBuyMpMinQty: number;
  autoBuyMpTargetQty: number;

  // 拾取入包即时整理（三态互斥，杜绝拆卖冲突；史诗/绝世强制保留）
  autoEquipPolicy: AutoEquipPolicy;
  autoProcessOtherSectOnly: boolean;
  autoSellJunk: boolean;

  // 自动拾取过滤
  autoLootEnabled: boolean;
  autoLootMinRarity: AutoLootMinRarity;

  // 战斗与安全策略
  autoHuntRadius: 20 | 35 | 50;
  autoUseSkills: boolean;
  autoSkillMinMpPct: number;
  autoOutOfSupplyAction: AutoOutOfSupplyAction;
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
  gender: Gender;
  faction: Faction;
  jobTier: number;
  level: number;
  paragonLevel: number;
  cloakDye: CloakDye;
  hideCloak: boolean;
  mapId: MapId;
  activeTitle: string;
  weaponItemId?: string;
  weaponEnhance?: number;
  cloakId?: string;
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
  terrainParadigm: TerrainParadigm;
  theme: MapThemePalette;
}

export interface PartyMemberDTO {
  characterId: string;
  name: string;
  sect?: SectId;
  level: number;
  paragonLevel: number;
  faction: Faction;
  mapId: MapId;
  hp: number;
  maxHp: number;
  mp?: number;
  maxMp?: number;
  x?: number;
  z?: number;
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
  channel: 'world' | 'party' | 'guild' | 'whisper' | 'system';
  senderId: string;
  senderName: string;
  recipientId?: string;
  recipientName?: string;
  faction?: Faction;
  content: string;
  timestamp: number;
}

export interface FriendEntryDTO {
  characterId: string;
  name: string;
  sect: SectId;
  faction: Faction;
  level: number;
  paragonLevel: number;
  mapId: MapId;
  online: boolean;
}

export interface BlacklistEntryDTO {
  characterId: string;
  name: string;
  createdAt: number;
}

export type GuildRank = 'leader' | 'vice' | 'elder' | 'member';

export interface GuildMemberDTO {
  characterId: string;
  name: string;
  sect: SectId;
  level: number;
  paragonLevel: number;
  rank: GuildRank;
  contribution: number;
  online: boolean;
  checkedInToday: boolean;
}

export interface GuildInfoDTO {
  id: string;
  name: string;
  faction: Faction;
  notice: string;
  leaderId: string;
  totalContribution: number;
  members: GuildMemberDTO[];
}

export interface GuildSummaryDTO {
  id: string;
  name: string;
  faction: Faction;
  memberCount: number;
  totalContribution: number;
  leaderName: string;
}

export type LeaderboardCategory = 'level' | 'enhance' | 'faction';

export interface LeaderboardEntryDTO {
  rank: number;
  characterId: string;
  name: string;
  sect: SectId;
  faction: Faction;
  level: number;
  paragonLevel: number;
  jobTier: number;
  score: number;
  detail: string;
}

export interface LeaderboardSnapshotDTO {
  category: LeaderboardCategory;
  updatedAt: number;
  entries: LeaderboardEntryDTO[];
}

export interface PlayerTitleDef {
  id: string;
  title: string;
  requirement: string;
}

export interface MailAttachmentItem {
  itemId: string;
  quantity: number;
  rarity?: ItemRarity;
}

export interface MailDTO {
  id: string;
  senderName: string;
  title: string;
  content: string;
  gold: number;
  items: MailAttachmentItem[];
  claimed: boolean;
  createdAt: number;
  expiresAt: number;
}

export interface CombatEvent {
  id: string;
  mapId: MapId;
  kind: 'damage' | 'heal' | 'skill' | 'levelup' | 'loot' | 'death';
  sourceId: string;
  targetId?: string;
  skillId?: AnySkillId;
  sect?: SectId;
  faction?: Faction;
  x: number;
  z: number;
  radius?: number;
  originX?: number;
  originZ?: number;
  amount?: number;
  isCrit?: boolean;
  isMiss?: boolean;
  label?: string;
}

export interface RoomHealthMetric {
  roomId: string;
  mapId: string;
  paragonTier: number;
  players: number;
  avgTickMs: number;
  p99TickMs: number;
}

export interface HealthStatus {
  ok: boolean;
  playersOnline: number;
  roomsActive: number;
  uptime: number;
  avgTickMs?: number;
  p99TickMs?: number;
  rooms?: RoomHealthMetric[];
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

export interface PlayerInspectDTO {
  characterId: string;
  name: string;
  sect: SectId;
  gender: Gender;
  faction: Faction;
  jobTier: number;
  level: number;
  paragonLevel: number;
  activeTitle: string;
  guildName: string | null;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  pkMode: boolean;
  hideCloak: boolean;
  cloakDye: CloakDye;
  partyId: string | null;
  stallTitle: string | null;
  equipped: Partial<Record<EquipmentSlot, ItemInstance>>;
  stats: DerivedStats;
}
