import { describe, expect, it } from 'vitest';
import type { LiveMoment } from '@shannon/mind';
import type { BodyObservation } from '../src/contracts/bodyControlContract.js';
import { createMomentDetector, OWN_BLAST_CAUSE } from '../src/surfaces/minecraft/minecraftMoments.js';
import { sceneFactLine, sceneLinePrompt } from '../src/surfaces/minecraft/minecraftSceneLine.js';
import { createHitWatch, OWN_BED_BLAST, OWN_BED_BLAST_WORDS } from '../src/surfaces/minecraft/minecraftLlmcHealth.js';

// Run 27 (11/29): the dragonbed MOD's blast of her own bed took 5 health with no hostile near, and she said "something hurt me".
const T0 = Date.parse('2026-11-29T05:00:00.000Z');
let sequence = 0;
const frame = (health: number, hits: Array<{ at: number; attackerType: string }> = []): BodyObservation => ({
  schemaVersion: 1, bodyId: 'minecraft:world', sequence: sequence++, stateAt: new Date(T0).toISOString(), receivedAt: new Date(T0).toISOString(), connected: true,
  state: {
    world: { dimension: 'the_end', health, food: 20, time: '1000', inventory: [] },
    combat: { recentHits: hits.map(hit => ({ at: new Date(hit.at).toISOString(), attackerId: null, attackerType: hit.attackerType, damage: 5, life: 1 })) },
  },
  facts: { alive: true, dimension: 'the_end' },
} as unknown as BodyObservation);

describe('a blow that was the blast of her own bed', () => {
  it('is a surprise whose cause is her own bed; an unnamed blow stays a surprise with no cause', () => {
    const own = createMomentDetector();
    own.observe(frame(20), T0);
    const said = own.observe(frame(15, [{ at: T0 + 480, attackerType: OWN_BED_BLAST }]), T0 + 500);
    expect(said.map(moment => [moment.kind, moment.facts.cause])).toEqual([['surprised', OWN_BLAST_CAUSE]]);

    const other = createMomentDetector();
    other.observe(frame(20), T0);
    const fall = other.observe(frame(15, [{ at: T0 + 480, attackerType: 'environment' }]), T0 + 500);
    expect(fall.map(moment => [moment.kind, moment.facts.cause])).toEqual([['surprised', undefined]]);

    // An own blast long before is not this blow.
    const late = createMomentDetector();
    late.observe(frame(20, [{ at: T0 - 9_000, attackerType: OWN_BED_BLAST }]), T0);
    expect(late.observe(frame(15, [{ at: T0 - 9_000, attackerType: OWN_BED_BLAST }]), T0 + 500).map(moment => moment.facts.cause)).toEqual([undefined]);
  });

  it('is told to the voice as her own blast, not as a cause she does not know', () => {
    const moment = (facts: LiveMoment['facts']): LiveMoment => ({ kind: 'surprised', key: 'surprised:1', at: T0, facts });
    expect(sceneFactLine(moment({ amount: 5, health: 15, cause: OWN_BLAST_CAUSE }))).toContain('自分で起こしたベッドの爆発');
    expect(sceneFactLine(moment({ amount: 5, health: 15 }))).toContain('原因は分からない');
    const { message } = sceneLinePrompt({ identity: 'X', persona: '', scene: null, main: moment({ amount: 5, health: 15, cause: OWN_BLAST_CAUSE }), also: [], recentSame: [], voice: true });
    expect(message).toContain('自分でベッドを爆発させた');
    expect(message).not.toContain('原因を決めつけない');
  });

  it('names the hitter in the head\'s health line in plain words', () => {
    const watch = createHitWatch(() => T0 + 1_000);
    watch.note(frame(15, [{ at: T0 + 500, attackerType: OWN_BED_BLAST }]));
    const line = watch.line(T0 + 1_000) ?? '';
    expect(line).toContain(OWN_BED_BLAST_WORDS);
    expect(line).not.toContain(OWN_BED_BLAST);
  });
});
