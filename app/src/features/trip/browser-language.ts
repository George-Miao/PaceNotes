import { useEffect, useState } from "react";
import { type TripLanguage, tripLanguages } from "./model";

export const uiLanguageStorageKey = "pacenotes-ui-language";

function matchLanguage(tag: string): TripLanguage | undefined {
  const [base, variant] = tag.toLowerCase().split("-", 2);
  if (base === "zh") {
    return variant === "hant" || variant === "tw" || variant === "hk" || variant === "mo"
      ? "zh-TW"
      : "zh-CN";
  }
  return tripLanguages.find((language) => language === base);
}

export function requestLanguage(request: Request): TripLanguage {
  let preferred: TripLanguage = "en";
  let best = 0;
  for (const part of (request.headers.get("accept-language") ?? "").split(",")) {
    const [tag, weight] = part.split(";");
    const quality = weight === undefined ? 1 : Number(weight.trim().replace(/^q=/i, ""));
    if (!tag || !(quality > best && quality <= 1)) continue;
    const supported = matchLanguage(tag.trim());
    if (!supported) continue;
    if (quality === 1) return supported;
    preferred = supported;
    best = quality;
  }
  return preferred;
}

export function preferredUiLanguage(): TripLanguage {
  const stored = localStorage.getItem(uiLanguageStorageKey);
  const saved = tripLanguages.find((language) => language === stored);
  if (saved) return saved;
  for (const requested of navigator.languages) {
    const supported = matchLanguage(requested);
    if (supported) return supported;
  }
  return "en";
}

export function usePreferredUiLanguage(): TripLanguage {
  const [language, setLanguage] = useState<TripLanguage>("en");
  useEffect(() => setLanguage(preferredUiLanguage()), []);
  return language;
}
