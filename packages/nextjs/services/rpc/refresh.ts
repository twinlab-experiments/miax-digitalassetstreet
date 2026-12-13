import type { ActivityState, ActivityTracker } from "./activity";
import type { RpcRefreshConfig } from "./config";
import { isProviderError } from "./errors";
import { type Query, type QueryClient, replaceEqualDeep } from "@tanstack/react-query";

/**
 * Cada lectura pertenece a un grupo, que decide cuándo se actualiza:
 * - `market`: datos que cambian otros participantes. Intervalo corto, reducido en IDLE. Incluye la excepción del pase,
 *   que concede el profesor: viaja en la misma Multicall3 que el mercado y no añade peticiones.
 * - `wallet`: el saldo de ETH. Intervalo largo.
 * - `account`: datos propios que solo cambian al operar. Sin sondeo: al conectar, tras cada transacción y al volver.
 * - `static`: no cambia durante la sesión.
 */
export type RefreshGroup = "market" | "wallet" | "account" | "static";

const READ_GROUPS: Record<string, RefreshGroup> = {
  phase: "market",
  paused: "market",
  cutoffBlock: "market",
  getPools: "market",
  getRecentTrades: "market",
  getClaimers: "market",
  status: "market",
  exception: "market",
  totalMinted: "market",
  owner: "static",
  tokenURI: "static",
};

export const groupOf = (functionName: string): RefreshGroup => READ_GROUPS[functionName] ?? "account";

/** Opciones de TanStack Query que corresponden a un grupo. */
export const refreshPolicy = (group: RefreshGroup, config: RpcRefreshConfig) => ({
  meta: { refresh: group },
  staleTime: {
    market: config.marketInterval,
    wallet: config.balanceInterval,
    account: config.accountStaleTime,
    static: Infinity,
  }[group],
});

type ReadResult = { status?: string; error?: unknown };
const failedByProvider = (r: ReadResult | undefined) => r?.status === "failure" && isProviderError(r.error);

/** Resultados que conservan algún valor anterior porque el proveedor falló: hay que volver a leerlos. */
const outdated = new WeakSet<object>();

/**
 * Un corte del RPC en una lectura agrupada no llega como error, sino como datos con todas las entradas fallidas.
 * Se conserva el último valor bueno de cada una para que la pantalla no se vacíe.
 */
export const keepLastGoodReads = (previous: unknown, next: unknown) => {
  if (!Array.isArray(next)) return replaceEqualDeep(previous, next);
  const merged = next.map((r, i) =>
    failedByProvider(r) && Array.isArray(previous) && previous[i]?.status === "success" ? previous[i] : r,
  );
  const result = replaceEqualDeep(previous, merged) as object;
  if (next.some(failedByProvider)) outdated.add(result);
  else outdated.delete(result);
  return result;
};

const needsRecovery = ({ state }: Query<any, any, any, any>) =>
  state.status === "error"
    ? isProviderError(state.error)
    : typeof state.data === "object" && !!state.data && outdated.has(state.data);

/** Intervalo de un grupo según la actividad, o `false` si no se sondea. */
export const intervalFor = (group: RefreshGroup, state: ActivityState, config: RpcRefreshConfig): number | false => {
  if (state === "background" && !config.backgroundPolling) return false;
  if (group === "market") return state === "active" ? config.marketInterval : config.idleMarketInterval;
  return group === "wallet" && state === "active" ? config.balanceInterval : false;
};

/**
 * Único temporizador de sondeo de la aplicación. Refresca a la vez todo lo que toca, de modo que las lecturas viajan
 * en la misma Multicall3, y no repite las que ya haya traído una transacción o un cambio de página.
 */
export const startRefreshScheduler = (
  queryClient: QueryClient,
  activity: Pick<ActivityTracker, "state" | "subscribe">,
  config: RpcRefreshConfig,
) => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const refresh = (resuming: boolean) => {
    const state = activity.state;
    const tick = intervalFor("market", state, config) || 0;
    const now = Date.now();
    void queryClient.refetchQueries(
      {
        type: "active",
        predicate: query => {
          const group = query.meta?.refresh as RefreshGroup | undefined;
          if (!group) return false;
          if (needsRecovery(query)) return true;
          const age = now - query.state.dataUpdatedAt;
          if (resuming) return age >= refreshPolicy(group, config).staleTime;
          const interval = intervalFor(group, state, config);
          return interval !== false && age >= interval - tick / 2;
        },
      },
      { cancelRefetch: false },
    );
  };
  const schedule = () => {
    clearTimeout(timer);
    const interval = intervalFor("market", activity.state, config);
    if (interval === false) return;
    timer = setTimeout(() => {
      refresh(false);
      schedule();
    }, interval);
  };

  const unsubscribe = activity.subscribe(state => {
    if (state === "active") refresh(true);
    schedule();
  });
  schedule();
  return () => {
    unsubscribe();
    clearTimeout(timer);
  };
};

const TRADE = ["getPools", "getRecentTrades", "getPositions", "balanceOf", "allowance", "milestones", "status"];
const PHASE = ["phase", "paused", "cutoffBlock", "getPools"];
const EXCEPTION = ["status", "exception", "exceptionRequested"];

/** Lecturas que cambia cada operación de los contratos del taller. El saldo de ETH se actualiza siempre. */
const TRANSACTION_EFFECTS: Record<string, string[]> = {
  "MIAXEuro.claim": ["balanceOf", "hasClaimed", "getClaimers"],
  "ERC20.approve": ["allowance"],
  "DigitalAssetStreetMarket.buy": TRADE,
  "DigitalAssetStreetMarket.sell": TRADE,
  "DigitalAssetStreetMarket.createPool": [...TRADE, "poolOfCreator", "poolOfToken"],
  "DigitalAssetStreetMarket.addLiquidity": ["getPools", "balanceOf", "allowance"],
  "DigitalAssetStreetMarket.withdrawLiquidity": ["getPools", "balanceOf"],
  "DigitalAssetStreetMarket.closeMarket": PHASE,
  "DigitalAssetStreetMarket.reopenMarket": PHASE,
  "DigitalAssetStreetMarket.setPaused": PHASE,
  "DigitalAssetStreetPass.claim": ["status", "passOf", "totalMinted"],
  "DigitalAssetStreetPass.requestException": EXCEPTION,
  "DigitalAssetStreetPass.setExceptions": EXCEPTION,
  "DigitalAssetStreetPass.rejectRequests": EXCEPTION,
};

type ReadKey = { functionName?: string; contracts?: readonly { functionName?: string }[] };

/** ¿Cambia esta consulta con la operación? Una operación desconocida afecta a todas las lecturas de contratos. */
export const isAffected = (queryKey: readonly unknown[], transaction: string) => {
  const [type, params] = queryKey as [string, ReadKey | undefined];
  if (type === "balance") return true;
  const reads =
    type === "readContract"
      ? [params?.functionName]
      : type === "readContracts"
        ? (params?.contracts ?? []).map(c => c.functionName)
        : [];
  const effects = TRANSACTION_EFFECTS[transaction];
  return reads.some(fn => !!fn && (effects ? effects.includes(fn) : groupOf(fn) !== "static"));
};

/** Actualiza lo que ha cambiado una transacción ya confirmada; `transaction` es «Contrato.función». */
export const refreshAfterTransaction = (queryClient: QueryClient, transaction: string, config: RpcRefreshConfig) => {
  const refresh = () =>
    void queryClient.invalidateQueries({ predicate: query => isAffected(query.queryKey, transaction) });
  refresh();
  setTimeout(refresh, config.postTransactionRecheck);
};
