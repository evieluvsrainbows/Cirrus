import { announce } from "./a11y.js";

/**
 * Enhances all `[data-copy]` buttons when the Clipboard API is available.
 * Reads optional `data-copy-label` for accurate screen-reader feedback.
 */
export function initCopyButtons() {
  for (const button of document.querySelectorAll("[data-copy]")) {
    if (!navigator.clipboard) continue;
    let reset;
    button.hidden = false;
    button.addEventListener("click", async () => {
      const target = document.getElementById(button.dataset.copy);
      if (!target) return;
      try {
        await navigator.clipboard.writeText(target.textContent);
        const label = button.dataset.copyLabel || "Command";
        button.textContent = "Copied";
        announce(`${label} copied to clipboard`);
      } catch {
        button.textContent = "Select and copy";
        announce("Couldn’t copy automatically. Select the text and copy it.");
      }
      clearTimeout(reset);
      reset = setTimeout(() => {
        button.textContent = "Copy";
      }, 2000);
    });
  }
}
