import { TASK_POLL_INTERVAL } from './agent-task-progress.ts';

export const TASK_ADMISSION_TEXT = 'Sunucu görev onayı bekleniyor.';
const taskId = /^[a-zA-Z0-9_-]{1,120}$/;
const terminalStatuses = ['answered', 'incomplete', 'interrupted', 'cancelled'] as const;
type TerminalStatus = typeof terminalStatuses[number];
export type CheckpointIdentity = { id: string; conversationId: string };
export type CheckpointSnapshot = CheckpointIdentity & {
  status: 'running' | TerminalStatus;
  queued?: boolean; recovered?: boolean; recoveryToken?: string;
  answer?: string; receipts?: {line?: string}[]; pending?: unknown[];
  progress?: unknown; startedAt?: number; totalFiles?: number; completedFiles?: number;
};

export function checkpointStatusPath({ id, conversationId }: CheckpointIdentity) {
  return '/api/task-results/agent-turn/' + encodeURIComponent(id) +
    '?conversationId=' + encodeURIComponent(conversationId);
}

export function checkpointSnapshot(value: unknown, expected: CheckpointIdentity): CheckpointSnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as CheckpointSnapshot;
  if (!taskId.test(expected.id) || !taskId.test(expected.conversationId) ||
      row.id !== expected.id || row.conversationId !== expected.conversationId ||
      (row.status !== 'running' && !terminalStatuses.includes(row.status))) return null;
  return row;
}

export function wasAgentAdmissionRejected(error: unknown) {
  const status = Number((error as {status?: unknown} | undefined)?.status);
  return status >= 400 && status < 500 && status !== 408 && status !== 425;
}

type PollState = { last: number; next: number; misses: number; failures: number };
type PollTarget = CheckpointIdentity & { messageId: string; confirmed: boolean };
type PollOutcome = 'found' | 'missing' | 'unavailable';

export function createCheckpointPollSchedule() {
  const states = new Map<string, PollState>();
  const key = ({conversationId, id}: CheckpointIdentity) => conversationId + '/' + id;
  const stateFor = (target: PollTarget) => states.get(key(target)) ??
    { last: -Infinity, next: 0, misses: 0, failures: 0 };

  return {
    select<T extends PollTarget>(targets: readonly T[], now: number, activeConversationId: string | null, manual?: string): T[] {
      const unique = new Map<string, T>();
      for (const target of targets) {
        const id = key(target);
        const existing = unique.get(id);
        if (!existing || target.messageId === manual) unique.set(id, target);
      }
      for (const id of states.keys()) if (!unique.has(id)) states.delete(id);

      const due = [...unique.values()].filter(target => {
        const state = stateFor(target);
        return target.messageId === manual ? now - state.last >= 3000 : now >= state.next;
      });
      due.sort((a, b) => Number(b.messageId === manual) - Number(a.messageId === manual) ||
        Number(b.conversationId === activeConversationId) - Number(a.conversationId === activeConversationId) ||
        stateFor(a).last - stateFor(b).last);
      const foreground = due.filter(target => target.messageId === manual || target.conversationId === activeConversationId);
      const background = due.filter(target => target.messageId !== manual && target.conversationId !== activeConversationId);
      const foregroundLimit = Math.min(foreground.length, 12 - Math.min(4, background.length));
      const selected = [...foreground.slice(0, foregroundLimit), ...background.slice(0, 12 - foregroundLimit)];
      for (const target of selected) {
        states.set(key(target), { ...stateFor(target), last: now, next: now + TASK_POLL_INTERVAL });
      }
      return selected;
    },
    record(target: PollTarget, outcome: PollOutcome, now: number) {
      const state = stateFor(target);
      const misses = outcome === 'missing' ? state.misses + 1 : 0;
      const failures = outcome === 'unavailable' ? state.failures + 1 : 0;
      states.set(key(target), {
        last: state.last, misses, failures,
        next: now + TASK_POLL_INTERVAL * Math.min(4, Math.max(1, 2 ** failures))
      });
      return misses >= (target.confirmed ? 12 : 3);
    }
  };
}

export async function pollCheckpointBatch<T>(targets: readonly T[], poll: (target: T) => Promise<void>) {
  const queue = targets.values();
  async function lane() {
    for (let item = queue.next(); !item.done; item = queue.next()) await poll(item.value);
  }
  await Promise.all(Array.from({ length: Math.min(3, targets.length) }, lane));
}
