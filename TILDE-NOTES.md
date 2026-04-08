# QuickBooks Online MCP Server — Tilde Notes

This file documents lessons learned, bugs fixed, and conventions established while setting up and using this MCP server at Tilde Inc.

## Setup Notes

### OAuth / Authentication

- This server reads credentials from environment variables, not the `.env` file directly when run via Claude Desktop. All six variables must be explicitly set in `claude_desktop_config.json` under the `quickbooks` MCP server's `env` block:
  - `QUICKBOOKS_CLIENT_ID`
  - `QUICKBOOKS_CLIENT_SECRET`
  - `QUICKBOOKS_ENVIRONMENT` (use `production`)
  - `QUICKBOOKS_REDIRECTURI` (use `http://localhost:8000/callback`)
  - `QUICKBOOKS_REFRESH_TOKEN`
  - `QUICKBOOKS_REALM_ID`

- The `auth-server.ts` file was missing from the repo and had to be created manually. It lives at `src/auth-server.ts` and is run via `npm run auth` after a build.

- To get production credentials, you need to create an app on [developer.intuit.com](https://developer.intuit.com) and go through their app review process. Development credentials only connect to sandbox (fake data). The OAuth Playground at `https://developer.intuit.com/v2/OAuth2Playground/RedirectUrl` can be used to manually obtain production tokens without running the local auth server.

- The redirect URI `http://localhost:8000/callback` must be registered under both the Development **and** Production tabs in the Intuit Developer Portal app settings.

### Build

- After any source change: `npm run build` then restart Claude Desktop.
- The server is registered in `~/Library/Application Support/Claude/claude_desktop_config.json`.

---

## Bugs Fixed

### 1. `capabilities` moved in MCP SDK

`src/server/qbo-mcp-server.ts` — the `capabilities` property moved from the first argument to the second argument of `new McpServer()` in a newer SDK version.

**Fix:** Split into two arguments:
```typescript
new McpServer(
  { name: "...", version: "..." },
  { capabilities: { tools: {} } }
)
```

### 2. `args.bill` should be `args.params.bill` in tool handlers

`RegisterTool()` wraps every tool schema in `{ params: schema }`, so the tool handler receives `args.params.bill`, not `args.bill`. This affects all tool handlers — fix as you encounter them.

**Fixed in:** `src/tools/create-bill.tool.ts`, `src/tools/update-bill.tool.ts`

### 3. `AccountRef` must be nested inside `AccountBasedExpenseLineDetail`

The MCP tool schema exposes `AccountRef` at the top level of each line item for simplicity, but the QBO API requires it nested inside `AccountBasedExpenseLineDetail`. The handler must transform the line items before calling QBO.

**Fixed in:** `src/handlers/create-quickbooks-bill.handler.ts`, `src/handlers/update-quickbooks-bill.handler.ts`

Transformation applied in both handlers:
```typescript
const transformedBill = {
  ...bill,
  Line: bill.Line?.map((line: any) => {
    const { AccountRef, Description, Amount, DetailType } = line;
    return {
      Amount,
      DetailType,
      Description,
      AccountBasedExpenseLineDetail: { AccountRef },
    };
  }),
};
```

### 4. `update-bill` schema missing `SyncToken` and `DocNumber`

QBO requires `SyncToken` for all updates (optimistic concurrency). `DocNumber` is the vendor invoice number field. Both were missing from the update-bill schema.

**Fixed in:** `src/tools/update-bill.tool.ts`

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

### Key Account IDs

| Account | QBO Id | Use for |
|---------|--------|---------|
| Professional Fees:Accounting Fees | 102 | CPA/accounting invoices |
| Professional Fees:Legal Fees | 101 | Legal invoices |
| Professional Fees:N/D Tax Prep Fees | 195 | Non-deductible tax prep |
