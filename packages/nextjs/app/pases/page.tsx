"use client";

import { Suspense, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { NextPage } from "next";
import { useAccount } from "wagmi";
import { AddressLink, CopyButton, Page, PageTitle, Panel, Stat } from "~~/components/digitalassetstreet";
import { BLOCKSCOUT, type PassMetadata, decodeTokenURI } from "~~/components/digitalassetstreet/Pass";
import { useGroupedReads } from "~~/hooks/digitalassetstreet";
import { useDeployedContractInfo, useScaffoldReadContract, useTargetNetwork } from "~~/hooks/scaffold-eth";
import { EDITION_LABEL, shortAddr } from "~~/utils/digitalassetstreet";

type PassItem = { id: bigint; owner?: string; meta?: PassMetadata };

const Gallery: NextPage = () => (
  <Page>
    <PageTitle
      kicker="Genesis Ceremony"
      title="Galería de pases"
      subtitle={`Colección DigitalAssetStreet Genesis · ${EDITION_LABEL}. Cada pase conmemora la participación en el laboratorio y queda vinculado a la wallet que lo reclamó.`}
    />
    <Suspense fallback={<span className="loading loading-spinner" />}>
      <GalleryContent />
    </Suspense>
  </Page>
);

/** Lee todos los pases emitidos: identificador, titular y metadatos en cadena. */
const usePasses = () => {
  const { data: pass, isLoading } = useDeployedContractInfo({ contractName: "DigitalAssetStreetPass" });
  const { data: total } = useScaffoldReadContract({
    contractName: "DigitalAssetStreetPass",
    functionName: "totalMinted",
    query: { enabled: !!pass },
  });
  const ids = useMemo(() => Array.from({ length: Number(total ?? 0n) }, (_, i) => BigInt(i + 1)), [total]);
  // Intransferibles y con los metadatos en cadena: una vez emitidos no cambian.
  const { data } = useGroupedReads(
    ids.flatMap(id => [
      { ...pass, functionName: "ownerOf", args: [id] },
      { ...pass, functionName: "tokenURI", args: [id] },
    ]),
    "static",
  );
  const items: PassItem[] = ids.map((id, i) => ({
    id,
    owner: data?.[2 * i]?.result as string | undefined,
    meta: decodeTokenURI(data?.[2 * i + 1]?.result as string | undefined),
  }));
  return { pass, isLoading, total, items };
};

const GalleryContent = () => {
  const params = useSearchParams();
  const { address } = useAccount();
  const { pass, isLoading, total, items } = usePasses();

  if (isLoading) return <span className="loading loading-spinner" />;
  if (!pass) return <div className="alert alert-info">El pase NFT no está desplegado en esta red.</div>;

  const selected = params.get("id");
  if (selected) {
    const item = items.find(i => i.id.toString() === selected);
    if (total !== undefined && !item)
      return (
        <div className="alert alert-warning">
          El pase #{selected} no existe todavía.{" "}
          <Link className="link" href="/pases">
            Volver a la galería
          </Link>
        </div>
      );
    return item ? <PassDetail item={item} contract={pass.address} mine={isMine(item, address)} /> : null;
  }

  const mine = items.find(i => isMine(i, address));
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="num text-sm text-base-content/60">
          {total === undefined ? "…" : `${total.toString()} ${total === 1n ? "pase emitido" : "pases emitidos"}`}
        </span>
        {mine ? (
          <Link className="btn btn-sm btn-primary" href={`/pases?id=${mine.id}`}>
            Ver mi pase #{mine.id.toString()}
          </Link>
        ) : (
          <Link className="btn btn-sm btn-outline" href="/">
            ¿Aún no tienes el tuyo? Reclámalo en Inicio
          </Link>
        )}
      </div>
      {items.length === 0 ? (
        <p className="text-base-content/60 m-0">Todavía no se ha reclamado ningún pase.</p>
      ) : (
        <div className="grid gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
          {items.map(i => (
            <PassCard key={i.id.toString()} item={i} mine={isMine(i, address)} />
          ))}
        </div>
      )}
    </div>
  );
};

const isMine = (item: PassItem, address?: string) =>
  !!address && !!item.owner && item.owner.toLowerCase() === address.toLowerCase();

const PassImage = ({ meta }: { meta?: PassMetadata }) =>
  meta?.image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={meta.image} alt={meta.name} className="w-full aspect-square object-cover rounded-box" />
  ) : (
    <div className="skeleton w-full aspect-square rounded-box" />
  );

const PassCard = ({ item, mine }: { item: PassItem; mine: boolean }) => (
  <Link
    href={`/pases?id=${item.id}`}
    className={`bs-panel p-3 flex flex-col gap-2 transition hover:border-primary ${mine ? "border-primary" : ""}`}
  >
    <PassImage meta={item.meta} />
    <div className="flex items-center justify-between gap-2">
      <span className="font-display font-bold num">#{item.id.toString()}</span>
      {mine && <span className="badge badge-primary badge-sm">Tu pase</span>}
    </div>
    <span className="num text-xs text-base-content/60">{item.owner ? shortAddr(item.owner) : "…"}</span>
  </Link>
);

const PassDetail = ({ item, contract, mine }: { item: PassItem; contract: string; mine: boolean }) => {
  const { targetNetwork } = useTargetNetwork();
  const explorer = targetNetwork.blockExplorers?.default?.url;
  const blockscout = BLOCKSCOUT[targetNetwork.id];
  const shareUrl = typeof window !== "undefined" ? `${window.location.origin}/pases?id=${item.id}` : "";
  return (
    <div className="flex flex-col gap-4">
      <Link className="link text-sm self-start" href="/pases">
        ← Toda la colección
      </Link>
      <div className="grid gap-6 md:grid-cols-[minmax(0,420px)_1fr] items-start">
        <PassImage meta={item.meta} />
        <Panel title={mine ? "Tu pase" : "Pase"}>
          <h2 className="font-display text-2xl font-bold mt-0 mb-3">{item.meta?.name ?? "…"}</h2>
          <Stat label="Identificador (ID)" value={<span className="num">{item.id.toString()}</span>} />
          <Stat label="Titular" value={item.owner ? <AddressLink address={item.owner} /> : "…"} />
          <Stat label="Contrato" value={<AddressLink address={contract} />} />
          {item.meta?.attributes
            .filter(a => a.trait_type !== "Identificador")
            .map(a => (
              <Stat key={a.trait_type} label={a.trait_type} value={a.value} />
            ))}
          <div className="flex flex-wrap gap-2 mt-4">
            <CopyButton text={shareUrl} label="Copiar enlace" className="btn btn-sm btn-primary" />
            {blockscout && (
              <a
                className="btn btn-sm btn-outline"
                href={`${blockscout}/token/${contract}/instance/${item.id}`}
                target="_blank"
                rel="noreferrer"
              >
                Ver en Blockscout
              </a>
            )}
            {explorer && (
              <a
                className="btn btn-sm btn-outline"
                href={`${explorer}/nft/${contract}/${item.id}`}
                target="_blank"
                rel="noreferrer"
              >
                Ver en Etherscan
              </a>
            )}
          </div>
          <p className="text-xs text-base-content/60 mt-3 mb-0">
            Intransferible (ERC-5192). Los metadatos están guardados en el propio contrato: Blockscout y Etherscan los
            leen de la cadena.
          </p>
        </Panel>
      </div>
    </div>
  );
};

export default Gallery;
