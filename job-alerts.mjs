function decodeHtml(value = "") {
  return String(value)
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)));
}

function cleanText(value = "") {
  return decodeHtml(
    String(value)
      .replace(/<[^>]+>/g, " ")
      .replace(/<[^>]*$/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function providerFrom(from = "") {
  const value = String(from).toLowerCase();
  for (const [domain, name] of Object.entries({
    linkedin: "LinkedIn",
    indeed: "Indeed",
    naukri: "Naukri",
    instahyre: "Instahyre",
    foundit: "Foundit",
    cutshort: "Cutshort",
    hirist: "Hirist",
    glassdoor: "Glassdoor",
    internshala: "Internshala",
    wellfound: "Wellfound",
    unstop: "Unstop",
  }))
    if (value.includes(domain)) return name;
  return "Email job alert";
}

function eligibleJobLink(href, label) {
  try {
    const url = new URL(decodeHtml(href));
    if (!/^https?:$/.test(url.protocol)) return false;
    const text = `${url.hostname} ${url.pathname} ${label}`.toLowerCase();
    if (
      /unsubscribe|privacy|preferences|settings|facebook|instagram|twitter|linkedin\.com\/company/.test(
        text,
      )
    )
      return false;
    return /job|career|opening|position|apply|greenhouse|lever|ashby|workday|smartrecruiters|naukri|indeed|linkedin|instahyre|foundit|cutshort|hirist|glassdoor|wellfound|unstop/.test(
      text,
    );
  } catch {
    return false;
  }
}

/** Extract review-only job rows from a Gmail message body and header metadata. */
export function parseJobAlert({
  id,
  subject = "",
  from = "",
  date = "",
  snippet = "",
  html = "",
  text = "",
} = {}) {
  const provider = providerFrom(from);
  const links = [];
  for (const match of String(html).matchAll(
    /<a\b[^>]*href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const href = decodeHtml(match[2]).trim();
    const label = cleanText(match[3]);
    if (eligibleJobLink(href, label)) links.push({ url: href, label });
  }
  for (const match of `${text} ${snippet}`.matchAll(
    /https?:\/\/[^\s<>"']+/gi,
  )) {
    const url = match[0].replace(/[),.;]+$/, "");
    if (eligibleJobLink(url, "")) links.push({ url, label: "" });
  }
  const seen = new Set();
  const unique = links.filter(({ url }) => {
    const key = url.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.slice(0, 25).map(({ url, label }, index) => {
    let host = "";
    try {
      host = new URL(url).hostname.replace(/^www\./, "");
    } catch {
      /* validated above */
    }
    const title = label || cleanText(subject) || "Job from email alert";
    return {
      id: `email-alert:${id || "unknown"}:${index}`,
      title: title.slice(0, 180),
      company: "",
      location: "See original posting",
      description: cleanText(`${subject}. ${text || snippet}`).slice(0, 4000),
      url,
      source: provider,
      sourceName: provider,
      sourceUrl: url,
      postedAt:
        date && !Number.isNaN(Date.parse(date))
          ? new Date(date).toISOString()
          : null,
      emailAlert: true,
      manualApply: true,
      eligibility: "unknown",
      status: "new",
      demo: false,
      updatedAt: new Date().toISOString(),
      sourceHost: host,
    };
  });
}

export function decodeGmailBody(payload) {
  const parts = [];
  const visit = (node) => {
    if (!node) return;
    if (node.mimeType === "text/plain" || node.mimeType === "text/html") {
      const encoded = node.body?.data;
      if (encoded) {
        const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
        const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
        const bytes = Uint8Array.from(binary, (character) =>
          character.charCodeAt(0),
        );
        parts.push({
          mimeType: node.mimeType,
          value: new TextDecoder().decode(bytes),
        });
      }
    }
    for (const child of node.parts || []) visit(child);
  };
  visit(payload);
  return {
    text: parts.find((part) => part.mimeType === "text/plain")?.value || "",
    html: parts.find((part) => part.mimeType === "text/html")?.value || "",
  };
}
