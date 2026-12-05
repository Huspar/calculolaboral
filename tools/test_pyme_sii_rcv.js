// «Traer del SII» del Asistente: adaptador de rutas, llave de duplicados, fusión que solo agrega, tope por tamaño
// y la lectura completa (CLSuiteSii.traerRcv) contra rutas del Asistente simuladas.
// node tools/test_pyme_sii_rcv.js
'use strict';
const assert = require('assert');
const R = require('../js/pyme_sii_rcv');
const F = require('../js/pyme_finanzas');
const Suite = require('../js/suite_v2_sii');
const Sii = require('../js/contadores_sii');

let ok = 0, pendientes = Promise.resolve();
function caso(nombre, fn) {
    pendientes = pendientes.then(async () => {
        try { await fn(); ok++; console.log('  ok  ' + nombre); } catch (e) { console.error('  FALLA  ' + nombre + '\n         ' + (e.stack || e.message).split('\n').slice(0, 4).join('\n         ')); process.exitCode = 1; }
    });
}

caso('la llave ignora puntos, guion y ceros a la izquierda, y distingue RUT y tipo', () => {
    assert.strictEqual(R.llaveDoc({ tipoDte: 33, rut: '76.112.340-8', folio: '0105' }), R.llaveDoc({ tipoDte: '33', rut: '761123408', folio: 105 }));
    assert.notStrictEqual(R.llaveDoc({ tipoDte: 33, rut: '76.112.340-8', folio: '105' }), R.llaveDoc({ tipoDte: 33, rut: '77.450.890-1', folio: '105' }));
    assert.notStrictEqual(R.llaveDoc({ tipoDte: 33, rut: '76.112.340-8', folio: '105' }), R.llaveDoc({ tipoDte: 61, rut: '76.112.340-8', folio: '105' }));
});

caso('la fusión solo agrega: no toca lo marcado y reconoce lo ingresado a mano', () => {
    const lista = [
        { id: 'a', tipoDte: 33, rut: '76.112.340-8', folio: '105', monto: 100, pagada: true, fechaPago: '2026-11-20', telefono: '+569', origen: 'RCV SII' },
        { id: 'b', rut: '77.450.890-1', folio: '20', monto: 50, pagada: false, origen: 'Manual' }
    ];
    const r = R.fusionar(lista, [
        { id: 'n1', tipoDte: 33, rut: '761123408', folio: '105', monto: 999, pagada: false, origen: 'RCV SII' },
        { id: 'n2', tipoDte: 33, rut: '774508901', folio: '20', monto: 50, origen: 'RCV SII' },
        { id: 'n3', tipoDte: 33, rut: '774508901', folio: '21', monto: 70, origen: 'RCV SII' },
        { id: 'n4', tipoDte: 33, rut: '88.272.600-2', folio: '105', monto: 10, origen: 'RCV SII' }
    ]);
    assert.strictEqual(r.agregados.length, 2);
    assert.strictEqual(r.yaEstaban, 2);
    assert.deepStrictEqual(lista.map(x => x.id), ['a', 'b', 'n3', 'n4']);
    assert.strictEqual(lista[0].pagada, true);
    assert.strictEqual(lista[0].monto, 100);
    assert.strictEqual(lista[0].fechaPago, '2026-11-20');
    assert.strictEqual(lista[1].tipoDte, 33, 'a lo manual solo se le completa el tipo');
    assert.strictEqual(lista[1].monto, 50);
});

