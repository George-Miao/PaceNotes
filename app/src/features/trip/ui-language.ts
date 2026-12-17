import { createContext } from "react";
import type { TripLanguage } from "./model";

// The app shell provides the request language without loading the planner's translations.
export const UiLanguageContext = createContext<TripLanguage>("en");
