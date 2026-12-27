/**
 * Pure text normalization, boolean/operator query parsing, AST evaluation,
 * and CSS Custom Highlight utilities for Cirrus's What's New search.
 *
 * Supported syntax:
 *   - "exact phrase"                     Words in exact order
 *   - -word / -"phrase"                  Exclude a term or phrase
 *   - OR / | and ( ... )                 Boolean grouping
 *   - kind:new|better|improved|fixed|try Filter by change kind (negatable)
 *   - topic:name / in:name               Filter by topic heading (negatable)
 *   - type:alpha|hotfix|beta|rc|stable   Filter by release channel (negatable)
 *   - since:<ver> / until:<ver>          Release version bounds
 *   - version:<text>                     Match release version/tag
 *   - build:<op><num> | <min>..<max>     Build number filter (=, >, >=, <, <=, range)
 *   - after:<date> / before:<date> / on: Date filter (YYYY-MM-DD, optional >=, >, <=, <)
 *   - has:highlight|screenshot|code|link Structural filter (negatable)
 *   - =word / ="phrase"                  Whole-word exact match (negatable)
 *   - /pattern/flags                     Regular expression match (negatable)
 *   - summary:<text> / title:<text>      Release-level field scope (negatable)
 *   - note:<text> / item:<text>          Bullet-only field scope (negatable)
 */

/**
 * Normalizes typographic quotes, diacritics, and letter casing for matching.
 *
 * @param {string} text - Raw text to normalize.
 * @returns {string}
 */
export const plain = (text) => text
  .replace(/[\u2018\u2019]/g, "'")
  .replace(/[\u201c\u201d]/g, '"')
  .normalize("NFD")
  .replace(/\p{Diacritic}/gu, "")
  .toLowerCase();

/**
 * Normalizes text for search indexing and query matching by folding Mac
 * shortcut symbols/aliases and separator punctuation.
 *
 * @param {string} text - Raw text or query term.
 * @returns {string}
 */
export const searchable = (text) => plain(text)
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

const KIND_ALIASES = {
  new: "new",
  feature: "new",
  features: "new",
  better: "better",
  improved: "better",
  improvement: "better",
  improvements: "better",
  fixed: "fixed",
  fix: "fixed",
  fixes: "fixed",
  bug: "fixed",
  bugfix: "fixed",
  try: "try",
  "what-to-try": "try",
};

const KNOWN_OPS = new Set([
  "kind",
  "topic",
  "in",
  "type",
  "since",
  "until",
  "version",
  "ver",
  "build",
  "after",
  "before",
  "on",
  "date",
  "has",
  "summary",
  "title",
  "note",
  "item",
]);

/**
 * Normalizes a string with `plain()` while recording a UTF-16 index map back
 * to the original string when lowercasing/normalization changes length.
 *
 * @param {string} raw - Original text node content.
 * @returns {{ text: string, offsets: number[] | null }}
 */
