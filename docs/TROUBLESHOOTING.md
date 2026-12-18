# Troubleshooting

| Symptom                                  | Fix                                                                                                 |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------- |
| App does not start on port 8765          | Port is in use. Close the old Northstar window or set `PORT` to another free port.                  |
| Google says redirect_uri_mismatch        | Add the exact redirect URI shown in Settings > Connections to the Google OAuth client.              |
| Google says access_denied                | Add your Google account as a Test user on the OAuth consent screen.                                 |
| Google needs reconnect after a week      | The app is in Testing status. Re-connect, or publish the Google app.                                |
| MCP Connect does not open a sign-in page | Check the card status. Some servers reject third-party apps. Use "Use my own OAuth app" if offered. |
| Overview shows "not available"           | Restart the server so `/api/stats` is loaded.                                                       |
| Old profile shows a validation error     | Restart the server. Newer profile fields now default safely.                                        |
| Autostart says Needs repair              | Press Repair. The task points to an old folder or Node path.                                        |
| No model is configured                   | Open Settings > AI and add one API key or start Ollama.                                             |
| A background search does not run         | Press Start now or check that the app is not paused.                                                |
