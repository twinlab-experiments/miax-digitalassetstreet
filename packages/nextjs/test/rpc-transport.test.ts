import { RPC_REFRESH_CONFIG as config } from "../services/rpc/config";
import { classifyRpcError, describeRpcError } from "../services/rpc/errors";
import { type RpcAttempt, resilientTransport } from "../services/rpc/transport";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createPublicClient, createWalletClient } from "viem";
import { sepolia } from "viem/chains";

const URLS = ["https://a.test", "https://b.test", "https://eth-sepolia.g.alchemy.com/v2/clave-secreta"];
const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));

type Reply = { status?: number; body?: object; headers?: Record<string, string> } | "down";
const ok = (result: unknown): Reply => ({ body: { result } });
const rpcError = (code: number, message: string, status = 200): Reply => ({
  status,
  body: { error: { code, message } },
});

/** Proveedores simulados: cada uno responde lo que diga `replies`, que puede cambiar durante la prueba. */
const setup = (replies: Reply[], { online = true } = {}) => {
  const clock = { now: 1_000_000 };
  const calls: string[] = [];
  const sleeps: number[] = [];
  const attempts: RpcAttempt[] = [];
  globalThis.fetch = (async (input: any, init: any) => {
    const url = typeof input === "string" ? input : (input.url ?? String(input));
    const index = URLS.findIndex(u => url.startsWith(u));
    calls.push("abc"[index]);
    const reply = replies[index];
    if (reply === "down") throw new TypeError("fetch failed");
    const id = JSON.parse(init?.body ?? (await input.text())).id;
    return new Response(JSON.stringify({ jsonrpc: "2.0", id, ...reply.body }), {
      status: reply.status ?? 200,
      headers: { "Content-Type": "application/json", ...reply.headers },
    });
  }) as typeof fetch;
  const transport = resilientTransport(URLS, {
    config,
    onAttempt: a => attempts.push(a),
    now: () => clock.now,
    sleep: async ms => void sleeps.push(ms),
    random: () => 1,
    isOnline: () => online,
  });
  const client = createPublicClient({ chain: sepolia, transport });
  const read = () => client.request({ method: "eth_blockNumber" });
  const flush = () => calls.splice(0).join("");
  return { clock, sleeps, attempts, transport, read, flush, replies };
};

test("usa solo el primer proveedor mientras funciona", async () => {
  const t = setup([ok("0x1"), ok("0x2"), ok("0x3")]);
  assert.equal(await t.read(), "0x1");
  assert.equal(t.flush(), "a");
});

test("proveedor caído: releva, lo aparta y lo recupera con una sola prueba", async () => {
  const t = setup(["down", ok("0x2"), ok("0x3")]);
  assert.equal(await t.read(), "0x2");
  assert.equal(t.flush(), "ab");
  await t.read();
  assert.equal(t.flush(), "b", "no vuelve a probar el averiado");
  t.clock.now += config.circuitBaseCooldown;
  await Promise.all([t.read(), t.read(), t.read()].map(p => p.catch(() => undefined)));
  assert.equal(t.flush().replaceAll("b", ""), "a", "una sola petición de prueba");
  t.replies[0] = ok("0x1");
  t.clock.now += config.circuitBaseCooldown * 2;
  assert.equal(await t.read(), "0x1");
  t.flush();
  await t.read();
  assert.equal(t.flush(), "a", "recuperado");
});

test("429: respeta Retry-After", async () => {
  const t = setup([{ status: 429, headers: { "Retry-After": "120" }, body: {} }, ok("0x2"), ok("0x3")]);
  await t.read();
  t.flush();
  t.clock.now += 119_000;
  await t.read();
  assert.equal(t.flush(), "b");
  t.clock.now += 1_000;
  await t.read();
  assert.equal(t.flush(), "ab");
});

test("cuota mensual agotada: aparta el proveedor una hora", async () => {
  const t = setup([rpcError(429, "Monthly capacity limit exceeded", 429), ok("0x2"), ok("0x3")]);
  await t.read();
  t.clock.now += config.quotaCooldown - 1;
  t.flush();
  await t.read();
  assert.equal(t.flush(), "b");
});

test("todo caído: intentos acotados, espera creciente y después un solo intento por lectura", async () => {
  const t = setup(["down", "down", "down"]);
  await assert.rejects(t.read());
  assert.equal(t.flush(), "abc");
  assert.deepEqual(t.sleeps, [config.retryBaseDelay, config.retryBaseDelay * 2]);
  await assert.rejects(t.read());
  assert.equal(t.flush().length, 1);
});

test("sin conexión no se penaliza a los proveedores", async () => {
  const t = setup(["down", "down", "down"], { online: false });
  await assert.rejects(t.read());
  assert.equal(t.flush().length, 3 * (config.maxRetries + 1));
});

test("un revert llega tal cual, sin relevo ni reintento", async () => {
  const t = setup([rpcError(3, "execution reverted: MercadoCerrado"), ok("0x2"), ok("0x3")]);
  await assert.rejects(t.read(), e => classifyRpcError(e) === "contract");
  assert.equal(t.flush(), "a");
});

test("método no admitido: lo pide al siguiente y el proveedor sigue disponible", async () => {
  const t = setup([rpcError(-32601, "the method does not exist"), ok("0x2"), ok("0x3")]);
  assert.equal(await t.read(), "0x2");
  t.flush();
  await t.read();
  assert.equal(t.flush(), "ab");
});

test("una escritura fallida se envía una sola vez", async () => {
  const t = setup(["down", ok("0x2"), ok("0x3")]);
  const wallet = createWalletClient({ chain: sepolia, transport: t.transport });
  await assert.rejects(wallet.sendRawTransaction({ serializedTransaction: "0x02" }));
  assert.equal(t.flush(), "a");
});

test("los intentos anotados no contienen la URL ni la clave", async () => {
  const t = setup(["down", "down", ok("0x3")]);
  await t.read();
  assert.deepEqual(
    t.attempts.map(a => a.provider),
    ["a.test", "b.test", "eth-sepolia.g.alchemy.com"],
  );
  assert.ok(!JSON.stringify(t.attempts).includes("clave-secreta"));
});

test("clasificación de errores", () => {
  const cases: [unknown, string][] = [
    [{ code: 4001, message: "User rejected the request" }, "user"],
    [{ message: "x", cause: { code: 4001 } }, "user"],
    [{ message: "insufficient funds for gas * price + value" }, "contract"],
    [{ status: 403, message: "Forbidden" }, "quota"],
    [{ code: 429, message: "exceeded its compute units per second capacity" }, "rate-limit"],
    [{ code: 429, message: "Monthly capacity limit exceeded" }, "quota"],
    [{ code: -32602, message: "invalid params" }, "request"],
    [{ name: "TimeoutError", message: "The request took too long" }, "infrastructure"],
  ];
  for (const [error, kind] of cases) assert.equal(classifyRpcError(error), kind);

  assert.match(describeRpcError({ code: 4001 })!, /rechazado/);
  assert.match(describeRpcError({ name: "HttpRequestError", message: "fetch failed" })!, /no responde/);
  assert.equal(describeRpcError({ message: "execution reverted" }), undefined);
  assert.equal(
    describeRpcError({ name: "ConnectorNotConnectedError", message: "Connector not connected." }),
    undefined,
  );
});
