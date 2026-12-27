/**
 * Smart cursor-aware autocomplete dropdown for the What's New search input.
 * Suggests query operators (e.g. `kind:`, `topic:`, `build:`, `after:`) and
 * live values drawn directly from the rendered release notes.
 */

const OPERATORS = [
  { key: "kind:", label: "kind:", desc: "new, improved, fixed, try" },
  { key: "topic:", label: "topic:", desc: "Topic heading" },
  { key: "type:", label: "type:", desc: "alpha, hotfix, beta, rc" },
  { key: "since:", label: "since:", desc: "Newer than version" },
  { key: "until:", label: "until:", desc: "Up to version" },
  { key: "version:", label: "version:", desc: "Version or tag" },
  { key: "build:", label: "build:", desc: "e.g. >=600" },
  { key: "after:", label: "after:", desc: "From YYYY-MM-DD" },
  { key: "before:", label: "before:", desc: "Up to YYYY-MM-DD" },
  { key: "on:", label: "on:", desc: "Exact YYYY-MM-DD" },
  { key: "has:", label: "has:", desc: "highlight, code, link" },
  { key: "summary:", label: "summary:", desc: "Release summary" },
  { key: "title:", label: "title:", desc: "Release title / meta" },
  { key: "note:", label: "note:", desc: "Bullet text only" },
  { key: "OR ", label: "OR", desc: "Match either term" },
  { key: "=", label: "=word", desc: "Whole-word match" },
  { key: "/", label: "/regex/", desc: "Regex match" },
];

const HAS_VALUES = [
  { value: "highlight", label: "highlight", desc: "Has highlight cards" },
  { value: "screenshot", label: "screenshot", desc: "Has screenshots" },
  { value: "code", label: "code", desc: "Contains inline code" },
  { value: "link", label: "link", desc: "Contains a link" },
];

const KIND_VALUES = [
  { value: "new", label: "new", desc: "New features" },
  { value: "improved", label: "improved", desc: "Improvements" },
  { value: "fixed", label: "fixed", desc: "Bug fixes" },
  { value: "try", label: "try", desc: "What to try" },
];

const quoteIfNeeded = (val) => (/\s/.test(val) ? `"${val}"` : val);

/**
 * Finds the active whitespace-delimited token around the cursor.
 *
 * @param {string} text
 * @param {number} caret
 * @returns {{ start: number, end: number, token: string }}
 */
function tokenAtCursor(text, caret) {
  let start = caret;
  while (start > 0 && !/[\s(]/.test(text[start - 1])) start--;
  let end = caret;
  while (end < text.length && !/[\s)]/.test(text[end])) end++;
  return { start, end, token: text.slice(start, end) };
}

/**
 * Initializes the autocomplete popup on the search input.
 *
 * @param {object} opts
 * @param {HTMLInputElement} opts.input
 * @param {HTMLElement} opts.container - Positioning wrapper (`.find`).
 * @param {() => {
 *   topics: Array<{ name: string, count: number }>,
 *   types: Array<{ name: string, count: number }>,
 *   versions: Array<{ id: string, version: string, build: number | null, date: string }>,
 *   dates: string[],
 *   builds: number[],
 * }} opts.getMeta
 * @param {() => void} opts.onApply
 * @returns {{ isOpen: () => boolean, hasActive: () => boolean, close: () => void }}
 */
