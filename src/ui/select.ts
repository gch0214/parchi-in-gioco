// 选牌逻辑：可点的牌完全由合法动作推出，界面自身不含规则。
import type { Action } from '../engine/index.ts';

/** 一次选择：在 options 中逐步点选，直到唯一确定一个动作。 */
export interface Selection {
  prompt: string;
  options: Action[];
  /** 已知的、不必再点的牌（发动技能的那张）。 */
  fixed: string[];
  picks: string[];
  /** 选完后还要按确认。 */
  confirm: boolean;
}

export const playerToken = (id: number): string => `p:${id}`;

/** 一个动作涉及的牌和玩家。 */
export function tokensOf(a: Action): string[] {
  switch (a.type) {
    case 'trade_propose': return [a.give, playerToken(a.to)];
    case 'trade_answer': return a.give === null ? [] : [a.give];
    case 'exchange': return [...a.give, ...a.take];
    case 'plant': return [a.card];
    case 'open': case 'discard': case 'lose_planted': return a.cards;
    case 'respond': return a.with === 'protezione' ? [a.card] : [];
    case 'skill':
      if (a.skill === 'trapianto') return [a.card, a.own, a.theirs];
      if (a.skill === 'scambio') return [a.card, ...a.give, ...a.take];
      return [a.card, a.take];
    case 'ability':
      if (a.ability === 'exchange') return [...a.give, ...a.take];
      return 'take' in a ? [a.take] : [];
    default: return [];
  }
}

/** 以某张手牌为起点的动作：等量交换时它可以是换出的任意一张，其余动作须是第一张。 */
export function startsWith(a: Action, card: string): boolean {
  return a.type === 'exchange' ? a.give.includes(card) : a.type !== 'ability' && tokensOf(a)[0] === card;
}

function matching(s: Selection): Action[] {
  const need = [...s.fixed, ...s.picks];
  return s.options.filter((a) => {
    const t = tokensOf(a);
    return need.every((x) => t.includes(x));
  });
}

export function pickable(s: Selection): Set<string> {
  const have = new Set([...s.fixed, ...s.picks]);
  return new Set(matching(s).flatMap(tokensOf).filter((t) => !have.has(t)));
}

/** 已选的恰好构成一个动作时返回它。 */
export function complete(s: Selection): Action | null {
  const n = s.fixed.length + s.picks.length;
  return matching(s).find((a) => tokensOf(a).length === n) ?? null;
}

export function toggle(s: Selection, token: string): Selection {
  if (s.picks.includes(token)) return { ...s, picks: s.picks.filter((p) => p !== token) };
  return pickable(s).has(token) ? { ...s, picks: [...s.picks, token] } : s;
}
