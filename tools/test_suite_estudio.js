/* Pruebas del estudio de la Suite Contadores guardado en la cuenta (GET|PUT /api/pyme/estudio), sin base ni red.
 *   node tools/test_suite_estudio.js */
'use strict';
const assert = require('assert');
const crypto = require('crypto');
const A = require('../api/_pyme/auth');
const T = require('../api/_pyme/tokens');
const Est = require('../api/_estudio/datos');
const { crearRutas } = require('../api/_pyme/rutas');
const { crearAlmacenMemoria } = require('./pyme_almacen_memoria');

let ok = 0, pendientes = Promise.resolve();
function caso(nombre, fn) {
    pendientes = pendientes.then(async () => {
        try { await fn(); ok++; console.log('  ok  ' + nombre); }
        catch (e) { console.error('  FALLA  ' + nombre + '\n         ' + (e.stack || e.message).split('\n').slice(0, 3).join('\n         ')); process.exitCode = 1; }
    });
}

const SITIO = 'https://calculolaboral.cl';
const SECRETO = T.secretoDesdeEntorno({ PYME_SESSION_SECRET: crypto.randomBytes(32).toString('base64') });
const JSON_OK = { 'content-type': 'application/json', 'x-cl-pyme': '1', origin: SITIO };

// Cifrado de mentira que deja ver el contexto con que se cifró (debe ser el de la cuenta)
function cifradoFalso() {
    const ctx = [];
    return {
        ctx,
        cifrar: (texto, contexto) => { ctx.push(contexto); return { datos: Buffer.from(contexto + '|' + texto), version: 1 }; },
        descifrar: (datos, version, contexto) => {
            const s = String(datos);
            if (s.indexOf(contexto + '|') !== 0) throw new Error('contexto distinto');
            return s.slice(contexto.length + 1);
        }
    };
}

function montar() {
    const almacen = crearAlmacenMemoria();
    const enviados = [];
    const auth = A.crear({ almacen, secreto: SECRETO, siteUrl: SITIO, enviarCorreo: async (m) => { enviados.push(m); } });
    const filas = new Map();
    const cifrado = cifradoFalso();
    const estudio = Est.crear({
        cifrado,
        consulta: async (texto, params) => {
            if (/^\s*SELECT/i.test(texto)) {
                const f = filas.get(params[0]);
                return f ? [{ datos_cifrados: f.datos, version_clave: f.version, actualizado: '2026-11-30T12:00:00Z' }] : [];
            }
            filas.set(params[0], { datos: params[1], version: params[2] });
            return [];
        }
    });
    const rutas = crearRutas({ auth, env: { VERCEL_ENV: 'production' }, siteUrl: SITIO, estudio });
    return { almacen, auth, enviados, rutas, filas, cifrado };
}

function pedir(rutas, o) {
    const req = { method: o.metodo || 'GET', query: Object.assign({ ruta: 'estudio' }, o.query || {}), headers: o.headers || {}, body: o.body };
    const res = { statusCode: 0, headers: {}, cuerpo: '', setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(c) { this.cuerpo = c || ''; } };
    return Promise.resolve(rutas(req, res)).then(() => { try { res.json = JSON.parse(res.cuerpo); } catch (_) { res.json = null; } return res; });
}

async function entrar(m, email) {
    await pedir(m.rutas, { query: { ruta: 'entrar' }, metodo: 'POST', headers: JSON_OK, body: { email, destino: 'suite' } });
    const t = new URL(m.enviados[m.enviados.length - 1].enlace).searchParams.get('t');
    const r = await pedir(m.rutas, { query: { ruta: 'verificar' }, metodo: 'POST', headers: { origin: SITIO }, body: { t, d: 'suite', acepto: '1' } });
    const cookie = (r.headers['set-cookie'] || '').split(';')[0];
    const s = await m.auth.leerSesion(cookie.split('=')[1]);
    return { cookie, cuentaId: s.cuentaId };
}

const ESTUDIO = {
    v: 1,
    studioName: 'Estudio Silva',
    clients: [{ id: 'cli-1', name: 'Panadería Real SpA', rut: '76.111.222-3', workers: [{ id: 'w1', name: 'Ana', sueldo: 650000 }] }],
    inbox: [{ id: 'in1', title: 'Cartola noviembre.xlsx', state: 'Por revisar' }],
    onboardingDone: { company: true, data: false, mcpOrDoc: false },
    onboardingMinimized: false,
    onboardingHidden: false
};

