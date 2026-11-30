/* Pruebas del proxy SII de la Suite Contadores (api/studio-proxy.js): node tools/test_studio_proxy.js
 * Sin red ni base: el Gateway y la sesión del Asistente se simulan. */
'use strict';
const assert = require('assert');
const crypto = require('crypto');
const handler = require('../api/studio-proxy');

let ok = 0;
async function caso(nombre, fn) {
    try { await fn(); ok++; console.log('  ok  ' + nombre); }
    catch (e) { console.error('  FALLA  ' + nombre + '\n         ' + (e.stack || e.message)); process.exitCode = 1; }
}

function crearRes() {
    return {
        code: 0, body: null, headers: {},
        setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
        status(c) { this.code = c; return this; },
        json(b) { this.body = b; return this; }
    };
}

function firmar(secreto, payload) {
    const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return p + '.' + crypto.createHmac('sha256', secreto).update(p).digest('base64url');
}

// Asistente Pyme simulado: solo el token "tok-valido" tiene sesión (cuenta cta-1); "tok-renovar" la renueva.
function pymeAuthFalso({ limite = true } = {}) {
    const escrituras = [];
    return {
        escrituras,
        async leerSesion(t) {
            if (t === 'tok-valido') return { autenticado: true, cuentaId: 'cta-1', email: 'a@b.cl' };
            if (t === 'tok-renovar') return { autenticado: true, cuentaId: 'cta-2', renovada: { token: 'tok-renovar', vence: Date.now() + 86400000 } };
            return { autenticado: false };
        },
        async permitirEscritura(cuentaId) { escrituras.push(cuentaId); return limite; }
    };
}

function crearEntorno(opts = {}) {
    const llamadas = [];
    const fetchFn = async (url, o) => {
        llamadas.push({ url, headers: o.headers, method: o.method });
        return { status: 200, headers: { get: () => null }, text: async () => '{"ok":true}' };
    };
    const pymeAuth = opts.pymeAuth || pymeAuthFalso();
    const env = Object.assign({ SII_GATEWAY_API_KEY: 'clave' }, opts.env || {});
    const h = handler.createHandler({ env, fetchFn, pymeAuth });
    async function pedir(req) {
        const res = crearRes();
        await h(Object.assign({ method: 'GET', headers: {}, query: {} }, req), res);
        return res;
    }
    return { pedir, llamadas, pymeAuth };
}

const ORIGEN = 'https://calculolaboral.cl';

