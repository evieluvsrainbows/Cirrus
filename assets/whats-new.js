/**
 * @file Orchestrator module for Cirrus's What's New page (`/whats-new/`).
 *
 * Delegates reusable concerns to focused ES modules:
 *   - `./js/whats-new/search.js`     Normalization, query parsing, highlighting
 *   - `./js/whats-new/segmented.js`  Draggable Liquid Glass filter control + haptics
 *   - `./js/whats-new/controls.js`   Toggles, copy link/MD, unseen badge, jump-top, lens
 */
import { searchable, parseQuery, highlightElement } from "./js/whats-new/search.js";
import { haptic, initSegmentedControl } from "./js/whats-new/segmented.js";
import { initControls } from "./js/whats-new/controls.js";

// =============================================================================
// 1. Version Scroll-Spy & TOC Reveal
// =============================================================================

const links = new Map([...document.querySelectorAll(".versions a")].map((a) => [a.hash.slice(1), a]));
const releases = [...document.querySelectorAll(".release")];
let queued = false;

function mark() {
  queued = false;
  const shown = releases.filter((r) => !r.hidden);
  const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
  const current = atEnd ? shown.at(-1) : shown.findLast((r) => r.getBoundingClientRect().top < innerHeight / 3) ?? shown[0];
  for (const [id, link] of links) {
    if (id !== current?.id) link.removeAttribute("aria-current");
    else if (!link.hasAttribute("aria-current")) {
      link.setAttribute("aria-current", "true");
      reveal(link);
    }
  }
}

function reveal(link) {
  const list = link.closest(".versions");
  const box = list.getBoundingClientRect();
  const item = link.getBoundingClientRect();
  if (item.left < box.left || item.right > box.right - 40) list.scrollLeft += item.left - box.left - 20;
  if (item.top < box.top) list.scrollTop += item.top - box.top - 4;
  else if (item.bottom > box.bottom) list.scrollTop += item.bottom - box.bottom + 4;
}

function queue() {
  if (!queued) requestAnimationFrame(mark);
  queued = true;
}

addEventListener("scroll", queue, { passive: true });
addEventListener("resize", queue);
new ResizeObserver(queue).observe(document.getElementById("main") || document.body);
mark();

// =============================================================================
// 2. Filtering State, Search Index & URL Sync
// =============================================================================

const filter = document.querySelector(".filter");
const summary = document.querySelector(".results p");
const searchAll = document.querySelector(".results .search-all");
const everything = document.querySelector(".results button:not(.search-all)");
const quickChips = document.querySelector(".quick-chips");
const showOlderBtn = document.querySelector(".show-older");
const rail = document.querySelector(".rail");

const INITIAL_RELEASE_LIMIT = 8;
let showingAllHistory = releases.length <= INITIAL_RELEASE_LIMIT;

const validKinds = new Set(["all", "new", "better", "fixed", "try"]);
const kindNames = {
  new: ["new feature", "new features"],
  better: ["improvement", "improvements"],
  fixed: ["bug fix", "bug fixes"],
  all: ["change", "changes"],
  try: ["thing to try", "things to try"],
};
const plural = (n, [one, many]) => `${n} ${n === 1 ? one : many}`;

let groups;
function ensureIndex() {
  if (groups) return groups;
  groups = releases.map((release) => ({
    release,
    meta: searchable([
      release.querySelector("h2 a")?.textContent,
      release.querySelector("header .meta")?.textContent,
      release.querySelector(".summary")?.textContent,
    ].filter(Boolean).join(" ")),
    groups: [...release.querySelectorAll(".group")].map((group) => ({
      group,
      count: group.querySelector(".count"),
      total: group.querySelector(".count")?.textContent,
      topics: [...group.querySelectorAll(".topic")].map((topic) => ({
        topic,
        about: searchable([...topic.querySelectorAll("h4, p")].map((e) => e.textContent).join(" ")),
        items: [...topic.querySelectorAll("li")].map((item) => ({ item, text: searchable(`${topic.querySelector("h4")?.textContent ?? ""} ${item.textContent}`) })),
      })),
    })),
  }));
  return groups;
}

