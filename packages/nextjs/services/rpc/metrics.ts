import type { RpcAttempt } from "./transport";
import { decodeFunctionData, multicall3Abi } from "viem";

/** https://www.alchemy.com/docs/reference/compute-unit-costs, consultado el 2026-12-13. El resto cuesta 20. */
const COMPUTE_UNITS: Record<string, number> = {
  eth_chainId: 0,
  eth_blockNumber: 10,
  eth_feeHistory: 10,
  eth_maxPriorityFeePerGas: 10,
  eth_call: 26,
  eth_sendRawTransaction: 40,
  eth_getLogs: 60,
};
/** Tarifa de pago por uso de Alchemy hasta 300 M de CU al mes, en dólares por millón. */
export const USD_PER_MILLION_CU = 0.5;
export const FREE_MONTHLY_CU = 30_000_000;

export const computeUnits = (method: string) => COMPUTE_UNITS[method] ?? 20;

const AGGREGATE3 = "0x82ad56cb";

/** Lecturas de contrato que viajan dentro de una petición: 1, o las agrupadas en la Multicall3. */
const readsIn = (method: string, params: unknown) => {
  const data = (params as [{ data?: `0x${string}` }] | undefined)?.[0]?.data;
  if (method !== "eth_call" || !data?.startsWith(AGGREGATE3)) return 1;
  const { args } = decodeFunctionData({ abi: multicall3Abi, data });
  return (args[0] as unknown[]).length;
};

/**
 * Contadores del modo diagnóstico. Guarda solo totales: ni parámetros, ni direcciones, ni URL (que llevarían la clave).
 */
export const createRpcMetrics = (now: () => number = Date.now) => {
  const empty = () => ({
    startedAt: now(),
    http: 0,
    logical: 0,
    grouped: 0,
    errors: 0,
    retries: 0,
    fallbacks: 0,
    totalMs: 0,
    cu: 0,
    alchemyCu: 0,
    byMethod: {} as Record<string, number>,
    byProvider: {} as Record<string, number>,
    byError: {} as Record<string, number>,
  });
  let totals = empty();
  let recent: number[] = [];
  const add = (record: Record<string, number>, key: string) => (record[key] = (record[key] ?? 0) + 1);

  return {
    record: ({ provider, method, params, ms, error, attempt, repeated }: RpcAttempt) => {
      const cu = computeUnits(method);
      totals.http++;
      totals.totalMs += ms;
      totals.cu += cu;
      if (provider.endsWith("alchemy.com")) totals.alchemyCu += cu;
      if (attempt === 0) {
        const reads = readsIn(method, params);
        totals.logical += reads;
        if (reads > 1) totals.grouped += reads;
      } else if (repeated) totals.retries++;
      else totals.fallbacks++;
      if (error) {
        totals.errors++;
        add(totals.byError, error);
      }
      add(totals.byMethod, method);
      add(totals.byProvider, provider);
      recent.push(now());
    },
    reset: () => {
      totals = empty();
      recent = [];
    },
    snapshot: () => {
      const t = now();
      recent = recent.filter(at => t - at < 60_000);
      const { totalMs, startedAt, ...rest } = totals;
      return {
        ...rest,
        sessionSeconds: Math.round((t - startedAt) / 1000),
        lastMinute: recent.length,
        averageMs: totals.http ? Math.round(totalMs / totals.http) : 0,
        estimatedUsd: (totals.cu * USD_PER_MILLION_CU) / 1_000_000,
      };
    },
  };
};
