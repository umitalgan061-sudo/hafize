type Readiness = { state?: unknown; components?: unknown; summary?: unknown };

/**
 * What an anonymous visitor may see of GET /api/health: overall state and a few yes/no
 * flags the public backend smoke check reads. Model lists, provider and circuit state,
 * execution limits, budgets and configuration details stay owner-only (audit finding 35).
 */
export function publicHealthView(full: Record<string, unknown>) {
  const readiness = (full.readiness && typeof full.readiness === 'object' ? full.readiness : {}) as Readiness;
  return {
    status: full.status === 'ok' ? 'ok' : 'unknown',
    nvidiaConfigured: full.nvidiaConfigured === true,
    githubWriteConfigured: full.githubWriteConfigured === true,
    scheduleApiConfigured: full.scheduleApiConfigured === true,
    scheduleWorkerConfigured: full.scheduleWorkerConfigured === true,
    readiness: { state: readiness.state, components: readiness.components, summary: readiness.summary },
    detail: 'owner_only'
  };
}
