import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { ATTRIBUTES, createRuleset } from '../src/engine/index.ts';

test('数据文件与说明第8节一致', () => {
  const spec = readFileSync('docs/spec.md', 'utf8');
  for (const name of ['config', 'plants', 'parks', 'events']) {
    const block = new RegExp(`### ${name}\\.json[\\s\\S]*?\`\`\`json\\n([\\s\\S]*?)\`\`\``).exec(spec)![1]!;
    expect(JSON.parse(readFileSync(`data/${name}.json`, 'utf8'))).toEqual(JSON.parse(block));
  }
});

test('54张植物，每张恰有两种属性，六种属性各在6种植物上；公园和里程碑参数齐全', () => {
  const rs = createRuleset();
  expect(Object.keys(rs.cards)).toHaveLength(54);
  const plants = Object.values(rs.plants);
  for (const p of plants) expect(new Set(p.attributes).size).toBe(2);
  for (const a of ATTRIBUTES) expect(plants.filter((p) => p.attributes.includes(a))).toHaveLength(6);
  expect(Object.keys(rs.abilities.parks).sort()).toEqual(Object.keys(rs.parks).sort());
  expect(Object.keys(rs.abilities.milestones).sort()).toEqual([...ATTRIBUTES].sort());
  expect(Object.keys(rs.events)).toHaveLength(10);
});

test('配置可覆盖且不影响原数据；拼错的配置项报错', () => {
  const rs = createRuleset({
    config: { milestone_points: 3 }, abilities: { parks: { nord: null } },
    eventEffects: { temporale: { type: 'storm', discard: 1, or_lose_planted: 1 } },
  });
  expect([rs.config.milestone_points, rs.config.rounds, rs.abilities.parks.nord]).toEqual([3, 5, null]);
  expect(createRuleset().config.milestone_points).toBe(2);
  expect(() => createRuleset({ config: { milestone_point: 3 } as never })).toThrow('未知配置项');
});
