# Known limits

- CAPTCHAs and human checks cannot be solved automatically.
- Portals that require a logged-in browser session may stop an automatic apply. Northstar asks you for help instead.
- Job boards and MCP servers set their own API and OAuth rules. Some hosted MCP servers reject third-party sign-in apps.
- Google apps in Testing status have a 7-day refresh-token limit.
- Live application submission is off by default. Dry-run mode is the safe default.
- The app does not scrape Google Jobs, LinkedIn, Naukri, or Indeed. It opens pre-filled searches and reads replies from email or pasted links.
- OCR and PDF parsing depend on file quality.
