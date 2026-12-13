import type { RpcRefreshConfig } from "./config";
import type { RpcErrorKind } from "./errors";

type CircuitConfig = Pick<RpcRefreshConfig, "circuitBaseCooldown" | "circuitMaxCooldown" | "quotaCooldown">;

/**
 * Cortacircuitos de un proveedor. Al fallar queda apartado un tiempo creciente; después se admite una sola petición
 * de prueba, que lo rehabilita si funciona.
 */
export const createCircuit = (config: CircuitConfig) => {
  let failures = 0;
  let openUntil = 0;
  let probing = false;

  return {
    get openUntil() {
      return openUntil;
    },
    available: (now: number) => failures === 0 || (now >= openUntil && !probing),
    start: () => {
      if (failures > 0) probing = true;
    },
    success: () => {
      failures = 0;
      openUntil = 0;
      probing = false;
    },
    /** La petición terminó sin decir nada sobre la salud del proveedor. */
    release: () => {
      probing = false;
    },
    failure: (now: number, kind: RpcErrorKind, retryAfter?: number) => {
      probing = false;
      // Varias peticiones en vuelo que fallan a la vez cuentan como un solo fallo.
      if (failures > 0 && now < openUntil) return;
      failures++;
      const backoff = Math.min(config.circuitBaseCooldown * 2 ** (failures - 1), config.circuitMaxCooldown);
      openUntil = now + (kind === "quota" ? config.quotaCooldown : Math.max(backoff, retryAfter ?? 0));
    },
  };
};
