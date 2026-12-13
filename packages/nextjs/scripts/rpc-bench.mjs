/**
 * Banco de medición del consumo RPC de la dApp. No toca ningún proveedor real: intercepta en el navegador todas
 * las peticiones JSON-RPC y las responde con un fork local de Sepolia, con el reloj de la página simulado.
 * Uso y requisitos: docs/RPC_OPTIMIZATION.md, apartado «Cómo repetir las mediciones».
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { encodeDeployData, encodeFunctionData, parseEther } from "viem";

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? def : process.argv[i + 1];
};
const APP = arg("app", "http://localhost:3000");
const FORK = arg("fork", "http://127.0.0.1:8599");
const ONLY = arg("only", "").split(",").filter(Boolean);
const MINUTES = Number(arg("minutes", "10"));
const OUT = arg("out");
const SHOTS = arg("shots");

// playwright-core no es dependencia del proyecto: se indica dónde está instalado.
const { chromium } = createRequire(process.env.PLAYWRIGHT_CORE_DIR + "/")("playwright-core");

// Compute Units por método: https://www.alchemy.com/docs/reference/compute-unit-costs (consultado el 2026-12-13).
const CU = { eth_chainId: 0, eth_blockNumber: 10, eth_call: 26, eth_getLogs: 60, eth_sendRawTransaction: 40 };
const cuOf = method => CU[method] ?? 20;

const deployment = n =>
  JSON.parse(readFileSync(new URL(`../../hardhat/deployments/sepolia/${n}.json`, import.meta.url), "utf8"));
const MARKET = deployment("DigitalAssetStreetMarket");
const MEUR = deployment("MIAXEuro");
const PASS = deployment("DigitalAssetStreetPass");
const TEACHER = "0xd9F1350D286c7FA23648d68eb80811370AC68B9e";
const TOKEN_ARTIFACT = new URL(
  "../../hardhat/artifacts/contracts/DigitalAssetStreetToken.sol/DigitalAssetStreetToken.json",
  import.meta.url,
);

let rpcId = 0;
const fork = async (method, params = []) => {
  const r = await fetch(FORK, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return r.json();
};
const forkOk = async (method, params) => {
  const { result, error } = await fork(method, params);
  if (error) throw new Error(`${method}: ${error.message}`);
  return result;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const randomAddress = () =>
  "0x" + Array.from({ length: 40 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");

const newWallet = async () => {
  const a = randomAddress();
  await forkOk("hardhat_setBalance", [a, "0x8AC7230489E80000"]);
  await forkOk("hardhat_impersonateAccount", [a]);
  return a;
};
const sendTx = async (from, to, data) => {
  const hash = await forkOk("eth_sendTransaction", [{ from, ...(to ? { to } : {}), data }]);
  return forkOk("eth_getTransactionReceipt", [hash]);
};
/** Escribe en un contrato del fork sin pasar por la interfaz (preparación de escenarios). */
const write = (from, { address, abi }, functionName, args = []) =>
  sendTx(from, address, encodeFunctionData({ abi, functionName, args }));
const deployToken = async from => {
  const { abi, bytecode } = JSON.parse(readFileSync(TOKEN_ARTIFACT, "utf8"));
  const data = encodeDeployData({ abi, bytecode, args: ["Bench Capacity", "BENCH"] });
  return { address: (await sendTx(from, undefined, data)).contractAddress, abi };
};
const walletWithMeur = async () => {
  const w = await newWallet();
  await write(w, MEUR, "claim");
  return w;
};
const walletWithPool = async () => {
  const w = await walletWithMeur();
  const token = await deployToken(w);
  const amount = parseEther("1000");
  await write(w, token, "approve", [MARKET.address, amount]);
  await write(w, MEUR, "approve", [MARKET.address, amount]);
  await write(w, MARKET, "createPool", [token.address, amount]);
  return w;
};

const browser = await chromium.launch({ channel: "chrome" });

