// Central secret handling: every credential (AI keys, Google client ID/secret,
// notification tokens, connector tokens) lives in the encrypted vault, never in
// the workspace JSON. This module reads/writes those named vault entries.
import { modelProviders } from "../llm/router.mjs";

export const LLM_PROVIDERS = new Set(modelProviders);

export const PROVIDER_INFO = Object.freeze({
  groq: {
    label: "Groq",
    keyUrl: "https://console.groq.com/keys",
    hint: "Free tier available. Fast and cheap for scoring.",
    placeholderModel: "llama-3.1-8b-instant",
  },
  openai: {
    label: "OpenAI",
    keyUrl: "https://platform.openai.com/api-keys",
    hint: "Paid. Good quality for writing.",
    placeholderModel: "gpt-4o-mini",
  },
  anthropic: {
    label: "Anthropic",
    keyUrl: "https://console.anthropic.com/settings/keys",
    hint: "Paid. Strong writing and analysis.",
    placeholderModel: "claude-3-5-haiku-latest",
  },
  gemini: {
    label: "Google Gemini",
    keyUrl: "https://aistudio.google.com/app/apikey",
    hint: "Free tier available from Google AI Studio.",
    placeholderModel: "gemini-2.0-flash",
  },
  openrouter: {
    label: "OpenRouter",
    keyUrl: "https://openrouter.ai/keys",
    hint: "One key for many models.",
    placeholderModel: "meta-llama/llama-3.1-8b-instruct",
  },
  mistral: {
    label: "Mistral",
    keyUrl: "https://console.mistral.ai/api-keys",
    hint: "Free experiment tier available.",
    placeholderModel: "mistral-small-latest",
  },
  cerebras: {
    label: "Cerebras",
    keyUrl: "https://cloud.cerebras.ai/",
    hint: "Fast free tier for small models.",
    placeholderModel: "llama3.1-8b",
  },
  nvidia: {
    label: "NVIDIA NIM",
    keyUrl: "https://build.nvidia.com/",
    hint: "Large model catalogue; free tier with phone verification (check the provider's page).",
    placeholderModel: "meta/llama-3.1-8b-instruct",
  },
  github: {
    label: "GitHub Models",
    keyUrl: "https://github.com/settings/tokens",
    hint: "Works with a GitHub personal access token (check the provider's page).",
    placeholderModel: "gpt-4o-mini",
  },
  cloudflare: {
    label: "Cloudflare Workers AI",
    keyUrl: "https://dash.cloudflare.com/profile/api-tokens",
    hint: "Needs account id + token; daily allowance (check the provider's page).",
    placeholderModel: "@cf/meta/llama-3.1-8b-instruct",
  },
  zai: {
    label: "Z.ai / Zhipu GLM",
    keyUrl: "https://open.bigmodel.cn/usercenter/apikeys",
    hint: "Flash models listed as free (check the provider's page).",
    placeholderModel: "glm-4-flash",
  },
  sambanova: {
    label: "SambaNova",
    keyUrl: "https://cloud.sambanova.ai/",
    hint: "Registration required (check the provider's page).",
    placeholderModel: "Meta-Llama-3.1-8B-Instruct",
  },
  huggingface: {
    label: "Hugging Face Inference",
    keyUrl: "https://huggingface.co/settings/tokens",
    hint: "Limited free usage (check the provider's page).",
    placeholderModel: "meta-llama/Meta-Llama-3-8B-Instruct",
  },
  ollama: {
    label: "Ollama (local)",
    keyUrl: "",
    hint: "Local models: private and unlimited.",
    placeholderModel: "llama3.1",
  },
});

const PROVIDER_LABEL_BY_NAME = Object.fromEntries(
  Object.entries(PROVIDER_INFO).map(([id, info]) => [id, info.label]),
);

export function providerLabel(provider = "") {
  return PROVIDER_LABEL_BY_NAME[provider] || provider;
}

/** Only AI-provider keys belong in the AI settings list. */
export async function listLlmKeys(vault) {
  const keys = await vault.list();
  return keys.filter((key) => LLM_PROVIDERS.has(key.provider));
}

