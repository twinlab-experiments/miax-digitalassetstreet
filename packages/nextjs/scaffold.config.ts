import * as chains from "viem/chains";
import { RPC_REFRESH_CONFIG } from "~~/services/rpc/config";

export type BaseConfig = {
  targetNetworks: readonly chains.Chain[];
  pollingInterval: number;
  alchemyApiKey: string;
  rpcOverrides?: Record<number, string>;
  walletConnectProjectId: string;
  burnerWalletMode: "localNetworksOnly" | "allNetworks" | "disabled";
};

export type ScaffoldConfig = BaseConfig;

// Sin las claves públicas compartidas de Scaffold-ETH: se usan solo las del proyecto (.env / Vercel).
export const DEFAULT_ALCHEMY_API_KEY = "";

/**
 * Red del taller. Por defecto, la red local de Hardhat para desarrollo.
 * En el despliegue del taller: NEXT_PUBLIC_TARGET_NETWORK=sepolia
 */
// El tipo se fija a `hardhat` para que los tipos de contratos se deriven de las ABIs desplegadas en local
// (son las mismas en Sepolia). En tiempo de ejecución se usa la red elegida.
const TARGET_NETWORK = (
  process.env.NEXT_PUBLIC_TARGET_NETWORK === "sepolia" ? chains.sepolia : chains.hardhat
) as typeof chains.hardhat;

const scaffoldConfig = {
  // The networks on which your DApp is live
  targetNetworks: [TARGET_NETWORK],
  // The interval at which your front-end polls the RPC servers for new data (it has no effect if you only target the local network (default is 4000))
  // La dApp no sigue los bloques: solo se aplica mientras hay una transacción pendiente. El refresco de los datos se
  // configura en services/rpc/config.ts.
  pollingInterval: RPC_REFRESH_CONFIG.receiptPollingInterval,
  // This is ours Alchemy's default API key.
  // You can get your own at https://dashboard.alchemyapi.io
  // It's recommended to store it in an env variable:
  // .env.local for local testing, and in the Vercel/system env config for live apps.
  alchemyApiKey: process.env.NEXT_PUBLIC_ALCHEMY_API_KEY ?? DEFAULT_ALCHEMY_API_KEY,
  // If you want to use a different RPC for a specific network, you can add it here.
  // The key is the chain ID, and the value is the HTTP RPC URL
  rpcOverrides: {
    // Example:
    // [chains.mainnet.id]: "https://mainnet.rpc.buidlguidl.com",
  },
  // This is ours WalletConnect's default project ID.
  // You can get your own at https://cloud.walletconnect.com
  // It's recommended to store it in an env variable:
  // .env.local for local testing, and in the Vercel/system env config for live apps.
  walletConnectProjectId: process.env.NEXT_PUBLIC_WALLET_CONNECT_PROJECT_ID ?? "",
  // Configure Burner Wallet visibility:
  // - "localNetworksOnly": only show when all target networks are local (hardhat/anvil)
  // - "allNetworks": show on any configured target networks
  // - "disabled": completely disable
  burnerWalletMode: "disabled",
} as const satisfies ScaffoldConfig;

export default scaffoldConfig;