/** Abre una página con wallet opcional, reloj simulado y todas las peticiones RPC interceptadas. */
const open = async (path, { wallet, faults = {} } = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await ctx.newPage();
  const s = { page, requests: [], inflight: 0, virtual: 0, errors: [], faults, account: wallet, dialogs: 0 };

  await page.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === new URL(APP).origin || url.protocol === "data:" || url.protocol === "blob:")
      return route.continue();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    let body;
    try {
      body = JSON.parse(req.postData() ?? "");
    } catch {
      return route.abort(); // Nada ajeno a la dApp ni al RPC sale a la red durante la medición.
    }
    const calls = Array.isArray(body) ? body : [body];
    s.inflight++;
    const fault = Object.entries(s.faults).find(([host]) => url.host.includes(host))?.[1];
    for (const c of calls) s.requests.push({ t: s.virtual, host: url.host, method: c.method, ok: !fault });
    try {
      if (fault === "down") return await route.abort("connectionfailed");
      if (fault === "429")
        return await route.fulfill({
          status: 429,
          headers: { ...CORS, "retry-after": "20" },
          body: "Too Many Requests",
        });
      // Alchemy agotado responde sin cabecera CORS: el navegador solo ve «Failed to fetch».
      if (fault === "quota")
        return await route.fulfill({ status: 429, body: '{"error":{"message":"Monthly capacity limit exceeded."}}' });
      const mainnet = /mainnet|eth\.merkle|\/\/1\.rpc\.thirdweb/.test(url.href);
      const out = await Promise.all(
        calls.map(async c => {
          if (mainnet) return { jsonrpc: "2.0", id: c.id, result: c.method === "eth_chainId" ? "0x1" : "0x" };
          const r = await fork(c.method, c.params);
          if (c.method === "eth_blockNumber" && r.result)
            r.result = "0x" + (parseInt(r.result, 16) + Math.floor(s.virtual / 12)).toString(16);
          return { ...r, id: c.id };
        }),
      );
      await route.fulfill({ json: Array.isArray(body) ? out : out[0], headers: CORS });
    } catch {
      // La página se cerró con peticiones en vuelo.
    } finally {
      s.inflight--;
    }
  });
  page.on("pageerror", e => s.errors.push(String(e)));
  page.on("dialog", d => (s.dialogs++, d.accept()));

  await page.exposeFunction("__wallet", async (method, params) => {
    if (method === "eth_accounts" || method === "eth_requestAccounts") return { result: [s.account] };
    if (method === "eth_chainId") return { result: s.chain ?? "0xaa36a7" };
    if (method === "net_version") return { result: "11155111" };
    if (method === "wallet_requestPermissions") return { result: [{ parentCapability: "eth_accounts" }] };
    if (method.startsWith("wallet_")) return { result: null };
    if (method === "eth_sendTransaction") s.sent = (s.sent ?? 0) + 1;
    return fork(method, params);
  });
  if (wallet)
    await page.addInitScript(() => {
      const listeners = {};
      window.__emit = (e, v) => (listeners[e] ?? []).forEach(f => f(v));
      window.ethereum = {
        isMetaMask: true,
        on: (e, f) => (listeners[e] ??= []).push(f),
        removeListener: (e, f) => (listeners[e] = (listeners[e] ?? []).filter(x => x !== f)),
        request: async ({ method, params }) => {
          const r = await window.__wallet(method, params);
          if (r.error) throw Object.assign(new Error(r.error.message), r.error);
          return r.result;
        },
      };
    });
  await page.clock.install({ time: Date.now() });
  await page.goto(APP + path, { waitUntil: "load" });
  if (wallet) {
    await run(s, 2);
    const connect = page.getByRole("button", { name: /connect wallet/i }).first();
    if (await connect.isVisible()) {
      await connect.click({ force: true });
      await run(s, 2);
      await page
        .getByText(/injected|browser wallet|metamask/i)
        .first()
        .click();
      await run(s, 3);
    }
  }
  return s;
};
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

/** Avanza el reloj de la página de segundo en segundo, dejando que termine cada petición antes de seguir. */
const run = async (s, seconds, { active = false } = {}) => {
  for (let i = 0; i < seconds; i++) {
    if (active && i % 20 === 0) await s.page.mouse.move(200 + (i % 300), 300 + (i % 100));
    await s.page.clock.runFor(1000);
    s.virtual++;
    await sleep(8);
    for (let w = 0; s.inflight > 0 && w < 1500; w++) await sleep(4);
  }
};
const setHidden = (s, hidden) =>
  s.page.evaluate(h => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  }, hidden);

