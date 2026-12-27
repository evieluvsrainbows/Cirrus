/**
 * @file Orchestrator module for Cirrus's What's New page (`/whats-new/`).
 *
 * Delegates reusable concerns to focused ES modules:
 *   - `./js/whats-new/search.js`        Normalization, boolean/operator AST parsing, evaluation, highlighting
 *   - `./js/whats-new/autocomplete.js`  Cursor-aware operator & value autocomplete
 *   - `./js/whats-new/segmented.js`     Draggable Liquid Glass filter control + haptics
 *   - `./js/whats-new/controls.js`      Toggles, copy link/MD, unseen badge, jump-top, lens
 */
import { searchable, parseQuery, evalAst, highlightElement, removeSpan } from "./js/whats-new/search.js";
import { initAutocomplete } from "./js/whats-new/autocomplete.js";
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
const mainEl = document.getElementById("main");
const summary = document.querySelector(".results p");
const searchAll = document.querySelector(".results .search-all");
const everything = document.querySelector(".results button:not(.search-all)");
const quickChips = document.querySelector(".quick-chips");
const activeChips = document.querySelector(".active-chips");
const showOlderBtn = document.querySelector(".show-older");
const rail = document.querySelector(".rail");

const INITIAL_RELEASE_LIMIT = 8;
let showingAllHistory = releases.length <= INITIAL_RELEASE_LIMIT;
let sortMode = "newest"; // "newest" | "oldest"
let matchMode = "open";  // "open" | "preserve"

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
let indexMeta;
let releaseList;

function ensureIndex() {
  if (groups) return groups;
  const topicCounts = new Map();
  const typeCounts = new Map();
  const dateSet = new Set();
  const buildSet = new Set();
  releaseList = [];

  groups = releases.map((release, releaseIndex) => {
    const titleRaw = release.querySelector("h2 a")?.textContent?.trim() ?? "";
    const metaRaw = release.querySelector("header .meta")?.textContent?.trim() ?? "";
    const summaryRaw = release.querySelector(".summary")?.textContent?.trim() ?? "";
    const buildMatch = /Build\s+(\d+)/i.exec(metaRaw);
    const buildNum = buildMatch ? Number(buildMatch[1]) : null;
    if (buildNum !== null) buildSet.add(buildNum);
    const date = release.querySelector("header .meta time")?.getAttribute("datetime") ?? "";
    if (date) dateSet.add(date);
    const releaseType = (release.dataset.type || "alpha").toLowerCase();
    typeCounts.set(releaseType, (typeCounts.get(releaseType) || 0) + 1);
    const hasHighlight = Boolean(release.querySelector(".highlights"));
    const hasScreenshot = Boolean(release.querySelector(".highlights .stage"));

    releaseList.push({
      id: release.id,
      version: titleRaw,
      build: buildNum,
      date,
    });

    const titleText = searchable(titleRaw);
    const metaText = searchable(metaRaw);
    const summaryText = searchable(summaryRaw);
    const releaseMetaText = [titleText, metaText, summaryText].filter(Boolean).join(" ");

    return {
      release,
      releaseIndex,
      releaseId: release.id.toLowerCase(),
      releaseVersion: titleRaw.toLowerCase(),
      releaseType,
      buildNum,
      date,
      hasHighlight,
      hasScreenshot,
      titleText,
      metaText,
      summaryText,
      releaseMetaText,
      groups: [...release.querySelectorAll(".group")].map((group) => {
        const groupKind = group.dataset.kind;
        return {
          group,
          kind: groupKind,
          count: group.querySelector(".count"),
          total: group.querySelector(".count")?.textContent,
          topics: [...group.querySelectorAll(".topic")].map((topic) => {
            const headingRaw = topic.querySelector("h4")?.textContent?.trim() ?? "";
            const headingText = searchable(headingRaw);
            const introRaw = [...topic.querySelectorAll("p")].map((e) => e.textContent).join(" ");
            const introText = searchable(introRaw);
            const items = [...topic.querySelectorAll("li")].map((item) => {
              const itemRaw = item.textContent ?? "";
              const itemText = searchable(itemRaw);
              return {
                item,
                ctx: {
                  fullText: `${headingText} ${itemText} ${releaseMetaText}`,
                  rawText: `${headingRaw} ${itemRaw} ${summaryRaw} ${titleRaw}`,
                  itemText,
                  topicText: headingText,
                  summaryText,
                  titleText,
                  metaText,
                  kind: groupKind,
                  releaseType,
                  releaseId: release.id.toLowerCase(),
                  releaseVersion: titleRaw.toLowerCase(),
                  releaseIndex,
                  buildNum,
                  date,
                  hasHighlight,
                  hasScreenshot,
                  hasCode: Boolean(item.querySelector("code")),
                  hasLink: Boolean(item.querySelector("a[href]")),
                },
              };
            });
            if (headingRaw) {
              topicCounts.set(headingRaw, (topicCounts.get(headingRaw) || 0) + (items.length || 1));
            }
            const topicCtx = {
              fullText: `${headingText} ${introText} ${releaseMetaText}`,
              rawText: `${headingRaw} ${introRaw} ${summaryRaw} ${titleRaw}`,
              itemText: introText,
              topicText: headingText,
              summaryText,
              titleText,
              metaText,
              kind: groupKind,
              releaseType,
              releaseId: release.id.toLowerCase(),
              releaseVersion: titleRaw.toLowerCase(),
              releaseIndex,
              buildNum,
              date,
              hasHighlight,
              hasScreenshot,
              hasCode: Boolean(topic.querySelector("p code")),
              hasLink: Boolean(topic.querySelector("p a[href]")),
            };
            return {
              topic,
              topicCtx,
              items,
            };
          }),
        };
      }),
    };
  });

  indexMeta = {
    topics: [...topicCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count })),
    types: [...typeCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count })),
    versions: releaseList,
    dates: [...dateSet].sort((a, b) => b.localeCompare(a)),
    builds: [...buildSet].sort((a, b) => b - a),
  };

  return groups;
}

