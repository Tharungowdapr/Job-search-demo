// Five short first-run steps: resume -> review -> preferences -> AI -> alerts & first search.
import { apiJson, escapeHtml } from "./api.js";
import { saveData, store, runSearchScan, refreshStatus } from "./store.js";
import { toast } from "./toast.js";
import { openResumePicker } from "./components/resume-review.js";

const STEP_LABELS = [
  "Resume",
  "Review",
  "Job preferences",
  "AI",
  "Alerts & search",
];

export function shouldShowWizard() {
  if (localStorage.getItem("northstar-wizard-done") === "1") return false;
  if (store.data?.settings?.onboardingComplete === true) return false;
  return true;
}

export function openWizard({ onDone } = {}) {
  const dialog = document.getElementById("wizard-dialog");
  if (!dialog) return;
  const state = { step: 0, savedCount: 0 };

  function finish({ completed = false } = {}) {
    localStorage.setItem("northstar-wizard-done", "1");
    if (dialog.open) dialog.close();
    dialog.innerHTML = "";
    if (completed) {
      saveData((current) => {
        current.settings.onboardingComplete = true;
      }).catch(() => {});
    }
    if (typeof onDone === "function") onDone(completed);
  }

  async function renderStep() {
    const step = state.step;
    let body = "";
    let primaryLabel = "Next";
    let primaryId = "wizard-next";
    if (step === 0) {
      body = `
        <p>Upload your resume once. Northstar reads it on this computer and fills your profile. You check everything before it is saved.</p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" id="wizard-upload">
            <svg class="icon" aria-hidden="true"><use href="#i-upload"></use></svg>
            Upload resume
          </button>
        </div>
        <p class="small muted">PDF or Word file, up to 10 MB. You can also skip and type your details later.</p>
      `;
      primaryLabel = "I will do this later";
    } else if (step === 1) {
      body = state.savedCount
        ? `<div class="notice notice-green">Saved ${state.savedCount} details to your profile. You can edit everything later on the Profile page.</div>`
        : `<p>Your resume details are saved from the review screen. If you skipped the upload, you can add them now or later.</p>
           <div class="btn-row"><button type="button" class="btn btn-secondary" id="wizard-upload-step2">Upload and review resume</button></div>`;
      primaryLabel = "Continue";
    } else if (step === 2) {
      const prefs = store.data?.structuredProfile?.preferences || {};
      body = `
        <p>What kind of role do you want? This helps Northstar score jobs for you.</p>
        <div class="form-grid">
          <label class="field full"><span>Roles</span><input type="text" id="wizard-roles" value="${escapeHtml((prefs.roleFamilies || []).join(", "))}" placeholder="Software Engineer, ML Engineer" /></label>
          <label class="field full"><span>Places</span><input type="text" id="wizard-locations" value="${escapeHtml((prefs.locations || []).join(", "))}" placeholder="Bengaluru, Remote from India" /></label>
          <label class="field"><span>Lowest pay you will accept (per year, INR)</span><input type="number" id="wizard-pay" min="0" value="${prefs.minimumCompensation?.amount || ""}" placeholder="Optional" /></label>
        </div>
        <div class="row">
          <label class="check"><input type="checkbox" id="wizard-remote" ${prefs.remoteFromIndia !== false ? "checked" : ""} /><span>Open to remote roles</span></label>
          <label class="check"><input type="checkbox" id="wizard-relocation" ${prefs.relocation !== false ? "checked" : ""} /><span>Open to relocation</span></label>
        </div>
      `;
      primaryLabel = "Save and continue";
    } else if (step === 3) {
      body = `
        <p>AI writes match reasons, reads resumes and drafts cover letters. Pick one way to run it.</p>
        <div class="stack-sm">
          <div class="card card-tight">
            <strong>Free on this computer (Ollama)</strong>
            <p class="small muted">No account, no cost. Needs a one-time install of Ollama.</p>
            <div class="btn-row" style="margin-top: 8px">
              <button type="button" class="btn btn-secondary btn-sm" id="wizard-check-ollama">Check Ollama</button>
              <button type="button" class="btn btn-primary btn-sm" id="wizard-use-ollama">Use local AI</button>
            </div>
            <div class="small muted" id="wizard-ollama-status" role="status" style="margin-top: 8px"></div>
          </div>
          <div class="card card-tight">
            <strong>Use my own API key</strong>
            <p class="small muted">Works with Groq (free tier), OpenAI, Gemini and others. Set it up in Settings, AI.</p>
            <button type="button" class="btn btn-secondary btn-sm" id="wizard-open-ai">Open AI settings</button>
          </div>
        </div>
      `;
      primaryLabel = "Continue";
    } else {
      body = `
        <p>One last step. Check alerts on your phone (optional), then run your first search.</p>
        <label class="field">
          <span>Phone alert topic (ntfy app, optional)</span>
          <input type="text" id="wizard-ntfy" value="${escapeHtml(store.data?.settings?.notifications?.ntfyTopic || "")}" placeholder="e.g. northstar-tharun-8f2k" />
          <small>Install the free ntfy app, subscribe to this topic, and alerts show up on your phone.</small>
        </label>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary btn-sm" id="wizard-test-alert">Send a test alert</button>
        </div>
        <div class="small muted" id="wizard-alert-status" role="status"></div>
      `;
      primaryLabel = "Run my first search";
    }

    dialog.innerHTML = `
      <div class="dialog-head">
        <div>
          <div class="eyebrow">Step ${step + 1} of ${STEP_LABELS.length} - ${escapeHtml(STEP_LABELS[step])}</div>
          <h2>Set up Northstar</h2>
        </div>
        <button type="button" class="icon-btn" id="wizard-close" aria-label="Skip setup">
          <svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg>
        </button>
      </div>
      <div class="dialog-body">
        <div class="wizard-progress" aria-hidden="true">${STEP_LABELS.map((_, index) => `<span class="${index <= step ? "done" : ""}"></span>`).join("")}</div>
        <div class="stack">${body}</div>
        <div class="small muted" id="wizard-message" role="status"></div>
      </div>
      <div class="dialog-foot">
        ${step > 0 ? `<button type="button" class="btn btn-ghost" id="wizard-back">Back</button>` : ""}
        <button type="button" class="btn btn-secondary" id="wizard-skip">Skip for now</button>
        <button type="button" class="btn btn-primary" id="${primaryId}">${escapeHtml(primaryLabel)}</button>
      </div>
    `;

    dialog
      .querySelector("#wizard-close")
      .addEventListener("click", () => finish());
    dialog
      .querySelector("#wizard-skip")
      .addEventListener("click", () => finish());
    dialog.querySelector("#wizard-back")?.addEventListener("click", () => {
      state.step = Math.max(0, state.step - 1);
      renderStep();
    });

    if (step === 0) {
      dialog.querySelector("#wizard-upload").addEventListener("click", () =>
        openResumePicker({
          onSaved: (result) => {
            state.savedCount = (result.accepted || []).length;
            state.step = 1;
            renderStep();
          },
        }),
      );
    }
    if (step === 1) {
      dialog
        .querySelector("#wizard-upload-step2")
        ?.addEventListener("click", () =>
          openResumePicker({
            onSaved: (result) => {
              state.savedCount = (result.accepted || []).length;
              renderStep();
            },
          }),
        );
    }
    if (step === 2) {
      dialog
        .querySelector(primaryId ? "#wizard-next" : "#wizard-next")
        .addEventListener("click", async () => {
          const button = dialog.querySelector("#wizard-next");
          button.disabled = true;
          button.innerHTML = `<span class="spinner"></span> Saving...`;
          try {
            const next = structuredClone(store.data.structuredProfile);
            next.preferences ||= {};
            next.preferences.roleFamilies = dialog
              .querySelector("#wizard-roles")
              .value.split(/[,;]+/)
              .map((item) => item.trim())
              .filter(Boolean);
            next.preferences.locations = dialog
              .querySelector("#wizard-locations")
              .value.split(/[,;]+/)
              .map((item) => item.trim())
              .filter(Boolean);
            next.preferences.remoteFromIndia =
              dialog.querySelector("#wizard-remote").checked;
            next.preferences.relocation =
              dialog.querySelector("#wizard-relocation").checked;
            const pay = Number(dialog.querySelector("#wizard-pay").value);
            next.preferences.minimumCompensation =
              Number.isFinite(pay) && pay > 0
                ? { amount: pay, currency: "INR", basis: "annual" }
                : null;
            const { saveProfile } = await import("./store.js");
            await saveProfile(next);
            state.step = 3;
            renderStep();
          } catch (error) {
            dialog.querySelector("#wizard-message").textContent = error.message;
            button.disabled = false;
            button.textContent = "Save and continue";
          }
        });
    }
    if (step === 3) {
      const statusBox = dialog.querySelector("#wizard-ollama-status");
      dialog
        .querySelector("#wizard-check-ollama")
        .addEventListener("click", async (event) => {
          const button = event.currentTarget;
          button.disabled = true;
          statusBox.textContent = "Checking Ollama...";
          try {
            const result = await apiJson("/api/agent/ollama/scan", {
              method: "POST",
              body: "{}",
            });
            if (!result.available) {
              statusBox.textContent = `Ollama is not installed or not running. Install it from ollama.com/download, or use an API key instead.`;
            } else {
              const suggested = result.suggestion || {};
              dialog.dataset.model =
                suggested.recommended || result.models[0] || "";
              statusBox.textContent = result.models.length
                ? `Ollama is ready. Suggested model: ${dialog.dataset.model}. Press Use local AI.`
                : `Ollama is running. Press Use local AI to download ${dialog.dataset.model || "a small model"}.`;
            }
          } catch (error) {
            statusBox.textContent = `Could not check Ollama: ${error.message}`;
          } finally {
            button.disabled = false;
          }
        });
      dialog
        .querySelector("#wizard-use-ollama")
        .addEventListener("click", async (event) => {
          const button = event.currentTarget;
          const model = dialog.dataset.model || "llama3.2:3b";
          button.disabled = true;
          button.innerHTML = `<span class="spinner"></span> Preparing ${escapeHtml(model)}...`;
          statusBox.textContent = `Downloading ${model} if needed. This can take a few minutes...`;
          try {
            await apiJson("/api/agent/ollama/setup", {
              method: "POST",
              body: JSON.stringify({ consent: true, pull: true, model }),
            });
            await saveData((current) => {
              current.settings.aiChoice = "local";
              current.settings.model = model;
              current.settings.localModel = model;
              current.settings.provider = "ollama";
            });
            statusBox.textContent = `Ready. ${model} is set as your local AI.`;
          } catch (error) {
            statusBox.textContent = `Could not set up Ollama: ${error.message}`;
          } finally {
            button.disabled = false;
            button.textContent = "Use local AI";
          }
        });
      dialog.querySelector("#wizard-open-ai").addEventListener("click", () => {
        finish();
        import("./main.js").then((mod) =>
          mod.navigateTo?.("settings", { sub: "ai" }),
        );
      });
    }
    if (step === 4) {
      const statusBox = dialog.querySelector("#wizard-alert-status");
      dialog
        .querySelector("#wizard-test-alert")
        .addEventListener("click", async (event) => {
          const button = event.currentTarget;
          const topicValue = dialog.querySelector("#wizard-ntfy").value.trim();
          button.disabled = true;
          statusBox.innerHTML = `<span class="spinner"></span> Saving and testing...`;
          try {
            await saveData((current) => {
              current.settings.notifications = {
                ...(current.settings.notifications || {}),
                ntfyTopic: topicValue,
                channels: {
                  ntfy: true,
                  telegram: true,
                  slack: true,
                  toast: true,
                  ...((current.settings.notifications || {}).channels || {}),
                },
              };
            });
            const result = await apiJson("/api/notify/test", {
              method: "POST",
              body: "{}",
            });
            const ok = (result.results || [])
              .filter((item) => item.ok)
              .map((item) => item.channel);
            statusBox.textContent = ok.length
              ? `Test sent through: ${ok.join(", ")}.`
              : "Nothing was sent. Check the topic name, or skip alerts for now.";
          } catch (error) {
            statusBox.textContent = `Test failed: ${error.message}`;
          } finally {
            button.disabled = false;
          }
        });
    }

    const primary = dialog.querySelector(`#${primaryId}`);
    if (primary && step !== 2 && step !== 4) {
      primary.addEventListener("click", () => {
        if (step === 0) {
          state.step = 1;
          renderStep();
          return;
        }
        if (step < STEP_LABELS.length - 1) {
          state.step += 1;
          renderStep();
        }
      });
    }
    if (step === 4) {
      primary.addEventListener("click", async () => {
        const message = dialog.querySelector("#wizard-message");
        primary.disabled = true;
        primary.innerHTML = `<span class="spinner"></span> Searching...`;
        message.textContent =
          "Looking at job boards for roles that fit you. This can take up to a minute.";
        try {
          const topicValue = dialog.querySelector("#wizard-ntfy").value.trim();
          if (topicValue)
            await saveData((current) => {
              current.settings.notifications = {
                ...(current.settings.notifications || {}),
                ntfyTopic: topicValue,
              };
            });
          const result = await runSearchScan({ limit: 80, since: 14 });
          await refreshStatus();
          toast(
            result.summary
              ? `Search done. ${result.summary.newJobs || 0} new jobs found.`
              : "Search done.",
          );
          finish({ completed: true });
        } catch (error) {
          message.textContent = `Search failed: ${error.message}. You can try again from Today later.`;
          primary.disabled = false;
          primary.textContent = "Run my first search";
        }
      });
    }
  }

  renderStep();
  if (!dialog.open) dialog.showModal();
}
