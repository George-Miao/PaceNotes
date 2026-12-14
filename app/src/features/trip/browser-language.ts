import { useEffect, useState } from "react";
import { type TripLanguage, tripLanguageSchema, tripLanguages } from "./model";

const uiLanguageKey = "pacenotes-ui-language";

function languageCookie(cookies: string): TripLanguage | undefined {
  const prefix = `${uiLanguageKey}=`;
  for (const field of cookies.split(";")) {
    const part = field.trim();
    if (part.startsWith(prefix))
      return tripLanguageSchema.safeParse(part.slice(prefix.length)).data;
  }
}

function syncLanguageCookie(language: TripLanguage) {
  // Native account and consent pages cannot read the planner's local storage.
  if (languageCookie(document.cookie) === language) return;
  const secure = location.protocol === "https:" ? "; Secure" : "";
  // biome-ignore lint/suspicious/noDocumentCookie: The preference must be set before navigation, including on HTTP development origins.
  document.cookie = `${uiLanguageKey}=${language}; Path=/; SameSite=Lax; Max-Age=31536000${secure}`;
}

export function saveUiLanguage(language: TripLanguage) {
  localStorage.setItem(uiLanguageKey, language);
  syncLanguageCookie(language);
}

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
  const saved = languageCookie(request.headers.get("cookie") ?? "");
  if (saved) return saved;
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
  const stored = localStorage.getItem(uiLanguageKey);
  const saved = stored && tripLanguageSchema.safeParse(stored).data;
  if (saved) {
    syncLanguageCookie(saved);
    return saved;
  }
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
