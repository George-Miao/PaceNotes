import { useEffect, useState } from "react";
import { offlineKey } from "./key";
import type { OfflineMap } from "./map";
import { loadOfflineMap } from "./storage";

export function useSavedMap(id: string | undefined) {
  const [saved, setSaved] = useState<{ id: string; map: OfflineMap } | null>(null);
  useEffect(() => {
    if (!id) {
      setSaved(null);
      return;
    }
    let disposed = false;
    const key = offlineKey();
    void loadOfflineMap(id, key).then((map) => {
      if (!disposed && map && key === offlineKey()) setSaved({ id, map });
    });
    return () => {
      disposed = true;
    };
  }, [id]);
  return saved && saved.id === id ? saved.map : null;
}
