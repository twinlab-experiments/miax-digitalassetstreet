import { createCircuit } from "./circuit";
import type { RpcRefreshConfig } from "./config";
import { type RpcErrorKind, classifyRpcError, retryAfterMs } from "./errors";
import { type Transport, createTransport, http } from "viem";

/** Nunca se repiten ni se envían a un segundo proveedor: podría duplicarse una operación. */
const WRITE_METHODS = /^(eth_send|eth_sign|personal_|wallet_)/;

export type RpcAttempt = {
  provider: string;
  method: string;
  params: unknown;
  ms: number;
  error?: RpcErrorKind;
  /** Intentos previos de esta misma petición, y cuántos fueron en el mismo proveedor. */
  attempt: number;
  repeated: boolean;
};

type Options = {
  config: RpcRefreshConfig;
  onAttempt?: (attempt: RpcAttempt) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  isOnline?: () => boolean;
};

/**
 * Transporte con relevo entre proveedores, por orden de preferencia (`undefined` es el RPC por defecto de la red).
 * Es el único punto con reintentos: viem y TanStack Query tienen los suyos desactivados para que no se multipliquen.
 */
export const resilientTransport = (urls: (string | undefined)[], options: Options): Transport<"resilient"> => {
  const {
    config,
    onAttempt,
    now = Date.now,
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
    random = Math.random,
    isOnline = () => typeof navigator === "undefined" || navigator.onLine !== false,
  } = options;
  // Fuera de la función del transporte: el estado sobrevive si viem lo instancia más de una vez.
  const circuits = urls.map(() => createCircuit(config));

  return ({ chain }) => {
    const providers = urls.map((url, i) => {
      const transport = http(url, { timeout: config.rpcTimeout, retryCount: 0 })({ chain });
      return { transport, circuit: circuits[i], name: new URL(transport.value?.url ?? "http://local").host };
    });
    const available = () => providers.filter(p => p.circuit.available(now()));

    return createTransport({
      key: "resilient",
      name: "RPC con relevo",
      type: "resilient",
      retryCount: 0,
      async request({ method, params }): Promise<any> {
        const tried = new Set<string>();
        let attempt = 0;

        const tryProvider = async ({ transport, circuit, name }: (typeof providers)[number]) => {
          const started = now();
          const repeated = tried.has(name);
          tried.add(name);
          circuit.start();
          try {
            const result = await transport.request({ method, params } as any);
            circuit.success();
            onAttempt?.({ provider: name, method, params, ms: now() - started, attempt: attempt++, repeated });
            return { result };
          } catch (error) {
            const kind = classifyRpcError(error);
            if (kind === "unsupported" || !isOnline()) circuit.release();
            else if (kind === "rate-limit" || kind === "quota" || kind === "infrastructure")
              circuit.failure(now(), kind, retryAfterMs(error));
            else circuit.success();
            onAttempt?.({
              provider: name,
              method,
              params,
              ms: now() - started,
              error: kind,
              attempt: attempt++,
              repeated,
            });
            return { error, kind };
          }
        };
        const isFinal = (kind?: RpcErrorKind) => kind === "user" || kind === "contract" || kind === "request";

        // Con todos apartados se prueba solo el que antes vuelve: basta para detectar la recuperación.
        const soonest = () => [...providers].sort((a, b) => a.circuit.openUntil - b.circuit.openUntil)[0];
        const first = available();
        if (first.length === 0 || WRITE_METHODS.test(method)) {
          const outcome = await tryProvider(first[0] ?? soonest());
          if ("error" in outcome) throw outcome.error;
          return outcome.result;
        }

        let lastError: unknown;
        for (let round = 0; round <= config.maxRetries; round++) {
          if (round > 0) {
            const delay = Math.min(config.retryBaseDelay * 2 ** (round - 1), config.retryMaxDelay);
            await sleep(delay * (0.5 + random() / 2));
          }
          for (const provider of round === 0 ? first : available()) {
            // Otra petición simultánea puede haberlo apartado mientras esta esperaba.
            if (!provider.circuit.available(now())) continue;
            const outcome = await tryProvider(provider);
            if (!("error" in outcome)) return outcome.result;
            if (isFinal(outcome.kind)) throw outcome.error;
            lastError = outcome.error;
          }
        }
        if (lastError) throw lastError;
        // Todos quedaron apartados por peticiones simultáneas antes de llegar a esta.
        const outcome = await tryProvider(soonest());
        if ("error" in outcome) throw outcome.error;
        return outcome.result;
      },
    });
  };
};
