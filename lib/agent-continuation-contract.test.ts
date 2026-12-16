import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');

describe('agent completion server wiring', () => {
  it('uses a bounded configurable multi-tool budget instead of four hardcoded rounds', () => {
    expect(source).toMatch(/MAX_AGENT_TOOL_ROUNDS = boundedEnvInteger\(process\.env\.HAFIZE_AGENT_TOOL_ROUNDS, 200, 4, 200\)/);
    expect(source).not.toContain('const MAX_AGENT_TOOL_ROUNDS = 4;');
  });

  it('reminds the agent to use authorized development tools before spending the whole budget reading', () => {
    expect(source).toContain('round % 4 === 0');
    expect(source).toContain('workingMessages[budgetReminderIndex] = reminder');
    expect(source).toContain('10_800_000, 60_000, 10_800_000');
    expect(source).toContain('${roundBudget.limit() - round}');
    expect(source).toContain('github_develop');
    expect(source).toContain('Kullanıcı izni ve araç güvenlik sınırları değişmez');
  });

  it('offers a second model repair and deterministic honest fallback', () => {
    expect(source).toContain('buildFinalToolInstruction(toolSummary)');
    expect(source).toContain('isEmptyOrProgressOnlyAnswer(finalText)');
    expect(source).toContain('incompleteAgentRunAnswer(toolSummary, incompleteReason)');
    expect(source).not.toContain('Soruyu biraz farklı ifade ederek tekrar sorabilir misin?');
  });

  it('reports a local budget stop without another model round or a successful task claim', () => {
    const beforeFinal = source.indexOf('const finalInstruction = buildFinalToolInstruction(toolSummary)');
    const guard = source.lastIndexOf('if (AGENT_CALL_BUDGET.exhausted())', beforeFinal);
    expect(guard).toBeGreaterThan(0);
    expect(source.slice(guard, beforeFinal)).toContain("incompleteAgentRunAnswer(toolSummary, 'call_budget'), false, true");
    expect(source.slice(guard, beforeFinal)).toContain('return;');
    const failRound = source.slice(source.indexOf('const failRound = async'), source.indexOf('let broadPlan:BroadDevelopmentPlan'));
    expect(failRound).toContain('isAgentCallBudgetExceeded(error)');
    expect(failRound).toContain("incompleteAgentRunAnswer(toolSummary, 'call_budget'), false, true");
    expect(source).toContain("if (AGENT_CALL_BUDGET.exhausted()) incompleteReason = 'call_budget';");
  });

  it('marks unresolved tasks as failed rather than success', () => {
    expect(source).toContain('incomplete_agent_answer');
    expect(source).toContain('ok: !anyToolFailed && !unresolved');
  });
});
