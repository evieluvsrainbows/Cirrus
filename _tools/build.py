#!/usr/bin/env python3
"""Build Cirrus's What's New page and Atom feed from its GitHub releases.

Usage:
    python3 _tools/build.py                 # fetch from GitHub
    python3 _tools/build.py releases.json   # use a saved API response

Writes whats-new/index.html and whats-new/feed.xml, and puts the newest version
number on index.html. Release text is kept word for word (straight
quotes become typographic ones), except for what every release repeats: the build line (shown
beside the version), the system requirements, "What's missing", "Updates and
feedback" and the notarization warning. The page covers those once.

Only the Markdown that the notes use is understood (headings, paragraphs, "-"
lists, links, bold and code). Anything else stops the build, so that nothing is
published mangled. Standard library only.

This folder's name starts with an underscore, so GitHub Pages' default (Jekyll)
build doesn't publish it.
"""
import datetime
import hashlib
import html
import json
import re
import sys
import urllib.request
from pathlib import Path

REPO = "evieluvsrainbows/cirrus"
API = f"https://api.github.com/repos/{REPO}/releases?per_page=100"
GITHUB = f"https://github.com/{REPO}"
SITE = "https://evieluvsrainbows.github.io/cirrus/"
HIGHLIGHT_SIZES = "(min-width: 56rem) 24rem, (min-width: 38rem) 46vw, calc(100vw - 2.5rem)"
ROOT = Path(__file__).resolve().parent.parent
HOME = ROOT / "index.html"
OUT = ROOT / "whats-new"

# Alphas, betas, release candidates and stable releases. Nightlies are left out.
TAG = re.compile(r"v(\d{4}\.\d+(?:\.\d+)*)(?:-(alpha|beta|rc)\.(\d+(?:\.\d+)*))?")
SKIP_SECTIONS = {"What's missing", "Updates and feedback"}
# A few short highlights to show above a release's notes, written by hand. Releases without any just show their notes.
# (text, name) also shows that screenshot, which has to be on the main page: its picture and description come from there.
HIGHLIGHTS = {
    "v2027.1-alpha.4": [
        ("Notifications have their own page, and the sidebar counts what’s new.", "notifications"),
        ("The menu bar can do far more with posts and profiles.", "menu"),
        "You can report posts and accounts.",
        "You can drag photos and GIFs out of Cirrus, or save them.",
    ],
    "v2027.1-alpha.3": [
        "Your saved posts have their own page in the sidebar.",
        "Posts with several pictures use much less memory.",
        "You can open a post’s links from the keyboard.",
        "GIFs can pause while you’re using another app.",
    ],
}
# Fallback screenshot metadata in case a highlight screenshot is later removed from index.html.
SCREENSHOT_FALLBACKS = {
    "notifications": {
        "width": "1504",
        "height": "1464",
        "alt": "The Notifications page in Cirrus: likes gathered into one row and a reply under New, then a new follower with a Follow button and reposts under Earlier",
    },
    "menu": {
        "width": "1504",
        "height": "1464",
        "alt": "A post’s menu open in Cirrus, with Open Thread, Reply, Quote Post, Repost, Like, Save, Copy Text, Copy Link to Post, Open on Bluesky, Mute Thread, View Profile, Unfollow, Mute, Block, Report Account and Report Post",
    },
}
KINDS = {"New features": "new", "Improvements": "better", "Bug fixes": "fixed"}
FILTERS = {"all": "All", "new": "New", "better": "Improved", "fixed": "Fixed", "try": "Try"}
ALPHA_DISCLAIMER = re.compile(r"\s*It still isn[’']t finished, so keep another Bluesky app around\.?\s*$")
ICONS = {
    "new": '<path d="M12 5v14M5 12h14"/>',
    "better": '<path d="M12 19V5M6 11l6-6 6 6"/>',
    "fixed": '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    "try": '<path d="M8 5.5v13l10.5-6.5z"/>',
}


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def anchor(tag):
    """v2027.1-alpha.1.2 -> 2027-1-alpha-1-2"""
    return slug(tag.removeprefix("v"))


def smart_quotes(text):
    """Straight quotes to typographic ones. Code is set aside before this runs."""
    text = re.sub(r'(^|[\s(\[])"', "\\1\u201c", text).replace('"', "\u201d")
    return re.sub(r"(^|[\s(\[])'", "\\1\u2018", text).replace("'", "\u2019")


def inline(text):
    """Escape, then apply links, code and bold."""
    held = []

    def hold(markup):
        held.append(markup)
        return f"\x00{len(held) - 1}\x00"

    def code(m):
        return hold(f"<code>{html.escape(m[1])}</code>")

    def link(m):
        href = m[2]
        # Links to another release's notes stay on this page.
        other = re.fullmatch(re.escape(GITHUB) + r"/releases/tag/(\S+)", href, re.I)
        if other and TAG.fullmatch(other[1]):
            href = "#" + anchor(other[1])
        return hold(f'<a href="{html.escape(href)}">{inline(m[1])}</a>')

    text = re.sub(r"`([^`]+)`", code, text)
    text = re.sub(r"\[([^\]]+)\]\(((?:https?://|#)[^)\s]+)\)", link, text)
    text = html.escape(smart_quotes(text), quote=False)
    text = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", text)
    return re.sub(r"\x00(\d+)\x00", lambda m: held[int(m[1])], text)


def blocks(body, tag):
    """Split Markdown into ("h", level, text), ("p", text) and ("ul", [items])."""
    out, open_block = [], False
    for line in body.replace("\r", "").split("\n"):
        line = line.rstrip()
        # The notarization warning, and the command after it, end every release.
        if line.startswith("**This build is not notarized.**"):
            break
        if not line:
            open_block = False
        elif m := re.fullmatch(r"(#{2,4}) (.+)", line):
            out.append(("h", len(m[1]), m[2]))
            open_block = False
        elif line.startswith("- "):
            if not (out and out[-1][0] == "ul"):
                out.append(("ul", []))
            out[-1][1].append(line[2:])
            open_block = False
        elif re.match(r"\s|#|>|\||```|\* |\d+\. ", line):
            sys.exit(f"{tag}: unsupported Markdown: {line!r}")
        elif open_block and out[-1][0] == "p":
            out[-1] = ("p", out[-1][1] + " " + line)
        else:
            out.append(("p", line))
            open_block = True
    return out


