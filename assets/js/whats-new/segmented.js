/**
 * Subtle haptic tick on browsers supporting the Vibration API (e.g. Android Chrome).
 *
 * @param {number} [ms=8] - Vibration duration in milliseconds.
 */
const canVibrate = typeof navigator.vibrate === "function";

export function haptic(ms = 8) {
  if (!canVibrate) return;
  try {
    navigator.vibrate(ms);
  } catch { /* ignore unsupported haptic errors */ }
}

/**
 * Initializes the draggable, rAF-throttled Liquid Glass segmented filter control.
 *
 * @param {HTMLFieldSetElement} kinds - Radio button fieldset container.
 * @returns {{ options: HTMLLabelElement[], settle: () => void }}
 */
export function initSegmentedControl(kinds) {
  const options = [...kinds.querySelectorAll("label")];
  let drag;
  let dragEnded = -Infinity;
  let dragFrame = 0;
  let pendingX = 0;
  let catchTimer;

  const chosen = () => options.findIndex((option) => option.control.checked);
  const across = (event, left = kinds.getBoundingClientRect().left) => event.clientX - left;

  function measure() {
    const { left } = kinds.getBoundingClientRect();
    return options.map((option) => {
      const box = option.getBoundingClientRect();
      return { center: box.left - left + box.width / 2, width: box.width };
    });
  }

  function place({ center, width }) {
    kinds.style.setProperty("--thumb-x", `${center - width / 2}px`);
    kinds.style.setProperty("--thumb-width", `${width}px`);
  }

  function settle() {
    place(measure()[chosen()]);
  }

  function follow(x) {
    const { spots } = drag;
    const center = Math.min(Math.max(x - drag.offset, spots[0].center), spots.at(-1).center);
    const next = Math.max(1, spots.findIndex((spot) => spot.center >= center));
    const from = spots[next - 1];
    const to = spots[next];
    const progress = (center - from.center) / (to.center - from.center);
    place({ center, width: from.width + (to.width - from.width) * progress });
    const over = progress < .5 ? next - 1 : next;
    if (over !== drag.over) {
      if (drag.over !== undefined) haptic(6);
      drag.over = over;
    }
    options.forEach((option, i) => option.classList.toggle("over", i === drag.over));
  }

  function drop(choose) {
    if (dragFrame) {
      cancelAnimationFrame(dragFrame);
      dragFrame = 0;
      if (drag.moved) follow(pendingX);
    }
    clearTimeout(catchTimer);
    const { moved, over } = drag;
    drag = undefined;
    kinds.classList.remove("held", "dragging", "catching");
    for (const option of options) option.classList.remove("over");
    if (!moved) return;
    dragEnded = performance.now();
    if (!choose || over === chosen()) return settle();
    const { control } = options[over];
    control.checked = true;
    if (kinds.contains(document.activeElement)) control.focus({ preventScroll: true, focusVisible: false });
    control.dispatchEvent(new Event("input", { bubbles: true }));
  }

  kinds.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    if (drag) drop(false);
    dragEnded = -Infinity;
    const left = kinds.getBoundingClientRect().left;
    const x = across(event, left);
    const spots = measure();
    const { center, width } = spots[chosen()];
    const onThumb = Math.abs(x - center) <= width / 2;
    drag = { id: event.pointerId, left, start: x, offset: onThumb ? x - center : 0, spots, moved: false, onThumb };
    kinds.classList.toggle("held", onThumb);
  });

  addEventListener("pointermove", (event) => {
    if (event.pointerId !== drag?.id) return;
    if (!event.buttons) return drop(false);
    const x = across(event, drag.left);
    if (!drag.moved) {
      if (Math.abs(x - drag.start) < 5) return;
      drag.moved = true;
      kinds.setPointerCapture(event.pointerId);
      kinds.classList.add("held", "dragging");
      if (!drag.onThumb) {
        kinds.classList.add("catching");
        clearTimeout(catchTimer);
        catchTimer = setTimeout(() => kinds.classList.remove("catching"), 110);
      }
    }
    pendingX = x;
    if (!dragFrame) {
      dragFrame = requestAnimationFrame(() => {
        dragFrame = 0;
        if (drag?.moved) follow(pendingX);
      });
    }
  });

  addEventListener("pointerup", (event) => { if (event.pointerId === drag?.id) drop(true); });
  addEventListener("pointercancel", (event) => { if (event.pointerId === drag?.id) drop(false); });
  kinds.addEventListener("click", (event) => {
    if (event.detail && performance.now() - dragEnded < 300) event.preventDefault();
  }, true);

  const resized = new ResizeObserver(() => {
    if (drag?.moved) return void (drag.spots = measure());
    kinds.classList.add("still");
    settle();
    kinds.classList.add("slides");
    requestAnimationFrame(() => kinds.classList.remove("still"));
  });
  for (const element of [kinds, ...options]) resized.observe(element);

  return { options, settle };
}