const summarize = (requests, seconds) => {
  const by = key => requests.reduce((m, r) => ({ ...m, [r[key]]: (m[r[key]] ?? 0) + 1 }), {});
  return {
    rpc: requests.length,
    perMinute: seconds ? +((requests.length * 60) / seconds).toFixed(2) : undefined,
    cu: requests.reduce((n, r) => n + cuOf(r.method), 0),
    failed: requests.filter(r => !r.ok).length,
    methods: by("method"),
    hosts: by("host"),
  };
};

const results = {};
const record = async (name, s, data) => {
  results[name] = { ...data, errors: s.errors };
  console.log(`\n${name}\n  ${JSON.stringify(results[name])}`);
  if (SHOTS) await s.page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
  await s.page.context().close();
};

/** Escenario sostenido: carga, estabilización de 15 s y medición de MINUTES minutos. */
const steady = async (name, path, { wallet, mode = "active", faults } = {}) => {
  const s = await open(path, { wallet, faults });
  await run(s, 15, { active: true });
  const load = s.requests.length;
  if (mode === "idle") await run(s, 130);
  if (mode === "hidden") await setHidden(s, true);
  const start = s.requests.length;
  await run(s, MINUTES * 60, { active: mode === "active" });
  const seconds = MINUTES * 60;
  await record(name, s, {
    load: summarize(s.requests.slice(0, load)),
    steady: summarize(s.requests.slice(start), seconds),
  });
};

/** Uso normal con uno o varios proveedores averiados desde el principio. */
const fault = async (name, faults) => {
  const s = await open("/markets", { faults });
  let shown = 0;
  while (shown < 120 && !(await sees(s, "Demostración")())) {
    await run(s, 1);
    shown++;
  }
  await run(s, 15, { active: true });
  const load = s.requests.length;
  await run(s, MINUTES * 60, { active: true });
  await record(name, s, {
    marketsVisibleAfterSeconds: shown < 120 ? shown : "no carga",
    load: summarize(s.requests.slice(0, load)),
    steady: summarize(s.requests.slice(load), MINUTES * 60),
  });
};

/** Acción con transacción: mide desde el clic hasta 30 s después de que la interfaz refleje el cambio. */
const action = async (s, label, act, expect) => {
  const from = s.requests.length;
  await act();
  let waited = 0;
  while (!(await expect().catch(() => false))) {
    if (waited++ > 90) throw new Error(`${label}: la interfaz no reflejó el cambio en 90 s`);
    await run(s, 1);
  }
  await run(s, 30, { active: true });
  return { label, reflectedAfterSeconds: waited, ...summarize(s.requests.slice(from), waited + 30) };
};
const click = (s, name) => () => s.page.getByRole("button", { name }).first().click();
const sees = (s, text) => () => s.page.getByText(text).first().isVisible();
const enabled = (s, name) => () => s.page.getByRole("button", { name }).first().isEnabled();

