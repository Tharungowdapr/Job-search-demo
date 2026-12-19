# Northstar on your phone

1. Install Tailscale on the laptop and phone and connect both devices to your private tailnet.
2. On the laptop run `tailscale serve --bg http://127.0.0.1:8765` in PowerShell. Replace 8765 if Northstar uses a different port. Copy the HTTPS address printed by Serve.
3. In Northstar's `.env`, set `NORTHSTAR_MOBILE_HOST` to the hostname from that address, without `https://` or a trailing slash. Set `NORTHSTAR_PASSWORD_HASH` and an independent random `SESSION_SECRET` following [the authentication setup](DEPLOY.md). Keep Northstar bound to loopback. Restart Northstar.
4. Open the HTTPS address on your phone and sign in. Use **Install** when offered. On iPhone, use Safari's **Share → Add to Home Screen**.
5. Expand **Job details** to review a posting. Use **Approve** for one job, or select several and tap **Approve selected**. The laptop prepares application drafts. Review employer forms and confirm submission on the laptop. **Applications** shows the status recorded by Northstar. Tap **Refresh** for the latest status.

Mobile access works while the laptop and Northstar are running. If the laptop goes offline, reconnect and refresh when it is available. To revoke a phone's network access, remove that device from your tailnet.

[Tailscale Serve documentation](https://tailscale.com/docs/reference/tailscale-cli/serve)