let before;
let activeWords = [];
let matchCursor = -1;
let statusTimer;
let applyFrame = 0;
let typeTimer;

const { options, settle } = initSegmentedControl(filter.querySelector("fieldset"));

function paint(words) {
  if (!CSS.highlights) return;
  CSS.highlights.delete("found");
  if (!words.length || !groups) return;
  const marks = new Highlight();
  for (const { release, groups: inRelease } of groups) {
    if (release.hidden) continue;
    for (const { group, topics } of inRelease) {
      if (group.hidden || !group.open) continue;
      for (const { topic, items } of topics) {
        if (topic.hidden) continue;
        for (const el of topic.querySelectorAll("h4, p")) highlightElement(el, words, marks);
        for (const { item } of items) {
          if (!item.hidden) highlightElement(item, words, marks);
        }
      }
    }
  }
  CSS.highlights.set("found", marks);
}

const { syncToggleAll, syncReleaseToggles } = initControls({
  releases,
  getActiveWords: () => activeWords,
  paint,
});

function clearMatchFocus() {
  document.querySelector(".current-match")?.classList.remove("current-match");
}

function jumpToMatch(direction = 1) {
  const candidates = [...document.querySelectorAll(".release:not([hidden]) .group[open] .topic:not([hidden]) li:not([hidden])")];
  if (!candidates.length) return;
  clearMatchFocus();
  matchCursor = (matchCursor + direction + candidates.length) % candidates.length;
  const target = candidates[matchCursor];
  target.classList.add("current-match");
  target.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "center" });
}

function syncUrl(query, kind) {
  const url = new URL(location.href);
  if (query) url.searchParams.set("q", query);
  else url.searchParams.delete("q");
  if (kind !== "all") url.searchParams.set("kind", kind);
  else url.searchParams.delete("kind");
  const since = filter.elements.since?.value || "";
  if (since) url.searchParams.set("since", since);
  else url.searchParams.delete("since");
  if (filter.elements.hideHotfixes?.checked) url.searchParams.set("hotfix", "0");
  else url.searchParams.delete("hotfix");
  if (url.href !== location.href) history.replaceState(null, "", url);
}

function readUrl() {
  const params = new URLSearchParams(location.search);
  const q = params.get("q");
  const k = params.get("kind");
  const s = params.get("since");
  const h = params.get("hotfix");
  filter.elements.find.value = q ?? "";
  filter.elements.kind.value = k && validKinds.has(k) ? k : "all";
  if (filter.elements.since) filter.elements.since.value = s && links.has(s) ? s : "";
  if (filter.elements.hideHotfixes) filter.elements.hideHotfixes.checked = h === "0";
}

function statusText(active, query, kind, foundChanges, foundTry) {
  if (!active) return "";
  const parts = [];
  if (query) parts.push(`matching “${query}”`);
  const sinceId = filter.elements.since?.value;
  if (sinceId) {
    const label = filter.elements.since.selectedOptions?.[0]?.textContent?.trim();
    if (label) parts.push(`since ${label}`);
  }
  if (filter.elements.hideHotfixes?.checked) parts.push("excluding hotfixes");
  const suffix = parts.length ? ` ${parts.join(", ")}` : "";
  if (kind === "try") return `${foundTry ? plural(foundTry, kindNames.try) : `No ${kindNames.try[1]}`}${suffix}`;
  if (kind !== "all") return `${foundChanges ? plural(foundChanges, kindNames[kind]) : `No ${kindNames[kind][1]}`}${suffix}`;
  if (foundChanges && foundTry) return `${plural(foundChanges, kindNames.all)} and ${plural(foundTry, kindNames.try)}${suffix}`;
  if (foundTry) return `${plural(foundTry, kindNames.try)}${suffix}`;
  if (foundChanges) return `${plural(foundChanges, kindNames.all)}${suffix}`;
  return `No changes${suffix}`;
}

