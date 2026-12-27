// Marks the release being read in the version list. The page works without it.
const links = new Map([...document.querySelectorAll(".versions a")].map((a) => [a.hash.slice(1), a]));
const releases = [...document.querySelectorAll(".release")];
let queued = false;

function mark() {
  queued = false;
  const shown = releases.filter((r) => !r.hidden);
  // The last release whose top has passed the upper third of the window.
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

// Keeps the current version in view when the list scrolls: sideways on small screens, down on short ones.
function reveal(link) {
  const list = link.closest(".versions");
  const box = list.getBoundingClientRect(), item = link.getBoundingClientRect();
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
// Opening or closing a group moves the releases below it.
new ResizeObserver(queue).observe(document.body);
mark();

// Search and filter. Every word has to appear in a change or its topic's heading. A topic whose heading or paragraphs
// match by themselves is shown whole.
const filter = document.querySelector(".filter");
const summary = document.querySelector(".results p");
const everything = document.querySelector(".results button");
const validKinds = new Set(["all", "new", "better", "fixed", "try"]);
const kindNames = {
  new: ["new feature", "new features"],
  better: ["improvement", "improvements"],
  fixed: ["bug fix", "bug fixes"],
  all: ["change", "changes"],
  try: ["thing to try", "things to try"],
};
const plural = (n, [one, many]) => `${n} ${n === 1 ? one : many}`;
// Normalizes curly quotes and casing for matching.
const plain = (text) => text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').toLowerCase();
// Builds a normalized string plus a map back to original UTF-16 indices so characters whose
// lowercased form changes length (e.g. U+0130) don't skew or break highlight ranges.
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
const groups = releases.map((release) => ({
  release,
  groups: [...release.querySelectorAll(".group")].map((group) => ({
    group,
    count: group.querySelector(".count"),
    total: group.querySelector(".count")?.textContent,
    topics: [...group.querySelectorAll(".topic")].map((topic) => ({
      topic,
      about: plain([...topic.querySelectorAll("h4, p")].map((e) => e.textContent).join(" ")),
      items: [...topic.querySelectorAll("li")].map((item) => ({ item, text: plain(`${topic.querySelector("h4")?.textContent ?? ""} ${item.textContent}`) })),
    })),
  })),
}));
// Which groups were open before filtering began.
let before;
let activeWords = [];

function syncUrl(query, kind) {
  const url = new URL(location.href);
  if (query) url.searchParams.set("q", query);
  else url.searchParams.delete("q");
  if (kind !== "all") url.searchParams.set("kind", kind);
  else url.searchParams.delete("kind");
  if (url.href !== location.href) history.replaceState(null, "", url);
}

function readUrl() {
  const params = new URLSearchParams(location.search);
  const q = params.get("q");
  const k = params.get("kind");
  filter.elements.find.value = q ?? "";
  filter.elements.kind.value = k && validKinds.has(k) ? k : "all";
}

function statusText(active, query, kind, foundChanges, foundTry) {
  if (!active) return "";
  const suffix = query ? ` matching “${query}”` : "";
  if (kind === "try") return `${foundTry ? plural(foundTry, kindNames.try) : `No ${kindNames.try[1]}`}${suffix}`;
  if (kind !== "all") return `${foundChanges ? plural(foundChanges, kindNames[kind]) : `No ${kindNames[kind][1]}`}${suffix}`;
  if (foundChanges && foundTry) return `${plural(foundChanges, kindNames.all)} and ${plural(foundTry, kindNames.try)}${suffix}`;
  if (foundTry) return `${plural(foundTry, kindNames.try)}${suffix}`;
  if (foundChanges) return `${plural(foundChanges, kindNames.all)}${suffix}`;
  return `No changes${suffix}`;
}

let statusTimer;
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

let applyFrame = 0;
function apply({ updateUrl = true, immediateStatus = true } = {}) {
  cancelAnimationFrame(applyFrame);
  applyFrame = 0;
  const query = filter.elements.find.value.trim();
  const kind = filter.elements.kind.value;
  const words = plain(query).split(/\s+/).filter(Boolean);
  activeWords = words;
  const matches = (text) => words.every((word) => text.includes(word));
  const active = words.length > 0 || kind !== "all";
  const starting = active && !before;
  if (active) before ??= new Map(groups.flatMap((r) => r.groups.map(({ group }) => [group, group.open])));
  document.documentElement.classList.toggle("filtering", active);

  let foundChanges = 0, foundTry = 0;
  for (const { release, groups: inRelease } of groups) {
    let any = false;
    for (const { group, count, total, topics } of inRelease) {
      let shown = 0, inGroup = 0;
      const groupKind = group.dataset.kind;
      const wanted = kind === "all" || groupKind === kind;
      for (const { topic, about, items } of topics) {
        const whole = matches(about);
        let inTopic = 0;
        for (const { item, text } of items) {
          item.hidden = !(whole || matches(text));
          if (!item.hidden) inTopic++;
        }
        topic.hidden = !(whole || inTopic);
        if (!topic.hidden) shown++;
        inGroup += inTopic;
      }
      const wasHidden = group.hidden;
      group.hidden = !(wanted && shown);
      if (count) {
        if (words.length && inGroup === 0 && shown > 0) count.textContent = plural(shown, ["matching note", "matching notes"]);
        else count.textContent = words.length ? `${inGroup} of ${total}` : total;
      }
      if (group.hidden) continue;
      any = true;
      if (groupKind === "try") foundTry += inGroup;
      else foundChanges += inGroup;
      // Only as it appears, so that a group closed by hand stays closed while the search changes.
      if (starting || (active && wasHidden)) group.open = true;
    }
    release.hidden = active && !any;
    const tocLink = links.get(release.id);
    if (tocLink) tocLink.parentElement.hidden = release.hidden;
  }
  if (!active && before) {
    for (const [group, open] of before) group.open = open;
    before = undefined;
  }

  settle();
  setStatus(statusText(active, query, kind, foundChanges, foundTry), immediateStatus);
  everything.hidden = !active;
  if (updateUrl) syncUrl(query, kind);
  paint(words);
  syncToggleAll();
  queue();
}

// Marks the words that were searched for, in browsers that can do it without changing the page.
// Skips single-character terms and closed groups to keep typing responsive as release history grows.
function paint(words) {
  if (!CSS.highlights) return;
  CSS.highlights.delete("found");
  const highlightable = words.filter((word) => word.length >= 2);
  if (!highlightable.length) return;
  const marks = new Highlight();
  for (const element of document.querySelectorAll(".release:not([hidden]) .group[open] .topic:not([hidden]) :is(h4, p, li:not([hidden]))")) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const { text, offsets } = normalizeWithOffsets(node.data);
      for (const word of highlightable) {
        for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) {
          const start = offsets ? offsets[at] : at;
          const end = offsets ? offsets[Math.min(at + word.length, offsets.length - 1)] : at + word.length;
          if (end <= start || end > node.data.length) continue;
          const range = new Range();
          range.setStart(node, start);
          range.setEnd(node, end);
          marks.add(range);
        }
      }
    }
  }
  CSS.highlights.set("found", marks);
}

