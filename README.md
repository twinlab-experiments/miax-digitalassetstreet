# MIAX Digital Asset Street · Genesis Edition

> Where Blockchain Meets Wall Street — Build it. Mint it. Trade it.

dApp educativa de TwinLab para el **MIAX14 · Genesis Edition** (en la especificación, «DigitalAssetStreet Challenge»; ver `docs/roadmap.md` sobre el cambio de nombre),
en la red **Sepolia**. La primera edición del taller se impartió el 10 de diciembre de 2026 con la versión 1;
este repositorio contiene la **versión 2**, la que está publicada.

Cada pareja despliega su ERC-20, abre un mercado propio contra **MIAX Euro (mEUR)** y opera
en los mercados de sus compañeros con un AMM de producto constante sin comisión. Con sus tres
hitos (pool, compra y venta en un mercado ajeno), cada participante reclama el pase NFT *DigitalAssetStreet Genesis*,
reunido en la galería [`/pases`](https://miax.truecrimeando.com/pases) de la dApp y verificable en Blockscout, Etherscan y MetaMask.

### Cómo funciona la versión 2

- **Alta:** cada alumno obtiene ETH de prueba para el gas en el [faucet de Sepolia](https://sepolia-faucet.pk910.de/)
  (mínimo 0,05 SepETH) y reclama una vez 10.000 mEUR en Inicio.
- **Mercado abierto desde el despliegue:** no hay fase de lanzamiento; cada equipo crea su mercado en Factory
  cuando quiera (profundidad 1.000/1.000 o 2.000/2.000, precio inicial 1). El profesor puede pausar la sesión.
- **Cierre reversible:** el profesor cierra el mercado en Control Room (Closing Bell), se fija el bloque de corte
  de la ficha y cada emisor retira su liquidez en Portfolio. Al reabrir (Opening Bell), el emisor la repone a
  precio 1 y el pool conserva su historial; la ficha usa el último corte.
- **Pase NFT en cualquier momento:** con los tres hitos, o con una excepción que el alumno solicita en Inicio y el
  profesor concede o rechaza en Control Room. Los hitos del taller del 10/12 (mercado v1) siguen contando.

## Documentación

- [`docs/roadmap.md`](docs/roadmap.md): decisiones, alcance del MVP y versiones siguientes.
- [`docs/RPC_OPTIMIZATION.md`](docs/RPC_OPTIMIZATION.md): consumo RPC de la dApp, política de actualización, relevo entre proveedores, diagnóstico y qué hacer si se agota la cuota de Alchemy.
- [`docs/guion-clase.md`](docs/guion-clase.md): guion para impartir el taller con la versión 2, paso a paso, con cifras de referencia y las lecciones de la primera edición.
- [`docs/guia-ensayo.html`](docs/guia-ensayo.html): guía interactiva de ensayo de la versión 2 (20 pasos con dos wallets, incluidos la excepción del pase, el cierre y la reapertura); se abre en el navegador y guarda el avance.
- [`docs/MIAX DigitalAssetStreet · Ficha de entrega y manual del alumno.docx`](<docs/MIAX DigitalAssetStreet · Ficha de entrega y manual del alumno.docx>): manual paso a paso y ficha de entrega para evaluar (12 pasos puntuados sobre 10, sin cálculos: desde crear la wallet y recargar gas en el faucet hasta verificar las operaciones en Etherscan y MetaMask y mostrar el pase NFT).
- [`docs/`](docs/): especificación funcional de la dApp (v2.0, con lo pendiente al final) y guion docente del taller (120 minutos con tiempos y casos resueltos, adaptado a la versión 2).

## Despliegue en Sepolia (MIAX14 Genesis Edition)

| Contrato | Dirección |
|---|---|
| MIAXEuro (mEUR) | [`0x9eb38bee90df0435a1e58bcffb1b3234f2880453`](https://sepolia.etherscan.io/address/0x9eb38bee90df0435a1e58bcffb1b3234f2880453) |
| DigitalAssetStreetMarket v2 | [`0x8ce9f24cf93429b08e857d705a0f50730cb2ac6e`](https://sepolia.etherscan.io/address/0x8ce9f24cf93429b08e857d705a0f50730cb2ac6e) |
| DigitalAssetStreetPass (pase NFT) | [`0xc419fa7efb3a7f1717e3b105bf847bfebd9b8edc`](https://sepolia.etherscan.io/address/0xc419fa7efb3a7f1717e3b105bf847bfebd9b8edc) · [colección en Blockscout](https://eth-sepolia.blockscout.com/token/0xc419fa7efb3a7f1717e3b105bf847bfebd9b8edc) |
| DemoToken (DEMO) v2 | [`0xb89a972f8f535f235c345b27957025c0b0ed7cb5`](https://sepolia.etherscan.io/address/0xb89a972f8f535f235c345b27957025c0b0ed7cb5) |
| DigitalAssetStreetMarket v1 (taller 10/12, solo hitos) | [`0xe9147ce4724c44ae5669ad6e98f7959d35343879`](https://sepolia.etherscan.io/address/0xe9147ce4724c44ae5669ad6e98f7959d35343879) |

Owner (profesor): `0xd9F1350D286c7FA23648d68eb80811370AC68B9e`. Pools de demostración (token DEMO): #0 A 1.000/1.000, #1 B 5.000/5.000, #2 Shock 1.000/1.000.
Edición limpia desplegada el 10/12/2026 tras el ensayo; mercado v2 y pase desplegados el 12/12/2026 (mEUR conservado). `yarn deploy --network sepolia` reutiliza cada contrato mientras no cambien su código ni sus argumentos: una versión nueva del mercado se despliega sola y mEUR (con sus saldos) se conserva; otra `EDITION` despliega también un mEUR nuevo. Si se interrumpe, al relanzarlo continúa donde lo dejó.
**Pase NFT** (`DigitalAssetStreetPass`, colección *DigitalAssetStreet Genesis*): ERC-721 intransferible (ERC-5192) con metadatos en cadena y de colección (`contractURI`, ERC-7572). Se reclama en Inicio en cualquier momento con los tres hitos (pool, compra y venta en un mercado ajeno) sumados entre los mercados registrados (v1 del taller y el actual), o con una excepción: el alumno la solicita en Inicio y el profesor la concede o rechaza en Control Room. Galería pública de la colección en `/pases` (ficha y enlace para compartir en `/pases?id=<id>`); se comprueba en cadena con imagen y atributos en `https://eth-sepolia.blockscout.com/token/<pase>/instance/<id>`, en Etherscan y en MetaMask (Importar NFT). OpenSea no muestra Sepolia: retiró el soporte de testnets en julio de 2025. La imagen se sirve desde `packages/nextjs/public/nft/`.
**dApp publicada:** https://miax.truecrimeando.com (Vercel, despliegue automático desde `main`).
> Usar siempre un dominio propio: en subdominios de servicios gratuitos (`*.vercel.app`, `*.github.io`, túneles) MetaMask muestra una alerta de phishing al conectar.
Para usar la dApp contra Sepolia en local: `NEXT_PUBLIC_TARGET_NETWORK=sepolia` en `packages/nextjs/.env.local`.

## Estructura

Basado en [Scaffold-ETH 2](https://scaffoldeth.io/) (ver [`README.se2.md`](README.se2.md)).

```
packages/hardhat/   Contratos Solidity, tests y despliegue (Hardhat 3 + hardhat-deploy)
packages/nextjs/    dApp (Next.js, wagmi/viem, RainbowKit)
docs/               Especificación, guion, guía de ensayo, ficha del alumno y hoja de ruta
.claude/ .agents/   Skills para agentes (Alchemy, Scaffold-ETH: SIWE, ERC-721, Ponder...)
```

## Puesta en marcha

Requisitos: Node ≥ 22.13 y Yarn (incluido en `.yarn/releases`, usar `corepack enable` o `node .yarn/releases/yarn-*.cjs`).

```bash
yarn install
yarn chain      # nodo local (terminal 1)
yarn deploy     # despliega contratos en local (terminal 2)
yarn start      # dApp en http://localhost:3000 (terminal 3)
yarn test       # tests de la dApp (acceso RPC) y de los contratos
```

Variables de entorno (no se suben al repositorio):

| Fichero | Variable | Uso |
|---|---|---|
| `packages/hardhat/.env` | `ALCHEMY_API_KEY`, `ETHERSCAN_API_KEY` | Despliegue y verificación en Sepolia |
| `packages/nextjs/.env.local` | `NEXT_PUBLIC_ALCHEMY_API_KEY` | RPC de reserva de la dApp. Es pública: restringir dominios en el dashboard de Alchemy |
| `packages/nextjs/.env.local` | `NEXT_PUBLIC_RPC_DEBUG` | `true` muestra el panel de diagnóstico del consumo RPC |

Para obtener la clave de Alchemy desde terminal: `npm i -g @alchemy/cli`, `alchemy auth login` y `alchemy apps select`.

## Aviso

Todos los saldos son ficticios. mEUR es un token de prueba sin convertibilidad y solo se usa en Sepolia.
El pase NFT es un recuerdo del laboratorio, sin valor de acreditación académica oficial.
