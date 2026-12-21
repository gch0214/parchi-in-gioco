import plantsJson from '../../data/plants.json' with { type: 'json' };
import parksJson from '../../data/parks.json' with { type: 'json' };
import eventsJson from '../../data/events.json' with { type: 'json' };
import rulesJson from '../../data/rules.json' with { type: 'json' };
import type {
  Attribute, CardId, CityEvent, EventEffect, EventId, Park, ParkId, Plant, PlantId, Rules, Ruleset, SkillId, Version,
} from './types.ts';

export const ATTRIBUTES: readonly Attribute[] = ['ombra', 'bosco', 'acqua', 'ornamento', 'pioniere', 'habitat'];
export const DEFAULT_VERSION: Version = 'v0.2';

/** 试验性改动，不必修改数据文件。规则按字段深度合并，数组和 null 整体替换。 */
export interface RulesetOverrides {
  rules?: DeepPartial<Rules>;
  eventEffects?: Record<EventId, EventEffect>;
}

type DeepPartial<T> = T extends readonly unknown[] ? T : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

function merge<T>(base: T, patch: unknown): T {
  if (patch === undefined) return base;
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!isObj(base) || !isObj(patch)) return patch as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) out[k] = merge(out[k], v);
  return out as T;
}

export function createRuleset(version: Version = DEFAULT_VERSION, overrides: RulesetOverrides = {}): Ruleset {
  const base = (rulesJson as unknown as Record<string, Rules>)[version];
  if (!base) throw new Error(`未知规则版本：${version}`);
  const rules = merge(base, overrides.rules);

  const plants: Record<PlantId, Plant> = {};
  const cards: Record<CardId, Plant> = {};
  for (const p of plantsJson) {
    const plant: Plant = {
      ...p,
      skill: p.skill as SkillId,
      attributes: p.attributes[version] as Attribute[],
    };
    plants[p.id] = plant;
    for (let i = 1; i <= p.copies; i++) cards[`${p.id}#${i}`] = plant;
  }

  const parks: Record<ParkId, Park> = {};
  for (const p of parksJson) parks[p.id] = p as Park;

  const events: Record<EventId, CityEvent> = {};
  for (const e of eventsJson) {
    events[e.id] = { id: e.id, zh: e.zh, it: e.it, effect: overrides.eventEffects?.[e.id] ?? (e.effect[version] as EventEffect) };
  }
  for (const id of Object.keys(overrides.eventEffects ?? {})) {
    if (!events[id]) throw new Error(`未知事件：${id}`);
  }
  return { version, rules, plants, parks, events, cards };
}