let before;
let activeWords = [];
let matchCursor = -1;
let statusTimer;
let applyFrame = 0;
let typeTimer;

const { options, settle } = initSegmentedControl(filter.querySelector("fieldset"));

const autocomplete = initAutocomplete({
  input: filter.elements.find,
  container: filter.querySelector(".find-row"),
  getMeta: () => {
    ensureIndex();
    return indexMeta;
  },
  onApply: () => apply({ immediateStatus: true }),
});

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
  if (sortMode === "oldest") url.searchParams.set("sort", "oldest");
  else url.searchParams.delete("sort");
  if (matchMode === "preserve") url.searchParams.set("match", "preserve");
  else url.searchParams.delete("match");
  if (url.href !== location.href) history.replaceState(null, "", url);
}

function readUrl() {
  const params = new URLSearchParams(location.search);
  const q = params.get("q");
  const k = params.get("kind");
  const s = params.get("since");
  const h = params.get("hotfix");
  const sort = params.get("sort");
  const match = params.get("match");
  filter.elements.find.value = q ?? "";
  filter.elements.kind.value = k && validKinds.has(k) ? k : "all";
  if (filter.elements.since) filter.elements.since.value = s && links.has(s) ? s : "";
  if (filter.elements.hideHotfixes) filter.elements.hideHotfixes.checked = h === "0";
  sortMode = sort === "oldest" ? "oldest" : "newest";
  if (filter.elements.sort) filter.elements.sort.checked = sortMode === "oldest";
  matchMode = match === "preserve" ? "preserve" : "open";
}

let appliedSortOrder = "newest";
function applySortOrder() {
  if (!mainEl || appliedSortOrder === sortMode) return;
  appliedSortOrder = sortMode;
  const ordered = sortMode === "oldest" ? [...releases].reverse() : releases;
  const anchor = mainEl.querySelector(".show-older-wrap");
  for (const el of ordered) {
    if (anchor) mainEl.insertBefore(el, anchor);
    else mainEl.appendChild(el);
  }
}

