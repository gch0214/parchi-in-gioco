import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { ATTRIBUTES, createRuleset } from '../src/engine/index.ts';

test('数据文件与说明第7节一致', () => {
  const spec = readFileSync('docs/spec.md', 'utf8');
  for (const name of ['plants', 'parks', 'events']) {
    const block = new RegExp(`### ${name}\\.json[\\s\\S]*?\`\`\`json\\n([\\s\\S]*?)\`\`\``).exec(spec)![1]!;
    expect(JSON.parse(readFileSync(`data/${name}.json`, 'utf8'))).toEqual(JSON.parse(block));
  }
});

test.each(['v0.1', 'v0.2'] as const)('%s：54张植物，每张恰有两种属性，8座公园都有技能', (v) => {
  const rs = createRuleset(v);
  expect(Object.keys(rs.cards)).toHaveLength(54);
  for (const p of Object.values(rs.plants)) {
    expect(new Set(p.attributes).size).toBe(2);
    for (const a of p.attributes) expect(ATTRIBUTES).toContain(a);
  }
  expect(Object.keys(rs.rules.abilities).sort()).toEqual(Object.keys(rs.parks).sort());
  expect(Object.keys(rs.events)).toHaveLength(10);
});

test('v0.2 六种属性各出现在6种植物上', () => {
  const plants = Object.values(createRuleset('v0.2').plants);
  for (const a of ATTRIBUTES) expect(plants.filter((p) => p.attributes.includes(a))).toHaveLength(6);
});

test('规则可覆盖且不影响原数据', () => {
  const rs = createRuleset('v0.2', {
    rules: { scoring: { handCardsPerPoint: null }, abilities: { nord: null } },
    eventEffects: { siccita: { type: 'penalty', attribute: 'acqua', points: -1 } },
  });
  expect(rs.rules.scoring.handCardsPerPoint).toBeNull();
  expect(rs.rules.scoring.perPlanted).toBe(1);
  expect(rs.rules.abilities.nord).toBeNull();
  expect(rs.events.siccita!.effect.type).toBe('penalty');
  expect(createRuleset('v0.2').rules.scoring.handCardsPerPoint).toBe(2);
});
