# Northstar on Windows

Double-click **setup-northstar-desktop.cmd** once to add a Northstar icon to your desktop and start its background server at your next Windows sign-in. Double-click the desktop icon to open Northstar in a dedicated Edge or Chrome window. You can also double-click **open-northstar.cmd** from the project folder.

Closing the window leaves Northstar in the system tray near the clock. Double-click the tray icon to reopen Northstar. Right-click to check server health, start the local server again, open logs, or quit. Quitting stops the server started by this launcher. A server already running separately stays under its own management.

To turn off startup, run `open-northstar.cmd -DisableStartup` or remove the **Northstar** shortcut from `shell:startup`. Keep the project at its current location or rerun setup after moving it.

The launcher uses the port in `.env` or 8765 by default. If startup fails, run **open-northstar.cmd** for the error and check the newest `data/desktop-*.stderr.log`.

The local server runs the existing 8 AM and 6 PM IST search schedule and checks for missed searches at startup. Application review is available in the desktop window.

This is a desktop launcher for the existing checkout. It requires the project's Node.js dependencies and an installed Edge or Chrome. A standalone installer with a bundled runtime is separate packaging work.