const SCENARIOS = {
  "01-inicio-sin-wallet": () => steady("01-inicio-sin-wallet", "/"),
  "02-inicio-con-wallet": async () => steady("02-inicio-con-wallet", "/", { wallet: await newWallet() }),
  "03-markets": async () => steady("03-markets", "/markets", { wallet: await newWallet() }),
  "04-inactivo-swap": async () =>
    steady("04-inactivo-swap", "/swap?pool=0", { wallet: await newWallet(), mode: "idle" }),
  "04b-inactivo-inicio": async () => steady("04b-inactivo-inicio", "/", { wallet: await newWallet(), mode: "idle" }),
  "04c-inactivo-sin-wallet": () => steady("04c-inactivo-sin-wallet", "/markets", { mode: "idle" }),
  "05-segundo-plano": async () =>
    steady("05-segundo-plano", "/swap?pool=0", { wallet: await newWallet(), mode: "hidden" }),
  "05b-swap-activo": async () => steady("05b-swap-activo", "/swap?pool=0", { wallet: await newWallet() }),
  "05c-portfolio": async () => steady("05c-portfolio", "/portfolio", { wallet: await newWallet() }),
  "05d-factory": async () => steady("05d-factory", "/factory", { wallet: await newWallet() }),
  "05e-control-room": () => steady("05e-control-room", "/control", { wallet: TEACHER }),
  "05f-cierre": () => steady("05f-cierre", "/cierre"),
  "05g-pases": () => steady("05g-pases", "/pases"),

  "06-claim": async () => {
    const s = await open("/", { wallet: await newWallet() });
    await run(s, 10);
    const r = await action(s, "claim", click(s, /RECLAMAR 10/), sees(s, /^10\.?000(,00)?$/));
    await record("06-claim", s, { ...r, sent: s.sent });
  },
  "07-crear-mercado": async () => {
    const w = await walletWithMeur();
    const token = (await deployToken(w)).address;
    const s = await open("/factory", { wallet: w });
    await run(s, 5);
    const steps = [];
    steps.push(
      await action(s, "pegar token", () => s.page.getByPlaceholder("0x…").fill(token), enabled(s, /Autorizar importe/)),
    );
    steps.push(await action(s, "autorizar token", click(s, /Autorizar importe/), sees(s, "Autorizado")));
    steps.push(await action(s, "autorizar mEUR", click(s, /Autorizar importe/), enabled(s, /3\. Crear mercado/)));
    steps.push(
      await action(s, "crear mercado", click(s, /3\. Crear mercado/), sees(s, /Tu equipo ya tiene un mercado/)),
    );
    await record("07-crear-mercado", s, { steps, sent: s.sent });
  },
  "08-swap": async () => {
    const w = await walletWithMeur();
    const s = await open("/swap?pool=0", { wallet: w });
    await run(s, 5);
    const steps = [];
    steps.push(await action(s, "autorizar", click(s, /PASO 1 DE 2/), enabled(s, /PASO 2 DE 2/)));
    steps.push(await action(s, "comprar 100", click(s, /PASO 2 DE 2/), sees(s, /Saldo 9\.?900/)));
    const buyer = await sees(s, /COMPRA/)();
    await record("08-swap", s, { steps, tapeUpdated: buyer, sent: s.sent });
  },
  "09-liquidez": async () => {
    const w = await walletWithPool();
    await write(TEACHER, MARKET, "closeMarket");
    const s = await open("/portfolio", { wallet: w });
    await run(s, 5);
    const steps = [await action(s, "retirar", click(s, /Retirar reservas/), sees(s, "Reservas retiradas"))];
    steps.push(
      await action(
        s,
        "reapertura por el profesor",
        () => write(TEACHER, MARKET, "reopenMarket"),
        sees(s, "Volver a aportar liquidez"),
      ),
    );
    steps.push(await action(s, "autorizar token", click(s, /Autorizar importe/), sees(s, "Autorizado")));
    steps.push(await action(s, "autorizar mEUR", click(s, /Autorizar importe/), enabled(s, /3\. Reabrir/)));
    steps.push(
      await action(s, "aportar", click(s, /3\. Reabrir/), async () => !(await sees(s, "Reservas retiradas")())),
    );
    await record("09-liquidez", s, { steps, sent: s.sent });
  },
  "10-nft": async () => {
    const w = await newWallet();
    const s = await open("/", { wallet: w });
    await run(s, 5);
    const steps = [
      await action(s, "solicitar excepción", click(s, /Solicitar excepción/), sees(s, /Excepción solicitada: pend/)),
      await action(
        s,
        "concesión por el profesor",
        () => write(TEACHER, PASS, "setExceptions", [[w], true]),
        enabled(s, /RECLAMAR NFT/),
      ),
      await action(s, "reclamar", click(s, /RECLAMAR NFT/), sees(s, /Pase #\d+ en tu wallet/)),
    ];
    await record("10-nft", s, { steps, sent: s.sent });
  },
  "11-campanas": async () => {
    const student = await open("/markets", { wallet: await newWallet() });
    const s = await open("/control", { wallet: TEACHER });
    await run(s, 5);
    const propagate = async text => {
      for (let i = 1; i <= 60; i++) {
        await run(student, 1, { active: true });
        if (await sees(student, text)()) return i;
      }
      return "más de 60";
    };
    const steps = [await action(s, "cerrar", click(s, /Cerrar mercado/), sees(s, /Reabrir mercado/))];
    steps.at(-1).studentSeesAfterSeconds = await propagate("MERCADO CERRADO");
    steps.push(await action(s, "reabrir", click(s, /Reabrir mercado/), sees(s, /Cerrar mercado/)));
    steps.at(-1).studentSeesAfterSeconds = await propagate("MERCADO ABIERTO");
    await student.page.context().close();
    await record("11-campanas", s, { steps, sent: s.sent });
  },
  "12-error-429": () => fault("12-error-429", { "publicnode.com": "429" }),
  "13-proveedor-caido": () => fault("13-proveedor-caido", { "publicnode.com": "down" }),
  "14-alchemy-agotado": () => fault("14-alchemy-agotado", { "alchemy.com": "quota" }),
  "14b-solo-queda-el-ultimo": () =>
    fault("14b-solo-queda-el-ultimo", {
      "publicnode.com": "down",
      "drpc.org": "429",
      "ethpandaops.io": "down",
      "alchemy.com": "quota",
    }),
  "14c-todo-caido-y-recuperacion": async () => {
    const s = await open("/markets");
    await run(s, 15, { active: true });
    for (const h of ["publicnode.com", "drpc.org", "ethpandaops.io", "alchemy.com", "thirdweb.com"])
      s.faults[h] = "down";
    const from = s.requests.length;
    await run(s, MINUTES * 60, { active: true });
    const outage = summarize(s.requests.slice(from), MINUTES * 60);
    const stillVisible = await sees(s, "Demostración")();
    for (const h of Object.keys(s.faults)) delete s.faults[h];
    const mark = s.requests.length;
    let recovered = 0;
    while (recovered < 900 && !s.requests.slice(mark).some(q => q.method === "eth_call" && q.ok)) {
      await run(s, 1, { active: true });
      recovered++;
    }
    await record("14c-todo-caido-y-recuperacion", s, { outage, stillVisible, recoveredAfterSeconds: recovered });
  },
  "15-cambio-de-cuenta-y-red": async () => {
    const [a, b] = [await walletWithMeur(), await newWallet()];
    const s = await open("/", { wallet: a });
    await run(s, 10);
    const steps = [
      await action(
        s,
        "cambiar a una cuenta sin mEUR",
        () => ((s.account = b), s.page.evaluate(x => window.__emit("accountsChanged", [x]), b)),
        sees(s, /RECLAMAR 10/),
      ),
      await action(
        s,
        "cambiar a Ethereum Mainnet",
        () => ((s.chain = "0x1"), s.page.evaluate(() => window.__emit("chainChanged", "0x1"))),
        sees(s, /Red incorrecta/),
      ),
    ];
    const marketVisible = await sees(s, "MERCADO ABIERTO")();
    steps.push(
      await action(
        s,
        "volver a Sepolia",
        () => ((s.chain = "0xaa36a7"), s.page.evaluate(() => window.__emit("chainChanged", "0xaa36a7"))),
        sees(s, /RECLAMAR 10/),
      ),
    );
    await record("15-cambio-de-cuenta-y-red", s, { steps, marketVisible });
  },
};

await forkOk("hardhat_setBalance", [TEACHER, "0x8AC7230489E80000"]);
await forkOk("hardhat_impersonateAccount", [TEACHER]);
for (const [name, scenario] of Object.entries(SCENARIOS)) {
  if (ONLY.length && !ONLY.some(o => name.startsWith(o))) continue;
  const snapshot = await forkOk("evm_snapshot");
  try {
    await scenario();
  } catch (e) {
    results[name] = { failed: String(e.message ?? e).split("\n")[0] };
    console.log(`\n${name}\n  FALLO: ${results[name].failed}`);
  }
  await forkOk("evm_revert", [snapshot]);
}
if (OUT) writeFileSync(OUT, JSON.stringify(results, null, 2));
await browser.close();
