import OAuthClient from "intuit-oauth";
import * as http from "http";
import open from "open";
import * as fs from "fs";
import * as path from "path";
import dotenv from "dotenv";

dotenv.config();

const envPath = path.resolve(process.cwd(), ".env");

const oauthClient = new OAuthClient({
  clientId: process.env.QUICKBOOKS_CLIENT_ID!,
  clientSecret: process.env.QUICKBOOKS_CLIENT_SECRET!,
  environment: process.env.QUICKBOOKS_ENVIRONMENT || "production",
  redirectUri:
    process.env.QUICKBOOKS_REDIRECTURI || "http://localhost:8000/callback",
});

const authUri = oauthClient.authorizeUri({
  scope: [OAuthClient.scopes.Accounting, OAuthClient.scopes.OpenId],
  state: "qbo-mcp-auth",
});

const server = http.createServer(async (req, res) => {
  if (!req.url?.startsWith("/callback")) {
    res.writeHead(404);
    res.end();
    return;
  }

  const callbackUrl = `http://localhost:8000${req.url}`;

  try {
    const authResponse = await oauthClient.createToken(callbackUrl);
    const tokens = authResponse.token;

    const realmId = new URL(callbackUrl).searchParams.get("realmId") || "";
    const refreshToken = tokens.refresh_token;

    // Write tokens back into .env
    let envContent = fs.readFileSync(envPath, "utf8");
    envContent = envContent.replace(
      /QUICKBOOKS_REFRESH_TOKEN=.*/,
      `QUICKBOOKS_REFRESH_TOKEN=${refreshToken}`,
    );
    envContent = envContent.replace(
      /QUICKBOOKS_REALM_ID=.*/,
      `QUICKBOOKS_REALM_ID=${realmId}`,
    );
    fs.writeFileSync(envPath, envContent);

    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(
      "<h1>✅ Authentication successful! You can close this window and return to your terminal.</h1>",
    );

    console.log("\n✅ Authentication successful!");
    console.log(`Realm ID: ${realmId}`);
    console.log("Refresh token and Realm ID saved to .env\n");

    server.close();
  } catch (error) {
    console.error("Error during authentication:", error);
    res.writeHead(500, { "Content-Type": "text/html" });
    res.end(
      "<h1>❌ Authentication failed. Check your terminal for details.</h1>",
    );
    server.close();
  }
});

server.listen(8000, () => {
  console.log("🔐 Starting QuickBooks OAuth flow...");
  console.log("Opening browser for authentication...");
  open(authUri as unknown as string);
});
