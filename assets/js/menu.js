/**
 * Enhances the mobile `<details class="menu">` drawer with outside-click
 * dismissal, Escape handling, focus-out close, breakpoint auto-close, and
 * background scroll locking while open.
 */
export function initMobileMenu() {
  const menu = document.querySelector(".menu");
  if (!menu) return;

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let closeTimer;

  const closeMenu = (immediate = false) => {
    if (!menu.open) return;
    if (immediate || reducedMotion.matches) {
      clearTimeout(closeTimer);
      menu.classList.remove("is-closing");
      menu.open = false;
      return;
    }
    if (menu.classList.contains("is-closing")) return;
    menu.classList.add("is-closing");
    closeTimer = setTimeout(() => {
      menu.classList.remove("is-closing");
      menu.open = false;
    }, 240);
  };

  menu.addEventListener("toggle", () => {
    if (menu.open && menu.classList.contains("is-closing")) {
      clearTimeout(closeTimer);
      menu.classList.remove("is-closing");
    }
  });

  document.addEventListener("click", (event) => {
    if (!menu.open) return;
    if (event.target.closest(".menu summary")) {
      if (!menu.classList.contains("is-closing")) {
        event.preventDefault();
        closeMenu();
      } else {
        event.preventDefault();
        clearTimeout(closeTimer);
        menu.classList.remove("is-closing");
      }
      return;
    }
    if (event.target.closest(".menu a")) {
      closeMenu(true);
    } else if (!event.target.closest(".menu")) {
      event.preventDefault();
      closeMenu();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !menu.open) return;
    closeMenu();
    menu.querySelector("summary")?.focus();
  });

  menu.addEventListener("focusout", (event) => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget)) closeMenu();
  });

  // Close the drawer if the viewport widens past the mobile-menu breakpoint.
  matchMedia("(min-width: 56.0625rem)").addEventListener("change", (event) => {
    if (event.matches) closeMenu(true);
  });

  // Hold the page still behind the open menu while allowing the menu itself to scroll.
  // Pinching on a trackpad arrives as a wheel event with ctrlKey set and remains allowed.
  const hold = (event) => {
    if (event.ctrlKey) return;
    const list = menu.querySelector("ul");
    const inList = list && list.contains(event.target) && list.scrollHeight > list.clientHeight;
    if (menu.open && getComputedStyle(menu).display !== "none" && !inList) event.preventDefault();
  };

  const holdKeys = (event) => {
    if (!menu.open || getComputedStyle(menu).display === "none") return;
    const scrollKeys = new Set([" ", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);
    if (!scrollKeys.has(event.key)) return;
    if (event.key === " " && event.target.closest("summary, a, button")) return;
    const list = menu.querySelector("ul");
    const inList = list && list.contains(event.target) && list.scrollHeight > list.clientHeight;
    if (!inList) event.preventDefault();
  };

  document.addEventListener("touchmove", hold, { passive: false });
  document.addEventListener("wheel", hold, { passive: false });
  document.addEventListener("keydown", holdKeys);
}
