import { execFile } from "node:child_process";
import path from "node:path";

const TASK_NAME = "NorthstarAgent";

function defaultRunner(command, args) {
  return new Promise((resolve) => {
    execFile(command, args, { windowsHide: true }, (error, stdout, stderr) => {
      resolve({
        ok: !error,
        code: error?.code ?? 0,
        stdout: String(stdout || ""),
        stderr: String(stderr || ""),
      });
    });
  });
}

export function createAutostart({
  platform = process.platform,
  root = process.cwd(),
  nodePath = process.execPath,
  runner = defaultRunner,
} = {}) {
  const daemonScript = path.join(root, "agent", "daemon.mjs");
  const taskCommand =
    platform === "win32"
      ? `"${nodePath}" "${daemonScript}"`
      : `${nodePath} ${daemonScript}`;

  async function status() {
    if (platform !== "win32") {
      return {
        supported: false,
        platform,
        enabled: false,
        status: "unsupported",
        message: "Autostart on this system needs a manual setup.",
      };
    }
    const res = await runner("schtasks", [
      "/Query",
      "/TN",
      TASK_NAME,
      "/FO",
      "LIST",
      "/V",
    ]);
    if (!res.ok) {
      return {
        supported: true,
        platform,
        enabled: false,
        status: "disabled",
        taskName: TASK_NAME,
        taskCommand,
      };
    }
    const text = res.stdout || "";
    const lastResult = /Last Result:\s*(\S+)/i.exec(text)?.[1] || "";
    const action = /Task To Run:\s*(.+)/i.exec(text)?.[1]?.trim() || "";
    const needsRepair = Boolean(action && !action.includes(daemonScript));
    return {
      supported: true,
      platform,
      enabled: true,
      status: needsRepair ? "needs_repair" : "enabled",
      taskName: TASK_NAME,
      taskCommand,
      lastResult,
      needsRepair,
    };
  }

  async function enable() {
    if (platform !== "win32") {
      return {
        ok: false,
        supported: false,
        error: "Autostart is only automated on Windows in this build.",
      };
    }
    const res = await runner("schtasks", [
      "/Create",
      "/TN",
      TASK_NAME,
      "/TR",
      taskCommand,
      "/SC",
      "ONLOGON",
      "/RL",
      "LIMITED",
      "/F",
    ]);
    return {
      ok: res.ok,
      error: res.ok
        ? null
        : res.stderr || res.stdout || "Could not create task.",
    };
  }

  async function disable() {
    if (platform !== "win32")
      return { ok: false, supported: false, error: "Not supported here." };
    const res = await runner("schtasks", ["/Delete", "/TN", TASK_NAME, "/F"]);
    return {
      ok: res.ok,
      error: res.ok
        ? null
        : res.stderr || res.stdout || "Could not remove task.",
    };
  }

  async function repair() {
    return enable();
  }

  return { status, enable, disable, repair, taskName: TASK_NAME, taskCommand };
}