(async () => {
    await caso('sin sesión: status dice demo-local y pide /app', async () => {
        const { pedir } = crearEntorno();
        const r = await pedir({ query: { action: 'status' } });
        assert.strictEqual(r.code, 200);
        assert.deepStrictEqual([r.body.authenticated, r.body.mode, r.body.sessionRequired, r.body.loginUrl, r.body.email], [false, 'demo-local', true, '/app', undefined]);
    });

    await caso('sin sesión no se reenvía nada (lectura y escrituras)', async () => {
        const { pedir, llamadas } = crearEntorno();
        assert.strictEqual((await pedir({ query: { path: '/api/v1/me' } })).code, 401);
        assert.strictEqual((await pedir({ method: 'POST', headers: { origin: ORIGEN }, query: { path: '/api/v1/mcp/tokens' }, body: {} })).code, 401);
        assert.strictEqual((await pedir({ method: 'DELETE', headers: { origin: ORIGEN }, query: { path: '/api/v1/companies/abc' } })).code, 401);
        assert.strictEqual(llamadas.length, 0);
    });

    await caso('cookie del Asistente inválida = sin sesión', async () => {
        const { pedir, llamadas } = crearEntorno();
        const r = await pedir({ headers: { cookie: 'cl_pyme=tok-falso' }, query: { path: '/api/v1/me' } });
        assert.strictEqual(r.code, 401);
        assert.strictEqual(llamadas.length, 0);
    });

    await caso('con sesión del Asistente: conectado y la cuenta del Gateway es la del Asistente', async () => {
        const { pedir, llamadas } = crearEntorno();
        const st = await pedir({ headers: { cookie: 'cl_pyme=tok-valido' }, query: { action: 'status' } });
        assert.deepStrictEqual([st.body.authenticated, st.body.mode, st.body.email], [true, 'connected', 'a@b.cl']);
        const r = await pedir({ headers: { cookie: 'otra=1; cl_pyme=tok-valido' }, query: { path: '/api/v1/companies' } });
        assert.strictEqual(r.code, 200);
        assert.strictEqual(llamadas.length, 1);
        assert.strictEqual(llamadas[0].headers['x-account-id'], 'cta-1');
        assert.strictEqual(llamadas[0].headers['x-api-key'], 'clave');
        assert.strictEqual(llamadas[0].url, 'https://connect.calculolaboral.cl/api/v1/companies');
    });

    await caso('escritura con sesión exige Origin propio', async () => {
        const { pedir, llamadas } = crearEntorno();
        const sin = await pedir({ method: 'POST', headers: { cookie: 'cl_pyme=tok-valido' }, query: { path: '/api/v1/mcp/tokens' }, body: {} });
        assert.strictEqual(sin.code, 403);
        const ajeno = await pedir({ method: 'POST', headers: { cookie: 'cl_pyme=tok-valido', origin: 'https://otro-sitio.cl' }, query: { path: '/api/v1/mcp/tokens' }, body: {} });
        assert.strictEqual(ajeno.code, 403);
        assert.strictEqual(llamadas.length, 0);
        const bien = await pedir({ method: 'POST', headers: { cookie: 'cl_pyme=tok-valido', origin: ORIGEN }, query: { path: '/api/v1/mcp/tokens' }, body: { name: 'x' } });
        assert.strictEqual(bien.code, 200);
        assert.strictEqual(llamadas.length, 1);
        assert.strictEqual(llamadas[0].method, 'POST');
    });

    await caso('escritura respeta el límite por hora de la cuenta', async () => {
        const pymeAuth = pymeAuthFalso({ limite: false });
        const { pedir, llamadas } = crearEntorno({ pymeAuth });
        const r = await pedir({ method: 'PUT', headers: { cookie: 'cl_pyme=tok-valido', origin: ORIGEN }, query: { path: '/api/v1/companies/abc/credentials' }, body: {} });
        assert.strictEqual(r.code, 429);
        assert.deepStrictEqual(pymeAuth.escrituras, ['cta-1']);
        assert.strictEqual(llamadas.length, 0);
    });

    await caso('sesión del Asistente renovada: reenvía la cookie cl_pyme', async () => {
        const { pedir } = crearEntorno();
        const r = await pedir({ headers: { cookie: 'cl_pyme=tok-renovar' }, query: { action: 'status' } });
        assert.ok(/^cl_pyme=tok-renovar; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax$/.test(r.headers['set-cookie']));
    });

    await caso('ruta fuera de la lista blanca: 403 aun con sesión', async () => {
        const { pedir, llamadas } = crearEntorno();
        const r = await pedir({ headers: { cookie: 'cl_pyme=tok-valido' }, query: { path: '/api/v1/admin/accounts' } });
        assert.strictEqual(r.code, 403);
        assert.strictEqual(llamadas.length, 0);
    });

    await caso('si leer la sesión falla (sin base): cerrado, no se cae', async () => {
        const pymeAuth = { async leerSesion() { throw new Error('DATABASE_URL no configurada'); } };
        const { pedir, llamadas } = crearEntorno({ pymeAuth });
        const st = await pedir({ headers: { cookie: 'cl_pyme=tok-valido' }, query: { action: 'status' } });
        assert.strictEqual(st.body.authenticated, false);
        assert.strictEqual((await pedir({ headers: { cookie: 'cl_pyme=tok-valido' }, query: { path: '/api/v1/me' } })).code, 401);
        assert.strictEqual(llamadas.length, 0);
    });

    await caso('cl_studio_session firmada sirve solo si trae accountId', async () => {
        const env = { APP_SESSION_SECRET: 's' };
        const { pedir, llamadas } = crearEntorno({ env });
        const sinCuenta = 'cl_studio_session=' + firmar('s', { exp: Date.now() + 60000 });
        assert.strictEqual((await pedir({ headers: { cookie: sinCuenta }, query: { path: '/api/v1/me' } })).code, 401);
        const falsa = 'cl_studio_session=' + firmar('otro', { accountId: 'x' });
        assert.strictEqual((await pedir({ headers: { cookie: falsa }, query: { path: '/api/v1/me' } })).code, 401);
        const buena = 'cl_studio_session=' + firmar('s', { accountId: 'est-9', exp: Date.now() + 60000 });
        assert.strictEqual((await pedir({ headers: { cookie: buena }, query: { path: '/api/v1/me' } })).code, 200);
        assert.strictEqual(llamadas.length, 1);
        assert.strictEqual(llamadas[0].headers['x-account-id'], 'est-9');
    });

    await caso('sin clave del Gateway: 503 aun con sesión', async () => {
        const { pedir } = crearEntorno({ env: { SII_GATEWAY_API_KEY: '' } });
        const r = await pedir({ headers: { cookie: 'cl_pyme=tok-valido' }, query: { path: '/api/v1/me' } });
        assert.strictEqual(r.code, 503);
    });

    console.log(`\n${ok} casos ok`);
})();
