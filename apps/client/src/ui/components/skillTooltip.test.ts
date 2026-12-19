import { describe, expect, it } from 'vitest';
import { BLADE_SKILLS } from '@inksnow/shared';
import {
  classifySkillTag,
  resolveSkillEffectiveMpCost,
} from './SkillTooltip.js';

describe('@inksnow/client SkillTooltip helpers', () => {
  it('classifies all 9 blade skills with matching seal labels and tones', () => {
    expect(classifySkillTag(BLADE_SKILLS.blade_putong_zhanji)).toMatchObject({
      label: '门派普攻',
      tone: 'jade',
    });
    expect(classifySkillTag(BLADE_SKILLS.blade_duanshan_zhongpi)).toMatchObject({
      label: '单体武功',
      tone: 'gold',
    });
    expect(classifySkillTag(BLADE_SKILLS.blade_jifeng_sanlianzhan)).toMatchObject({
      label: '连斩武功',
      tone: 'gold',
    });
    expect(classifySkillTag(BLADE_SKILLS.blade_jingxue_tucizhan)).toMatchObject({
      label: '突进绝学',
      tone: 'azure',
    });
    expect(classifySkillTag(BLADE_SKILLS.blade_zhenyue_zhanhou)).toMatchObject({
      label: '群体武功',
      tone: 'jade',
    });
    expect(classifySkillTag(BLADE_SKILLS.blade_moxue_xuanfengzhan)).toMatchObject({
      label: '群体武功',
      tone: 'jade',
    });
    expect(classifySkillTag(BLADE_SKILLS.blade_duanxue_liedizhan)).toMatchObject({
      label: '宗师群攻',
      tone: 'gold',
    });
    expect(classifySkillTag(BLADE_SKILLS.blade_taxue_qinggong)).toMatchObject({
      label: '轻功身法',
      tone: 'azure',
    });
    expect(classifySkillTag(BLADE_SKILLS.blade_moyan_feixue)).toMatchObject({
      label: '怒气爆发',
      tone: 'vermilion',
    });
  });

  it('resolves effective qinggong MP cost across tier 2 and tier 4', () => {
    expect(resolveSkillEffectiveMpCost(BLADE_SKILLS.blade_taxue_qinggong, 2)).toBe(4);
    expect(resolveSkillEffectiveMpCost(BLADE_SKILLS.blade_taxue_qinggong, 4)).toBe(2);
    expect(resolveSkillEffectiveMpCost(BLADE_SKILLS.blade_duanshan_zhongpi, 5)).toBe(10);
  });
});
