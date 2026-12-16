// Small, accessible toast messages.
export function toast(message, { error = false, timeout = 3200 } = {}) {
  const region = document.getElementById("toast-region");
  if (!region || !message) return;
  const node = document.createElement("div");
  node.className = `toast${error ? " toast-error" : ""}`;
  node.textContent = String(message);
  region.appendChild(node);
  setTimeout(() => node.remove(), timeout);
}
