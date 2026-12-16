// Shared table helpers: empty/loading/error states and a responsive table.
import { escapeHtml } from "../api.js";

export function emptyState(title, text = "", action = "") {
  return `<div class="empty">
    <strong>${escapeHtml(title)}</strong>
    ${text ? `<span class="small">${escapeHtml(text)}</span>` : ""}
    ${action}
  </div>`;
}

export function loadingState(label = "Loading...") {
  return `<div class="stack" aria-busy="true">
    <div class="skeleton" style="height: 56px"></div>
    <div class="skeleton" style="height: 120px"></div>
    <span class="muted small">${escapeHtml(label)}</span>
  </div>`;
}

export function errorState(message, retryAttr = "") {
  return `<div class="empty" role="alert">
    <strong>Something went wrong</strong>
    <span class="small">${escapeHtml(message || "Please try again.")}</span>
    ${
      retryAttr
        ? `<button type="button" class="btn btn-secondary btn-sm" ${retryAttr}>Try again</button>`
        : ""
    }
  </div>`;
}

/** columns: [{ key, label, render(row) }] */
export function dataTable(columns, rows) {
  return `<div class="table-wrap"><table class="data-table">
    <thead><tr>${columns
      .map((column) => `<th scope="col">${escapeHtml(column.label)}</th>`)
      .join("")}</tr></thead>
    <tbody>${rows
      .map(
        (row) =>
          `<tr>${columns
            .map(
              (column) =>
                `<td data-label="${escapeHtml(column.label)}">${column.render(row)}</td>`,
            )
            .join("")}</tr>`,
      )
      .join("")}</tbody>
  </table></div>`;
}

export function escapeText(value = "") {
  return escapeHtml(value);
}
