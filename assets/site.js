/**
 * @file Shared site entry module for Cirrus.
 * Bootstraps copy buttons, mobile menu drawer, hero enhancements,
 * section scroll-spy, screenshot lightbox, and shortcut table filtering.
 */
import { initCopyButtons } from "./js/clipboard.js";
import { initMobileMenu } from "./js/menu.js";
import { initHero } from "./js/hero.js";
import { initScrollSpy } from "./js/scroll-spy.js";
import { initLightbox } from "./js/lightbox.js";
import { initShortcutFilter } from "./js/shortcut-filter.js";
import { initHelpFilter } from "./js/help-filter.js";
import { initDetailsAnimations } from "./js/details.js";

initCopyButtons();
initMobileMenu();
initHero();
initScrollSpy();
initLightbox();
initShortcutFilter();
initHelpFilter();
initDetailsAnimations();
