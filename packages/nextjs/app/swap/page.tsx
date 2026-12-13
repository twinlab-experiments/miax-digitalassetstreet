"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { NextPage } from "next";
import { useDebounceValue } from "usehooks-ts";
import { type TransactionReceipt, formatEther, parseEventLogs } from "viem";
import { useAccount, usePublicClient } from "wagmi";
import {
  AddressLink,
  Change,
  MarketStatus,
  Page,
  Panel,
  Stat,
  Tile,
  WalletGate,
  changePct,
} from "~~/components/digitalassetstreet";
import { Receipt } from "~~/components/digitalassetstreet/Receipt";
import {
  type Pool,
  type SwapRecord,
  useApproval,
  useMarketState,
  usePools,
  useSwapHistory,
  useTokenBalance,
} from "~~/hooks/digitalassetstreet";
import {
  useDeployedContractInfo,
  useScaffoldReadContract,
  useScaffoldWriteContract,
  useTargetNetwork,
} from "~~/hooks/scaffold-eth";
import {
  BUY_PRESETS,
  DEFAULT_DEADLINE_MIN,
  DEFAULT_TOLERANCE_PCT,
  SELL_PRESETS,
  avgPrice,
  fmt,
  fmtPct,
  getAmountOut,
  impactPct,
  minWithTolerance,
  spotPrice,
  toWei,
} from "~~/utils/digitalassetstreet";
import type { AllowedChainIds } from "~~/utils/scaffold-eth";

const SwapPage: NextPage = () => (
  <Page>
    <MarketStatus />
    <Suspense fallback={<span className="loading loading-spinner" />}>
      <SwapContent />
    </Suspense>
  </Page>
);

const SwapContent = () => {
  const params = useSearchParams();
  const { pools, isLoading } = usePools();
  const id = Number(params.get("pool") ?? "0");
  // Antes de firmar se verifica que el pool pertenece al registro de la clase.
  const pool = Number.isInteger(id) ? pools[id] : undefined;

  if (isLoading) return <span className="loading loading-spinner" />;
  if (!pool)
    return (
      <div role="alert" className="alert alert-warning">
        <span>
          El pool «{params.get("pool")}» no pertenece al registro de esta sesión.{" "}
          <Link className="link" href="/markets">
            Volver a Markets
          </Link>
        </span>
      </div>
    );

  return (
    <div className="flex flex-wrap gap-6">
      <div className="flex-[1_1_380px] min-w-0 flex flex-col gap-6">
        <PoolCard pool={pool} />
        <RecentTrades pool={pool} />
      </div>
      <div className="flex-[1_1_460px] min-w-0">
        <WalletGate action="operar">
          <SwapForm pool={pool} />
        </WalletGate>
      </div>
    </div>
  );
};

const PoolCard = ({ pool }: { pool: Pool }) => (
  <Panel>
    <div className="flex flex-wrap items-baseline gap-3">
      <h1 className="text-3xl sm:text-4xl font-bold m-0">{pool.symbol}</h1>
      <span className="text-sm text-base-content/60">
        {pool.name} · pool #{pool.id}
      </span>
      {pool.demo && <span className="badge badge-info badge-outline badge-sm">Demostración</span>}
    </div>
    <div className="mt-4 flex flex-wrap items-baseline gap-3">
      <span className="num text-4xl sm:text-5xl font-semibold text-primary">{fmt(pool.spot)}</span>
      <span className="num text-base-content/60">mEUR</span>
      <Change pct={changePct(pool)} />
    </div>
    <p className="text-xs text-base-content/60 mt-1 mb-0">
      Precio marginal = reservas mEUR / reservas {pool.symbol}. Variación respecto a la apertura.
    </p>
    <div className="grid grid-cols-2 gap-3 mt-5">
      <Tile label={`Reserva ${pool.symbol}`} value={fmt(pool.reserveToken, 2)} />
      <Tile label="Reserva mEUR" value={fmt(pool.reserveMEUR, 2)} />
      <Tile label="Volumen" value={`${fmt(pool.volumeMEUR, 2)} mEUR`} />
      <Tile label="Compradores únicos" value={pool.uniqueBuyers.toString()} />
    </div>
    <div className="mt-4 text-sm">
      <Stat label="Reservas iniciales" value={`${fmt(pool.initialToken, 0)} / ${fmt(pool.initialMEUR, 0)}`} />
      <Stat label="Token" value={<AddressLink address={pool.token} />} />
      <Stat label="Equipo (aportante)" value={<AddressLink address={pool.creator} />} />
    </div>
  </Panel>
);

