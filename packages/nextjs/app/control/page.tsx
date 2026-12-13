"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { NextPage } from "next";
import { erc20Abi, formatEther, parseEther } from "viem";
import { useAccount } from "wagmi";
import { CheckIcon, MinusIcon } from "@heroicons/react/24/outline";
import { AddressLink, MarketStatus, Page, PageTitle, Stat, WalletGate } from "~~/components/digitalassetstreet";
import { useGroupedReads, useMarketState, usePools } from "~~/hooks/digitalassetstreet";
import { useDeployedContractInfo, useScaffoldReadContract, useScaffoldWriteContract } from "~~/hooks/scaffold-eth";
import { PHASE, fmt, getAmountOut, spotPrice } from "~~/utils/digitalassetstreet";

const ControlRoom: NextPage = () => (
  <Page>
    <PageTitle
      kicker="Control Room"
      title="Consola docente"
      subtitle="Consola docente: fases de la sesión, progreso y Market Shock."
    />
    <MarketStatus />
    <WalletGate action="usar la consola">
      <ControlContent />
    </WalletGate>
  </Page>
);

const ControlContent = () => {
  const { isTeacher, owner } = useMarketState();
  return (
    <div className="flex flex-col gap-6">
      {!isTeacher && (
        <div className="alert alert-info text-sm">
          Vista de solo lectura. Los controles requieren la wallet del profesor (
          {owner && <AddressLink address={owner} />}).
        </div>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <PhaseControls enabled={isTeacher} />
        <MarketShock />
      </div>
      <PassAdmin enabled={isTeacher} />
      <Progress />
    </div>
  );
};

const PhaseControls = ({ enabled }: { enabled: boolean }) => {
  const { phase, paused } = useMarketState();
  const { writeContractAsync, isMining } = useScaffoldWriteContract({ contractName: "DigitalAssetStreetMarket" });
  const busy = !enabled || isMining;
  return (
    <div className="card bg-base-100 border border-base-300">
      <div className="card-body">
        <h2 className="card-title">Fases</h2>
        <div className="flex flex-col gap-2">
          {phase === PHASE.Closed ? (
            <button
              className="btn btn-success"
              disabled={busy}
              onClick={() => writeContractAsync({ functionName: "reopenMarket" })}
            >
              🔔 Reabrir mercado (Opening Bell)
            </button>
          ) : (
            <button
              className="btn btn-error"
              disabled={busy || phase === undefined}
              onClick={() => {
                if (
                  confirm(
                    "Cerrar el mercado detiene los intercambios y permite a los emisores retirar su liquidez. Podrás reabrirlo después. ¿Continuar?",
                  )
                )
                  writeContractAsync({ functionName: "closeMarket" });
              }}
            >
              🔔 Cerrar mercado (Closing Bell)
            </button>
          )}
          <button
            className="btn btn-warning"
            disabled={busy || phase === PHASE.Closed}
            onClick={() => writeContractAsync({ functionName: "setPaused", args: [!paused] })}
          >
            {paused ? "▶ Reanudar" : "⏸ Pausar"}
          </button>
        </div>
        <p className="text-xs text-base-content/60 mb-0">
          Con el mercado abierto se opera y los equipos pueden crear su mercado en cualquier momento. Cerrar registra el
          bloque de corte y habilita la retirada de liquidez; al reabrir, quien retiró puede volver a aportar. La pausa
          detiene nuevas operaciones sin cerrar.
        </p>
      </div>
    </div>
  );
};

const MarketShock = () => {
  const { pools } = usePools();
  const demos = pools.filter(p => p.demo);
  const [poolId, setPoolId] = useState<number>();
  const [amount, setAmount] = useState("500");
  const pool = demos.find(p => p.id === poolId) ?? demos[demos.length - 1];
  if (!pool) return null;
  const t = parseEther(amount || "0");
  const out = getAmountOut(t, pool.reserveToken, pool.reserveMEUR);
  const after = spotPrice(pool.reserveToken + t, pool.reserveMEUR - out);
  return (
    <div className="card bg-base-100 border border-base-300">
      <div className="card-body">
        <h2 className="card-title">Market Shock</h2>
        <div className="flex gap-2">
          <select
            className="select select-bordered grow"
            value={pool.id}
            onChange={e => setPoolId(Number(e.target.value))}
          >
            {demos.map(p => (
              <option key={p.id} value={p.id}>
                Pool #{p.id} · {fmt(p.reserveToken, 0)}/{fmt(p.reserveMEUR, 0)}
              </option>
            ))}
          </select>
          <input className="input w-full w-28" value={amount} onChange={e => setAmount(e.target.value)} />
        </div>
        <Stat label={`Vender ${amount} ${pool.symbol} recibiría`} value={`${fmt(out, 2)} mEUR`} />
        <Stat label="Precio marginal" value={`${fmt(pool.spot)} → ${fmt(after)}`} />
        <Stat label="Precio medio de venta" value={t > 0n ? fmt((out * 10n ** 18n) / t) : "—"} />
        <Link className="btn btn-primary btn-sm mt-2" href={`/swap?pool=${pool.id}`}>
          Ejecutar en Swap (demostración)
        </Link>
      </div>
    </div>
  );
};

/** Progreso por wallet a partir de las asignaciones de mEUR y los hitos en cadena. */
const Progress = () => {
  const { owner } = useMarketState();
  const { pools } = usePools();
  const { data: market } = useDeployedContractInfo({ contractName: "DigitalAssetStreetMarket" });
  const { data: meur } = useDeployedContractInfo({ contractName: "MIAXEuro" });
  const { data: claimers } = useScaffoldReadContract({ contractName: "MIAXEuro", functionName: "getClaimers" });
  const { data: pass } = useDeployedContractInfo({ contractName: "DigitalAssetStreetPass" });
  const { isTeacher } = useMarketState();
  const { writeContractAsync: writePass, isMining: passMining } = useScaffoldWriteContract({
    contractName: "DigitalAssetStreetPass",
  });

  const wallets = useMemo(
    () => (claimers ?? []).filter(a => a.toLowerCase() !== owner?.toLowerCase()),
    [claimers, owner],
  );

  // Por wallet: hitos y saldo, más excepción, solicitud y pase si el contrato del pase está desplegado.
  // Con pase, los hitos se leen del pase: suman el mercado del taller (v1) y el actual.
  const stride = pass ? 5 : 2;
  const { data } = useGroupedReads(
    wallets.flatMap(a => [
      { ...(pass ?? market), functionName: "milestones", args: [a] },
      { address: meur?.address, abi: erc20Abi, functionName: "balanceOf", args: [a] },
      ...(pass
        ? [
            { ...pass, functionName: "exception", args: [a] },
            { ...pass, functionName: "passOf", args: [a] },
            { ...pass, functionName: "exceptionRequested", args: [a] },
          ]
        : []),
    ]),
    "market",
  );

  const rows = wallets.map((a, i) => {
    const r = (k: number) => data?.[stride * i + k]?.result;
    const m = (r(0) as readonly [boolean, boolean, boolean] | undefined) ?? [false, false, false];
    const pool = pools.find(p => !p.demo && p.creator.toLowerCase() === a.toLowerCase());
    return {
      address: a,
      pool,
      poolCreated: m[0],
      bought: m[1],
      sold: m[2],
      meur: r(1) as bigint | undefined,
      exception: !!r(2),
      passId: r(3) as bigint | undefined,
      requested: !!r(4),
    };
  });
  const requests = rows.filter(r => r.requested).length;
  const complete = rows.filter(r => r.bought && r.sold).length;

  const exportCsv = () => {
    const header = "wallet,pool,token,pool_creado,compra_ajena,venta_ajena,saldo_meur,excepcion,solicitud,nft";
    const lines = rows.map(r =>
      [
        r.address,
        r.pool?.id ?? "",
        r.pool?.symbol ?? "",
        r.poolCreated,
        r.bought,
        r.sold,
        r.meur !== undefined ? formatEther(r.meur) : "",
        r.exception,
        r.requested,
        r.passId ? r.passId.toString() : "",
      ].join(","),
    );
    const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement("a"), { href: url, download: "miax-das-progreso.csv" }).click();
    URL.revokeObjectURL(url);
  };

  const Cell = ({ ok }: { ok: boolean }) =>
    ok ? <CheckIcon className="h-5 w-5 text-success" /> : <MinusIcon className="h-5 w-5 opacity-30" />;

  return (
    <div className="card bg-base-100 border border-base-300">
      <div className="card-body">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <h2 className="card-title m-0">Progreso de la clase</h2>
          <div className="flex gap-2 items-center text-sm">
            <span>
              {wallets.length} participantes · {pools.filter(p => !p.demo).length} mercados · {complete} ronda completa
              {pass && requests > 0 && (
                <span className="badge badge-warning badge-sm ml-2">
                  {requests} {requests === 1 ? "solicitud" : "solicitudes"} de excepción
                </span>
              )}
            </span>
            <button className="btn btn-sm" onClick={exportCsv} disabled={rows.length === 0}>
              Exportar CSV
            </button>
          </div>
        </div>
        {rows.length === 0 ? (
          <p className="text-base-content/60 m-0">Ningún participante ha reclamado mEUR todavía.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <thead>
                <tr>
                  <th>Wallet</th>
                  <th>Mercado propio</th>
                  <th>Pool</th>
                  <th>Compra</th>
                  <th>Venta</th>
                  <th className="text-right">mEUR</th>
                  {pass && <th>Excepción</th>}
                  {pass && <th>NFT</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.address}>
                    <td>
                      <AddressLink address={r.address} />
                    </td>
                    <td>{r.pool ? `#${r.pool.id} ${r.pool.symbol}` : "—"}</td>
                    <td>
                      <Cell ok={r.poolCreated} />
                    </td>
                    <td>
                      <Cell ok={r.bought} />
                    </td>
                    <td>
                      <Cell ok={r.sold} />
                    </td>
                    <td className="text-right num">{fmt(r.meur, 2)}</td>
                    {pass && (
                      <td>
                        {r.poolCreated && r.bought && r.sold ? (
                          <span className="text-xs text-base-content/50">No necesita</span>
                        ) : (
                          <div className="flex items-center gap-1">
                            {r.requested && <span className="badge badge-warning badge-sm">Solicitada</span>}
                            <button
                              className={`btn btn-xs ${r.exception ? "btn-warning" : r.requested ? "btn-success" : "btn-outline"}`}
                              disabled={!isTeacher || passMining || !!r.passId}
                              onClick={() =>
                                writePass({ functionName: "setExceptions", args: [[r.address], !r.exception] })
                              }
                            >
                              {r.exception ? "Retirar" : "Conceder"}
                            </button>
                            {r.requested && (
                              <button
                                className="btn btn-xs btn-ghost"
                                disabled={!isTeacher || passMining}
                                onClick={() => writePass({ functionName: "rejectRequests", args: [[r.address]] })}
                              >
                                Rechazar
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    )}
                    {pass && <td className="num">{r.passId ? `#${r.passId}` : "—"}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

/** Pase NFT: emisiones y excepción docente para la propia wallet del profesor. */
const PassAdmin = ({ enabled }: { enabled: boolean }) => {
  const { address } = useAccount();
  const { data: pass } = useDeployedContractInfo({ contractName: "DigitalAssetStreetPass" });
  const { data: minted } = useScaffoldReadContract({
    contractName: "DigitalAssetStreetPass",
    functionName: "totalMinted",
  });
  const { data: own } = useScaffoldReadContract({
    contractName: "DigitalAssetStreetPass",
    functionName: "exception",
    args: [address],
  });
  const { writeContractAsync, isMining } = useScaffoldWriteContract({ contractName: "DigitalAssetStreetPass" });
  if (!pass) return null;
  return (
    <div className="card bg-base-100 border border-base-300">
      <div className="card-body">
        <h2 className="card-title">Pase NFT · Genesis Ceremony</h2>
        <Stat label="Contrato" value={<AddressLink address={pass.address} />} />
        <Stat label="Pases emitidos" value={<span className="num">{minted?.toString() ?? "—"}</span>} />
        <p className="text-sm m-0">
          Los alumnos reclaman el pase en Inicio en cuanto reúnen los tres hitos (pool, compra y venta), sumando el
          mercado del taller y el actual. Quien no los reúna puede solicitar una excepción: aparece como «Solicitada» en
          la tabla de progreso, donde la concedes o la rechazas.
        </p>
        <button
          className="btn btn-sm btn-outline self-start"
          disabled={!enabled || isMining || !address}
          onClick={() => writeContractAsync({ functionName: "setExceptions", args: [[address!], !own] })}
        >
          {own ? "Retirar mi excepción" : "Concederme una excepción (para reclamar mi pase)"}
        </button>
      </div>
    </div>
  );
};

export default ControlRoom;
