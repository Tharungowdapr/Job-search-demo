# Local model providers

Northstar routes model requests through its local Node server. Supported providers are Ollama (local) and hosted Groq, Cerebras, Google Gemini, OpenRouter, Mistral, NVIDIA NIM, GitHub Models, Cloudflare Workers AI, Z.ai / Zhipu GLM, SambaNova, Hugging Face Inference, OpenAI and Anthropic. Ollama uses a configurable loopback URL (default `http://127.0.0.1:11434`); hosted APIs use fixed vendor endpoints. Northstar can list models installed in Ollama and fetch each hosted provider model catalog after its key is saved. Provider requests have a timeout, one transient retry, 429 cooldown handling, and route failover when multiple routes are saved. JSON mode makes one repair attempt and supports a required-key check.

## Configure in the app

1. Open **Settings → AI**, choose one of the three choices: **Free on this computer** (Ollama), **Use my API keys**, or **Do not use AI**.
2. In **Use my API keys**, the provider picker lists every provider with its tier (free tier, paid or local). Paste the key, select **Save key**. The page clears the key field; the server stores AES-256-GCM ciphertext in ignored `data/llm-vault.json` and displays only the provider and last four characters (`last4`). The `/api/llm` response never returns raw keys.
3. Choose a saved key and a model below (load the provider model list or type the exact model ID). **Test** checks the route. Add up to 7 backup routes if you want fallback.
4. **Free pool** card: lists free-tier providers in this order: Groq, Cerebras, Gemini, OpenRouter, Mistral, NVIDIA NIM, GitHub Models, Cloudflare Workers AI, Z.ai, SambaNova, Hugging Face, Ollama. **Use free-pool order with my keys** builds the route list from your saved keys in that order (first free model per provider, max 6 routes). Free limits change often; check each provider page.
5. To use Ollama, install it, start the local service, and set the loopback URL and port in Northstar (default `http://127.0.0.1:11434`). Pull a model (for example `ollama pull llama3.1`), choose it from the detected models, and test. Only loopback addresses are accepted.

Local mode creates a random 32-byte master key in ignored `data/llm-vault.master`. Protect the Windows account and workspace backups; copying the vault alone does not copy the key. For hosted operation, provide `LLM_VAULT_KEY` as an external secret, using 32 UTF-8 bytes or base64 for 32 random bytes. Do not commit it. The local app has no account authentication and should remain bound to localhost.

## Usage and budgets

Settings > AI shows a **Usage and budget** card: number of model calls, input/output tokens, the last five usage rows (provider, model, tokens, time) from `data/llm-usage.json`, and warn/stop USD fields stored in `settings.budgetWarnUsd` and `settings.budgetBlockUsd` (also editable in Settings > Advanced > Budgets). Dollar cost is estimated only when a provider reports it; the current adapters store `costUsd: null`. Budget values are advisory today: they are saved and shown, but a call is not hard-blocked when a budget is crossed.

## Privacy mode

Settings > AI has a **Keep personal data local** toggle (`settings.privacyMode = "local_only"`). When it is on, tasks that carry personal data use only Ollama or providers marked `piiSafe` in `llm/providers.json` (currently only Ollama):

- Resume reading and pasted-text extraction (no LLM call if no private route exists; falls back to local text extraction).
- Application answer drafts from confirmed profile facts.
- Job fit scoring prompts that include your profile.
- Email classification prompts for Gmail sync.

`llm/task-call.mjs` `json` and `text` accept `pii: true`; with privacy mode on, hosted free/paid routes are skipped and the call fails with a clear message if no private route is configured. With privacy mode off (default), the saved fallback order is used as before. Hosted free tiers are not private: their terms may allow training on inputs. Only enable privacy mode with Ollama installed, or accept that hosted calls send limited context to the selected provider.

The general routing API is local (`POST /api/llm/complete`). The application review drafting action sends only the saved job description, unanswered non-sensitive free-text questions, and profile evidence with a confirmation timestamp. It excludes contact details, work authorization, salary, demographic and account questions. The model must cite known fact IDs for every non-empty answer; invalid citations trigger one repair attempt and are rejected if still invalid. Answers are displayed as editable suggestions in Northstar and are not entered into the employer form until you select and save them. Saving changes the application revision, so the existing review and separate submission approval still apply.

Do not use generated text to invent profile facts or answer employer questions without checking the resulting draft. Job ranking and eligibility stay deterministic.
