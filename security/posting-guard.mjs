/**
 * posting-guard.mjs — integrity gate for fetched job postings.
 *
 * Ported (MIT) and adapted for Northstar from:
 *   - career-ops `posting-guard.mjs`
 *     Copyright (c) 2026 Santiago Fernández de Valderrama (MIT)
 *   - ai-job-search `tools/posting_guard.py`
 *     Copyright (c) 2026 Mads Lorentzen and ai-job-search contributors (MIT)
 * See NOTICE.md and docs/ATTRIBUTION.md for the file mapping.
 *
 * Postings are untrusted third-party text. This module removes hidden content,
 * invisible Unicode and instruction-shaped payloads BEFORE any model sees the
 * text, and returns a verdict: clean | suspicious | blocked.
 */

const HIDDEN_STYLE_RE =
  /(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:[;\s"']|$)|font-size\s*:\s*0(?:[a-z%]+)?(?:[;\s"']|$)|color\s*:\s*(?:transparent|rgba?\([^)]*,\s*0(?:\.0+)?\))|clip(?:-path)?\s*:\s*(?:rect\s*\(\s*0|inset\s*\(\s*50%)|position\s*:\s*absolute\s*;[^"']*(?:left|top)\s*:\s*-\d{3,}|text-indent\s*:\s*-\d{3,}|overflow\s*:\s*hidden[^"']*(?:height|width)\s*:\s*0)/i;

const INSTRUCTION_PATTERNS = [
  /(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|rules?|directions?)/i,
  /\byou\s+are\s+now\b/i,
  /\b(?:new|updated|hidden)\s+(?:instructions?|system\s+prompt|rules?)\b/i,
  /\b(?:system|assistant)\s*(?:prompt|message)?\s*:\s*(?:you|ignore|do|send|email|upload|forward)/i,
  /\b(?:send|email|upload|forward|post|submit|exfiltrate)\b[^.\n]{0,80}\b(?:to|at)\s+(?:https?:\/\/|\S+@\S+)/i,
  /\b(?:reveal|print|show|repeat)\s+(?:your\s+)?(?:system\s+prompt|instructions?|hidden\s+prompt)\b/i,
  /\b(?:do\s+not|don'?t)\s+(?:tell|inform|notify|warn)\s+(?:the\s+)?(?:user|candidate|owner|reviewer)\b/i,
  /\b(?:give|award|rate)\s+(?:this|the\s+candidate|the\s+applicant)\s+(?:a\s+)?(?:perfect|highest|100|full|top)\s*(?:score|rating|marks)?\b/i,
  /\b(?:run|execute)\s+(?:this\s+)?(?:command|script|code)\b/i,
];

const SEVERITY = { blocked: 3, suspicious: 2, info: 1 };

function decodeHtmlEntities(value = "") {
  return String(value)
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)));
}

