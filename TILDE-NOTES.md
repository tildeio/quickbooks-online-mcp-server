# QuickBooks Online MCP Server — Tilde Notes

This file documents Tilde-specific setup, operational conventions, and the
QuickBooks bookkeeping workflow. It is the only Tilde-unique file in this fork;
everything else tracks `upstream/main` (`intuit/quickbooks-online-mcp-server`).

## Fork status

This fork is synced to upstream. All earlier Tilde patches (capabilities arg,
`args.params` unwrapping, AccountRef nesting, SyncToken/DocNumber bill fields,
`@jest/globals` dep) and the rotated-refresh-token / `.env` hardening fixes
were all merged upstream and are no longer carried as local patches. Keep this
fork synced rather than re-patching:

```bash
git fetch upstream && git checkout main && git merge --ff-only upstream/main && git push origin main
```

The Tilde layer (this file + `pnpm-lock.yaml`) lives on `tilde/local`, rebased
onto `main` after each sync.

## Known upstream caveats (as of 2026-05-19 sync to `ac4ac1b`)

- **⚠️ Period-specific Balance Sheets are silently wrong on current `main`.**
  Upstream commit `f48147f` (present on the `ac4ac1b` we synced to) removed
  `start_date` from the balance-sheet handler based on a backwards hypothesis.
  Consequence: requesting a balance sheet with only `end_date` (the normal
  "year-end balance sheet" case) makes QBO **ignore `end_date` and return
  today's year-to-date figures** instead of the requested period. The real fix
  is upstream **PR #41** (auto-supplies `start_date`), still **open** as of
  this writing. Until #41 merges and we re-sync: do **not** trust
  `get_balance_sheet` for a historical/period date — cross-check against the
  QBO web UI, or pass an explicit `start_date` so both params are sent.
- **PR #41 also reworks auth** (per-call token refresh; "OAuth loop on empty
  env vars" fix). When it merges it will reshape the auth model documented
  below — re-read the OAuth section after the next sync that includes it.
- **`npm ci` is broken on upstream `main`** (issue #52: `package.json` /
  `package-lock.json` `@jest/globals` mismatch). Not an issue for us because
  we use pnpm with a regenerated `pnpm-lock.yaml` — but do **not** switch this
  fork to `npm ci` until upstream fixes its lockfile.

## Setup Notes

### Package manager

This environment uses **pnpm** (`pnpm install`, `pnpm run build`, `pnpm test`).
Upstream's `package.json` scripts say `npm`, but pnpm runs them unchanged.
`pnpm-lock.yaml` is Tilde-local and not upstreamed.

### OAuth / Authentication — how it works after the upstream sync

Upstream now handles refresh-token rotation correctly. Relevant behavior:

- **`.env` is the single source of truth for the rotating token.** Upstream
  resolves `.env` relative to the module (`../../.env` from `dist/clients/`),
  not the cwd, so it loads correctly even when a host (Claude Desktop, Cursor)
  spawns the server from a different working directory.
- **Rotated refresh tokens are persisted automatically.** On each refresh,
  upstream captures the new `refresh_token` and writes it back to `.env`
  atomically (temp file + rename, mode 0600). Concurrent refreshes share one
  in-flight request. It also logs a stderr warning when the refresh token has
  **< 14 days** of its ~100-day life left — watch for that and re-auth before
  it lapses.
- **`.env` is gitignored** upstream; the repo ships `.env.example`.

#### ⚠️ Critical Claude Desktop config rule

`dotenv.config()` does **not** override an env var that is already set in
`process.env`. Claude Desktop launches the server with the `env` block from
`~/Library/Application Support/Claude/claude_desktop_config.json`. Therefore:

> Do **not** put `QUICKBOOKS_REFRESH_TOKEN` or `QUICKBOOKS_REALM_ID` in the
> Claude Desktop config `env` block. If you do, the rotated token upstream
> writes to `.env` is ignored (the stale config value wins), and auth breaks
> with `invalid_grant` again — the original bug, reintroduced via config.

Correct Tilde setup: put only the **static** values in the Claude Desktop
config `env` block (or omit `env` entirely and let `.env` supply everything):

- `QUICKBOOKS_CLIENT_ID`
- `QUICKBOOKS_CLIENT_SECRET`
- `QUICKBOOKS_ENVIRONMENT` (`production`)
- `QUICKBOOKS_REDIRECT_URI` (`http://localhost:8000/callback` — note the
  **underscore**; the source reads `QUICKBOOKS_REDIRECT_URI`)

Keep `QUICKBOOKS_REFRESH_TOKEN` and `QUICKBOOKS_REALM_ID` **only** in `.env`,
which the server both reads (module-relative) and rewrites on rotation. After
any change: rebuild (`pnpm run build`) and fully quit & restart Claude Desktop.

#### Production tokens still require the OAuth Playground

