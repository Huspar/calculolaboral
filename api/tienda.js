/**
 * Enrutador de la tienda: una sola función de Vercel para cuatro rutas públicas.
 * vercel.json reescribe cada URL de siempre a /api/tienda?tienda=<ruta>, así que
 * los enlaces ya enviados (descargas firmadas, vuelta desde Flow) siguen funcionando:
 *
 *   POST /api/checkout     -> _tienda/checkout.js     crea el pago en Flow
 *   GET  /api/download     -> _tienda/download.js     entrega el zip con enlace firmado
 *   POST /api/flow-return  -> _tienda/flow-return.js  el comprador vuelve desde Flow
 *   POST /api/unlock       -> _tienda/unlock.js       valida el desbloqueo de un generador
 *
 * /api/flow-confirm (aviso de Flow servidor a servidor) sigue siendo su propia función.
 * Los require son fijos a propósito: Vercel solo empaqueta los archivos que ve escritos así.
 */
'use strict';

const RUTAS = {
    checkout: require('./_tienda/checkout'),
    download: require('./_tienda/download'),
    'flow-return': require('./_tienda/flow-return'),
    unlock: require('./_tienda/unlock')
};

module.exports = (req, res) => {
    const q = req.query || {};
    const ruta = typeof q.tienda === 'string' ? q.tienda : '';
    const manejador = Object.prototype.hasOwnProperty.call(RUTAS, ruta) ? RUTAS[ruta] : null;
    if (!manejador) return res.status(404).json({ ok: false, error: 'No encontrado.' });
    delete q.tienda;   // cada manejador ve solo los parámetros de su URL original
    return manejador(req, res);
};

module.exports.RUTAS = RUTAS;
