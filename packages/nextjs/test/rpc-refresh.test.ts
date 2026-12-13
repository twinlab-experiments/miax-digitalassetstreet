import { createActivityTracker } from "../services/rpc/activity";
import { RPC_REFRESH_CONFIG as config } from "../services/rpc/config";
import { computeUnits, createRpcMetrics } from "../services/rpc/metrics";
import {
  type RefreshGroup,
  intervalFor,
  isAffected,
  keepLastGoodReads,
  refreshAfterTransaction,
  refreshPolicy,
  startRefreshScheduler,
} from "../services/rpc/refresh";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { encodeFunctionData, multicall3Abi, zeroAddress } from "viem";

const fakeDocument = () => {
  const target = new EventTarget() as EventTarget & { visibilityState: DocumentVisibilityState };
  target.visibilityState = "visible";
  return {
    document: target as unknown as Document,
    interact: () => target.dispatchEvent(new Event("pointerdown")),
    setVisible: (visible: boolean) => {
      target.visibilityState = visible ? "visible" : "hidden";
      target.dispatchEvent(new Event("visibilitychange"));
    },
  };
};

let cleanups: (() => void)[] = [];
beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1_000_000 }));
afterEach(() => {
  cleanups.forEach(clean => clean());
  cleanups = [];
  mock.timers.reset();
});

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
/** Avanza el reloj de segundo en segundo y deja que terminen las lecturas. */
const advance = async (ms: number) => {
  for (let t = 0; t < ms; t += 1000) {
    mock.timers.tick(1000);
    await settle();
  }
};

const setup = () => {
  const page = fakeDocument();
  const activity = createActivityTracker(config.idleTimeout, { document: page.document });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  cleanups.push(activity.start(), startRefreshScheduler(queryClient, activity, config), () => queryClient.clear());

  /** Lectura montada en pantalla `observers` veces; cuenta las peticiones. */
  const mount = (functionName: string, group: RefreshGroup, { observers = 1, enabled = true, fail = false } = {}) => {
    const read = { count: 0, fail };
    for (let i = 0; i < observers; i++) {
      const observer = new QueryObserver(queryClient, {
        queryKey: functionName === "balance" ? ["balance", {}] : ["readContract", { functionName }],
        queryFn: async () => {
          read.count++;
          if (read.fail) throw new Error("fetch failed");
          return read.count;
        },
        enabled,
        ...refreshPolicy(group, config),
      });
      cleanups.push(observer.subscribe(() => undefined));
    }
    return read;
  };
  return { ...page, activity, queryClient, mount };
};

test("ACTIVE, IDLE, BACKGROUND y vuelta", async () => {
  const t = setup();
  assert.equal(t.activity.state, "active");
  await advance(config.idleTimeout - 1000);
  t.interact();
  await advance(config.idleTimeout - 1000);
  assert.equal(t.activity.state, "active", "la interacción reinicia el plazo");
  await advance(1000);
  assert.equal(t.activity.state, "idle");
  t.setVisible(false);
  assert.equal(t.activity.state, "background");
  t.interact();
  assert.equal(t.activity.state, "background", "un evento con la pestaña oculta no la activa");
  t.setVisible(true);
  assert.equal(t.activity.state, "active");
});

test("intervalos por grupo y estado", () => {
  const states = ["active", "idle", "background"] as const;
  const intervals = (group: RefreshGroup) => states.map(s => intervalFor(group, s, config));
  assert.deepEqual(intervals("market"), [config.marketInterval, config.idleMarketInterval, false]);
  assert.deepEqual(intervals("wallet"), [config.balanceInterval, false, false]);
  assert.deepEqual(intervals("account"), [false, false, false]);
  assert.deepEqual(intervals("static"), [false, false, false]);
});

test("en activo, cada grupo a su ritmo y una lectura por dato aunque lo usen varios componentes", async () => {
  const t = setup();
  const market = t.mount("getPools", "market", { observers: 5 });
  const wallet = t.mount("balance", "wallet", { observers: 2 });
  const account = t.mount("balanceOf", "account");
  const fixed = t.mount("owner", "static");
  await settle();
  for (let minute = 0; minute < 10; minute++) {
    t.interact();
    await advance(60_000);
  }
  assert.equal(market.count, 1 + 30);
  assert.equal(wallet.count, 1 + 10);
  assert.equal(account.count, 1);
  assert.equal(fixed.count, 1);
});

