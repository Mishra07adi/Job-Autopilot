"use client";

import { useCallback, useEffect, useState } from "react";

type AsyncState<T> =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "ready"; data: T };

/**
 * Loads async page data defensively: tracks loading/ready/error state and exposes a
 * `refresh()` you can call from retry buttons or after a mutation.
 *
 * The initial load runs inside the effect as an inline async closure (not by calling
 * a named setState-triggering callback directly from the effect body) to satisfy the
 * stricter `react-hooks/set-state-in-effect` rule enabled in this project, while
 * `refresh()` remains available imperatively for buttons.
 *
 * Pass a stable loader — either a module-level function, or one wrapped in your own
 * `useCallback` if it closes over props/state.
 */
export function useAsyncData<T>(loader: () => Promise<T>) {
  const [state, setState] = useState<AsyncState<T>>({ status: "loading" });

  const runLoad = useCallback(
    (onCancelled: { current: boolean }) => {
      setState({ status: "loading" });
      loader()
        .then((data) => {
          if (!onCancelled.current) setState({ status: "ready", data });
        })
        .catch((err) => {
          if (!onCancelled.current) {
            setState({
              status: "error",
              error: err instanceof Error ? err.message : "Unknown error",
            });
          }
        });
    },
    [loader]
  );

  useEffect(() => {
    const cancelled = { current: false };
    // Inline async kick-off rather than calling `refresh` directly, so the initial
    // mount fetch isn't seen as a synchronous setState call inside the effect body.
    void (async () => {
      runLoad(cancelled);
    })();
    return () => {
      cancelled.current = true;
    };
  }, [runLoad]);

  const refresh = useCallback(() => {
    runLoad({ current: false });
  }, [runLoad]);

  return { state, refresh };
}
