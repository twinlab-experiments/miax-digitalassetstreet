"use client";

import { useState } from "react";
import Link from "next/link";
import type { NextPage } from "next";
import { type Address, erc20Abi, isAddress, parseEther } from "viem";
import { useAccount } from "wagmi";
import {
  AddressLink,
  ApproveStep,
  MarketStatus,
  Page,
  PageTitle,
  Stat,
  WalletGate,
} from "~~/components/digitalassetstreet";
import { useApproval, useGroupedReads, useMarketState, useTokenBalance } from "~~/hooks/digitalassetstreet";
import { useDeployedContractInfo, useScaffoldReadContract, useScaffoldWriteContract } from "~~/hooks/scaffold-eth";
import { DEPTHS, PHASE, fmt, getAmountOut } from "~~/utils/digitalassetstreet";

const TEMPLATE_URL =
  "https://github.com/twinlab-experiments/miax-digitalassetstreet/blob/main/packages/hardhat/contracts/DigitalAssetStreetToken.sol";
const TEMPLATE_RAW =
  "https://raw.githubusercontent.com/twinlab-experiments/miax-digitalassetstreet/main/packages/hardhat/contracts/DigitalAssetStreetToken.sol";
const REQUIRED_SUPPLY = parseEther("10000");

const Factory: NextPage = () => (
  <Page>
    <PageTitle
      kicker="Factory"
      title="Registra tu token y abre su mercado"
      subtitle="En cualquier momento de la sesión: lee el ERC-20 desde el contrato, elige la profundidad y aporta ambos activos en una sola operación."
    />
    <MarketStatus />
    <TemplateHelp />
    <WalletGate action="crear un mercado">
      <FactoryForm />
    </WalletGate>
  </Page>
);

const TemplateHelp = () => (
  <details className="collapse collapse-arrow bs-panel p-0 mb-6">
    <summary className="collapse-title font-semibold">Paso previo · Crear el ERC-20 en Remix</summary>
    <div className="collapse-content text-sm">
      <ol className="list-decimal ml-5 space-y-1">
        <li>
          Abre la{" "}
          <a className="link" href={`https://remix.ethereum.org/#url=${TEMPLATE_RAW}`} target="_blank" rel="noreferrer">
            plantilla en Remix
          </a>{" "}
          (o cópiala desde{" "}
          <a className="link" href={TEMPLATE_URL} target="_blank" rel="noreferrer">
            GitHub
          </a>
          ).
        </li>
        <li>Compila con Solidity 0.8.30.</li>
        <li>
          En <i>Deploy</i>, elige «Injected Provider – MetaMask» en Sepolia e indica nombre y símbolo, p. ej.{" "}
          <code>&quot;Solar Capacity&quot;, &quot;SOLAR&quot;</code>.
        </li>
        <li>Se emiten 10.000 unidades con 18 decimales a tu wallet. Copia la dirección del contrato desplegado.</li>
        <li>El analista verifica en el explorador la dirección, el suministro de 10.000 y el saldo del emisor.</li>
      </ol>
    </div>
  </details>
);

