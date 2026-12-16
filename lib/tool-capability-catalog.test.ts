import { describe, expect, it } from 'vitest';
import { executeNvidiaToolCall, getRuntimeCapabilities, getToolCapabilityCatalog } from './tool-runtime.ts';
import { compactToolCatalog, toolOutcomeStage, toolProfile } from './tool-capability-catalog.ts';
import { createAgentRunLedger } from './agent-run-ledger.ts';
import { missingToolInstruction, missingToolIntents, understandRequest } from './request-understanding.ts';

const agent = { id: 'primary', name: 'Hafize', toolPolicy: { default: 'deny' as const, allow: ['runtime.status', 'web.search', 'web.read'], deny: [], approvalRequired: [] } };
const search = async () => ({ results: [] });
const context = { traceId: 'trace', agent, registry: { agents: [agent] }, webTools: { search } };

describe('tool capability catalog', () => {
  it('describes every runtime tool with the same state the runtime reports', () => {
    const catalog = getToolCapabilityCatalog(agent, context);
    const runtime = getRuntimeCapabilities(agent, context);
    expect(catalog.length).toBe(runtime.catalogSize);
    const available = catalog.filter(item => item.state === 'available').map(item => item.name).sort();
    expect(available).toEqual([...runtime.availableTools].sort());
    expect(available).toEqual(['runtime_status', 'web_search']);
    // web_page_read is allowed by policy but its service is not connected here.
    expect(catalog.find(item => item.name === 'web_page_read')?.state).toBe('unavailable');
    expect(catalog.find(item => item.name === 'github_develop')?.state).toBe('not_authorized');
  });

  it('gives every tool a cost, a check, a success rule and only real alternatives', () => {
    const catalog = getToolCapabilityCatalog(agent, context);
    const names = new Set(catalog.map(item => item.name));
    for (const item of catalog) {
      expect(item.cost, item.name).toBeTruthy();
      expect(item.verification, item.name).toBeTruthy();
      expect(item.successCriteria.length, item.name).toBeGreaterThan(10);
      expect(item.errors).toContain('TOOL_UNAVAILABLE');
      for (const alternative of item.alternatives) {
        expect(names.has(alternative), item.name + ' -> ' + alternative).toBe(true);
        expect(alternative).not.toBe(item.name);
      }
    }
    expect(toolProfile('github_develop', 'repository')).toMatchObject({ cost: 'github_actions', verification: 'ci_and_release' });
    expect(toolProfile('memory_save', 'memory').verification).toBe('read_back');
  });

  it('reads actions and parameters from the tool schema', () => {
    const inspect = getToolCapabilityCatalog(agent, context).find(item => item.name === 'github_inspect');
    expect(inspect?.parameters).toContain('repository');
    expect(inspect?.actions.length).toBeGreaterThan(0);
  });

  it('offers only alternatives that this run can actually use', () => {
    const compact = compactToolCatalog(getToolCapabilityCatalog(agent, context));
    expect(compact.available.map(item => item.name)).toEqual(expect.arrayContaining(['runtime_status', 'web_search']));
    expect(compact.missing.find(item => item.name === 'news_search')?.useInstead).toEqual(['web_search']);
    expect(compact.missing.find(item => item.name === 'web_page_read')?.useInstead).toEqual([]);
  });

  it('keeps planned, executed, verified and failed apart', () => {
    expect(toolOutcomeStage(undefined)).toBe('planned');
    expect(toolOutcomeStage({ ok: false, error: 'TOOL_UNAVAILABLE' })).toBe('failed');
    expect(toolOutcomeStage({ ok: true, value: { status: 'ok' } })).toBe('executed');
    expect(toolOutcomeStage({ ok: true, value: { status: 200, body: 'ok' } })).toBe('executed');
    expect(toolOutcomeStage({ ok: true, value: { verified: true } })).toBe('verified');
    expect(toolOutcomeStage({ ok: true, value: { verification: { state: 'verified' } } })).toBe('verified');
    expect(toolOutcomeStage({ ok: true, value: { verification: { state: 'mismatch' } } })).toBe('executed');
  });

  it('records the stage in the run ledger instead of a bare ok', async () => {
    const ledger = createAgentRunLedger({ traceId: 'trace-ledger-1', agentId: 'primary' });
    const ran = ledger.recordToolStart('web_search');
    const result = await executeNvidiaToolCall(agent, { id: 'c1', type: 'function', function: { name: 'web_search', arguments: '{"query":"hava"}' } }, context);
    expect(ledger.recordToolFinish(ran.taskId, result).detail).toBe('executed');
    const checked = ledger.recordToolStart('memory_save');
    expect(ledger.recordToolFinish(checked.taskId, { ok: true, value: { verified: true } }).detail).toBe('verified');
    const missing = ledger.recordToolStart('web_page_read');
    const refused = await executeNvidiaToolCall(agent, { id: 'c2', type: 'function', function: { name: 'web_page_read', arguments: '{"url":"https://example.com"}' } }, context);
    expect(refused).toMatchObject({ ok: false, error: 'TOOL_UNAVAILABLE' });
    expect(ledger.recordToolFinish(missing.taskId, refused)).toMatchObject({ status: 'failed', detail: 'TOOL_UNAVAILABLE' });
  });

  it('marks each real tool call span with its stage', async () => {
    const { createTelemetry } = await import('./telemetry.ts'); const { openHafizeDb } = await import('./hafize-db.ts');
    const telemetry = createTelemetry({ db: openHafizeDb(':memory:') });
    await executeNvidiaToolCall(agent, { id: 'c3', type: 'function', function: { name: 'web_search', arguments: '{"query":"hava"}' } }, { ...context, telemetry } as never);
    expect(telemetry.summary().tools.find(row => row.name === 'web_search')).toMatchObject({ ok: 1, verified: 0, error: 0 });
  });

  it('names the missing ability when a request needs a tool this run lacks', () => {
    const understood = understandRequest('Yarın İstanbul\'da yağmur yağacak mı, bir de bunu e-postayla bana hatırlat');
    const missing = missingToolIntents(understood.intents, ['runtime_status', 'web_search']);
    expect(missing).toContain('weather');
    const text = missingToolInstruction(missing);
    expect(text).toContain('hava durumu servisi');
    expect(text).toContain('kullanmış, okumuş veya yapmış gibi davranma');
    expect(missingToolIntents(['weather'], ['weather_forecast'])).toEqual([]);
    expect(missingToolInstruction(['chat'])).toBe('');
  });
});
