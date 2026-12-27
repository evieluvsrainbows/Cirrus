/**
 * @file Interactive enhancements for Cirrus's What's New page (`/whats-new/`).
 *
 * The page is fully readable and navigable without JavaScript; this script
 * progressively enhances it with:
 *   1. Scroll-spy highlighting for the active release in the version list.
 *   2. Instant multi-word text search and change-kind filtering with shareable
 *      URL query parameters (`?q=...&kind=...`).
 *   3. Non-destructive match highlighting via the CSS Custom Highlight API.
 *   4. Expand all / Collapse all controls synced with manual `<details>` toggles.
 *   5. Per-release "Copy link" buttons and a mobile "↑ Filter & versions" pill.
 *   6. Opt-in Chromium SVG refraction lens detection (`.has-glass-lens`).
 *   7. Keyboard shortcuts (`/` to focus search, `Escape` to clear it).
 *   8. A draggable, rAF-throttled Liquid Glass segmented control with optional
 *      Vibration API haptics on supporting browsers.
 *
 * Expected DOM contract:
 *   - `.versions a`              Version navigation links targeting `#<release-id>`.
 *   - `.release`                 Release `<article>` elements with `.group` `<details>`.
 *   - `.filter`                  Search `<form>` containing `input[name="find"]`
 *                                and radio `fieldset` (`input[name="kind"]`).
 *   - `.results p`, `.results button`  Live status region and "Show everything" button.
 *   - Optional: `.toggle-all`, `.copy-link[data-copy-url]`, `.jump-top`, `.rail`.
 *
 * External dependency:
 *   - Uses the global `announce(message)` helper from `site.js` when present
 *     for polite screen-reader feedback on copy actions.
 */

// =============================================================================
// 1. Version Scroll-Spy & TOC Reveal
// =============================================================================

/** @type {Map<string, HTMLAnchorElement>} Maps release element IDs to their TOC link. */
const links = new Map([...document.querySelectorAll(".versions a")].map((a) => [a.hash.slice(1), a]));

/** @type {HTMLElement[]} All release `<article>` elements in document order (newest first). */
const releases = [...document.querySelectorAll(".release")];

/** Guards against scheduling more than one `mark()` pass per animation frame. */
let queued = false;

/**
 * Updates `aria-current="true"` on the version list link corresponding to the
 * release currently being read.
 *
 * Selection rule:
 *   - If scrolled to the very bottom (within 2 px tolerance), highlight the last
 *     visible release so short trailing releases can still become active.
 *   - Otherwise, highlight the last visible release whose top edge has crossed
 *     the upper third of the viewport, falling back to the first visible release.
 */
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

/**
 * Scrolls the `.versions` container minimally so the active link stays visible:
 * horizontally on narrow viewports (pill strip) and vertically on short desktop
 * viewports (sticky sidebar rail).
 *
 * @param {HTMLAnchorElement} link - The newly active TOC anchor.
 */
function reveal(link) {
  const list = link.closest(".versions");
  const box = list.getBoundingClientRect(), item = link.getBoundingClientRect();
  if (item.left < box.left || item.right > box.right - 40) list.scrollLeft += item.left - box.left - 20;
  if (item.top < box.top) list.scrollTop += item.top - box.top - 4;
  else if (item.bottom > box.bottom) list.scrollTop += item.bottom - box.bottom + 4;
}

/**
 * Schedules a single `mark()` call on the next animation frame.
 */
function queue() {
  if (!queued) requestAnimationFrame(mark);
  queued = true;
}

addEventListener("scroll", queue, { passive: true });
addEventListener("resize", queue);
// Opening or closing a `<details>` group shifts the vertical offsets of releases below it.
new ResizeObserver(queue).observe(document.getElementById("main") || document.body);
mark();

// =============================================================================
// 2. Search & Kind Filtering
// =============================================================================
//
//   - Every positive term (word or quoted `"exact phrase"`) must match (AND logic).
//   - Negated terms (`-word` or `-"phrase"`) exclude matching items/topics.
//   - Matching is case-, quote-, diacritic-, and Mac-shortcut-insensitive
//     (e.g. `cmd+c`, `⌘c`, and `command-c` all match `Command-C`).
//   - Release metadata (version name, build number, date, summary) is indexed too.
//   - A topic whose `<h4>` heading or intro `<p>` text matches by itself is shown
//     in full (unless excluded by a negated term).
//   - Individual `<li>` items match against combined topic heading + item text.

