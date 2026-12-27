// Polite live region for announcing button state changes (e.g. copy/share feedback) to screen readers.
let announcer;
function announce(message) {
  if (!announcer) {
    announcer = document.createElement("span");
    announcer.className = "unseen";
    announcer.setAttribute("role", "status");
    announcer.setAttribute("aria-live", "polite");
    document.body.append(announcer);
  }
  announcer.textContent = "";
  requestAnimationFrame(() => (announcer.textContent = message));
}

// Copy buttons. They stay hidden when the clipboard isn't available.
for (const button of document.querySelectorAll("[data-copy]")) {
  if (!navigator.clipboard) continue;
  let reset;
  button.hidden = false;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(document.getElementById(button.dataset.copy).textContent);
      const label = button.dataset.copyLabel || "Command";
      button.textContent = "Copied";
      announce(`${label} copied to clipboard`);
    } catch {
      button.textContent = "Select and copy";
      announce("Couldn’t copy automatically. Select the text and copy it.");
    }
    clearTimeout(reset);
    reset = setTimeout(() => (button.textContent = "Copy"), 2000);
  });
}

// The menu on small screens. It opens and closes without this; this also closes it when you'd expect.
const menu = document.querySelector(".menu");
if (menu) {
  document.addEventListener("click", (event) => {
    if (!menu.open) return;
    if (event.target.closest(".menu summary")) return;
    if (event.target.closest(".menu a")) {
      menu.open = false;
    } else if (!event.target.closest(".menu")) {
      event.preventDefault();
      menu.open = false;
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !menu.open) return;
    menu.open = false;
    menu.querySelector("summary").focus();
  });
  menu.addEventListener("focusout", (event) => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
  });
  // Close the drawer if the viewport widens past the mobile-menu breakpoint.
  matchMedia("(min-width: 56.0625rem)").addEventListener("change", (event) => {
    if (event.matches) menu.open = false;
  });

  // Holds the page still behind the open menu, so Safari's toolbar can't move underneath it. The menu itself can still scroll.
  // Pinching on a trackpad arrives as a wheel event with ctrlKey set, and may still zoom.
  const hold = (event) => {
    if (event.ctrlKey) return;
    const list = menu.querySelector("ul");
    const inList = list.contains(event.target) && list.scrollHeight > list.clientHeight;
    if (menu.open && getComputedStyle(menu).display !== "none" && !inList) event.preventDefault();
  };
  const holdKeys = (event) => {
    if (!menu.open || getComputedStyle(menu).display === "none") return;
    const scrollKeys = new Set([" ", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);
    if (!scrollKeys.has(event.key)) return;
    if (event.key === " " && event.target.closest("summary, a, button")) return;
    const list = menu.querySelector("ul");
    const inList = list.contains(event.target) && list.scrollHeight > list.clientHeight;
    if (!inList) event.preventDefault();
  };
  document.addEventListener("touchmove", hold, { passive: false });
  document.addEventListener("wheel", hold, { passive: false });
  document.addEventListener("keydown", holdKeys);
}

// Keep hero screenshot alt text accurate for the compact mobile layout (no sidebar) vs desktop layout.
const heroShot = document.querySelector(".hero .shot");
if (heroShot) {
  const wideQuery = matchMedia("(min-width: 40.0625rem)");
  const compactAlt = "The Cirrus window showing the Home feed, with a photo post and a reply threaded under it, and a post with a link card";
  const wideAlt = "The Cirrus window: a sidebar with Home, Notifications, Search and Saved beside the Home feed, showing a photo post with a reply threaded under it, and a post with a link card";
  const syncAlt = () => (heroShot.alt = wideQuery.matches ? wideAlt : compactAlt);
  wideQuery.addEventListener("change", syncAlt);
  syncAlt();
}

// Phones and tablets can't use a Mac download, so they get a way to send themselves the page.
const share = document.querySelector(".share");
if (matchMedia("(hover: none) and (pointer: coarse)").matches && (navigator.share || navigator.clipboard)) {
  document.documentElement.classList.add("handheld");
  if (share) {
    const label = navigator.share ? "Share to your Mac" : share.textContent;
    const url = document.querySelector("link[rel=canonical]").href;
    let reset;
    share.textContent = label;
    share.hidden = false;
    share.addEventListener("click", async () => {
      try {
        if (navigator.share) return await navigator.share({ title: "Cirrus", url });
        await navigator.clipboard.writeText(url);
        share.textContent = "Link copied";
        announce("Link copied to clipboard");
      } catch (error) {
        if (error.name === "AbortError") return;
        share.textContent = "Couldn’t share the link";
        announce("Couldn’t share the link");
      }
      clearTimeout(reset);
      reset = setTimeout(() => (share.textContent = label), 2000);
    });
  }
}

