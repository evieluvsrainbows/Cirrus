/**
 * Marks the currently read `<main section>` in `.nav` and `.doc-rail` anchor lists,
 * keeping the active link scrolled into view inside `.doc-rail`.
 */
export function initScrollSpy() {
  const sections = [...document.querySelectorAll("main section")];
  if (!sections.length) return;

  const links = [...document.querySelectorAll('.nav a[href^="#"], .doc-rail a[href^="#"]')];
  let queued = false;

  const reveal = (link) => {
    const list = link.closest(".doc-rail");
    if (!list) return;
    const box = list.getBoundingClientRect();
    const item = link.getBoundingClientRect();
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
  new ResizeObserver(queue).observe(document.querySelector("main") || document.body);
  mark();
}