/** @type {HTMLFormElement} */
const filter = document.querySelector(".filter");

/** @type {HTMLElement} Polite `role="status"` element announcing filter results. */
const summary = document.querySelector(".results p");

/** @type {HTMLButtonElement | null} One-tap recovery button shown when another kind has matches. */
const searchAll = document.querySelector(".results .search-all");

/** @type {HTMLButtonElement} "Show everything" reset button shown while filtering. */
const everything = document.querySelector(".results button:not(.search-all)");

/** @type {HTMLElement | null} Suggested search chips shown when a query returns zero matches. */
const quickChips = document.querySelector(".quick-chips");

/** Allowed values for the `?kind=` URL query parameter. */
const validKinds = new Set(["all", "new", "better", "fixed", "try"]);

/** Singular/plural display labels for each filter kind. */
const kindNames = {
  new: ["new feature", "new features"],
  better: ["improvement", "improvements"],
  fixed: ["bug fix", "bug fixes"],
  all: ["change", "changes"],
  try: ["thing to try", "things to try"],
};

/**
 * Formats a count with its singular or plural noun.
 *
 * @param {number} n - Item count.
 * @param {[string, string]} forms - Tuple of `[singular, plural]`.
 * @returns {string}
 */
const plural = (n, [one, many]) => `${n} ${n === 1 ? one : many}`;

/**
 * Normalizes typographic quotes, diacritics, and letter casing for matching.
 *
 * @param {string} text - Raw text to normalize.
 * @returns {string}
 */
const plain = (text) => text
  .replace(/[\u2018\u2019]/g, "'")
  .replace(/[\u201c\u201d]/g, '"')
  .normalize("NFD")
  .replace(/\p{Diacritic}/gu, "")
  .toLowerCase();

/**
 * Normalizes text for search indexing and query matching by also folding Mac
 * shortcut symbols/aliases (`⌘`/`cmd` → `command`, `⇧` → `shift`, etc.) and
 * replacing separator punctuation (`-`, `+`) with spaces.
 *
 * @param {string} text - Raw text or query term.
 * @returns {string}
 */
const searchable = (text) => plain(text)
  .replace(/⌘/g, " command ")
  .replace(/⇧/g, " shift ")
  .replace(/⌥/g, " option ")
  .replace(/⌃/g, " control ")
  .replace(/\bcmd\b/g, "command")
  .replace(/\bopt\b/g, "option")
  .replace(/\bctrl\b/g, "control")
  .replace(/[-+]/g, " ")
  .replace(/\s+/g, " ")
  .trim();

/**
 * Parses a raw search string into positive terms, negated terms, and highlight terms.
 * Supports `"quoted phrases"` and `-negation` (`-word`, `-"phrase"`).
 *
 * @param {string} raw - Raw trimmed search input value.
 * @returns {{ include: string[], exclude: string[], highlight: string[] }}
 */
function parseQuery(raw) {
  const include = [], exclude = [], highlight = [];
  const tokenPattern = /(-?)"([^"]+)"|(-?\S+)/g;
  let match;
  while ((match = tokenPattern.exec(raw))) {
    const isNegated = (match[1] || "").startsWith("-") || (!match[2] && match[3].startsWith("-"));
    const body = match[2] ?? (isNegated ? match[3].slice(1) : match[3]);
    const term = searchable(body);
    if (!term) continue;
    if (isNegated) {
      exclude.push(term);
    } else {
      include.push(term);
      // Keep plain normalized terms for highlighting; allow 1-char symbols/quoted chars.
      const hi = plain(body).trim();
      if (hi && (hi.length >= 2 || Boolean(match[2]) || /[^\w\s]/.test(hi))) highlight.push(hi);
    }
  }
  return { include, exclude, highlight };
}

/**
 * Normalizes a string with `plain()` while recording a UTF-16 index map back to
 * the original string when lowercasing changes string length (for example,
 * `U+0130` "İ" expands to two UTF-16 code units).
 *
 * Fast path: when normalized length equals raw length, returns `offsets: null`
 * so callers can index directly into the text node without extra allocation.
 *
 * @param {string} raw - Original text node content.
 * @returns {{ text: string, offsets: number[] | null }}
 */
