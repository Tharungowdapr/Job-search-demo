// CSRF-protected fetch wrapper + shared escaping helpers for the browser UI.
const CSRF_COOKIE = "northstar_csrf";
const CSRF_HEADER = "x-northstar-csrf";
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function readCookie(name) {
  for (const part of document.cookie.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

const nativeFetch = window.fetch.bind(window);
window.fetch = (input, init = {}) => {
  const options = { ...init, credentials: "same-origin" };
  const method = String(
    options.method || (input && input.method) || "GET",
  ).toUpperCase();
  if (MUTATING.has(method)) {
    const headers = new Headers(
      options.headers || (input instanceof Request ? input.headers : undefined),
    );
    const token = readCookie(CSRF_COOKIE);
    if (token) headers.set(CSRF_HEADER, token);
    options.headers = headers;
  }
  return nativeFetch(input, options);
};

export function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function safeDataImageUrl(value = "") {
  const url = String(value || "").trim();
  return /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(url)
    ? url
    : "";
}

export async function apiJson(path, options = {}) {
  const response = await window.fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(body.error || `Request failed (${response.status})`);
  return body;
}

/** Fetch a file response and save it in the browser. */
export async function downloadFrom(path, options = {}, filename = "") {
  const response = await window.fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `Download failed (${response.status})`);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename || "download";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(filename, content, type = "text/plain") {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
