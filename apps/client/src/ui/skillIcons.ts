import type { AnySkillId } from '@inksnow/shared';

/**
 * 技能静态图标路径映射（与 @inksnow/shared 的全字完整拼音技能 ID 1:1 对应）
 */
export const SKILL_ICON_URLS: Partial<Record<AnySkillId, string>> = {
  blade_putong_zhanji: '/assets/iso/icons/skills/blade_putong_zhanji.png',
  blade_duanshan_zhongpi: '/assets/iso/icons/skills/blade_duanshan_zhongpi.png',
  blade_jifeng_sanlianzhan: '/assets/iso/icons/skills/blade_jifeng_sanlianzhan.png',
  blade_jingxue_tucizhan: '/assets/iso/icons/skills/blade_jingxue_tucizhan.png',
  blade_zhenyue_zhanhou: '/assets/iso/icons/skills/blade_zhenyue_zhanhou.png',
  blade_moxue_xuanfengzhan: '/assets/iso/icons/skills/blade_moxue_xuanfengzhan.png',
  blade_duanxue_liedizhan: '/assets/iso/icons/skills/blade_duanxue_liedizhan.png',
  blade_taxue_qinggong: '/assets/iso/icons/skills/blade_taxue_qinggong.png',
  blade_moyan_feixue: '/assets/iso/icons/skills/blade_moyan_feixue.png',
};

export const ACTION_SKILL_ICON_URLS = {
  meditate: '/assets/iso/icons/skills/action_meditate.png',
  recall: '/assets/iso/icons/skills/action_recall.png',
  pickup: '/assets/iso/icons/skills/action_pickup.png',
} as const;

/**
 * 获取技能静态图标 URL；尚未配置图标的技能返回 null，由 UI 自动回退至文字槽位样式
 */
export function getSkillIconUrl(skillId: AnySkillId | string | null | undefined): string | null {
  if (!skillId) return null;
  return SKILL_ICON_URLS[skillId as AnySkillId] ?? null;
}