function normalizeWithOffsets(raw) {
  const quick = plain(raw);
  if (quick.length === raw.length) return { text: quick, offsets: null };
  let text = "";
  const offsets = [];
  for (let i = 0; i < raw.length; ) {
    const cp = raw.codePointAt(i);
    const ch = raw.slice(i, i + (cp > 0xffff ? 2 : 1));
    const norm = plain(ch);
    for (let j = 0; j < norm.length; j++) offsets.push(i);
    text += norm;
    i += ch.length;
  }
  offsets.push(raw.length);
  return { text, offsets };
}

/**
 * Lazily-built index of releases → groups → topics → list items so readers who
 * never search avoid synchronous Unicode normalization on page load.
 */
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

/** Index of the currently focused match for `Enter` / `Shift+Enter` stepping. */
let matchCursor = -1;

/** Clears the `.current-match` highlight from the previously stepped match. */
function clearMatchFocus() {
  document.querySelector(".current-match")?.classList.remove("current-match");
}

/**
 * Steps forward or backward through visible matching items inside open groups.
 *
 * @param {1 | -1} direction - `1` for next match, `-1` for previous match.
 */
function jumpToMatch(direction = 1) {
  const candidates = [...document.querySelectorAll(".release:not([hidden]) .group[open] .topic:not([hidden]) li:not([hidden])")];
  if (!candidates.length) return;
  clearMatchFocus();
  matchCursor = (matchCursor + direction + candidates.length) % candidates.length;
  const target = candidates[matchCursor];
  target.classList.add("current-match");
  target.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "center" });
}

/** @type {Map<HTMLDetailsElement, boolean> | undefined} Snapshot of open states prior to filtering. */
let before;

/** @type {string[]} Normalized words of the active search query (used for re-highlighting on toggle). */
let activeWords = [];

/** @type {HTMLButtonElement | null} Button to reveal older releases beyond the initial page size. */
const showOlderBtn = document.querySelector(".show-older");

/** Number of releases shown before folding older history behind "Show older releases". */
const INITIAL_RELEASE_LIMIT = 8;

/** Whether the user has expanded all older releases beyond `INITIAL_RELEASE_LIMIT`. */
let showingAllHistory = releases.length <= INITIAL_RELEASE_LIMIT;

/**
 * Mirrors the current search query, kind filter, since-version, and hotfix toggle
 * into the URL query string via `history.replaceState`.
 *
 * @param {string} query - Trimmed search query.
 * @param {string} kind - Selected radio value (`all`, `new`, `better`, `fixed`, `try`).
 */
function syncUrl(query, kind) {
  const url = new URL(location.href);
  if (query) url.searchParams.set("q", query);
  else url.searchParams.delete("q");
  if (kind !== "all") url.searchParams.set("kind", kind);
  else url.searchParams.delete("kind");
  const since = filter.elements.since?.value || "";
  if (since) url.searchParams.set("since", since);
  else url.searchParams.delete("since");
  const hideHotfixes = Boolean(filter.elements.hideHotfixes?.checked);
  if (hideHotfixes) url.searchParams.set("hotfix", "0");
  else url.searchParams.delete("hotfix");
  if (url.href !== location.href) history.replaceState(null, "", url);
}

/**
 * Reads `?q=`, `?kind=`, `?since=`, and `?hotfix=0` from `location.search` and
 * writes them back into the form controls.
 */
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

/**
 * Builds the human-readable summary sentence for the current filter result.
 *
 * @param {boolean} active - Whether any text query or non-`all` kind filter is active.
 * @param {string} query - Raw trimmed search query for display.
 * @param {string} kind - Selected kind filter.
 * @param {number} foundChanges - Visible change count across `new`, `better`, and `fixed`.
 * @param {number} foundTry - Visible item count in `try` ("What to try") groups.
 * @returns {string} Empty string when no filter is active.
 */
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

/** Pending timer ID for debounced `role="status"` announcements while typing. */
let statusTimer;

/**
 * Updates the polite live region immediately (clicks, clears, URL restore) or
 * after a 250 ms debounce (typing) to avoid chattering on every keystroke.
 *
 * @param {string} text - Status sentence to display and announce.
 * @param {boolean} [immediate=true] - Skip debouncing when `true`.
 */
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