async function findEntry(vault, provider, label) {
  const list = await vault.list();
  return (
    list.find(
      (entry) => entry.provider === provider && entry.label === label,
    ) || null
  );
}

export async function readNamedSecret(vault, provider, label) {
  const entry = await findEntry(vault, provider, label);
  if (!entry || entry.disabled) return "";
  try {
    return String((await vault.getSecret(entry.id)) || "");
  } catch {
    return "";
  }
}

export async function writeNamedSecret(vault, provider, label, value) {
  const clean = String(value ?? "").trim();
  const entry = await findEntry(vault, provider, label);
  if (!clean) {
    if (entry) await vault.remove(entry.id);
    return null;
  }
  if (entry) {
    await vault.updateSecret(entry.id, clean);
    return entry.id;
  }
  const created = await vault.putRaw({
    provider,
    label,
    secret: clean,
  });
  return created.id;
}

/* ------------------------------- Google ------------------------------- */

export function envGoogleClientId() {
  return String(process.env.GMAIL_CLIENT_ID || "").trim();
}

export function envGoogleClientSecret() {
  return String(
    process.env.GMAIL_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "",
  ).trim();
}

export function isValidGoogleClientId(value = "") {
  return /^[0-9]+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(
    String(value || "").trim(),
  );
}

function looksLikeGoogleSecret(value = "") {
  return /^GOCSPX-[A-Za-z0-9_-]+$/.test(String(value || "").trim());
}

export async function getGoogleConfig(vault, data) {
  const settings = data?.settings || {};
  const storedId = await readNamedSecret(vault, "google-oauth", "clientId");
  const storedSecret = await readNamedSecret(
    vault,
    "google-oauth",
    "clientSecret",
  );
  const candidatesId = [storedId, settings.googleClientId, envGoogleClientId()];
  const clientId =
    candidatesId.find((value) => isValidGoogleClientId(value)) || "";
  const candidateSecrets = [
    storedSecret,
    settings.googleClientSecret,
    // Older builds sometimes saved the client secret in the client ID field.
    candidatesId.find((value) => looksLikeGoogleSecret(value)),
    envGoogleClientSecret(),
  ];
  const clientSecret =
    candidateSecrets.find((value) => String(value || "").trim()) || "";
  return {
    clientId: String(clientId).trim(),
    clientSecret: String(clientSecret).trim(),
  };
}

export async function setGoogleConfig(vault, data, input = {}) {
  const clientId =
    typeof input.clientId === "string" ? input.clientId.trim() : undefined;
  if (clientId !== undefined) {
    if (
      clientId &&
      !/^[0-9]+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(clientId)
    )
      throw new Error(
        "That does not look like a Google OAuth client ID. It ends with .apps.googleusercontent.com.",
      );
    if (clientId)
      await writeNamedSecret(vault, "google-oauth", "clientId", clientId);
  }
  if (typeof input.clientSecret === "string" && input.clientSecret.trim()) {
    await writeNamedSecret(
      vault,
      "google-oauth",
      "clientSecret",
      input.clientSecret,
    );
  }
  if (data?.settings) {
    delete data.settings.googleClientId;
    delete data.settings.googleClientSecret;
  }
  const config = await getGoogleConfig(vault, data);
  return { configured: Boolean(config.clientId), clientId: config.clientId };
}

/* ---------------------------- Notifications --------------------------- */

const NOTIFICATION_SECRET_LABELS = [
  "ntfyTopic",
  "telegramBotToken",
  "telegramChatId",
  "slackWebhookUrl",
];

export async function getNotificationsConfig(vault, data) {
  const base = data?.settings?.notifications || {};
  const merged = { ...base };
  for (const label of NOTIFICATION_SECRET_LABELS) delete merged[label];
  const secrets = {};
  for (const label of NOTIFICATION_SECRET_LABELS)
    secrets[label] = await readNamedSecret(vault, "notify", label);
  return { ...merged, ...secrets };
}

