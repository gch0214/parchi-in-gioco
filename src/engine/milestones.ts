import { ATTRIBUTES } from './ruleset.ts';
import { countAttribute } from './scoring.ts';
import type { Attribute, CardId, MilestoneChoice, MilestoneRule, ParkId, Ruleset } from './types.ts';

interface Holder {
  planted: readonly CardId[];
  milestones: Partial<Record<Attribute, MilestoneChoice>>;
  perkUses?: Readonly<Partial<Record<Attribute, number>>>;
}

export type MilestoneStatus = 'none' | 'points' | 'active' | 'paused' | 'spent';

/** 属性不足时能力暂停，恢复后自动生效；有次数限制的用完为止。因此状态总是由当前数量推出。 */
export function milestoneStatus(rs: Ruleset, p: Holder, a: Attribute): MilestoneStatus {
  const m = p.milestones[a];
  if (!m) return 'none';
  if (m === 'points') return 'points';
  const rule = rs.abilities.milestones[a];
  if ('uses' in rule && rule.uses > 0 && (p.perkUses?.[a] ?? 0) >= rule.uses) return 'spent';
  return countAttribute(rs, p.planted, a) >= rs.config.milestone_ability_threshold ? 'active' : 'paused';
}

/** 若该玩家有某类生效中的能力（次数没用完），返回其属性和参数。 */
export function activePerk<T extends MilestoneRule['type']>(
  rs: Ruleset, p: Holder, type: T,
): (Extract<MilestoneRule, { type: T }> & { attribute: Attribute }) | null {
  for (const a of Object.keys(p.milestones) as Attribute[]) {
    const rule = rs.abilities.milestones[a];
    if (rule.type === type && milestoneStatus(rs, p, a) === 'active') {
      return { ...(rule as Extract<MilestoneRule, { type: T }>), attribute: a };
    }
  }
  return null;
}

/** 某种属性的里程碑还剩几个名额。 */
export function slotsLeft(rs: Ruleset, players: readonly Holder[], a: Attribute): number {
  return (rs.config.milestone_slots[players.length] ?? 0) - players.filter((p) => p.milestones[a]).length;
}

/** 这座公园在该属性上能不能拿里程碑的分。 */
export function pointsAllowed(rs: Ruleset, park: ParkId, a: Attribute): boolean {
  return rs.config.milestone_points_own_goals || !rs.parks[park]!.goals.includes(a);
}

/** 只看数量和自己的记录，不看名额：该玩家在各属性上够格的选择。 */
export function qualified(rs: Ruleset, p: Holder & { park: ParkId }): { attribute: Attribute; choice: MilestoneChoice }[] {
  const c = rs.config;
  return ATTRIBUTES.filter((a) => !p.milestones[a]).flatMap((attribute) => {
    const n = countAttribute(rs, p.planted, attribute);
    return ([['ability', c.milestone_ability_threshold], ['points', c.milestone_points_threshold]] as const)
      .filter(([choice, need]) => n >= need && (choice === 'ability' || pointsAllowed(rs, p.park, attribute))).map(([choice]) => ({ attribute, choice }));
  });
}