function setStatus(text, immediate = true) {
  clearTimeout(statusTimer);
  if (immediate || !text) {
    summary.textContent = text;
    return;
  }
  statusTimer = setTimeout(() => {
    summary.textContent = text;
  }, 250);
}

function apply({ updateUrl = true, immediateStatus = true } = {}) {
  clearTimeout(typeTimer);
  cancelAnimationFrame(applyFrame);
  applyFrame = 0;

  const query = filter.elements.find.value.trim();
  const kind = filter.elements.kind.value;
  const sinceId = filter.elements.since?.value || "";
  const sinceIndex = sinceId ? releases.findIndex((r) => r.id === sinceId) : -1;
  const hideHotfixes = Boolean(filter.elements.hideHotfixes?.checked);
  const { include, exclude, highlight } = parseQuery(query);
  const hasQuery = include.length > 0 || exclude.length > 0;
  activeWords = highlight;
  matchCursor = -1;
  clearMatchFocus();

  const index = ensureIndex();
  const matches = (text) => include.every((term) => text.includes(term)) && exclude.every((term) => !text.includes(term));
  const active = hasQuery || kind !== "all" || sinceIndex >= 0 || hideHotfixes;
  const starting = active && !before;
  if (active) before ??= new Map(index.flatMap((r) => r.groups.map(({ group }) => [group, group.open])));
  document.documentElement.classList.toggle("filtering", active);

  let foundChanges = 0;
  let foundTry = 0;
  const kindCounts = { all: 0, new: 0, better: 0, fixed: 0, try: 0 };

  for (let rIdx = 0; rIdx < index.length; rIdx++) {
    const { release, meta, groups: inRelease } = index[rIdx];
    const excludedBySince = sinceIndex >= 0 && rIdx >= sinceIndex;
    const excludedByHotfix = hideHotfixes && release.dataset.type === "hotfix";
    const metaMatch = include.length > 0 && matches(meta);
    let any = false;
    for (const { group, count, total, topics } of inRelease) {
      let shown = 0;
      let inGroup = 0;
      const groupKind = group.dataset.kind;
      const wanted = kind === "all" || groupKind === kind;
      for (const { topic, about, items } of topics) {
        const whole = metaMatch || matches(about);
        let inTopic = 0;
        for (const { item, text } of items) {
          item.hidden = !(whole || matches(text));
          if (!item.hidden) inTopic++;
        }
        topic.hidden = !(whole || inTopic);
        if (!topic.hidden) shown++;
        inGroup += inTopic;
      }
      if (!excludedBySince && !excludedByHotfix && shown) {
        kindCounts[groupKind] += inGroup || shown;
        kindCounts.all += inGroup || shown;
      }
      const wasHidden = group.hidden;
      group.hidden = !(wanted && shown);
      if (count) {
        if (hasQuery && inGroup === 0 && shown > 0) count.textContent = plural(shown, ["matching note", "matching notes"]);
        else count.textContent = hasQuery ? `${inGroup} of ${total}` : total;
      }
      if (group.hidden) continue;
      any = true;
      if (!excludedBySince && !excludedByHotfix) {
        if (groupKind === "try") foundTry += inGroup;
        else foundChanges += inGroup;
      }
      if (starting || (active && wasHidden)) group.open = true;
    }
    const folded = !active && !showingAllHistory && rIdx >= INITIAL_RELEASE_LIMIT;
    release.hidden = excludedBySince || excludedByHotfix || folded || (active && !any);
    const tocLink = links.get(release.id);
    if (tocLink) tocLink.parentElement.hidden = release.hidden;
  }

  if (showOlderBtn) showOlderBtn.hidden = active || showingAllHistory || releases.length <= INITIAL_RELEASE_LIMIT;
  if (!active && before) {
    for (const [group, open] of before) group.open = open;
    before = undefined;
  }

  for (const option of options) {
    const val = option.control.value;
    const n = kindCounts[val] ?? 0;
    option.classList.toggle("is-empty", hasQuery && n === 0);
    if (hasQuery) option.setAttribute("data-count", String(n));
    else option.removeAttribute("data-count");
  }

  const currentEmpty = (kind === "try" ? foundTry : foundChanges) === 0;
  if (searchAll) {
    const canRecover = hasQuery && kind !== "all" && currentEmpty && kindCounts.all > 0;
    searchAll.hidden = !canRecover;
    if (canRecover) searchAll.textContent = `Search all kinds (${kindCounts.all})`;
  }
  if (quickChips) quickChips.hidden = !(hasQuery && kindCounts.all === 0);

  settle();
  setStatus(statusText(active, query, kind, foundChanges, foundTry), immediateStatus);
  everything.hidden = !active;
  if (updateUrl) syncUrl(query, kind);
  paint(highlight);
  syncToggleAll();
  syncReleaseToggles();
  queue();
}

