import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveMoment } from '@shannon/mind';
import { LiveCommentary, type LiveWriteRequest } from '../src/surfaces/minecraft/minecraftLiveCommentary.js';
import { LiveSpeechOutbox } from '../src/surfaces/minecraft/minecraftLiveSpeech.js';

// 11/29, the owner: no monologue while Claude's test runs work (pressing the mod's 必要な時だけ button each time is a chore).
const T0 = Date.parse('2026-11-29T06:00:00.000Z');

describe('an operator\'s test run speaks only what is needed', () => {
  let clock = T0;
  beforeEach(() => { clock = T0; vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function setup(quiet: boolean | undefined) {
    const listeners: Array<(moment: LiveMoment) => void> = [];
    const requests: LiveWriteRequest[] = [];
    const outbox = new LiveSpeechOutbox(() => clock);
    outbox.receive([], { voice: true, humanSpeaking: false, sinceHumanMs: null, speechMode: 'chatty', speechRate: 'normal' });
    const engine = new LiveCommentary({
      live: { onMoment: listener => { listeners.push(listener); return () => undefined; }, inDanger: () => false,
        conversation: () => ({ replying: false, sinceHumanMilliseconds: null }), ...(quiet === undefined ? {} : { quietTask: () => quiet }) },
      outbox, now: () => clock,
      write: async request => { requests.push(request); return `言葉:${request.main.kind}`; },
    });
    engine.start();
    return { engine, requests, emit: (moment: LiveMoment) => listeners.forEach(listener => listener(moment)),
      settle: async () => { await vi.advanceTimersByTimeAsync(50); } };
  }
  const moment = (kind: LiveMoment['kind'], facts: LiveMoment['facts'] = {}): LiveMoment => ({ kind, key: `${kind}:${clock}`, at: clock, facts });

  it('leaves her monologue unwritten while the body says chatty, and still writes a cry of a fight', async () => {
    const f = setup(true);
    f.emit(moment('thinking', { why: 'ざいりょうがほしい' }));
    await f.settle();
    expect(f.requests).toEqual([]);
    expect(f.engine.stats().muted).toBe(1);
    f.emit(moment('attacked', { from: 'ゾンビ', count: 1, health: 14 }));
    await f.settle();
    expect(f.requests.map(request => request.main.kind)).toEqual(['attacked']);
    f.engine.stop();
  });

  it('the owner\'s request (or a live view that does not tell) is as chatty as before', async () => {
    for (const quiet of [false, undefined]) {
      const f = setup(quiet);
      f.emit(moment('thinking', { why: 'ざいりょうがほしい' }));
      await f.settle();
      expect(f.requests.map(request => request.main.kind)).toEqual(['thinking']);
      f.engine.stop();
    }
  });
});