def parse(release):
    """Sort a release's notes into a summary, groups of changes and things to try."""
    tag = release["tag_name"]
    notes = {"summary": [], "changes": [], "try": [], "build": None}
    section = None
    for block in blocks(release["body"] or "", tag):
        if block[0] == "h" and block[1] == 2:
            section = block[2]
            if section not in SKIP_SECTIONS | {"What's changed", "What to try"}:
                sys.exit(f"{tag}: unknown section {section!r}")
        elif section is None:
            text = block[1] if block[0] == "p" else ""
            if m := re.fullmatch(r"Cirrus .+ \(build (\d+)\)\.", text):
                notes["build"] = m[1]
            elif not text.startswith("You need a Mac "):
                cleaned = ALPHA_DISCLAIMER.sub("", text).strip()
                if cleaned:
                    notes["summary"].append(("p", cleaned) if block[0] == "p" else block)
        elif section == "What's changed":
            if block[0] == "h" and block[1] == 3:
                notes["changes"].append((block[2], []))
            elif notes["changes"]:
                notes["changes"][-1][1].append(block)
            else:
                sys.exit(f"{tag}: text before the first group of changes")
        elif section == "What to try":
            notes["try"].append(block)
    return notes


def render(items):
    """Render paragraphs and lists."""
    return "\n".join(f"<p>{inline(b[1])}</p>" if b[0] == "p"
                     else "<ul>" + "".join(f"<li>{inline(i)}</li>" for i in b[1]) + "</ul>" for b in items)


def topics(items, release_ident, kind, seen_ids):
    """Render a group's changes, with each heading beside what comes under it and linked by anchor ID."""
    found = []
    for block in items:
        if block[0] == "h":
            raw_title = block[2]
            base = f"{release_ident}-{kind}-{slug(raw_title)}" if kind == "try" else f"{release_ident}-{slug(raw_title)}"
            ident = base
            n = 2
            while ident in seen_ids:
                ident = f"{base}-{n}"
                n += 1
            seen_ids.add(ident)
            found.append((f'<h4 id="{ident}"><a class="topic-anchor" href="#{ident}">{inline(raw_title)}</a></h4>', []))
        else:
            if not found:
                found.append(("", []))
            found[-1][1].append(block)
    return "\n".join(f'<div class="topic">{heading}<div class="changes">\n{render(under)}\n</div></div>' for heading, under in found)


def count(items):
    return sum(len(b[1]) for b in items if b[0] == "ul")


def disclosure(title, kind, items, is_open, release_ident, seen_ids):
    n = count(items)
    total = f'<span class="count">{n} {"item" if n == 1 else "items"}</span>' if n else ""
    return (f'<details class="group {kind}" data-kind="{kind}"{" open" if is_open else ""}>\n'
            f'<summary><svg class="kind" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-{kind}"/></svg><h3>{inline(title)}</h3> {total}</summary>\n'
            f'<div class="notes">\n{topics(items, release_ident, kind, seen_ids)}\n</div>\n</details>')


