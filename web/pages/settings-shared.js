export const SUBS = [
  ["general", "General"],
  ["preferences", "Job preferences"],
  ["ai", "AI"],
  ["notifications", "Notifications"],
  ["connections", "Connections"],
  ["features", "Features"],
  ["data", "Data & privacy"],
  ["advanced", "Advanced"],
];

export const view = { sub: "general" };

export const EMPLOYMENT_TYPES = [
  ["full-time", "Full-time"],
  ["internship", "Internship"],
  ["part-time", "Part-time"],
  ["contract", "Contract"],
  ["freelance", "Freelance"],
];

export const PROVIDER_LABELS = {
  groq: "Groq",
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Google Gemini",
  openrouter: "OpenRouter",
  mistral: "Mistral",
  cerebras: "Cerebras",
  nvidia: "NVIDIA NIM",
  github: "GitHub Models",
  cloudflare: "Cloudflare Workers AI",
  zai: "Z.ai / Zhipu GLM",
  sambanova: "SambaNova",
  huggingface: "Hugging Face Inference",
  ollama: "Ollama (local)",
};

export const FREE_POOL = [
  "groq", "cerebras", "gemini", "openrouter", "mistral", "nvidia",
  "github", "cloudflare", "zai", "sambanova", "huggingface", "ollama",
];

export function yearsLabelText(value) {
  const years = Number(value);
  if (!Number.isFinite(years) || years <= 0) return "Fresher only (0 years)";
  if (years >= 10) return "10+ years (no strong limit)";
  return `Up to ${years} year${years === 1 ? "" : "s"}`;
}