function renderActiveChips(query, parsed, sinceId, hideHotfixes) {
  if (!activeChips) return;
  activeChips.innerHTML = "";
  const items = [];

  for (const chip of parsed.chips) {
    items.push({
      label: chip.label,
      negated: chip.negated,
      remove: () => {
        filter.elements.find.value = removeSpan(query, chip.start, chip.end);
        apply({ immediateStatus: true });
        filter.elements.find.focus();
      },
    });
  }

  if (sinceId) {
    const label = filter.elements.since?.selectedOptions?.[0]?.textContent?.trim() || sinceId;
    items.push({
      label: `Since ${label}`,
      negated: false,
      remove: () => {
        filter.elements.since.value = "";
        apply({ immediateStatus: true });
      },
    });
  }

  if (hideHotfixes) {
    items.push({
      label: "No hotfixes",
      negated: true,
      remove: () => {
        filter.elements.hideHotfixes.checked = false;
        apply({ immediateStatus: true });
      },
    });
  }

  if (sortMode === "oldest") {
    items.push({
      label: "Oldest first",
      negated: false,
      remove: () => {
        sortMode = "newest";
        if (filter.elements.sort) filter.elements.sort.checked = false;
        apply({ immediateStatus: true });
      },
    });
  }

  if (matchMode === "preserve") {
    items.push({
      label: "Keep groups collapsed",
      negated: false,
      remove: () => {
        matchMode = "open";
        apply({ immediateStatus: true });
      },
    });
  }

  activeChips.hidden = items.length === 0;
  for (const item of items) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `active-chip${item.negated ? " is-negated" : ""}`;
    btn.setAttribute("aria-label", `Remove filter ${item.label}`);
    const text = document.createElement("span");
    text.textContent = item.label;
    const x = document.createElement("span");
    x.className = "chip-x";
    x.setAttribute("aria-hidden", "true");
    x.textContent = "×";
    btn.append(text, x);
    btn.addEventListener("click", item.remove);
    activeChips.appendChild(btn);
  }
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
  if (sortMode === "oldest") parts.push("oldest first");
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
  const parsed = parseQuery(query);
  const { ast, highlight, hasQuery } = parsed;
  activeWords = highlight;
  matchCursor = -1;
  clearMatchFocus();

  const index = ensureIndex();
  const active = hasQuery || kind !== "all" || sinceIndex >= 0 || hideHotfixes || sortMode === "oldest";
  const starting = active && !before;
  if (active) before ??= new Map(index.flatMap((r) => r.groups.map(({ group }) => [group, group.open])));
  document.documentElement.classList.toggle("filtering", active);
  applySortOrder();

  let foundChanges = 0;
  let foundTry = 0;
  const kindCounts = { all: 0, new: 0, better: 0, fixed: 0, try: 0 };

  for (let rIdx = 0; rIdx < index.length; rIdx++) {
    const { release, releaseType, groups: inRelease } = index[rIdx];
    const excludedBySince = sinceIndex >= 0 && rIdx >= sinceIndex;
    const excludedByHotfix = hideHotfixes && releaseType === "hotfix";
    let any = false;
    for (const { group, kind: groupKind, count, total, topics } of inRelease) {
      let shown = 0;
      let inGroup = 0;
      const wanted = kind === "all" || groupKind === kind;
      for (const { topic, topicCtx, items } of topics) {
        let inTopic = 0;
        for (const { item, ctx } of items) {
          const ok = !ast || evalAst(ast, ctx, releaseList);
          item.hidden = !ok;
          if (ok) inTopic++;
        }
        const topicOk = !ast || inTopic > 0 || (items.length === 0 && evalAst(ast, topicCtx, releaseList));
        topic.hidden = !topicOk;
        if (topicOk) shown++;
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
      if (matchMode === "open" && (starting || (active && wasHidden))) group.open = true;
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
  renderActiveChips(query, parsed, sinceId, hideHotfixes);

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
let searchHelpTimer;
let restoreSearchHelpFocus = true;

function closeSearchHelp(restoreFocus = true) {
  if (!searchHelp?.open) return;
  restoreSearchHelpFocus = restoreFocus;
  if (reducedMotion.matches) {
    clearTimeout(searchHelpTimer);
    searchHelp.classList.remove("is-closing");
    searchHelp.close();
    return;
  }
  if (searchHelp.classList.contains("is-closing")) return;
  searchHelp.classList.add("is-closing");
  searchHelpTimer = setTimeout(() => {
    searchHelp.classList.remove("is-closing");
    searchHelp.close();
  }, 200);
}

function toggleSearchHelp(force) {
  if (!searchHelp) return;
  const shouldOpen = force ?? !searchHelp.open;
  if (shouldOpen && !searchHelp.open) {
    clearTimeout(searchHelpTimer);
    searchHelp.classList.remove("is-closing");
    searchHelp.setAttribute("aria-modal", "true");
    // Use non-modal show() so iOS Safari keeps floating status/toolbars transparent.
    searchHelp.show();
    searchHelpBtn?.setAttribute("aria-expanded", "true");
    searchHelp.querySelector(".search-help-close")?.focus({ preventScroll: true });
  } else if (!shouldOpen && searchHelp.open) {
    closeSearchHelp();
  }
}

if (searchHelp && searchHelpBtn) {
  searchHelpBtn.addEventListener("click", () => toggleSearchHelp());
  searchHelp.querySelector(".search-help-close")?.addEventListener("click", closeSearchHelp);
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
    closeSearchHelp(false);
    filter.elements.find.value = example.dataset.example;
    filter.elements.kind.value = "all";
    apply({ immediateStatus: true });
    filter.elements.find.focus();
  });
  searchHelp.addEventListener("close", () => {
    clearTimeout(searchHelpTimer);
    searchHelp.classList.remove("is-closing");
    searchHelp.removeAttribute("aria-modal");
    searchHelpBtn.setAttribute("aria-expanded", "false");
    if (restoreSearchHelpFocus) searchHelpBtn.focus({ preventScroll: true });
    restoreSearchHelpFocus = true;
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && searchHelp.open) {
      event.preventDefault();
      closeSearchHelp();
    }
  });

  document.addEventListener("click", (event) => {
    if (!searchHelp.open || searchHelp.classList.contains("is-closing")) return;
    if (searchHelp.contains(event.target) || event.target.closest?.(".search-help-btn")) return;
    event.preventDefault();
    closeSearchHelp();
  });

  // Hold the page still behind the open dialog while letting the card itself scroll.
  const holdSearchHelp = (event) => {
    if (!searchHelp.open || event.ctrlKey) return;
    const card = searchHelp.querySelector(".search-help-card");
    const inCard = card && card.contains(event.target) && card.scrollHeight > card.clientHeight;
    if (!inCard) event.preventDefault();
  };
  document.addEventListener("touchmove", holdSearchHelp, { passive: false });
  document.addEventListener("wheel", holdSearchHelp, { passive: false });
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
  if (event.key === "Escape") {
    if (autocomplete.isOpen()) return;
    if (filter.elements.find.value) {
      event.preventDefault();
      filter.elements.find.value = "";
      apply({ immediateStatus: true });
    }
  } else if (event.key === "Enter" && matchMedia("(hover: hover)").matches && filter.elements.find.value.trim()) {
    if (autocomplete.hasActive()) return;
    event.preventDefault();
    autocomplete.close();
    jumpToMatch(event.shiftKey ? -1 : 1);
  }
});

function clear() {
  filter.reset();
  sortMode = "newest";
  matchMode = "open";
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
  autocomplete.close();
  filter.elements.find.blur();
});

filter.addEventListener("input", (event) => {
  const isTyping = event.target === filter.elements.find;
  const isKind = event.target.name === "kind";
  const isSort = event.target.name === "sort";
  clearTimeout(typeTimer);
  if (isSort) {
    sortMode = event.target.checked ? "oldest" : "newest";
    apply({ immediateStatus: true });
    animateMainSwap();
  } else if (isKind) {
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
    filter.elements.find.focus();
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
  filter.elements.hideHotfixes?.checked ||
  sortMode === "oldest" ||
  matchMode === "preserve"
) apply({ updateUrl: false });
if (location.hash && revealHashTarget(location.hash)) {
  requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView());
}
addEventListener("pageshow", (event) => {
  if (!event.persisted) return;
  readUrl();
  apply({ updateUrl: false });
});