// Marks the section being read in the navigation. Sections without a link there clear the mark.
const sections = [...document.querySelectorAll("main section")];
if (sections.length) {
  const links = [...document.querySelectorAll('.nav a[href^="#"], .doc-rail a[href^="#"]')];
  let queued = false;
  const reveal = (link) => {
    const list = link.closest(".doc-rail");
    if (!list) return;
    const box = list.getBoundingClientRect(), item = link.getBoundingClientRect();
    if (item.left < box.left || item.right > box.right - 40) list.scrollLeft += item.left - box.left - 20;
    if (item.top < box.top) list.scrollTop += item.top - box.top - 6;
    else if (item.bottom > box.bottom) list.scrollTop += item.bottom - box.bottom + 6;
  };
  const mark = () => {
    queued = false;
    const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
    const current = atEnd ? sections.at(-1) : sections.findLast((s) => s.getBoundingClientRect().top < innerHeight / 3);
    for (const link of links) {
      if (!current || link.hash !== `#${current.id}`) link.removeAttribute("aria-current");
      else if (!link.hasAttribute("aria-current")) {
        link.setAttribute("aria-current", "true");
        reveal(link);
      }
    }
  };
  const queue = () => {
    if (!queued) requestAnimationFrame(mark);
    queued = true;
  };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  // Also when a disclosure opens or closes, or the window is resized.
  new ResizeObserver(queue).observe(document.body);
  mark();
}

// Screenshot lightbox using a native <dialog>. Progressively enhances every .stage screenshot so users can inspect
// the full, uncropped capture (e.g. menus and settings) in the active light or dark appearance.
const stages = [...document.querySelectorAll(".stage picture")];
if (stages.length && typeof HTMLDialogElement === "function") {
  const darkQuery = matchMedia("(prefers-color-scheme: dark)");
  const largestCandidate = (srcset) => {
    let bestUrl = "", bestW = 0;
    for (const part of srcset.split(",")) {
      const [url, desc] = part.trim().split(/\s+/);
      const w = desc?.endsWith("w") ? parseFloat(desc) : 1;
      if (url && w >= bestW) {
        bestW = w;
        bestUrl = url;
      }
    }
    return bestUrl;
  };
  const pickFullSource = (picture) => {
    const img = picture.querySelector("img");
    if (darkQuery.matches) {
      const darkSource = picture.querySelector('source[media*="prefers-color-scheme: dark"]');
      if (darkSource?.srcset) {
        const url = largestCandidate(darkSource.srcset);
        if (url) return url;
      }
    }
    return img.getAttribute("src");
  };

  let dialog, lightboxImg, lightboxCaption, activePicture;
  const ensureDialog = () => {
    if (dialog) return dialog;
    dialog = document.createElement("dialog");
    dialog.className = "lightbox";
    dialog.setAttribute("aria-label", "Full-size screenshot");
    dialog.innerHTML =
      '<button class="lightbox-close" type="button" aria-label="Close screenshot"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
      '<figure class="lightbox-frame"><img alt=""><figcaption class="lightbox-caption"></figcaption></figure>';
    lightboxImg = dialog.querySelector("img");
    lightboxCaption = dialog.querySelector("figcaption");
    dialog.querySelector(".lightbox-close").addEventListener("click", () => dialog.close());
    // Close when clicking the dimmed backdrop outside the image and caption.
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog || event.target === dialog.querySelector(".lightbox-frame")) dialog.close();
    });
    dialog.addEventListener("close", () => {
      activePicture = undefined;
    });
    document.body.append(dialog);
    return dialog;
  };

  const openLightbox = (picture) => {
    const img = picture.querySelector("img");
    if (!img) return;
    activePicture = picture;
    const modal = ensureDialog();
    lightboxImg.src = pickFullSource(picture);
    lightboxImg.width = Number(img.getAttribute("width")) || img.naturalWidth;
    lightboxImg.height = Number(img.getAttribute("height")) || img.naturalHeight;
    lightboxImg.alt = img.alt;
    lightboxCaption.textContent = img.alt;
    modal.showModal();
  };

  darkQuery.addEventListener("change", () => {
    if (activePicture && dialog?.open) lightboxImg.src = pickFullSource(activePicture);
  });

  for (const picture of stages) {
    const img = picture.querySelector("img");
    if (!img) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "zoom-trigger";
    button.setAttribute("aria-label", `View full-size screenshot: ${img.alt}`);
    const hint = document.createElement("span");
    hint.className = "zoom-hint";
    hint.setAttribute("aria-hidden", "true");
    hint.innerHTML = '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M10 20H4v-6M20 4l-6 6M4 20l6-6"/></svg>';
    picture.parentNode.insertBefore(button, picture);
    button.append(picture, hint);
    button.addEventListener("click", () => openLightbox(picture));
  }
}

// Live filter for the keyboard shortcuts table on the home page.
const shortcutFilter = document.querySelector(".shortcut-filter");
if (shortcutFilter) {
  const rows = [...document.querySelectorAll(".keys dl > div")];
  const sections = [...document.querySelectorAll(".keys > div, .keys .column > div")].filter((el) => el.querySelector("dl"));
  shortcutFilter.addEventListener("input", () => {
    const q = shortcutFilter.value.trim().toLowerCase();
    for (const row of rows) {
      row.hidden = Boolean(q) && !row.textContent.toLowerCase().includes(q);
    }
    for (const section of sections) {
      section.hidden = [...section.querySelectorAll("dl > div")].every((r) => r.hidden);
    }
  });
}
