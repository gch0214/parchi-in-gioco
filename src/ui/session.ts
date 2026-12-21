// 一局对战：持有 GameState，界面只拿到自己的 PlayerView 和合法动作。
import {
  applyAction, createRuleset, gameResult, legalActions, newGame, redactEvent, seedToState, shuffled, SYSTEM, viewFor, waitingFor,
  type Action, type GameEvent, type GameResult, type GameState, type LogEntry, type NewGameOptions, type PlayerId, type PlayerView,
} from '../engine/index.ts';
import { chooseAction, takeTurns } from '../ai/index.ts';
import { eventText } from './text.ts';

export const ME = 0;

export interface GameSetup {
  playerCount: number;
  seed: string;
  /** 空字符串表示随机。 */
  park: string;
  style: 'easy' | 'full';
}

export interface Saved { setup: GameSetup; log: LogEntry[] }

/** 单步推进的结果：acted 有人行动；system 系统推进了一步；idle 都在等真人。 */
export type StepKind = 'acted' | 'system' | 'idle';

function optionsOf(setup: GameSetup): NewGameOptions {
  const ruleset = createRuleset();
  const parks = shuffled({ rng: seedToState(`parks:${setup.seed}`) }, Object.keys(ruleset.parks));
  if (setup.park) parks.unshift(...parks.splice(parks.indexOf(setup.park), 1));
  return { ruleset, seed: setup.seed, playerCount: setup.playerCount, parks: parks.slice(0, setup.playerCount) };
}

/** 规则引擎之上的一层：累积播报文字。正式对局和教程共用。 */
export class Table {
  /** 每条播报带轮次；round 为0表示开局。 */
  readonly messages: { round: number; text: string }[] = [];
  /** 自己的能力刚发挥的作用，界面取走后清空。 */
  notices: string[] = [];
  protected state: GameState;

  constructor(options: NewGameOptions, log: readonly LogEntry[] = []) {
    const r = newGame(options);
    this.state = r.state;
    this.report(r.events);
    for (const e of log) this.apply(e.action, e.player);
    this.notices = [];
  }

  get view(): PlayerView { return viewFor(this.state, ME); }
  get over(): boolean { return this.state.phase === 'over'; }
  get result(): GameResult | null { return this.over ? gameResult(this.state) : null; }
  get log(): readonly LogEntry[] { return this.state.log; }
  /** 真人此刻的合法动作；没轮到则为空。 */
  get legal(): Action[] { return this.over ? [] : legalActions(this.state, ME); }

  apply(action: Action, player: PlayerId = ME): void {
    const r = applyAction(this.state, player, action);
    this.state = r.state;
    this.report(r.events);
  }

  private report(events: GameEvent[]): void {
    const v = this.view;
    for (const e of events) {
      const text = eventText(v, redactEvent(e, ME));
      if (!text) continue;
      this.messages.push({ round: v.round, text });
      if (e.type === 'perk' && e.player === ME) this.notices.push(text.replace('你的', ''));
      // 直接影响真人的结果也提示一下
      if (((e.type === 'points' || e.type === 'storm_paid') && e.player === ME) || (e.type === 'trapianto_done' && e.to === ME)
        || (e.type === 'trade_done' && (e.player === ME || e.to === ME)) || (e.type === 'call_failed' && e.player === ME)) this.notices.push(text);
    }
  }
}

export class Session extends Table {
  readonly setup: GameSetup;

  constructor(setup: GameSetup, log: readonly LogEntry[] = []) {
    super(optionsOf(setup), log);
    this.setup = setup;
  }

  get saved(): Saved { return { setup: this.setup, log: this.state.log }; }
  /** 下一步是否由系统推进（亮牌、结算事件、进入下一轮）。 */
  get systemNext(): boolean { return waitingFor(this.state)[0] === SYSTEM; }

  /** 推进一步：系统或某位电脑玩家。随机数由种子和步数决定，读档后走法不变。 */
  step(): StepKind {
    const s = this.state;
    const waiting = waitingFor(s);
    if (waiting[0] === SYSTEM) {
      this.apply({ type: 'advance' }, SYSTEM);
      return 'system';
    }
    const others = waiting.filter((p) => p !== ME);
    if (others.length === 0) return 'idle';
    const actor = takeTurns(others, s.log.length);
    const rng = { rng: seedToState(`${this.setup.seed}:ai:${s.log.length}:${actor}`) };
    this.apply(chooseAction(viewFor(s, actor), legalActions(s, actor), this.setup.style, rng), actor);
    return 'acted';
  }
}
