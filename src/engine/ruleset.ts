import configJson from '../../data/config.json' with { type: 'json' };
import abilitiesJson from '../../data/abilities.json' with { type: 'json' };
import plantsJson from '../../data/plants.json' with { type: 'json' };
import parksJson from '../../data/parks.json' with { type: 'json' };
import eventsJson from '../../data/events.json' with { type: 'json' };
import type {
  Abilities, Attribute, CardId, CityEvent, Config, EventEffect, EventId, Park, ParkId, Plant, PlantId, SkillId, Ruleset,
} from './types.ts';

export const ATTRIBUTES: readonly Attribute[] = ['ombra', 'bosco', 'acqua', 'ornamento', 'pioniere', 'habitat'];

/** 试验性改动，不必修改数据文件。按字段深度合并；数组、goal_points 和 null 整体替换。 */
export interface RulesetOverrides {
  config?: Partial<Config>;
  abilities?: DeepPartial<Abilities>;
  eventEffects?: Record<EventId, EventEffect>;
  /** 植物 → 改用的技能。 */
  plantSkills?: Record<PlantId, SkillId>;
  /** 植物 → 增加几张。 */
  extraCopies?: Record<PlantId, number>;
}

type DeepPartial<T> = T extends readonly unknown[] ? T : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

function merge<T>(base: T, patch: unknown): T {
  if (patch === undefined) return base;
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!isObj(base) || !isObj(patch)) return patch as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in base)) throw new Error(`未知配置项：${k}`); // 避免拼错后悄悄无效
    out[k] = merge(out[k], v);
  }
  return out as T;
}

export function createRuleset(overrides: RulesetOverrides = {}): Ruleset {
  const base: Config = configJson;
  for (const k of Object.keys(overrides.config ?? {})) if (!(k in base)) throw new Error(`未知配置项：${k}`);
  const config = { ...base, ...overrides.config };
  const abilities = merge(abilitiesJson as unknown as Abilities, overrides.abilities);

  const plants: Record<PlantId, Plant> = {};
  const cards: Record<CardId, Plant> = {};
  for (const raw of plantsJson as Plant[]) {
    const plant: Plant = { ...raw, skill: overrides.plantSkills?.[raw.id] ?? raw.skill, copies: raw.copies + (overrides.extraCopies?.[raw.id] ?? 0) };
    plants[plant.id] = plant;
    for (let i = 1; i <= plant.copies; i++) cards[`${plant.id}#${i}`] = plant;
  }
  for (const id of Object.keys({ ...overrides.plantSkills, ...overrides.extraCopies })) if (!plants[id]) throw new Error(`未知植物：${id}`);
  const parks: Record<ParkId, Park> = {};
  for (const p of parksJson as Park[]) parks[p.id] = p;

  const events: Record<EventId, CityEvent> = {};
  for (const e of eventsJson as CityEvent[]) events[e.id] = { ...e, effect: overrides.eventEffects?.[e.id] ?? e.effect };
  for (const id of Object.keys(overrides.eventEffects ?? {})) if (!events[id]) throw new Error(`未知事件：${id}`);
  return { config, abilities, plants, parks, events, cards };
}
