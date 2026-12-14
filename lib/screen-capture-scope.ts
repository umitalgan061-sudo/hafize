/** A visual frame is never an account-wide or session-wide ambient attachment.
 * A random per-capture identifier is additionally required, scoped to the authenticated session.
 * It is not an authorization token; the server's existing authentication remains mandatory. */
export function validScreenCaptureId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}
export function screenCaptureScope(ownerId: unknown, sessionId: unknown, captureId: unknown): string | null {
  if (typeof ownerId !== 'string' || !ownerId || typeof sessionId !== 'string' || !sessionId || !validScreenCaptureId(captureId)) return null;
  return JSON.stringify([ownerId, sessionId, captureId]);
}