const FactoryForm = () => {
  const { address } = useAccount();
  const { phase } = useMarketState();
  const [input, setInput] = useState("");
  const [depth, setDepth] = useState<(typeof DEPTHS)[number]>("1000");
  const [createdHash, setCreatedHash] = useState<string>();

  const token = isAddress(input) ? (input as Address) : undefined;
  const amount = parseEther(depth);

  const { data: meurInfo } = useDeployedContractInfo({ contractName: "MIAXEuro" });
  const { data: myPool } = useScaffoldReadContract({
    contractName: "DigitalAssetStreetMarket",
    functionName: "poolOfCreator",
    args: [address],
  });
  const { data: tokenPool } = useScaffoldReadContract({
    contractName: "DigitalAssetStreetMarket",
    functionName: "poolOfToken",
    args: [token],
    query: { enabled: !!token },
  });

  const { data: info, isLoading } = useGroupedReads(
    token
      ? ["name", "symbol", "decimals", "totalSupply"].map(functionName => ({
          address: token,
          abi: erc20Abi,
          functionName,
        }))
      : [],
    "account",
  );
  const [name, symbol, decimals, supply] = (info ?? []).map(r => r.result) as [
    string | undefined,
    string | undefined,
    number | undefined,
    bigint | undefined,
  ];
  const { balance: tokenBalance } = useTokenBalance(token);
  const { balance: meurBalance } = useTokenBalance(meurInfo?.address);

  const tokenApproval = useApproval(token, amount);
  const meurApproval = useApproval(meurInfo?.address, amount);
  const { writeContractAsync, isMining } = useScaffoldWriteContract({ contractName: "DigitalAssetStreetMarket" });

  if (myPool?.[0]) {
    return (
      <div className="alert alert-success">
        <span>
          Tu equipo ya tiene un mercado (pool #{myPool[1].toString()}). Un equipo dispone de un mercado; si retiraste su
          liquidez, vuelve a aportarla desde{" "}
          <Link className="link" href="/portfolio">
            Cartera
          </Link>{" "}
          al reabrirse el mercado.{" "}
          <Link className="link" href={`/swap?pool=${myPool[1]}`}>
            Ver mercado
          </Link>
          {createdHash && " · Creado correctamente."}
        </span>
      </div>
    );
  }

  const readError = token && !isLoading && (!info || info.some(r => r.status === "failure"));
  const problems: string[] = [];
  if (token && info && !readError) {
    if (decimals !== 18) problems.push(`El token tiene ${decimals} decimales; se requieren 18.`);
    if (supply !== REQUIRED_SUPPLY) problems.push(`La oferta total es ${fmt(supply)}; se requieren 10.000.`);
    if (tokenBalance !== undefined && tokenBalance < amount)
      problems.push(`Tu wallet tiene ${fmt(tokenBalance)} ${symbol}; necesitas ${depth}.`);
    if (meurBalance !== undefined && meurBalance < amount)
      problems.push(`Tu wallet tiene ${fmt(meurBalance)} mEUR; necesitas ${depth}.`);
  }
  if (phase === PHASE.Closed)
    problems.push("El mercado está cerrado: podrás crear el tuyo cuando el profesor lo reabra.");

  const duplicate = tokenPool?.[0];
  const ready = !!token && !!info && !readError && problems.length === 0 && !duplicate;

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="card bg-base-100 border border-base-300">
        <div className="card-body">
          <h2 className="card-title">1 · Registro del proyecto</h2>
          <label className="form-control">
            <span className="label-text mb-1">Dirección del ERC-20 del equipo</span>
            <input
              className="input w-full num"
              placeholder="0x…"
              value={input}
              onChange={e => setInput(e.target.value.trim())}
            />
          </label>
          {input && !token && <p className="text-error text-sm">Dirección no válida.</p>}
          {readError && <p className="text-error text-sm">No se pudo leer un ERC-20 en esa dirección y red.</p>}
          {token && info && !readError && (
            <div className="mt-2">
              <Stat label="Nombre" value={name} />
              <Stat label="Símbolo" value={symbol} />
              <Stat label="Decimales" value={decimals} />
              <Stat label="Oferta total" value={fmt(supply)} />
              <Stat label="Tu saldo" value={`${fmt(tokenBalance)} ${symbol ?? ""}`} />
              <Stat label="Contrato" value={<AddressLink address={token} />} />
            </div>
          )}
          {duplicate && (
            <div className="alert alert-info text-sm">
              Este token ya tiene mercado.{" "}
              <Link className="link" href={`/swap?pool=${tokenPool[1]}`}>
                Ver pool #{tokenPool[1].toString()}
              </Link>
            </div>
          )}
          {problems.map(p => (
            <p key={p} className="text-warning text-sm m-0">
              ⚠ {p}
            </p>
          ))}
        </div>
      </div>

      <div className="card bg-base-100 border border-base-300">
        <div className="card-body">
          <h2 className="card-title">2 · Creación del mercado</h2>
          <div className="join">
            {DEPTHS.map(d => (
              <button
                key={d}
                className={`btn join-item ${depth === d ? "btn-primary" : ""}`}
                onClick={() => setDepth(d)}
              >
                {Number(d).toLocaleString("es-ES")} / {Number(d).toLocaleString("es-ES")}
              </button>
            ))}
          </div>
          <div className="mt-2">
            <Stat label="Precio inicial" value="1 mEUR por token" />
            <Stat
              label={`Te quedarán`}
              value={`${fmt(tokenBalance !== undefined ? tokenBalance - amount : undefined)} ${symbol ?? "tokens"} · ${fmt(
                meurBalance !== undefined ? meurBalance - amount : undefined,
                2,
              )} mEUR`}
            />
            <Stat label="Aportante" value={address && <AddressLink address={address} />} />
            <Stat
              label="Ejemplo: compra por 100 mEUR"
              value={`${fmt(getAmountOut(parseEther("100"), amount, amount))} ${symbol ?? "tokens"}`}
            />
          </div>
          <p className="text-xs text-base-content/60">
            La proporción fija el precio inicial; el tamaño fija la profundidad. Las aportaciones quedan inmovilizadas
            hasta que el profesor cierre el mercado.
          </p>

          <div className="flex flex-col gap-2 mt-2">
            <ApproveStep
              index={1}
              symbol={symbol ?? "token"}
              amount={amount}
              spender={tokenApproval.spender}
              done={tokenApproval.isApproved}
              pending={tokenApproval.isPending}
              disabled={!ready}
              onApprove={tokenApproval.approve}
            />
            <ApproveStep
              index={2}
              symbol="mEUR"
              amount={amount}
              spender={meurApproval.spender}
              done={meurApproval.isApproved}
              pending={meurApproval.isPending}
              disabled={!ready}
              onApprove={meurApproval.approve}
            />
            <button
              className="btn btn-primary"
              disabled={!ready || !tokenApproval.isApproved || !meurApproval.isApproved || isMining}
              onClick={async () => {
                const hash = await writeContractAsync({ functionName: "createPool", args: [token, amount] });
                if (hash) setCreatedHash(hash);
              }}
            >
              {isMining ? <span className="loading loading-spinner loading-sm" /> : "3. Crear mercado"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Factory;
