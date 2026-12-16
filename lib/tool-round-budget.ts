// A tool-round budget that starts from the work mode (#1576) and can grow while the turn keeps
// making real progress. A short lookup that the reader underestimated should not be cut off in the
// middle of a chain of different tools, and a successful write must still get the rounds that
// verify it. A model that calls the same tool again and again, or whose calls fail, gets no more
// rounds. Every extension keeps one model call in reserve for the final answer, so growing the
// budget never spends the free quota the run was given and never leaves the user without a reply.

export interface RoundOutcome {
  readonly name: string;
  readonly ok: boolean;
  /** The loop guard refused the call because the same call already ran. */
  readonly repeated?: boolean;
}

export type ExtensionReason = 'new_tool' | 'verification';
export type HoldReason = 'at_ceiling' | 'extensions_used' | 'quota_reserve' | 'provider_pressure' | 'repeated' | 'no_success' | 'same_tools';

export interface ExtensionDecision {
  readonly extended: boolean;
  readonly limit: number;
  readonly reason: ExtensionReason | HoldReason;
}

export interface ToolRoundBudgetOptions {
  /** Rounds the work mode allows at first (modeRoundBudget). */
  readonly initial: number;
  /** Hard server ceiling; the budget never grows past it. */
  readonly ceiling: number;
  /** Rounds added per extension. Defaults to half the initial budget, at least 2. */
  readonly step?: number;
  /** Most extensions one turn may get. */
  readonly maxExtensions?: number;
  /** Tools whose success needs a following read to verify it. */
  readonly mutationTools?: ReadonlySet<string>;
}

export const TOOL_ROUND_EXTENSION_LIMITS = Object.freeze({ maxExtensions: 3, minimumStep: 2 });

export function createToolRoundBudget(options: ToolRoundBudgetOptions) {
  const ceiling = Math.max(1, Math.floor(options.ceiling));
  let limit = Math.max(1, Math.min(ceiling, Math.floor(options.initial)));
  const step = Math.max(TOOL_ROUND_EXTENSION_LIMITS.minimumStep, Math.floor(options.step ?? Math.ceil(limit / 2)));
  const maxExtensions = Math.max(0, Math.floor(options.maxExtensions ?? TOOL_ROUND_EXTENSION_LIMITS.maxExtensions));
  const mutations = options.mutationTools ?? new Set<string>();
  const usedTools = new Set<string>();
  let lastRound: readonly RoundOutcome[] = [];
  let lastNewTools = 0;
  const reasons: ExtensionReason[] = [];
  return {
    limit: () => limit,
    initial: Math.max(1, Math.min(ceiling, Math.floor(options.initial))),
    ceiling,
    extensions: () => reasons.length,
    reasons: () => [...reasons],
    /** Record what one round's tool calls did. */
    record(outcomes: readonly RoundOutcome[]) {
      lastRound = outcomes;
      lastNewTools = 0;
      for (const outcome of outcomes) {
        if (outcome.ok && !outcome.repeated && !usedTools.has(outcome.name)) lastNewTools += 1;
        if (outcome.ok && !outcome.repeated) usedTools.add(outcome.name);
      }
    },
    /**
     * Called once the turn has used every round it has. Grows the budget only when the last round
     * reached a tool the turn had not used yet, or a write succeeded and needs verifying, and only
     * when the remaining model calls cover the new rounds plus the final answer. `providerHeadroom`
     * is how many more requests the provider's per-minute free limit allows right now; when it
     * cannot cover the new rounds the turn ends instead of waiting on, or tripping, that limit.
     */
    extend(callsRemaining: number | null, providerHeadroom: number | null = null): ExtensionDecision {
      const hold = (reason: HoldReason): ExtensionDecision => ({ extended: false, limit, reason });
      if (limit >= ceiling) return hold('at_ceiling');
      if (reasons.length >= maxExtensions) return hold('extensions_used');
      if (lastRound.some(outcome => outcome.repeated)) return hold('repeated');
      const succeeded = lastRound.filter(outcome => outcome.ok);
      if (!succeeded.length) return hold('no_success');
      const verification = succeeded.some(outcome => mutations.has(outcome.name));
      if (!verification && lastNewTools === 0) return hold('same_tools');
      const added = Math.min(step, ceiling - limit);
      if (callsRemaining !== null && callsRemaining < added + 1) return hold('quota_reserve');
      if (providerHeadroom !== null && providerHeadroom < added + 1) return hold('provider_pressure');
      const reason: ExtensionReason = verification ? 'verification' : 'new_tool';
      reasons.push(reason);
      limit += added;
      return { extended: true, limit, reason };
    }
  };
}

export type ToolRoundBudget = ReturnType<typeof createToolRoundBudget>;

/**
 * The note the final, tool-free answer gets when the rounds ran out: say plainly that the work
 * stopped part way, why, and that "devam et" picks it up again with the full budget.
 */
export function roundBudgetStopNote(budget: ToolRoundBudget): string {
  const grown = budget.extensions() ? ` (ilerleme görüldüğü için ${budget.extensions()} kez uzatıldı)` : '';
  return `Bu tur için ayrılan ${budget.limit()} araç turu doldu${grown}. Kullanıcıya işin bu turda bitmediğini, ` +
    'neyin tamamlandığını ve neyin kaldığını açıkça söyle. "Devam et" yazarsa kaldığın yerden tam araç bütçesiyle ' +
    'süreceğini belirt. Bitmeyen işi bitmiş gibi anlatma.';
}