/** Pending `requestAnimationFrame` ID when pill taps defer `apply()` by one frame. */
let applyFrame = 0;

/**
 * Filters releases, groups, topics, and list items to match the current form state.
 * Also manages:
 *   - Snapshotting/restoring each group's pre-filter `open` state.
 *   - Auto-expanding matching groups only when entering filter mode or when a
 *     previously hidden group becomes visible (preserving manual collapses).
 *   - Hiding TOC links for releases with no matches.
 *   - Updating group counts (handling paragraph-only matches gracefully).
 *   - Triggering URL sync, match highlights, Expand/Collapse label, and scroll-spy.
 *
 * @param {{ updateUrl?: boolean, immediateStatus?: boolean }} [options]
 */
function apply({ updateUrl = true, immediateStatus = true } = {}) {
  // Cancel any pending debounced keystroke or deferred pill-tap frame so neither can overwrite this run.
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

  let foundChanges = 0, foundTry = 0;
  const kindCounts = { all: 0, new: 0, better: 0, fixed: 0, try: 0 };

  for (let rIdx = 0; rIdx < index.length; rIdx++) {
    const { release, meta, groups: inRelease } = index[rIdx];
    const excludedBySince = sinceIndex >= 0 && rIdx >= sinceIndex;
    const excludedByHotfix = hideHotfixes && release.dataset.type === "hotfix";
    const metaMatch = include.length > 0 && matches(meta);
    let any = false;
    for (const { group, count, total, topics } of inRelease) {
      let shown = 0, inGroup = 0;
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
      // Open only on first activation or when a previously hidden group appears,
      // so manually collapsed groups stay closed while refining a search.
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

  // Update per-kind match badges and dim empty tabs while a search query is active.
  for (const option of options) {
    const val = option.control.value;
    const n = kindCounts[val] ?? 0;
    option.classList.toggle("is-empty", hasQuery && n === 0);
    if (hasQuery) option.setAttribute("data-count", String(n));
    else option.removeAttribute("data-count");
  }

  // Offer one-tap recovery when the selected kind has no matches but other kinds do.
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
// 3. Match Highlighting (CSS Custom Highlight API)
// =============================================================================

/**
 * Highlights matching search terms using `CSS.highlights` without mutating DOM
 * nodes (keeping screen-reader text and native selection intact).
 *
 * Skips single-character terms and collapsed `<details>` groups to keep typing
 * responsive as release history grows.
 *
 * @param {string[]} words - Normalized query words from `apply()`.
 */
function highlightElement(element, words, marks) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const { text, offsets } = normalizeWithOffsets(node.data);
    const spans = [];
    for (const word of words) {
      for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) {
        const start = offsets ? offsets[at] : at;
        const end = offsets ? offsets[Math.min(at + word.length, offsets.length - 1)] : at + word.length;
        if (end > start && end <= node.data.length) spans.push([start, end]);
      }
    }
    if (!spans.length) continue;
    // Sort and merge overlapping/adjacent intervals to prevent double-opacity tinting.
    spans.sort((a, b) => a[0] - b[0]);
    const merged = [spans[0]];
    for (let i = 1; i < spans.length; i++) {
      const last = merged.at(-1);
      if (spans[i][0] <= last[1]) last[1] = Math.max(last[1], spans[i][1]);
      else merged.push(spans[i]);
    }
    for (const [start, end] of merged) {
      const range = new Range();
      range.setStart(node, start);
      range.setEnd(node, end);
      marks.add(range);
    }
  }
}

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

// Re-apply highlights when a collapsed group is reopened manually while filtering,
// and keep Expand/Collapse labels synchronized.
// Capture phase is required because `<details>` `toggle` events do not bubble.
document.getElementById("main")?.addEventListener("toggle", (event) => {
  if (!event.target.classList.contains("group")) return;
  if (activeWords.length && event.target.open) paint(activeWords);
  syncToggleAll();
  syncReleaseToggles();
}, true);

// =============================================================================
// 4b. Per-Release Expand / Collapse Controls
// =============================================================================

const releaseToggles = [...document.querySelectorAll(".release-toggle")];

