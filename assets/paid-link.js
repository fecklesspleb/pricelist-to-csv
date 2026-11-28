// Shows buy buttons only when GUMROAD_URL is a real http(s) URL (not a TODO placeholder).
// Elements marked data-needs-offline="2" only show once the v2 offline zip (all converters) is on sale.
import { GUMROAD_URL, PAID_PRICE_LABEL, OFFLINE_BUNDLE_VERSION } from "./config.js";

export function gumroadIsLive(url = GUMROAD_URL) {
  return !!(url && /^https?:\/\//i.test(url) && !/TODO/i.test(url));
}
const needsOk = (el) => !el.dataset.needsOffline || Number(OFFLINE_BUNDLE_VERSION) >= Number(el.dataset.needsOffline);

export function wirePaidLinks() {
  const live = gumroadIsLive();
  document.querySelectorAll("a.paid").forEach((a) => {
    if (live && needsOk(a)) {
      a.href = GUMROAD_URL; a.hidden = false;
      if (a.dataset.liveLabel) a.textContent = a.dataset.liveLabel;
    } else { a.removeAttribute("href"); a.hidden = true; }
  });
  // Blocks that only make sense when the paid copy is on sale (and covers this converter).
  document.querySelectorAll("[data-paid-live]").forEach((el) => { el.hidden = !(live && needsOk(el)); });
  document.querySelectorAll("[data-paid-off]").forEach((el) => { el.hidden = live && needsOk(el); });
  // Offline-version-specific copy.
  document.querySelectorAll("[data-offline-v]").forEach((el) => { el.hidden = Number(el.dataset.offlineV) !== Number(OFFLINE_BUNDLE_VERSION); });
  // English pages take the label from config; translated pages keep their localized price text.
  if (/^en/i.test(document.documentElement.lang || "en")) document.querySelectorAll(".paid-price").forEach((el) => { el.textContent = PAID_PRICE_LABEL; });
}

if (document.readyState === "loading") window.addEventListener("DOMContentLoaded", wirePaidLinks);
else wirePaidLinks();