// Re-apply highlights when a user manually reopens a collapsed group while filtering, and keep Expand/Collapse in sync.
document.getElementById("main")?.addEventListener("toggle", (event) => {
  if (!event.target.classList.contains("group")) return;
  if (activeWords.length && event.target.open) paint(activeWords);
  syncToggleAll();
}, true);

// Expand all / Collapse all toggle for visible change groups.
const toggleAll = document.querySelector(".toggle-all");
function visibleGroups() {
  return [...document.querySelectorAll(".release:not([hidden]) .group:not([hidden])")];
}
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

// Per-release Copy link buttons.
for (const button of document.querySelectorAll(".copy-link")) {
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

// Mobile floating jump-back button to return to search, filters, and version pills.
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

// Enable SVG backdrop-filter refraction lens only on Chromium (WebKit/Firefox don't support feDisplacementMap on backdrops).
if (window.chrome && /Chrome|Chromium|Edg/.test(navigator.userAgent) && !/CriOS|FxiOS/.test(navigator.userAgent)) {
  document.documentElement.classList.add("has-glass-lens");
}

// Keyboard shortcut: press "/" to jump to search, Escape inside search to clear it.
document.addEventListener("keydown", (event) => {
  if (event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey) {
    const target = event.target;
    if (target.closest?.("input, textarea, select, [contenteditable]")) return;
    event.preventDefault();
    filter.elements.find.focus();
  }
});
filter.elements.find.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && filter.elements.find.value) {
    event.preventDefault();
    filter.elements.find.value = "";
    apply({ immediateStatus: true });
  }
});

// The kinds of change are radio buttons, with a thumb that slides to the chosen one.
const kinds = filter.querySelector("fieldset");
const options = [...kinds.querySelectorAll("label")];
let drag, dragEnded = -Infinity;

// Subtle haptic tick: Vibration API on Android Chrome, hidden <input switch> fallback on iOS 17.4+ Safari.
const canVibrate = typeof navigator.vibrate === "function";
let hapticLabel;
if (!canVibrate && matchMedia("(pointer: coarse)").matches) {
  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("switch", "");
  input.tabIndex = -1;
  input.setAttribute("aria-hidden", "true");
  hapticLabel = document.createElement("label");
  hapticLabel.className = "unseen";
  hapticLabel.setAttribute("aria-hidden", "true");
  hapticLabel.append(input);
  document.body.append(hapticLabel);
}
function haptic(ms = 8, fromTap = false) {
  try {
    if (canVibrate) navigator.vibrate(ms);
    else if (fromTap && hapticLabel) hapticLabel.click();
  } catch { /* ignore unsupported haptic errors */ }
}