console.log('Estudio de la Suite en la cuenta');
caso('sin sesión: GET y PUT dan 401 y no se guarda nada', async () => {
    const m = montar();
    assert.strictEqual((await pedir(m.rutas, {})).statusCode, 401);
    assert.strictEqual((await pedir(m.rutas, { metodo: 'PUT', headers: JSON_OK, body: { suite: ESTUDIO } })).statusCode, 401);
    assert.strictEqual(m.filas.size, 0);
});
caso('cuenta nueva: GET devuelve suite null', async () => {
    const m = montar();
    const { cookie } = await entrar(m, 'nuevo@ejemplo.cl');
    const r = await pedir(m.rutas, { headers: { cookie } });
    assert.strictEqual(r.statusCode, 200);
    assert.deepStrictEqual([r.json.ok, r.json.suite, r.json.actualizado], [true, null, null]);
});
caso('PUT guarda cifrado con el contexto de la cuenta y GET lo devuelve igual', async () => {
    const m = montar();
    const { cookie, cuentaId } = await entrar(m, 'silva@ejemplo.cl');
    const put = await pedir(m.rutas, { metodo: 'PUT', headers: Object.assign({ cookie }, JSON_OK), body: { suite: ESTUDIO } });
    assert.strictEqual(put.statusCode, 200);
    assert.ok(put.json.actualizado);
    assert.deepStrictEqual(m.cifrado.ctx, ['estudios:' + cuentaId]);
    const get = await pedir(m.rutas, { headers: { cookie } });
    assert.deepStrictEqual(get.json.suite, ESTUDIO);
    assert.strictEqual(get.json.actualizado, put.json.actualizado);
});
caso('cada cuenta ve solo su estudio', async () => {
    const m = montar();
    const a = await entrar(m, 'a@ejemplo.cl');
    const b = await entrar(m, 'b@ejemplo.cl');
    await pedir(m.rutas, { metodo: 'PUT', headers: Object.assign({ cookie: a.cookie }, JSON_OK), body: { suite: ESTUDIO } });
    const deB = await pedir(m.rutas, { headers: { cookie: b.cookie } });
    assert.strictEqual(deB.json.suite, null);
    // Copiar la fila de A a la cuenta de B la deja ilegible (el cifrado va atado a la cuenta)
    m.filas.set(b.cuentaId, m.filas.get(a.cuentaId));
    const copiada = await pedir(m.rutas, { headers: { cookie: b.cookie } }).catch((e) => ({ statusCode: 500, error: e }));
    assert.ok(copiada.statusCode >= 500 || copiada.error, 'una fila copiada no debe leerse');
});
caso('PUT conserva lo demás de la fila (configuración de webhooks del Gateway)', async () => {
    const m = montar();
    const { cookie, cuentaId } = await entrar(m, 'w@ejemplo.cl');
    const est = Est.crear({ cifrado: m.cifrado, consulta: async (t, p) => { if (/^\s*SELECT/i.test(t)) { const f = m.filas.get(p[0]); return f ? [{ datos_cifrados: f.datos, version_clave: 1 }] : []; } m.filas.set(p[0], { datos: p[1], version: p[2] }); return []; } });
    await est.guardar(cuentaId, { gatewayWebhookConfig: { webhookId: 'wh1', signingSecret: 'secreto' } });
    await pedir(m.rutas, { metodo: 'PUT', headers: Object.assign({ cookie }, JSON_OK), body: { suite: ESTUDIO } });
    const fila = (await est.leer(cuentaId)).datos;
    assert.deepStrictEqual(fila.gatewayWebhookConfig, { webhookId: 'wh1', signingSecret: 'secreto' });
    assert.deepStrictEqual(fila.suite, ESTUDIO);
});
caso('PUT exige el encabezado propio, JSON y origen del sitio', async () => {
    const m = montar();
    const { cookie } = await entrar(m, 'h@ejemplo.cl');
    for (const headers of [{ cookie }, { cookie, 'content-type': 'application/json' }, Object.assign({ cookie }, JSON_OK, { origin: 'https://malo.com' })]) {
        const r = await pedir(m.rutas, { metodo: 'PUT', headers, body: { suite: ESTUDIO } });
        assert.strictEqual(r.statusCode, 403, JSON.stringify(headers));
    }
});
caso('PUT rechaza datos que no son un objeto y estudios de más de 2 MB', async () => {
    const m = montar();
    const { cookie } = await entrar(m, 'x@ejemplo.cl');
    const h = Object.assign({ cookie }, JSON_OK);
    for (const suite of [undefined, null, 'texto', [1, 2], 5]) {
        assert.strictEqual((await pedir(m.rutas, { metodo: 'PUT', headers: h, body: { suite } })).statusCode, 400, JSON.stringify(suite));
    }
    const grande = Object.assign({}, ESTUDIO, { relleno: 'x'.repeat(Est.LIMITE_BYTES + 10) });
    const r = await pedir(m.rutas, { metodo: 'PUT', headers: h, body: { suite: grande } });
    assert.strictEqual(r.statusCode, 413);
    assert.ok(/2 MB/.test(r.json.error));
});
caso('métodos no permitidos dan 405; sin servicio de estudio, 503', async () => {
    const m = montar();
    const { cookie } = await entrar(m, 'y@ejemplo.cl');
    assert.strictEqual((await pedir(m.rutas, { metodo: 'DELETE', headers: Object.assign({ cookie }, JSON_OK) })).statusCode, 405);
    const sin = crearRutas({ auth: m.auth, env: { VERCEL_ENV: 'production' }, siteUrl: SITIO });
    assert.strictEqual((await pedir(sin, { headers: { cookie } })).statusCode, 503);
});
caso('guardar el estudio no deja una fila de actividad por cada guardado automático', async () => {
    const m = montar();
    const { cookie, cuentaId } = await entrar(m, 'z@ejemplo.cl');
    const antes = (await m.auth.listarActividad(cuentaId, 50)).length;
    for (let i = 0; i < 3; i++) await pedir(m.rutas, { metodo: 'PUT', headers: Object.assign({ cookie }, JSON_OK), body: { suite: ESTUDIO } });
    assert.strictEqual((await m.auth.listarActividad(cuentaId, 50)).length, antes);
});

pendientes.then(() => console.log('\n' + ok + ' pruebas correctas en Estudio de la Suite' + (process.exitCode ? ' (hay fallas)' : '')));
