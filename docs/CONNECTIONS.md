# Connections

## Google sign-in

1. Open Google Cloud Console and create or select a project.
2. Enable the Gmail API and Google Calendar API.
3. Configure the OAuth consent screen as External, and add your own Google account as a test user.
4. Create an OAuth client of type **Web application**.
5. Add this exact Authorized redirect URI: `http://127.0.0.1:8765/oauth/google/callback`.
6. Copy the client ID. Copy the client secret only if your client type shows one.
7. In Northstar, open Settings > Connections > Google, paste the values, and press Save.
8. Press Connect Google and finish sign-in.

Google keeps apps in Testing status on a 7-day refresh-token limit. Publish the app or re-connect after a week. No secret is ever returned by the API.

Mock tests: `tests/google-oauth-outreach.test.mjs` covers PKCE, state validation, token exchange, and refresh.
Real Google sign-in: NOT TESTED in this environment.

## MCP server presets

Probed on 2026-12-18 with `node scripts/probe-mcp.mjs`. A 401/403/406 on the MCP endpoint means the server is reachable but needs auth or an MCP handshake.

| Preset         | URL                                | Direct | OAuth metadata | Status                                                                                 |
| -------------- | ---------------------------------- | ------ | -------------- | -------------------------------------------------------------------------------------- |
| Indeed         | https://mcp.indeed.com/claude/mcp  | 401    | 404            | Reachable; needs sign-in. Works only if server accepts third-party OAuth registration. |
| Dice           | https://mcp.dice.com/mcp           | 406    | 404            | Reachable; needs MCP handshake. Not verified for third-party OAuth.                    |
| ZipRecruiter   | https://api.ziprecruiter.com/mcp   | 403    | 200            | Reachable; OAuth metadata present. May need own OAuth app.                             |
| Upwork         | https://mcp.upwork.com/mcp         | 401    | 200            | Reachable; OAuth metadata present.                                                     |
| Slack          | https://mcp.slack.com/mcp          | 401    | 200            | Reachable; OAuth metadata present. May need own OAuth app.                             |
| GitHub         | https://api.githubcopilot.com/mcp/ | 401    | 404            | Reachable; needs token.                                                                |
| Notion         | https://mcp.notion.com/mcp         | 401    | 200            | Reachable; OAuth metadata present.                                                     |
| Google presets | none                               | -      | -              | Disabled. Use the built-in Google card.                                                |

No hosted server was completed with a real account in this environment. Real sign-in: NOT TESTED.

## Google OAuth client secret check (2026-12-18)

Checked Google's OAuth 2.0 for Desktop Apps doc (developers.google.com/identity/protocols/oauth2/native-app). The doc's token-endpoint table marks `client_secret` as "Optional" for Desktop app clients and says Desktop apps are public clients that should use PKCE. Several 2025-2026 developer reports and issue threads (discuss.google.dev, GitHub issues) say Google's token endpoint still rejects a Desktop-client code exchange without `client_secret` (`invalid_request: client_secret is missing`).

What Northstar does: always sends the Client ID; accepts an optional Client secret (stored in the encrypted vault); shows a clear error when Google replies `invalid_request: client_secret is missing` or the client rejects credentials; UI text no longer claims a Desktop app client needs no secret. Tests cover a mock token endpoint with and without the secret (tests/google-oauth-outreach.test.mjs).

Real Google sign-in: NOT TESTED.

Mock tests: `tests/mcp.test.mjs` covers discovery, dynamic registration, PKCE state, callback exchange, token refresh rotation, allow-list, gated tools, and audit.
