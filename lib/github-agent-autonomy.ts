/**
 * Owner-only standing authorization for reversible GitHub development actions.
 *
 * This permits ONLY the separate-branch/file/draft-PR API bridge; it does not
 * grant shell, secret, workflow, merge, deploy or repository administration.
 * An authenticated owner session and an explicit server configuration flag
 * are both required, not a chat message or model tool argument.
 */
export interface SafeAutonomyRequest {
  readonly optedIn: boolean;
  readonly authenticatedRuntime: boolean;
  readonly principal: { readonly ownerId?: string; readonly sessionId?: string } | null;
  readonly configuredOwnerId: string;
  readonly agentId: string;
  readonly primaryAgentId: string;
}

/** Per-condition breakdown of the owner-autonomy gate. Every field true means
 * writes are permitted; any false field is the exact reason they are not, so a
 * blocked owner can see whether to re-sign-in (session), switch to the primary
 * agent, or check server opt-in — instead of an opaque "unavailable". */
export function safeGitHubAutonomyDiagnostics(input: SafeAutonomyRequest) {
  const ownerId = input.principal?.ownerId;
  const sessionId = input.principal?.sessionId;
  return Object.freeze({
    optedIn: input.optedIn === true,
    authenticatedRuntime: input.authenticatedRuntime === true,
    primaryAgent: input.agentId === input.primaryAgentId,
    ownerSignedIn: Boolean(ownerId) && !ownerId!.startsWith('connector:'),
    ownerMatches: Boolean(ownerId) && ownerId === input.configuredOwnerId,
    sessionAuthenticated: typeof sessionId === 'string' && /^[a-f0-9]{64}$/.test(sessionId)
  });
}

export function allowSafeGitHubAutonomy(input: SafeAutonomyRequest): boolean {
  const d = safeGitHubAutonomyDiagnostics(input);
  return d.optedIn && d.authenticatedRuntime && d.primaryAgent && d.ownerSignedIn && d.ownerMatches && d.sessionAuthenticated;
}

/** A standing write grant cannot bypass durable task admission. Read-only
 * chat and separately approved non-owner flows retain their existing policy. */
export function durableOwnerAdmission({safeOwner,githubWork,validConversation,validTurn}:{safeOwner:boolean;githubWork:boolean;validConversation:boolean;validTurn:boolean}){
 const durable=safeOwner&&githubWork&&validConversation&&validTurn;
 return {durable,missingIds:safeOwner&&githubWork&&(!validConversation||!validTurn),blockStandingWrites:safeOwner&&!durable};
}
