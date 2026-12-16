export const DEFAULT_FX_RATES = Object.freeze({
  INR: 1,
  USD: 83,
  EUR: 90,
  GBP: 105,
  AUD: 55,
  CAD: 60,
  SGD: 62,
});

export const FX_SOURCE = "manual-editable";
export const FX_REFRESH_MS = 7 * 86_400_000;

const CURRENCY_PATTERNS = [
  { currency: "INR", pattern: /₹|\binr\b|\brs\.?\b|rupees?/i },
  { currency: "USD", pattern: /\$|\busd\b|dollars?/i },
  { currency: "EUR", pattern: /€|\beur\b|euros?/i },
  { currency: "GBP", pattern: /£|\bgbp\b|pounds?/i },
];

function detectCurrency(text) {
  for (const item of CURRENCY_PATTERNS)
    if (item.pattern.test(text)) return item.currency;
  return "INR";
}

function scaleFor(text, currency) {
  if (/\b(lpa|lakhs?|lacs?)\b/i.test(text)) return 100_000;
  if (/\bcr(or)?e?s?\b/i.test(text)) return 10_000_000;
  if (/\b(k|thousand)\b/i.test(text) && currency !== "INR") return 1_000;
  if (/\b(m|million)\b/i.test(text) && currency !== "INR") return 1_000_000;
  return 1;
}

function periodOf(text) {
  if (/\b(per\s+month|monthly)\b/i.test(text) || /\/\s*month/i.test(text))
    return "month";
  if (/\b(per\s+hour|hourly|\/hr)\b/i.test(text)) return "hour";
  return "year";
}

/**
 * Parse salary text into an annual amount in local currency and annual INR.
 * Handles LPA/lakhs/crore, monthly, USD/EUR/GBP with stored FX rates.
 */
export function parsePay(text = "", fxRates = DEFAULT_FX_RATES) {
  const source = String(text || "").trim();
  if (!source) return null;
  const currency = detectCurrency(source);
  const scale = scaleFor(source, currency);
  const period = periodOf(source);
  const numbers = [...source.matchAll(/\d[\d,]*(?:\.\d+)?/g)]
    .map((match) => Number(match[0].replace(/,/g, "")))
    .filter((value) => Number.isFinite(value) && value > 0)
    .slice(0, 2);
  if (!numbers.length) return null;
  // "₹25,00,000" is already an absolute value; "₹25 LPA" is scaled.
  const values = numbers.map((value) => {
    let amount = value;
    if (value >= 100_000 && scale > 1)
      amount = value; // already annual absolute
    else amount = value * scale;
    if (period === "month") amount *= 12;
    if (period === "hour") amount *= 40 * 52;
    return amount;
  });
  const minLocal = Math.min(...values);
  const maxLocal = Math.max(...values);
  const midLocal = Math.round((minLocal + maxLocal) / 2);
  const rate = Number(fxRates?.[currency] ?? DEFAULT_FX_RATES[currency] ?? 1);
  const annualInr = Math.round(midLocal * (currency === "INR" ? 1 : rate));
  return {
    currency,
    period,
    minLocal,
    maxLocal,
    midLocal,
    annualLocal: midLocal,
    annualInr,
    minAnnualInr: Math.round(minLocal * (currency === "INR" ? 1 : rate)),
    maxAnnualInr: Math.round(maxLocal * (currency === "INR" ? 1 : rate)),
    fxRateToInr: rate,
    raw: source.slice(0, 200),
  };
}

export function payFloorInr(settings = {}) {
  const floorLpa =
    typeof settings.payFloorLpa === "number" && settings.payFloorLpa >= 0
      ? settings.payFloorLpa
      : typeof settings.indiaBase === "number" && settings.indiaBase >= 0
        ? settings.indiaBase
        : 15;
  return floorLpa * 100_000;
}

/**
 * Flag "below floor" and "pay unknown" separately so the UI can explain both.
 */
export function classifyPay(
  job = {},
  settings = {},
  fxRates = DEFAULT_FX_RATES,
) {
  const text = job.compensation || job.salary || job.pay || job.payText || "";
  const parsed = parsePay(text, settings.fxRates || fxRates);
  const floor = payFloorInr(settings);
  if (!parsed)
    return {
      status: "unknown",
      belowFloor: false,
      payUnknown: true,
      floorInr: floor,
      parsed: null,
    };
  const belowFloor = parsed.annualInr < floor;
  return {
    status: belowFloor ? "below_floor" : "ok",
    belowFloor,
    payUnknown: false,
    floorInr: floor,
    parsed,
  };
}

export function refreshFxRates({
  current = DEFAULT_FX_RATES,
  now = new Date(),
  lastRefreshedAt = null,
  fetchImpl = fetch,
} = {}) {
  const stale =
    !lastRefreshedAt ||
    now.getTime() - new Date(lastRefreshedAt).getTime() > FX_REFRESH_MS;
  if (!stale)
    return Promise.resolve({
      rates: current,
      refreshed: false,
      lastRefreshedAt,
    });
  return fetchImpl("https://open.er-api.com/v6/latest/INR", {
    signal: AbortSignal.timeout(8000),
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((payload) => {
      const inrRates = payload?.rates;
      if (!inrRates?.USD) throw new Error("FX response missing rates.");
      const next = { ...current };
      for (const currency of ["USD", "EUR", "GBP", "AUD", "CAD", "SGD"]) {
        if (typeof inrRates[currency] === "number" && inrRates[currency] > 0)
          next[currency] = Math.round((1 / inrRates[currency]) * 100) / 100;
      }
      return {
        rates: next,
        refreshed: true,
        lastRefreshedAt: now.toISOString(),
      };
    })
    .catch(() => ({
      rates: current,
      refreshed: false,
      lastRefreshedAt,
      warning: "FX refresh failed; kept stored rates.",
    }));
}
