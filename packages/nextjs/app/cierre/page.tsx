"use client";

import { useMemo } from "react";
import type { NextPage } from "next";
import { type Address, formatUnits } from "viem";
import { useAccount } from "wagmi";
import { ArrowDownTrayIcon } from "@heroicons/react/24/outline";
import {
  AddressLink,
  Change,
  CopyButton,
  MarketStatus,
  Page,
  PageTitle,
  Panel,
  Tile,
  changePct,
  poolLabel,
} from "~~/components/digitalassetstreet";
import { type Pool, useGroupedReads, useMarketState, usePools } from "~~/hooks/digitalassetstreet";
import { useDeployedContractInfo, useScaffoldReadContract } from "~~/hooks/scaffold-eth";
import { EDITION_LABEL, PHASE, fmt, fmtPct, getAmountOut, shortAddr, spotPrice } from "~~/utils/digitalassetstreet";

const ONE = 10n ** 18n;

type Participant = {
  address: Address;
  isTeacher: boolean;
  poolCreated: boolean;
  bought: boolean;
  sold: boolean;
  spent: bigint;
  recovered: bigint;
  /** Tokens netos comprados en el mercado (compras − ventas) valorados al precio marginal final. */
  marginalValue: bigint;
  /** Lo que obtendría vendiendo esos tokens, uno a uno, contra las reservas finales de cada pool. */
  simulatedSale: bigint;
};

/** Resultado marginal: efectivo recuperado + tokens a precio marginal − efectivo invertido. */
const result = (p: Participant) => p.recovered + p.marginalValue - p.spent;

/** Número con coma decimal y sin separador de miles, para CSV en hojas de cálculo en español. */
const csvNum = (wei: bigint, decimals = 4) => Number(formatUnits(wei, 18)).toFixed(decimals).replace(".", ",");
const signed = (wei: bigint, decimals = 2) =>
  `${wei > 0n ? "+" : wei < 0n ? "−" : ""}${fmt(wei < 0n ? -wei : wei, decimals)}`;
const openPrice = (p: Pool) => spotPrice(p.initialToken, p.initialMEUR);

