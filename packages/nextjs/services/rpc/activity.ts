/** Estado de la pestaña. Es independiente de la wallet, que se gestiona con `enabled` en cada consulta. */
export type ActivityState = "active" | "idle" | "background";

type Env = { document: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener"> };

const INTERACTIONS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;

export const createActivityTracker = (idleTimeout: number, env: Env) => {
  const { document } = env;
  const listeners = new Set<(state: ActivityState) => void>();
  let state: ActivityState = "active";
  let lastInteraction = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const set = (next: ActivityState) => {
    if (next === state) return;
    state = next;
    listeners.forEach(listener => listener(next));
  };
  // Un único temporizador que se reprograma al vencer: mover el ratón solo anota la hora.
  const checkIdle = () => {
    const remaining = lastInteraction + idleTimeout - Date.now();
    if (remaining > 0) timer = setTimeout(checkIdle, remaining);
    else {
      timer = undefined;
      set("idle");
    }
  };
  const wake = () => {
    lastInteraction = Date.now();
    if (document.visibilityState === "hidden") return;
    timer ??= setTimeout(checkIdle, idleTimeout);
    set("active");
  };
  const onVisibility = () => {
    if (document.visibilityState !== "hidden") return wake();
    clearTimeout(timer);
    timer = undefined;
    set("background");
  };

  return {
    get state() {
      return state;
    },
    subscribe: (listener: (state: ActivityState) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    start: () => {
      INTERACTIONS.forEach(e => document.addEventListener(e, wake, { passive: true, capture: true }));
      document.addEventListener("visibilitychange", onVisibility);
      wake();
      onVisibility();
      return () => {
        INTERACTIONS.forEach(e => document.removeEventListener(e, wake, { capture: true }));
        document.removeEventListener("visibilitychange", onVisibility);
        clearTimeout(timer);
        timer = undefined;
      };
    },
  };
};

export type ActivityTracker = ReturnType<typeof createActivityTracker>;
