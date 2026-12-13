import { createActivityTracker } from "./activity";
import { RPC_REFRESH_CONFIG } from "./config";
import { createRpcMetrics } from "./metrics";
import {
  type RefreshGroup,
  groupOf,
  refreshPolicy as policy,
  refreshAfterTransaction as refreshAfter,
  startRefreshScheduler,
} from "./refresh";
import { type QueryClient } from "@tanstack/react-query";

export { RPC_REFRESH_CONFIG } from "./config";
export { groupOf, keepLastGoodReads, type RefreshGroup } from "./refresh";
export { resilientTransport } from "./transport";

/** Solo existe en modo diagnóstico (NEXT_PUBLIC_RPC_DEBUG=true). */
export const rpcMetrics = RPC_REFRESH_CONFIG.debug ? createRpcMetrics() : undefined;

export const refreshPolicy = (group: RefreshGroup) => policy(group, RPC_REFRESH_CONFIG);

/** Política de una lectura según el nombre de la función del contrato. */
export const readPolicy = (functionName: string) => refreshPolicy(groupOf(functionName));

export const refreshAfterTransaction = (queryClient: QueryClient, transaction: string) =>
  refreshAfter(queryClient, transaction, RPC_REFRESH_CONFIG);

/** Valores por defecto de las consultas que lanzan wagmi y RainbowKit por su cuenta. */
export const configureQueryClient = (queryClient: QueryClient) => {
  queryClient.setQueryDefaults(["balance"], refreshPolicy("wallet"));
  // Ethereum Mainnet: nombre ENS y precio del ETH, una vez por sesión y solo si se usan.
  for (const key of ["ensName", "ensAvatar", "native-currency-price"])
    queryClient.setQueryDefaults([key], { staleTime: Infinity, gcTime: Infinity });
  return queryClient;
};

let activity: ReturnType<typeof createActivityTracker> | undefined;
/** Actividad de la pestaña; se crea en el navegador la primera vez que se necesita. */
export const getActivity = () => (activity ??= createActivityTracker(RPC_REFRESH_CONFIG.idleTimeout, { document }));

/** Pone en marcha la detección de actividad y el sondeo. Devuelve la función que los detiene. */
export const startRpcRefresh = (queryClient: QueryClient) => {
  const tracker = getActivity();
  const stopActivity = tracker.start();
  const stopScheduler = startRefreshScheduler(queryClient, tracker, RPC_REFRESH_CONFIG);
  return () => {
    stopScheduler();
    stopActivity();
  };
};
