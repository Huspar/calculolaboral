/* Pruebas del RCV desde el SII en la Suite v2 (js/suite_v2_sii.js), con un Gateway falso.
 *   node tools/test_suite_sii.js */
'use strict';
const assert = require('assert');
const S = require('../js/suite_v2_sii');
const F = require('../js/contadores_f29');
const Sii = require('../js/contadores_sii');

let ok = 0, cola = Promise.resolve();
function caso(nombre, fn) {
    cola = cola.then(async () => {
        try { await fn(); ok++; console.log('  ok  ' + nombre); }
        catch (e) { console.error('  FALLA  ' + nombre + '\n         ' + (e.stack || e.message).split('\n').slice(0, 3).join('\n         ')); process.exitCode = 1; }
    });
}

const DOCS = [
    { id: 'v1', tipoDoc: 33, folio: 1001, rutContraparte: '76.111.222-3', razonSocialContraparte: 'Cliente Uno SpA', fechaEmision: '2026-11-05', operacion: 'VENTA', estadoContab: 'REGISTRO', tipoTransaccion: '1', montoExento: 0, montoNeto: 1000000, montoIvaRecuperable: 190000, montoTotal: 1190000 },
    { id: 'c1', tipoDoc: 33, folio: 501, rutContraparte: '96.510.220-4', razonSocialContraparte: 'Proveedor Giro SA', fechaEmision: '2026-11-03', operacion: 'COMPRA', estadoContab: 'REGISTRO', tipoTransaccion: '1', montoExento: 0, montoNeto: 400000, montoIvaRecuperable: 76000, montoTotal: 476000 },
    { id: 'c2', tipoDoc: 33, folio: 777, rutContraparte: '76.999.888-1', razonSocialContraparte: 'Proveedor Pendiente', fechaEmision: '2026-11-28', fechaRecepcion: '2026-11-28', operacion: 'COMPRA', estadoContab: 'PENDIENTE', tipoTransaccion: '1', montoExento: 0, montoNeto: 100000, montoIvaRecuperable: 19000, montoTotal: 119000 }
];

// Gateway falso: empresas, estado, espejo por período y jobs que terminan tras N consultas
function gateway(o) {
    const cfg = Object.assign({ empresas: [{ id: 'emp1', rut: '76.543.210-3' }], credencial: true, espejo: [], trasSync: DOCS, jobFinal: 'COMPLETED', pasos: 2, syncStatus: 202 }, o || {});
    const llamadas = [];
    const jobs = {};
    let espejo = cfg.espejo.slice();
    async function call(metodo, ruta, body) {
        llamadas.push(metodo + ' ' + ruta);
        const u = new URL('http://gw' + ruta);
        if (cfg.caido) return null;
        if (u.pathname === '/api/v1/companies') return { ok: true, status: 200, data: { items: cfg.empresas } };
        let m;
        if ((m = /^\/api\/v1\/companies\/([^/]+)\/status$/.exec(u.pathname))) return { ok: true, status: 200, data: { hasCredentials: cfg.credencial } };
        if ((m = /^\/api\/v1\/accounting\/([^/]+)\/rcv$/.exec(u.pathname))) {
            assert.strictEqual(u.searchParams.get('period'), '2026-11');
            const lim = Number(u.searchParams.get('limit')), off = Number(u.searchParams.get('offset'));
            return { ok: true, status: 200, data: { period: '202611', totalCount: espejo.length, documents: espejo.slice(off, off + lim) } };
        }
        if ((m = /^\/api\/v1\/accounting\/([^/]+)\/sync$/.exec(u.pathname))) {
            if (cfg.syncStatus !== 202) return { ok: false, status: cfg.syncStatus, data: { error: cfg.syncStatus === 422 ? 'CREDENTIAL_NOT_FOUND' : 'BOOM' } };
            assert.deepStrictEqual(Object.keys(body).sort(), ['jobType', 'period']);
            const id = 'job' + (Object.keys(jobs).length + 1);
            jobs[id] = { n: 0, tipo: body.jobType };
            return { ok: true, status: 202, data: cfg.sinJobId ? { status: 'QUEUED' } : { jobId: id, status: 'QUEUED' } };
        }
        if ((m = /^\/api\/v1\/accounting\/([^/]+)\/sync\/([^/]+)$/.exec(u.pathname))) {
            const j = jobs[m[2]];
            j.n++;
            const fin = j.n >= cfg.pasos;
            if (fin && cfg.jobFinal === 'COMPLETED') espejo = cfg.trasSync.slice();
            return { ok: true, status: 200, data: { status: fin ? cfg.jobFinal : 'RUNNING', errorCode: fin && cfg.jobFinal === 'FAILED' ? 'SII_LOGIN_FAILED' : null } };
        }
        return { ok: false, status: 404, data: { error: 'NOT_FOUND' } };
    }
    return { call, llamadas, jobs };
}
const BASE = { rut: '76.543.210-3', period: '2026-11', esperar: async () => {}, intervaloMs: 1 };

