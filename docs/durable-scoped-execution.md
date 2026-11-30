# Durable scoped development execution (V9)

The existing owner-only GitHub development path can persist a narrowly scoped job in the encrypted Upstash journal. The original conversation and turn ID remain stable across process replacement. A Redis sorted-set index is updated atomically with the journal compare-and-set; the index contains opaque storage keys, not request text. Only an existing feature branch, exact list of 2–16 supported source files, and explicit restrictions against new branches/PRs and merge/publication are eligible. The original authenticated owner and server-configured repository permissions are rechecked. No release, repository administration, shell or arbitrary workflow authorization is inherited.

## Modes

- `embedded` (default): the web process handles new tasks and its background pump recovers eligible interrupted tasks. No additional infrastructure is required.
- `web`: the web process records eligible jobs and queues them instead of running them; requires a separately running configured worker.
- `worker`: the same trusted backend starts the recovery pump with a loopback HTTP listener, without the normal schedule, rule and daily-improvement loops. Run with the same stable master key, owner identity, existing GitHub App configuration, allowed repositories, model configuration and Upstash credentials. Inject these through the deployment provider's secret manager. Never put credentials in this repository or a job request. Do not switch production to web-only mode until worker connectivity and task execution are verified.
- `off`: no new automatic jobs; the owner can still inspect or cancel existing recorded tasks.

For an independently provisioned process, use `HAFIZE_SCOPED_WORKER_MODE=worker` with the normal production entrypoint. Separate hosting is optional and **not provisioned** by this change. Render free web services can sleep, restart and share a finite workspace instance-hour allowance. Embedded recovery runs when the service is awake; it does not guarantee continuous free compute. No paid worker is created.

## Recovery contract

The pump polls every 30 seconds when eligible and idle. A live remote lease is never preempted; after a crash the lease expires in at most five minutes from its last renewal. A graceful shutdown can make an eligible task immediately due. A new attempt reloads the authoritative record, claims it by CAS, revalidates previously committed blobs and uses the same scoped editor and independent reviewer. Up to three automatic restart attempts are allowed within the original three-hour deadline. A model failure or incomplete development is not an infinite retry trigger. A queued task is not a completed commit.

If a write intent was persisted but its outcome is uncertain, the job is not automatically queued. Resolve the uncertainty through GitHub verification before any new mutation. Owner cancellation invalidates the remote lease and preserves pending evidence; an already-dispatched external operation may still settle. The browser distinguishes waiting from active execution and allows cancellation. The executable job request and session hash are not exposed in task status or browser capsules. Earlier journal records without a V9 job descriptor cannot be replayed automatically.

## Verification

Unit/regression tests exercise exact scope and deadlines, the Turkish edit-and-commit list heading, queue/index CAS, stale-worker fencing, changed-blob recovery, terminal and pending-write behavior, cancellation and the internal worker transport. Production confirmation additionally needs an authenticated, eligible task, a successful Redis index update, a controlled restart and observed completion on the same turn ID. A successful CI run alone is not proof of live model quality or failover.
