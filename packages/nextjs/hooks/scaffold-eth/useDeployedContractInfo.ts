import { useQuery } from "@tanstack/react-query";
import { hardhat } from "viem/chains";
import { usePublicClient } from "wagmi";
import { useSelectedNetwork } from "~~/hooks/scaffold-eth";
import { Contract, ContractName, UseDeployedContractConfig, contracts } from "~~/utils/scaffold-eth/contract";

type DeployedContractData<TContractName extends ContractName> = {
  data: Contract<TContractName> | undefined;
  isLoading: boolean;
};

/**
 * Gets the matching contract info for the provided contract name from the contracts present in deployedContracts.ts
 * and externalContracts.ts corresponding to targetNetworks configured in scaffold.config.ts
 *
 * Solo la red local se comprueba con `eth_getCode`: al reiniciarla, el fichero puede apuntar a contratos que ya no
 * existen. En las redes públicas un contrato desplegado no desaparece, y la comprobación costaba una petición por
 * cada componente que usa este hook.
 */
export function useDeployedContractInfo<TContractName extends ContractName>({
  contractName,
  chainId,
}: UseDeployedContractConfig<TContractName>): DeployedContractData<TContractName> {
  const selectedNetwork = useSelectedNetwork(chainId);
  const deployedContract = contracts?.[selectedNetwork.id]?.[contractName as ContractName] as Contract<TContractName>;
  const publicClient = usePublicClient({ chainId: selectedNetwork.id });
  const isLocal = selectedNetwork.id === hardhat.id;

  const { data: isDeployed, isPending } = useQuery({
    queryKey: ["deployedCode", selectedNetwork.id, deployedContract?.address],
    queryFn: async () => {
      const code = await publicClient!.getCode({ address: deployedContract.address });
      return !!code && code !== "0x";
    },
    enabled: isLocal && !!deployedContract && !!publicClient,
    staleTime: query => (query.state.data ? Infinity : 0),
  });

  if (!deployedContract || !isLocal) return { data: deployedContract, isLoading: false };
  return { data: isDeployed ? deployedContract : undefined, isLoading: isPending };
}
