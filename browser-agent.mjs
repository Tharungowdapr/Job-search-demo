import { randomUUID, createHmac } from "node:crypto";
import { chromium } from "playwright";

const sessions = new Map();
const ATS_HOSTS = Object.freeze({
  greenhouse: new Set([
    "boards.greenhouse.io",
    "job-boards.greenhouse.io",
    "boards.eu.greenhouse.io",
  ]),
  lever: new Set(["jobs.lever.co", "jobs.eu.lever.co"]),
  ashby: new Set(["jobs.ashbyhq.com"]),
});

export function supportedPosting(urlValue) {
  let url;
  try {
    url = new URL(urlValue);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const ats = Object.entries(ATS_HOSTS).find(([, hosts]) =>
    hosts.has(url.hostname),
  )?.[0];
  if (!ats) return null;
  const validPath =
    ats === "greenhouse"
      ? /\/jobs\/\d+(?:\?|$)/i.test(url.pathname + url.search)
      : ats === "ashby"
        ? /^\/[^/]+\/[0-9a-f-]{36}(?:\/application)?\/?$/i.test(url.pathname)
        : /^\/[^/]+\/[^/?#]+/.test(url.pathname);
  return validPath ? { ats, url: url.href } : null;
}

function normalize(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function profileValue(field, profile) {
  const label = normalize(
    `${field.label} ${field.name} ${field.placeholder} ${field.autocomplete}`,
  );
  const inputType = String(field.type || "").toLowerCase();
  if (inputType === "email" || /\b(email|e mail)\b/.test(label))
    return { key: "email", value: profile.email };
  if (inputType === "tel" || /\b(phone|mobile|telephone)\b/.test(label))
    return { key: "phone", value: profile.phone };
  if (/linkedin/.test(label))
    return { key: "linkedin", value: profile.linkedin };
  if (/github/.test(label)) return { key: "github", value: profile.github };
  if (/\b(portfolio|personal website|website url)\b/.test(label))
    return { key: "portfolio", value: profile.portfolio };
  if (
    /\b(full name|legal name|your name|name)\b/.test(label) &&
    !/first|last|preferred/.test(label)
  )
    return { key: "fullname", value: profile.fullname };
  if (/\b(first name|given name)\b/.test(label))
    return { key: "firstname", value: profile.firstname };
  if (/\b(last name|surname|family name)\b/.test(label)) {
    const name = String(profile.fullname || "")
      .trim()
      .split(/\s+/);
    return {
      key: "fullname",
      value: name.length > 1 ? name.slice(1).join(" ") : "",
    };
  }
  if (/\b(city|current location)\b/.test(label))
    return { key: "city", value: profile.city };
  if (/\b(country|country of residence)\b/.test(label))
    return { key: "country", value: profile.country };
  if (
    /\b(degree|education level|program of study|field of study)\b/.test(label)
  )
    return { key: "degree", value: profile.degree };
  if (/\b(college|university|school|institution)\b/.test(label))
    return { key: "college", value: profile.college };
  if (
    /\b(graduation year|year of graduation|expected graduation)\b/.test(label)
  )
    return { key: "grad", value: profile.grad };
  if (/\b(cgpa|gpa)\b/.test(label)) return { key: "cgpa", value: profile.cgpa };
  return null;
}

async function launchBrowser() {
  const errors = [];
  for (const channel of ["chrome", "msedge"]) {
    try {
      return await chromium.launch({ channel, headless: false });
    } catch (error) {
      errors.push(error.message);
    }
  }
  throw new Error(
    `Could not open installed Chrome or Edge. ${errors.at(-1) || ""}`.trim(),
  );
}

async function readControls(page, fingerprintKey) {
  const controls = [];
  const frames = page.frames();
  for (let frameIndex = 0; frameIndex < frames.length; frameIndex += 1) {
    const frame = frames[frameIndex];
    try {
      const entries = await frame
        .locator(
          'input:not([type="hidden"]), textarea, select, [contenteditable="true"]',
        )
        .evaluateAll((elements) =>
          elements.map((el, index) => {
            el.setAttribute("data-northstar-field", String(index));
            const labels = [...(el.labels || [])]
              .map((x) => x.innerText)
              .join(" ");
            const group =
              el.closest("fieldset")?.querySelector("legend")?.innerText || "";
            const style = getComputedStyle(el);
            const visible = !!(
              el.getClientRects().length &&
              style.visibility !== "hidden" &&
              style.display !== "none"
            );
            const combobox =
              el.getAttribute("role") === "combobox" ||
              /select__input/.test(el.className || "");
            const container = combobox
              ? el.closest(
                  ".select-shell, .select__container, .select-container, [class*='select__container']",
                )
              : null;
            const selectedValue = combobox
              ? (
                  container?.querySelector(
                    ".select__single-value, .select__multi-value__label",
                  )?.textContent || ""
                ).trim()
              : "";
            return {
              index,
              tag: el.tagName.toLowerCase(),
              combobox,
              selectedValue,
              type: (
                el.type ||
                (el.isContentEditable ? "contenteditable" : el.tagName)
              ).toLowerCase(),
              name: el.name || "",
              id: el.id || "",
              label: (labels || group || "").trim().slice(0, 180),
              group: group.trim().slice(0, 160),
              placeholder: el.placeholder || "",
              autocomplete: el.autocomplete || "",
              required:
                !!el.required || el.getAttribute("aria-required") === "true",
              sensitive:
                /password|social security|\bssn\b|national id|tax id|passport|bank account|account number|date of birth|\bdob\b/i.test(
                  `${labels} ${group} ${el.name || ""} ${el.id || ""} ${el.autocomplete || ""}`,
                ),
                              value:
                combobox
                  ? selectedValue || el.value || ""
                  : el.type === "file"
                    ? el.files?.[0]?.name || ""
                    : el.type === "checkbox" || el.type === "radio"
                      ? el.checked
                        ? "checked"
                        : ""
                      : el.isContentEditable
                        ? el.innerText
                        : el.value || "",
              optionValue: el.type === "radio" ? el.value : "",
              options:
                el.tagName === "SELECT"
                  ? [...el.options].map((o) => ({
                      label: o.label,
                      value: o.value,
                    }))
                  : [],
              disabled: !!el.disabled,
              readOnly: !!el.readOnly,
              visible,
            };
          }),
        );
      controls.push(
        ...entries
          .filter((item) => item.visible)
          .map((item) => {
            if (!item.sensitive) return { ...item, frameIndex };
            const password = item.type === "password";
            return {
              ...item,
              value: password
                ? ""
                : item.value
                  ? "[value entered in browser]"
                  : "",
              valueDigest:
                password || !item.value
                  ? ""
                  : createHmac("sha256", fingerprintKey)
                      .update(item.value)
                      .digest("hex"),
              frameIndex,
            };
          }),
      );
    } catch {
      /* Cross-origin or detached frames are left for the user to inspect. */
    }
  }
  return { controls, frames };
}

function detectHumanBarriers(page, controls) {
  const barriers = [];
  if (
    page
      .frames()
      .some((frame) => /recaptcha|hcaptcha|turnstile/i.test(frame.url()))
  )
    barriers.push({
      id: "captcha",
      type: "captcha",
      label: "CAPTCHA or anti-bot verification detected",
    });
  if (controls.some((field) => field.type === "password"))
    barriers.push({
      id: "password-field",
      type: "account_step",
      label:
        "Password or account setup must be handled directly in the browser",
    });
  if (
    controls.some((field) =>
      /one-time-code|captcha|security code/i.test(
        `${field.type} ${field.label} ${field.name}`,
      ),
    )
  )
    barriers.push({
      id: "one-time-code",
      type: "mfa",
      label: "Human verification field detected",
    });
  if (
    /verify that you are human|complete the captcha|security verification required|enter the code we sent/i.test(
      page.url(),
    )
  )
    barriers.push({
      id: "verification-page",
      type: "verification",
      label: "Human verification page detected",
    });
  return barriers;
}

async function openApplyForm(page) {
  const current = await page
    .locator("form")
    .count()
    .catch(() => 0);
  const existing = await page
    .locator(
      'input:not([type="hidden"]), textarea, select, [contenteditable="true"]',
    )
    .count()
    .catch(() => 0);
  if (current && existing) return;
  const actions = page.getByRole("link", {
    name: /^apply(?: now| for (?:this|the) (?:job|position|role))?$/i,
  });
  const buttons = page.getByRole("button", {
    name: /^apply(?: now| for (?:this|the) (?:job|position|role))?$/i,
  });
  if (await actions.count().catch(() => 0))
    await actions.first().click({ timeout: 4000 });
  else if (await buttons.count().catch(() => 0))
    await buttons.first().click({ timeout: 4000 });
  await page.waitForTimeout(1200);
}

/** Opens a supported employer page in a visible local browser and fills recognized fields only. */
export async function prepareApplicationForm({ job, profile, resume }) {
  const supported = supportedPosting(job?.url);
  if (!supported)
    throw new Error(
      "This posting is not on a supported Greenhouse or Lever public job page.",
    );
  const browser = await launchBrowser();
  const context = await browser.newContext({ acceptDownloads: false });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const sessionId = randomUUID();
  sessions.set(sessionId, {
    browser,
    context,
    page,
    ats: supported.ats,
    resume,
    fingerprintKey: randomUUID(),
  });
  try {
    await page.goto(supported.url, {
      waitUntil: "domcontentloaded",
      timeout: 45_000,
    });
    await page.waitForTimeout(900);
    await openApplyForm(page);
    return await fillRecognizedFields(sessionId, profile);
  } catch (error) {
    await closeApplicationBrowser(sessionId);
    throw new Error(
      `Could not prepare this application page: ${error.message}`,
    );
  }
}

async function fillRecognizedFields(sessionId, profile, allowFill = true) {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("The browser session is no longer available.");
  const { page, resume, fingerprintKey } = session;
  const { controls, frames } = await readControls(page, fingerprintKey);
  const barriers = detectHumanBarriers(page, controls);
  const isRiskyField = (item) =>
    item.combobox ||
    /location|city/i.test(`${item.label || ""} ${item.name || ""} ${item.id || ""}`);
  const orderedControls = [...controls].sort(
    (a, b) => Number(isRiskyField(a)) - Number(isRiskyField(b)),
  );
  const fields = [];
  let filledCount = 0;
  for (const field of orderedControls) {
    const frame = frames[field.frameIndex];
    const locator = field.id
      ? frame.locator(`#${field.id}`)
      : field.name
        ? frame.locator(`[name="${field.name}"]`)
        : frame.locator(`[data-northstar-field="${field.index}"]`);
    let source = "";
    let value = "";
    if (
      field.type === "file" &&
      field.value &&
      resume?.originalName === field.value
    )
      source = "Selected resume";
    else if (
      allowFill &&
      !field.disabled &&
      !field.readOnly &&
      field.type === "file" &&
      !field.value &&
      resume &&
      /resume|curriculum vitae|\bcv\b/i.test(
        `${field.label} ${field.name} ${field.id}`,
      )
    ) {
      await locator.setInputFiles({
        name: resume.originalName,
        mimeType: resume.mediaType,
        buffer: resume.bytes,
      });
      source = "Selected resume";
      value = resume.originalName;
      filledCount += 1;
    } else if (
      allowFill &&
      !field.disabled &&
      !field.readOnly &&
      field.type === "checkbox" &&
      !field.value
    ) {
      const label = `${field.label} ${field.name} ${field.group}`.toLowerCase();
      if (/agree|consent|terms|privacy|authorize|confirm|acknowledge/.test(label)) {
        await locator.check().catch(() => {});
        source = "standard-consent";
        value = "checked";
        filledCount += 1;
      }
    } else if (
      allowFill &&
      field.combobox &&
      !field.disabled &&
      !field.readOnly &&
      !field.value
    ) {
      const mapped = profileValue(field, profile);
      if (mapped?.value) {
        const fact = profile.factProvenance?.[mapped.key];
        if (!(fact && !fact.confirmedAt)) {
          await locator.click().catch(() => {});
          await locator.fill(String(mapped.value)).catch(() => {});
          await page.waitForTimeout(800);
          const option = frame
            .locator(".select__option")
            .filter({ hasText: String(mapped.value) })
            .first();
          if (await option.count().catch(() => 0)) {
            await option.click({ force: true }).catch(() => {});
            await page.waitForTimeout(400);
            source = fact
              ? `Confirmed resume fact: ${mapped.key}`
              : `User-confirmed profile: ${mapped.key}`;
            value = String(mapped.value);
            filledCount += 1;
          }
          await locator.evaluate((el, val) => {
            let node = el;
            for (let i = 0; i < 10 && node; i += 1) {
              node = node.parentElement;
              const hidden = node?.querySelector(
                "input.remix-css-1a0ro4n-requiredInput",
              );
              if (hidden) {
                hidden.value = val;
                hidden.dispatchEvent(new Event("input", { bubbles: true }));
                hidden.dispatchEvent(new Event("change", { bubbles: true }));
                return;
              }
            }
          }, value || String(mapped.value));
        }
      }
    } else if (
      allowFill &&
      !field.sensitive &&
      !field.disabled &&
      !field.readOnly &&
      /location|city/i.test(`${field.label} ${field.name} ${field.id}`) &&
      !field.value
    ) {
      const mapped = profileValue(field, profile);
      if (mapped?.value) {
        const fact = profile.factProvenance?.[mapped.key];
        if (!(fact && !fact.confirmedAt)) {
          await locator.click().catch(() => {});
          await locator.fill(String(mapped.value)).catch(() => {});
          await page.waitForTimeout(1200);
          const option = frame.locator("[role='option']").first();
          if (await option.count().catch(() => 0)) {
            await option.click({ force: true }).catch(() => {});
            await page.waitForTimeout(400);
            source = fact
              ? `Confirmed resume fact: ${mapped.key}`
              : `User-confirmed profile: ${mapped.key}`;
            value = String(mapped.value);
            filledCount += 1;
          }
          await locator.evaluate((el, val) => {
            let node = el;
            for (let i = 0; i < 10 && node; i += 1) {
              node = node.parentElement;
              const hidden = node?.querySelector(
                "input.remix-css-1a0ro4n-requiredInput",
              );
              if (hidden) {
                hidden.value = val;
                hidden.dispatchEvent(new Event("input", { bubbles: true }));
                hidden.dispatchEvent(new Event("change", { bubbles: true }));
                return;
              }
            }
          }, value || String(mapped.value));
        }
      }
    } else if (
      allowFill &&
      !field.sensitive &&
      !field.disabled &&
      !field.readOnly &&
      field.type !== "file" &&
      field.type !== "checkbox" &&
      field.type !== "radio" &&
      !field.value &&
      !field.combobox &&
      !/location|city/i.test(`${field.label} ${field.name} ${field.id}`)
    ) {
      const mapped = profileValue(field, profile);
      if (mapped?.value) {
        const fact = profile.factProvenance?.[mapped.key];
        if (fact && !fact.confirmedAt) continue;
        if (field.tag === "select") {
          const option = field.options.find(
            (item) => normalize(item.label) === normalize(mapped.value),
          );
          if (option) await locator.selectOption(option.value);
          else continue;
        } else await locator.fill(String(mapped.value));
        source = fact
          ? `Confirmed resume fact: ${mapped.key}`
          : `User-confirmed profile: ${mapped.key}`;
        value = String(mapped.value);
        filledCount += 1;
      }
    } else if (
      !allowFill &&
      !field.sensitive &&
      field.value &&
      !["file", "checkbox", "radio"].includes(field.type)
    ) {
      const mapped = profileValue(field, profile);
      if (mapped?.value && String(mapped.value) === field.value) {
        const fact = profile.factProvenance?.[mapped.key];
        source = fact
          ? `Confirmed resume fact: ${mapped.key}`
          : `User-confirmed profile: ${mapped.key}`;
      }
    }
    const displayedValue = value || field.value;
    fields.push({
      label: field.label || field.name || field.id || `Unlabeled ${field.type}`,
      group: field.group,
      name: field.name,
      type: field.type,
      tag: field.tag,
      required: field.required,
      value: displayedValue,
      valueDigest: field.valueDigest || "",
      sensitive: field.sensitive,
      optionValue: field.optionValue,
      options: field.options,
      source,
      status: source
        ? "filled"
        : field.required && !displayedValue
          ? "needs answer"
          : "review",
      frameIndex: field.frameIndex,
      index: field.index,
    });
  }
  const unresolvedRequired = fields
    .filter((field) => field.required && field.type !== "radio" && !field.value)
    .map((field) => field.label);
  const radioGroups = new Map();
  for (const field of fields.filter(
    (item) => item.type === "radio" && item.required,
  )) {
    const key = `${field.frameIndex}:${field.name || field.group || field.label}`;
    radioGroups.set(key, [...(radioGroups.get(key) || []), field]);
  }
  for (const group of radioGroups.values())
    if (!group.some((field) => field.value === "checked"))
      unresolvedRequired.push(group[0].group || group[0].label);
  const barriersWithId = barriers;
  const title = await page.title().catch(() => "Application form");
  const formDetected = controls.length > 0;
  return {
    sessionId,
    ats: session.ats,
    pageUrl: page.url(),
    title,
    fields,
    filledCount,
    unresolvedRequired,
    humanBarriers: barriersWithId,
    formDetected,
    message: barriersWithId.length
      ? "Paused for a human verification step. Nothing was submitted."
      : !formDetected
        ? "No supported form fields were detected. Review the open page manually."
        : "Recognized fields were filled. Review the open browser page; nothing was submitted.",
  };
}

export async function refreshApplicationForm(sessionId, profile) {
  return fillRecognizedFields(sessionId, profile, false);
}

export async function updateApplicationForm(
  sessionId,
  profile,
  proposedFields,
) {
  const session = sessions.get(sessionId);
  if (!session)
    throw new Error(
      "The browser session is closed. Reopen the application form first.",
    );
  if (!Array.isArray(proposedFields) || proposedFields.length > 200)
    throw new TypeError("Application answers have an invalid shape.");
  const { controls, frames } = await readControls(
    session.page,
    session.fingerprintKey,
  );
  for (const proposed of proposedFields) {
    if (
      !Number.isInteger(proposed.frameIndex) ||
      !Number.isInteger(proposed.index)
    )
      throw new TypeError("Application field reference is invalid.");
    const live = controls.find(
      (field) =>
        field.frameIndex === proposed.frameIndex &&
        field.index === proposed.index,
    );
    if (
      !live ||
      live.type !== proposed.type ||
      (live.label || live.name || live.id || "") !== proposed.label
    )
      throw new Error(
        "The application form changed since the last review. Refresh it before saving answers.",
      );
    if (
      ["file", "radio", "hidden"].includes(live.type) ||
      live.sensitive ||
      live.disabled ||
      live.readOnly
    )
      continue;
    const value = String(proposed.value ?? "").slice(0, 10_000);
    const locator = frames[live.frameIndex].locator(
      `[data-northstar-field="${live.index}"]`,
    );
    if (live.type === "checkbox") {
      if (value === "checked") await locator.check();
      else await locator.uncheck();
    } else     if (live.combobox) {
      if (!value) return;
      await locator.click();
      await locator.fill(value);
      await session.page.waitForTimeout(700);
      const frame = frames[live.frameIndex];
      const option = frame
        .locator(".select__option")
        .filter({ hasText: value })
        .first();
      if (await option.count()) await option.click({ force: true });
      else await session.page.keyboard.press("Enter");
      await session.page.waitForTimeout(400);
      await locator.evaluate((el, val) => {
        let node = el;
        for (let i = 0; i < 10 && node; i += 1) {
          node = node.parentElement;
          const hidden = node?.querySelector(
            "input.remix-css-1a0ro4n-requiredInput",
          );
          if (hidden) {
            hidden.value = val;
            hidden.dispatchEvent(new Event("input", { bubbles: true }));
            hidden.dispatchEvent(new Event("change", { bubbles: true }));
            return;
          }
        }
      }, value);
    } else if (
      /location|city/i.test(
        `${live.label || ""} ${live.name || ""} ${live.id || ""}`,
      )
    ) {
      await locator.click();
      await locator.fill(value);
      await session.page.waitForTimeout(1200);
      const frame = frames[live.frameIndex];
      const option = frame.locator("[role='option']").first();
      if (await option.count()) await option.click({ force: true });
      await session.page.waitForTimeout(400);
      await locator.evaluate((el, val) => {
        let node = el;
        for (let i = 0; i < 10 && node; i += 1) {
          node = node.parentElement;
          const hidden = node?.querySelector(
            "input.remix-css-1a0ro4n-requiredInput",
          );
          if (hidden) {
            hidden.value = val;
            hidden.dispatchEvent(new Event("input", { bubbles: true }));
            hidden.dispatchEvent(new Event("change", { bubbles: true }));
            return;
          }
        }
      }, value);
    } else if (live.tag === "select") {
      const option = live.options.find((item) => item.value === value);
      if (value && !option)
        throw new Error(
          `The selected option is no longer available for “${live.label || live.name}”.`,
        );
      if (value) await locator.selectOption(value);
      else await locator.selectOption("");
    } else {
      await locator.fill(value);
    }
  }
  return fillRecognizedFields(sessionId, profile, false);
}

export async function submitApplicationForm(sessionId) {
  const session = sessions.get(sessionId);
  if (!session)
    throw new Error(
      "The browser session is closed. Reopen the application form before submitting.",
    );
  if (session.submitting)
    throw new Error("A submission is already in progress for this session.");
  session.submitting = true;
  try {
  const { page, ats } = session;
  const currentUrl = new URL(page.url());
  if (
    currentUrl.protocol !== "https:" ||
    !ATS_HOSTS[ats]?.has(currentUrl.hostname)
  )
    throw new Error(
      "The browser is no longer on the supported employer application site.",
    );
  const { controls } = await readControls(page, session.fingerprintKey);
  const barriers = detectHumanBarriers(page, controls);
  if (barriers.length)
    throw new Error(
      `Submission paused for human verification: ${barriers.map((item) => item.label).join(", ")}`,
    );
  const snapshot = await fillRecognizedFields(sessionId, {}, false);
  if (snapshot.unresolvedRequired.length)
    throw new Error(
      `Required answers are still missing: ${snapshot.unresolvedRequired.join(", ")}`,
    );
  // Sync hidden validation inputs for custom selects that were chosen manually.
  await page
    .evaluate(() => {
      const hiddens = [
        ...document.querySelectorAll("input.remix-css-1a0ro4n-requiredInput"),
      ];
      for (const hidden of hiddens) {
        if (hidden.value) continue;
        let node = hidden.parentElement;
        for (let i = 0; i < 12 && node; i += 1) {
          const single = node.querySelector(
            ".select__single-value, .select__multi-value__label",
          );
          if (single && single.textContent.trim()) {
            hidden.value = single.textContent.trim();
            hidden.dispatchEvent(new Event("input", { bubbles: true }));
            hidden.dispatchEvent(new Event("change", { bubbles: true }));
            break;
          }
          const combo = node.querySelector(
            'input[role="combobox"], input[id*="location"]',
          );
          if (combo && String(combo.value || "").trim()) {
            hidden.value = String(combo.value).trim();
            hidden.dispatchEvent(new Event("input", { bubbles: true }));
            hidden.dispatchEvent(new Event("change", { bubbles: true }));
            break;
          }
          node = node.parentElement;
        }
      }
    })
    .catch(() => {});
  const invalidNativeFields = (
    await Promise.all(
      page
        .frames()
        .map((frame) =>
          frame
            .evaluate(() =>
              [...document.forms].flatMap((form) =>
                [...form.elements]
                  .filter(
                    (element) =>
                      !element.disabled &&
                      typeof element.checkValidity === "function" &&
                      !element.checkValidity(),
                  )
                  .map(
                    (element) =>
                      element.labels?.[0]?.innerText ||
                      element.name ||
                      element.id ||
                      "A required form field",
                  ),
              ),
            )
            .catch(() => []),
        ),
    )
  ).flat();
  if (invalidNativeFields.length)
    throw new Error(
      `The browser form still reports invalid or missing fields: ${[...new Set(invalidNativeFields)].slice(0, 8).join(", ")}`,
    );

  const candidates = [];
  for (const frame of page.frames()) {
    const button = frame.getByRole("button", { name: /^submit application$/i });
    if (await button.count().catch(() => 0)) candidates.push(button.first());
    const input = frame.locator('input[type="submit"]');
    const count = await input.count().catch(() => 0);
    for (let index = 0; index < count; index += 1) {
      if (
        /^submit application$/i.test(
          (await input.nth(index).getAttribute("value")) || "",
        )
      )
        candidates.push(input.nth(index));
    }
  }
  if (candidates.length !== 1)
    throw new Error(
      "Could not identify one unambiguous “Submit application” control. Review and submit manually in the open browser.",
    );
  let clickAttempted = false;
  try {
    clickAttempted = true;
    await candidates[0].click();
    await page.waitForTimeout(1800);
    const body = (
      await Promise.all(
        page.frames().map((frame) =>
          frame
            .locator("body")
            .innerText()
            .catch(() => ""),
        ),
      )
    ).join("\n");
    const successPhrase =
      /thank you for applying|application (?:was )?(?:submitted|received)|successfully applied|we have received your application|your application has been submitted/i.test(
        body,
      );
    const successUrl = page.frames().some((frame) => {
      try {
        return /\/(?:confirmation|success|thank-you)(?:[/?#]|$)/i.test(
          new URL(frame.url()).pathname,
        );
      } catch {
        return false;
      }
    });
    return {
      observedSuccess: successPhrase || successUrl,
      evidence: {
        source: "visible ATS confirmation",
        url: page.url(),
        title: await page.title().catch(() => ""),
        observedAt: new Date().toISOString(),
        confirmationText: successPhrase
          ? body.match(
              /.{0,100}(?:thank you for applying|application (?:was )?(?:submitted|received)|successfully applied|we have received your application|your application has been submitted).{0,100}/i,
            )?.[0] || ""
          : "",
      },
    };
  } catch (error) {
    error.submissionMayHaveOccurred = clickAttempted;
    throw error;
  }
  } finally {
    session.submitting = false;
  }
}

export function hasApplicationSession(sessionId) {
  return sessions.has(sessionId);
}

export async function closeApplicationBrowser(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return false;
  sessions.delete(sessionId);
  await session.browser.close().catch(() => {});
  return true;
}
