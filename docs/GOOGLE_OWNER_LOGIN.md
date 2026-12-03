# Google owner login (Render)

This adds a staged single-owner Google login. It does not grant Gmail inbox, Drive or Calendar scopes: only openid and email. The existing HAFIZE_AUTH_SUBJECT stays identical so existing conversation, media, document, task and memory namespaces do not change. Keep HAFIZE_AUTH_TOKEN unchanged (it can also be a storage-key derivation input).

1. In Google Auth Platform configure the consent screen and create an OAuth client of type Web application. Register the exact redirect URI https://hafize-free.onrender.com/api/auth/google/callback. If in Testing mode, add the intended Gmail as a test user.
2. In Render set HAFIZE_GOOGLE_CLIENT_ID, HAFIZE_GOOGLE_CLIENT_SECRET, HAFIZE_GOOGLE_OWNER_EMAIL (one exact verified @gmail.com address), HAFIZE_GOOGLE_ORIGIN=https://hafize-free.onrender.com. Optionally set HAFIZE_GOOGLE_OWNER_SUB to the confirmed immutable Google subject. Leave HAFIZE_GOOGLE_ONLY unset or false initially. Do not put secrets into GitHub, client JS or chat.
3. Redeploy and test Google sign-in in a separate browser session, confirming the authorized Gmail can see the existing chats and another account cannot access them.
4. Set HAFIZE_GOOGLE_ONLY=true and redeploy only after confirmation. This closes the old key login endpoint, removes the alternative key form and changes session-signing key derivation, invalidating older sessions without changing data keys. Dedicated connector and schedule bearer credentials remain separate. If rollback is needed, set only the mode flag false, not the underlying storage key.

Google code exchange uses HTTPS, state bound to a signed HttpOnly/Secure/SameSite=Lax 10-minute cookie, PKCE and verified Google UserInfo. No Google access token is stored. The normal Hafize session uses its existing TTL and CSRF checks. A missing config leaves legacy login enabled, not an unauthenticated runtime. The user's configured Google account and actual Google flow must be confirmed before switching to Google-only mode.

## Gmail members and the administration console

Open /admin.html for the account directory and the activity log. Enable HAFIZE_GMAIL_MEMBERS=true after configuring the OAuth client, its callback and the owner's verified Gmail address. When configured this mode uses Google-only browser sign-in. An optional HAFIZE_GOOGLE_OWNER_SUB pins the owner to an immutable Google account. The administrator must sign in with Google after enabling member mode. Only this verified administrator can read the directory API.

Members get an isolated chat page. The optional city is self-reported and can be cleared. Activity contains event type, response status, duration and time. Chat content, credentials, coordinates and raw IP addresses are excluded. Events are capped at 50,000 and 30 days. When UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are configured, the panel uses the durable Redis directory. Sessions and a local directory use accounts.sqlite under HAFIZE_DATA_DIR. Without Redis, configure durable storage for a long-term directory. The Render free filesystem can reset on restart or deploy. Earlier access-key sessions have no verified email to import.