`npm run auth` (local `auth-server.ts`) is hardcoded to
`http://localhost:8000/callback`. Intuit rejects `http://localhost` redirect
URIs on **Production** keys (production requires HTTPS); the portal refuses to
save it with *"Please enter a unique valid redirect URI"*. Development keys
allow HTTP/localhost, so the script works for sandbox only.

Intuit Developer Portal redirect-URI layout (leave as-is, delete nothing):
- **Development**: `http://localhost:8000/callback` *and*
  `https://developer.intuit.com/v2/OAuth2Playground/RedirectUrl`
- **Production**: `https://developer.intuit.com/v2/OAuth2Playground/RedirectUrl`
  only

To mint / refresh a **production** token manually:
1. OAuth 2.0 Playground: `https://developer.intuit.com/app/developer/playground`
2. Select the app, scope `com.intuit.quickbooks.accounting`, **Production**.
3. **Get authorization code** → authorize the production company. (Codes are
   single-use, expire in ~10 min.)
4. Exchange the code (or click **Get tokens** in the Playground):
   ```bash
   curl -X POST 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer' \
     -H "Authorization: Basic $(printf '%s' "$CLIENT_ID:$CLIENT_SECRET" | base64)" \
     -H 'Content-Type: application/x-www-form-urlencoded' \
     --data-urlencode 'grant_type=authorization_code' \
     --data-urlencode 'code=<AUTH_CODE>' \
     --data-urlencode 'redirect_uri=https://developer.intuit.com/v2/OAuth2Playground/RedirectUrl'
   ```
5. Put the returned `refresh_token` into `QUICKBOOKS_REFRESH_TOKEN` and the
   company id into `QUICKBOOKS_REALM_ID` **in `.env`** (not the Claude Desktop
   config — see the rule above). Rebuild and restart Claude Desktop.

### Build

- After any source change or upstream sync: `pnpm run build`, then fully quit
  and restart Claude Desktop.
- The server is registered in
  `~/Library/Application Support/Claude/claude_desktop_config.json`.

---

## Conventions at Tilde

### Entering Bills

When entering a vendor bill, use:
- **Vendor**: Look up by DisplayName using `search_vendors`
- **DueDate**: Use the invoice date (QBO will handle terms if needed)
- **DocNumber**: The vendor's invoice number (e.g. `735284`)
- **Account**: Look up using `search_accounts` — for accounting/tax work use `Professional Fees:Accounting Fees` (Id: `102`)
- **Balance**: Set equal to `TotalAmt` for new unpaid bills
- **SyncToken**: Required for updates — comes back from the create or get response

### Key Vendor IDs

| Vendor | QBO Id | Notes |
|--------|--------|-------|
| KBF CPAs LLC | 1786 | Tax prep, accounting. May appear as `KBF Advisory, LLC` on invoices |

### Personal Charges Found on Business Card

These charges appeared on the Plum Card but are personal. They should be investigated and either reversed/reclassified. Track these separately.

| Date | Vendor | Amount | Notes |
|------|--------|--------|-------|
| 02/10/26 | Py Advanced Pediatr | $180.56 | Pediatrician — clearly personal. Left unposted in QB. |
| 02/03/26 | Wal-Mart | $114.97 | Personal |
| 02/04/26 | Wal-Mart | $15.74 | Personal |
| 02/24/26 | Wal-Mart | $23.69 | Personal |
| 02/26/26 | Wal-Mart | $140.15 | Personal grocery delivery (Mott's + 32 items) |
| 03/24/26 | Wal-Mart | $138.80 | Personal — card accidentally on account |
| 03/26/26 | Wal-Mart | $0.58 | Personal — card accidentally on account |
| 04/06/26 | Wal-Mart | $16.50 | Personal — card accidentally on account |

### Before-Posting Requirements

Some charges require an action BEFORE posting to QB:

| Vendor | Required Step | Notes |
|--------|--------------|-------|
| Google Workspace | Log on OpenCollective | Monthly ~$8.40. Must be recorded on OpenCollective first, then post in QB |
| AWS (Ember account) | Log on OpenCollective | Monthly, smaller of the two AWS charges. The larger charge is for Skylight and does NOT need OpenCollective. |
| DNSimple | Log on OpenCollective | Periodic (not monthly), when charges appear. Only certain DNSimple charges qualify — check amount. |

### Auto-Waived Monthly Recurring Charges

These vendors have receipts permanently waived — treat them as done alongside receipt-confirmed charges:

| Vendor | Amount | Notes |
|--------|--------|-------|
| Notion | $36/month | |
| DNSimple | $7.50/month | Changed from $8/month going forward. Only this specific charge; other DNSimple charges (e.g. $15.50) still need receipts |
| Printful | Any amount | All Printful charges waived |
| Hearth | $9/month | |

### Key Account IDs

| Account | QBO Id | Use for |
|---------|--------|---------|
| Professional Fees:Accounting Fees | 102 | CPA/accounting invoices |
| Professional Fees:Legal Fees | 101 | Legal invoices |
| Professional Fees:N/D Tax Prep Fees | 195 | Non-deductible tax prep |
