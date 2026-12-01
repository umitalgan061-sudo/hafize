export type AgentCancellationTarget = { id: string; conversationId: string };
type Options = {
  confirm: () => Promise<boolean>;
  cancel: (target: AgentCancellationTarget) => Promise<{ cancelled?: boolean }>;
  onAcknowledged: (target: AgentCancellationTarget) => void;
  onUnconfirmed: () => void;
  refresh: () => void;
};
/** Explicit user intent only. A rejected/failed cancellation must not abort the local stream.
 * Deduplicate repeated clicks while confirmation or the network request is pending. */
export function createExplicitAgentCancellation(options: Options) {
  const pending = new Set<string>();
  return async (input: AgentCancellationTarget): Promise<void> => {
    const target = { id: input.id, conversationId: input.conversationId };
    if (!target.id || !target.conversationId) return;
    const key = JSON.stringify(target);
    if (pending.has(key)) return;
    pending.add(key);
    let requested = false;
    try {
      if (!await options.confirm()) return;
      requested = true;
      const result = await options.cancel(target);
      if (result?.cancelled === true) options.onAcknowledged(target);
      else options.onUnconfirmed();
    } catch {
      options.onUnconfirmed();
    } finally {
      pending.delete(key);
      if (requested) options.refresh();
    }
  };
}