function syncReleaseToggles() {
  for (const button of releaseToggles) {
    const release = document.getElementById(button.dataset.release);
    if (!release) continue;
    const shown = [...release.querySelectorAll(".group:not([hidden])")];
    button.hidden = shown.length <= 1;
    if (button.hidden) continue;
    const allOpen = shown.every((g) => g.open);
    button.textContent = allOpen ? "Collapse all" : "Expand all";
  }
}

for (const button of releaseToggles) {
  button.addEventListener("click", () => {
    const release = document.getElementById(button.dataset.release);
    if (!release) return;
    const shown = [...release.querySelectorAll(".group:not([hidden])")];
    const shouldOpen = !shown.every((g) => g.open);
    for (const g of shown) g.open = shouldOpen;
    if (shouldOpen && activeWords.length) paint(activeWords);
    syncToggleAll();
    syncReleaseToggles();
  });
}
syncReleaseToggles();

// =============================================================================
// 4c. Copy Release Notes as Markdown (via lazy-fetched releases.json)
// =============================================================================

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
      if (typeof announce === "function") announce("Release notes copied as Markdown");
    } catch {
      if (typeof announce === "function") announce("Couldn’t copy Markdown automatically.");
    }
    clearTimeout(reset);
    reset = setTimeout(() => button.classList.remove("copied"), 1800);
  });
}

// =============================================================================
// 4d. Unseen / "New since your last visit" Badge (local-only via localStorage)
// =============================================================================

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
      heading.insertBefore(badge, heading.querySelector(".copy-link"));
    }
  }
  if (latestId) localStorage.setItem(LAST_SEEN_KEY, latestId);
} catch { /* localStorage disabled or unavailable */ }

// =============================================================================
// 4e. Show Older Releases Fold
// =============================================================================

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

// =============================================================================
// 4. Group Expand / Collapse Controls
// =============================================================================

/** @type {HTMLButtonElement | null} */
const toggleAll = document.querySelector(".toggle-all");

/**
 * Returns all currently visible change-group `<details>` elements.
 *
 * @returns {HTMLDetailsElement[]}
 */
function visibleGroups() {
  return [...document.querySelectorAll(".release:not([hidden]) .group:not([hidden])")];
}

/**
 * Synchronizes the `.toggle-all` button's visibility, label, and `aria-pressed`
 * state with whether all visible groups are currently expanded.
 */
function syncToggleAll() {
  if (!toggleAll) return;
  const shown = visibleGroups();
  toggleAll.hidden = shown.length === 0;
  if (!shown.length) return;
  const allOpen = shown.every((g) => g.open);
  toggleAll.textContent = allOpen ? "Collapse all" : "Expand all";
  toggleAll.setAttribute("aria-pressed", String(allOpen));
}

if (toggleAll) {
  toggleAll.addEventListener("click", () => {
    const shown = visibleGroups();
    const shouldOpen = !shown.every((g) => g.open);
    for (const g of shown) g.open = shouldOpen;
    if (shouldOpen && activeWords.length) paint(activeWords);
    syncToggleAll();
  });
  syncToggleAll();
}

// =============================================================================
// 5. Per-Release Copy Link Buttons
// =============================================================================

for (const button of document.querySelectorAll(".copy-link")) {
  // Remain hidden when the Clipboard API is unavailable (e.g. insecure contexts).
  if (!navigator.clipboard) continue;
  let reset;
  button.hidden = false;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copyUrl);
      button.classList.add("copied");
      if (typeof announce === "function") announce("Release link copied to clipboard");
    } catch {
      if (typeof announce === "function") announce("Couldn’t copy the release link automatically.");
    }
    clearTimeout(reset);
    reset = setTimeout(() => button.classList.remove("copied"), 1800);
  });
}

// =============================================================================
// 6. Mobile Jump-Back Button
// =============================================================================

/** @type {HTMLButtonElement | null} */
const jumpTop = document.querySelector(".jump-top");

/** @type {HTMLElement | null} */
const rail = document.querySelector(".rail");

