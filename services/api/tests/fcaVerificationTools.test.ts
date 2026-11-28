import { describe, expect, it } from 'vitest';
import type { FcaExternalTools, FcaToolDefinition } from '../src/mind/action/fca/fcaPorts.js';
import { createFcaProgressTools } from '../src/mind/action/fca/fcaProgressTools.js';
import { toolOk } from '../src/mind/tools/shannonTools.js';
import { combineFcaTools } from '../src/wiring/fcaMinecraftTools.js';

// 11/29 Minecraft run 28: the LLM-centred mode offered the model mc.act, mc.view and mc.probe only, so the dragon's binding conditions
// (mc.goal-evidence) were "not_offered" and a kill could never be verified. The record is now a verification-only tool.
const tool = (name: string): FcaToolDefinition => ({ name, description: name, input: { type: 'object', properties: {}, required: [], additionalProperties: false },
  domain: 'minecraft_body', effect: 'read', cost: 'none', audiences: ['owner_alone'], surfaces: ['text'] } as unknown as FcaToolDefinition);
const binding = { id: 'dragon-binding', conditions: [{ id: 'witnessed-dragon', tool: 'mc.goal-evidence', input: {}, path: 'boss.verified', operator: 'eq' as const, expected: true }] };

function body(verification: boolean) {
  const calls: string[] = [];
  const port: FcaExternalTools = {
    definitions: [tool('mc.act')],
    ...(verification ? { verificationDefinitions: [tool('mc.goal-evidence')] } : {}),
    async execute(call) { calls.push(call.name); return toolOk(JSON.stringify({ boss: { verified: true } })); },
  };
  return { port, calls };
}
const call = () => ({ scopeKey: 'owner', taskId: 'dragon', operationId: 'complete-1', name: 'fca_complete', input: {}, signal: new AbortController().signal });

describe('a verification-only tool', () => {
  it('is not in the model\'s menu, yet the goal\'s verification reads it and the kill is verified', async () => {
    const { port, calls } = body(true);
    const combined = combineFcaTools(port);
    expect(combined.definitions.map(definition => definition.name)).toEqual(['mc.act']);
    expect(combined.verificationDefinitions?.map(definition => definition.name)).toEqual(['mc.goal-evidence']);
    const tools = createFcaProgressTools(combined, { permit: async () => {}, binding });
    expect(tools.definitions.some(definition => definition.name === 'mc.goal-evidence')).toBe(false);
    const result = await tools.progress.verifyCompletion(call(), async () => {});
    expect(result.status).toBe('verified');
    expect(calls).toEqual(['mc.goal-evidence']);
  });

  it('without it the verification is refused as before (not offered), and nothing is called', async () => {
    const { port, calls } = body(false);
    const tools = createFcaProgressTools(combineFcaTools(port), { permit: async () => {}, binding });
    const result = await tools.progress.verifyCompletion(call(), async () => {});
    expect(result.status).toBe('not_verified');
    expect(result.checks.map(check => check.failure)).toEqual(['not_offered']);
    expect(calls).toEqual([]);
  });
});
