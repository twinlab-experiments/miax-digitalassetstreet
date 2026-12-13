# Consumo RPC y resiliencia

Cómo lee la dApp la cadena, cuánto consume y qué hacer si un proveedor falla. Medido el 13/12/2026 contra la versión `3932688`, que es la que estaba en producción ese día.

## Resumen

| | Antes (`3932688`) | Ahora |
|---|---|---|
| Pestaña inactiva, 10 min | 150-299 peticiones | 5 |
| Pestaña oculta, 10 min | 150 | 0 |
| Alumno operando en un mercado, 10 min | 299 | 30 |
| Carga de una página | 24-72 | 2-12 |
| Reclamar, crear mercado, comprar y obtener el pase | 242 | 51 |
| Proveedor principal caído, 10 min | 300, de ellas 150 fallidas | 35, de ellas 5 fallidas |

El objetivo era reducir al menos un 80 % las peticiones en inactividad: la reducción medida es del 96,7 % al 98,3 %. En uso activo va del 80 % al 90 %.

**Contrapartida:** los cambios hechos por otros (una compra ajena, Opening y Closing Bell, la concesión de una excepción) se ven en un máximo de 20 s con la pestaña en uso, en lugar de 6 s. Lo que hace uno mismo se ve al confirmarse la transacción.

## Diagnóstico inicial

| Archivo | Funcionalidad | Método RPC | Frecuencia | Impacto | Solución |
|---|---|---|---|---|---|
| `useScaffoldReadContract.ts` | Todas las lecturas (`watch ?? true`) | `eth_blockNumber` | 6 s, también con la pestaña oculta | Alto: 100 de cada 150 peticiones | `watch` desactivado por defecto |
| `useScaffoldReadContract.ts` | Invalidación por bloque | `eth_call` | Cada bloque y por cada componente montado | Alto | Planificador único |
| `useDeployedContractInfo.ts` | Comprobar que el contrato existe | `eth_getCode` | Una vez por componente: 15-45 por carga | Alto al cargar | Solo en la red local, en caché |
| `hooks/digitalassetstreet` | Saldo y autorización | `eth_call` | 4 s | Alto | Tras operar |
| `app/portfolio` | Saldos de todos los tokens | `eth_call` | 4 s | Alto | Tras operar |
| `app/control` | Progreso de la clase (5 lecturas por wallet) | `eth_call` | 5 s | Alto, en una sola pestaña | 20 s |
| `app/cierre` | Posiciones e hitos | `eth_call` | 8 s | Medio | 20 s |
| `app/page`, `app/pases` | ETH y número de pases | `eth_call` (agrupado) | 6 s y 10 s | Medio | 60 s y 20 s |
| Cabecera (`Balance` de `@scaffold-ui`) | ETH y precio en dólares | `eth_call`, también en Mainnet | Cada bloque; precio en cada carga | Medio | Componente propio; precio solo al pulsar |
| `app/swap` | Gas estimado | `eth_estimateGas` | Con cada tecla | Bajo | 500 ms después de dejar de escribir |
| `app/swap` | Recibo de la operación | `eth_getTransactionReceipt` | Dos veces | Bajo | Se reutiliza el primero |
| `wagmiConfig.tsx` (`fallback` de viem) | Relevo entre proveedores | Todos | 4 rondas × 5 proveedores × 4 intentos de TanStack Query | Muy alto en un fallo: hasta 80 HTTP por lectura | Transporte con cortacircuitos |

La aplicación no usa `eth_getLogs`.

### Causas del agotamiento de la cuota

La versión anterior al incidente (`b31530a`) enviaba todo a Alchemy. Una pestaña en un mercado hacía 1.850 peticiones y 44.600 CU cada 10 minutos, unas 267.000 CU por hora. Los 30 millones de CU mensuales del plan gratuito equivalen a unas 112 horas de pestaña abierta: una clase de 30 alumnos durante menos de cuatro horas.

Es decir, **la dApp basta para explicar el agotamiento, pero no está demostrado que fuera la única causa**. La misma clave está en `packages/hardhat/.env` y en la dApp, y en la dApp es pública (va en el JavaScript que descarga el navegador). Para confirmarlo, en el panel de Alchemy:

- CU por día: ¿coincide el consumo con los días de taller y ensayo?
- CU por método: `eth_blockNumber`, `eth_call` y `eth_getCode` son de la dApp. Otros métodos, como `eth_getLogs` o los de NFT y tokens, indican otro uso.
- CU por red: solo debería haber Sepolia y algo de Ethereum Mainnet.
- Origen de las peticiones: dominios distintos de `miax.truecrimeando.com` y `localhost` indican uso ajeno.

## Arquitectura

```mermaid
flowchart TD
  UI[Páginas y hooks] --> Q[TanStack Query<br/>caché y lecturas compartidas]
  A[activity.ts<br/>ACTIVE · IDLE · BACKGROUND] --> R[refresh.ts<br/>planificador único]
  R -->|refresca lo que toca| Q
  W[Transacción confirmada] -->|solo lo que ha cambiado| Q
  Q --> M[viem · Multicall3]
  M --> T[transport.ts<br/>cortacircuitos por proveedor]
  T --> P1[publicnode]
  T -.relevo.-> P2[dRPC]
  T -.relevo.-> P3[ethpandaops]
  T -.reserva.-> P4[Alchemy]
  T -.último recurso.-> P5[RPC por defecto de la red]
  T --> D[metrics.ts<br/>solo en diagnóstico]
```

Todo está en `packages/nextjs/services/rpc/`:

| Fichero | Contenido |
|---|---|
| `config.ts` | `RPC_REFRESH_CONFIG`: todos los tiempos. No hay intervalos en ningún otro fichero |
| `activity.ts` | Estado de la pestaña |
| `refresh.ts` | Grupos de lecturas, planificador y efectos de cada transacción |
| `transport.ts`, `circuit.ts` | Relevo, reintentos y cortacircuitos |
| `errors.ts` | Clasificación de errores |
| `metrics.ts` | Contadores del diagnóstico |

## Política de actualización

| Grupo | Datos | En uso | Inactiva (2 min sin interacción) | Oculta |
|---|---|---|---|---|
| `market` | Fase, pausa, pools, operaciones, participantes, progreso de la clase, estado del pase | 20 s | 120 s | No |
| `wallet` | ETH | 60 s | No | No |
| `account` | mEUR, tokens, autorizaciones, hitos, posiciones | Al conectar y tras operar | No | No |
| `static` | Nombres, propietario, imagen y ficha de los pases | Una vez | No | No |

- **Sin wallet** no se hace ninguna lectura personal. Es independiente del estado de la pestaña.
- **Al volver** a la pestaña se relee, en una sola tanda, lo que haya caducado. Alternar pestañas deprisa no genera peticiones.
- **Tras una transacción** se releen solo los datos que cambia esa función, más el ETH, y otra vez a los 5 s por si el nodo que responde va un bloque por detrás. La tabla está en `TRANSACTION_EFFECTS`. Una función que no esté en ella actualiza todo lo que no sea `static`: es más caro, pero nunca deja datos antiguos.
- **Una lectura fallida** se repite en el siguiente ciclo, aunque su grupo no se sondee. Mientras tanto se conserva el último dato bueno.

Para una lectura nueva basta usar `useScaffoldReadContract` o `useGroupedReads`. Si otros participantes pueden cambiarla, añádela a `READ_GROUPS`. Si la cambia una transacción, añádela a `TRANSACTION_EFFECTS`.

## Resiliencia

- **Orden:** publicnode, dRPC, ethpandaops, Alchemy y el RPC por defecto de la red. Alchemy solo recibe peticiones si fallan los tres públicos.
- **Cortacircuitos:** un proveedor que falla queda apartado 15 s, y el doble con cada fallo seguido, hasta 10 min. Después recibe una única petición de prueba.
- **429:** se respeta `Retry-After` si es mayor que esa espera.
- **Cuota agotada o clave rechazada** (401, 402, 403, «monthly capacity»): apartado 1 h.
- **Reintentos:** como máximo dos rondas adicionales, con espera creciente y aleatoria. Es el único punto con reintentos: los de viem y TanStack Query están desactivados.
- **Todo caído:** una petición por ciclo, al proveedor que antes vuelva. La pantalla conserva los últimos datos.
- **Reverts, rechazos en la wallet y peticiones mal formadas** no se reintentan ni pasan a otro proveedor.
- **Transacciones:** las firma y las envía la wallet con su propio RPC. Si una llegara a pasar por este transporte, se enviaría una sola vez. Si se envía pero no se puede comprobar el recibo, el aviso pide no repetirla y enlaza al explorador.