const ClosingReport: NextPage = () => {
  const { address } = useAccount();
  const { phase, cutoffBlock, owner } = useMarketState();
  const { pools: livePools, isLoading } = usePools();
  const closed = phase === PHASE.Closed;

  const { data: claimers } = useScaffoldReadContract({ contractName: "MIAXEuro", functionName: "getClaimers" });
  const { data: market } = useDeployedContractInfo({ contractName: "DigitalAssetStreetMarket" });

  // Un emisor que retira sus reservas deja el pool a cero. La foto usa las reservas del corte, que son las
  // registradas en la última operación (la liquidez no cambia mientras el mercado está abierto).
  const withdrawn = livePools.filter(p => p.withdrawn);
  const { data: lastTrades } = useGroupedReads(
    withdrawn.map(p => ({ ...market, functionName: "getRecentTrades", args: [BigInt(p.id), 1n] })),
    "market",
  );
  const pools: Pool[] = useMemo(
    () =>
      livePools.map(p => {
        if (!p.withdrawn) return p;
        const i = withdrawn.findIndex(w => w.id === p.id);
        const last = (lastTrades?.[i]?.result as readonly { reserveToken: bigint; reserveMEUR: bigint }[])?.[0];
        const reserveToken = last ? last.reserveToken : p.initialToken;
        const reserveMEUR = last ? last.reserveMEUR : p.initialMEUR;
        return { ...p, reserveToken, reserveMEUR, spot: spotPrice(reserveToken, reserveMEUR) };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [livePools, lastTrades],
  );

  // Posición e hitos de cada participante, en una sola llamada agrupada (multicall).
  const { data: reads } = useGroupedReads(
    (claimers ?? []).flatMap(a => [
      { ...market, functionName: "getPositions", args: [a] },
      { ...market, functionName: "milestones", args: [a] },
    ]),
    "market",
  );

  const participants: Participant[] = useMemo(() => {
    if (!claimers || !reads) return [];
    return claimers
      .map((a, i) => {
        const positions =
          (reads[2 * i]?.result as
            | readonly { meurSpent: bigint; meurRecovered: bigint; tokensBought: bigint; tokensSold: bigint }[]
            | undefined) ?? [];
        const [poolCreated, bought, sold] = (reads[2 * i + 1]?.result as readonly [boolean, boolean, boolean]) ?? [
          false,
          false,
          false,
        ];
        let spent = 0n;
        let recovered = 0n;
        let marginalValue = 0n;
        let simulatedSale = 0n;
        positions.forEach((pos, id) => {
          const pool = pools[id];
          spent += pos.meurSpent;
          recovered += pos.meurRecovered;
          const held = pos.tokensBought > pos.tokensSold ? pos.tokensBought - pos.tokensSold : 0n;
          if (pool && held > 0n) {
            marginalValue += (held * pool.spot) / ONE;
            simulatedSale += getAmountOut(held, pool.reserveToken, pool.reserveMEUR);
          }
        });
        return {
          address: a,
          isTeacher: !!owner && a.toLowerCase() === owner.toLowerCase(),
          poolCreated,
          bought,
          sold,
          spent,
          recovered,
          marginalValue,
          simulatedSale,
        };
      })
      .sort((x, y) => (result(y) > result(x) ? 1 : result(y) < result(x) ? -1 : 0));
  }, [claimers, reads, pools, owner]);

  const students = participants.filter(p => !p.isTeacher);
  const teacher = participants.find(p => p.isTeacher);
  const totals = {
    volume: pools.reduce((s, p) => s + p.volumeMEUR, 0n),
    swaps: pools.reduce((s, p) => s + p.swapCount, 0n),
    complete: students.filter(p => p.bought && p.sold).length,
  };

  const text = useMemo(
    () => buildMarkdown({ pools, participants, cutoffBlock, closed, totals }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pools, participants, cutoffBlock, closed],
  );

  const downloadCsv = () => {
    const blob = new Blob(["﻿" + buildCsv(pools, participants)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ficha-cierre-${cutoffBlock ? `bloque-${cutoffBlock}` : "provisional"}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Page>
      <PageTitle
        kicker="Closing Bell"
        title="Ficha de cierre"
        subtitle="Foto final del mercado: cómo ha cambiado el precio de cada activo y qué resultado ha obtenido cada participante."
      />
      <MarketStatus />

      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        {closed ? (
          <span className="badge badge-success badge-outline num">
            Al cierre · bloque de corte #{cutoffBlock?.toString()}
          </span>
        ) : (
          <span className="badge badge-warning badge-outline">Provisional: el mercado aún no ha cerrado</span>
        )}
        <div className="flex gap-2">
          <CopyButton text={text} label="Copiar ficha" className="btn btn-sm btn-primary" />
          <button type="button" className="btn btn-sm btn-outline" onClick={downloadCsv} disabled={!pools.length}>
            <ArrowDownTrayIcon className="h-4 w-4" /> Descargar CSV
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <Tile label="Participantes" value={students.length} />
        <Tile label="Mercados" value={pools.length} />
        <Tile label="Operaciones" value={totals.swaps.toString()} />
        <Tile label="Volumen" value={`${fmt(totals.volume, 0)} mEUR`} />
      </div>

      <Panel title="Mercados" className="mb-6">
        {isLoading ? (
          <span className="loading loading-spinner" />
        ) : (
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <thead>
                <tr>
                  <th>Activo</th>
                  <th>Emisor</th>
                  <th className="text-right">Apertura</th>
                  <th className="text-right">Cierre</th>
                  <th className="text-right">Variación</th>
                  <th className="text-right">Volumen</th>
                  <th className="text-right">Operaciones</th>
                  <th className="text-right">Compradores</th>
                  <th className="text-right">Reservas al corte</th>
                  <th>Reservas</th>
                </tr>
              </thead>
              <tbody>
                {pools.map(p => (
                  <tr key={p.id}>
                    <td>
                      <div className="font-semibold num">{poolLabel(p)}</div>
                      <div className="text-xs text-base-content/60">{p.demo ? "Demostración" : p.name}</div>
                    </td>
                    <td>{p.demo ? "Profesor" : <AddressLink address={p.creator} />}</td>
                    <td className="text-right num">{fmt(openPrice(p))}</td>
                    <td className="text-right num">{fmt(p.spot)}</td>
                    <td className="text-right">
                      <Change pct={changePct(p)} />
                    </td>
                    <td className="text-right num">{fmt(p.volumeMEUR, 2)}</td>
                    <td className="text-right num">{p.swapCount.toString()}</td>
                    <td className="text-right num">{p.uniqueBuyers.toString()}</td>
                    <td className="text-right num text-xs">
                      {fmt(p.reserveToken, 2)} {p.symbol}
                      <br />
                      {fmt(p.reserveMEUR, 2)} mEUR
                    </td>
                    <td>
                      {p.withdrawn ? (
                        <span className="badge badge-neutral badge-sm">Retiradas</span>
                      ) : (
                        <span className="badge badge-ghost badge-sm">En el pool</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-base-content/60 mt-3 mb-0">
          Precios en mEUR por token. La variación compara el precio marginal al corte con el de apertura del pool. Si el
          emisor ya ha retirado sus reservas, se muestran las que había en el bloque de corte.
        </p>
      </Panel>

      <Panel
        title="Participantes"
        action={
          <span className="text-sm text-base-content/60">
            Compra y venta completadas: <b className="num">{totals.complete}</b> de{" "}
            <b className="num">{students.length}</b>
          </span>
        }
      >
        {students.length === 0 ? (
          <p className="text-base-content/60 m-0">Todavía ningún alumno ha reclamado sus mEUR.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Wallet</th>
                  <th className="text-center">Hitos</th>
                  <th className="text-right">Invertido</th>
                  <th className="text-right">Recuperado</th>
                  <th className="text-right">Cartera a precio marginal</th>
                  <th className="text-right">Venta simulada</th>
                  <th className="text-right">Resultado marginal</th>
                </tr>
              </thead>
              <tbody>
                {students.map((p, i) => {
                  const me = !!address && p.address.toLowerCase() === address.toLowerCase();
                  const r = result(p);
                  return (
                    <tr key={p.address} className={me ? "bg-primary/10" : ""}>
                      <td className="num">{i + 1}</td>
                      <td>
                        <AddressLink address={p.address} />
                        {me && <span className="badge badge-primary badge-xs ml-2">Tú</span>}
                      </td>
                      <td className="text-center num text-xs whitespace-nowrap">
                        <Flag on={p.poolCreated} label="Pool" />
                        <Flag on={p.bought} label="Compra" />
                        <Flag on={p.sold} label="Venta" />
                      </td>
                      <td className="text-right num">{fmt(p.spent, 2)}</td>
                      <td className="text-right num">{fmt(p.recovered, 2)}</td>
                      <td className="text-right num">{fmt(p.marginalValue, 2)}</td>
                      <td className="text-right num">{fmt(p.simulatedSale, 2)}</td>
                      <td
                        className={`text-right num font-semibold ${r > 0n ? "text-success" : r < 0n ? "text-error" : ""}`}
                      >
                        {signed(r)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {teacher && <p className="text-sm text-base-content/60 mt-3 mb-0">{teacherLine(teacher)}</p>}
        <p className="text-xs text-base-content/60 mt-3 mb-0">
          Importes en mEUR. Resultado marginal = recuperado + cartera a precio marginal − invertido. La venta simulada
          muestra cuánto se obtendría vendiendo esa cartera contra las reservas finales: la diferencia es el coste de
          liquidez. No incluye el inventario propio de los emisores. Hitos: P = pool creado (solo emisores), C = compra
          y V = venta en un mercado ajeno.
        </p>
      </Panel>
    </Page>
  );
};

/** Las operaciones del profesor son demostraciones (pools demo, Market Shock): se informan fuera del ranking. */
const teacherLine = (t: Participant) =>
  `Demostraciones del profesor (${shortAddr(t.address)}), fuera del ranking: invertido ${fmt(t.spent, 2)} mEUR · recuperado ${fmt(t.recovered, 2)} mEUR.`;

const Flag = ({ on, label }: { on: boolean; label: string }) => (
  <span className={`badge badge-xs mx-0.5 ${on ? "badge-success" : "badge-ghost opacity-50"}`} title={label}>
    {label[0]}
  </span>
);

const buildMarkdown = ({
  pools,
  participants,
  cutoffBlock,
  closed,
  totals,
}: {
  pools: Pool[];
  participants: Participant[];
  cutoffBlock?: bigint;
  closed: boolean;
  totals: { volume: bigint; swaps: bigint; complete: number };
}) => {
  const students = participants.filter(p => !p.isTeacher);
  const teacher = participants.find(p => p.isTeacher);
  const lines = [
    `## Ficha de cierre · MIAX Digital Asset Street · ${EDITION_LABEL}`,
    closed ? `Bloque de corte #${cutoffBlock?.toString()}` : "Provisional: el mercado aún no ha cerrado",
    "",
    `Participantes: ${students.length} · Mercados: ${pools.length} · Operaciones: ${totals.swaps} · Volumen: ${fmt(totals.volume, 0)} mEUR · Compra y venta completadas: ${totals.complete}/${students.length}`,
    "",
    "### Mercados",
    "| Activo | Apertura | Cierre | Variación | Volumen mEUR | Operaciones | Compradores |",
    "|---|---:|---:|---:|---:|---:|---:|",
    ...pools.map(p => {
      const pct = changePct(p);
      return `| ${poolLabel(p)} | ${fmt(openPrice(p))} | ${fmt(p.spot)} | ${pct >= 0 ? "+" : "−"}${fmtPct(Math.abs(pct))} | ${fmt(p.volumeMEUR, 2)} | ${p.swapCount} | ${p.uniqueBuyers} |`;
    }),
    "",
    "### Participantes (mEUR)",
    "| # | Wallet | Invertido | Recuperado | Cartera marginal | Venta simulada | Resultado |",
    "|---:|---|---:|---:|---:|---:|---:|",
    ...students.map(
      (p, i) =>
        `| ${i + 1} | ${shortAddr(p.address)} | ${fmt(p.spent, 2)} | ${fmt(p.recovered, 2)} | ${fmt(p.marginalValue, 2)} | ${fmt(p.simulatedSale, 2)} | ${signed(result(p))} |`,
    ),
    ...(teacher ? ["", teacherLine(teacher)] : []),
  ];
  return lines.join("\n");
};

const buildCsv = (pools: Pool[], participants: Participant[]) => {
  const rows = [
    ["Mercados"],
    [
      "pool",
      "activo",
      "nombre",
      "emisor",
      "demo",
      "precio_apertura",
      "precio_cierre",
      "variacion_pct",
      "volumen_meur",
      "operaciones",
      "compradores",
      "reserva_token",
      "reserva_meur",
      "retiradas",
    ],
    ...pools.map(p => [
      String(p.id),
      p.symbol,
      p.name,
      p.creator,
      p.demo ? "sí" : "no",
      csvNum(openPrice(p)),
      csvNum(p.spot),
      changePct(p).toFixed(2).replace(".", ","),
      csvNum(p.volumeMEUR, 2),
      p.swapCount.toString(),
      p.uniqueBuyers.toString(),
      csvNum(p.reserveToken, 2),
      csvNum(p.reserveMEUR, 2),
      p.withdrawn ? "sí" : "no",
    ]),
    [],
    ["Participantes"],
    [
      "wallet",
      "profesor",
      "hito_pool",
      "hito_compra",
      "hito_venta",
      "invertido_meur",
      "recuperado_meur",
      "cartera_marginal_meur",
      "venta_simulada_meur",
      "resultado_marginal_meur",
    ],
    ...participants.map(p => [
      p.address,
      p.isTeacher ? "sí" : "no",
      p.poolCreated ? "sí" : "no",
      p.bought ? "sí" : "no",
      p.sold ? "sí" : "no",
      csvNum(p.spent, 2),
      csvNum(p.recovered, 2),
      csvNum(p.marginalValue, 2),
      csvNum(p.simulatedSale, 2),
      csvNum(result(p), 2),
    ]),
  ];
  return rows.map(r => r.map(c => (/[;"\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(";")).join("\r\n");
};

export default ClosingReport;
