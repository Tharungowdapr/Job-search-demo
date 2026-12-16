import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function createCommandProtector(platform, runner) {
  if (platform === "win32") {
    const ps = (action) => `
Add-Type -AssemblyName System.Security
$in = [Console]::In.ReadToEnd().Trim()
$bytes = [Convert]::FromBase64String($in)
$out = [System.Security.Cryptography.ProtectedData]::${action}($bytes, $null, 'CurrentUser')
[Console]::Out.Write([Convert]::ToBase64String($out))
`;
    return {
      name: "windows-dpapi",
      available: true,
      async protect(plain) {
        const { stdout } = await runner(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-Command", ps("Protect")],
          { input: Buffer.from(plain).toString("base64") },
        );
        return stdout.trim();
      },
      async unprotect(cipher) {
        const { stdout } = await runner(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-Command", ps("Unprotect")],
          { input: cipher },
        );
        return Buffer.from(stdout.trim(), "base64").toString("utf8");
      },
    };
  }
  if (platform === "darwin") {
    return {
      name: "macos-keychain",
      available: true,
      async protect(plain) {
        await runner(
          "security",
          [
            "add-generic-password",
            "-U",
            "-s",
            "northstar-vault",
            "-a",
            "master",
            "-w",
            plain,
          ],
          {},
        );
        return "keychain";
      },
      async unprotect() {
        const { stdout } = await runner(
          "security",
          [
            "find-generic-password",
            "-s",
            "northstar-vault",
            "-a",
            "master",
            "-w",
          ],
          {},
        );
        return stdout.trim();
      },
    };
  }
  if (platform === "linux") {
    return {
      name: "linux-libsecret",
      available: true,
      async protect(plain) {
        await runner(
          "secret-tool",
          [
            "store",
            "--label",
            "Northstar vault master key",
            "service",
            "northstar-vault",
            "username",
            "master",
          ],
          { input: plain },
        );
        return "libsecret";
      },
      async unprotect() {
        const { stdout } = await runner(
          "secret-tool",
          ["lookup", "service", "northstar-vault", "username", "master"],
          {},
        );
        return stdout.trim();
      },
    };
  }
  return { name: "unsupported", available: false };
}

export function createOsProtector({
  platform = process.platform,
  runner = (command, args, options) =>
    execFileAsync(command, args, {
      windowsHide: true,
      timeout: 15_000,
      ...options,
    }),
} = {}) {
  const protector = createCommandProtector(platform, runner);
  return {
    ...protector,
    async safeProtect(plain) {
      if (!protector.available) return null;
      try {
        return await protector.protect(plain);
      } catch {
        return null;
      }
    },
    async safeUnprotect(cipher) {
      if (!protector.available) return null;
      try {
        return await protector.unprotect(cipher);
      } catch {
        return null;
      }
    },
  };
}
