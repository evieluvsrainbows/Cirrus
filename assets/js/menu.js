/**
 * Enhances the mobile `<details class="menu">` drawer with outside-click
 * dismissal, Escape handling, focus-out close, breakpoint auto-close, and
 * background scroll locking while open.
 */
export function initMobileMenu() {
  const menu = document.querySelector(".menu");
  if (!menu) return;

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
    menu.querySelector("summary")?.focus();
  });

  menu.addEventListener("focusout", (event) => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
  });

  // Close the drawer if the viewport widens past the mobile-menu breakpoint.
  matchMedia("(min-width: 56.0625rem)").addEventListener("change", (event) => {
    if (event.matches) menu.open = false;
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