test("pestaña oculta: ninguna petición; al volver, una por dato caducado", async () => {
  const t = setup();
  const market = t.mount("getPools", "market", { observers: 3 });
  const account = t.mount("balanceOf", "account");
  const fixed = t.mount("owner", "static");
  await settle();
  t.setVisible(false);
  await advance(600_000);
  assert.deepEqual([market.count, account.count, fixed.count], [1, 1, 1]);
  t.setVisible(true);
  await settle();
  assert.deepEqual([market.count, account.count, fixed.count], [2, 2, 1]);
  t.setVisible(false);
  t.setVisible(true);
  await settle();
  assert.equal(market.count, 2, "alternar pestañas no relee datos recientes");
});

test("sin wallet no hay lecturas personales, tampoco al volver a la pestaña", async () => {
  const t = setup();
  const balance = t.mount("balance", "wallet", { enabled: false });
  await advance(120_000);
  t.setVisible(false);
  await advance(120_000);
  t.setVisible(true);
  await settle();
  assert.equal(balance.count, 0);
});

test("una lectura fallida se recupera en el siguiente ciclo aunque su grupo no se sondee", async () => {
  const t = setup();
  const account = t.mount("balanceOf", "account", { fail: true });
  await settle();
  account.fail = false;
  await advance(config.marketInterval);
  assert.equal(account.count, 2);
  await advance(config.marketInterval);
  assert.equal(account.count, 2);
});

test("tras una compra se actualiza solo lo afectado, y una segunda vez a los pocos segundos", async () => {
  const t = setup();
  const eth = t.mount("balance", "wallet");
  const token = t.mount("balanceOf", "account");
  const pools = t.mount("getPools", "market");
  const phase = t.mount("phase", "market");
  const owner = t.mount("owner", "static");
  await settle();
  refreshAfterTransaction(t.queryClient, "DigitalAssetStreetMarket.buy", config);
  await settle();
  const counts = () => [eth, token, pools, phase, owner].map(r => r.count);
  assert.deepEqual(counts(), [2, 2, 2, 1, 1]);
  await advance(config.postTransactionRecheck);
  assert.deepEqual(counts(), [3, 3, 3, 1, 1]);
});

test("efectos de cada operación", () => {
  const key = (functionName: string) => ["readContract", { functionName }];
  assert.ok(isAffected(key("hasClaimed"), "MIAXEuro.claim"));
  assert.ok(!isAffected(key("getPools"), "MIAXEuro.claim"));
  assert.ok(isAffected(["readContracts", { contracts: [{ functionName: "balanceOf" }] }], "MIAXEuro.claim"));
  assert.ok(isAffected(key("phase"), "DigitalAssetStreetMarket.closeMarket"));
  assert.ok(isAffected(["balance", {}], "ERC20.approve"));
  assert.ok(isAffected(key("getPools"), "Otro.funcion"), "una operación desconocida lo actualiza todo");
  assert.ok(!isAffected(key("owner"), "Otro.funcion"));
  assert.ok(!isAffected(["ensName", {}], "MIAXEuro.claim"));
});

test("un corte del RPC conserva los últimos datos buenos; un revert sí los sustituye", () => {
  const good = [{ status: "success", result: 5n }];
  const cut = [{ status: "failure", error: new Error("fetch failed") }];
  const revert = [{ status: "failure", error: new Error("execution reverted") }];
  assert.equal(keepLastGoodReads(good, cut), good);
  assert.deepEqual(keepLastGoodReads(undefined, cut), cut);
  assert.deepEqual(keepLastGoodReads(good, revert), revert);
});

test("diagnóstico: separa peticiones, lecturas, relevos y reintentos", () => {
  const metrics = createRpcMetrics();
  const data = encodeFunctionData({
    abi: multicall3Abi,
    functionName: "aggregate3",
    args: [Array(7).fill({ target: zeroAddress, allowFailure: true, callData: "0x" })],
  });
  const call = { method: "eth_call", params: [{ data }], ms: 10 };
  metrics.record({ ...call, provider: "a.test", attempt: 0, repeated: false, error: "infrastructure" });
  metrics.record({ ...call, provider: "eth-sepolia.g.alchemy.com", attempt: 1, repeated: false });
  metrics.record({ ...call, provider: "a.test", attempt: 2, repeated: true });
  const s = metrics.snapshot();
  assert.deepEqual([s.http, s.logical, s.grouped, s.fallbacks, s.retries, s.errors], [3, 7, 7, 1, 1, 1]);
  assert.equal(s.cu, 3 * computeUnits("eth_call"));
  assert.equal(s.alchemyCu, computeUnits("eth_call"));
  assert.ok(!JSON.stringify(s).includes(data.slice(0, 20)));
});
