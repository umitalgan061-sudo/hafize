// What a finished background run can honestly claim. A scheduled agent's answer is only text; the
// owner should see whether successful tool calls stand behind it, whether no tool was used at all,
// or whether the answer claims an action that no successful tool call backs. This is evidence of
// what ran, not proof that the answer is correct, so no state is called "doğrulandı".
import { claimCorrection, type ToolOutcome } from './answer-claim-check.ts';

export type ResultCheckState = 'tool_backed' | 'answer_only' | 'unbacked_claim';
export interface ResultCheck { readonly state: ResultCheckState; readonly toolsOk: number; readonly toolsFailed: number }
const STATES: readonly ResultCheckState[] = ['tool_backed', 'answer_only', 'unbacked_claim'];
const count = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 10_000;

/** A stored check, or null for anything malformed (old records simply have none). */
export function validResultCheck(raw: unknown): ResultCheck | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  if (Object.keys(v).length !== 3 || !STATES.includes(v.state as ResultCheckState) || !count(v.toolsOk) || !count(v.toolsFailed)) return null;
  const toolsOk = v.toolsOk as number, toolsFailed = v.toolsFailed as number;
  // A successful receipt count and its classification must agree, including
  // after importing older backups. Never promote a malformed check.
  if ((v.state === 'tool_backed' && toolsOk === 0) ||
      (v.state === 'answer_only' && toolsOk !== 0)) return null;
  return Object.freeze({ state: v.state as ResultCheckState, toolsOk, toolsFailed });
}

/** Tool outcomes from a run ledger: finished `tool:<name>` entries only. */
export function toolOutcomesFromLedger(entries: readonly { readonly action?: unknown; readonly status?: unknown; readonly detail?: unknown }[]): ToolOutcome[] {
  return entries.flatMap((entry) => {
    const action = typeof entry.action === 'string' ? entry.action : '';
    if (!/^tool:[A-Za-z0-9_][A-Za-z0-9_-]{0,127}$/.test(action) || (entry.status !== 'completed' && entry.status !== 'failed')) return [];
    return [{ name: action.slice(5), ok: entry.status === 'completed', error: entry.status === 'failed' ? String(entry.detail ?? '') : null }];
  });
}

/** Checks a finished answer; an unbacked claim gets the same plain correction the chat shows. */
export function checkRunResult(content: string, tools: readonly ToolOutcome[]): { content: string; check: ResultCheck } {
  const toolsOk = tools.filter((t) => t.ok).length, toolsFailed = tools.length - toolsOk;
  const correction = claimCorrection(content, tools);
  if (correction) return { content: `${content.trimEnd()}\n\n${correction}`, check: { state: 'unbacked_claim', toolsOk, toolsFailed } };
  return { content, check: { state: toolsOk ? 'tool_backed' : 'answer_only', toolsOk, toolsFailed } };
}