export function initAutocomplete({ input, container, getMeta, onApply }) {
  const list = document.createElement("div");
  list.className = "search-ac";
  list.id = "search-ac";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Search suggestions");
  list.hidden = true;
  container.appendChild(list);

  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("aria-controls", list.id);

  let suggestions = [];
  let activeIdx = -1;
  let activeSpan = { start: 0, end: 0 };

  function close() {
    list.hidden = true;
    list.innerHTML = "";
    suggestions = [];
    activeIdx = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }

  function highlightActive(idx) {
    activeIdx = idx;
    const items = list.querySelectorAll(".search-ac-item");
    items.forEach((el, i) => {
      const selected = i === idx;
      el.classList.toggle("is-active", selected);
      el.setAttribute("aria-selected", String(selected));
      if (selected) {
        input.setAttribute("aria-activedescendant", el.id);
        el.scrollIntoView({ block: "nearest" });
      }
    });
    if (idx < 0) input.removeAttribute("aria-activedescendant");
  }

  function accept(idx) {
    const item = suggestions[idx];
    if (!item) return;
    const before = input.value.slice(0, activeSpan.start);
    const after = input.value.slice(activeSpan.end);
    const needsSpace = item.addSpace && !after.startsWith(" ");
    const inserted = `${item.insert}${needsSpace ? " " : ""}`;
    input.value = `${before}${inserted}${after}`;
    const caret = before.length + item.insert.length + (needsSpace ? 1 : 0);
    input.setSelectionRange(caret, caret);
    close();
    if (item.triggerApply) {
      onApply();
    } else {
      // Immediately open value suggestions after picking an operator like `kind:`.
      requestAnimationFrame(update);
    }
  }

  function computeSuggestions() {
    const caret = input.selectionStart ?? input.value.length;
    const span = tokenAtCursor(input.value, caret);
    activeSpan = span;
    const raw = span.token;
    const negated = raw.startsWith("-");
    const prefix = negated ? "-" : "";
    const body = negated ? raw.slice(1) : raw;
    const lower = body.toLowerCase();
    const meta = getMeta();

    // Operator value mode: `op:partial`
    const colon = body.indexOf(":");
    if (colon > 0) {
      const op = body.slice(0, colon).toLowerCase();
      const valQuery = body.slice(colon + 1).replace(/^"/, "").toLowerCase();

      let candidates = [];
      if (op === "kind") {
        candidates = KIND_VALUES.map((k) => ({
          label: `${prefix}kind:${k.value}`,
          desc: k.desc,
          insert: `${prefix}kind:${k.value}`,
          match: k.value,
          addSpace: true,
          triggerApply: true,
        }));
      } else if (op === "type") {
        candidates = meta.types.map((t) => ({
          label: `${prefix}type:${t.name}`,
          desc: `${t.count} ${t.count === 1 ? "release" : "releases"}`,
          insert: `${prefix}type:${t.name}`,
          match: t.name,
          addSpace: true,
          triggerApply: true,
        }));
      } else if (op === "topic" || op === "in") {
        candidates = meta.topics.map((t) => {
          const val = quoteIfNeeded(t.name);
          return {
            label: `${prefix}${op}:${val}`,
            desc: `${t.count} ${t.count === 1 ? "note" : "notes"}`,
            insert: `${prefix}${op}:${val}`,
            match: t.name.toLowerCase(),
            addSpace: true,
            triggerApply: true,
          };
        });
      } else if (op === "since" || op === "until" || op === "version" || op === "ver") {
        candidates = meta.versions.map((v) => ({
          label: v.version,
          desc: v.date,
          insert: `${prefix}${op}:${v.id}`,
          match: `${v.id} ${v.version}`.toLowerCase(),
          addSpace: true,
          triggerApply: true,
        }));
      } else if (op === "has") {
        candidates = HAS_VALUES.map((h) => ({
          label: `${prefix}has:${h.value}`,
          desc: h.desc,
          insert: `${prefix}has:${h.value}`,
          match: h.value,
          addSpace: true,
          triggerApply: true,
        }));
      } else if (op === "after" || op === "before" || op === "on" || op === "date") {
        candidates = meta.dates.map((d) => ({
          label: `${prefix}${op}:${d}`,
          desc: "Release date",
          insert: `${prefix}${op}:${d}`,
          match: d,
          addSpace: true,
          triggerApply: true,
        }));
      } else if (op === "build") {
        const rangeHints = meta.builds.slice(0, 4).map((b) => ({
          label: `build:>=${b}`,
          desc: "Build or newer",
          insert: `build:>=${b}`,
          match: `>=${b}`,
          addSpace: true,
          triggerApply: true,
        }));
        const exactBuilds = meta.builds.map((b) => ({
          label: `build:${b}`,
          desc: "Exact build",
          insert: `build:${b}`,
          match: String(b),
          addSpace: true,
          triggerApply: true,
        }));
        candidates = [...rangeHints, ...exactBuilds];
      }

      return candidates
        .filter((c) => !valQuery || c.match.includes(valQuery) || c.label.toLowerCase().includes(valQuery))
        .slice(0, 8);
    }

    // Empty token or starting to type an operator name.
    if (!lower) {
      return OPERATORS.slice(0, 7).map((o) => ({
        label: o.label,
        desc: o.desc,
        insert: o.key,
        addSpace: false,
        triggerApply: false,
      }));
    }

    const opMatches = OPERATORS.filter((o) => {
      if (o.key === "OR ") return lower === "o" || lower === "or";
      if (o.key === "=" || o.key === "/") return lower === o.key;
      return o.key.startsWith(lower);
    });

    if (opMatches.length) {
      return opMatches.slice(0, 8).map((o) => ({
        label: `${negated && o.key !== "OR " ? "-" : ""}${o.label}`,
        desc: o.desc,
        insert: `${negated && o.key !== "OR " ? "-" : ""}${o.key}`,
        addSpace: false,
        triggerApply: false,
      }));
    }

    return [];
  }

  function render() {
    if (!suggestions.length) {
      close();
      return;
    }
    list.innerHTML = "";
    const isOpList = suggestions.every((s) => !s.triggerApply);
    if (isOpList) {
      const head = document.createElement("div");
      head.className = "search-ac-head";
      head.setAttribute("aria-hidden", "true");
      head.textContent = "Search operators";
      list.appendChild(head);
    }
    suggestions.forEach((s, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "search-ac-item";
      btn.id = `search-ac-opt-${i}`;
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", "false");
      const code = document.createElement("code");
      code.textContent = s.label;
      const desc = document.createElement("span");
      desc.className = "search-ac-desc";
      desc.textContent = s.desc;
      btn.append(code, desc);
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        accept(i);
      });
      btn.addEventListener("pointerenter", () => highlightActive(i));
      list.appendChild(btn);
    });
    activeIdx = -1;
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    input.removeAttribute("aria-activedescendant");
  }

  function update() {
    if (document.activeElement !== input) {
      close();
      return;
    }
    suggestions = computeSuggestions();
    render();
  }

  input.addEventListener("focus", update);
  input.addEventListener("click", update);
  input.addEventListener("input", update);
  input.addEventListener("blur", () => {
    setTimeout(close, 120);
  });

  input.addEventListener("keydown", (event) => {
    if (list.hidden || !suggestions.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      highlightActive((activeIdx + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      highlightActive(activeIdx <= 0 ? suggestions.length - 1 : activeIdx - 1);
    } else if (event.key === "Tab" && suggestions.length) {
      event.preventDefault();
      accept(activeIdx >= 0 ? activeIdx : 0);
    } else if (event.key === "Enter" && activeIdx >= 0) {
      event.preventDefault();
      event.stopPropagation();
      accept(activeIdx);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });

  return {
    isOpen: () => !list.hidden,
    hasActive: () => activeIdx >= 0,
    close,
  };
}
