/**
 * Smoothly animates `<details>` open/close height and content opacity for
 * browsers that do not yet support CSS `interpolate-size: allow-keywords`
 * (such as Mobile Safari / WebKit).
 */
export function initDetailsAnimations() {
  if (typeof CSS === "undefined" || CSS.supports?.("interpolate-size", "allow-keywords")) return;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const active = new WeakMap();

  const stop = (details) => {
    const prev = active.get(details);
    if (!prev) return;
    prev.anims.forEach((a) => a.cancel());
    details.style.overflow = "";
    details.style.height = "";
    details.classList.remove("is-closing");
    active.delete(details);
  };

  document.addEventListener("click", (event) => {
    const summary = event.target.closest?.("summary");
    if (!summary || reducedMotion.matches) return;
    if (event.target.closest("a, button, input, select, textarea")) return;

    const details = summary.parentElement;
    if (!details || details.tagName !== "DETAILS" || details.classList.contains("menu")) return;
    if (details.closest(".filtering")) return;

    event.preventDefault();
    const isClosing = details.open && !details.classList.contains("is-closing");
    const content = [...details.querySelectorAll(":scope > :not(summary)")];
    const startH = details.offsetHeight;
    stop(details);

    const cs = getComputedStyle(details);
    const closedH = summary.offsetHeight + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);

    if (isClosing) {
      details.classList.add("is-closing");
      details.style.overflow = "clip";
      const heightAnim = details.animate(
        [{ height: `${startH}px` }, { height: `${closedH}px` }],
        { duration: 240, easing: "cubic-bezier(.22, 1, .36, 1)" }
      );
      const fadeAnims = content.map((el) =>
        el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: "ease", fill: "forwards" })
      );
      const record = { anims: [heightAnim, ...fadeAnims] };
      active.set(details, record);
      heightAnim.onfinish = () => {
        if (active.get(details) !== record) return;
        details.open = false;
        details.classList.remove("is-closing");
        details.style.overflow = "";
        fadeAnims.forEach((a) => a.cancel());
        active.delete(details);
      };
    } else {
      details.open = true;
      const endH = details.offsetHeight;
      details.style.overflow = "clip";
      const heightAnim = details.animate(
        [{ height: `${startH}px` }, { height: `${endH}px` }],
        { duration: 250, easing: "cubic-bezier(.22, 1, .36, 1)" }
      );
      const fadeAnims = content.map((el) =>
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 210, easing: "ease" })
      );
      const record = { anims: [heightAnim, ...fadeAnims] };
      active.set(details, record);
      heightAnim.onfinish = () => {
        if (active.get(details) !== record) return;
        details.style.overflow = "";
        active.delete(details);
      };
    }
  });
}
