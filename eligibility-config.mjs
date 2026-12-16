const numeric = (value, fallback) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
const flag = (value, fallback) =>
  typeof value === "boolean" ? value : fallback;

export function buildEligibilityConfig(settings = {}) {
  return {
    entryLevelOnly: flag(settings.entryLevelOnly, true),
    indiaAuthorized: flag(settings.indiaAuthorized, true),
    openToOverseasRelocation: settings.relocation !== false,
    requiresVisaSponsorshipForRelocation: true,
    remoteFromIndiaAllowed: settings.remoteIndia !== false,
    preferredLocations: String(settings.targetLocations || "")
      .split(/[,;\n]+/)
      .map((item) => item.trim())
      .filter(Boolean),
    minimumIndiaTotalCompensationINR:
      numeric(settings.indiaTotal, 20) * 100_000,
    minimumIndiaBaseCompensationINR: numeric(settings.indiaBase, 15) * 100_000,
    preferredIndiaBaseCompensationINR:
      numeric(settings.indiaBaseTarget, 18) * 100_000,
    minimumOverseasAnnualUSD: numeric(settings.usd, 90_000),
    minimumOverseasAnnualEUR: numeric(settings.eur, 90_000),
  };
}
