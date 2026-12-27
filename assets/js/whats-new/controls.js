import { announce } from "../a11y.js";

/**
 * Initializes secondary What's New UI controls:
 *   - Page-wide Expand/Collapse all releases toggle
 *   - Per-release Expand/Collapse toggles
 *   - Copy link & Copy Markdown (lazy-fetching `releases.json`)
 *   - Local-only "New since last visit" badge via `localStorage`
 *   - Mobile floating "↑ Filter & versions" jump-back button
 *   - Chromium SVG refraction lens detection
 *
 * @param {object} ctx
 * @param {HTMLElement[]} ctx.releases - All release articles.
 * @param {() => string[]} ctx.getActiveWords - Returns active highlight terms.
 * @param {(words: string[]) => void} ctx.paint - Re-applies search highlights.
 * @returns {{ syncToggleAll: () => void, syncReleaseToggles: () => void }}
 */
export function initControls({ releases, getActiveWords, paint }) {
  const toggleAll = document.querySelector(".toggle-all");
  const releaseToggles = [...document.querySelectorAll(".release-toggle")];

  const visibleGroups = () => [...document.querySelectorAll(".release:not([hidden]) .group:not([hidden])")];

  function syncToggleAll() {
    if (!toggleAll) return;
    const shown = visibleGroups();
    toggleAll.hidden = shown.length === 0;
    if (!shown.length) return;
    const allOpen = shown.every((g) => g.open);
    toggleAll.textContent = allOpen ? "Collapse all releases" : "Expand all releases";
    toggleAll.setAttribute("aria-pressed", String(allOpen));
  }

  function syncReleaseToggles() {
    for (const button of releaseToggles) {
      const release = document.getElementById(button.dataset.release);
      if (!release) continue;
      const shown = [...release.querySelectorAll(".group:not([hidden])")];
      button.hidden = shown.length <= 1;
      if (button.hidden) continue;
      button.textContent = shown.every((g) => g.open) ? "Collapse all" : "Expand all";
    }
  }

  if (toggleAll) {
    toggleAll.addEventListener("click", () => {
      const shown = visibleGroups();
      const shouldOpen = !shown.every((g) => g.open);
      for (const g of shown) g.open = shouldOpen;
      if (shouldOpen && getActiveWords().length) paint(getActiveWords());
      syncToggleAll();
      syncReleaseToggles();
    });
    syncToggleAll();
  }

  for (const button of releaseToggles) {
    button.addEventListener("click", () => {
      const release = document.getElementById(button.dataset.release);
      if (!release) return;
      const shown = [...release.querySelectorAll(".group:not([hidden])")];
      const shouldOpen = !shown.every((g) => g.open);
      for (const g of shown) g.open = shouldOpen;
      if (shouldOpen && getActiveWords().length) paint(getActiveWords());
      syncToggleAll();
      syncReleaseToggles();
    });
  }
  syncReleaseToggles();

  // Per-release Copy link buttons.
  for (const button of document.querySelectorAll(".copy-link")) {
    if (!navigator.clipboard) continue;
    let reset;
    button.hidden = false;
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(button.dataset.copyUrl);
        button.classList.add("copied");
        announce("Release link copied to clipboard");
      } catch {
        announce("Couldn’t copy the release link automatically.");
      }
      clearTimeout(reset);
      reset = setTimeout(() => button.classList.remove("copied"), 1800);
    });
  }

  // Per-release Copy Markdown buttons (lazy-fetches releases.json on first click).
  let markdownCache;
  async function loadReleaseMarkdown(id) {
    if (!markdownCache) {
      const response = await fetch("releases.json");
      if (!response.ok) throw new Error("Failed to load releases.json");
      const data = await response.json();
      markdownCache = new Map(data.releases.map((r) => [r.id, r.markdown]));
    }
    return markdownCache.get(id);
  }

  for (const button of document.querySelectorAll(".copy-md")) {
    if (!navigator.clipboard) continue;
    let reset;
    button.hidden = false;
    button.addEventListener("click", async () => {
      try {
        const md = await loadReleaseMarkdown(button.dataset.copyMd);
        if (!md) throw new Error("Missing markdown");
        await navigator.clipboard.writeText(md);
        button.classList.add("copied");
        announce("Release notes copied as Markdown");
      } catch {
        announce("Couldn’t copy Markdown automatically.");
      }
      clearTimeout(reset);
      reset = setTimeout(() => button.classList.remove("copied"), 1800);
    });
  }

  // Local-only "New since your last visit" badge.
  const LAST_SEEN_KEY = "cirrus.whatsNew.lastSeen";
  try {
    const latestId = releases[0]?.id;
    const previousId = localStorage.getItem(LAST_SEEN_KEY);
    if (previousId && previousId !== latestId) {
      const prevIdx = releases.findIndex((r) => r.id === previousId);
      const unseenCount = prevIdx === -1 ? releases.length : prevIdx;
      for (let i = 0; i < unseenCount; i++) {
        const heading = releases[i].querySelector("h2");
        if (!heading || heading.querySelector(".badge.unseen-badge")) continue;
        const badge = document.createElement("span");
        badge.className = "badge unseen-badge";
        badge.textContent = "New";
        heading.insertBefore(badge, heading.querySelector(".heading-actions"));
      }
    }
    if (latestId) localStorage.setItem(LAST_SEEN_KEY, latestId);
  } catch { /* localStorage disabled or unavailable */ }

  // Mobile floating jump-back button.
  const jumpTop = document.querySelector(".jump-top");
  const rail = document.querySelector(".rail");
  if (jumpTop && rail) {
    const mobileQuery = matchMedia("(max-width: 56rem)");
    const updateJump = () => {
      jumpTop.hidden = !(mobileQuery.matches && rail.getBoundingClientRect().bottom < 0);
    };
    jumpTop.addEventListener("click", () => {
      rail.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
    });
    addEventListener("scroll", updateJump, { passive: true });
    addEventListener("resize", updateJump);
    updateJump();
  }

  // Enable SVG backdrop-filter refraction lens only on Chromium.
  if (window.chrome && /Chrome|Chromium|Edg/.test(navigator.userAgent) && !/CriOS|FxiOS/.test(navigator.userAgent)) {
    document.documentElement.classList.add("has-glass-lens");
  }

  return { syncToggleAll, syncReleaseToggles };
}
