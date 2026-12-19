import { apiJson, downloadText, escapeHtml } from "../api.js";
import { saveData, saveProfile, setPaused, store } from "../store.js";
import { toast } from "../toast.js";
import { listText, toCsv } from "../components/format.js";
import { refreshStatus } from "../store.js";
import { SUBS, view, EMPLOYMENT_TYPES, PROVIDER_LABELS, FREE_POOL, yearsLabelText } from "./settings-shared.js";

async function renderConnections(body, ctx) {
  body.innerHTML = `<div class="card"><div class="skeleton" style="height: 22px; width: 40%"></div><div class="skeleton" style="height: 80px; margin-top: 12px"></div></div>`;
  const [google, config, mcp] = await Promise.all([
    apiJson("/api/google/status").catch(() => ({
      configured: false,
      connected: false,
      email: "",
      lastSyncAt: null,
    })),
    apiJson("/api/config").catch(() => ({
      gmailConfigured: false,
      gmailClientId: "",
    })),
    apiJson("/api/mcp").catch(() => ({ presets: [], connectors: [] })),
  ]);
  const presets = (mcp.presets || []).filter(
    (preset) => !preset.disabled && preset.url,
  );
  const connectors = mcp.connectors || [];
  const googleConfigured = Boolean(google.configured || config.gmailConfigured);
  const connectorCard = (preset) => {
    const existing = connectors.find((item) => item.presetId === preset.id);
    const connected = existing && existing.status === "connected";
    return `<article class="card card-tight">
      <div class="row-between">
        <div class="grow">
          <strong>${escapeHtml(preset.name)}</strong>
          <div class="small muted">${escapeHtml(connected ? "Connected" : existing?.status === "signing_in" ? "Waiting for sign-in" : existing ? "Added, not connected yet" : "Not connected")}${existing?.lastError ? ` · Last problem: ${escapeHtml(existing.lastError)}` : ""}</div>
          <div class="small muted">${escapeHtml(preset.note || "")}</div>
        </div>
        <div class="btn-row">
          ${
            existing
              ? `<button type="button" class="btn btn-primary btn-sm" data-connect-preset="${escapeHtml(preset.id)}">${connected ? "Reconnect" : "Connect"}</button>
                 <button type="button" class="btn btn-danger btn-sm" data-disconnect-connector="${escapeHtml(existing.id)}">Disconnect</button>`
              : `<button type="button" class="btn btn-secondary btn-sm" data-connect-preset="${escapeHtml(preset.id)}">Connect</button>`
          }
        </div>
      </div>
    </article>`;
  };
  const googleError = sessionStorage.getItem("northstar-google-error") || "";
  const consoleLinks = google.consoleLinks || {};
  const consentUrl =
    consoleLinks.consent ||
    "https://console.cloud.google.com/apis/credentials/consent";
  const credentialsUrl =
    consoleLinks.credentials ||
    "https://console.cloud.google.com/apis/credentials";
  const googleRedirectUri = `${window.location.origin}/oauth/google/callback`;
  body.innerHTML = `
    <div class="stack">
      <div class="notice">Each service signs in here separately. Sign-ins from ChatGPT or Claude do not carry over.</div>
      ${
        googleError === "access_denied"
          ? `<div class="notice notice-red" role="alert">
               <strong>Google blocked sign-in: 403 access_denied</strong>
               <p class="small" style="margin: 6px 0">Your Google Cloud app is in <strong>Testing</strong> mode, so Google only lets accounts you added as Test users sign in. This is not a Northstar problem and cannot be fixed from inside the app.</p>
               <ol class="checklist-bullets small">
                 <li>Open the <a href="${escapeHtml(consentUrl)}" target="_blank" rel="noopener noreferrer">OAuth consent screen / Audience page</a>.</li>
                 <li>Under <strong>Test users</strong>, click <strong>Add users</strong> and add the exact Google account you sign in with (for example <code>tharun2005328@gmail.com</code> and <code>tharungowdapr@gmail.com</code>). Save.</li>
                 <li>Wait a minute, then come back here and press <strong>Connect Google</strong> again using that same account.</li>
                 <li>Still blocked? On the same page set <strong>Publishing status</strong> to <strong>In production</strong> (personal use). You may see a warning you can pass with <strong>Advanced → Go to jobsearch</strong>.</li>
               </ol>
             </div>`
          : ""
      }
      ${
        googleError === "secret"
          ? `<div class="notice notice-red" role="alert">
               <strong>Google needs a client secret</strong>
               <p class="small" style="margin: 6px 0">Your OAuth client is a Web application type, which requires a client secret. Google rejected the sign-in because none was provided.</p>
               <ol class="checklist-bullets small">
                 <li>Open <a href="${escapeHtml(credentialsUrl)}" target="_blank" rel="noopener noreferrer">Google Cloud Credentials</a> and click your OAuth client.</li>
                 <li>Copy the <strong>Client secret</strong> value.</li>
                 <li>Expand <strong>Change Google credentials</strong> below, paste both the client ID and secret, and press Save.</li>
                 <li>Press <strong>Connect Google</strong> again.</li>
               </ol>
               <p class="small" style="margin: 6px 0">You can also create an OAuth client of type <strong>Desktop app</strong> in Google Cloud Console. Note: Google's token endpoint still asks for the client secret for Desktop app clients in most cases, even with PKCE. Paste both the client ID and the client secret.</p>
             </div>`
          : ""
      }

      <section class="card stack">
        <div class="card-head">
          <div>
            <h3>Google: Gmail, Calendar and Sheets</h3>
            <p class="muted small">Reads job-related email, adds interview events to your calendar, and can sync your tracker to Sheets. Nothing is sent without your OK.</p>
          </div>
          <span class="badge ${google.connected ? "badge-green" : googleConfigured ? "badge-amber" : ""}">${google.connected ? `Connected${google.email ? `: ${escapeHtml(google.email)}` : ""}` : googleConfigured ? "Ready to connect" : "Needs setup"}</span>
        </div>
        ${
          googleConfigured
            ? `<div class="btn-row">
                 ${
                   google.connected
                     ? `<button type="button" class="btn btn-secondary btn-sm" id="google-sync">Sync mail now</button>`
                     : ""
                 }
                 <button type="button" class="btn btn-primary btn-sm" id="google-connect">${google.connected ? "Reconnect" : "Connect Google"}</button>
               </div>
               <div class="small muted" role="status" id="google-status">${google.lastSyncAt ? `Last mail sync: ${escapeHtml(new Date(google.lastSyncAt).toLocaleString())}` : ""}</div>
               <p class="small muted" style="margin: 0">If Google shows <strong>redirect_uri_mismatch</strong>, open <a href="${escapeHtml(credentialsUrl)}" target="_blank" rel="noopener noreferrer">Google Cloud Credentials</a>, edit this OAuth client, and add this exact <strong>Authorized redirect URI</strong>: <code>${escapeHtml(googleRedirectUri)}</code></p>
               <details class="collapsible">
                 <summary>Change Google credentials<span class="meta">client ID and secret</span></summary>
                 <div class="collapsible-body">
                   <form class="stack-sm" id="google-creds-form">
                     <label class="field"><span>Google client ID</span><input type="text" id="google-client-id" value="${escapeHtml(config.gmailClientId || "")}" placeholder="123456-abc.apps.googleusercontent.com" /></label>
                     <label class="field"><span>Google client secret (required for Web app type clients)</span><input type="password" id="google-client-secret" placeholder="Leave blank to keep the saved one" autocomplete="new-password" /></label>
                   ${config.gmailClientSecretPresent ? "" : `<p class="small muted" style="margin: 0; color: var(--color-warning, #b45309)">No client secret saved. If your OAuth client is a Web application type, sign-in will fail without it.</p>`}
                     <div class="btn-row"><button type="submit" class="btn btn-secondary btn-sm">Save</button></div>
                   </form>
                 </div>
               </details>
               <details class="collapsible">
                 <summary>What Google asks for<span class="meta">permissions</span></summary>
                 <div class="collapsible-body"><ul class="checklist-bullets"><li>Read job-related email</li><li>Create drafts and send email only if you turn it on</li><li>Add interview and deadline events to your calendar</li><li>Save your tracker to a Google Sheet if you use it</li></ul></div>
               </details>`
            : `<div class="notice notice-amber">Google sign-in needs a free Google Cloud client ID once. Paste it here - both the client ID and secret are stored encrypted on this computer.</div>
               <form class="stack-sm" id="google-creds-form" style="margin-top: 8px">
                 <label class="field"><span>Google client ID</span><input type="text" id="google-client-id" value="${escapeHtml(config.gmailClientId || "")}" placeholder="123456-abc.apps.googleusercontent.com" /></label>
                 <label class="field"><span>Google client secret</span><input type="password" id="google-client-secret" placeholder="Paste the secret from the same credentials page" autocomplete="new-password" /></label>
                 <div class="btn-row"><button type="submit" class="btn btn-primary btn-sm">Save Google credentials</button></div>
               </form>
               <details class="collapsible">
                 <summary>Exact setup steps<span class="meta">about 5 minutes, free</span></summary>
                 <div class="collapsible-body">
                   <ol class="checklist-bullets">
                     <li>Open <a href="${escapeHtml(credentialsUrl)}" target="_blank" rel="noopener noreferrer">Google Cloud Credentials</a> and create a project (or pick one).</li>
                     <li>Enable the Gmail API and Google Calendar API from the API Library.</li>
                     <li>Open <a href="${escapeHtml(consentUrl)}" target="_blank" rel="noopener noreferrer">OAuth consent screen / Audience</a>, choose External if asked, and under <strong>Test users</strong> add the Gmail address you sign in with.</li>
                     <li>Back on Credentials, create an OAuth client ID of type "Web application".</li>
                     <li>Under <strong>Authorized redirect URIs</strong>, add this exact link: <code>${escapeHtml(googleRedirectUri)}</code></li>
                     <li>Paste the client ID (ends with .apps.googleusercontent.com) and the client secret above, then Save.</li>
                     <li>Press Connect Google and sign in with the account you added as a test user.</li>
                   </ol>
                 </div>
               </details>`
        }
      </section>

      <section class="stack">
        <div>
          <h3>Job sites and work tools</h3>
          <p class="muted small">Connectors are optional. Each one signs in here and asks before any action. LinkedIn, Naukri, Glassdoor and Indeed stay manual: use alert emails or open them yourself.</p>
        </div>
        ${presets.map(connectorCard).join("") || `<p class="muted small">No connector options were loaded.</p>`}
        <details class="collapsible">
          <summary>Custom connector<span class="meta">advanced</span></summary>
          <div class="collapsible-body">
            <label class="field"><span>Connector address</span><input type="url" id="connector-custom-url" placeholder="https://example.com/mcp" /></label>
            <label class="field"><span>Name (optional)</span><input type="text" id="connector-custom-name" maxlength="80" placeholder="My job board" /></label>
            <div><button type="button" class="btn btn-secondary btn-sm" id="connector-custom-add">Add and connect</button></div>
          </div>
        </details>
      </section>
    </div>
  `;
  body
    .querySelector("#google-connect")
    ?.addEventListener("click", async (event) => {
      sessionStorage.removeItem("northstar-google-error");
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const result = await apiJson("/api/google/connect", {
          method: "POST",
          body: "{}",
        });
        if (!result.url)
          throw new Error("Google sign-in link was not returned.");
        toast("Opening Google sign-in...");
        window.location.href = result.url;
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    });
  body
    .querySelector("#google-creds-form")
    ?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const clientId = body.querySelector("#google-client-id").value.trim();
      const secret = body.querySelector("#google-client-secret").value.trim();
      if (!clientId) {
        toast("Paste your Google client ID first.", { error: true });
        return;
      }
      try {
        await apiJson("/api/google/credentials", {
          method: "POST",
          body: JSON.stringify({ clientId, clientSecret: secret || undefined }),
        });
        toast("Google credentials saved in the encrypted vault");
        await renderConnections(body, ctx);
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
  body
    .querySelector("#google-sync")
    ?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      const status = body.querySelector("#google-status");
      button.disabled = true;
      status.innerHTML = `<span class="spinner"></span> Reading job-related email...`;
      try {
        const result = await apiJson("/api/google/sync", {
          method: "POST",
          body: "{}",
        });
        status.textContent = result.message || "Mail sync finished.";
        toast("Mail sync finished");
      } catch (error) {
        status.textContent = `Sync failed: ${error.message}`;
        toast(error.message, { error: true });
      } finally {
        button.disabled = false;
      }
    });
  body.querySelectorAll("[data-connect-preset]").forEach((button) =>
    button.addEventListener("click", async () => {
      const presetId = button.dataset.connectPreset;
      button.disabled = true;
      button.innerHTML = `<span class="spinner"></span>`;
      try {
        const existing = connectors.find((item) => item.presetId === presetId);
        let connectorId = existing?.id;
        if (!connectorId) {
          const created = await apiJson("/api/mcp/connectors", {
            method: "POST",
            body: JSON.stringify({ presetId }),
          });
          connectorId = created.connector.id;
        }
        const result = await apiJson(
          `/api/mcp/connectors/${connectorId}/connect`,
          {
            method: "POST",
            body: "{}",
          },
        );
        if (result.authorizationUrl) {
          toast("Opening sign-in...");
          window.location.href = result.authorizationUrl;
          return;
        }
        toast("Connected");
        await renderConnections(body, ctx);
      } catch (error) {
        toast(error.message, { error: true });
        await renderConnections(body, ctx);
      }
    }),
  );
  body.querySelectorAll("[data-disconnect-connector]").forEach((button) =>
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await apiJson(
          `/api/mcp/connectors/${button.dataset.disconnectConnector}/disconnect`,
          { method: "POST", body: "{}" },
        );
        toast("Disconnected");
        await renderConnections(body, ctx);
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    }),
  );
  body
    .querySelector("#connector-custom-add")
    ?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      const url = body.querySelector("#connector-custom-url").value.trim();
      const name = body.querySelector("#connector-custom-name").value.trim();
      if (!url) {
        toast("Type the connector address first.", { error: true });
        return;
      }
      button.disabled = true;
      try {
        const created = await apiJson("/api/mcp/connectors", {
          method: "POST",
          body: JSON.stringify({ url, name }),
        });
        const result = await apiJson(
          `/api/mcp/connectors/${created.connector.id}/connect`,
          {
            method: "POST",
            body: "{}",
          },
        );
        if (result.authorizationUrl) {
          toast("Opening sign-in...");
          window.location.href = result.authorizationUrl;
          return;
        }
        toast("Connector added");
        await renderConnections(body, ctx);
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    });
}

export { renderConnections };