def screenshot(name):
    """A screenshot from the main page, so its description is written in one place, with a fallback if removed."""
    found = re.search(rf'<picture>(?:(?!</picture>).)*src="assets/{name}-light\.webp".*?</picture>', HOME.read_text(encoding="utf-8"), re.S)
    if found:
        markup = re.sub(r'\b(src|srcset)="([^"]+)"', lambda m: f'{m[1]}="{re.sub(r"(^|,\s*)assets/", r"\1../assets/", m[2])}"', found[0])
        markup = re.sub(r'\bsizes="[^"]+"', f'sizes="{HIGHLIGHT_SIZES}"', markup)
        return f'<div class="stage">{markup}</div>'
    meta = SCREENSHOT_FALLBACKS.get(name)
    if not meta:
        sys.exit(f"{HOME.name}: no {name} screenshot to copy and no fallback defined")
    w = meta["width"]
    h = meta["height"]
    half = str(int(w) // 2)
    alt = html.escape(meta["alt"])
    return (
        f'<div class="stage"><picture>'
        f'<source media="(prefers-color-scheme: dark)" srcset="../assets/{name}-dark-{half}.webp {half}w, ../assets/{name}-dark.webp {w}w" sizes="{HIGHLIGHT_SIZES}">'
        f'<img src="../assets/{name}-light.webp" srcset="../assets/{name}-light-{half}.webp {half}w, ../assets/{name}-light.webp {w}w" sizes="{HIGHLIGHT_SIZES}" width="{w}" height="{h}" loading="lazy" decoding="async" alt="{alt}">'
        f'</picture></div>'
    )


def highlight(item):
    text, picture = (item, "") if isinstance(item, str) else (item[0], screenshot(item[1]))
    return f'<li>{picture}<p>{inline(text)}</p></li>'


SHA256_LINE = re.compile(r"^([0-9a-fA-F]{64})\s+\*?(.+)$")


def fetch_checksum(asset, allow_network):
    """Return the 64-char SHA-256 hex digest for a .sha256 release asset, or None."""
    if not allow_network:
        return None
    request = urllib.request.Request(asset["browser_download_url"], headers={"User-Agent": "release-notes-builder"})
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            text = response.read().decode("utf-8", "replace").strip()
    except OSError:
        return None
    match = SHA256_LINE.match(text.splitlines()[0]) if text else None
    return match[1].lower() if match else None


def verify_box(ident, zip_name, sha_asset, digest):
    """Render a compact disclosure for verifying a release download's SHA-256 checksum."""
    sha_link = f'<a href="{html.escape(sha_asset["browser_download_url"])}">.sha256 file</a>'
    rows = []
    if digest:
        rows.append(
            f'<div class="verify-row">'
            f'<div class="verify-label"><span>Checksum</span>'
            f'<button class="copy-mini" type="button" data-copy="sha-{ident}" data-copy-label="SHA-256 checksum" hidden>Copy</button></div>'
            f'<div class="code"><code id="sha-{ident}" tabindex="0">{digest}</code></div>'
            f'</div>'
        )
        cmd = f'echo "{digest}  $HOME/Downloads/{zip_name}" | shasum -a 256 -c'
        rows.append(
            f'<div class="verify-row">'
            f'<div class="verify-label"><span>Terminal</span>'
            f'<button class="copy-mini" type="button" data-copy="verify-{ident}" data-copy-label="Verification command" hidden>Copy</button></div>'
            f'<div class="code"><code id="verify-{ident}" tabindex="0">{html.escape(cmd)}</code></div>'
            f'</div>'
        )
        lead = f'Check this build against its SHA-256 checksum, or download the {sha_link}.'
    else:
        cmd = f'shasum -a 256 -c {sha_asset["name"]}'
        rows.append(
            f'<div class="verify-row">'
            f'<div class="verify-label"><span>Terminal</span>'
            f'<button class="copy-mini" type="button" data-copy="verify-{ident}" data-copy-label="Verification command" hidden>Copy</button></div>'
            f'<div class="code"><code id="verify-{ident}" tabindex="0">{html.escape(cmd)}</code></div>'
            f'</div>'
        )
        lead = f'Put the download and its {sha_link} in the same folder, then run this in Terminal.'
    return (
        '<details class="verify">\n'
        '<summary>Verify this download (SHA-256)</summary>\n'
        f'<div class="inside"><p>{lead}</p>{"".join(rows)}</div>\n'
        '</details>'
    )


def release_type(release, notes):
    """Classify a release as hotfix, alpha, beta, rc, or stable."""
    summary_text = " ".join(b[1] for b in notes["summary"] if b[0] == "p")
    tag = release["tag_name"]
    if re.search(r"\bhotfix\b", summary_text, re.I) or (re.search(r"-(?:alpha|beta|rc)\.\d+\.\d+", tag) and len(notes["changes"]) == 1):
        return "hotfix"
    m = TAG.fullmatch(tag)
    return m[2] if m and m[2] else "stable"


def notes_markdown(release, notes):
    """Render clean Markdown for copying or exporting a release's notes."""
    lines = [f"# {release['name']}"]
    date = datetime.date.fromisoformat(release["published_at"][:10])
    meta = [f"{date:%B} {date.day}, {date.year}"]
    if notes["build"]:
        meta.append(f"Build {notes['build']}")
    lines.append(" · ".join(meta))
    for block in notes["summary"]:
        if block[0] == "p":
            lines.extend(["", block[1]])
    for title, items in notes["changes"]:
        lines.extend(["", f"## {title}"])
        for block in items:
            if block[0] == "h":
                lines.extend(["", f"### {block[2]}"])
            elif block[0] == "p":
                lines.extend(["", block[1]])
            elif block[0] == "ul":
                lines.append("")
                lines.extend(f"- {item}" for item in block[1])
    if notes["try"]:
        lines.extend(["", "## What to try"])
        for block in notes["try"]:
            if block[0] == "h":
                lines.extend(["", f"### {block[2]}"])
            elif block[0] == "p":
                lines.extend(["", block[1]])
            elif block[0] == "ul":
                lines.append("")
                lines.extend(f"- {item}" for item in block[1])
    return "\n".join(lines).strip() + "\n"


def article(release, latest, index, checksum_cache, allow_network=True):
    tag, notes = release["tag_name"], parse(release)
    ident = anchor(tag)
    kind_type = release_type(release, notes)
    date = datetime.date.fromisoformat(release["published_at"][:10])
    meta = [f'<time datetime="{date}">{date:%B} {date.day}, {date.year}</time>']
    if notes["build"]:
        meta.append(f'Build {notes["build"]}')
    links = [f'<a class="button quiet small" href="{html.escape(release["html_url"])}" aria-describedby="{ident}-h">View on GitHub</a>']
    zip_asset = next((a for a in release["assets"] if a["name"].endswith(".zip")), None)
    sha_asset = next((a for a in release["assets"] if a["name"].endswith(".zip.sha256")), None)
    if zip_asset:
        size = zip_asset["size"] / 1_000_000
        look = "button small download" if latest else "button quiet small download"
        links.insert(0, f'<a class="{look}" href="{html.escape(zip_asset["browser_download_url"])}" aria-describedby="{ident}-h">Download ({size:.1f} MB)</a>')

    badges = []
    if latest:
        badges.append('<span class="badge">Latest</span>')
    if kind_type == "hotfix":
        badges.append('<span class="badge hotfix">Hotfix</span>')
    badge_html = (" " + " ".join(badges)) if badges else ""

    seen_ids = set()
    only_group = len(notes["changes"]) == 1
    groups = []
    for title, items in notes["changes"]:
        kind = KINDS.get(title) or sys.exit(f"{tag}: unknown group {title!r}")
        groups.append(disclosure(title, kind, items, only_group or (latest and kind == "new"), ident, seen_ids))
    if notes["try"]:
        groups.append(disclosure("What to try", "try", notes["try"], not notes["changes"], ident, seen_ids))

    release_toggle_html = f' <button class="release-toggle" type="button" data-release="{ident}" hidden>Expand all</button>' if len(groups) > 1 else ""

    release_url = f'{SITE}whats-new/#{ident}'
    parts = [f'<article class="release{" latest" if latest else ""}" id="{ident}" data-index="{index}" data-type="{kind_type}" aria-labelledby="{ident}-h">',
             '<header>',
             '<div>',
             f'<h2><a id="{ident}-h" href="#{ident}">{html.escape(release["name"].removeprefix("Cirrus "))}</a>{badge_html}'
             + f' <span class="heading-actions">'
             + f'<button class="copy-link" type="button" data-copy-url="{release_url}" aria-label="Copy link to {html.escape(release["name"])}" title="Copy link" hidden><svg class="icon-default" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-link"/></svg><svg class="icon-check" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-check"/></svg></button>'
             + f'<button class="copy-md" type="button" data-copy-md="{ident}" aria-label="Copy Markdown notes for {html.escape(release["name"])}" title="Copy Markdown" hidden><svg class="icon-default" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-md"/></svg><svg class="icon-check" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-check"/></svg></button>'
             + f'</span></h2>',
             f'<p class="meta">{" · ".join(meta)}{release_toggle_html}</p>',
             '</div>',
             f'<p class="links">{" ".join(links)}</p>',
             '</header>']
    if zip_asset and sha_asset:
        digest = fetch_checksum(sha_asset, allow_network)
        checksum_cache[ident] = digest
        parts.append(verify_box(ident, zip_asset["name"], sha_asset, digest))
    parts.append(f'<div class="summary">\n{render(notes["summary"])}\n</div>')
    if tag in HIGHLIGHTS:
        parts.append(f'<ul class="highlights" role="list" aria-label="Highlights">{"".join(map(highlight, HIGHLIGHTS[tag]))}</ul>')
    if groups:
        parts += ['<div class="groups">', *groups, '</div>']
    parts.append('</article>')
    return "\n".join(parts)


def toc_item(release):
    date = datetime.date.fromisoformat(release["published_at"][:10])
    notes = parse(release)
    kind_type = release_type(release, notes)
    full_name = release["name"].removeprefix("Cirrus ")
    m = TAG.fullmatch(release["tag_name"])
    series_prefix = m[1] if m else ""
    if series_prefix and full_name.startswith(series_prefix + " "):
        short = full_name.removeprefix(series_prefix + " ")
        label_html = f'<span class="ver-series">{html.escape(series_prefix)} </span>{html.escape(short)}'
    else:
        label_html = html.escape(full_name)
    cls = ' class="is-hotfix"' if kind_type == "hotfix" else ""
    return (
        f'<li><a href="#{anchor(release["tag_name"])}"{cls} aria-label="{html.escape(full_name)}, {date:%B} {date.day}">'
        f'<span class="ver-label">{label_html}</span> <small><time datetime="{date}">{date:%b} {date.day}</time></small></a></li>'
    )


def stamp_asset_versions(text):
    """Add or update ?v=<hash> query strings on style.css and site.js references."""
    for filename in ("style.css", "site.js"):
        digest = hashlib.sha256((ROOT / "assets" / filename).read_bytes()).hexdigest()[:8]
        text = re.sub(rf'((?:assets/){re.escape(filename)})(?:\?v=[0-9a-f]+)?', rf'\1?v={digest}', text)
    return text


def home_page(releases, checksum_cache):
    """Update index.html with the latest version, download size, pill, SHA-256, highlights, and asset hashes."""
    latest = releases[0]
    tag = latest["tag_name"]
    version = html.escape(latest["name"].removeprefix("Cirrus "))
    notes = parse(latest)
    date = datetime.date.fromisoformat(latest["published_at"][:10])
    zip_asset = next((a for a in latest.get("assets", []) if a["name"].endswith(".zip")), None)
    sha_asset = next((a for a in latest.get("assets", []) if a["name"].endswith(".zip.sha256")), None)
    ident = anchor(tag)
    digest = checksum_cache.get(ident)

    text = HOME.read_text(encoding="utf-8")
    for pattern in (r'(<p class="meta">Version )[^<·]+?( ·)', r'("softwareVersion": ")[^"]+(")'):
        text, found = re.subn(pattern, lambda m: m[1] + version + m[2], text)
        if found != 1:
            sys.exit(f"{HOME.name}: expected one version number matching {pattern!r}, found {found}")

    # Update download button with live zip size.
    if zip_asset:
        size = f'{zip_asset["size"] / 1_000_000:.1f} MB'
        text = re.sub(
            r'(<a class="button download"[^>]*>)Download the alpha(?: \([^)]+\))?(</a>)',
            rf'\1Download the alpha ({size})\2',
            text,
            count=1,
        )

    # Update latest release pill.
    meta_bits = [version]
    if notes["build"]:
        meta_bits.append(f'Build {notes["build"]}')
    meta_bits.append(f'{date:%b} {date.day}')
    pill = f'<!-- LATEST_PILL_START --><a class="latest-pill" href="whats-new/#{ident}"><span class="pill-tag">New</span> <span>{" · ".join(meta_bits)}</span> <span aria-hidden="true">→</span></a><!-- LATEST_PILL_END -->'
    text = re.sub(r'<!-- LATEST_PILL_START -->.*?<!-- LATEST_PILL_END -->', pill, text, flags=re.S)

    # Inject exact SHA-256 verification into Installing Cirrus.
    if zip_asset and sha_asset and digest:
        cmd = f'echo "{digest}  $HOME/Downloads/{zip_asset["name"]}" | shasum -a 256 -c'
        verify_html = (
            f'<!-- LATEST_VERIFY_START -->'
            f'<p>Verify <strong>{version}</strong> against its SHA-256 checksum, or download the <a href="{html.escape(sha_asset["browser_download_url"])}">.sha256 file</a>.</p>'
            f'<div class="code-row"><div class="code-label"><span>Checksum</span><button class="copy-mini" type="button" data-copy="cmd-sha" data-copy-label="SHA-256 checksum" hidden>Copy</button></div><div class="code"><code id="cmd-sha" tabindex="0">{digest}</code></div></div>'
            f'<div class="code-row"><div class="code-label"><span>Terminal</span><button class="copy-mini" type="button" data-copy="cmd-checksum" data-copy-label="Verification command" hidden>Copy</button></div><div class="code"><code id="cmd-checksum" tabindex="0">{html.escape(cmd)}</code></div></div>'
            f'<!-- LATEST_VERIFY_END -->'
        )
        text = re.sub(r'<!-- LATEST_VERIFY_START -->.*?<!-- LATEST_VERIFY_END -->', verify_html, text, flags=re.S)

    # Inject latest highlights mini-strip above the closing CTA.
    hl_items = HIGHLIGHTS.get(tag, [])
    if hl_items:
        bullets = "".join(
            f'<li>{inline(item if isinstance(item, str) else item[0])}</li>'
            for item in hl_items[:3]
        )
        strip = (
            '<!-- LATEST_HIGHLIGHTS_START -->'
            f'<section class="block wrap" aria-labelledby="latest-hl-h">'
            f'<div class="card latest-strip reveal">'
            f'<div class="latest-strip-head"><h2 id="latest-hl-h">New in {version}</h2>'
            f'<a class="button quiet small" href="whats-new/#{ident}">Full release notes →</a></div>'
            f'<ul class="latest-strip-list">{bullets}</ul>'
            f'</div></section>'
            '<!-- LATEST_HIGHLIGHTS_END -->'
        )
        text = re.sub(r'<!-- LATEST_HIGHLIGHTS_START -->.*?<!-- LATEST_HIGHLIGHTS_END -->', strip, text, flags=re.S)

    return stamp_asset_versions(text)


def install_page(releases, checksum_cache):
    """Update install/index.html with live download size, SHA-256 checksum, and fresh asset hashes."""
    install_path = ROOT / "install" / "index.html"
    latest = releases[0]
    version = html.escape(latest["name"].removeprefix("Cirrus "))
    zip_asset = next((a for a in latest.get("assets", []) if a["name"].endswith(".zip")), None)
    sha_asset = next((a for a in latest.get("assets", []) if a["name"].endswith(".zip.sha256")), None)
    ident = anchor(latest["tag_name"])
    digest = checksum_cache.get(ident)
    text = install_path.read_text(encoding="utf-8")

    if zip_asset:
        size = f'{zip_asset["size"] / 1_000_000:.1f} MB'
        dl = f'<!-- INSTALL_DOWNLOAD_START --><a class="button download" href="{html.escape(zip_asset["browser_download_url"])}">Download {version} ({size})</a><!-- INSTALL_DOWNLOAD_END -->'
        text = re.sub(r'<!-- INSTALL_DOWNLOAD_START -->.*?<!-- INSTALL_DOWNLOAD_END -->', dl, text, flags=re.S)

    if zip_asset and sha_asset and digest:
        cmd = f'echo "{digest}  $HOME/Downloads/{zip_asset["name"]}" | shasum -a 256 -c'
        verify_html = (
            f'<!-- LATEST_VERIFY_START -->'
            f'<p>Verify <strong>{version}</strong> against its SHA-256 checksum, or download the <a href="{html.escape(sha_asset["browser_download_url"])}">.sha256 file</a>.</p>'
            f'<div class="code-row"><div class="code-label"><span>Checksum</span><button class="copy-mini" type="button" data-copy="install-sha" data-copy-label="SHA-256 checksum" hidden>Copy</button></div><div class="code"><code id="install-sha" tabindex="0">{digest}</code></div></div>'
            f'<div class="code-row"><div class="code-label"><span>Terminal</span><button class="copy-mini" type="button" data-copy="install-checksum" data-copy-label="Verification command" hidden>Copy</button></div><div class="code"><code id="install-checksum" tabindex="0">{html.escape(cmd)}</code></div></div>'
            f'<!-- LATEST_VERIFY_END -->'
        )
        text = re.sub(r'<!-- LATEST_VERIFY_START -->.*?<!-- LATEST_VERIFY_END -->', verify_html, text, flags=re.S)

    return stamp_asset_versions(text)


def sky():
    """The clouds from the main page, so they are drawn in one place."""
    found = re.search(r'<div class="sky".*?</div>', HOME.read_text(encoding="utf-8"), re.S)
    return found[0] if found else sys.exit(f"{HOME.name}: no sky to copy")


def toc_grouped(releases):
    """Group version navigation links by release series (e.g. 2027.1)."""
    series = {}
    for r in releases:
        m = TAG.fullmatch(r["tag_name"])
        key = m[1] if m else "Other"
        series.setdefault(key, []).append(r)
    if len(series) <= 1:
        return "<ul>\n" + "\n".join(toc_item(r) for r in releases) + "\n</ul>"
    blocks = []
    for key, items in series.items():
        inner = "\n".join(toc_item(r) for r in items)
        blocks.append(f'<div class="series"><p class="series-title">{html.escape(key)}</p><ul>\n{inner}\n</ul></div>')
    return "\n".join(blocks)


def asset_url(filename):
    """Relative asset path with a short content hash so deploys don't mix new HTML with cached CSS/JS."""
    data = (ROOT / "assets" / filename).read_bytes()
    digest = hashlib.sha256(data).hexdigest()[:8]
    return f"../assets/{filename}?v={digest}"


def page(releases, checksum_cache, allow_network=True):
    toc = toc_grouped(releases)
    body = "\n".join(article(r, i == 0, i, checksum_cache, allow_network) for i, r in enumerate(releases))
    filters = "\n".join(f'<label><input type="radio" name="kind" value="{k}"{" checked" if k == "all" else ""}><span>{v}</span></label>' for k, v in FILTERS.items())
    since_options = "\n".join(
        f'<option value="{anchor(r["tag_name"])}">{html.escape(r["name"].removeprefix("Cirrus "))}</option>'
        for r in releases[1:]
    )
    total_changes = sum(
        count(items)
        for r in releases
        for _, items in parse(r)["changes"]
    )
    earliest = min(datetime.date.fromisoformat(r["published_at"][:10]) for r in releases)
    stats_line = f'{len(releases)} releases · {total_changes} changes since {earliest:%b} {earliest.day}, {earliest.year}'
    title = "What’s New in Cirrus"
    description = "Release notes for Cirrus, the native Bluesky client for Mac: what’s new, improved and fixed in every version."
    year = datetime.date.today().year
    ld_json = json.dumps({
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "CollectionPage",
                "name": title,
                "description": description,
                "url": f"{SITE}whats-new/",
                "isPartOf": {"@type": "WebSite", "name": "Cirrus", "url": SITE},
            },
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Cirrus", "item": SITE},
                    {"@type": "ListItem", "position": 2, "name": "What’s New", "item": f"{SITE}whats-new/"},
                ],
            },
        ],
    }, ensure_ascii=False)
    return f'''<!DOCTYPE html>
<!-- Generated by cirrus/_tools/build.py. Edit that, not this file. -->
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>{title}</title>
  <meta name="description" content="{description}">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#8fc4fb" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#0e2a5c" media="(prefers-color-scheme: dark)">
  <link rel="canonical" href="{SITE}whats-new/">
  <link rel="alternate" type="application/atom+xml" title="Cirrus releases" href="feed.xml">
  <link rel="icon" href="../assets/favicon.png" type="image/png">
  <link rel="apple-touch-icon" href="../assets/apple-touch-icon.png">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Cirrus">
  <meta property="og:title" content="{title}">
  <meta property="og:description" content="{description}">
  <meta property="og:url" content="{SITE}whats-new/">
  <meta property="og:image" content="{SITE}assets/og.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="The Cirrus app icon beside the words: A Bluesky app made for the Mac.">
  <meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">
  {ld_json}
  </script>
  <link rel="stylesheet" href="{asset_url("style.css")}">
  <link rel="stylesheet" href="{asset_url("whats-new.css")}">
  <script type="module" src="{asset_url("site.js")}"></script>
  <script type="module" src="{asset_url("whats-new.js")}"></script>
</head>
<body>
  <a class="skip" href="#main">Skip to the release notes</a>
  <header class="nav">
    <nav class="wrap" aria-label="Main">
      <a class="brand" href="../"><picture><source media="(prefers-color-scheme: dark)" type="image/webp" srcset="../assets/icon-dark.webp"><source type="image/webp" srcset="../assets/favicon.webp"><img src="../assets/favicon.png" alt="" width="28" height="28"></picture>Cirrus</a>
      <ul>
        <li><a href="../features/">Features</a></li>
        <li><a href="../shortcuts/">Shortcuts</a></li>
        <li><a href="../install/">Install</a></li>
        <li><a href="./" aria-current="page">What’s New</a></li>
        <li><a href="../help/">Help</a></li>
      </ul>
      <div class="nav-end">
        <a class="button small get" href="{GITHUB}/releases/latest">Download</a>
        <details class="menu">
          <summary aria-label="Menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16"/><path d="M4 16h16"/></svg></summary>
          <ul>
            <li><a href="../features/">Features</a></li>
            <li><a href="../shortcuts/">Shortcuts</a></li>
            <li><a href="../install/">Install</a></li>
            <li><a href="./" aria-current="page">What’s New</a></li>
            <li><a href="../help/">Help</a></li>
          </ul>
        </details>
      </div>
    </nav>
  </header>
  {sky()}

  <div class="wrap changelog">
    <header class="intro">
      <h1>What’s New</h1>
      <p class="lede">Every Cirrus release, newest first.</p>
      <p class="meta">Cirrus needs a Mac with Apple silicon and macOS 15 Sequoia or later. Builds aren’t notarized yet, so see <a href="../#install">how to install and verify a download</a>, and <a href="../#missing">what’s still missing</a>.</p>
      <p class="meta stats">{stats_line} · <a href="feed.xml">Atom</a> · <a href="releases.json">JSON</a></p>
    </header>
    <div class="rail">
      <search>
        <form class="filter" autocomplete="off">
          <div class="find-row">
            <label class="find">
              <span class="unseen">Search the release notes</span>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></svg>
              <input type="search" name="find" placeholder="Search changes" enterkeyhint="search" spellcheck="false" aria-keyshortcuts="/">
              <kbd class="search-hint" aria-hidden="true">/</kbd>
            </label>
            <button class="search-help-btn" type="button" aria-label="Search tips and shortcuts" aria-keyshortcuts="?" aria-haspopup="dialog" aria-expanded="false" aria-controls="search-help" title="Search tips (?)">?</button>
          </div>
          <fieldset>
            <legend class="unseen">Kind of change</legend>
{filters}
          </fieldset>
          <div class="filter-extra">
            <label class="since-select">
              <span class="unseen">Show changes since version</span>
              <select name="since">
                <option value="">Changes since…</option>
{since_options}
              </select>
            </label>
            <label class="hotfix-toggle">
              <input class="unseen" type="checkbox" name="hideHotfixes">
              <span>Hide hotfixes</span>
            </label>
            <label class="hotfix-toggle sort-toggle" title="Show oldest matching releases first">
              <input class="unseen" type="checkbox" name="sort">
              <span>Oldest first</span>
            </label>
          </div>
          <div class="active-chips" role="group" aria-label="Active search filters" hidden></div>
        </form>
        <div class="rail-actions">
          <button class="button quiet small toggle-all" type="button" hidden>Expand all releases</button>
        </div>
      </search>
      <nav class="versions" aria-label="Versions">
{toc}
      </nav>
    </div>
    <main id="main">
      <div class="results">
        <p role="status"></p>
        <div class="result-actions">
          <button class="button quiet small search-all" type="button" hidden>Search all kinds</button>
          <button class="button quiet small" type="button" hidden>Show everything</button>
        </div>
        <div class="quick-chips" role="group" aria-label="Suggested searches" hidden>
          <button type="button" data-suggest="kind:fixed">Fixes</button>
          <button type="button" data-suggest="topic:Notifications">Notifications</button>
          <button type="button" data-suggest="topic:GIFs">GIFs</button>
          <button type="button" data-suggest="has:code">Shortcuts &amp; code</button>
          <button type="button" data-suggest="build:>=600">Build ≥ 600</button>
          <button type="button" data-suggest="(avatar OR banner)">Avatars or banners</button>
        </div>
      </div>
{body}
      <div class="show-older-wrap">
        <button class="button quiet show-older" type="button" hidden>Show older releases</button>
      </div>
    </main>
  </div>

  <footer>
    <div class="wrap footer-grid">
      <div class="footer-brand">
        <a class="brand" href="../"><picture><source media="(prefers-color-scheme: dark)" type="image/webp" srcset="../assets/icon-dark.webp"><source type="image/webp" srcset="../assets/favicon.webp"><img src="../assets/favicon.png" alt="" width="24" height="24"></picture>Cirrus</a>
        <p>A native Bluesky client made for the Mac.</p>
        <p class="legal-note">© {year} Evelyn Rose. Independent project, not affiliated with Bluesky.</p>
      </div>
      <div class="footer-col">
        <h3>Product</h3>
        <ul>
          <li><a href="../features/">Features</a></li>
          <li><a href="../shortcuts/">Shortcuts</a></li>
          <li><a href="../install/">Install</a></li>
          <li><a href="./" aria-current="page">What’s New</a></li>
        </ul>
      </div>
      <div class="footer-col">
        <h3>Support</h3>
        <ul>
          <li><a href="../help/">Help</a></li>
          <li><a href="{GITHUB}">GitHub</a></li>
          <li><a href="https://bsky.app/profile/evieluvsrainbows.bsky.social">Bluesky</a></li>
        </ul>
      </div>
      <div class="footer-col">
        <h3>Legal &amp; More</h3>
        <ul>
          <li><a href="../privacy/">Privacy</a></li>
          <li><a href="../terms/">Terms</a></li>
          <li><a href="/perch/">Meet Perch</a></li>
          <li><a href="/">More apps</a></li>
        </ul>
      </div>
    </div>
  </footer>
  <button class="button quiet small jump-top" type="button" aria-label="Back to search and versions" hidden>↑ Filter &amp; versions</button>
  <dialog class="search-help" id="search-help" aria-labelledby="search-help-title">
    <div class="search-help-card">
      <div class="search-help-head">
        <h2 id="search-help-title">Search tips</h2>
        <button class="search-help-close" type="button" aria-label="Close search tips"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </div>
      <section class="search-help-section" aria-labelledby="search-help-syntax">
        <h3 id="search-help-syntax">Query syntax (click any example to try it)</h3>
        <dl class="search-help-list">
          <div>
            <dt><button class="search-example" type="button" data-example="&quot;edit profile&quot;"><code>&quot;exact phrase&quot;</code></button> <button class="search-example" type="button" data-example="gifs -loading"><code>-word</code></button></dt>
            <dd>Match phrases in order, or exclude a term / <code>-&quot;phrase&quot;</code></dd>
          </div>
          <div>
            <dt><button class="search-example" type="button" data-example="(avatar OR banner) -svg"><code>OR</code> <code>|</code> <code>( )</code></button></dt>
            <dd>Boolean grouping — e.g. <code>(avatar OR banner) -svg</code></dd>
          </div>
          <div>
            <dt><button class="search-example" type="button" data-example="kind:fixed gifs"><code>kind:</code></button> <button class="search-example" type="button" data-example="topic:&quot;Edit Profile&quot;"><code>topic:</code></button> <button class="search-example" type="button" data-example="type:hotfix"><code>type:</code></button></dt>
            <dd>Filter by <code>new</code>, <code>improved</code>, <code>fixed</code>, <code>try</code>; heading (<code>in:</code>); or channel (<code>alpha</code>, <code>hotfix</code>)</dd>
          </div>
          <div>
            <dt><button class="search-example" type="button" data-example="since:2027-1-alpha-2"><code>since:</code></button> <button class="search-example" type="button" data-example="until:2027-1-alpha-2"><code>until:</code></button> <button class="search-example" type="button" data-example="version:alpha.4"><code>version:</code></button> <button class="search-example" type="button" data-example="build:>=600"><code>build:</code></button></dt>
            <dd>Version bounds, tags, and build numbers (<code>&gt;=</code>, <code>&lt;=</code>, <code>500..700</code>)</dd>
          </div>
          <div>
            <dt><button class="search-example" type="button" data-example="after:2026-12-25"><code>after:</code></button> <button class="search-example" type="button" data-example="before:2026-12-24"><code>before:</code></button> <button class="search-example" type="button" data-example="on:2026-12-25"><code>on:</code></button></dt>
            <dd>Release date filters (<code>YYYY-MM-DD</code>, optional <code>&gt;</code>, <code>&lt;=</code>)</dd>
          </div>
          <div>
            <dt><button class="search-example" type="button" data-example="has:code"><code>has:</code></button> <button class="search-example" type="button" data-example="summary:notifications"><code>summary:</code></button> <button class="search-example" type="button" data-example="title:alpha"><code>title:</code></button> <button class="search-example" type="button" data-example="note:Command-C"><code>note:</code></button></dt>
            <dd><code>has:highlight|screenshot|code|link</code> or scope to summary, title, or bullet text</dd>
          </div>
          <div>
            <dt><button class="search-example" type="button" data-example="=tab"><code>=word</code></button> <button class="search-example" type="button" data-example="/command-\\d/"><code>/regex/</code></button> <button class="search-example" type="button" data-example="command-c"><code>cmd</code> <code>opt</code> <code>ctrl</code></button></dt>
            <dd>Whole-word match, regex, or Mac modifier symbols (⌘ ⌥ ⌃ ⇧)</dd>
          </div>
        </dl>
      </section>
      <section class="search-help-section" aria-labelledby="search-help-keys">
        <h3 id="search-help-keys">Keyboard</h3>
        <dl class="search-help-keys">
          <div><dt>Focus search</dt><dd><kbd>/</kbd></dd></div>
          <div><dt>Autocomplete</dt><dd><kbd>↑</kbd><kbd>↓</kbd><kbd>Tab</kbd></dd></div>
          <div><dt>Next / previous match</dt><dd><kbd>Enter</kbd> <kbd>Shift</kbd><kbd>Enter</kbd></dd></div>
          <div><dt>Clear search</dt><dd><kbd>Esc</kbd></dd></div>
          <div><dt>Toggle this guide</dt><dd><kbd>?</kbd></dd></div>
        </dl>
      </section>
      <p class="search-help-foot">Filters and view options (<code>?sort=oldest</code>, <code>?match=preserve</code>) sync to the page URL, so you can bookmark or share any search.</p>
    </div>
  </dialog>
  <svg width="0" height="0" aria-hidden="true" style="position:absolute;pointer-events:none">
    <defs>
      <symbol id="icon-new" viewBox="0 0 24 24">{ICONS["new"]}</symbol>
      <symbol id="icon-better" viewBox="0 0 24 24">{ICONS["better"]}</symbol>
      <symbol id="icon-fixed" viewBox="0 0 24 24">{ICONS["fixed"]}</symbol>
      <symbol id="icon-try" viewBox="0 0 24 24">{ICONS["try"]}</symbol>
      <symbol id="icon-link" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></symbol>
      <symbol id="icon-md" viewBox="0 0 24 24"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 15h8M8 11h2"/></symbol>
      <symbol id="icon-check" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></symbol>
      <filter id="glass-lens" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
        <feImage href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' preserveAspectRatio='none'%3E%3Cdefs%3E%3ClinearGradient id='x' x1='0' x2='1' y1='0' y2='0'%3E%3Cstop offset='0%25' stop-color='rgb(220,128,128)'/%3E%3Cstop offset='22%25' stop-color='rgb(128,128,128)'/%3E%3Cstop offset='78%25' stop-color='rgb(128,128,128)'/%3E%3Cstop offset='100%25' stop-color='rgb(36,128,128)'/%3E%3C/linearGradient%3E%3ClinearGradient id='y' x1='0' x2='0' y1='0' y2='1'%3E%3Cstop offset='0%25' stop-color='rgb(128,220,128)'/%3E%3Cstop offset='28%25' stop-color='rgb(128,128,128)'/%3E%3Cstop offset='72%25' stop-color='rgb(128,128,128)'/%3E%3Cstop offset='100%25' stop-color='rgb(128,36,128)'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='100' height='100' fill='url(%23x)'/%3E%3Crect width='100' height='100' fill='url(%23y)' opacity='0.5' style='mix-blend-mode:overlay'/%3E%3C/svg%3E" result="lens-map" x="0%" y="0%" width="100%" height="100%" preserveAspectRatio="none"/>
        <feDisplacementMap in="SourceGraphic" in2="lens-map" scale="10" xChannelSelector="R" yChannelSelector="G"/>
      </filter>
    </defs>
  </svg>
</body>
</html>
'''


