// 一局对战：持有 GameState，界面只拿到自己的 PlayerView 和合法动作。
import {
  applyAction, createRuleset, currentActor, gameResult, legalActions, newGame, redactEvent, seedToState, shuffled, viewFor,
  type Action, type GameEvent, type GameResult, type GameState, type LogEntry, type PlayerView,
} from '../engine/index.ts';
import { chooseAction, type Style } from '../ai/index.ts';
import { eventText } from './text.ts';

export const ME = 0;

export interface GameSetup {
  playerCount: number;
  seed: string;
  /** 空字符串表示随机。 */
  park: string;
  style: Style;
}

export interface Saved { setup: GameSetup; log: LogEntry[] }

export class Session {
  readonly setup: GameSetup;
  readonly messages: string[] = [];
  /** 自己的能力刚发挥的作用，界面取走后清空。 */
  notices: string[] = [];
  private state: GameState;

  constructor(setup: GameSetup, log: readonly LogEntry[] = []) {
    this.setup = setup;
    const ruleset = createRuleset();
    const parks = shuffled({ rng: seedToState(`parks:${setup.seed}`) }, Object.keys(ruleset.parks));
    if (setup.park) parks.unshift(...parks.splice(parks.indexOf(setup.park), 1));
    const r = newGame({ ruleset, seed: setup.seed, playerCount: setup.playerCount, parks: parks.slice(0, setup.playerCount) });
    this.state = r.state;
    this.report(r.events);
    for (const e of log) this.apply(e.action);
  }

  get view(): PlayerView { return viewFor(this.state, ME); }
  get over(): boolean { return this.state.phase === 'over'; }
  get result(): GameResult | null { return this.over ? gameResult(this.state) : null; }
  get saved(): Saved { return { setup: this.setup, log: this.state.log }; }
  /** 轮到真人时的合法动作，否则为空。 */
  get legal(): Action[] { return currentActor(this.state) === ME ? legalActions(this.state) : []; }

  apply(action: Action): void {
    const r = applyAction(this.state, action);
    this.state = r.state;
    this.report(r.events);
  }

  /** 电脑玩家走一步。随机数由种子和步数决定，读档后走法不变。 */
  stepAi(): void {
    const actor = currentActor(this.state);
    if (actor === null || actor === ME) return;
    const rng = { rng: seedToState(`${this.setup.seed}:ai:${this.state.log.length}`) };
    this.apply(chooseAction(viewFor(this.state, actor), legalActions(this.state), this.setup.style, rng));
  }

  private report(events: GameEvent[]): void {
    const v = this.view;
    for (const e of events) {
      const t = eventText(v, redactEvent(e, ME));
      if (t) this.messages.push(t);
      if (t && e.type === 'perk' && e.player === ME) this.notices.push(t.replace('你的', ''));
    }
  }
}
