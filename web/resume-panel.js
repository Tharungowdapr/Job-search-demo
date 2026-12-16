// Resume library summary cards: family, last used, win rate, version tree (Phase 6).
import { apiJson, escapeHtml } from "./api.js";

function ensurePanel() {
  let el = document.getElementById("resume-library-panel");
  if (el) return el;
  const host =
    document.getElementById("page-profile") ||
    document.getElementById("page-overview") ||
    document.body;
  el = document.createElement("section");
  el.id = "resume-library-panel";
  el.className = "panel form-panel";
  el.innerHTML = `
    <div class="form-section-heading"><div><h2>Resume library</h2>
    <p>Multiple resumes by role family. Tailored variants reuse only confirmed profile facts.</p></div></div>
    <div id="resume-library-body" class="inline-note">Loading resumes…</div>
  `;
  host.appendChild(el);
  return el;
}

export async function refreshResumeLibrary() {
  const el = ensurePanel();
  const body = el.querySelector("#resume-library-body");
  try {
    const [{ resumes }, { data }] = await Promise.all([
      apiJson("/api/resumes"),
      apiJson("/api/data"),
    ]);
    if (!resumes?.length) {
      body.textContent = "No resumes uploaded yet.";
      return;
    }
    const applications = data?.applications || [];
    const variants = data?.resumeVariants || [];
    body.innerHTML = resumes
      .map((resume) => {
        const used = applications.filter((app) => app.resumeId === resume.id);
        const replies = used.filter((app) =>
          ["tracking", "interview"].includes(app.state),
        ).length;
        const winRate = used.length
          ? `${Math.round((replies / used.length) * 100)}%`
          : "—";
        const family = resume.roleFamily || "unclassified";
        const variantCount = variants.filter(
          (variant) => variant.parentResumeId === resume.id,
        ).length;
        return `<article class="application-card">
          <strong>${escapeHtml(resume.name || resume.originalName || resume.id)}</strong>
          <span>Family: ${escapeHtml(family)} · Last used: ${escapeHtml(
            used.length
              ? new Date(
                  used.at(-1).updatedAt || used.at(-1).createdAt,
                ).toLocaleDateString()
              : "never",
          )} · Win rate: ${escapeHtml(winRate)} · Variants: ${variantCount}</span>
        </article>`;
      })
      .join("");
  } catch (error) {
    body.textContent = `Resume library unavailable: ${error.message}`;
  }
}

if (typeof document !== "undefined") {
  const boot = () => refreshResumeLibrary();
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", boot);
  else boot();
}