// =============================================================================
// 3. Events, Shortcuts, History Fold & Deep Links
// =============================================================================

document.getElementById("main")?.addEventListener("toggle", (event) => {
  if (!event.target.classList.contains("group")) return;
  if (activeWords.length && event.target.open) paint(activeWords);
  syncToggleAll();
  syncReleaseToggles();
}, true);

if (showOlderBtn && releases.length > INITIAL_RELEASE_LIMIT) {
  showOlderBtn.hidden = false;
  showOlderBtn.addEventListener("click", () => {
    showingAllHistory = true;
    apply({ updateUrl: false, immediateStatus: true });
  });
  for (let i = INITIAL_RELEASE_LIMIT; i < releases.length; i++) {
    releases[i].hidden = true;
    const tocLink = links.get(releases[i].id);
    if (tocLink) tocLink.parentElement.hidden = true;
  }
}

const searchHelpBtn = document.querySelector(".search-help-btn");
const searchHelp = document.getElementById("search-help");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let searchHelpCloseTimer;

function closeSearchHelp(immediate = false) {
  if (!searchHelp?.open) return;
  if (immediate || reducedMotion.matches) {
    clearTimeout(searchHelpCloseTimer);
    searchHelp.classList.remove("is-closing");
    searchHelp.close();
    return;
  }
  if (searchHelp.classList.contains("is-closing")) return;
  searchHelp.classList.add("is-closing");
  searchHelpCloseTimer = setTimeout(() => {
    searchHelp.classList.remove("is-closing");
    searchHelp.close();
  }, 220);
}

function toggleSearchHelp(force) {
  if (!searchHelp) return;
  const shouldOpen = force ?? (!searchHelp.open || searchHelp.classList.contains("is-closing"));
  if (shouldOpen) {
    clearTimeout(searchHelpCloseTimer);
    searchHelp.classList.remove("is-closing");
    if (!searchHelp.open) searchHelp.showModal();
    searchHelpBtn?.setAttribute("aria-expanded", "true");
  } else if (searchHelp.open) {
    closeSearchHelp();
  }
}

if (searchHelp && searchHelpBtn) {
  searchHelpBtn.addEventListener("click", () => toggleSearchHelp());
  searchHelp.querySelector(".search-help-close")?.addEventListener("click", () => closeSearchHelp());
  searchHelp.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeSearchHelp();
  });
  searchHelp.addEventListener("click", (event) => {
    if (event.target === searchHelp) {
      closeSearchHelp();
      return;
    }
    const example = event.target.closest("[data-example]");
    if (!example) return;
    closeSearchHelp(true);
    filter.elements.find.value = example.dataset.example;
    filter.elements.kind.value = "all";
    apply({ immediateStatus: true });
    filter.elements.find.focus();
  });
  searchHelp.addEventListener("close", () => {
    clearTimeout(searchHelpCloseTimer);
    searchHelp.classList.remove("is-closing");
    searchHelpBtn.setAttribute("aria-expanded", "false");
  });
}