const RecentTrades = ({ pool }: { pool: Pool }) => {
  // Operaciones registradas en el propio contrato (sin lectura de eventos ni indexador).
  const { data: trades, isLoading } = useScaffoldReadContract({
    contractName: "DigitalAssetStreetMarket",
    functionName: "getRecentTrades",
    args: [BigInt(pool.id), 10n],
  });
  const rows = trades ?? [];
  return (
    <Panel title="Cinta de operaciones">
      {isLoading ? (
        <span className="loading loading-spinner loading-sm" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-base-content/60 m-0">Sin operaciones todavía.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="table table-sm num">
            <thead>
              <tr className="text-base-content/60">
                <th>Tipo</th>
                <th className="text-right">mEUR</th>
                <th className="text-right">Precio tras</th>
                <th>Operador</th>
                <th className="text-right">Bloque</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t, i) => (
                <tr key={`${t.blockNumber}-${i}`} className="border-base-300">
                  <td className={t.isBuy ? "text-success" : "text-error"}>{t.isBuy ? "COMPRA" : "VENTA"}</td>
                  <td className="text-right">{fmt(t.isBuy ? t.amountIn : t.amountOut, 2)}</td>
                  <td className="text-right">{fmt(spotPrice(t.reserveToken, t.reserveMEUR))}</td>
                  <td>
                    <AddressLink address={t.trader} />
                  </td>
                  <td className="text-right text-base-content/60">#{t.blockNumber.toString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
};

const SwapForm = ({ pool }: { pool: Pool }) => {
  const { address } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const publicClient = usePublicClient({ chainId: targetNetwork.id as AllowedChainIds });
  const { isOpen, isTeacher } = useMarketState();
  const { data: meurInfo } = useDeployedContractInfo({ contractName: "MIAXEuro" });
  const { data: marketInfo } = useDeployedContractInfo({ contractName: "DigitalAssetStreetMarket" });
  const { add } = useSwapHistory();

  const [isBuy, setIsBuy] = useState(true);
  const [amountStr, setAmountStr] = useState("100");
  const [tolerance, setTolerance] = useState(DEFAULT_TOLERANCE_PCT);
  const [deadlineMin, setDeadlineMin] = useState(DEFAULT_DEADLINE_MIN);
  const [receipt, setReceipt] = useState<SwapRecord>();
  const [failed, setFailed] = useState(false);
  const [gasEstimate, setGasEstimate] = useState<bigint>();

  const inToken = isBuy ? meurInfo?.address : pool.token;
  const inSymbol = isBuy ? "mEUR" : pool.symbol;
  const outSymbol = isBuy ? pool.symbol : "mEUR";
  const amountIn = toWei(amountStr);

  const { balance: meurBalance } = useTokenBalance(meurInfo?.address);
  const { balance: tokenBalance } = useTokenBalance(pool.token);
  const inBalance = isBuy ? meurBalance : tokenBalance;

  const approval = useApproval(inToken, amountIn);
  const { writeContractAsync, isMining } = useScaffoldWriteContract({ contractName: "DigitalAssetStreetMarket" });

  // Cotización con las reservas actuales (se refrescan con los datos de mercado y tras operar).
  const q = useMemo(() => {
    const [rIn, rOut] = isBuy ? [pool.reserveMEUR, pool.reserveToken] : [pool.reserveToken, pool.reserveMEUR];
    const out = getAmountOut(amountIn, rIn, rOut);
    const [meur, tokens] = isBuy ? [amountIn, out] : [out, amountIn];
    const avg = avgPrice(meur, tokens);
    return { out, min: minWithTolerance(out, tolerance), avg, impact: Math.abs(impactPct(avg, pool.spot)) };
  }, [isBuy, pool, amountIn, tolerance]);

  const ownPool = !pool.demo && !!address && (pool.creator.toLowerCase() === address.toLowerCase() || isTeacher);
  const insufficient = inBalance !== undefined && amountIn > inBalance;
  const blocker = !isOpen
    ? "El mercado no está abierto a intercambios."
    : ownPool
      ? isTeacher
        ? "El profesor solo opera en pools de demostración."
        : "No puedes operar contra el pool de tu propio equipo."
      : insufficient
        ? `Saldo insuficiente de ${inSymbol}.`
        : amountIn > 0n && q.out === 0n
          ? "La salida sería nula: aumenta el importe."
          : undefined;

  // Gas estimado cuando la autorización ya es suficiente y se ha dejado de teclear el importe.
  const [settledAmount] = useDebounceValue(amountStr, 500);
  useEffect(() => {
    setGasEstimate(undefined);
    if (settledAmount !== amountStr) return;
    if (!publicClient || !marketInfo || !address || !approval.isApproved || blocker || amountIn === 0n) return;
    const deadline = BigInt(Math.floor(Date.now() / 1000) + deadlineMin * 60);
    publicClient
      .estimateContractGas({
        address: marketInfo.address,
        abi: marketInfo.abi,
        functionName: isBuy ? "buy" : "sell",
        args: [BigInt(pool.id), amountIn, q.min, deadline],
        account: address,
      })
      .then(setGasEstimate)
      .catch(() => setGasEstimate(undefined));
  }, [
    publicClient,
    marketInfo,
    address,
    approval.isApproved,
    blocker,
    amountIn,
    amountStr,
    settledAmount,
    isBuy,
    pool.id,
    q.min,
    deadlineMin,
  ]);

  const presets = isBuy
    ? BUY_PRESETS.map(v => ({ label: v, value: v }))
    : SELL_PRESETS.map(pct => ({
        label: `${pct} %`,
        value: tokenBalance ? formatEther((tokenBalance * BigInt(pct)) / 100n) : "0",
      }));

  const execute = async () => {
    if (!marketInfo) return;
    setFailed(false);
    setReceipt(undefined);
    // La cotización, el mínimo y el plazo quedan fijados en el momento de firmar.
    const quoted = q.out;
    const minOut = q.min;
    const deadline = BigInt(Math.floor(Date.now() / 1000) + deadlineMin * 60);
    try {
      let r: TransactionReceipt | undefined;
      const hash = await writeContractAsync(
        { functionName: isBuy ? "buy" : "sell", args: [BigInt(pool.id), amountIn, minOut, deadline] },
        { onBlockConfirmation: confirmed => (r = confirmed) },
      );
      if (!hash || !r) return;
      const [log] = parseEventLogs({ abi: marketInfo.abi, logs: r.logs, eventName: "Swap" });
      const record: SwapRecord = {
        hash,
        poolId: pool.id,
        symbol: pool.symbol,
        isBuy,
        amountIn: amountIn.toString(),
        quotedOut: quoted.toString(),
        minOut: minOut.toString(),
        actualOut: (log?.args.amountOut ?? 0n).toString(),
        gasCostWei: (r.gasUsed * r.effectiveGasPrice).toString(),
        blockNumber: r.blockNumber.toString(),
        timestamp: Date.now(),
      };
      add(record);
      setReceipt(record);
    } catch {
      // Rechazo de firma o reversión: se conserva el importe y se ofrece volver a cotizar.
      setFailed(true);
    }
  };

  const disabled = !!blocker || amountIn === 0n;

  return (
    <section className="bs-panel flex flex-col gap-5">
      <div role="tablist" aria-label="Tipo de orden" className="grid grid-cols-2 bg-base-200 rounded-field p-1">
        <button
          role="tab"
          aria-selected={isBuy}
          className={`min-h-11 rounded-field font-semibold transition-colors ${
            isBuy ? "bg-success text-success-content" : "text-base-content/60 hover:text-base-content"
          }`}
          onClick={() => {
            setIsBuy(true);
            setAmountStr("100");
          }}
        >
          Comprar {pool.symbol}
        </button>
        <button
          role="tab"
          aria-selected={!isBuy}
          className={`min-h-11 rounded-field font-semibold transition-colors ${
            !isBuy ? "bg-error text-error-content" : "text-base-content/60 hover:text-base-content"
          }`}
          onClick={() => {
            setIsBuy(false);
            setAmountStr("");
          }}
        >
          Vender {pool.symbol}
        </button>
      </div>

      <div>
        <label htmlFor="swap-amount" className="flex justify-between text-sm text-base-content/60">
          <span>Entregas</span>
          <span className="num">
            Saldo {fmt(inBalance, 2)} {inSymbol}
          </span>
        </label>
        <div className="flex items-center mt-2 bg-base-200 border border-base-300 rounded-field px-4 focus-within:border-primary">
          <input
            id="swap-amount"
            className="flex-1 min-w-0 bg-transparent border-0 outline-none num text-3xl py-3"
            inputMode="decimal"
            value={amountStr}
            onChange={e => setAmountStr(e.target.value)}
            placeholder="0"
          />
          <span className="num text-base-content/60">{inSymbol}</span>
        </div>
        <div className="flex gap-2 flex-wrap mt-3">
          {presets.map(p => {
            const active = p.value === amountStr;
            return (
              <button
                key={p.label}
                className={`btn btn-sm num ${active ? "btn-primary btn-outline" : "btn-ghost border-base-300"}`}
                onClick={() => setAmountStr(p.value)}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="bs-tile">
        <div className="text-sm text-base-content/60">Recibes (previsto)</div>
        <div className="num text-3xl sm:text-4xl font-semibold mt-1">
          {fmt(q.out)} <span className="text-base text-base-content/60">{outSymbol}</span>
        </div>
      </div>

      <div>
        <Stat label={`Mínimo aceptado (${tolerance} %)`} value={`${fmt(q.min)} ${outSymbol}`} />
        <Stat label="Precio medio" value={`${fmt(q.avg)} mEUR`} />
        <Stat label="Precio marginal actual" value={`${fmt(pool.spot)} mEUR`} />
        <Stat
          label="Impacto por tamaño"
          value={<span className={q.impact > 5 ? "text-warning" : ""}>+{fmtPct(q.impact)}</span>}
          hint="Precio medio previsto / precio marginal previo − 1"
        />
        <Stat
          label="Gas estimado"
          value={gasEstimate ? `${gasEstimate.toLocaleString("es-ES")} unidades` : "tras autorizar"}
        />
      </div>

      <div className="flex gap-4 flex-wrap text-sm">
        <label className="flex items-center gap-2 text-base-content/60">
          Tolerancia
          <select
            className="select select-sm num"
            value={tolerance}
            onChange={e => setTolerance(Number(e.target.value))}
          >
            {[0.1, 0.5, 1, 2, 5].map(t => (
              <option key={t} value={t}>
                {t} %
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-base-content/60">
          Caducidad
          <select
            className="select select-sm num"
            value={deadlineMin}
            onChange={e => setDeadlineMin(Number(e.target.value))}
          >
            {[2, 5, 10, 20].map(m => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </select>
        </label>
      </div>

      {blocker && amountIn > 0n && (
        <div role="alert" className="alert alert-warning alert-soft text-sm">
          {blocker}
        </div>
      )}

      <div>
        {!receipt && amountIn > 0n && !blocker && (
          <>
            <ul className="steps w-full text-xs mb-3" aria-label="Pasos de la orden">
              <li className="step step-primary">Autorizar {inSymbol}</li>
              <li className={`step ${approval.isApproved ? "step-primary" : ""}`}>
                {isBuy ? "Comprar" : "Vender"} {isBuy ? pool.symbol : inSymbol}
              </li>
            </ul>
            {approval.isApproved && (
              <div role="status" className="alert alert-info alert-soft text-sm mb-3">
                <span>
                  <b>Autorización hecha. Aún no has {isBuy ? "comprado" : "vendido"}.</b> Pulsa el botón de abajo y
                  confirma en la wallet para ejecutar la orden.
                </span>
              </div>
            )}
          </>
        )}
        {!approval.isApproved ? (
          <button
            className="btn btn-primary btn-lg w-full font-display tracking-wide"
            disabled={disabled || approval.isPending}
            onClick={approval.approve}
          >
            {approval.isPending ? (
              <span className="loading loading-spinner loading-sm" />
            ) : (
              `PASO 1 DE 2 · AUTORIZAR ${fmt(amountIn)} ${inSymbol}`
            )}
          </button>
        ) : (
          <button
            className="btn btn-primary btn-lg w-full font-display tracking-wide"
            disabled={disabled || isMining}
            onClick={execute}
          >
            {isMining ? (
              <span className="loading loading-spinner loading-sm" />
            ) : (
              `PASO 2 DE 2 · ${isBuy ? "COMPRAR" : "VENDER"} ${isBuy ? pool.symbol : inSymbol}`
            )}
          </button>
        )}
        {approval.spender && (
          <p className="text-xs text-base-content/60 mt-2 mb-0">
            La autorización permite al contrato del mercado (<AddressLink address={approval.spender} />) mover
            exactamente este importe.
          </p>
        )}
      </div>

      {failed && (
        <div role="alert" className="alert alert-error alert-soft text-sm">
          <span>
            La operación no se ejecutó (firma rechazada, cotización empeorada por debajo del mínimo o plazo vencido). El
            importe se conserva.
          </span>
          <button className="btn btn-sm" onClick={() => setFailed(false)}>
            Volver a cotizar
          </button>
        </div>
      )}

      {receipt && <Receipt r={receipt} />}
    </section>
  );
};

export default SwapPage;