caso('CSV y Gateway dan la misma llave e ids con RUT (dos clientes con el mismo folio no chocan)', () => {
    const csv = 'Nro;Tipo Doc;Tipo Venta;RUT Cliente;Razon Social;Folio;Fecha Docto;Monto Exento;Monto Neto;Monto IVA Recuperable;Monto Total\n' +
        '1;33;Del Giro;76112340-8;Cliente Uno;10;10/11/2026;0;100000;19000;119000\n' +
        '2;33;Del Giro;77450890-1;Cliente Dos;10;11/11/2026;0;200000;38000;238000';
    const desdeCsv = F.importarRcvACobranzas(csv, { periodo: '2026-11' });
    const filas = Sii.normalizarRcvDesdeGateway({ rcv: { documents: [
        { operacion: 'VENTA', estadoContab: 'REGISTRO', tipoDoc: 33, folio: 10, rutContraparte: '76112340-8', razonSocialContraparte: 'Cliente Uno', fechaEmision: '2026-11-10', montoNeto: 100000, montoIvaRecuperable: 19000, montoTotal: 119000 },
        { operacion: 'VENTA', estadoContab: 'REGISTRO', tipoDoc: 33, folio: 10, rutContraparte: '77450890-1', razonSocialContraparte: 'Cliente Dos', fechaEmision: '2026-11-11', montoNeto: 200000, montoIvaRecuperable: 38000, montoTotal: 238000 }
    ] } }, 'ventas').rows;
    const desdeGw = F.importarRcvACobranzas(filas, { periodo: '2026-11' });
    assert.ok(desdeCsv.ok && desdeGw.ok);
    assert.strictEqual(desdeCsv.items.length, 2);
    assert.notStrictEqual(desdeCsv.items[0].id, desdeCsv.items[1].id);
    assert.deepStrictEqual(desdeCsv.items.map(R.llaveDoc), desdeGw.items.map(R.llaveDoc));
    const lista = desdeCsv.items.slice();
    assert.strictEqual(R.fusionar(lista, desdeGw.items).agregados.length, 0);
    assert.strictEqual(desdeGw.resumen.ivaDebito, 57000);
});

caso('una cotización con el mismo cliente y número no tapa la factura del SII', () => {
    const lista = [{ id: 'cot', tipoDoc: 'cotizacion', rut: '76.112.340-8', folio: '105', monto: 10, origen: 'Manual' }];
    const r = R.fusionar(lista, [{ id: 'f', tipoDte: 33, rut: '761123408', folio: '105', monto: 119, origen: 'RCV SII' }]);
    assert.strictEqual(r.agregados.length, 1);
    assert.strictEqual(lista[0].tipoDte, undefined, 'a la cotización no se le pone tipo');
});

caso('notas de crédito y boletas no entran a la lista; las notas se cuentan', () => {
    const filas = Sii.normalizarRcvDesdeGateway({ rcv: { documents: [
        { operacion: 'VENTA', tipoDoc: 33, folio: 1, rutContraparte: '76112340-8', fechaEmision: '2026-11-02', montoNeto: 1000, montoIvaRecuperable: 190, montoTotal: 1190 },
        { operacion: 'VENTA', tipoDoc: 61, folio: 2, rutContraparte: '76112340-8', fechaEmision: '2026-11-03', montoNeto: 1000, montoIvaRecuperable: 190, montoTotal: 1190 },
        { operacion: 'VENTA', tipoDoc: 39, folio: 0, fechaEmision: '2026-11-03', montoNeto: 5000, montoIvaRecuperable: 950, montoTotal: 5950 }
    ] } }, 'ventas').rows;
    const r = F.importarRcvACobranzas(filas, { periodo: '2026-11' });
    assert.strictEqual(r.items.length, 1);
    assert.deepStrictEqual(r.resumen.notasCredito, { cantidad: 1, monto: 1190 });
    const vacio = F.importarRcvACobranzas([], { periodo: '2026-11', permitirVacio: true });
    assert.ok(vacio.ok);
    assert.strictEqual(vacio.items.length, 0);
});

caso('el recorte por tamaño deja las más recientes y cuenta las que no cupieron', () => {
    const items = [];
    for (let i = 1; i <= 30; i++) items.push({ tipoDte: 33, rut: '76112340-8', folio: String(i), fecha: '2026-11-' + String(i).padStart(2, '0'), razonSocial: 'x'.repeat(200) });
    const uno = R.bytesDe(items[29]) + 1;   // las 10 más recientes (folios 21 a 30) miden lo mismo
    const r = R.recortarPorTamano(items, 1000, 1000 + uno * 10);
    assert.strictEqual(r.items.length, 10);
    assert.strictEqual(r.fuera, 20);
    assert.ok(r.items.every(x => Number(x.folio) > 20), 'quedan los más recientes');
    assert.strictEqual(R.recortarPorTamano(items, 0).fuera, 0);
});

