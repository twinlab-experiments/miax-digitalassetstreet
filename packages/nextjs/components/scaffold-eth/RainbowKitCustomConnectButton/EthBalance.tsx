import { useState } from "react";
import { useFetchNativeCurrencyPrice } from "@scaffold-ui/hooks";
import { Address, formatEther } from "viem";
import { useBalance } from "wagmi";
import { useTargetNetwork } from "~~/hooks/scaffold-eth/useTargetNetwork";
import type { AllowedChainIds } from "~~/utils/scaffold-eth";

/**
 * Saldo de ETH de la cabecera; al pulsarlo alterna con su valor en dólares.
 * Sustituye a `Balance` de @scaffold-ui/components, que releía el saldo en cada bloque y consultaba el precio en
 * Ethereum Mainnet al cargar cada página.
 */
export const EthBalance = ({ address }: { address: Address }) => {
  const { targetNetwork } = useTargetNetwork();
  const { data: balance } = useBalance({ address, chainId: targetNetwork.id as AllowedChainIds });
  const [inUsd, setInUsd] = useState(false);

  if (!balance) return <div className="h-4 w-20 rounded-sm bg-base-300 animate-pulse" />;
  const eth = Number(formatEther(balance.value));
  return (
    <button
      type="button"
      className="flex items-center cursor-pointer text-[0.8em]"
      title="Toggle balance display mode"
      onClick={() => setInUsd(v => !v)}
    >
      {inUsd ? (
        <UsdValue eth={eth} />
      ) : (
        <>
          <span>{eth.toFixed(4)}</span>
          <span className="text-xs font-bold ml-1">{targetNetwork.nativeCurrency.symbol}</span>
        </>
      )}
    </button>
  );
};

/** Se monta solo al pedir el valor en dólares: así el precio no se consulta si nadie lo mira. */
const UsdValue = ({ eth }: { eth: number }) => {
  const { price, isLoading } = useFetchNativeCurrencyPrice();
  return (
    <>
      <span className="text-xs font-bold mr-1">$</span>
      <span>{isLoading || !price ? "…" : (eth * price).toFixed(2)}</span>
    </>
  );
};
