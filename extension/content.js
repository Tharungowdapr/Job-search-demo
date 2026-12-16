// Runs only when the owner clicks "Fill this page" on their own tab.
(function () {
  const fields = Array.from(
    document.querySelectorAll("input, textarea, select"),
  )
    .filter((el) => !["hidden", "submit", "button"].includes(el.type))
    .slice(0, 80)
    .map((el, index) => {
      const label =
        el.labels && el.labels[0]
          ? el.labels[0].innerText
          : el.getAttribute("aria-label") ||
            el.getAttribute("placeholder") ||
            el.name ||
            "";
      return {
        index,
        label: label.trim().slice(0, 200),
        name: el.name || "",
        type: el.type || el.tagName.toLowerCase(),
        autocomplete: el.autocomplete || "",
      };
    });
  window.__northstarFill = function (plan) {
    let filled = 0;
    for (const item of plan.fills || []) {
      const el = Array.from(
        document.querySelectorAll("input, textarea, select"),
      ).find((node) => {
        const label =
          node.labels && node.labels[0]
            ? node.labels[0].innerText
            : node.getAttribute("aria-label") ||
              node.getAttribute("placeholder") ||
              node.name ||
              "";
        return label.trim().slice(0, 200) === item.label;
      });
      if (!el) continue;
      if (el.type === "checkbox" || el.type === "radio") {
        if (/^yes$/i.test(item.value)) el.click();
      } else if (el.tagName === "SELECT") {
        const option = Array.from(el.options).find(
          (opt) =>
            opt.text.trim().toLowerCase() === String(item.value).toLowerCase(),
        );
        if (option) {
          el.value = option.value;
          el.dispatchEvent(new Event("change", { bubbles: true }));
        }
      } else {
        el.focus();
        el.value = String(item.value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
      filled += 1;
    }
    return { filled, unresolved: plan.unresolved || [] };
  };
  return fields;
})();
