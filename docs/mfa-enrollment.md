# Phase 9 · Authenticator enrollment

This step links one authenticator app to a local test account. The sign-in challenge and enforcement for financial data are separate work. Keep this feature in development until both are tested.

## Local setup

1. Use the development Supabase project on port 54321. In `supabase/config.toml`, set both `enroll_enabled` and `verify_enabled` to `true` under `[auth.mfa.totp]`. Leave phone MFA off.
2. After changing Auth settings, restart the development stack. Skip the restart if the running container already shows both settings as true. Check only the relevant flags with this command.

   ```sh
   docker inspect supabase_auth_personal-finance-app \
     --format '{{range .Config.Env}}{{println .}}{{end}}' | grep '^GOTRUE_MFA_TOTP_'
   ```

3. In `frontend/.env.local`, check that `EXPO_PUBLIC_SUPABASE_URL` points to `http://127.0.0.1:54321`. Keep environment files out of Git.
4. If the frontend is stopped, run `npm run web -- --port 8081 --localhost` from `frontend`. Open [local development](http://localhost:8081) and sign in with a disposable account.

## Browser walkthrough

1. Open **Profile → Two-factor authentication → Set up authenticator**.
2. Select **Cancel**. Reopen setup to confirm you can start again. Refresh once during setup, then reopen it. Use only the newest QR code.
3. In your authenticator app, add an account and scan the QR code. Keep the QR code and verification codes out of screenshots, logs, and notes. The QR code contains the setup secret.
4. Try an incomplete code and then an incorrect six-digit code. Both should leave setup open with an error.
5. Enter the current six-digit code, including any leading zeros, and select **Verify code**. The QR code should disappear and **Authenticator linked and verified** should appear.
6. Select **Done**, refresh, and reopen the dialog. It should show the verified status without generating another QR code.

## How it works

- `App.web.tsx` opens the dialog. `supabase.ts` limits it to development builds using the local Auth endpoint.
- `MfaEnrollmentDialog.tsx` calls `listFactors()` to check enrollment. Starting setup replaces only an unfinished TOTP factor created by this flow.
- `enroll()` supplies a QR code. `challengeAndVerify()` sends the entered code to Supabase Auth for verification.
- No custom database migration is needed for enrollment. See the [Supabase TOTP guide](https://supabase.com/docs/guides/auth/auth-mfa/totp).

## Code checks

Run from the repository root.

```sh
frontend/node_modules/.bin/tsc --noEmit -p frontend
git diff --check
git status --short
```
