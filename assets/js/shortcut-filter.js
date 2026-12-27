/**
 * Live search filter for keyboard shortcut tables (home, Features, and Shortcuts pages).
 */
export function initShortcutFilter() {
  const shortcutFilter = document.querySelector(".shortcut-filter");
  if (!shortcutFilter) return;

  const rows = [...document.querySelectorAll(".keys dl > div")];
  const sections = [...document.querySelectorAll(".keys > div, .keys > section, .keys .column > div")].filter((el) => el.querySelector("dl"));

  shortcutFilter.addEventListener("input", () => {
    const q = shortcutFilter.value.trim().toLowerCase();
    for (const row of rows) {
      row.hidden = Boolean(q) && !row.textContent.toLowerCase().includes(q);
    }
    for (const section of sections) {
      section.hidden = [...section.querySelectorAll("dl > div")].every((r) => r.hidden);
    }
  });
}
