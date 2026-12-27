/**
 * Progressively enhances `.stage picture` screenshots with a native `<dialog>`
 * lightbox showing the full-resolution image in the active light/dark scheme.
 */
export function initLightbox() {
  const stages = [...document.querySelectorAll(".stage picture")];
  if (!stages.length || typeof HTMLDialogElement !== "function") return;

  const darkQuery = matchMedia("(prefers-color-scheme: dark)");
  const largestCandidate = (srcset) => {
    let bestUrl = "";
    let bestW = 0;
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

  let dialog;
  let lightboxImg;
  let lightboxCaption;
  let activePicture;
  let returnFocus;
  let closeTimer;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  const closeLightbox = () => {
    if (!dialog?.open) return;
    if (reducedMotion.matches) {
      clearTimeout(closeTimer);
      dialog.classList.remove("is-closing");
      dialog.close();
      return;
    }
    if (dialog.classList.contains("is-closing")) return;
    dialog.classList.add("is-closing");
    closeTimer = setTimeout(() => {
      dialog.classList.remove("is-closing");
      dialog.close();
    }, 220);
  };

  const ensureDialog = () => {
    if (dialog) return dialog;
    dialog = document.createElement("dialog");
    dialog.className = "lightbox";
    dialog.setAttribute("aria-label", "Full-size screenshot");
    dialog.setAttribute("aria-modal", "true");
    dialog.innerHTML =
      '<button class="lightbox-close" type="button" aria-label="Close screenshot"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
      '<figure class="lightbox-frame"><img alt=""><figcaption class="lightbox-caption"></figcaption></figure>';
    lightboxImg = dialog.querySelector("img");
    lightboxCaption = dialog.querySelector("figcaption");
    dialog.querySelector(".lightbox-close").addEventListener("click", closeLightbox);
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeLightbox();
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog || event.target === dialog.querySelector(".lightbox-frame")) closeLightbox();
    });
    dialog.addEventListener("close", () => {
      clearTimeout(closeTimer);
      dialog.classList.remove("is-closing");
      activePicture = undefined;
      returnFocus?.focus?.({ preventScroll: true });
      returnFocus = undefined;
    });
    document.body.append(dialog);
    return dialog;
  };

  const openLightbox = (picture, trigger) => {
    const img = picture.querySelector("img");
    if (!img) return;
    activePicture = picture;
    returnFocus = trigger;
    const modal = ensureDialog();
    clearTimeout(closeTimer);
    modal.classList.remove("is-closing");
    lightboxImg.src = pickFullSource(picture);
    lightboxImg.width = Number(img.getAttribute("width")) || img.naturalWidth;
    lightboxImg.height = Number(img.getAttribute("height")) || img.naturalHeight;
    lightboxImg.alt = img.alt;
    lightboxCaption.textContent = img.alt;
    // Use non-modal show() so iOS Safari keeps floating status/toolbars transparent.
    if (!modal.open) modal.show();
    modal.querySelector(".lightbox-close")?.focus({ preventScroll: true });
  };

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && dialog?.open) {
      event.preventDefault();
      closeLightbox();
    }
  });

  document.addEventListener("click", (event) => {
    if (!dialog?.open || dialog.classList.contains("is-closing")) return;
    if (dialog.contains(event.target) || event.target.closest?.(".zoom-trigger")) return;
    event.preventDefault();
    closeLightbox();
  });

  darkQuery.addEventListener("change", () => {
    if (activePicture && dialog?.open) lightboxImg.src = pickFullSource(activePicture);
  });

  // Hold the page still behind the open lightbox so Safari's toolbar can't move underneath it.
  const hold = (event) => {
    if (!dialog?.open || event.ctrlKey) return;
    if (dialog.contains(event.target) && dialog.scrollHeight > dialog.clientHeight) return;
    event.preventDefault();
  };
  document.addEventListener("touchmove", hold, { passive: false });
  document.addEventListener("wheel", hold, { passive: false });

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
    button.addEventListener("click", () => openLightbox(picture, button));
  }
}