caso('solo se confía en un lado terminado (nunca un 0 falso)', () => {
    assert.strictEqual(R.ladoConfirmado({ estado: 'ok', sincronizado: true, lados: { VENTA: 'datos' } }, 'VENTA'), true);
    assert.strictEqual(R.ladoConfirmado({ estado: 'sin_movimiento', sincronizado: true, lados: { VENTA: 'vacio_confirmado' } }, 'VENTA'), true);
    assert.strictEqual(R.ladoConfirmado({ estado: 'parcial', sincronizado: true, lados: { VENTA: 'datos', COMPRA: 'desconocido' } }, 'COMPRA'), false);
    assert.strictEqual(R.ladoConfirmado({ estado: 'parcial', sincronizado: true, enCurso: true, lados: { VENTA: 'datos' } }, 'VENTA'), false);
    assert.strictEqual(R.ladoConfirmado({ estado: 'ok', sincronizado: false, lados: { VENTA: 'datos' } }, 'VENTA'), false, 'lo leído del espejo sin sincronizar no reescribe el IVA');
    assert.strictEqual(R.ladoConfirmado({ estado: 'fallo' }, 'VENTA'), false);
});

caso('roles y frecuencia: solo titular, admin y contador piden lectura nueva; como máximo cada 10 minutos', () => {
    assert.ok(R.puedeSincronizar('titular') && R.puedeSincronizar('admin') && R.puedeSincronizar('contador') && R.puedeSincronizar(undefined));
    assert.ok(!R.puedeSincronizar('asistente') && !R.puedeSincronizar('lectura'));
    const ahora = Date.parse('2026-12-04T15:00:00Z');
    assert.strictEqual(R.lecturaReciente('2026-12-04T14:55:00Z', ahora), true);
    assert.strictEqual(R.lecturaReciente('2026-12-04T14:49:00Z', ahora), false);
    assert.strictEqual(R.lecturaReciente('', ahora), false);
    assert.strictEqual(R.minutosDesde('2026-12-04T14:55:00Z', ahora), 5);
});

caso('opciones de lectura: dentro de 10 minutos no se entra al SII y se recuerdan los lados vacíos', () => {
    const ahora = Date.parse('2026-12-04T15:00:00Z');
    assert.deepStrictEqual(R.opcionesLectura('titular', null, ahora), { sync: true, forzar: true, ultima: '', vaciosPrevios: [] });
    const reciente = R.opcionesLectura('admin', { leido: '2026-12-04T14:58:00Z', vacios: ['COMPRA'] }, ahora);
    assert.strictEqual(reciente.forzar, false);
    assert.deepStrictEqual(reciente.vaciosPrevios, ['COMPRA']);
    const vieja = R.opcionesLectura('contador', { leido: '2026-12-04T14:40:00Z', vacios: ['COMPRA'] }, ahora);
    assert.strictEqual(vieja.forzar, true);
    assert.deepStrictEqual(vieja.vaciosPrevios, []);
    assert.strictEqual(R.opcionesLectura('asistente', null, ahora).forzar, false);
});

