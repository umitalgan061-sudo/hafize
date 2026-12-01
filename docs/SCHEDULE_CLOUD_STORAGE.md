# Encrypted cloud schedule storage (staged)
 
The existing memory and encrypted-file modes remain the default. Render's ephemeral filesystem is not a durable cloud database. The new Upstash mode shares a revisioned AES-256-GCM encrypted snapshot across instances and uses atomic Redis compare-and-set writes. It does not introduce a new paid service or store task text in plaintext.
 
## Activation checklist
 
1. Confirm there are no active schedule executions. Export and verify all existing schedules and their owner associations before switching storage modes. A local file configuration is explicitly rejected in cloud mode; no automatic migration is attempted.
2. Select an unused, deployment-specific `HAFIZE_SCHEDULE_CLOUD_NAMESPACE` (letters, digits, underscores or hyphens; max 80). Verify the existing Upstash credentials, quota and stable `HAFIZE_MASTER_KEY` (or a stable existing auth token of at least 32 bytes). Never rotate the encryption source without an explicit data migration.
3. Set `HAFIZE_SCHEDULE_STORAGE_MODE=upstash` only after validating migration. For a genuinely empty deployment, set `HAFIZE_SCHEDULE_CLOUD_INITIALIZE_EMPTY=1` for initial creation, then remove that flag immediately. Missing snapshots are otherwise rejected; an already-open store never recreates missing data.
4. If an old Redis schedule lease namespace exists, review its completion markers before switching: sequential schedule IDs can collide with old markers. Use a separately verified lease namespace or migrate identifiers consistently before enabling the worker. Do not discard prior completion evidence.
5. Verify create, list, cancel, claim and completion on a non-production namespace, including two instances and a restart. Verify the real endpoint quota before activating production; cloud reads occur on worker ticks.
 
## Safety and limitations
 
- Concurrent writes are compared against an encrypted snapshot revision; conflicts reload and retry at most five times. Idle claims do not write. Failed transport is retried with the identical proposed revision once. A still-uncertain write fails closed rather than automatically executing the task again.
- A process interruption during a running task still requires reconciliation. No automatic replay of uncertain external operations is enabled. Local task results and other SQLite data are not migrated by this change.
- Cloud activation is deliberately opt-in. This source release alone does not migrate live schedules, prove real provider availability, or enable multi-instance job execution.