def feed_entry_html(notes):
    """Render full release notes HTML for the Atom feed."""
    parts = []
    if notes["summary"]:
        parts.append(render(notes["summary"]))
    for title, items in notes["changes"]:
        parts.append(f"<h3>{inline(title)}</h3>")
        for block in items:
            if block[0] == "h":
                parts.append(f"<h4>{inline(block[2])}</h4>")
            else:
                parts.append(render([block]))
    if notes["try"]:
        parts.append("<h3>What to try</h3>")
        for block in notes["try"]:
            if block[0] == "h":
                parts.append(f"<h4>{inline(block[2])}</h4>")
            else:
                parts.append(render([block]))
    return "\n".join(parts).replace('href="#', f'href="{SITE}whats-new/#')


def feed(releases):
    entries = []
    for r in releases:
        notes = parse(r)
        url = f'{SITE}whats-new/#{anchor(r["tag_name"])}'
        summary_html = render(notes["summary"]).replace('href="#', f'href="{SITE}whats-new/#')
        content_html = feed_entry_html(notes)
        zip_asset = next((a for a in r.get("assets", []) if a["name"].endswith(".zip")), None)
        enclosure = ""
        if zip_asset:
            enclosure = f'\n    <link rel="enclosure" type="application/zip" length="{zip_asset["size"]}" href="{html.escape(zip_asset["browser_download_url"])}"/>'
        entries.append(f'''  <entry>
    <title>{html.escape(r["name"])}</title>
    <id>{url}</id>
    <link href="{url}"/>{enclosure}
    <updated>{r["published_at"]}</updated>
    <summary type="html">{html.escape(summary_html)}</summary>
    <content type="html">{html.escape(content_html)}</content>
  </entry>''')
    updated = max(r["published_at"] for r in releases)
    return f'''<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Cirrus releases</title>
  <id>{SITE}whats-new/</id>
  <link href="{SITE}whats-new/"/>
  <link rel="self" href="{SITE}whats-new/feed.xml"/>
  <updated>{updated}</updated>
  <author><name>Evelyn Rose</name></author>
{chr(10).join(entries)}
</feed>
'''