export async function notificationsPublicConfig(vault, data) {
  const base = data?.settings?.notifications || {};
  const safe = { ...base };
  for (const label of NOTIFICATION_SECRET_LABELS) delete safe[label];
  const secrets = {};
  for (const label of NOTIFICATION_SECRET_LABELS)
    secrets[label] = await readNamedSecret(vault, "notify", label);
  return {
    ...safe,
    channels: safe.channels || {},
    saved: Object.fromEntries(
      NOTIFICATION_SECRET_LABELS.map((label) => [
        label,
        {
          present: Boolean(secrets[label]),
          last4: secrets[label] ? secrets[label].slice(-4) : "",
        },
      ]),
    ),
  };
}

export async function saveNotificationsConfig(vault, data, input = {}) {
  if (!data.settings) data.settings = {};
  const current = data.settings.notifications || {};
  const next = { ...current };
  for (const label of NOTIFICATION_SECRET_LABELS) {
    delete next[label];
    if (typeof input[label] === "string" && input[label].trim())
      await writeNamedSecret(vault, "notify", label, input[label]);
  }
  for (const key of [
    "enabled",
    "ntfyServer",
    "quietStart",
    "quietEnd",
    "rateLimitPerHour",
    "timezone",
    "channels",
  ]) {
    if (input[key] !== undefined) next[key] = input[key];
  }
  data.settings.notifications = next;
  return notificationsPublicConfig(vault, data);
}

/* --------------------------- Startup migration ------------------------ */

/** Move legacy plaintext credentials out of the workspace into the vault. */
export async function migrateSecretsToVault(vault, data) {
  if (!data?.settings) return false;
  let changed = false;
  const settings = data.settings;
  if (settings.googleClientId) {
    if (looksLikeGoogleSecret(settings.googleClientId)) {
      if (!(await readNamedSecret(vault, "google-oauth", "clientSecret")))
        await writeNamedSecret(
          vault,
          "google-oauth",
          "clientSecret",
          settings.googleClientId,
        );
    } else if (
      isValidGoogleClientId(settings.googleClientId) &&
      !(await readNamedSecret(vault, "google-oauth", "clientId"))
    ) {
      await writeNamedSecret(
        vault,
        "google-oauth",
        "clientId",
        settings.googleClientId,
      );
    }
    delete settings.googleClientId;
    changed = true;
  }
  if (settings.googleClientSecret) {
    if (!(await readNamedSecret(vault, "google-oauth", "clientSecret")))
      await writeNamedSecret(
        vault,
        "google-oauth",
        "clientSecret",
        settings.googleClientSecret,
      );
    delete settings.googleClientSecret;
    changed = true;
  }
  const notifications = settings.notifications;
  if (notifications && typeof notifications === "object") {
    for (const label of NOTIFICATION_SECRET_LABELS) {
      const value = notifications[label];
      if (typeof value === "string" && value.trim()) {
        if (!(await readNamedSecret(vault, "notify", label)))
          await writeNamedSecret(vault, "notify", label, value);
        delete notifications[label];
        changed = true;
      }
    }
  }
  return changed;
}

/** Remove any credential fields before the workspace is stored or sent out. */
export function stripSecretsFromState(data) {
  if (!data?.settings) return data;
  const settings = data.settings;
  delete settings.googleClientId;
  delete settings.googleClientSecret;
  const notifications = settings.notifications;
  if (notifications && typeof notifications === "object") {
    for (const label of NOTIFICATION_SECRET_LABELS) delete notifications[label];
  }
  return data;
}

/**
 * One-time restore of default-on free job feeds. Explicit later toggles are
 * preserved because the migration runs only once.
 */
export function restoreDefaultProviders(data, providers = []) {
  if (!data?.settings) return false;
  if (data.settings.providerDefaultsRestored === true) return false;
  data.settings.providers = data.settings.providers || {};
  for (const provider of providers) {
    if (!provider.defaultEnabled) continue;
    const existing = data.settings.providers[provider.id] || {};
    if (existing.explicitlySet === true) continue;
    data.settings.providers[provider.id] = { ...existing, enabled: true };
  }
  data.settings.providerDefaultsRestored = true;
  return true;
}
