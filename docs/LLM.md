# Local model providers

Northstar now routes model requests through its local Node server. Supported providers are Ollama, Groq, OpenAI, Anthropic, Gemini, OpenRouter, Mistral, and Cerebras. Ollama uses a configurable loopback URL (default `http://127.0.0.1:11434`); hosted APIs use fixed vendor endpoints. Northstar can list models installed in Ollama and fetch each hosted provider model catalog after its key is saved. Provider requests have a timeout, one transient retry, 429 cooldown handling, and route failover when multiple routes are saved. JSON mode makes one repair attempt and supports a required-key check.

## Configure in the app

1. Open **Settings → AI provider**, choose a hosted provider, and paste its API key into the password field.
2. Select **Save key**. The page clears the key field; the server stores AES-256-GCM ciphertext in ignored `data/llm-vault.json` and displays only the provider and last four characters.
3. Choose an available model from the provider dropdown, or select the custom option to enter an exact model ID. Save provider settings and select **Test connection**. If live model discovery is unavailable, the UI shows common suggestions.
4. Choose a saved key in **Fallback provider key** to add a second route. Saving workspace settings writes the ordered routes to ignored `data/llm-routes.json`.
5. To use Ollama, install it, start the local service, and set the loopback URL and port in Northstar (default `http://127.0.0.1:11434`). Pull a model (for example `ollama pull llama3.1`), choose it from the detected models, and test. Only loopback addresses are accepted.

Local mode creates a random 32-byte master key in ignored `data/llm-vault.master`. Protect the Windows account and workspace backups; copying the vault alone does not copy the key. For hosted operation, provide `LLM_VAULT_KEY` as an external secret, using 32 UTF-8 bytes or base64 for 32 random bytes. Do not commit it. The local app has no account authentication and should remain bound to localhost.

Usage records include provider/model and token counts when returned. Cost is left unknown because pricing varies and provider responses do not consistently include it. A key rejected with 401/403 is surfaced as an error; remove/replace the key to recover. Job ranking and eligibility stay deterministic. Do not use generated text to invent profile facts or answer employer questions without checking the resulting draft.

The general routing API is local (`POST /api/llm/complete`). The application review also has a grounded drafting action: it sends only the saved job description, unanswered non-sensitive free-text questions, and profile evidence with a confirmation timestamp. It excludes contact details, work authorization, salary, demographic and account questions. The model must cite known fact IDs for every non-empty answer; invalid citations trigger one repair attempt and are rejected if still invalid. Answers are displayed as editable suggestions in Northstar and are not entered into the employer form until you select and save them. Saving changes the application revision, so the existing review and separate submission approval still apply. Hosted model calls send that limited context to the selected provider; Ollama keeps it local.
