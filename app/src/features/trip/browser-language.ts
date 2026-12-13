import { type TripLanguage, tripLanguages } from "./model";

export const uiLanguageStorageKey = "pacenotes-ui-language";

export function preferredUiLanguage(): TripLanguage {
  const stored = localStorage.getItem(uiLanguageStorageKey);
  const saved = tripLanguages.find((language) => language === stored);
  if (saved) return saved;
  for (const requested of navigator.languages) {
    const normalized = requested.toLowerCase();
    if (normalized === "zh-tw" || normalized === "zh-hk") return "zh-TW";
    if (normalized.startsWith("zh")) return "zh-CN";
    const base = normalized.split("-")[0];
    const supported = tripLanguages.find((language) => language === base);
    if (supported) return supported;
  }
  return "en";
}
