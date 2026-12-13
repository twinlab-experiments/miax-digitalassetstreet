/**
 * - `user`: firma o petición rechazada en la wallet.
 * - `contract`: el nodo ha respondido y la llamada revierte o la transacción no es válida.
 * - `request`: petición mal formada.
 * - `unsupported`: este proveedor no ofrece el método.
 * - `rate-limit`, `quota`, `infrastructure`: el problema es del proveedor, no de la petición.
 */
export type RpcErrorKind = "user" | "contract" | "request" | "unsupported" | "rate-limit" | "quota" | "infrastructure";

type ErrorLike = {
  name?: string;
  code?: unknown;
  status?: unknown;
  message?: string;
  details?: string;
  headers?: { get?: (name: string) => string | null };
  cause?: unknown;
};

const CONTRACT =
  /revert|insufficient funds|nonce too|already known|underpriced|out of gas|gas required exceeds|intrinsic gas|invalid opcode/i;
const RATE_LIMIT = /per second|rate.?limit|too many requests/i;
const QUOTA = /monthly|quota|capacity limit|billing|payment required/i;

const chain = (error: unknown): ErrorLike[] => {
  const out: ErrorLike[] = [];
  for (let e = error as ErrorLike | undefined; e && typeof e === "object" && out.length < 10; e = e.cause as ErrorLike)
    out.push(e);
  return out;
};

export const classifyRpcError = (error: unknown): RpcErrorKind => {
  const errors = chain(error);
  const codes = errors.map(e => e.code);
  const statuses = errors.map(e => e.status);
  const text = errors.map(e => `${e.details ?? ""} ${e.message ?? ""}`).join(" ");

  if (codes.some(c => c === 4001 || c === 5000)) return "user";
  if (statuses.some(s => s === 401 || s === 402 || s === 403)) return "quota";
  // Los límites van antes que los reverts: su texto llega a veces con códigos genéricos como -32000.
  if (RATE_LIMIT.test(text)) return "rate-limit";
  if (QUOTA.test(text)) return "quota";
  if (statuses.includes(429) || codes.some(c => c === 429 || c === -32005 || c === -32007)) return "rate-limit";
  if (codes.includes(3) || CONTRACT.test(text) || errors.some(e => e.name === "AbiDecodingZeroDataError"))
    return "contract";
  if (codes.some(c => c === -32601 || c === -32004)) return "unsupported";
  if (codes.some(c => c === -32600 || c === -32602)) return "request";
  return "infrastructure";
};

/** Error atribuible al proveedor: la misma petición puede funcionar en otro o más tarde. */
export const isProviderError = (error: unknown) =>
  ["unsupported", "rate-limit", "quota", "infrastructure"].includes(classifyRpcError(error));

/**
 * Mensaje para los fallos que no vienen del contrato, o `undefined` si el error debe mostrarse tal cual. Un fallo de
 * infraestructura exige una señal expresa: los errores desconocidos de la wallet también caen en esa categoría.
 */
export const describeRpcError = (error: unknown): string | undefined => {
  const kind = classifyRpcError(error);
  if (kind === "user") return "Has rechazado la operación en la wallet.";
  const isNetworkFailure =
    kind === "infrastructure" && chain(error).some(e => e.name === "HttpRequestError" || e.name === "TimeoutError");
  return kind === "rate-limit" || kind === "quota" || isNetworkFailure
    ? "La conexión con la red no responde. Espera unos segundos y vuelve a intentarlo."
    : undefined;
};

/** Espera indicada por el servidor en `Retry-After`, en milisegundos. */
export const retryAfterMs = (error: unknown): number | undefined => {
  for (const e of chain(error)) {
    const seconds = Number(e.headers?.get?.("Retry-After") ?? NaN);
    if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  }
  return undefined;
};