if (jumpTop && rail) {
  const mobileQuery = matchMedia("(max-width: 56rem)");
  /** Reveals the floating pill only on narrow screens once the filter rail scrolls out of view. */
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

// =============================================================================
// 7. Chromium SVG Refraction Lens Detection
// =============================================================================
//
// Only Chromium reliably supports `backdrop-filter: url(#glass-lens)` with
// `<feDisplacementMap>`. WebKit/Safari (see WebKit Bug 245510) and Firefox
// ignore or break on it, so they receive the pure-CSS Liquid Glass fallback.
// iOS Chrome (`CriOS`) and iOS Firefox (`FxiOS`) use WebKit and are excluded.
if (window.chrome && /Chrome|Chromium|Edg/.test(navigator.userAgent) && !/CriOS|FxiOS/.test(navigator.userAgent)) {
  document.documentElement.classList.add("has-glass-lens");
}

// =============================================================================
// 8. Keyboard Shortcuts
// =============================================================================

// Press `/` (outside editable fields) to jump into the search box.
document.addEventListener("keydown", (event) => {
  if (event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey) {
    const target = event.target;
    if (target.closest?.("input, textarea, select, [contenteditable]")) return;
    event.preventDefault();
    filter.elements.find.focus();
  }
});

// Press `Escape` inside a non-empty search box to clear the query immediately.
// Press `Enter` / `Shift+Enter` on desktop to step through matching items.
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

// =============================================================================
// 9. Draggable Segmented Filter Control
// =============================================================================
//
// The change-kind selector is a row of native radio buttons rendered with a
// sliding Liquid Glass thumb (`fieldset.slides::before`). Users can tap, use
// arrow keys, or drag the thumb smoothly across segments.
//
// Performance design (especially for 120 Hz Mobile Safari):
//   - Caches `fieldset.getBoundingClientRect().left` on `pointerdown` so
//     `pointermove` never triggers forced layout.
//   - Coalesces `pointermove` updates with `requestAnimationFrame`.
//   - Disables CSS transitions while dragging (`.dragging`) so the thumb tracks
//     the finger 1:1 without retargeting jitter; uses a one-time `.catching`
//     ease-in only when dragging starts outside the thumb.
//   - Defers DOM filtering (`apply()`) by one frame on tap so the thumb begins
//     gliding on frame 0.

/** @type {HTMLFieldSetElement} */
const kinds = filter.querySelector("fieldset");

/** @type {HTMLLabelElement[]} Radio `<label>` options inside the segmented control. */
const options = [...kinds.querySelectorAll("label")];

/**
 * Active pointer drag state, or `undefined` when idle.
 * @type {{
 *   id: number,
 *   left: number,
 *   start: number,
 *   offset: number,
 *   spots: Array<{ center: number, width: number }>,
 *   moved: boolean,
 *   onThumb: boolean,
 *   over?: number,
 * } | undefined}
 */
let drag;

/** Timestamp of the most recent completed drag, used to suppress trailing click events. */
let dragEnded = -Infinity;

/** Feature check for the Vibration API (supported on Android Chrome, absent on iOS WebKit). */
const canVibrate = typeof navigator.vibrate === "function";

/**
 * Fires a subtle haptic tick on browsers supporting the Vibration API.
 *
 * @param {number} [ms=8] - Vibration duration in milliseconds.
 */
function haptic(ms = 8) {
  if (!canVibrate) return;
  try {
    navigator.vibrate(ms);
  } catch { /* ignore unsupported haptic errors */ }
}

/** Returns the index of the currently checked segment option. */
const chosen = () => options.findIndex((option) => option.control.checked);

/**
 * Computes the pointer's horizontal offset relative to the fieldset's left edge.
 *
 * @param {PointerEvent} event - Pointer event.
 * @param {number} [left] - Cached left coordinate to avoid layout reads during drag.
 * @returns {number}
 */
const across = (event, left = kinds.getBoundingClientRect().left) => event.clientX - left;

/** Pending rAF handle for coalesced drag updates. */
let dragFrame = 0;

/** Latest pointer X coordinate waiting to be rendered by `dragFrame`. */
let pendingX = 0;

/** Timer that removes the one-time `.catching` transition after a drag starts off-thumb. */
let catchTimer;

/**
 * Measures the center X and width of every option relative to the fieldset.
 *
 * @returns {Array<{ center: number, width: number }>}
 */
function measure() {
  const { left } = kinds.getBoundingClientRect();
  return options.map((option) => {
    const box = option.getBoundingClientRect();
    return { center: box.left - left + box.width / 2, width: box.width };
  });
}

/**
 * Moves and resizes the sliding thumb via CSS custom properties.
 *
 * @param {{ center: number, width: number }} spot - Target center offset and width in pixels.
 */
function place({ center, width }) {
  kinds.style.setProperty("--thumb-x", `${center - width / 2}px`);
  kinds.style.setProperty("--thumb-width", `${width}px`);
}

/** Snaps the thumb to match the currently checked option. */
function settle() {
  place(measure()[chosen()]);
}

/**
 * Positions the thumb at pointer offset `x`, linearly interpolating its width
 * between adjacent segment widths, and updates `.over` highlight and haptics.
 *
 * @param {number} x - Pointer X offset relative to the fieldset's left edge.
 */
function follow(x) {
  const { spots } = drag;
  const center = Math.min(Math.max(x - drag.offset, spots[0].center), spots.at(-1).center);
  const next = Math.max(1, spots.findIndex((spot) => spot.center >= center));
  const from = spots[next - 1], to = spots[next];
  const progress = (center - from.center) / (to.center - from.center);
  place({ center, width: from.width + (to.width - from.width) * progress });
  const over = progress < .5 ? next - 1 : next;
  if (over !== drag.over) {
    if (drag.over !== undefined) haptic(6);
    drag.over = over;
  }
  options.forEach((option, i) => option.classList.toggle("over", i === drag.over));
}

/**
 * Ends the active drag, flushing any pending rAF position first so quick flicks
 * commit to the right segment.
 *
 * @param {boolean} choose - When `true`, commits the hovered option; otherwise cancels.
 */
function drop(choose) {
  if (dragFrame) {
    cancelAnimationFrame(dragFrame);
    dragFrame = 0;
    if (drag.moved) follow(pendingX);
  }
  clearTimeout(catchTimer);
  const { moved, over } = drag;
  drag = undefined;
  kinds.classList.remove("held", "dragging", "catching");
  for (const option of options) option.classList.remove("over");
  if (!moved) return;
  dragEnded = performance.now();
  if (!choose || over === chosen()) return settle();
  const { control } = options[over];
  control.checked = true;
  // Keep keyboard arrow-key navigation anchored at the newly chosen option.
  // `focusVisible: false` avoids showing a focus ring after a pointer drag (supported in Firefox).
  if (kinds.contains(document.activeElement)) control.focus({ preventScroll: true, focusVisible: false });
  control.dispatchEvent(new Event("input", { bubbles: true }));
}

kinds.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  if (drag) drop(false);
  dragEnded = -Infinity;
  const left = kinds.getBoundingClientRect().left;
  const x = across(event, left), spots = measure(), { center, width } = spots[chosen()];
  const onThumb = Math.abs(x - center) <= width / 2;
  // Dragging from the thumb preserves grab offset; dragging from elsewhere glides it to the pointer.
  drag = { id: event.pointerId, left, start: x, offset: onThumb ? x - center : 0, spots, moved: false, onThumb };
  kinds.classList.toggle("held", onThumb);
});

