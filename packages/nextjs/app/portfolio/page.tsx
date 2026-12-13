"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { NextPage } from "next";
import { erc20Abi, parseEther } from "viem";
import { useAccount } from "wagmi";
import { ApproveStep, MarketStatus, Page, PageTitle, Stat, TxLink, WalletGate } from "~~/components/digitalassetstreet";
import {
  type Pool,
  useApproval,
  useGroupedReads,
  useMarketState,
  usePools,
  useSwapHistory,
  useTokenBalance,
} from "~~/hooks/digitalassetstreet";
import { useDeployedContractInfo, useScaffoldReadContract, useScaffoldWriteContract } from "~~/hooks/scaffold-eth";
import { DEPTHS, PHASE, fmt, getAmountOut } from "~~/utils/digitalassetstreet";

const Portfolio: NextPage = () => (
  <Page>
    <PageTitle
      kicker="Portfolio"
      title="Tu cartera"
      subtitle="Valoración marginal frente a la venta simulada: cuánto efectivo podrías recuperar realmente."
    />
    <MarketStatus />
    <WalletGate action="ver tu cartera">
      <PortfolioContent />
    </WalletGate>
  </Page>
);

const PortfolioContent = () => {
  const { address } = useAccount();
  const { pools } = usePools();
  const { phase, cutoffBlock } = useMarketState();
  const { records } = useSwapHistory();

  const { data: meurBalance } = useScaffoldReadContract({
    contractName: "MIAXEuro",
    functionName: "balanceOf",
    args: [address],
  });

  // Saldos de cada token listado.
  const tokens = useMemo(() => [...new Set(pools.map(p => p.token))], [pools]);
  const { data: balances } = useGroupedReads(
    address ? tokens.map(t => ({ address: t, abi: erc20Abi, functionName: "balanceOf", args: [address] })) : [],
    "account",
  );
  const balanceOf = (token: string) => (balances?.[tokens.indexOf(token as `0x${string}`)]?.result as bigint) ?? 0n;

  // Coste y efectivo recuperado, acumulados por el contrato para cada pool.
  const { data: chainPositions } = useScaffoldReadContract({
    contractName: "DigitalAssetStreetMarket",
    functionName: "getPositions",
    args: [address],
  });
  const flows = useMemo(() => {
    const m = new Map<number, { spent: bigint; recovered: bigint }>();
    (chainPositions ?? []).forEach((pos, id) => m.set(id, { spent: pos.meurSpent, recovered: pos.meurRecovered }));
    return m;
  }, [chainPositions]);

  const ownPool = pools.find(p => !p.demo && address && p.creator.toLowerCase() === address.toLowerCase());
  // Una posición por token adquirido en otros mercados. Si un token tiene varios pools (demo A/B),
  // se valora contra el más profundo.
  const positions = useMemo(() => {
    const byToken = new Map<string, Pool>();
    for (const p of pools) {
      if (ownPool && p.token === ownPool.token) continue;
      const prev = byToken.get(p.token);
      if (!prev || p.reserveMEUR > prev.reserveMEUR) byToken.set(p.token, p);
    }
    return [...byToken.values()]
      .map(p => {
        const balance = balanceOf(p.token);
        const related = pools.filter(x => x.token === p.token);
        const spent = related.reduce((s, x) => s + (flows.get(x.id)?.spent ?? 0n), 0n);
        const recovered = related.reduce((s, x) => s + (flows.get(x.id)?.recovered ?? 0n), 0n);
        return {
          pool: p,
          balance,
          spent,
          recovered,
          marginalValue: (balance * p.spot) / 10n ** 18n,
          simulatedSale: getAmountOut(balance, p.reserveToken, p.reserveMEUR),
        };
      })
      .filter(x => x.balance > 0n || x.spent > 0n);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pools, balances, flows, ownPool]);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 md:grid-cols-2">
        <div className="card bg-base-100 border border-base-300">
          <div className="card-body">
            <h2 className="card-title">Saldo disponible</h2>
            <Stat label="MIAX Euro" value={`${fmt(meurBalance, 2)} mEUR`} />
            {phase === PHASE.Closed && cutoffBlock ? (
              <p className="text-xs text-base-content/60 mb-0">
                Estado posterior al bloque de corte #{cutoffBlock.toString()}.
              </p>
            ) : null}
          </div>
        </div>
        {ownPool && <OwnPoolCard pool={ownPool} balance={balanceOf(ownPool.token)} closed={phase === PHASE.Closed} />}
      </div>

      <div className="card bg-base-100 border border-base-300">
        <div className="card-body">
          <h2 className="card-title">Activos adquiridos en otros mercados</h2>
          {positions.length === 0 ? (
            <p className="text-base-content/60 m-0">
              Aún no tienes posiciones.{" "}
              <Link className="link" href="/markets">
                Ir a Markets
              </Link>
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Activo</th>
                    <th className="text-right">Saldo</th>
                    <th className="text-right">Coste</th>
                    <th className="text-right">Recuperado</th>
                    <th className="text-right">Precio marginal</th>
                    <th className="text-right">Valor marginal</th>
                    <th className="text-right">Venta simulada total</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {positions.map(x => (
                    <tr key={x.pool.token}>
                      <td>
                        <div className="font-semibold">{x.pool.symbol}</div>
                        <div className="text-xs text-base-content/60">{x.pool.name}</div>
                      </td>
                      <td className="text-right num">{fmt(x.balance)}</td>
                      <td className="text-right num">{fmt(x.spent, 2)} mEUR</td>
                      <td className="text-right num">{fmt(x.recovered, 2)} mEUR</td>
                      <td className="text-right num">{fmt(x.pool.spot)}</td>
                      <td className="text-right num">{fmt(x.marginalValue, 2)} mEUR</td>
                      <td className="text-right num">
                        <b>{fmt(x.simulatedSale, 2)} mEUR</b>
                        {x.marginalValue > 0n && (
                          <div className="text-xs text-error">
                            −{fmt(x.marginalValue - x.simulatedSale, 2)} frente al valor marginal
                          </div>
                        )}
                      </td>
                      <td>
                        <Link className="btn btn-xs" href={`/swap?pool=${x.pool.id}`}>
                          Operar
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-base-content/60 mb-0">
            La venta simulada es una hipótesis individual con las reservas actuales: varios titulares no pueden vender a
            la vez contra las mismas reservas.
          </p>
        </div>
      </div>

      <div className="card bg-base-100 border border-base-300">
        <div className="card-body">
          <h2 className="card-title">Mis recibos</h2>
          {records.length === 0 ? (
            <p className="text-base-content/60 m-0">Sin operaciones registradas en este navegador.</p>
          ) : (
            <table className="table table-sm">
              <thead>
                <tr>
                  <th>Operación</th>
                  <th className="text-right">Cotizado</th>
                  <th className="text-right">Real</th>
                  <th>Bloque</th>
                  <th>Hash</th>
                </tr>
              </thead>
              <tbody>
                {records.map(r => (
                  <tr key={r.hash}>
                    <td>
                      {r.isBuy ? "Compra" : "Venta"} · {r.symbol} (pool #{r.poolId})
                    </td>
                    <td className="text-right num">{fmt(BigInt(r.quotedOut))}</td>
                    <td className="text-right num">{fmt(BigInt(r.actualOut))}</td>
                    <td>#{r.blockNumber}</td>
                    <td>
                      <TxLink hash={r.hash} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

const OwnPoolCard = ({ pool, balance, closed }: { pool: Pool; balance: bigint; closed: boolean }) => {
  const { writeContractAsync, isMining } = useScaffoldWriteContract({ contractName: "DigitalAssetStreetMarket" });
  return (
    <div className="card bg-base-100 border border-base-300">
      <div className="card-body">
        <h2 className="card-title">Mercado propio · {pool.symbol}</h2>
        <Stat
          label="Aportación inicial"
          value={`${fmt(pool.initialToken, 2)} ${pool.symbol} · ${fmt(pool.initialMEUR, 2)} mEUR`}
        />
        <Stat
          label="Reservas remanentes"
          value={`${fmt(pool.reserveToken, 2)} ${pool.symbol} · ${fmt(pool.reserveMEUR, 2)} mEUR`}
        />
        <Stat label={`${pool.symbol} fuera del pool`} value={fmt(balance, 2)} />
        <Stat
          label="Si vendieras ese inventario en tu pool"
          value={`${fmt(getAmountOut(balance, pool.reserveToken, pool.reserveMEUR), 2)} mEUR`}
        />
        <p className="text-xs text-base-content/60 mb-0">
          El inventario y las reservas propias se excluyen al comparar inversiones entre equipos.
        </p>
        {closed && !pool.withdrawn && (
          <button
            className="btn btn-primary btn-sm mt-2"
            disabled={isMining}
            onClick={() => writeContractAsync({ functionName: "withdrawLiquidity", args: [BigInt(pool.id)] })}
          >
            Retirar reservas remanentes
          </button>
        )}
        {pool.withdrawn && <span className="badge badge-neutral mt-2">Reservas retiradas</span>}
        {pool.withdrawn && !closed && <Refund pool={pool} />}
      </div>
    </div>
  );
};

/** Mercado reabierto tras una retirada: el emisor vuelve a dotar su pool (precio inicial 1). */
const Refund = ({ pool }: { pool: Pool }) => {
  const [depth, setDepth] = useState<(typeof DEPTHS)[number]>("1000");
  const amount = parseEther(depth);
  const { data: meurInfo } = useDeployedContractInfo({ contractName: "MIAXEuro" });
  const { balance: tokenBalance } = useTokenBalance(pool.token);
  const { balance: meurBalance } = useTokenBalance(meurInfo?.address);
  const tokenApproval = useApproval(pool.token, amount);
  const meurApproval = useApproval(meurInfo?.address, amount);
  const { writeContractAsync, isMining } = useScaffoldWriteContract({ contractName: "DigitalAssetStreetMarket" });
  const enough =
    tokenBalance !== undefined && meurBalance !== undefined && tokenBalance >= amount && meurBalance >= amount;
  return (
    <div className="flex flex-col gap-2 mt-3 border-t border-base-300 pt-3">
      <div className="font-semibold text-sm">Volver a aportar liquidez</div>
      <div className="join">
        {DEPTHS.map(d => (
          <button
            key={d}
            className={`btn btn-sm join-item ${depth === d ? "btn-primary" : ""}`}
            onClick={() => setDepth(d)}
          >
            {Number(d).toLocaleString("es-ES")} / {Number(d).toLocaleString("es-ES")}
          </button>
        ))}
      </div>
      {!enough && (
        <p className="text-warning text-xs m-0">
          ⚠ Necesitas {depth} {pool.symbol} y {depth} mEUR (tienes {fmt(tokenBalance, 2)} y {fmt(meurBalance, 2)}).
        </p>
      )}
      <ApproveStep
        index={1}
        symbol={pool.symbol}
        amount={amount}
        spender={tokenApproval.spender}
        done={tokenApproval.isApproved}
        pending={tokenApproval.isPending}
        disabled={!enough}
        onApprove={tokenApproval.approve}
      />
      <ApproveStep
        index={2}
        symbol="mEUR"
        amount={amount}
        spender={meurApproval.spender}
        done={meurApproval.isApproved}
        pending={meurApproval.isPending}
        disabled={!enough}
        onApprove={meurApproval.approve}
      />
      <button
        className="btn btn-primary btn-sm"
        disabled={!enough || !tokenApproval.isApproved || !meurApproval.isApproved || isMining}
        onClick={() => writeContractAsync({ functionName: "addLiquidity", args: [BigInt(pool.id), amount, amount] })}
      >
        {isMining ? <span className="loading loading-spinner loading-sm" /> : "3. Reabrir mi mercado (precio 1)"}
      </button>
    </div>
  );
};

export default Portfolio;
