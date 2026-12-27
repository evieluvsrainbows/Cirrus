/**
 * Pure text normalization, query parsing, and CSS Custom Highlight utilities
 * for Cirrus's What's New search and filtering.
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
 * Parses a raw search string into positive terms, negated terms, and highlight terms.
 * Supports `"quoted phrases"` and `-negation` (`-word`, `-"phrase"`).
 *
 * @param {string} raw - Raw trimmed search input value.
 * @returns {{ include: string[], exclude: string[], highlight: string[] }}
 */
export function parseQuery(raw) {
  const include = [];
  const exclude = [];
  const highlight = [];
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
      const hi = plain(body).trim();
      if (hi && (hi.length >= 2 || Boolean(match[2]) || /[^\w\s]/.test(hi))) highlight.push(hi);
    }
  }
  return { include, exclude, highlight };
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