caso('resumen del mes: facturas + boletas − notas de crédito, y los 5 principales clientes', () => {
    const F29 = require('../js/contadores_f29');
    const docs = [];
    for (let i = 1; i <= 7; i++) docs.push({ operacion: 'VENTA', estadoContab: 'REGISTRO', tipoDoc: 33, folio: i, rutContraparte: '7600000' + i + '-' + i, razonSocialContraparte: 'Cliente ' + i, fechaEmision: '2026-11-0' + i, montoNeto: i * 1000, montoIvaRecuperable: i * 190, montoTotal: i * 1190 });
    docs.push({ operacion: 'VENTA', tipoDoc: 61, folio: 99, rutContraparte: '76000007-7', fechaEmision: '2026-11-09', montoNeto: 7000, montoIvaRecuperable: 1330, montoTotal: 8330 });
    docs.push({ operacion: 'VENTA', tipoDoc: 39, folio: 0, fechaEmision: '2026-11-10', montoNeto: 10000, montoIvaRecuperable: 1900, montoTotal: 11900 });
    const parsed = F29.parsearRcv(Sii.normalizarRcvDesdeGateway({ rcv: { documents: docs } }, 'ventas').rows, 'ventas');
    const r = R.resumirLado(parsed.documentos);
    const facturas = 1190 * 28;   // 1+2+...+7
    assert.strictEqual(r.total, facturas - 8330 + 11900);
    assert.strictEqual(r.neto, 28000 - 7000 + 10000);
    assert.strictEqual(r.facturas, 7);
    assert.strictEqual(r.boletas, 11900);
    assert.strictEqual(r.diasBoletas, 1);
    assert.deepStrictEqual(r.notasCredito, { cantidad: 1, monto: 8330 });
    assert.strictEqual(r.top.length, 5);
    assert.strictEqual(r.top[0].nombre, 'Cliente 6', 'el 7 quedó en 0 por su nota de crédito');
    assert.ok(r.top.every(x => x.monto > 0));
    assert.deepStrictEqual(R.resumirLado([]), { total: 0, neto: 0, facturas: 0, boletas: 0, diasBoletas: 0, notasCredito: { cantidad: 0, monto: 0 }, top: [] });
    assert.strictEqual(R.variacion(120, 100), 20);
    assert.strictEqual(R.variacion(50, 0), null);
    assert.strictEqual(R.variacion(80, 100), -20);
});

caso('lectura automática: solo activada, con rol que sincroniza, mes actual cada 6 h y anterior cada 24 h', () => {
    const ahora = Date.parse('2026-12-05T15:00:00Z');
    const base = { activa: true, rol: 'titular', hoy: '2026-12-05', mesAnterior: '2026-11', ahoraMs: ahora };
    assert.strictEqual(R.tocaLecturaAuto(Object.assign({}, base, { periodo: '2026-12' })), true, 'nunca leído');
    assert.strictEqual(R.tocaLecturaAuto(Object.assign({}, base, { periodo: '2026-12', leido: '2026-12-05T10:00:00Z' })), false);
    assert.strictEqual(R.tocaLecturaAuto(Object.assign({}, base, { periodo: '2026-12', leido: '2026-12-05T08:59:00Z' })), true);
    assert.strictEqual(R.tocaLecturaAuto(Object.assign({}, base, { periodo: '2026-11', leido: '2026-12-05T08:00:00Z' })), false, 'el anterior espera 24 h');
    assert.strictEqual(R.tocaLecturaAuto(Object.assign({}, base, { periodo: '2026-11', leido: '2026-12-04T14:00:00Z' })), true);
    assert.strictEqual(R.tocaLecturaAuto(Object.assign({}, base, { periodo: '2026-10' })), false, 'meses viejos no');
    assert.strictEqual(R.tocaLecturaAuto(Object.assign({}, base, { periodo: '2026-12', activa: false })), false);
    assert.strictEqual(R.tocaLecturaAuto(Object.assign({}, base, { periodo: '2026-12', rol: 'asistente' })), false);
    assert.strictEqual(R.tocaLecturaAuto(Object.assign({}, base, { periodo: '2026-12', intento: '2026-12-05T12:00:00Z' })), false, 'un intento fallido también espera');
    assert.strictEqual(R.tocaLecturaAuto(Object.assign({}, base, { periodo: '2026-12', leido: '2026-12-01T00:00:00Z', intento: '2026-12-05T08:00:00Z' })), true, 'intento viejo');
});