## Variables de entorno

| Variable | Uso |
|---|---|
| `NEXT_PUBLIC_ALCHEMY_API_KEY` | Clave de reserva. **Es pública.** Sin ella la dApp funciona solo con los RPC públicos |
| `NEXT_PUBLIC_RPC_DEBUG` | `true` activa el panel de diagnóstico. Cualquier otro valor, o ninguno, lo desactiva |
| `NEXT_PUBLIC_TARGET_NETWORK` | `sepolia` o `hardhat` |

Next.js incorpora estas variables al compilar: cambiarlas en Vercel exige volver a desplegar. Los RPC públicos se cambian en `PUBLIC_RPCS` (`services/web3/wagmiConfig.tsx`), y `rpcOverrides` de `scaffold.config.ts` pone otro por delante de todos.

## Diagnóstico

1. En `packages/nextjs/.env.local`, `NEXT_PUBLIC_RPC_DEBUG=true`.
2. Reinicia `yarn start`. Aparece un panel en la esquina inferior izquierda.
3. Para desactivarlo, borra la línea y reinicia.

Muestra peticiones HTTP, lecturas lógicas y agrupadas, errores, reintentos, relevos, latencia, estado de la pestaña y el desglose por método, proveedor y tipo de error. Las CU y el coste son **estimaciones** con la tarifa publicada, no el consumo facturado. Solo guarda totales en memoria: ni claves, ni direcciones, ni parámetros, y no hace peticiones propias. No cuenta las de la wallet.

## Resultados medidos