def releases_json(releases, checksum_cache):
    """Build structured JSON data for native in-app What's New cards and Markdown copying."""
    payload = {"site": f"{SITE}whats-new/", "releases": []}
    for r in releases:
        notes = parse(r)
        ident = anchor(r["tag_name"])
        zip_asset = next((a for a in r.get("assets", []) if a["name"].endswith(".zip")), None)
        counts = {KINDS[title]: count(items) for title, items in notes["changes"] if title in KINDS}
        if notes["try"]:
            counts["try"] = count(notes["try"])
        payload["releases"].append({
            "id": ident,
            "tag": r["tag_name"],
            "name": r["name"],
            "version": r["name"].removeprefix("Cirrus "),
            "build": notes["build"],
            "date": r["published_at"][:10],
            "publishedAt": r["published_at"],
            "type": release_type(r, notes),
            "url": f"{SITE}whats-new/#{ident}",
            "githubUrl": r["html_url"],
            "downloadUrl": zip_asset["browser_download_url"] if zip_asset else None,
            "downloadSize": zip_asset["size"] if zip_asset else None,
            "sha256": checksum_cache.get(ident),
            "summary": " ".join(b[1] for b in notes["summary"] if b[0] == "p"),
            "markdown": notes_markdown(r, notes),
            "counts": counts,
        })
    return json.dumps(payload, indent=2, ensure_ascii=False) + "\n"


