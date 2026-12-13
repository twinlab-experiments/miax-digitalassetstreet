/** Todos los tiempos del acceso RPC, en milisegundos. No hay intervalos de sondeo en ningún otro fichero. */
export const RPC_REFRESH_CONFIG = {
  /** Fase, pausa, pools, cinta de operaciones, estado del pase y progreso de la clase. */
  marketInterval: 20_000,
  /** Saldo de ETH: además de cada transacción propia, recoge lo recibido del faucet. */
  balanceInterval: 60_000,
  /** Antigüedad a partir de la cual se releen los datos propios al volver a la pestaña o cambiar de página. */
  accountStaleTime: 60_000,
  /** Sin interacción durante este tiempo, la sesión pasa a IDLE. */
  idleTimeout: 120_000,
  /** Datos de mercado en IDLE. `false` los suspende. */
  idleMarketInterval: 120_000 as number | false,
  /** Datos de mercado con la pestaña oculta. */
  backgroundPolling: false,
  /** Segunda lectura tras una transacción, por si el nodo que responde aún no ha visto el bloque. */
  postTransactionRecheck: 5_000,
  /** Consulta del recibo de una transacción pendiente (solo mientras la hay). */
  receiptPollingInterval: 4_000,

  rpcTimeout: 8_000,
  /** Rondas adicionales cuando han fallado todos los proveedores disponibles. */
  maxRetries: 2,
  retryBaseDelay: 500,
  retryMaxDelay: 5_000,
  /** Primera desconexión de un proveedor averiado; se duplica con cada fallo seguido. */
  circuitBaseCooldown: 15_000,
  circuitMaxCooldown: 600_000,
  /** Cuota agotada o clave rechazada: reintentar antes no sirve de nada. */
  quotaCooldown: 3_600_000,

  /** Bytes de calldata por Multicall3: caben unas 450 lecturas en una sola petición. */
  multicallBatchSize: 16_384,
  debug: process.env.NEXT_PUBLIC_RPC_DEBUG === "true",
};

export type RpcRefreshConfig = typeof RPC_REFRESH_CONFIG;