caso('facturas por aceptar: plazo de 8 días, sin repetidos entre meses y las vencidas aparte', () => {
    const comp = R.compactarPorAceptar([{ id: 'x', tipoDoc: 33, folio: 7, rut: '76.111.222-3', razonSocial: 'Proveedor', fechaRecepcion: '2026-11-28', fechaEmision: '2026-11-27', neto: 100, iva: 19, total: 119 }]);
    assert.deepStrictEqual(comp, [{ tipoDoc: 33, folio: '7', rut: '76.111.222-3', razonSocial: 'Proveedor', total: 119, fechaBase: '2026-11-28' }]);
    const nov = [comp[0], { tipoDoc: 33, folio: '1', rut: '1-9', razonSocial: 'Viejo', total: 50, fechaBase: '2026-11-20' }];
    const dic = [{ tipoDoc: 33, folio: '7', rut: '761112223', razonSocial: 'Proveedor', total: 119, fechaBase: '2026-11-28' }, { tipoDoc: 34, folio: '9', rut: '2-7', total: 10, fechaBase: '2026-12-05' }];
    const e = R.estadoPorAceptar([dic, nov], '2026-12-05');
    assert.strictEqual(e.enPlazo.length, 2, 'el mismo documento en dos meses cuenta una vez');
    assert.strictEqual(e.fueraPlazo, 1, 'recibida el 20-nov: pasó el 28-nov');
    assert.strictEqual(e.enPlazo[0].limite, '2026-12-06');
    assert.strictEqual(e.enPlazo[0].diasRestantes, 1);
    assert.strictEqual(e.enPlazo[1].diasRestantes, 8);
    assert.strictEqual(e.total, 129);
    assert.strictEqual(R.estadoPorAceptar([nov], '2026-12-06').enPlazo[0].diasRestantes, 0, 'el día 8 todavía se puede reclamar');
    assert.strictEqual(R.compactarPorAceptar(new Array(150).fill(comp[0])).length, R.MAX_POR_ACEPTAR);
});

caso('facturas por aceptar: solo compras PENDIENTE y facturas, con los campos explícitos', () => {
    const docs = [
        { tipoDoc: 33, operacion: 'COMPRA', estadoContab: 'PENDIENTE' },
        { tipoDoc: 33, operacion: 'COMPRA', estadoContab: 'REGISTRO' },
        { tipoDoc: 33, operacion: 'COMPRA', estadoContab: 'RECLAMADO' },
        { tipoDoc: 33, operacion: 'VENTA', estadoContab: 'PENDIENTE' },
        { tipoDoc: 33, operacion: '', estadoContab: '' },
        { tipoDoc: 33 },
        { tipoDoc: 61, operacion: 'COMPRA', estadoContab: 'PENDIENTE' },
        { tipoDoc: 34, operacion: 'compra', estadoContab: 'pendiente' }
    ];
    assert.deepStrictEqual(R.documentosPorAceptar(docs).map(d => d.tipoDoc), [33, 34]);
    assert.deepStrictEqual(R.documentosPorAceptar(null), []);
});

