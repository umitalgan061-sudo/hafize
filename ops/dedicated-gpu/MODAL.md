# Modal backup provider: connection gate

Modal is a backup candidate, not an active inference provider. The owner's dashboard showed $1 unlocked out of $30 monthly compute credits without a payment method. Do not add payment details, launch GPU resources, use Model APIs, or deploy a paid endpoint. Model API tokens are billed separately from free compute credits. Workspace budgets must be checked for actual enforcement and delay before any later compute approval.

The workflow .github/workflows/hafize-modal-connection.yml authenticates with the two owner-managed GitHub Actions secrets MODAL_TOKEN_ID and MODAL_TOKEN_SECRET only on main, calls the read-only Modal app list API for main, and emits a sanitized result. It does not access model files or provision any resources. Successful output MODAL_AUTH_OK verifies credentials and read access, not GPU entitlement, credit balance, or live inference. Never print tokens or use them in frontend or Render. Revoke unused tokens and rotate on expiry.

Sources: https://modal.com/docs/cli/latest/app ; https://modal.com/docs/sdk/py/latest/config ; https://modal.com/pricing
