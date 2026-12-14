import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { loadAgentRegistry } from './agent-runtime.ts';
import { createBuiltinSkillsRuntimeSync } from './skills-runtime.ts';
import { createSkillAuditLog } from './skill-audit.ts';
import { createSkillConsentRuntime } from './skill-consent-runtime.ts';
import { executeNvidiaToolCall, getAllowedNvidiaTools } from './tool-runtime.ts';
import { createHafizePlatform, type HafizePlatform } from './hafize-platform.ts';

let platform: HafizePlatform; let server: Server; let base = ''; let upstashCalls = 0;
const conversation = 'conv_recovery_outage_1'; const turn = 'turn_recovery_outage_1';

beforeAll(async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'hafize-recovery-'));
  platform = createHafizePlatform({
    root: fileURLToPath(new URL('../', import.meta.url)),
    env: { HAFIZE_DATA_DIR: dataDir, HAFIZE_WORKSPACE_DIR: join(dataDir, 'ws'), HAFIZE_AUTH_TOKEN: 'x'.repeat(40), UPSTASH_REDIS_REST_URL: 'https://test.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'token', HAFIZE_BACKUP_UPSTASH: 'off' },
    apiKey: '', nimBaseUrl: 'http://127.0.0.1:9',
    chat: async () => ({ choices: [{ message: { content: '{}' } }] }),
    webTools: { search: async () => ({ results: [] }), wikipedia: async () => ({}), news: async () => ({ items: [] }), rates: async () => ({}), readPage: async () => ({}) } as never,
    registry: await loadAgentRegistry(),
    skillsRuntime: createBuiltinSkillsRuntimeSync({ auditLog: createSkillAuditLog(), consentRuntime: createSkillConsentRuntime({ filePath: join(dataDir, 'consents.json') }) }),
    executeTool: executeNvidiaToolCall as never, allowedTools: getAllowedNvidiaTools as never,
    // Upstash is out (quota or outage): every command fails.
    upstashFetchImpl: (async () => { upstashCalls++; throw new Error('quota'); }) as typeof fetch
  } as never);
  server = createServer(async (req, res) => {
    Object.defineProperty(req, '__hafizePrincipal', { value: { ownerId: 'owner1', sessionId: 's' } });
    if (!(await platform.handle(req, res, new URL(req.url || '/', 'http://localhost')))) { res.statusCode = 404; res.end('{}'); }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => { await new Promise((resolve) => server.close(resolve)); await platform.shutdown(); });

const recover = (recoveryToken: string, id = turn) => fetch(`${base}/api/task-results/agent-turn/${id}/recover`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conversationId: conversation, recoveryToken }) });

it('shows the browser capsule marked unverified while the durable journal is out', async () => {
  const turns = platform.agentTurns;
  expect(turns.begin('owner1', conversation, turn, []).accepted).toBe(true);
  turns.finish('owner1', turn, 'interrupted', 'Yarıda kaldı.');
  const token = turns.exportRecovery('owner1', turn);
  expect(token).not.toBe('');
  const response = await recover(token);
  expect(response.status).toBe(200);
  const body = await response.json() as Record<string, unknown>;
  expect(body).toMatchObject({ id: turn, conversationId: conversation, unverified: true, error: 'AGENT_JOURNAL_UNAVAILABLE' });
  expect(upstashCalls).toBeGreaterThan(0);
});

it('still reports the outage when there is no valid capsule', async () => {
  const response = await recover('not-a-capsule', 'turn_unknown_elsewhere');
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: 'AGENT_JOURNAL_UNAVAILABLE' });
});
