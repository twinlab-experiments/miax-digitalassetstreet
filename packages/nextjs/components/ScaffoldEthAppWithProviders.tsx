"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { RainbowKitProvider, darkTheme, lightTheme } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppProgressBar as ProgressBar } from "next-nprogress-bar";
import { useTheme } from "next-themes";
import { Toaster } from "react-hot-toast";
import { WagmiProvider } from "wagmi";
import { Footer } from "~~/components/Footer";
import { Header } from "~~/components/Header";
import { BlockieAvatar } from "~~/components/scaffold-eth";
import { configureQueryClient, rpcMetrics, startRpcRefresh } from "~~/services/rpc";
import { wagmiConfig } from "~~/services/web3/wagmiConfig";

/** Acento latón de MIAX Digital Asset Street en el modal de la wallet. */
const rainbowAccent = { accentColor: "#f5b13d", accentColorForeground: "#1a1203", borderRadius: "small" } as const;

const ScaffoldEthApp = ({ children }: { children: React.ReactNode }) => {
  return (
    <>
      <div className={`flex flex-col min-h-screen `}>
        <Header />
        <main className="relative flex flex-col flex-1">{children}</main>
        <Footer />
      </div>
      <Toaster />
    </>
  );
};

export const queryClient = configureQueryClient(
  new QueryClient({
    defaultOptions: {
      queries: {
        // La vuelta a la pestaña la gestiona services/rpc, y los reintentos, el transporte.
        refetchOnWindowFocus: false,
        retry: false,
      },
    },
  }),
);

const RpcDebugPanel = rpcMetrics && dynamic(() => import("~~/components/RpcDebugPanel"), { ssr: false });

export const ScaffoldEthAppWithProviders = ({ children }: { children: React.ReactNode }) => {
  const { resolvedTheme } = useTheme();
  const isDarkMode = resolvedTheme === "dark";
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);
  useEffect(() => startRpcRefresh(queryClient), []);

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider
          avatar={BlockieAvatar}
          theme={mounted && !isDarkMode ? lightTheme(rainbowAccent) : darkTheme(rainbowAccent)}
        >
          <ProgressBar height="3px" color="#2299dd" />
          <ScaffoldEthApp>{children}</ScaffoldEthApp>
          {RpcDebugPanel && <RpcDebugPanel />}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
};
