export const TRACKED_PREFERENCES = Object.freeze([
  "targetLocations",
  "remoteIndia",
  "relocation",
  "indiaTotal",
  "indiaBase",
  "indiaBaseTarget",
  "usd",
  "eur",
]);

export function withPreferenceProvenance(
  settings = {},
  legacyKeys = TRACKED_PREFERENCES,
) {
  const provenance = { ...(settings.preferenceProvenance || {}) };
  for (const key of TRACKED_PREFERENCES) {
    if (provenance[key]) continue;
    provenance[key] = {
      source: legacyKeys.includes(key) ? "legacy" : "default",
      confirmedAt: null,
      reference: legacyKeys.includes(key)
        ? "Previously saved setting; confirmation date not recorded."
        : "Northstar default; not yet confirmed by the user.",
    };
  }
  return { ...settings, preferenceProvenance: provenance };
}

export function applyPreferenceEdits(
  settings,
  edits,
  at = new Date().toISOString(),
) {
  const current = withPreferenceProvenance(settings, TRACKED_PREFERENCES);
  const nextValues = {};
  const changed = [];
  for (const key of TRACKED_PREFERENCES) {
    if (!Object.hasOwn(edits, key)) continue;
    const value = edits[key];
    if (key === "targetLocations") {
      if (typeof value !== "string" || value.length > 2000)
        throw new TypeError(
          "Preferred locations must be text up to 2,000 characters.",
        );
    } else if (["remoteIndia", "relocation"].includes(key)) {
      if (typeof value !== "boolean")
        throw new TypeError(`${key} must be a boolean.`);
    } else if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value < 0
    ) {
      throw new TypeError(`${key} must be a non-negative number.`);
    }
    nextValues[key] = value;
    if (JSON.stringify(current[key]) !== JSON.stringify(value))
      changed.push(key);
  }
  if (!changed.length) return { ...current, ...nextValues };
  const history = [...(current.preferenceHistory || [])];
  for (const key of changed) {
    const previous = current.preferenceProvenance[key];
    history.push({
      key,
      previousValue: current[key],
      previousProvenance: previous,
      supersededAt: at,
    });
  }
  const provenance = { ...current.preferenceProvenance };
  for (const key of changed) {
    provenance[key] = {
      source: "user",
      confirmedAt: at,
      reference: "Explicitly saved in Northstar Settings.",
    };
  }
  return {
    ...current,
    ...nextValues,
    preferenceProvenance: provenance,
    preferenceHistory: history.slice(-200),
  };
}

export function preferenceSnapshot(settings = {}) {
  const current = withPreferenceProvenance(settings, TRACKED_PREFERENCES);
  return Object.fromEntries(
    TRACKED_PREFERENCES.map((key) => [
      key,
      { value: current[key], ...current.preferenceProvenance[key] },
    ]),
  );
}
