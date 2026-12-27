import { announce } from "./a11y.js";

/**
 * Live search filter for Help page sections and FAQ disclosures.
 * Auto-opens matching `<details>` items and restores prior open states when cleared.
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

  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();

    if (q && !wasFiltering) {
      for (const d of allDetails) savedOpen.set(d, d.open);
    }

    if (!q) {
      if (glance) glance.hidden = false;
      emptyState.hidden = true;
      for (const section of sections) {
        section.hidden = false;
        for (const faq of section.querySelectorAll(".faq")) faq.hidden = false;
      }
      for (const d of allDetails) {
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
      const sectionMatches = staticText.includes(q);
      let anyDetailVisible = false;

      for (const d of details) {
        const matches = sectionMatches || d.textContent.toLowerCase().includes(q);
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
      emptyState.textContent = `No help topics matched “${input.value.trim()}”.`;
      emptyState.hidden = false;
    } else {
      emptyState.hidden = true;
    }

    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      announce(
        visibleSections === 0
          ? `No help topics matched ${input.value.trim()}`
          : `${visibleSections} ${visibleSections === 1 ? "section" : "sections"} shown`
      );
    }, 250);
  });
}
