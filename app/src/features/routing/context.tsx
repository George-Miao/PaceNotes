import { createContext, type ReactNode, useState } from "react";
import type { RouteCache } from "./route-legs";

export const RouteCacheContext = createContext<RouteCache | null>(null);

export function RouteCacheProvider({ children }: { children: ReactNode }) {
  const [cache] = useState<RouteCache>(() => new Map());
  return <RouteCacheContext value={cache}>{children}</RouteCacheContext>;
}
