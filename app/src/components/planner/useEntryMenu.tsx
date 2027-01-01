import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import type { MenuPoint } from "~/components/calendar/menu-invocation";
import type { EntryEditing } from "./entry-commands";
import type { PlanContent } from "./usePlannerData";

const ItineraryEntryMenu = lazy(() => import("./EntryMenu"));

export type EntryTarget = {
  id: string;
  dayId: string | null;
  boundary: "start" | "end" | null;
  button: HTMLButtonElement;
  point: MenuPoint;
};

export function useEntryMenu(editing: EntryEditing | null, data: PlanContent) {
  const [target, openMenu] = useState<EntryTarget | null>(null);
  const close = useCallback(() => openMenu(null), []);
  const enabled = !!editing;
  useEffect(() => {
    if (!target) return;
    if (!enabled || !target.button.isConnected) return close();
    const panel = target.button.closest(".planner-scroll");
    panel?.addEventListener("scroll", close);
    return () => panel?.removeEventListener("scroll", close);
  }, [target, enabled, close]);
  const menu = target && editing && (
    <Suspense fallback={null}>
      <ItineraryEntryMenu target={target} editing={editing} data={data} close={close} />
    </Suspense>
  );
  return { openMenu, menu };
}