// Listen on `window` so releasing outside the control before crossing the drag threshold still cleans up.
addEventListener("pointermove", (event) => {
  if (event.pointerId !== drag?.id) return;
  // Pointer button was released outside the browser window or inside a native menu.
  if (!event.buttons) return drop(false);
  const x = across(event, drag.left);
  if (!drag.moved) {
    // Below 5 px is treated as a tap and handled natively by the radio inputs.
    if (Math.abs(x - drag.start) < 5) return;
    drag.moved = true;
    kinds.setPointerCapture(event.pointerId);
    kinds.classList.add("held", "dragging");
    // Only animate the initial catch-up when dragging from outside the thumb, then track 1:1.
    if (!drag.onThumb) {
      kinds.classList.add("catching");
      clearTimeout(catchTimer);
      catchTimer = setTimeout(() => kinds.classList.remove("catching"), 110);
    }
  }
  pendingX = x;
  if (!dragFrame) {
    dragFrame = requestAnimationFrame(() => {
      dragFrame = 0;
      if (drag?.moved) follow(pendingX);
    });
  }
});

addEventListener("pointerup", (event) => { if (event.pointerId === drag?.id) drop(true); });
// Cancel cleanly if the browser takes over the gesture (e.g. vertical scrolling).
addEventListener("pointercancel", (event) => { if (event.pointerId === drag?.id) drop(false); });

