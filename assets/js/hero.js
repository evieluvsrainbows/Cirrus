import { announce } from "./a11y.js";

/**
 * Keeps the hero screenshot alt text accurate between mobile and desktop crops,
 * and enhances the handheld "Share to your Mac" / copy-link button.
 */
export function initHero() {
  const heroShot = document.querySelector(".hero .shot");
  if (heroShot) {
    const wideQuery = matchMedia("(min-width: 40.0625rem)");
    const compactAlt = "The Cirrus window showing the Home feed, with a photo post and a reply threaded under it, and a post with a link card";
    const wideAlt = "The Cirrus window: a sidebar with Home, Notifications, Search and Saved beside the Home feed, showing a photo post with a reply threaded under it, and a post with a link card";
    const syncAlt = () => {
      heroShot.alt = wideQuery.matches ? wideAlt : compactAlt;
    };
    wideQuery.addEventListener("change", syncAlt);
    syncAlt();
  }

  // Phones and tablets can't use a Mac download, so offer a way to send themselves the page.
  const share = document.querySelector(".share");
  if (matchMedia("(hover: none) and (pointer: coarse)").matches && (navigator.share || navigator.clipboard)) {
    document.documentElement.classList.add("handheld");
    if (!share) return;
    const label = navigator.share ? "Share to your Mac" : share.textContent;
    const url = document.querySelector("link[rel=canonical]")?.href ?? location.href;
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
      reset = setTimeout(() => {
        share.textContent = label;
      }, 2000);
    });
  }
}