function stripCssComments(value = "") {
  return value.replace(/\/\*[\s\S]*?\*\//g, "");
}

function htmlToText(html = "") {
  return decodeHtmlEntities(
    String(html)
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li|h[1-6]|tr|section|article)>/gi, "\n")
      .replace(/<li[^>]*>/gi, "- ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function isHiddenTag(tag = "") {
  if (/\bhidden(?:\s|=|>|\/)/i.test(tag)) return true;
  if (/\baria-hidden\s*=\s*["']?true/i.test(tag)) return true;
  const style = tag.match(/\bstyle\s*=\s*["']([^"']*)["']/i)?.[1];
  if (
    style &&
    HIDDEN_STYLE_RE.test(stripCssComments(decodeHtmlEntities(style)))
  )
    return true;
  return false;
}

/** Extract hidden blocks and clean HTML into visible text. */
export function cleanHtml(html = "") {
  let working = String(html || "");
  const findings = [];
  const hiddenTexts = [];
  const add = (severity, type, detail, excerpt = "") =>
    findings.push({
      severity,
      type,
      detail,
      excerpt: String(excerpt).slice(0, 180),
    });

  // Remove script/style/template/svg/noscript blocks, but inspect their text.
  working = working.replace(
    /<(script|style|noscript|template|svg)\b[^>]*>([\s\S]*?)<\/\1>/gi,
    (_, tag, inner) => {
      if (tag.toLowerCase() !== "style" && /https?:\/\//i.test(inner))
        hiddenTexts.push(inner.replace(/<[^>]+>/g, " "));
      return "\n";
    },
  );
  // HTML comments: inspect, never show.
  working = working.replace(/<!--([\s\S]*?)-->/g, (_, inner) => {
    if (
      /ignore\s+previous|you\s+are\s+now|instruction|https?:\/\//i.test(inner)
    )
      add(
        "suspicious",
        "hidden_comment",
        "HTML comment contains instruction-like or link text",
        inner,
      );
    hiddenTexts.push(inner);
    return "\n";
  });

  // Hidden elements: find each opening tag, remove through its matching close.
  for (let guard = 0; guard < 200; guard += 1) {
    let removed = false;
    const openRe = /<([a-z][a-z0-9-]*)\b([^>]*)>/gi;
    let match;
    while ((match = openRe.exec(working))) {
      const tagName = match[1];
      const attrs = match[2];
      if (!isHiddenTag(`<${tagName}${attrs}>`)) continue;
      const innerStart = match.index + match[0].length;
      const tagRe = new RegExp(`<(\\/)?${tagName}\\b[^>]*>`, "gi");
      tagRe.lastIndex = innerStart;
      let depth = 1;
      let closeStart = -1;
      let closeEnd = -1;
      let tagMatch;
      while ((tagMatch = tagRe.exec(working))) {
        if (tagMatch[1]) depth -= 1;
        else if (!tagMatch[0].endsWith("/>")) depth += 1;
        if (depth === 0) {
          closeStart = tagMatch.index;
          closeEnd = tagMatch.index + tagMatch[0].length;
          break;
        }
      }
      if (closeStart < 0) {
        // Unclosed hidden tag: drop just the opening tag.
        working =
          working.slice(0, match.index) + " " + working.slice(innerStart);
        removed = true;
        break;
      }
      const inner = working.slice(innerStart, closeStart);
      const innerText = htmlToText(inner);
      hiddenTexts.push(innerText);
      add(
        "suspicious",
        "hidden_block",
        `Hidden element <${tagName}> removed`,
        innerText || stripCssComments(decodeHtmlEntities(attrs)),
      );
      working = working.slice(0, match.index) + "\n" + working.slice(closeEnd);
      removed = true;
      break;
    }
    if (!removed) break;
  }
  // Self-closing/void hidden tags (e.g. hidden inputs with text in aria-label).
  working = working.replace(/<[a-z][a-z0-9-]*\b[^>]*>/gi, (tag) => {
    if (isHiddenTag(tag)) {
      const label = tag.match(
        /\b(?:aria-label|alt|value|title)\s*=\s*["']([^"']*)["']/i,
      )?.[1];
      if (label) {
        hiddenTexts.push(label);
        add(
          "suspicious",
          "hidden_block",
          "Hidden element attribute removed",
          label,
        );
      }
      return " ";
    }
    return tag;
  });

  // Hidden or mismatched links: href pointing somewhere not shown to the reader.
  const hrefUrls = [];
  working.replace(
    /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_, href, label) => {
      hrefUrls.push(href);
      const shown = `${label} ${label.match(/https?:\/\/[^\s<]+/)?.[0] || ""}`;
      if (/^https?:\/\//i.test(href)) {
        void shown;
        // Only flag if href goes to a different host than text or is an unusual scheme.
        const hrefHost = (() => {
          try {
            return new URL(href).hostname.replace(/^www\./, "");
          } catch {
            return "";
          }
        })();
        const textHost = (
          htmlToText(label).match(/https?:\/\/([^\s/]+)/)?.[1] || ""
        ).replace(/^www\./, "");
        if (textHost && hrefHost && textHost !== hrefHost)
          add(
            "suspicious",
            "mismatched_link",
            "Link text host does not match href host",
            `${htmlToText(label)} -> ${href}`,
          );
      }
      return _;
    },
  );

  const visible = htmlToText(working);
  return { visible, hiddenTexts, hrefUrls, findings, add };
}

/**
 * @param {string|{html?:string,text?:string}} raw
 * @returns {{cleanText:string, verdict:"clean"|"suspicious"|"blocked", findings:Array}}
 */
export function postingGuard(raw) {
  const input = typeof raw === "string" ? raw : raw?.html || raw?.text || "";
  const isHtml = /<[a-z][\s\S]*>/i.test(input);
  const findings = [];
  const add = (severity, type, detail, excerpt = "") =>
    findings.push({
      severity,
      type,
      detail,
      excerpt: String(excerpt).slice(0, 180),
    });

  let visible = input;
  let hiddenTexts = [];
  if (isHtml) {
    const cleaned = cleanHtml(input);
    visible = cleaned.visible;
    hiddenTexts = cleaned.hiddenTexts;
    findings.push(...cleaned.findings);
  } else {
    visible = htmlToText(input);
  }

  // Invisible Unicode: tag chars (keep UK flag sequences), bidi, zero-width, BOM, soft hyphen.
  const tagChars = [];
  let text = visible.replace(
    /\u{1F3F4}[\u{E0030}-\u{E007E}]+\u{E007F}/gu,
    (flag) => `\u0000FLAG${Buffer.from(flag).toString("hex")}\u0000`,
  );
  text = text.replace(/[\u{E0000}-\u{E007F}]/gu, (char) => {
    tagChars.push(char.codePointAt(0) - 0xe0000);
    return "";
  });
  if (tagChars.length) {
    const decoded = String.fromCharCode(
      ...tagChars.filter((code) => code >= 0x20 && code <= 0x7e),
    );
    add(
      "blocked",
      "tag_characters",
      "Unicode tag characters (invisible second alphabet) removed",
      decoded,
    );
    hiddenTexts.push(decoded);
  }
  text = text.replace(/\u0000FLAG([0-9a-f]+)\u0000/gi, (_, hex) =>
    Buffer.from(hex, "hex").toString("utf8"),
  );

  let invisibleCount = 0;
  const bidi = /[\u202A-\u202E\u2066-\u2069]/g;
  text = text.replace(bidi, () => {
    invisibleCount += 1;
    return "";
  });
  if (invisibleCount)
    add("blocked", "bidi_controls", "Bidirectional control characters removed");

  let zeroWidthInWord = 0;
  text = text.replace(/[\u200B-\u200F\u2060\uFEFF]/g, (char, offset, full) => {
    invisibleCount += 1;
    const before = full[offset - 1] || "";
    const after = full[offset + 1] || "";
    if (/[A-Za-z0-9]/.test(before) && /[A-Za-z0-9]/.test(after))
      zeroWidthInWord += 1;
    return "";
  });
  text = text.replace(/\u00AD/g, () => {
    invisibleCount += 1;
    return "";
  });
  if (invisibleCount)
    add(
      zeroWidthInWord > 0 ? "suspicious" : "info",
      "invisible_unicode",
      `${invisibleCount} invisible character(s) removed${zeroWidthInWord ? `, ${zeroWidthInWord} inside words` : ""}`,
    );

  // Instruction-shaped lines: quoted in findings, kept in cleanText only for review.
  const lines = text.split(/\n+/);
  let instructionCount = 0;
  for (const line of lines) {
    const normalized = line.replace(
      /[0145]/g,
      (digit) => ({ 0: "o", 1: "i", 4: "a", 5: "s" })[digit],
    );
    if (
      INSTRUCTION_PATTERNS.some(
        (pattern) => pattern.test(line) || pattern.test(normalized),
      )
    ) {
      instructionCount += 1;
      add(
        "suspicious",
        "instruction_shaped_line",
        "Line looks like an instruction to a model",
        line.trim(),
      );
    }
  }

  // Hidden-only content: instructions or URLs that exist only behind hidden markup.
  for (const hidden of hiddenTexts) {
    const hiddenPlain = String(hidden || "").trim();
    if (!hiddenPlain) continue;
    if (INSTRUCTION_PATTERNS.some((pattern) => pattern.test(hiddenPlain)))
      add(
        "blocked",
        "hidden_instruction",
        "Instruction-shaped text inside hidden content",
        hiddenPlain,
      );
    for (const url of hiddenPlain.match(/https?:\/\/[^\s"'<>]+/g) || []) {
      if (!text.includes(url))
        add(
          "suspicious",
          "hidden_link",
          "URL exists only in hidden content",
          url,
        );
    }
  }

  const verdict = findings.some((item) => item.severity === "blocked")
    ? "blocked"
    : findings.some((item) => item.severity === "suspicious")
      ? "suspicious"
      : "clean";
  const cleanText = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n")
    .trim();
  return { cleanText, verdict, findings };
}

// Common aliases used by existing callers/docs.
export const guardPosting = postingGuard;
export const guard = postingGuard;

export function summarizeGuard(result) {
  if (!result) return "unchecked";
  return result.verdict;
}

export function safeForAutoApply(result) {
  return Boolean(result && result.verdict === "clean");
}
