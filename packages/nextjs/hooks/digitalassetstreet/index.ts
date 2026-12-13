"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { type Abi, type Address, erc20Abi } from "viem";
import { useAccount, useReadContract, useReadContracts, useWriteContract } from "wagmi";
import {
  useDeployedContractInfo,
  useScaffoldReadContract,
  useTargetNetwork,
  useTransactor,
} from "~~/hooks/scaffold-eth";
import {
  type RefreshGroup,
  keepLastGoodReads,
  readPolicy,
  refreshAfterTransaction,
  refreshPolicy,
} from "~~/services/rpc";
import { PHASE, spotPrice } from "~~/utils/digitalassetstreet";
import type { AllowedChainIds } from "~~/utils/scaffold-eth";

/** Red del taller para las lecturas directas de wagmi, que si no irían a la red en la que esté la wallet. */
const useTargetChainId = () => useTargetNetwork().targetNetwork.id as AllowedChainIds;

type GroupedRead = { address?: Address; abi?: Abi; functionName: string; args?: readonly unknown[] };

/** Varias lecturas de contratos en una sola petición, con la política de actualización de su grupo. */
export const useGroupedReads = (contracts: readonly GroupedRead[], group: RefreshGroup) => {
  const chainId = useTargetChainId();
  const { data, isLoading } = useReadContracts({
    contracts: contracts.map(c => ({ ...c, chainId })),
    query: {
      ...refreshPolicy(group),
      enabled: contracts.length > 0 && contracts.every(c => c.address),
      structuralSharing: keepLastGoodReads,
    },
  });
  return {
    data: data as { result?: unknown; status: "success" | "failure"; error?: Error }[] | undefined,
    isLoading,
  };
};

export type Pool = {
  id: number;
  token: Address;
  creator: Address;
  demo: boolean;
  withdrawn: boolean;
  reserveToken: bigint;
  reserveMEUR: bigint;
  initialToken: bigint;
  initialMEUR: bigint;
  volumeMEUR: bigint;
  swapCount: bigint;
  createdAtBlock: bigint;
  uniqueBuyers: bigint;
  name: string;
  symbol: string;
  spot: bigint;
};

/** Estado global de la sesión: fase, pausa, owner (profesor) y bloque de corte. */
export const useMarketState = () => {
  const { address } = useAccount();
  const { data: phase } = useScaffoldReadContract({ contractName: "DigitalAssetStreetMarket", functionName: "phase" });
  const { data: paused } = useScaffoldReadContract({
    contractName: "DigitalAssetStreetMarket",
    functionName: "paused",
  });
  const { data: owner } = useScaffoldReadContract({ contractName: "DigitalAssetStreetMarket", functionName: "owner" });
  const { data: cutoffBlock } = useScaffoldReadContract({
    contractName: "DigitalAssetStreetMarket",
    functionName: "cutoffBlock",
  });
  const isTeacher = !!address && !!owner && address.toLowerCase() === owner.toLowerCase();
  return {
    phase: phase === undefined ? undefined : Number(phase),
    paused: !!paused,
    owner,
    cutoffBlock,
    isTeacher,
    isOpen: phase !== undefined && Number(phase) === PHASE.Open && !paused,
  };
};

/** Todos los pools del mercado con nombre y símbolo de su token. */
export const usePools = () => {
  const { data: raw, refetch } = useScaffoldReadContract({
    contractName: "DigitalAssetStreetMarket",
    functionName: "getPools",
  });

  const tokens = useMemo(() => [...new Set((raw ?? []).map(p => p.token))], [raw]);
  const { data: meta } = useGroupedReads(
    tokens.flatMap(t => [
      { address: t, abi: erc20Abi, functionName: "name" },
      { address: t, abi: erc20Abi, functionName: "symbol" },
    ]),
    "static",
  );

  const pools: Pool[] = useMemo(
    () =>
      (raw ?? []).map((p, id) => {
        const i = tokens.indexOf(p.token);
        return {
          ...p,
          id,
          name: (meta?.[2 * i]?.result as string | undefined) ?? "…",
          symbol: (meta?.[2 * i + 1]?.result as string | undefined) ?? "…",
          spot: spotPrice(p.reserveToken, p.reserveMEUR),
        };
      }),
    [raw, meta, tokens],
  );

  return { pools, isLoading: raw === undefined, refetch };
};

/** Saldo ERC-20 de la wallet conectada (se refresca tras cada operación). */
export const useTokenBalance = (token?: Address) => {
  const { address } = useAccount();
  const chainId = useTargetChainId();
  const { data, refetch } = useReadContract({
    chainId,
    address: token,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!token && !!address, ...readPolicy("balanceOf") },
  });
  return { balance: data, refetch };
};

/**
 * Autorización de un ERC-20 al contrato del mercado.
 * La dApp solicita el importe exacto (no autorizaciones ilimitadas) para que el alumno lea qué autoriza.
 */
export const useApproval = (token: Address | undefined, amount: bigint) => {
  const { address } = useAccount();
  const chainId = useTargetChainId();
  const queryClient = useQueryClient();
  const { data: market } = useDeployedContractInfo({ contractName: "DigitalAssetStreetMarket" });
  const spender = market?.address;
  const { data: allowance } = useReadContract({
    chainId,
    address: token,
    abi: erc20Abi,
    functionName: "allowance",
    args: address && spender ? [address, spender] : undefined,
    query: { enabled: !!token && !!address && !!spender, ...readPolicy("allowance") },
  });
  const { writeContractAsync, isPending } = useWriteContract();
  const transactor = useTransactor();

  const approve = useCallback(async () => {
    if (!token || !spender) return;
    const hash = await transactor(
      () => writeContractAsync({ address: token, abi: erc20Abi, functionName: "approve", args: [spender, amount] }),
      { successMessage: "Autorización confirmada. Falta el paso 2: ejecutar la orden." },
    );
    if (hash) refreshAfterTransaction(queryClient, "ERC20.approve");
  }, [token, spender, amount, transactor, writeContractAsync, queryClient]);

  return {
    spender,
    allowance,
    isApproved: allowance !== undefined && amount > 0n && allowance >= amount,
    approve,
    isPending,
  };
};

/** Recibo de una operación, guardado en el navegador para que el historial sobreviva a una recarga. */
export type SwapRecord = {
  hash: `0x${string}`;
  poolId: number;
  symbol: string;
  isBuy: boolean;
  amountIn: string; // wei
  quotedOut: string; // wei
  minOut: string; // wei
  actualOut: string; // wei
  gasCostWei: string;
  blockNumber: string;
  timestamp: number;
};

export const useSwapHistory = () => {
  const { address } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const key = address ? `digitalassetstreet:history:${targetNetwork.id}:${address.toLowerCase()}` : undefined;
  const [records, setRecords] = useState<SwapRecord[]>([]);

  useEffect(() => {
    if (!key) return setRecords([]);
    try {
      setRecords(JSON.parse(localStorage.getItem(key) ?? "[]"));
    } catch {
      setRecords([]);
    }
  }, [key]);

  const add = useCallback(
    (r: SwapRecord) => {
      if (!key) return;
      setRecords(prev => {
        const next = [r, ...prev.filter(p => p.hash !== r.hash)].slice(0, 50);
        try {
          localStorage.setItem(key, JSON.stringify(next));
        } catch {
          /* almacenamiento no disponible */
        }
        return next;
      });
    },
    [key],
  );

  return { records, add };
};
