# MIAX DigitalAssetStreet · Hoja de ruta por versiones

Documento vivo. Parte de la *Especificación funcional v1.1* (hoy v2.0) y del *Guion docente del 10/12/2026*
(ambos en esta carpeta) y los reordena en versiones entregables, empezando por un MVP con el
alcance mínimo para poder impartir el taller.

**Estado (2026-12-12):** la **versión 1** (MVP v0.1 más parte de v0.2 y v0.3) se usó en el taller del
10/12/2026. La **versión 2** es la publicada en <https://miax.truecrimeando.com>; lo que cambia está en
[v2 · Versión actual](#v2--versión-actual-hecho-2026-12-11-y-12). Las versiones v0.2 a v0.4 siguen
como lista de pendientes.

## Decisiones tomadas

| Fecha | Decisión |
|---|---|
| 2026-12-06 | Pila: **Scaffold-ETH 2 + Hardhat 3** (Next.js, wagmi/viem, RainbowKit). |
| 2026-12-06 | Infraestructura RPC: **Alchemy** (Sepolia). |
| 2026-12-07 | **Se descarta el segundo proveedor de lectura** (spec §4, "Incidencias y recuperación"). Si Alchemy falla se muestra el último bloque leído y se deshabilitan las órdenes. |
| 2026-12-07 | Desarrollo incremental: MVP mínimo para el taller y versiones posteriores. |
| 2026-12-07 | **Sin lectura de eventos en el frontend**: el plan gratuito de Alchemy limita `eth_getLogs` a rangos de 10 bloques en Ethereum. Últimas operaciones, posiciones (coste/recuperado), compradores únicos y lista de participantes se guardan en el estado de los contratos y se leen con vistas. Un indexador (Ponder) queda para v0.4. |
| 2026-12-07 | **Nombre del proyecto: «DigitalAssetStreet»** (visible: «MIAX Digital Asset Street»), en código, contratos, documentos, repositorio (`miax-digitalassetstreet`) y dominio (`miax-digitalassetstreet.vercel.app`). El nombre anterior coincidía con una marca cripto existente y MetaMask mostraba una alerta de phishing al conectar. Requiere redesplegar los contratos en Sepolia. |
| 2026-12-07 | **Dominio propio obligatorio.** MetaMask (Blockaid) marcaba como phishing la dApp en cualquier subdominio gratuito (vercel.app, github.io, trycloudflare), con cualquier código; en `miax.truecrimeando.com` (subdominio de un dominio propio) conecta sin alerta. Para el taller: dominio propio definitivo. Se retiró además de producción el código de Scaffold-ETH innecesario (burner wallet, /debug, claves compartidas). |
| 2026-12-10 | **Taller impartido** según el [guion de la clase](guion-clase.md), ensayado antes con la [guía de ensayo](guia-ensayo.html). Práctica: el profesor despliega su token en Remix en directo, gas bajo demanda enviado a mano, Swap en dos pasos explícitos y ficha de cierre (`/cierre`) con el profesor fuera del ranking. |
| 2026-12-11 | Cierre de la experiencia: ficha de entrega como **plantilla Word** con la rúbrica del guion; **pase NFT** reclamable con el mercado cerrado y los tres hitos en cadena (pool, compra y venta), con excepciones docentes (la versión 2 quitó la espera al cierre). Edición en los metadatos: «MIAX14 Genesis Edition». Sin backend ni voucher EIP-712 por ahora. |
| 2026-12-11 | **Versión 2** (antes de desplegar el pase): sin fase Token Launch (los equipos crean su mercado en cualquier momento con el mercado abierto); cierre **reversible** y global del profesor (cerrar → cada emisor retira su liquidez → reabrir; quien retiró vuelve a aportar a su mismo pool); el pase NFT se reclama **en cualquier momento** con los tres hitos o una excepción que el alumno **solicita** en cadena (sin texto) y el profesor concede o rechaza; colección en **OpenSea testnets** con `contractURI` (ERC-7572; OpenSea se descartó el 2026-12-12, ver abajo). El mercado v1 del taller no se migra ni se muestra en la dApp: solo **cuentan sus hitos** para el pase (el pase admite varios mercados) y su liquidez queda en el v1. La reclamación se hace en la dApp: OpenSea solo muestra el pase (sus *drops* requieren contratos propios de OpenSea). |
| 2026-12-12 | **OpenSea descartado en Sepolia**: retiró las testnets en julio de 2025 (OS2). Se quita el botón «Ver en OpenSea»; el pase se ve en la **galería propia `/pases`** de la dApp (sin dependencias externas) y se verifica en **Blockscout** (descifra los metadatos en cadena: imagen y atributos), Etherscan y MetaMask. `contractURI` se mantiene (estándar ERC-7572, inocuo). Verlo en OpenSea exigiría emitir en una red principal (p. ej. Base) con coste real. |
| 2026-12-12 | **Gas desde el faucet**: cada alumno obtiene su ETH de prueba en el faucet PoW de Sepolia (`sepolia-faucet.pk910.de`, mínimo 0,05 SepETH, minado de varios minutos), en lugar del envío a mano del profesor por el chat. El profesor queda como reserva si el faucet falla. Con el gas de Sepolia actual, 0,05 cubre de sobra las 10-12 transacciones del laboratorio. |
| 2026-12-12 | **Ficha del alumno simplificada**: sin los bloques de cálculos ni de impacto y deslizamiento. Quedan 12 pasos sobre 10 en cuatro bloques (preparación 4, operar y observar el precio 2, verificar en la cadena 2, pase NFT y conclusión 2), con pasos nuevos de observación del precio, verificación en Etherscan y MetaMask y galería del pase. |
| 2026-12-12 | **Documentación docente adaptada a la v2**: guía de ensayo (20 pasos, con excepción del pase, cierre y reapertura), guion de clase (con las lecciones de la primera edición) y README. La **especificación funcional pasa a v2.0**: describe la versión 2 y conserva al final, como pendiente, lo no construido de la v1.1 (SIWE, equipos en cadena, voucher EIP-712, informe y reto). El **guion docente** en Word (120 minutos) también se adapta a la v2: entrada sin código ni alias, gas del faucet, Factory sin fase de lanzamiento, Opening Bell como señal de la clase, Closing Bell con retirada, ceremonia del pase con excepción y galería, nueva rúbrica y reapertura opcional. |
| 2026-12-13 | **RPC públicos primero, Alchemy de reserva** (revisa la decisión del 2026-12-07 de no tener segundo proveedor). El plan gratuito de Alchemy agotó su cuota mensual y la dApp dejó de leer los contratos, que seguían funcionando. La dApp usa ahora publicnode, dRPC y ethpandaops con relevo automático, agrupa las lecturas con Multicall3 y sondea cada 6 s en lugar de cada 3 s. |
| 2026-12-13 | **Fin del sondeo por bloque**: un planificador único actualiza los datos de mercado cada 20 s (120 s sin interacción, nada con la pestaña oculta) y los personales tras cada operación. Las peticiones bajan un 80-90 % en uso y más del 96 % en inactividad; a cambio, los cambios ajenos tardan hasta 20 s en verse. Cortacircuitos por proveedor. Detalle y mediciones en [`RPC_OPTIMIZATION.md`](RPC_OPTIMIZATION.md). |
| — | Wallets normales (EOA, MetaMask) con ETH de Sepolia, como piden los documentos. El patrocinio de gas queda como posible contingencia, fuera del MVP. |

## Principio de diseño

Los **hitos del Passport se registran en el estado de los contratos** desde el MVP
(pool creado, compra y venta en mercado ajeno, asignación única de mEUR). Así las evidencias quedan
en cadena aunque el pase NFT, el backend o el indexador lleguen en versiones posteriores: la
especificación permite reclamar el NFT después de clase.

---

## v2 · Versión actual (hecho, 2026-12-11 y 12)

Desplegada en Sepolia el 2026-12-12; las direcciones están en el README. Se conservó el mEUR de la
versión 1, con sus saldos y reclamaciones.

**Contratos**
- `DigitalAssetStreetMarket` v2: fases `Open` y `Closed`, más la pausa. No hay `Launch`: el mercado nace abierto.
  - `createPool` en cualquier momento con el mercado abierto y sin pausa.
  - `closeMarket()` fija el bloque de corte y cuenta los cierres (`closeCount`). `reopenMarket()` vuelve a abrir.
  - `withdrawLiquidity` con el mercado cerrado. Tras reabrir, `addLiquidity` deja al creador reponer su pool retirado (1.000/1.000 o 2.000/2.000) y conserva sus estadísticas. Un pool retirado no se puede operar (`PoolWithdrawn`).
- `DigitalAssetStreetPass` v2: suma los hitos de varios mercados (v1 del taller y v2; `addMarket` para añadir otros). Se reclama en cualquier momento.
  - `requestException()` del alumno, sin texto; `setExceptions` y `rejectRequests` del profesor.
  - `status()` devuelve los hitos, la excepción, la solicitud, el ID y si se puede reclamar.
  - Metadatos de colección con `contractURI` (ERC-7572).
- Tests: 40, entre ellos el ciclo cerrar → retirar → reabrir → reponer y el pase con dos mercados y solicitudes de excepción.

**dApp**
- Factory sin Token Launch: «Paso previo · Crear el ERC-20 en Remix».
- Control Room: «Cerrar mercado» con confirmación y «Reabrir mercado». La tabla de progreso lee los hitos del pase, marca las solicitudes de excepción («Conceder» y «Rechazar») y añade la columna `solicitud` al CSV.
- Portfolio: reposición del pool retirado («3. Reabrir mi mercado (precio 1)»).
- Inicio: hitos sumados entre mercados, «Solicitar excepción» y Passport 4/4 con el pase.
- Galería pública `/pases`, con la ficha de cada pase (`/pases?id=N`), «Copiar enlace» y enlaces a Blockscout y Etherscan.

**Fuera de la v2:** la liquidez del mercado v1 se queda allí y ese mercado no se muestra en la dApp.
Las excepciones no guardan motivo ni fecha.

---

## v0.1 · MVP: el taller se puede impartir

> **Hecho (2026-12-10) y usado en el taller.** La v2 sustituyó las fases `Launch`/`Open`/`Closed` por
> `Open`/`Closed` con reapertura, y permite crear pools en cualquier momento con el mercado abierto.

Objetivo: cubrir los actos 1 y 2 del guion (crear mercado, operar, Market Shock y cierre) en cadena y con evidencias verificables.

**Contratos (Sepolia)**
- `MIAXEuro` (mEUR): ERC-20 de 18 decimales. `claim()` entrega 10.000 una sola vez por wallet y edición. En el MVP no hay lista de autorizados: cualquier wallet puede reclamar.
- `DigitalAssetStreetMarket`: registro de mercados y motor de producto constante sin comisión.
  - Fases controladas por el owner (profesor): `Launch`, `Open`, `Closed`, más una pausa.
  - `createPool(token, amount)`: aportación 1.000/1.000 o 2.000/2.000, atómica. Un pool por wallet creadora. Solo se puede crear en `Launch`.
  - `buy` y `sell` con `minOut` y `deadline`. Solo se puede operar en `Open`. La salida se redondea hacia abajo y se rechazan cantidades nulas, salidas nulas y plazos vencidos.
  - `close()` registra el bloque de corte.
  - Hitos en el estado del contrato: `poolCreated`, `hasBought` y `hasSold` en un pool ajeno.
  - Pools de demostración del profesor marcados como `demo` (A 1.000/1.000, B 5.000/5.000 y Shock 1.000/1.000).
- `DigitalAssetStreetToken`: plantilla ERC-20 para Remix (oferta fija de 10.000 y 18 decimales).

**dApp**
- Inicio: conexión de la wallet, comprobación de Sepolia, saldos de ETH y mEUR, botón "Reclamar 10.000 mEUR" y fase actual.
- Factory: introducir la dirección del ERC-20, leer nombre, símbolo, decimales y supply, elegir la profundidad, aprobar ambos activos (cada paso con su estado) y crear el pool.
- Markets: listado de pools (proyecto, símbolo, dirección, precio, reservas y cotización de 100), con las etiquetas "Mi equipo", "Demostración" y "Disponible".
- Swap: compra y venta con presets, salida prevista, mínimo, precio medio, impacto y tolerancia. El botón pasa de "Autorizar" a "Confirmar". El recibo muestra hash, bloque y enlace a Etherscan.
- Portfolio: saldo de mEUR, tokens adquiridos, precio marginal y venta simulada de toda la posición.
- Control Room (mínimo): botones de fase (abrir, pausar, cerrar) visibles solo para el owner, más la página `/debug` de Scaffold-ETH como consola de emergencia.

**Tests (pruebas de aceptación cubiertas):** 01 (asignación única), 02 (pool 1.000/1.000 y segundo pool rechazado), 03 (compra de 100 → 90,9091), 04 (`minOut` del 1 % ante una cotización concurrente), 05 (pausa y cierre), además de los casos numéricos del guion como tests unitarios.

**Qué queda fuera del MVP y cómo se cubre en el taller**
| Función | Plan para el día 10 |
|---|---|
| Equipos y roles en cadena | Equipo = wallet creadora del pool. El analista opera con su propia wallet. |
| Alias e inicio de sesión con firma | Las direcciones se muestran abreviadas. |
| Ficha de entrega | Se copia en el chat (formato del guion). |
| Pase NFT y acceso al informe | v0.3. Los hitos ya quedan en cadena y la reclamación se hace después de clase. |
| Panel colectivo y CSV | El docente consulta Etherscan o la hoja compartida. |

## v0.2 · Sesión, equipos y cierre completo
> **Hecho en parte:**
> - Retirada de las reservas remanentes tras el cierre (versión 1; en la v2, también reposición al reabrir).
> - Tabla de progreso por wallet con exportación CSV en Control Room.
> - Volumen, compradores únicos y últimas operaciones leídos del estado del contrato, sin eventos.
>
> Siguen pendientes los equipos en cadena, la lista de autorizados, los alias y SIWE.

- Contrato de sesión: edición (MIAX14), equipos de dos wallets (emisor y analista), lista de wallets autorizadas para `claim` y un pool por **equipo**.
- Alias fuera de cadena e inicio de sesión con reto firmado (SIWE).
- Retirada única de las reservas remanentes por el aportante tras el cierre (prueba 05 completa, prueba 09).
- Control Room: tabla de progreso por wallet (hitos, saldo y pool), confirmación del Market Shock con el cambio esperado y exportación CSV.
- Markets: volumen de la sesión, compradores únicos, últimas operaciones y evolución del precio (a partir de eventos).
- Recuperación ante recarga con una transacción pendiente (prueba 07).

## v0.3 · Passport y Genesis Ceremony
> **Hecho (2026-12-11/12), versión simplificada:** `DigitalAssetStreetPass` intransferible (ERC-5192) con metadatos en cadena y de colección. Desde la v2 la elegibilidad suma los hitos de varios mercados y el pase se reclama en cualquier momento; las excepciones se solicitan y conceden en cadena desde Control Room, sin backend ni voucher EIP-712. Galería propia en `/pases`, verificable en Blockscout. La ficha de entrega es la plantilla Word de `docs/`. Quedan pendientes el informe, el reto con acceso restringido y el motivo y la fecha de las excepciones.

- Ficha de entrega desde la dApp (hashes recuperados automáticamente, explicación y control de riesgo).
- Backend: validación de la ficha y voucher EIP-712 (red, contrato, edición, wallet y vencimiento).
- `DigitalAssetStreetPass`: ERC-721 intransferible (colección *DigitalAssetStreet Genesis*, logro *Digital Asset Builder*), una emisión por wallet y edición.
- Excepciones docentes documentadas (motivo y fecha).
- Informe final y reto adicional con acceso restringido a quien tenga el pase (pruebas 06 y 10).

## v0.4 · Robustez y extras
- Indexador con gestión de reorganizaciones (Ponder) e informe reconstruido al bloque de corte.
- Panel colectivo para proyectar, reconocimientos y gráficos avanzados.
- Simulación del bono tokenizado (ampliación de 30 minutos).
- Alchemy: separar las claves de la dApp y de los despliegues y restringir la pública por dominio (ver `RPC_OPTIMIZATION.md`).
- Valorar el patrocinio de gas (Alchemy Gas Manager) como contingencia.
