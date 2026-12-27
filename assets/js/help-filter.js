import { announce } from "./a11y.js";

/**
 * Live search filter for Help page sections and FAQ disclosures.
 * Supports multi-word matching, auto-opens matching `<details>` items,
 * and restores prior open states when cleared.
 */
export function initHelpFilter() {
  const input = document.querySelector(".help-filter");
  if (!input) return;

  const main = document.querySelector(".doc-body");
  if (!main) return;

  const glance = main.querySelector(".glance");
  const sections = [...main.querySelectorAll("section")];
  const allDetails = [...main.querySelectorAll(".faq > details")];
  const savedOpen = new WeakMap();
  let wasFiltering = false;

  let emptyState = main.querySelector(".help-empty");
  if (!emptyState) {
    emptyState = document.createElement("p");
    emptyState.className = "help-empty";
    emptyState.hidden = true;
    main.append(emptyState);
  }

  let announceTimer;

  const applyFilter = (shouldAnnounce = true) => {
    const raw = input.value.trim();
    const terms = raw.toLowerCase().split(/\s+/).filter(Boolean);

    if (terms.length && !wasFiltering) {
      for (const d of allDetails) savedOpen.set(d, d.open);
    }

    if (!terms.length) {
      if (glance) glance.hidden = false;
      emptyState.hidden = true;
      for (const section of sections) {
        section.hidden = false;
        for (const faq of section.querySelectorAll(".faq")) faq.hidden = false;
      }
      for (const d of allDetails) {
        d.classList.remove("is-closing");
        d.hidden = false;
        if (savedOpen.has(d)) d.open = savedOpen.get(d);
      }
      wasFiltering = false;
      clearTimeout(announceTimer);
      return;
    }

    wasFiltering = true;
    if (glance) glance.hidden = true;
    let visibleSections = 0;

    for (const section of sections) {
      const details = [...section.querySelectorAll(".faq > details")];
      const staticText = [...section.querySelectorAll(":scope > h2, :scope > p, :scope > ul, :scope > ol")]
        .map((el) => el.textContent)
        .join(" ")
        .toLowerCase();
      const sectionMatches = terms.every((t) => staticText.includes(t));
      let anyDetailVisible = false;

      for (const d of details) {
        d.classList.remove("is-closing");
        const detailText = d.textContent.toLowerCase();
        const matches = sectionMatches || terms.every((t) => detailText.includes(t));
        d.hidden = !matches;
        if (matches) {
          anyDetailVisible = true;
          if (!sectionMatches) d.open = true;
        }
      }

      for (const faq of section.querySelectorAll(".faq")) {
        faq.hidden = [...faq.querySelectorAll("details")].every((d) => d.hidden);
      }

      const show = sectionMatches || anyDetailVisible;
      section.hidden = !show;
      if (show) visibleSections++;
    }

    if (visibleSections === 0) {
      emptyState.textContent = `No help topics matched “${raw}”.`;
      emptyState.hidden = false;
    } else {
      emptyState.hidden = true;
    }

    if (!shouldAnnounce) return;
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      announce(
        visibleSections === 0
          ? `No help topics matched ${raw}`
          : `${visibleSections} ${visibleSections === 1 ? "section" : "sections"} shown`
      );
    }, 250);
  };

  input.addEventListener("input", () => applyFilter(true));
  if (input.value.trim()) applyFilter(false);
}