Cada escenario sostenido son 10 minutos simulados, después de cargar la página y estabilizarla. «Antes» es `3932688`. CU = estimación con la [tabla de Alchemy](https://www.alchemy.com/docs/reference/compute-unit-costs) como si todas las peticiones fueran allí; en la práctica van a los RPC públicos.

| Escenario | RPC antes | RPC después | Reducción | CU estimadas (antes → después) |
|---|---|---|---|---|
| Inicio sin wallet | 150 | 30 | 80,0 % | 2.300 → 780 |
| Inicio con wallet | 250 | 31 | 87,6 % | 4.900 → 806 |
| Directorio de mercados | 150 | 30 | 80,0 % | 2.300 → 780 |
| Mercado, operando | 299 | 30 | 90,0 % | 6.174 → 780 |
| Portfolio | 300 | 30 | 90,0 % | 6.200 → 780 |
| Factory | 300 | 30 | 90,0 % | 6.200 → 780 |
| Control Room | 510 | 60 | 88,2 % | 11.660 → 1.560 |
| Cierre | 300 | 60 | 80,0 % | 6.200 → 1.560 |
| Galería de pases | 200 | 30 | 85,0 % | 3.600 → 780 |
| **Inactiva**, mercado | 299 | 5 | 98,3 % | 6.174 → 130 |
| **Inactiva**, inicio | 250 | 5 | 98,0 % | 4.900 → 130 |
| **Inactiva**, sin wallet | 150 | 5 | 96,7 % | 2.300 → 130 |
| **Segundo plano** | 150 | 0 | 100 % | 2.300 → 0 |
| Reclamar mEUR | 18 | 6 | 66,7 % | 366 → 150 |
| Crear un mercado (4 pasos) | 132 | 20 | 84,8 % | 3.062 → 502 |
| Autorizar y comprar | 41 | 11 | 73,2 % | 866 → 268 |
| Retirar y aportar liquidez (5 pasos) | 152 | 28 | 81,6 % | 3.456 → 704 |
| Pase con excepción (3 pasos) | 51 | 14 | 72,5 % | 1.020 → 352 |
| Closing y Opening Bell | 69 | 16 | 76,8 % | 1.574 → 404 |
| Principal con error 429 | 298 (149 fallidas) | 35 (5) | 88,3 % | 4.580 → 910 |
| Principal caído | 300 (150) | 35 (5) | 88,3 % | 4.600 → 910 |
| Alchemy sin cuota | 150 | 30 | 80,0 % | 2.300 → 780 |
| Solo responde el último proveedor | 687 (549) | 46 (15) | 93,3 % | 10.902 → 1.196 |
| Todo caído | 1.060 (1.060) | 50 (50) | 95,3 % | 10.600 → 1.300 |
| Cambio de cuenta y de red | 64 | 11 | 82,8 % | 1.324 → 286 |

- Las CU bajan menos que las peticiones (66 % en inicio sin wallet y mercados), porque lo que desaparece es sobre todo `eth_blockNumber`, que cuesta 10 CU, y lo que queda es `eth_call`, que cuesta 26.
- En todos los fallos, los mercados se ven en 3 s o menos. Cuando vuelve la red tras un corte total, los datos se actualizan en 4 s (antes, 2 s).
- El alumno ve Closing y Opening Bell en 16-19 s (antes, 5-6 s).
- Cada operación envió exactamente una transacción y ninguna página lanzó errores.

**Límites de la medición**

- Todas las peticiones se interceptan en el navegador y las responde un fork local de Sepolia. No se ha hecho ninguna prueba de carga contra proveedores reales.
- El reloj simulado no reproduce el freno que los navegadores aplican a las pestañas ocultas: el consumo real en segundo plano de la versión anterior era menor que el medido.
- El tiempo hasta ver la transacción propia depende aquí de lo que tarde el fork en responder a la wallet (entre 4 y 14 s para el mismo `claim`), así que no sirve para comparar versiones.
- Los errores 429 y las caídas son simulados.

## Proyección para una clase

**Calculado, no medido**: resultados anteriores × alumnos × 2 horas. Incluye una carga de página y un recorrido completo por alumno (reclamar, crear mercado, comprar y obtener el pase). El porcentaje es sobre los 30 millones de CU mensuales del plan gratuito y el coste, sobre la tarifa de pago por uso (0,50 $ por millón); ambos, **si todo fuera a Alchemy**.

Caso máximo, operando sin parar las dos horas:

| Alumnos | RPC antes | RPC después | CU antes | CU después | Cuota mensual | Coste estimado | Peticiones/s |
|---|---|---|---|---|---|---|---|
| 1 | 3.874 | 415 | 80.336 | 10.736 | 0,04 % | 0,01 $ | 0,06 |
| 10 | 38.740 | 4.150 | 803.360 | 107.360 | 0,36 % | 0,05 $ | 0,6 |
| 30 | 116.220 | 12.450 | 2.410.080 | 322.080 | 1,07 % | 0,16 $ | 1,7 |
| 50 | 193.700 | 20.750 | 4.016.800 | 536.800 | 1,79 % | 0,27 $ | 2,9 |
| 100 | 387.400 | 41.500 | 8.033.600 | 1.073.600 | 3,58 % | 0,54 $ | 5,8 |

Caso habitual supuesto (1 h operando, 30 min inactiva y 30 min oculta): 250 peticiones y 6.446 CU por alumno. Para 50 alumnos, 12.500 peticiones y el 1,07 % de la cuota.

La media cabe holgadamente en el límite de 300 CU/s del plan gratuito de Alchemy: 75 CU/s con 50 alumnos. Un pico, como 50 alumnos cargando la página en el mismo segundo, lo superaría. Si toda la clase sale por la misma IP, los RPC públicos también pueden limitarla: para eso está el relevo.

## Protección de Alchemy

Propuestas. **No se ha cambiado ninguna credencial ni configuración externa.**

**Recomendado ahora, en el panel de Alchemy:**

1. **Separar claves.** Una app para la dApp publicada y otra para despliegues y desarrollo. Así la dApp no puede dejar sin cuota a los despliegues y las métricas distinguen el origen. El tope mensual es de la cuenta, de modo que esto no amplía la cuota.
2. **Crear una clave nueva para la dApp**, porque la actual ha sido pública, y retirar la antigua cuando la nueva esté desplegada.
3. **Restringir la clave pública** a `miax.truecrimeando.com` ([allowlist de dominios](https://www.alchemy.com/docs/how-to-add-allowlists-to-your-apps-for-enhanced-security)). Es una barrera razonable, no una garantía: fuera del navegador, la cabecera de origen se puede falsificar. No la apliques a la clave de despliegue, porque los scripts no envían esa cabecera.
4. **Limitar las redes** de esa app a Sepolia y Ethereum Mainnet.
5. **Activar avisos de consumo** y, si se pasa a un plan de pago, un límite de gasto. Comprueba en el panel qué límites ofrece tu plan: los límites por app no aparecían incluidos en el gratuito.

**Propuesta aparte: proxy propio.** Una ruta de Vercel que guarde la clave en el servidor ocultaría la clave, pero tiene que llevar, como mínimo: comprobación de origen, límite por IP (cuidado: un aula comparte IP), lista cerrada de métodos (`eth_call`, `eth_getBalance`, `eth_estimateGas`, `eth_getTransactionReceipt`…), destinos limitados a los contratos del taller, tamaño máximo y caché corta. Sin eso sería un proxy abierto. Con Alchemy solo de reserva y este consumo, no compensa; tendría sentido si Alchemy pasara a ser el principal.

## Si se agota la cuota de Alchemy

1. **No afecta a la clase** mientras respondan los RPC públicos. Compruébalo: los mercados y los saldos deben verse.
2. Si faltan datos, activa el diagnóstico en local y mira «Por proveedor» y «Por tipo de error». `quota` es cuota o clave rechazada; `rate-limit`, límite momentáneo, y `infrastructure`, proveedor caído.
3. Si fallan los públicos, cambia el orden o añade otro en `PUBLIC_RPCS` y despliega. Para una urgencia, `rpcOverrides` acepta una URL.
4. Los contratos siguen funcionando aunque la dApp no lea: se comprueba en Etherscan.
5. `yarn deploy --network sepolia` sí depende de Alchemy: hasta que se renueve la cuota, usa otra clave en `packages/hardhat/.env`.
6. Revisa en el panel las métricas de «Causas del agotamiento» antes de ampliar el plan.
7. Alchemy vuelve a usarse solo, como máximo 1 h después de recuperar la cuota. Recargar la página lo adelanta.

## Pruebas

`yarn next:test` ejecuta 21 pruebas con `node --test`, sin dependencias nuevas: relevo, cortacircuitos, 429, cuota, reintentos, escrituras, clasificación de errores, estados de la pestaña, intervalos, refresco tras operar y métricas.

### Cómo repetir las mediciones

Hacen falta Google Chrome, [`playwright-core`](https://www.npmjs.com/package/playwright-core) instalado fuera del proyecto y los artefactos de los contratos (`yarn compile`).

```bash
# 1. Fork local de Sepolia, desde packages/hardhat. El nodo de origen debe conservar estado histórico.
npx hardhat node --chain-id 11155111 --chain-type l1 --fork https://sepolia.drpc.org --port 8599

# 2. La dApp compilada para Sepolia, desde packages/nextjs
NEXT_PUBLIC_TARGET_NETWORK=sepolia npx next build --webpack && npx next start -p 3103

# 3. Los 25 escenarios, desde packages/nextjs
PLAYWRIGHT_CORE_DIR=<carpeta con playwright-core> node scripts/rpc-bench.mjs --app http://localhost:3103 --out resultado.json
```

`--only 04,05` limita los escenarios, `--minutes` cambia la duración y `--shots <carpeta>` guarda capturas.

## Riesgos pendientes

- Los RPC públicos no ofrecen garantía de servicio y ven la IP y las direcciones que se consultan. El relevo cubre la caída de uno, no un bloqueo de la IP del aula por todos a la vez.
- La clave pública de Alchemy sigue sin restringir hasta que se aplique lo recomendado.
- No se ha probado con 30-50 navegadores reales a la vez.
