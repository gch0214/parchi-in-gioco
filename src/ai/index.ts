import { chooseAction, type Style } from './player.ts';
export { chooseAction, type Style };

/** 几位玩家可同时行动时，轮流来，避免总是同一座位抢先。 */
export function takeTurns<T>(waiting: readonly T[], step: number): T {
  return waiting[step % waiting.length]!;
}