export function normalizeWithOffsets(raw) {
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
 * Tokenizes a raw search string while tracking original character spans
 * so clickable chips can cleanly remove a single filter token from the query.
 *
 * @param {string} raw
 * @returns {Array<{ type: string, raw: string, start: number, end: number, negated?: boolean, op?: string, value?: string, quoted?: boolean, flags?: string }>}
 */
export function tokenize(raw) {
  const tokens = [];
  let i = 0;
  const n = raw.length;

  const readQuoted = (pos) => {
    let j = pos + 1;
    let out = "";
    while (j < n && raw[j] !== '"') {
      if (raw[j] === "\\" && j + 1 < n) {
        out += raw[j + 1];
        j += 2;
      } else {
        out += raw[j++];
      }
    }
    if (j < n && raw[j] === '"') j++;
    return { value: out, next: j };
  };

  while (i < n) {
    while (i < n && /\s/.test(raw[i])) i++;
    if (i >= n) break;
    const start = i;

    if (raw[i] === "(") {
      tokens.push({ type: "lparen", raw: "(", start, end: i + 1 });
      i++;
      continue;
    }
    if (raw[i] === ")") {
      tokens.push({ type: "rparen", raw: ")", start, end: i + 1 });
      i++;
      continue;
    }
    if (raw[i] === "|") {
      tokens.push({ type: "or", raw: "|", start, end: i + 1 });
      i++;
      continue;
    }

    let negated = false;
    if (raw[i] === "-" && i + 1 < n && !/\s/.test(raw[i + 1])) {
      negated = true;
      i++;
    }

    // Regex literal: /pattern/flags
    if (raw[i] === "/") {
      let j = i + 1;
      let pattern = "";
      let closed = false;
      while (j < n) {
        if (raw[j] === "\\" && j + 1 < n) {
          pattern += raw[j] + raw[j + 1];
          j += 2;
        } else if (raw[j] === "/") {
          closed = true;
          j++;
          break;
        } else {
          pattern += raw[j++];
        }
      }
      if (closed && pattern.length > 0) {
        let flags = "";
        while (j < n && /[igmsuy]/.test(raw[j])) flags += raw[j++];
        tokens.push({
          type: "regex",
          negated,
          value: pattern,
          flags: flags.includes("i") ? flags : `${flags}i`,
          raw: raw.slice(start, j),
          start,
          end: j,
        });
        i = j;
        continue;
      }
      // Fall through to normal word if unclosed slash.
    }

    // Whole-word exact match: =word or ="phrase"
    if (raw[i] === "=" && i + 1 < n && !/\s/.test(raw[i + 1])) {
      let j = i + 1;
      let value = "";
      let quoted = false;
      if (raw[j] === '"') {
        quoted = true;
        const res = readQuoted(j);
        value = res.value;
        j = res.next;
      } else {
        while (j < n && !/[\s()|]/.test(raw[j])) value += raw[j++];
      }
      if (value) {
        tokens.push({
          type: "exact",
          negated,
          value,
          quoted,
          raw: raw.slice(start, j),
          start,
          end: j,
        });
        i = j;
        continue;
      }
    }

    // Quoted phrase: "exact phrase"
    if (raw[i] === '"') {
      const res = readQuoted(i);
      const end = res.next;
      if (res.value.trim()) {
        tokens.push({
          type: "term",
          negated,
          value: res.value,
          quoted: true,
          raw: raw.slice(start, end),
          start,
          end,
        });
      }
      i = end;
      continue;
    }

    // Read up to whitespace, paren, pipe, or operator colon.
    let j = i;
    while (j < n && !/[\s()|:]/.test(raw[j])) j++;

    if (j < n && raw[j] === ":") {
      const candidateOp = raw.slice(i, j).toLowerCase();
      if (KNOWN_OPS.has(candidateOp)) {
        j++; // consume ':'
        let value = "";
        let quoted = false;
        if (j < n && raw[j] === '"') {
          quoted = true;
          const res = readQuoted(j);
          value = res.value;
          j = res.next;
        } else {
          while (j < n && !/[\s()|]/.test(raw[j])) value += raw[j++];
        }
        tokens.push({
          type: "op",
          negated,
          op: candidateOp,
          value,
          quoted,
          raw: raw.slice(start, j),
          start,
          end: j,
        });
        i = j;
        continue;
      }
    }

    // Plain word (may contain colons if not a known op).
    while (j < n && !/[\s()|]/.test(raw[j])) j++;
    const word = raw.slice(i, j);
    if (!negated && word.toUpperCase() === "OR") {
      tokens.push({ type: "or", raw: word, start, end: j });
    } else if (word) {
      tokens.push({
        type: "term",
        negated,
        value: word,
        quoted: false,
        raw: raw.slice(start, j),
        start,
        end: j,
      });
    }
    i = j;
  }

  return tokens;
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseNumericComparison(value) {
  const trimmed = value.trim();
  const rangeMatch = /^(\d+)\.\.(\d+)$/.exec(trimmed);
  if (rangeMatch) {
    const min = Number(rangeMatch[1]);
    const max = Number(rangeMatch[2]);
    return (num) => Number.isFinite(num) && num >= min && num <= max;
  }
  const cmpMatch = /^(>=|<=|>|<|=)?(\d+)$/.exec(trimmed);
  if (!cmpMatch) return null;
  const op = cmpMatch[1] || "=";
  const target = Number(cmpMatch[2]);
  if (op === ">=") return (num) => num >= target;
  if (op === ">") return (num) => num > target;
  if (op === "<=") return (num) => num <= target;
  if (op === "<") return (num) => num < target;
  return (num) => num === target;
}

function parseDateComparison(op, value) {
  const trimmed = value.trim();
  const match = /^(>=|<=|>|<|=)?(\d{4}(?:-\d{2}(?:-\d{2})?)?)$/.exec(trimmed);
  if (!match) return null;
  let cmp = match[1];
  const rawDate = match[2];
  // Pad YYYY -> YYYY-01-01 or YYYY-MM -> YYYY-MM-01 for ordering.
  const isUpper = !cmp && (op === "before" || op === "on");
  let normalized = rawDate;
  if (/^\d{4}$/.test(rawDate)) normalized = isUpper && op === "before" ? `${rawDate}-12-31` : `${rawDate}-01-01`;
  else if (/^\d{4}-\d{2}$/.test(rawDate)) normalized = isUpper && op === "before" ? `${rawDate}-31` : `${rawDate}-01`;

  if (!cmp) {
    if (op === "after") cmp = ">=";
    else if (op === "before") cmp = "<=";
    else cmp = "=";
  }
  if (cmp === "=" && rawDate.length < 10) {
    return (date) => date.startsWith(rawDate);
  }
  if (cmp === ">=") return (date) => date >= normalized;
  if (cmp === ">") return (date) => date > normalized;
  if (cmp === "<=") return (date) => date <= normalized;
  if (cmp === "<") return (date) => date < normalized;
  return (date) => date === normalized;
}

/**
 * Matches a user-supplied version query (e.g. `2027.1-alpha-2`, `v2027.1-alpha.2`,
 * `alpha 2`, `alpha.2`) against the list of indexed releases.
 *
 * @param {string} rawValue
 * @param {Array<{ id: string, version: string }>} releases
 * @returns {number} Index in `releases` or `-1`.
 */
export function findReleaseIndex(rawValue, releases) {
  const needle = plain(rawValue).replace(/^v/, "").trim();
  if (!needle) return -1;
  const slugNeedle = needle.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return releases.findIndex((r) => {
    const id = plain(r.id);
    const ver = plain(r.version);
    const verSlug = ver.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return id === needle || id === slugNeedle || ver === needle || verSlug === slugNeedle;
  });
}

function compileRegex(pattern, flags) {
  try {
    return new RegExp(pattern, flags);
  } catch {
    return null;
  }
}

/**
 * Parses a raw search string into a boolean AST, highlight terms, and active
 * chip descriptors for removable filter pills.
 *
 * @param {string} raw - Raw search input value.
 * @returns {{
 *   ast: object | null,
 *   highlight: string[],
 *   chips: Array<{ label: string, negated: boolean, start: number, end: number }>,
 *   hasQuery: boolean,
 *   hasKindOp: boolean,
 *   hasSinceOp: boolean,
 *   hasTypeOp: boolean
 * }}
 */
export function parseQuery(raw) {
  const tokens = tokenize(raw);
  const highlight = [];
  const chips = [];
  let hasKindOp = false;
  let hasSinceOp = false;
  let hasTypeOp = false;

  for (const tok of tokens) {
    if (tok.type === "term" && !tok.negated) {
      const hi = plain(tok.value).trim();
      if (hi && (hi.length >= 2 || tok.quoted || /[^\w\s]/.test(hi))) highlight.push(hi);
    } else if (tok.type === "exact" && !tok.negated) {
      const hi = plain(tok.value).trim();
      if (hi) highlight.push(hi);
    } else if (tok.type === "op") {
      if (tok.op === "kind") hasKindOp = true;
      if (tok.op === "since" || tok.op === "until") hasSinceOp = true;
      if (tok.op === "type") hasTypeOp = true;
      if (!tok.negated && tok.value && (tok.op === "topic" || tok.op === "in" || tok.op === "summary" || tok.op === "title" || tok.op === "note" || tok.op === "item")) {
        const hi = plain(tok.value).trim();
        if (hi.length >= 2) highlight.push(hi);
      }
      if (tok.value) {
        chips.push({
          label: tok.raw,
          negated: Boolean(tok.negated),
          start: tok.start,
          end: tok.end,
        });
      }
    } else if (tok.type === "exact" || tok.type === "regex") {
      chips.push({
        label: tok.raw,
        negated: Boolean(tok.negated),
        start: tok.start,
        end: tok.end,
      });
    } else if (tok.type === "term" && tok.negated) {
      chips.push({
        label: tok.raw,
        negated: true,
        start: tok.start,
        end: tok.end,
      });
    }
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseOr() {
    let left = parseAnd();
    while (peek()?.type === "or") {
      consume();
      const right = parseAnd();
      if (left && right) left = { type: "or", left, right };
      else left = left || right;
    }
    return left;
  }

  function parseAnd() {
    const parts = [];
    while (peek() && peek().type !== "rparen" && peek().type !== "or") {
      const node = parsePrimary();
      if (node) parts.push(node);
    }
    if (!parts.length) return null;
    if (parts.length === 1) return parts[0];
    return { type: "and", parts };
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) return null;
    if (tok.type === "lparen") {
      consume();
      const inner = parseOr();
      if (peek()?.type === "rparen") consume();
      return inner;
    }
    consume();
    if (tok.type === "term") {
      const term = searchable(tok.value);
      if (!term) return null;
      return { type: "term", negated: tok.negated, term };
    }
    if (tok.type === "exact") {
      const rawPlain = plain(tok.value).trim();
      if (!rawPlain) return null;
      const re = new RegExp(`(?<![a-z0-9])${escapeRegex(rawPlain)}(?![a-z0-9])`, "i");
      return { type: "exact", negated: tok.negated, re };
    }
    if (tok.type === "regex") {
      const re = compileRegex(tok.value, tok.flags);
      if (!re) return null;
      return { type: "regex", negated: tok.negated, re };
    }
    if (tok.type === "op") {
      if (!tok.value) return null;
      const op = tok.op;
      const val = tok.value;
      const node = { type: "op", negated: tok.negated, op, rawValue: val, value: searchable(val), plainValue: plain(val) };
      if (op === "kind") node.kind = KIND_ALIASES[plain(val)] || plain(val);
      else if (op === "build") node.cmp = parseNumericComparison(val);
      else if (op === "after" || op === "before" || op === "on" || op === "date") node.cmp = parseDateComparison(op, val);
      return node;
    }
    return null;
  }

  const ast = parseOr();
  return {
    ast,
    highlight,
    chips,
    hasQuery: Boolean(ast),
    hasKindOp,
    hasSinceOp,
    hasTypeOp,
  };
}

/**
 * Evaluates a parsed AST against a single item's context object.
 *
 * @param {object | null} ast
 * @param {{
 *   fullText: string,
 *   rawText: string,
 *   itemText: string,
 *   topicText: string,
 *   summaryText: string,
 *   titleText: string,
 *   metaText: string,
 *   kind: string,
 *   releaseType: string,
 *   releaseId: string,
 *   releaseVersion: string,
 *   releaseIndex: number,
 *   buildNum: number | null,
 *   date: string,
 *   hasHighlight: boolean,
 *   hasScreenshot: boolean,
 *   hasCode: boolean,
 *   hasLink: boolean,
 * }} ctx
 * @param {Array<{ id: string, version: string }>} releases
 * @returns {boolean}
 */
export function evalAst(ast, ctx, releases) {
  if (!ast) return true;
  if (ast.type === "and") return ast.parts.every((part) => evalAst(part, ctx, releases));
  if (ast.type === "or") return evalAst(ast.left, ctx, releases) || evalAst(ast.right, ctx, releases);

  let matched = false;
  if (ast.type === "term") {
    matched = ctx.fullText.includes(ast.term);
  } else if (ast.type === "exact") {
    matched = ast.re.test(ctx.rawText);
  } else if (ast.type === "regex") {
    matched = ast.re.test(ctx.rawText);
  } else if (ast.type === "op") {
    switch (ast.op) {
      case "kind":
        matched = ctx.kind === ast.kind;
        break;
      case "topic":
      case "in":
        matched = ctx.topicText.includes(ast.value);
        break;
      case "type":
        matched = ctx.releaseType === ast.plainValue;
        break;
      case "version":
      case "ver":
        matched = ctx.releaseId.includes(ast.plainValue.replace(/^v/, "")) ||
          ctx.releaseVersion.includes(ast.plainValue.replace(/^v/, "")) ||
          ctx.titleText.includes(ast.value);
        break;
      case "since": {
        const idx = findReleaseIndex(ast.rawValue, releases);
        matched = idx >= 0 && ctx.releaseIndex < idx;
        break;
      }
      case "until": {
        const idx = findReleaseIndex(ast.rawValue, releases);
        matched = idx >= 0 && ctx.releaseIndex >= idx;
        break;
      }
      case "build":
        matched = ast.cmp ? ctx.buildNum !== null && ast.cmp(ctx.buildNum) : false;
        break;
      case "after":
      case "before":
      case "on":
      case "date":
        matched = ast.cmp ? Boolean(ctx.date) && ast.cmp(ctx.date) : false;
        break;
      case "has": {
        const flag = ast.plainValue;
        if (flag === "highlight" || flag === "highlights") matched = ctx.hasHighlight;
        else if (flag === "screenshot" || flag === "screenshots" || flag === "image" || flag === "img") matched = ctx.hasScreenshot;
        else if (flag === "code" || flag === "shortcut" || flag === "shortcuts") matched = ctx.hasCode;
        else if (flag === "link" || flag === "links") matched = ctx.hasLink;
        else matched = false;
        break;
      }
      case "summary":
        matched = ctx.summaryText.includes(ast.value);
        break;
      case "title":
        matched = ctx.titleText.includes(ast.value) || ctx.metaText.includes(ast.value);
        break;
      case "note":
      case "item":
        matched = ctx.itemText.includes(ast.value);
        break;
      default:
        matched = false;
    }
  }

  return ast.negated ? !matched : matched;
}

/**
 * Collects, sorts, and merges highlight ranges within a single element's text nodes
 * so overlapping terms never double-tint.
 *
 * @param {Element} element - Element to walk.
 * @param {string[]} words - Normalized terms to highlight.
 * @param {Highlight} marks - Target CSS Highlight collection.
 */
export function highlightElement(element, words, marks) {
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

/**
 * Removes a character span from a query string and collapses extra whitespace.
 *
 * @param {string} raw
 * @param {number} start
 * @param {number} end
 * @returns {string}
 */
export function removeSpan(raw, start, end) {
  const left = raw.slice(0, start).replace(/\s+$/, "");
  const right = raw.slice(end).replace(/^\s+/, "");
  if (!left) return right;
  if (!right) return left;
  return `${left} ${right}`;
}