const chosen = () => options.findIndex((option) => option.control.checked);
const across = (event, left = kinds.getBoundingClientRect().left) => event.clientX - left;
let dragFrame = 0, pendingX = 0, catchTimer;

// The middle and width of each option, measured from the left of the control.
function measure() {
  const { left } = kinds.getBoundingClientRect();
  return options.map((option) => {
    const box = option.getBoundingClientRect();
    return { center: box.left - left + box.width / 2, width: box.width };
  });
}

function place({ center, width }) {
  kinds.style.setProperty("--thumb-x", `${center - width / 2}px`);
  kinds.style.setProperty("--thumb-width", `${width}px`);
}

function settle() {
  place(measure()[chosen()]);
}

function follow(x) {
  const { spots } = drag;
  const center = Math.min(Math.max(x - drag.offset, spots[0].center), spots.at(-1).center);
  // Between two options, the width is between theirs too.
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
  // The arrow keys carry on from here. No focus ring, as with a click (supported in Firefox; ignored elsewhere).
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
  // Dragged from the thumb, it keeps its place under the finger. From elsewhere, it comes to the finger.
  drag = { id: event.pointerId, left, start: x, offset: onThumb ? x - center : 0, spots, moved: false, onThumb };
  kinds.classList.toggle("held", onThumb);
});
// On the window, so that letting go outside the control before a drag begins still counts.
addEventListener("pointermove", (event) => {
  if (event.pointerId !== drag?.id) return;
  // The button was let go where the page couldn't see it, such as outside the window or in a menu.
  if (!event.buttons) return drop(false);
  const x = across(event, drag.left);
  if (!drag.moved) {
    // Less than this is a tap, which the radio buttons handle.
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
// Such as when the page starts to scroll instead.
addEventListener("pointercancel", (event) => { if (event.pointerId === drag?.id) drop(false); });
// A drag can end in a click on the option it began on. Arrow keys click too, but without a count.
kinds.addEventListener("click", (event) => {
  if (event.detail && performance.now() - dragEnded < 300) event.preventDefault();
}, true);
// The options are watched too, since their widths can change without the control's.
const resized = new ResizeObserver(() => {
  if (drag?.moved) return void (drag.spots = measure());
  kinds.classList.add("still");
  settle();
  kinds.classList.add("slides");
  requestAnimationFrame(() => kinds.classList.remove("still"));
});
for (const element of [kinds, ...options]) resized.observe(element);

function clear() {
  filter.reset();
  apply();
}

filter.addEventListener("submit", (event) => {
  event.preventDefault();
  filter.elements.find.blur();
});
filter.addEventListener("input", (event) => {
  const isTyping = event.target === filter.elements.find;
  if (!isTyping) {
    haptic(8, true);
    // Kick off the thumb slide immediately before DOM filtering runs on the next frame.
    settle();
    cancelAnimationFrame(applyFrame);
    applyFrame = requestAnimationFrame(() => {
      applyFrame = 0;
      apply({ immediateStatus: true });
    });
  } else {
    apply({ immediateStatus: false });
  }
  // From far down the page, go back to where the results start.
  const main = document.getElementById("main");
  if (matchMedia("(min-width: 56.0625rem)").matches && main.getBoundingClientRect().top < 0) main.scrollIntoView({ behavior: "instant" });
});
everything.addEventListener("click", () => {
  clear();
  // The button is gone now, so focus moves to the filter. Not to the search field on touchscreens, where the keyboard would come up.
  const next = matchMedia("(hover: none)").matches ? filter.elements.kind[0] : filter.elements.find;
  next.focus({ preventScroll: true });
});
// A link to a release that's filtered out shows everything again first.
document.addEventListener("click", (event) => {
  const link = event.target.closest?.('a[href^="#"]');
  if (link && document.getElementById(link.hash.slice(1))?.hidden) clear();
});
addEventListener("hashchange", () => {
  const target = document.getElementById(location.hash.slice(1));
  if (!target?.hidden) return;
  clear();
  target.scrollIntoView();
});
// Restore shareable filter params on initial load or when returning via bfcache.
readUrl();
if (filter.elements.find.value || filter.elements.kind.value !== "all") apply({ updateUrl: false });
addEventListener("pageshow", (event) => {
  if (!event.persisted) return;
  readUrl();
  apply({ updateUrl: false });
});
