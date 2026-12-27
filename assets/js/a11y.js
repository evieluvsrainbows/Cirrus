/**
 * Polite screen-reader live-region announcer shared across the site.
 */
let announcer;

/**
 * Announces a transient status message via a visually hidden `role="status"` node.
 *
 * @param {string} message - Plain-text message to announce.
 */
export function announce(message) {
  if (!announcer) {
    announcer = document.createElement("span");
    announcer.className = "unseen";
    announcer.setAttribute("role", "status");
    announcer.setAttribute("aria-live", "polite");
    document.body.append(announcer);
  }
  announcer.textContent = "";
  requestAnimationFrame(() => {
    announcer.textContent = message;
  });
}
