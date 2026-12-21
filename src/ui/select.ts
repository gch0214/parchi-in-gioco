// 选牌逻辑：可点的牌完全由合法动作推出，界面自身不含规则。
import type { Action, Attribute } from '../engine/index.ts';

/** 一次选择：在 options 中逐步点选，直到唯一确定一个动作。 */
export interface Selection {
  options: Action[];
  picks: string[];
}

export const playerToken = (id: number): string => `p:${id}`;
export const wantToken = (a: Attribute): string => `w:${a}`;
export const milestoneToken = (a: Attribute, choice: string): string => `m:${a}:${choice}`;

/** 一个动作涉及的牌、玩家和选项。 */
export function tokensOf(a: Action): string[] {
  switch (a.type) {
    case 'call': return [a.give, wantToken(a.want)];
    case 'call_answer': return a.give === null ? [] : [a.give];
    case 'call_choose': return a.player === null ? [] : [playerToken(a.player)];
    case 'milestone': return [milestoneToken(a.attribute, a.choice)];
    case 'exchange': return [...a.give, ...a.take];
    case 'plant': case 'place': return [a.card];
    case 'open': case 'discard': return a.cards;
    case 'storm_pay': return a.discard;
    case 'skill':
      if (a.skill === 'trapianto') return [a.own, a.theirs];
      return a.skill === 'scambio' ? [...a.give, ...a.take] : [a.take];
    case 'ability':
      if (a.ability === 'exchange') return [...a.give, ...a.take];
      if (a.ability === 'swap_discard') return [a.give, a.take];
      return a.ability === 'discard_extra_plant' ? a.cards : [];
    default: return [];
  }
}

function fits(options: readonly Action[], picks: readonly string[]): boolean {
  return options.some((a) => {
    const t = tokensOf(a);
    return picks.every((x) => t.includes(x));
  });
}

/** 出现在任一动作里的牌都可以点。 */
export function pickable(s: Selection): Set<string> {
  return new Set(s.options.flatMap(tokensOf));
}

/** 已选的恰好构成一个动作时返回它。 */
export function complete(s: Selection): Action | null {
  return s.options.find((a) => {
    const t = tokensOf(a);
    return t.length === s.picks.length && s.picks.every((x) => t.includes(x));
  }) ?? null;
}

/**
 * 点一下：已选的取消；能与已选的并存就加入；
 * 否则替换掉同一组里最早选的，再不行就从这张重新开始。
 */
export function toggle(s: Selection, token: string, groupOf: (token: string) => string): Selection {
  const { options, picks } = s;
  if (picks.includes(token)) return { options, picks: picks.filter((p) => p !== token) };
  if (!pickable(s).has(token)) return s;
  if (fits(options, [...picks, token])) return { options, picks: [...picks, token] };
  for (const old of picks.filter((p) => groupOf(p) === groupOf(token))) {
    const next = [...picks.filter((p) => p !== old), token];
    if (fits(options, next)) return { options, picks: next };
  }
  const others = picks.filter((p) => groupOf(p) !== groupOf(token) && fits(options, [p, token]));
  while (others.length && !fits(options, [...others, token])) others.pop();
  return { options, picks: [...others, token] };
}