// Rutas del Asistente simuladas, con la forma de respuesta de api/_pyme/rutas.js + api/_estudio/sii_gateway.js
function apiSimulada(opciones) {
    const o = Object.assign({ conClave: true, docs: null, rol: 'titular' }, opciones);
    const llamadas = [];
    const jobs = {};
    let n = 0, sincronizado = false;
    const docsFinales = o.docs || [
        { id: 'd1', operacion: 'VENTA', estadoContab: 'REGISTRO', tipoDoc: 33, folio: 501, rutContraparte: '76112340-8', razonSocialContraparte: 'Cliente Uno', fechaEmision: '2026-11-10', montoNeto: 100000, montoIvaRecuperable: 19000, montoTotal: 119000 },
        { id: 'd2', operacion: 'COMPRA', estadoContab: 'REGISTRO', tipoDoc: 33, folio: 77, rutContraparte: '96540110-K', razonSocialContraparte: 'Proveedor', fechaEmision: '2026-11-05', montoNeto: 50000, montoIvaRecuperable: 9500, montoTotal: 59500 },
        { id: 'd3', operacion: 'COMPRA', estadoContab: 'PENDIENTE', tipoDoc: 33, folio: 78, rutContraparte: '96540110-K', fechaEmision: '2026-12-01', fechaRecepcion: '2026-12-01', montoNeto: 1000, montoIvaRecuperable: 190, montoTotal: 1190 }
    ];
    const api = async (ruta, op) => {
        llamadas.push({ ruta, op });
        const q = op.query || {};
        const resp = (estado, datos) => ({ ok: estado < 400, estado, datos });
        if (ruta === 'sii-empresas') return resp(200, { ok: true, items: [{ id: 'cmp_9', rut: '76.845.123-4' }] });
        if (ruta === 'sii-estado') return resp(200, { ok: true, status: { hasCredentials: o.conClave } });
        if (ruta === 'sii-sync' && op.metodo === 'POST') {
            if (o.rol === 'asistente') return resp(403, { ok: false, codigo: 'sin_permiso', error: 'Tu rol no permite esta acción.' });
            const id = 'job' + (++n);
            jobs[id] = { jobId: id, status: 'QUEUED', tipo: op.cuerpo.jobType };
            return resp(202, { ok: true, estado: 202, job: { jobId: id, status: 'QUEUED' } });
        }
        if (ruta === 'sii-sync') {
            const j = jobs[q.jobId];
            j.status = 'COMPLETED';
            if (Object.values(jobs).every(x => x.status === 'COMPLETED')) sincronizado = true;
            return resp(200, { ok: true, job: { id: j.jobId, status: j.status } });
        }
        if (ruta === 'sii-datos' && q.tipo === 'rcv') {
            const docs = sincronizado ? docsFinales : [];
            return resp(200, { ok: true, rcv: { period: '202611', totalCount: docs.length, documents: docs } });
        }
        return resp(404, { ok: false, error: 'no' });
    };
    return { api, llamadas };
}

caso('adaptador: traduce rutas y respuestas, y fija empresa y estudio en cada llamada', async () => {
    const sim = apiSimulada();
    const call = R.crearCall(sim.api, { empresaId: 'emp-A', estudioId: null });
    const lista = await call('GET', '/api/v1/companies?rut=' + encodeURIComponent('76.845.123-4'));
    assert.deepStrictEqual(lista, { ok: true, status: 200, data: { items: [{ id: 'cmp_9', rut: '76.845.123-4' }] } });
    const st = await call('GET', '/api/v1/companies/cmp_9/status');
    assert.strictEqual(st.data.hasCredentials, true);
    const sync = await call('POST', '/api/v1/accounting/cmp_9/sync', { period: '2026-11', jobType: 'RCV_VENTAS' });
    assert.strictEqual(sync.data.jobId, 'job1');
    const est = await call('GET', '/api/v1/accounting/cmp_9/sync/job1');
    assert.strictEqual(est.data.status, 'COMPLETED');
    const rcv = await call('GET', '/api/v1/accounting/cmp_9/rcv?period=2026-11&amountFormat=number&limit=500&offset=0');
    assert.ok(Array.isArray(rcv.data.documents));
    assert.ok(sim.llamadas.every(l => l.op.empresaId === 'emp-A' && l.op.estudioId === null));
    const q = sim.llamadas[sim.llamadas.length - 1].op.query;
    assert.deepStrictEqual(q, { tipo: 'rcv', companyId: 'cmp_9', period: '2026-11', limit: '500', offset: '0' });
    // errores y sin conexión
    const callErr = R.crearCall(async () => ({ ok: false, estado: 403, datos: { codigo: 'sin_pase', error: 'Con Pase' } }));
    const e = await callErr('GET', '/api/v1/companies/cmp_9/status');
    assert.deepStrictEqual(e, { ok: false, status: 403, data: { error: 'sin_pase', code: 'sin_pase', message: 'Con Pase' } });
    const callOff = R.crearCall(async () => ({ ok: false, estado: 0, datos: {} }));
    assert.strictEqual(await callOff('GET', '/api/v1/companies?rut=1'), null);
});

