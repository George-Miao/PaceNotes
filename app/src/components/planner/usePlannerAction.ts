import { useCallback, useLayoutEffect, useRef } from "react";

// Memoized rows need the latest committed selection and document when clicked,
// not the state from the last time that particular row rendered.
export function usePlannerAction<Args extends unknown[], Result = void>(
  action: (...args: Args) => Result,
) {
  const latest = useRef(action);
  useLayoutEffect(() => {
    latest.current = action;
  });
  return useCallback((...args: Args) => latest.current(...args), []);
}