// Suppress the synthetic click event fired right after a drag completes.
// Keyboard arrow-key selections also fire click events, but with `event.detail === 0`.
kinds.addEventListener("click", (event) => {
  if (event.detail && performance.now() - dragEnded < 300) event.preventDefault();
}, true);

// Re-measure options whenever the fieldset or any label resizes (viewport changes, font scaling, etc.).
// First measurement enables `.slides` while `.still` suppresses the initial jump animation.
const resized = new ResizeObserver(() => {
  if (drag?.moved) return void (drag.spots = measure());
  kinds.classList.add("still");
  settle();
  kinds.classList.add("slides");
  requestAnimationFrame(() => kinds.classList.remove("still"));
});
for (const element of [kinds, ...options]) resized.observe(element);

// =============================================================================
// 10. Event Wiring, Hash Navigation & bfcache Restoration
// =============================================================================

/** Resets the search box and kind filter to defaults and re-applies filtering. */
function clear() {
  filter.reset();
  apply();
}

// Dismiss the mobile keyboard when pressing Return/Search in the input.
filter.addEventListener("submit", (event) => {
  event.preventDefault();
  filter.elements.find.blur();
});

/** Debounce timer for text typing so rapid keystrokes stay smooth on mobile. */
let typeTimer;

/**
 * Runs a filter update inside `document.startViewTransition()` when supported
 * and motion is enabled, falling back cleanly to a synchronous call.
 * Scoped to `#main` (`wn-main`) with sequential fade-out/fade-in in CSS.
 *
 * @param {() => void} fn - DOM update callback.
 */
function withViewTransition(fn) {
  if (typeof document.startViewTransition === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    document.startViewTransition(fn);
  } else {
    fn();
  }
}

filter.addEventListener("input", (event) => {
  const isTyping = event.target === filter.elements.find;
  const isKind = event.target.name === "kind";
  clearTimeout(typeTimer);
  if (isKind) {
    haptic(8);
    // Start the thumb slide immediately before DOM filtering runs on the next frame.
    settle();
    cancelAnimationFrame(applyFrame);
    applyFrame = requestAnimationFrame(() => {
      applyFrame = 0;
      withViewTransition(() => apply({ immediateStatus: true }));
    });
  } else if (!isTyping) {
    withViewTransition(() => apply({ immediateStatus: true }));
  } else if (!filter.elements.find.value.trim()) {
    apply({ immediateStatus: true });
  } else {
    typeTimer = setTimeout(() => apply({ immediateStatus: false }), 80);
  }
  // On desktop, jump back up to the top of the filtered results if scrolled past them.
  const main = document.getElementById("main");
  if (matchMedia("(min-width: 56.0625rem)").matches && main.getBoundingClientRect().top < 0) main.scrollIntoView({ behavior: "instant" });
});

if (searchAll) {
  searchAll.addEventListener("click", () => {
    filter.elements.kind.value = "all";
    withViewTransition(() => apply({ immediateStatus: true }));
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
  // Return focus to the filter bar after the button hides. Avoid focusing the text
  // input on touchscreens so the software keyboard doesn't pop open unexpectedly.
  const isTouch = matchMedia("(hover: none)").matches;
  const next = isTouch ? filter.elements.kind[0] : filter.elements.find;
  next.focus({ preventScroll: true });
  if (isTouch && rail && rail.getBoundingClientRect().bottom < 0) {
    rail.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
  }
});

/**
 * Reveals an element targeted by a `#hash` link: unfolds older releases, clears
 * active filters if the owning release is hidden, and opens any enclosing `<details>`.
 *
 * @param {string} hash - Fragment identifier (with or without leading `#`).
 * @returns {boolean} Whether the target was revealed and needs scrolling into view.
 */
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

// If the user clicks an in-page link to a hidden release or collapsed topic, reveal it first.
document.addEventListener("click", (event) => {
  const link = event.target.closest?.('a[href^="#"]');
  if (link) revealHashTarget(link.hash);
});

addEventListener("hashchange", () => {
  if (!revealHashTarget(location.hash)) return;
  document.getElementById(location.hash.slice(1))?.scrollIntoView();
});

// Restore shareable filter params on initial load and whenever returning via bfcache.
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
