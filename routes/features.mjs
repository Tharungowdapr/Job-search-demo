import { appendAudit } from "../core/audit.mjs";
import {
  IMPROVEMENT_DEFAULTS,
  IMPROVEMENT_SETTING_KEYS,
  improvementSettings,
  setImprovementToggle,
} from "../core/feature-defaults.mjs";

export async function handleFeatures(ctx, req, res, url) {
  const { send, readJson, readState, writeState } = ctx;
  if (url.pathname === "/api/features" && req.method === "GET") {
    const data = (await readState()) || {};
    return send(res, 200, {
      features: improvementSettings(data.settings || {}),
      defaults: IMPROVEMENT_DEFAULTS,
      settingKeys: IMPROVEMENT_SETTING_KEYS,
    });
  }
  if (url.pathname === "/api/features" && req.method === "POST") {
    const body = (await readJson(req)) || {};
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    try {
      const updated = setImprovementToggle(data, body.key, body.enabled);
      appendAudit(data, {
        actor: "owner",
        action: "feature_toggle",
        detail: `${body.key}=${body.enabled ? "on" : "off"}`,
      });
      await writeState(data);
      return send(res, 200, {
        updated,
        features: improvementSettings(data.settings),
      });
    } catch (error) {
      return send(res, 400, { error: error.message });
    }
  }
  return false;
}