def validate_anchors(html_text):
    """Verify every internal #anchor link on the What's New page points to a real ID."""
    ids = set(re.findall(r'\bid="([^"]+)"', html_text))
    broken = sorted({href for href in re.findall(r'href="#([^"]+)"', html_text) if href not in ids})
    if broken:
        sys.exit(f"Broken internal anchor link(s) in whats-new/index.html: {', '.join(broken)}")


def fetch_releases(url=API):
    """Fetch all pages of GitHub releases via Link: rel="next" headers."""
    items = []
    while url:
        request = urllib.request.Request(url, headers={"Accept": "application/vnd.github+json", "User-Agent": "release-notes-builder"})
        with urllib.request.urlopen(request, timeout=30) as response:
            items.extend(json.load(response))
            link_header = response.headers.get("Link", "")
        next_match = re.search(r'<([^>]+)>;\s*rel="next"', link_header)
        url = next_match[1] if next_match else None
    return items


def main():
    from_file = len(sys.argv) > 1
    if from_file:
        data = json.loads(Path(sys.argv[1]).read_text())
    else:
        data = fetch_releases()
    releases = sorted((r for r in data if not r["draft"] and TAG.fullmatch(r["tag_name"])),
                      key=lambda r: r["published_at"], reverse=True)
    if not releases:
        sys.exit("No releases found; leaving the page as it is.")
    # Build everything before writing anything, so a failure changes nothing.
    checksum_cache = {}
    html_out = page(releases, checksum_cache, allow_network=not from_file)
    validate_anchors(html_out)
    files = {
        OUT / "index.html": html_out,
        OUT / "feed.xml": feed(releases),
        OUT / "releases.json": releases_json(releases, checksum_cache),
        HOME: home_page(releases, checksum_cache),
    }
    for static_page in (ROOT / "features" / "index.html", ROOT / "shortcuts" / "index.html", ROOT / "privacy" / "index.html", ROOT / "terms" / "index.html", ROOT / "help" / "index.html", ROOT / "404.html"):
        if static_page.exists():
            files[static_page] = stamp_asset_versions(static_page.read_text(encoding="utf-8"))
    if (ROOT / "install" / "index.html").exists():
        files[ROOT / "install" / "index.html"] = install_page(releases, checksum_cache)
    OUT.mkdir(exist_ok=True)
    for path, text in files.items():
        path.write_text(text, encoding="utf-8")
    print(f"Wrote {len(releases)} releases to {OUT} and set the version on {HOME.name}")


if __name__ == "__main__":
    main()