caso('lectura completa forzada: pide compras y ventas, espera los jobs y entrega ambos lados confirmados', async () => {
    const sim = apiSimulada();
    const res = await Suite.traerRcv({ call: R.crearCall(sim.api, { empresaId: 'emp-A' }), rut: '76.845.123-4', period: '2026-11', permitirSync: true, forzarSync: true, esperar: async () => {} });
    assert.strictEqual(res.estado, 'ok');
    assert.ok(R.ladoConfirmado(res, 'VENTA') && R.ladoConfirmado(res, 'COMPRA'));
    const posts = sim.llamadas.filter(l => l.ruta === 'sii-sync' && l.op.metodo === 'POST').map(l => l.op.cuerpo.jobType).sort();
    assert.deepStrictEqual(posts, ['RCV_COMPRAS', 'RCV_VENTAS']);
    const resp = { rcv: res.rcv };
    const v = F.importarRcvACobranzas(Sii.normalizarRcvDesdeGateway(resp, 'ventas').rows, { periodo: '2026-11', permitirVacio: true });
    const c = F.importarRcvAPagos(Sii.normalizarRcvDesdeGateway(resp, 'compras').rows, { periodo: '2026-11', permitirVacio: true });
    assert.strictEqual(v.items.length, 1);
    assert.strictEqual(c.items.length, 1, 'la factura pendiente de acuse no entra');
    assert.strictEqual(Sii.normalizarPendientesDesdeGateway(resp, new Date('2026-12-04')).length, 1);
    assert.strictEqual(c.items[0].id, 'cxp-rcv-33-96540110K-77');
});

caso('sin clave guardada: avisa sin_clave y no pide nada al SII', async () => {
    const sim = apiSimulada({ conClave: false });
    const res = await Suite.traerRcv({ call: R.crearCall(sim.api), rut: '76.845.123-4', period: '2026-11', permitirSync: true, forzarSync: true, esperar: async () => {} });
    assert.strictEqual(res.estado, 'sin_clave');
    assert.ok(!sim.llamadas.some(l => l.ruta === 'sii-sync'));
});

caso('rol asistente: solo lee lo guardado, sin pedir lectura nueva', async () => {
    const sim = apiSimulada({ rol: 'asistente' });
    const res = await Suite.traerRcv({ call: R.crearCall(sim.api), rut: '76.845.123-4', period: '2026-11', permitirSync: R.puedeSincronizar('asistente'), forzarSync: false, esperar: async () => {} });
    assert.strictEqual(res.estado, 'vacio');
    assert.ok(!sim.llamadas.some(l => l.ruta === 'sii-sync'));
});

caso('lectura reciente con un lado vacío: cero pedidos al SII', async () => {
    const sim = apiSimulada({ docs: [{ operacion: 'VENTA', estadoContab: 'REGISTRO', tipoDoc: 33, folio: 1, rutContraparte: '76112340-8', fechaEmision: '2026-11-02', montoNeto: 1000, montoIvaRecuperable: 190, montoTotal: 1190 }] });
    // primera lectura forzada: llena el espejo (solo ventas)
    const primera = await Suite.traerRcv({ call: R.crearCall(sim.api), rut: '76.845.123-4', period: '2026-11', permitirSync: true, forzarSync: true, esperar: async () => {} });
    assert.strictEqual(primera.lados.COMPRA, 'vacio_confirmado');
    const antes = sim.llamadas.filter(l => l.ruta === 'sii-sync' && l.op.metodo === 'POST').length;
    const op = R.opcionesLectura('titular', { leido: new Date().toISOString(), vacios: ['COMPRA'] });
    const res = await Suite.traerRcv({ call: R.crearCall(sim.api), rut: '76.845.123-4', period: '2026-11', permitirSync: op.forzar, forzarSync: op.forzar, esperar: async () => {} });
    assert.strictEqual(sim.llamadas.filter(l => l.ruta === 'sii-sync' && l.op.metodo === 'POST').length, antes, 'no entra al SII');
    assert.strictEqual(res.estado, 'parcial');
    assert.deepStrictEqual(res.faltan.filter(l => op.vaciosPrevios.indexOf(l) < 0), [], 'el lado vacío confirmado no se informa como faltante');
    assert.strictEqual(R.ladoConfirmado(res, 'VENTA'), false, 'tampoco reescribe el IVA');
});

pendientes.then(() => { console.log(ok + ' pruebas correctas en Traer del SII'); });
