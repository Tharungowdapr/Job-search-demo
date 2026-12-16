// Digest approval, Answer Bank and help-request panel (Phases 4-5).
import { apiJson, escapeHtml } from "./api.js";

function ensurePanel() {
  let el = document.getElementById("digest-panel");
  if (el) return el;
  const host =
    document.getElementById("page-overview") ||
    document.getElementById("page-settings") ||
    document.body;
  el = document.createElement("section");
  el.id = "digest-panel";
  el.className = "panel form-panel";
  el.innerHTML = `
    <div class="form-section-heading"><div><h2>Daily digest &amp; approvals</h2>
    <p>Approving a job allows the agent to prepare and submit it only when every required answer is known.</p></div></div>
    <div id="digest-body" class="inline-note">Loading digest…</div>
    <div class="button-row" id="digest-actions"></div>
    <h3>Needs help</h3><div id="needs-help-body" class="inline-note">Loading…</div>
    <h3>Answer Bank</h3><div id="answer-bank-body"></div>
    <div class="preference-grid">
      <label>Question<input id="answer-question" maxlength="500" placeholder="e.g. What is your notice period?" /></label>
      <label>Answer<input id="answer-value" maxlength="4000" /></label>
      <label>Scope<select id="answer-scope"><option value="global">Global</option><option value="company">Company</option><option value="ats">ATS</option></select></label>
    </div>
    <div class="button-row"><button class="button button-outline" id="answer-save" type="button">Save answer</button>
    <button class="button button-outline" id="notify-test" type="button">Send test notification</button></div>
  `;
  host.appendChild(el);
  el.querySelector("#answer-save").addEventListener("click", async () => {
    const question = document.getElementById("answer-question").value;
    const answer = document.getElementById("answer-value").value;
    if (!question.trim() || !answer.trim()) return;
    await apiJson("/api/answer-bank", {
      method: "POST",
      body: JSON.stringify({
        question,
        answer,
        scope: document.getElementById("answer-scope").value,
      }),
    });
    document.getElementById("answer-question").value = "";
    document.getElementById("answer-value").value = "";
    await refreshDigestPanel();
  });
  el.querySelector("#notify-test").addEventListener("click", async () => {
    const result = await apiJson("/api/notify/test", {
      method: "POST",
      body: "{}",
    });
    const ok = result.results.filter((r) => r.ok).map((r) => r.channel);
    alert(
      ok.length
        ? `Sent via: ${ok.join(", ")}`
        : "No channel responded. Check NTFY_TOPIC/Telegram/Slack env values.",
    );
  });
  return el;
}

async function decide(jobIds, decision) {
  await apiJson("/api/jobs/decide", {
    method: "POST",
    body: JSON.stringify({ jobIds, decision }),
  });
  await refreshDigestPanel();
}

export async function refreshDigestPanel() {
  const el = ensurePanel();
  try {
    const { digest } = await apiJson("/api/digest");
    const body = document.getElementById("digest-body");
    const actions = document.getElementById("digest-actions");
    actions.textContent = "";
    if (!digest?.items?.length) {
      body.textContent =
        "No digest yet. Run the agent or wait for the next scheduled run.";
    } else {
      body.innerHTML =
        `<p>Generated ${escapeHtml(new Date(digest.generatedAt).toLocaleString())} · ${digest.items.length} jobs</p>` +
        digest.items
          .map(
            (item) => `
          <article class="application-card">
            <strong>${escapeHtml(item.title || "")} · ${escapeHtml(item.company || "")}</strong>
            <span>${escapeHtml(item.band || "")} · score ${escapeHtml(item.score ?? "")} · ${escapeHtml(item.mode || "manual")}${item.fast ? " · FAST (&lt;48h)" : ""} · eligibility: ${escapeHtml(item.eligibility || "")}</span>
            <small>${escapeHtml((item.fitReasons || []).join(" · ") || "No fit reasons")}</small>
            <button type="button" class="button button-primary" data-approve="${escapeHtml(item.jobId)}">Approve</button>
            <button type="button" class="button button-outline" data-skip="${escapeHtml(item.jobId)}">Skip</button>
          </article>`,
          )
          .join("");
      const approveAll = document.createElement("button");
      approveAll.type = "button";
      approveAll.className = "button button-primary";
      approveAll.textContent = `Approve all (${digest.items.length})`;
      approveAll.addEventListener("click", () =>
        decide(
          digest.items.map((item) => item.jobId),
          "approve",
        ),
      );
      actions.appendChild(approveAll);
      el.querySelectorAll("[data-approve]").forEach((button) =>
        button.addEventListener("click", () =>
          decide([button.dataset.approve], "approve"),
        ),
      );
      el.querySelectorAll("[data-skip]").forEach((button) =>
        button.addEventListener("click", () =>
          decide([button.dataset.skip], "skip"),
        ),
      );
    }
    const help = await apiJson("/api/agent/needs-help");
    const helpBox = document.getElementById("needs-help-body");
    helpBox.innerHTML = help.tasks.length
      ? help.tasks
          .map(
            (
              task,
            ) => `<div class="inline-note warning-note"><strong>${escapeHtml(task.kind)}</strong>: ${escapeHtml(task.last_error || "")}<br>
              Suggested: ${escapeHtml(task.suggested?.answer || "none")}<br>
              <input data-help-answer="${escapeHtml(task.id)}" placeholder="Your answer" />
              <button type="button" class="button button-outline" data-help-save="${escapeHtml(task.id)}">Answer &amp; resume</button></div>`,
          )
          .join("")
      : "Nothing needs your help.";
    helpBox.querySelectorAll("[data-help-save]").forEach((button) =>
      button.addEventListener("click", async () => {
        const id = button.dataset.helpSave;
        const input = helpBox.querySelector(`[data-help-answer="${id}"]`);
        const task = help.tasks.find((item) => item.id === id);
        if (input.value.trim() && task)
          await apiJson("/api/answer-bank", {
            method: "POST",
            body: JSON.stringify({
              question: task.last_error || "Needs help",
              answer: input.value.trim(),
            }),
          });
        await apiJson(`/api/agent/tasks/${id}/resume`, {
          method: "POST",
          body: JSON.stringify({ answer: input.value.trim() }),
        });
        await refreshDigestPanel();
      }),
    );
    const bank = await apiJson("/api/answer-bank");
    const bankBox = document.getElementById("answer-bank-body");
    bankBox.innerHTML = bank.answers.length
      ? bank.answers
          .map(
            (entry) =>
              `<div class="inline-note"><strong>${escapeHtml(entry.label)}</strong> → ${escapeHtml(entry.answer)} <small>(${escapeHtml(entry.scope)}${entry.scope !== "global" ? `: ${escapeHtml(entry.company || entry.ats || "")}` : ""})</small></div>`,
          )
          .join("")
      : "No saved answers yet.";
  } catch (error) {
    const body = document.getElementById("digest-body");
    if (body) body.textContent = `Digest unavailable: ${error.message}`;
  }
}

if (typeof document !== "undefined") {
  const boot = () => {
    refreshDigestPanel();
    setInterval(refreshDigestPanel, 30_000);
  };
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", boot);
  else boot();
}
