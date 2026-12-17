import type { Restaurant, Verdict } from "~/features/gohan/model";
import type { TripText } from "~/features/trip/language";
import styles from "./Layer.module.css";
import { verdicts } from "./Verdict";

export function restaurantLabel(restaurant: Restaurant, text: TripText) {
  const name = text("gohanLayerMarker", { name: restaurant.name });
  return `${name} · ${text(verdicts[restaurant.verdict ?? "unrated"].label)}`;
}

// A solid version of the Gohan bowl stays legible inside the small stack counter.
let glyph: SVGSVGElement | undefined;
export function restaurantIcon(verdict: Verdict | null) {
  if (!glyph) {
    glyph = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    glyph.setAttribute("viewBox", "0 0 24 24");
    glyph.setAttribute("aria-hidden", "true");
    glyph.setAttribute("class", `${styles.symbol}`);
    glyph.innerHTML =
      '<path fill="currentColor" d="M2 11h20a10 10 0 0 1-20 0ZM7 10l7-8h3l-7 8Zm6 0 8-7 2 1-7 6Z"/>';
  }
  const icon = glyph.cloneNode(true) as SVGSVGElement;
  if (verdict) icon.dataset.verdict = verdict;
  return icon;
}
