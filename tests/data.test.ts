import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { ATTRIBUTES, createRuleset } from '../src/engine/index.ts';

const spec = readFileSync('docs/spec.md', 'utf8');
const v4 = readFileSync('docs/spec-v0.4.md', 'utf8');
const data = (name: string) => JSON.parse(readFileSync(`data/${name}.json`, 'utf8'));
const inSpec = (name: string) => JSON.parse(new RegExp(`### ${name}\\.json[\\s\\S]*?\`\`\`json\\n([\\s\\S]*?)\`\`\``).exec(spec)![1]!);

test('植物、事件与 v0.3 第8节一致，植物张数和技能按 v0.4–v0.8 改动；配置和暴风雨按 v0.4、v0.5、v0.8 改动', () => {
  const storm = { type: 'storm', costs: 2, options: ['discard_1', 'lose_1_point'] };
  expect(data('events')).toEqual(inSpec('events').map((e: { id: string }) => (e.id === 'temporale' ? { ...e, effect: storm } : e)));
  const four = ['farnia', 'salice', 'ginkgo', 'platano', 'frassino', 'ippocastano', 'carpino', 'acero', 'ontano', 'ciliegio'];
  expect(data('plants')).toEqual(inSpec('plants').map((p: { id: string }) => ({ ...p, ...(four.includes(p.id) && { copies: 4 }), ...(p.id === 'robinia' && { copies: 5 }), ...(p.id === 'acero' && { skill: 'trapianto' }) })));
  const { milestone_threshold: _, milestone_points: __, ...rest } = inSpec('config');
  const patch = JSON.parse(`{${/```json\n("milestone_slots"[\s\S]*?)```/.exec(v4)![1]}}`);
  expect(data('config')).toEqual({ ...rest, ...patch, rounds: 6, goal_points: { 2: 1, 3: 3 }, milestone_ability_threshold: 3, milestone_points_threshold: 4, milestone_points: 2, milestone_points_own_goals: true });
});

test('公园与 v0.3 一致，专属技能和时机与 v0.4（二）的表一致', () => {
  const rows = [...v4.matchAll(/^\| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/gm)].filter((m) => m[1] !== '公园');
  expect(rows).toHaveLength(8);
  for (const p of data('parks')) {
    const old = inSpec('parks').find((x: { id: string }) => x.id === p.id);
    expect({ ...p, ability: '', when: undefined }).toEqual({ ...old, ability: '', when: undefined });
    if (p.id !== 'cave') expect([p.ability, p.when]).toEqual(rows.find((r) => p.name.includes(r[1]!))!.slice(2, 4)); // v0.5 改了 Cave
  }
});

test('66张植物，每张恰有两种属性，六种属性各在6种植物上；公园和里程碑参数齐全', () => {
  const rs = createRuleset();
  expect(Object.keys(rs.cards)).toHaveLength(66);
  const plants = Object.values(rs.plants);
  for (const p of plants) expect(new Set(p.attributes).size).toBe(2);
  for (const a of ATTRIBUTES) expect(plants.filter((p) => p.attributes.includes(a))).toHaveLength(6);
  for (const a of ATTRIBUTES) expect(Object.values(rs.cards).filter((p) => p.attributes.includes(a))).toHaveLength(22);
  expect(Object.keys(rs.cards).length + Object.keys(rs.parks).length + Object.keys(rs.events).length).toBe(84);
  expect(Object.keys(rs.abilities.parks).sort()).toEqual(Object.keys(rs.parks).sort());
  expect(Object.keys(rs.abilities.milestones).sort()).toEqual([...ATTRIBUTES].sort());
  expect(Object.keys(rs.events)).toHaveLength(10);
});

test('配置可覆盖且不影响原数据；拼错的配置项报错', () => {
  const rs = createRuleset({
    config: { milestone_points: 4 }, abilities: { parks: { nord: null } },
    eventEffects: { temporale: { type: 'storm', costs: 1, options: ['discard_1'] } },
  });
  expect([rs.config.milestone_points, rs.config.rounds, rs.abilities.parks.nord]).toEqual([4, 6, null]);
  expect(createRuleset().config.milestone_points).toBe(2);
  expect(() => createRuleset({ config: { milestone_point: 3 } as never })).toThrow('未知配置项');
});
