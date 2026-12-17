import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { GohanState } from "~/features/gohan/context";
import { getRestaurant } from "~/features/gohan/gohan.functions";
import type { Catalog, GohanFailure, GohanResult, RestaurantDetail } from "~/features/gohan/model";

type Save = (signal: AbortSignal) => Promise<GohanResult<RestaurantDetail>>;

export type RestaurantEditor = {
  user: NonNullable<Catalog["user"]>;
  busy: boolean;
  save: (request: Save) => Promise<GohanFailure | null>;
};

// One detail request per selection. A refresh or account change remounts the panel.
export function useRestaurant(gohan: GohanState, id: string, initial: RestaurantDetail | null) {
  const [detail, setDetail] = useState(initial);
  const [error, setError] = useState<GohanFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const writing = useRef<AbortController | null>(null);

  function receive(result: GohanResult<RestaurantDetail>) {
    if (result.ok) {
      setDetail(result.value);
      gohan.update(result.value);
    } else {
      gohan.fail(result.error);
    }
  }

  const loaded = useEffectEvent((result: GohanResult<RestaurantDetail>) => {
    receive(result);
    if (!result.ok) setError(result.error);
  });

  useEffect(() => {
    if (initial || error) return;
    let closed = false;
    queueMicrotask(async () => {
      if (closed) return;
      const result = await getRestaurant({ data: { id } }).catch(
        () => ({ ok: false, error: "unavailable" }) as const,
      );
      if (!closed) loaded(result);
    });
    return () => {
      closed = true;
    };
  }, [id, initial, error]);

  useEffect(() => () => writing.current?.abort(), []);

  async function save(request: Save): Promise<GohanFailure | null> {
    if (writing.current) return "conflict";
    const controller = new AbortController();
    writing.current = controller;
    setBusy(true);
    // A lost response does not tell us whether Gohan committed the write.
    const result = await request(controller.signal).catch(
      () => ({ ok: false, error: "uncertain" }) as const,
    );
    writing.current = null;
    if (controller.signal.aborted) return "uncertain";
    setBusy(false);
    receive(result);
    return result.ok ? null : result.error;
  }

  function retry() {
    setError(null);
  }

  return { detail, error, retry, busy, save };
}
