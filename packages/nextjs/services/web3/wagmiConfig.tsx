import { wagmiConnectors } from "./wagmiConnectors";
import { Chain, createClient } from "viem";
import { hardhat, mainnet, sepolia } from "viem/chains";
import { createConfig } from "wagmi";
import scaffoldConfig, { ScaffoldConfig } from "~~/scaffold.config";
import { RPC_REFRESH_CONFIG, resilientTransport, rpcMetrics } from "~~/services/rpc";
import { getAlchemyHttpUrl } from "~~/utils/scaffold-eth";

const { targetNetworks } = scaffoldConfig;

// We always want to have mainnet enabled (ENS resolution, ETH price, etc). But only once.
export const enabledChains = targetNetworks.find((network: Chain) => network.id === 1)
  ? targetNetworks
  : ([...targetNetworks, mainnet] as const);

// RPC públicos, por orden de preferencia. Van antes que Alchemy porque su plan gratuito tiene un tope mensual:
// al agotarse (2026-12-13) la dApp entera dejó de leer los contratos.
const PUBLIC_RPCS: Record<number, string[]> = {
  [mainnet.id]: ["https://mainnet.rpc.buidlguidl.com"],
  [sepolia.id]: [
    "https://ethereum-sepolia-rpc.publicnode.com",
    "https://sepolia.drpc.org",
    "https://rpc.sepolia.ethpandaops.io",
  ],
};

export const wagmiConfig = createConfig({
  chains: enabledChains,
  connectors: wagmiConnectors(),
  ssr: true,
  client: ({ chain }) => {
    const urls = [
      (scaffoldConfig.rpcOverrides as ScaffoldConfig["rpcOverrides"])?.[chain.id],
      ...(PUBLIC_RPCS[chain.id] ?? []),
      getAlchemyHttpUrl(chain.id),
    ].filter((url): url is string => !!url);
    // El último recurso (`undefined`) es el RPC por defecto de la red.
    const transport = resilientTransport([...urls, undefined], {
      config: RPC_REFRESH_CONFIG,
      onAttempt: rpcMetrics?.record,
    });
    // En una constante aparte: devuelto directamente, TypeScript infiere `never` para el transporte.
    const client = createClient({
      chain,
      transport,
      // Agrupa las lecturas simultáneas en una sola petición (Multicall3; en la red local se leen una a una).
      batch: { multicall: { batchSize: RPC_REFRESH_CONFIG.multicallBatchSize } },
      ...(chain.id !== (hardhat as Chain).id ? { pollingInterval: scaffoldConfig.pollingInterval } : {}),
    });
    return client;
  },
});
