// Shows the buy button only when GUMROAD_URL is a real http(s) URL (not a TODO placeholder).
import { GUMROAD_URL, PAID_PRICE_LABEL } from "./config.js";

export function gumroadIsLive(url = GUMROAD_URL) {
  return !!(url && /^https?:\/\//i.test(url) && !/TODO/i.test(url));
}

export function wirePaidLinks() {
  const live = gumroadIsLive();
  const wrap = document.getElementById("buy-wrap");
  const soon = document.getElementById("paid-soon");
  document.querySelectorAll("a.paid").forEach((a) => {
    if (live) {
      a.href = GUMROAD_URL;
      a.referrerPolicy = "origin";
      a.hidden = false;
      if (a.dataset.liveLabel) a.textContent = a.dataset.liveLabel;
    } else {
      a.removeAttribute("href");
      a.hidden = true;
    }
  });
  if (wrap) wrap.hidden = !live;
  if (soon) soon.hidden = live;
  document.querySelectorAll(".paid-price").forEach((el) => { el.textContent = PAID_PRICE_LABEL; });
}

window.addEventListener("DOMContentLoaded", wirePaidLinks);