document.addEventListener("keydown", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.target.closest?.("input, textarea, select, [contenteditable]")) return;
  if (event.key === "/") {
    if (searchHelp?.open) return;
    event.preventDefault();
    filter.elements.find.focus();
  } else if (event.key === "?") {
    if (!searchHelp) return;
    event.preventDefault();
    toggleSearchHelp();
  }
});

filter.elements.find.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && filter.elements.find.value) {
    event.preventDefault();
    filter.elements.find.value = "";
    apply({ immediateStatus: true });
  } else if (event.key === "Enter" && matchMedia("(hover: hover)").matches && filter.elements.find.value.trim()) {
    event.preventDefault();
    jumpToMatch(event.shiftKey ? -1 : 1);
  }
});

function clear() {
  filter.reset();
  apply();
}

function animateMainSwap() {
  const main = document.getElementById("main");
  if (!main || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  main.classList.remove("filtering-swap");
  void main.offsetWidth;
  main.classList.add("filtering-swap");
}

filter.addEventListener("submit", (event) => {
  event.preventDefault();
  filter.elements.find.blur();
});

filter.addEventListener("input", (event) => {
  const isTyping = event.target === filter.elements.find;
  const isKind = event.target.name === "kind";
  clearTimeout(typeTimer);
  if (isKind) {
    haptic(8);
    settle();
    cancelAnimationFrame(applyFrame);
    applyFrame = requestAnimationFrame(() => {
      applyFrame = 0;
      apply({ immediateStatus: true });
      animateMainSwap();
    });
  } else if (!isTyping) {
    apply({ immediateStatus: true });
    animateMainSwap();
  } else if (!filter.elements.find.value.trim()) {
    apply({ immediateStatus: true });
  } else {
    typeTimer = setTimeout(() => apply({ immediateStatus: false }), 80);
  }
  const main = document.getElementById("main");
  if (matchMedia("(min-width: 56.0625rem)").matches && main.getBoundingClientRect().top < 0) main.scrollIntoView({ behavior: "instant" });
});

if (searchAll) {
  searchAll.addEventListener("click", () => {
    filter.elements.kind.value = "all";
    apply({ immediateStatus: true });
    animateMainSwap();
  });
}

if (quickChips) {
  quickChips.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-suggest]");
    if (!chip) return;
    filter.elements.find.value = chip.dataset.suggest;
    filter.elements.kind.value = "all";
    apply({ immediateStatus: true });
  });
}

everything.addEventListener("click", () => {
  clear();
  const isTouch = matchMedia("(hover: none)").matches;
  const next = isTouch ? filter.elements.kind[0] : filter.elements.find;
  next.focus({ preventScroll: true });
  if (isTouch && rail && rail.getBoundingClientRect().bottom < 0) {
    rail.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
  }
});

function revealHashTarget(hash) {
  const id = hash.replace(/^#/, "");
  if (!id) return false;
  const target = document.getElementById(id);
  if (!target) return false;
  const owningRelease = target.closest(".release");
  let changed = false;
  if (owningRelease?.hidden) {
    showingAllHistory = true;
    clear();
    changed = true;
  }
  const enclosingDetails = target.closest("details");
  if (enclosingDetails && !enclosingDetails.open) {
    enclosingDetails.open = true;
    syncToggleAll();
    syncReleaseToggles();
    changed = true;
  }
  return changed;
}

document.addEventListener("click", (event) => {
  const link = event.target.closest?.('a[href^="#"]');
  if (link) revealHashTarget(link.hash);
});

addEventListener("hashchange", () => {
  if (!revealHashTarget(location.hash)) return;
  document.getElementById(location.hash.slice(1))?.scrollIntoView();
});

readUrl();
if (
  filter.elements.find.value ||
  filter.elements.kind.value !== "all" ||
  filter.elements.since?.value ||
  filter.elements.hideHotfixes?.checked
) apply({ updateUrl: false });
if (location.hash && revealHashTarget(location.hash)) {
  requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView());
}
addEventListener("pageshow", (event) => {
  if (!event.persisted) return;
  readUrl();
  apply({ updateUrl: false });
});
