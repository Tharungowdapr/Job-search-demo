import { apiJson, downloadText, escapeHtml } from "../api.js";
import { saveData, saveProfile, setPaused, store } from "../store.js";
import { toast } from "../toast.js";
import { listText, toCsv } from "../components/format.js";
import { refreshStatus } from "../store.js";
import { SUBS, view, EMPLOYMENT_TYPES, PROVIDER_LABELS, FREE_POOL, yearsLabelText } from "./settings-shared.js";

function renderGeneral(body, ctx) {
  const s = store.data.settings;
  const paused = Boolean(store.data.settings.paused || store.status?.paused);
  body.innerHTML = `
    <form class="card stack" id="settings-general-form">
      <div class="card-head">
        <div>
          <h2>Daily search</h2>
          <p class="muted small">When Northstar looks for new jobs and prepares your list.</p>
        </div>
        <button type="button" class="btn ${paused ? "btn-primary" : "btn-secondary"}" id="settings-pause">${paused ? "Resume" : "Pause everything"}</button>
      </div>
      <label class="check">
        <input type="checkbox" id="settings-schedule-enabled" ${s.scheduleEnabled ? "checked" : ""} />
        <span>Search twice on each scheduled day</span>
      </label>
      <div class="form-grid">
        <label class="field"><span>First search</span><input required type="time" id="settings-time" value="${escapeHtml(s.time || "08:00")}" /></label>
        <label class="field"><span>Second search</span><input required type="time" id="settings-second-time" value="${escapeHtml(s.secondTime || "18:00")}" /></label>
        <label class="field"><span>How often</span>
          <select id="settings-frequency">
            ${[
              ["daily", "Every day"],
              ["weekdays", "Weekdays only"],
              ["weekly", "Once a week (Monday)"],
            ]
              .map(
                ([value, label]) =>
                  `<option value="${value}" ${s.frequency === value ? "selected" : ""}>${label}</option>`,
              )
              .join("")}
          </select>
        </label>
        <label class="field"><span>Your time zone</span><input type="text" id="settings-timezone" value="${escapeHtml(s.timezone || "Asia/Kolkata")}" placeholder="Asia/Kolkata" /></label>
        <label class="field"><span>Jobs to review per day</span><input type="number" id="settings-limit" min="1" max="500" value="${escapeHtml(s.limit || 100)}" /></label>
      </div>

      <div class="btn-row">
        <button type="submit" class="btn btn-primary">Save</button>
      </div>
      <p class="small muted">A paused app does nothing until you press Resume. Pause also stops every background step.</p>
    </form>
    <section class="card stack" id="autostart-card">
      <div class="card-head">
        <div>
          <h2>Start Northstar when I sign in to Windows</h2>
          <p class="muted small">Keeps the app running in the background.</p>
        </div>
        <span class="badge" id="autostart-badge">Checking...</span>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-secondary btn-sm" id="autostart-enable">Turn on</button>
        <button type="button" class="btn btn-danger btn-sm" id="autostart-disable">Turn off</button>
        <button type="button" class="btn btn-secondary btn-sm" id="autostart-repair" hidden>Repair</button>
      </div>
      <p class="small muted" id="autostart-note"></p>
    </section>
  `;
  const autostartBadge = body.querySelector("#autostart-badge");
  const autostartNote = body.querySelector("#autostart-note");
  const autostartRepair = body.querySelector("#autostart-repair");
  const refreshAutostart = async () => {
    try {
      const s = await apiJson("/api/autostart/status");
      autostartBadge.textContent =
        s.status === "enabled"
          ? "On"
          : s.status === "needs_repair"
            ? "Needs repair"
            : s.supported
              ? "Off"
              : "Not supported";
      autostartRepair.hidden = s.status !== "needs_repair";
      autostartNote.textContent = s.needsRepair
        ? "The task points to an old folder or Node path. Press Repair."
        : s.message || "";
    } catch {
      autostartBadge.textContent = "Unknown";
    }
  };
  refreshAutostart();
  body
    .querySelector("#autostart-enable")
    ?.addEventListener("click", async () => {
      const r = await apiJson("/api/autostart/enable", {
        method: "POST",
        body: "{}",
      });
      toast(
        r.ok ? "Autostart turned on" : r.error || "Could not turn on autostart",
        { error: !r.ok },
      );
      refreshAutostart();
    });
  body
    .querySelector("#autostart-disable")
    ?.addEventListener("click", async () => {
      const r = await apiJson("/api/autostart/disable", {
        method: "POST",
        body: "{}",
      });
      toast(
        r.ok
          ? "Autostart turned off"
          : r.error || "Could not turn off autostart",
        { error: !r.ok },
      );
      refreshAutostart();
    });
  body
    .querySelector("#autostart-repair")
    ?.addEventListener("click", async () => {
      const r = await apiJson("/api/autostart/repair", {
        method: "POST",
        body: "{}",
      });
      toast(r.ok ? "Autostart repaired" : r.error || "Repair failed", {
        error: !r.ok,
      });
      refreshAutostart();
    });
  body
    .querySelector("#settings-pause")
    .addEventListener("click", async (event) => {
      event.currentTarget.disabled = true;
      try {
        await setPaused(!paused);
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
        event.currentTarget.disabled = false;
      }
    });
  body
    .querySelector("#settings-general-form")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const payload = {
        scheduleEnabled: body.querySelector("#settings-schedule-enabled")
          .checked,
        time: body.querySelector("#settings-time").value || "08:00",
        secondTime: body.querySelector("#settings-second-time").value,
        frequency: body.querySelector("#settings-frequency").value,
        timezone:
          body.querySelector("#settings-timezone").value.trim() ||
          "Asia/Kolkata",
        limit: Math.max(
          1,
          Number(body.querySelector("#settings-limit").value) || 100,
        ),
      };
      try {
        if (payload.secondTime <= payload.time)
          throw new Error("Choose a second search later than the first.");
        new Intl.DateTimeFormat("en", { timeZone: payload.timezone });
        await saveData(
          (current) => {
            Object.assign(current.settings, payload);
          },
          { message: "Settings saved" },
        );
        await refreshStatus();
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
}

export { renderGeneral };
