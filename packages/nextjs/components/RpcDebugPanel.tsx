"use client";

import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { getActivity, rpcMetrics } from "~~/services/rpc";
import { FREE_MONTHLY_CU } from "~~/services/rpc/metrics";

const number = (n: number) => n.toLocaleString("es-ES", { maximumFractionDigits: 1 });

/** Panel del modo diagnóstico (NEXT_PUBLIC_RPC_DEBUG=true). Lee contadores en memoria: no hace peticiones. */
const RpcDebugPanel = () => {
  const { isConnected } = useAccount();
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  if (!rpcMetrics) return null;

  const m = rpcMetrics.snapshot();
  const perMinute = m.sessionSeconds ? (m.http * 60) / m.sessionSeconds : 0;
  const rows: [string, string][] = [
    ["Sesión", `${Math.floor(m.sessionSeconds / 60)} min ${m.sessionSeconds % 60} s`],
    ["Estado", `${getActivity().state.toUpperCase()}${isConnected ? "" : " · DISCONNECTED"}`],
    ["Peticiones HTTP", number(m.http)],
    ["Por minuto (media / último)", `${number(perMinute)} / ${m.lastMinute}`],
    ["Lecturas lógicas", number(m.logical)],
    ["Agrupadas en Multicall3", number(m.grouped)],
    ["Errores", number(m.errors)],
    ["Reintentos / relevos", `${m.retries} / ${m.fallbacks}`],
    ["Latencia media", `${m.averageMs} ms`],
    ["CU estimadas", number(m.cu)],
    ["De ellas, en Alchemy", number(m.alchemyCu)],
    ["% de la cuota gratuita", `${((m.cu * 100) / FREE_MONTHLY_CU).toFixed(4)} %`],
    ["Coste si todo fuera Alchemy", `${m.estimatedUsd.toFixed(5)} $`],
  ];
  const breakdowns: [string, Record<string, number>][] = [
    ["Por método", m.byMethod],
    ["Por proveedor", m.byProvider],
    ["Por tipo de error", m.byError],
  ];

  return (
    <details className="fixed bottom-3 left-3 z-50 w-80 bs-panel p-3 text-xs shadow-xl" open>
      <summary className="cursor-pointer font-semibold">Diagnóstico RPC</summary>
      <div className="max-h-[60vh] overflow-y-auto mt-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3">
            <span className="text-base-content/60">{label}</span>
            <span className="num">{value}</span>
          </div>
        ))}
        {breakdowns
          .filter(([, values]) => Object.keys(values).length > 0)
          .map(([title, values]) => (
            <div key={title} className="mt-2">
              <div className="font-semibold">{title}</div>
              {Object.entries(values)
                .sort(([, a], [, b]) => b - a)
                .map(([key, value]) => (
                  <div key={key} className="flex justify-between gap-3">
                    <span className="text-base-content/60 truncate">{key}</span>
                    <span className="num">{value}</span>
                  </div>
                ))}
            </div>
          ))}
        <p className="text-base-content/60 mt-2 mb-0">
          Estimación propia con la tarifa publicada. El consumo facturado es el del panel de Alchemy. No incluye las
          peticiones de la wallet, que usa su propio RPC.
        </p>
        <button className="btn btn-xs mt-2" onClick={rpcMetrics.reset}>
          Reiniciar
        </button>
      </div>
    </details>
  );
};

export default RpcDebugPanel;