console.log('RCV desde el SII (Suite v2)');
caso('espejo con datos: se usa sin entrar al SII', async () => {
    const g = gateway({ espejo: DOCS });
    const r = await S.traerRcv(Object.assign({ call: g.call, permitirSync: true }, BASE));
    assert.strictEqual(r.estado, 'ok');
    assert.strictEqual(r.companyId, 'emp1');
    assert.strictEqual(r.rcv.documents.length, 3);
    assert.ok(!g.llamadas.some((l) => /\/sync/.test(l)), 'no debe sincronizar');
});
caso('empresa que no está en el Gateway: no_conectada (busca por RUT en cualquier formato)', async () => {
    const g = gateway({ empresas: [{ id: 'x', rut: '11111111-1' }] });
    assert.strictEqual((await S.traerRcv(Object.assign({ call: g.call, permitirSync: true }, BASE))).estado, 'no_conectada');
    const g2 = gateway({ empresas: [{ id: 'emp9', rut: '76543210-3' }], espejo: DOCS });
    assert.strictEqual((await S.traerRcv(Object.assign({ call: g2.call }, BASE))).companyId, 'emp9');
});
caso('espejo vacío sin permiso de sincronizar: vacio, sin POST', async () => {
    const g = gateway();
    const r = await S.traerRcv(Object.assign({ call: g.call, permitirSync: false }, BASE));
    assert.strictEqual(r.estado, 'vacio');
    assert.ok(!g.llamadas.some((l) => l.indexOf('POST') === 0));
});
caso('espejo vacío: sincroniza compras y ventas, espera y devuelve los documentos', async () => {
    const g = gateway();
    const estados = [];
    const r = await S.traerRcv(Object.assign({ call: g.call, permitirSync: true, onEstado: (t) => estados.push(t) }, BASE));
    assert.strictEqual(r.estado, 'ok');
    assert.strictEqual(r.sincronizado, true);
    assert.deepStrictEqual(Object.values(g.jobs).map((j) => j.tipo), ['RCV_COMPRAS', 'RCV_VENTAS']);
    assert.ok(estados.length >= 3);
});
caso('sin clave guardada: sin_clave y no encola nada', async () => {
    const g = gateway({ credencial: false });
    assert.strictEqual((await S.traerRcv(Object.assign({ call: g.call, permitirSync: true }, BASE))).estado, 'sin_clave');
    assert.ok(!g.llamadas.some((l) => l.indexOf('POST') === 0));
    const g2 = gateway({ syncStatus: 422 });
    assert.strictEqual((await S.traerRcv(Object.assign({ call: g2.call, permitirSync: true }, BASE))).estado, 'sin_clave');
});
caso('job fallido: fallo con el código del Gateway', async () => {
    const g = gateway({ jobFinal: 'FAILED' });
    const r = await S.traerRcv(Object.assign({ call: g.call, permitirSync: true }, BASE));
    assert.deepStrictEqual([r.estado, r.errorCode], ['fallo', 'SII_LOGIN_FAILED']);
});
caso('mes sin movimientos en el SII: sin_movimiento', async () => {
    const g = gateway({ trasSync: [] });
    assert.strictEqual((await S.traerRcv(Object.assign({ call: g.call, permitirSync: true }, BASE))).estado, 'sin_movimiento');
});
caso('jobs que no terminan a tiempo: vacio en curso (no inventa datos)', async () => {
    const g = gateway({ pasos: 99 });
    const r = await S.traerRcv(Object.assign({ call: g.call, permitirSync: true, maxIntentos: 3 }, BASE));
    assert.deepStrictEqual([r.estado, r.enCurso], ['vacio', true]);
});
caso('Gateway caído o sin sesión: sin_conexion', async () => {
    const g = gateway({ caido: true });
    assert.strictEqual((await S.traerRcv(Object.assign({ call: g.call, permitirSync: true }, BASE))).estado, 'sin_conexion');
});
caso('pagina el espejo hasta traer todos los documentos', async () => {
    const muchos = [];
    for (let i = 0; i < 4500; i++) muchos.push(Object.assign({}, DOCS[0], { id: 'v' + i, folio: 2000 + i }));
    const g = gateway({ espejo: muchos });
    const r = await S.traerRcv(Object.assign({ call: g.call }, BASE));
    assert.strictEqual(r.rcv.documents.length, 4500);
    assert.strictEqual(g.llamadas.filter((l) => /\/rcv\?/.test(l)).length, 3);
});
caso('datos inválidos: sin RUT o sin período no llama al Gateway', async () => {
    const g = gateway();
    assert.strictEqual((await S.traerRcv({ call: g.call, rut: '', period: '2026-11' })).estado, 'datos_invalidos');
    assert.strictEqual((await S.traerRcv({ call: g.call, rut: '76.543.210-3', period: 'nov' })).estado, 'datos_invalidos');
    assert.strictEqual(g.llamadas.length, 0);
});
const SOLO_COMPRAS = DOCS.filter((d) => d.operacion === 'COMPRA');
caso('forzarSync: con espejo lleno igual pide compras y ventas al SII y trae lo nuevo', async () => {
    const nuevo = DOCS.concat([Object.assign({}, DOCS[0], { id: 'v2', folio: 1002 })]);
    const g = gateway({ espejo: DOCS, trasSync: nuevo });
    const r = await S.traerRcv(Object.assign({ call: g.call, forzarSync: true }, BASE));
    assert.strictEqual(r.estado, 'ok');
    assert.strictEqual(r.sincronizado, true);
    assert.deepStrictEqual(Object.values(g.jobs).map((j) => j.tipo), ['RCV_COMPRAS', 'RCV_VENTAS']);
    assert.strictEqual(r.rcv.documents.length, 4);
});
caso('espejo solo con compras: pide solo las ventas', async () => {
    const g = gateway({ espejo: SOLO_COMPRAS, trasSync: DOCS });
    const r = await S.traerRcv(Object.assign({ call: g.call, permitirSync: true }, BASE));
    assert.deepStrictEqual(Object.values(g.jobs).map((j) => j.tipo), ['RCV_VENTAS']);
    assert.deepStrictEqual([r.estado, r.lados.VENTA], ['ok', 'datos']);
});
caso('espejo solo con compras sin permiso de sincronizar: parcial, faltan las ventas', async () => {
    const g = gateway({ espejo: SOLO_COMPRAS });
    const r = await S.traerRcv(Object.assign({ call: g.call, permitirSync: false }, BASE));
    assert.deepStrictEqual([r.estado, r.faltan], ['parcial', ['VENTA']]);
    assert.ok(!g.llamadas.some((l) => l.indexOf('POST') === 0));
});
caso('ventas sincronizadas y vacías de verdad: vacio_confirmado y ok', async () => {
    const g = gateway({ espejo: SOLO_COMPRAS, trasSync: SOLO_COMPRAS });
    const r = await S.traerRcv(Object.assign({ call: g.call, permitirSync: true }, BASE));
    assert.deepStrictEqual([r.estado, r.lados.VENTA, r.lados.COMPRA], ['ok', 'vacio_confirmado', 'datos']);
});
caso('job sin número: error, nunca sin_movimiento', async () => {
    const g = gateway({ sinJobId: true, trasSync: [] });
    const r = await S.traerRcv(Object.assign({ call: g.call, permitirSync: true }, BASE));
    assert.strictEqual(r.estado, 'error');
});
caso('un job termina y el otro no: parcial en curso, no sin_movimiento', async () => {
    const g = gateway({ pasos: 99, espejo: SOLO_COMPRAS });
    const r = await S.traerRcv(Object.assign({ call: g.call, permitirSync: true, maxIntentos: 2 }, BASE));
    assert.deepStrictEqual([r.estado, r.enCurso], ['parcial', true]);
});
caso('«Actualizar» con el SII lento: ok con enCurso (lo guardado, no «recién traído»)', async () => {
    const g = gateway({ espejo: DOCS, pasos: 99 });
    const r = await S.traerRcv(Object.assign({ call: g.call, forzarSync: true, maxIntentos: 2 }, BASE));
    assert.deepStrictEqual([r.estado, r.enCurso], ['ok', true]);
});
caso('leerRcv: ventas y compras en REGISTRO al motor F29, pendientes aparte con plazo', () => {
    const l = S.leerRcv({ documents: DOCS }, F, Sii, new Date(2026, 11, 1));
    assert.deepStrictEqual(l.conteo, { ventas: 1, compras: 1, pendientes: 1, reclamados: 0 });
    const f29 = F.calcularF29({ ventas: l.ventas, compras: l.compras, regimen: '14D3', periodo: '2026-11' });
    assert.strictEqual(f29.codigos[538], 190000);
    assert.strictEqual(f29.codigos[537], 76000);
    assert.strictEqual(l.pendientes[0].folio, '777');
    assert.strictEqual(l.pendientes[0].diasRestantes, 5);
});

cola.then(() => console.log('\n' + ok + ' pruebas correctas en RCV desde el SII' + (process.exitCode ? ' (hay fallas)' : '')));
