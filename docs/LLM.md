# Local model providers

Northstar now routes model requests through its local Node server. Supported providers are Ollama, Groq, OpenAI, Anthropic, Gemini, OpenRouter, Mistral, and Cerebras. Ollama uses `http://127.0.0.1:11434`; hosted APIs use fixed vendor endpoints. Provider requests have a timeout, one transient retry, 429 cooldown handling, and route failover when multiple routes are saved. JSON mode makes one repair attempt and supports a required-key check.

## Configure in the app

1. Open **Settings → AI provider**, choose a hosted provider, and paste its API key into the password field.
2. Select **Save key**. The page clears the key field; the server stores AES-256-GCM ciphertext in ignored `data/llm-vault.json` and displays only the provider and last four characters.
3. Enter a model ID from that provider and select **Test connection**.
4. Choose a saved key in **Fallback provider key** to add a second route. Saving workspace settings writes the ordered routes to ignored `data/llm-routes.json`.
5. To use Ollama, install it, start the service, pull a model (for example `ollama pull llama3.1`), enter `llama3.1`, and test.

Local mode creates a random 32-byte master key in ignored `data/llm-vault.master`. Protect the Windows account and workspace backups; copying the vault alone does not copy the key. For hosted operation, provide `LLM_VAULT_KEY` as an external secret, using 32 UTF-8 bytes or base64 for 32 random bytes. Do not commit it. The local app has no account authentication and should remain bound to localhost.

Usage records include provider/model and token counts when returned. Cost is left unknown because pricing varies and provider responses do not consistently include it. A key rejected with 401/403 is surfaced as an error; remove/replace the key to recover. Job ranking and eligibility stay deterministic. Do not use generated text to invent profile facts or answer employer questions without checking the resulting draft.

The routing API is local (`POST /api/llm/complete`). It accepts a prompt and optional system instruction; it does not currently expose a user interface for drafting application answers. LLM use is not yet integrated into the application preparation or submission flow.
