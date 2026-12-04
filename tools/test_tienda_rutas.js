// Funciones de Vercel y enrutador de la tienda: node tools/test_tienda_rutas.js
// - api/ no pasa del límite del plan Hobby (12 funciones).
// - Cada URL pública de la tienda tiene su reescritura en vercel.json y llega a un manejador.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
let ok = 0, pendientes = Promise.resolve();
function caso(nombre, fn) {
    pendientes = pendientes.then(async () => {
        try { await fn(); ok++; console.log('  ok  ' + nombre); } catch (e) { console.error('  FALLA  ' + nombre + '\n         ' + (e.stack || e.message).split('\n').slice(0, 4).join('\n         ')); process.exitCode = 1; }
    });
}

// Lo que Vercel cuenta como función: todo .js bajo api/ salvo carpetas o archivos que empiezan con «_»
function funciones(dir, rel) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => {
        if (d.name.startsWith('_') || d.name.startsWith('.')) return [];
        const r = rel ? rel + '/' + d.name : d.name;
        if (d.isDirectory()) return funciones(path.join(dir, d.name), r);
        return d.name.endsWith('.js') ? [r] : [];
    });
}

const vercel = JSON.parse(fs.readFileSync(path.join(RAIZ, 'vercel.json'), 'utf8'));
const tienda = require('../api/tienda');

function respuesta() {
    return {
        statusCode: 0, headers: {}, cuerpo: undefined,
        setHeader(k, v) { this.headers[k] = v; },
        status(c) { this.statusCode = c; return this; },
        json(o) { this.cuerpo = o; this.headers['Content-Type'] = 'application/json'; return this; },
        send(c) { this.cuerpo = c; return this; },
        end() { return this; }
    };
}

caso('api/ tiene como máximo 12 funciones (plan Hobby de Vercel)', () => {
    const lista = funciones(path.join(RAIZ, 'api'), '');
    console.log('       funciones: ' + lista.length + ' → ' + lista.join(', '));
    assert.ok(lista.length <= 12, 'hay ' + lista.length + ' funciones');
});

caso('cada URL de la tienda se reescribe a /api/tienda y llega a un manejador', () => {
    const urls = ['checkout', 'download', 'flow-return', 'unlock'];
    for (const u of urls) {
        assert.ok(!fs.existsSync(path.join(RAIZ, 'api', u + '.js')), 'api/' + u + '.js no debe existir: la reescritura no se aplicaría');
        const r = (vercel.rewrites || []).find(x => x.source === '/api/' + u);
        assert.ok(r, 'falta la reescritura de /api/' + u);
        const dest = new URL(r.destination, 'https://calculolaboral.cl');
        assert.strictEqual(dest.pathname, '/api/tienda');
        assert.strictEqual(dest.searchParams.get('tienda'), u);
        assert.strictEqual(typeof tienda.RUTAS[u], 'function', 'sin manejador para ' + u);
    }
    // Ninguna reescritura apunta a una ruta de la tienda que no exista
    (vercel.rewrites || []).filter(x => x.destination.indexOf('/api/tienda') === 0).forEach(x => {
        const t = new URL(x.destination, 'https://calculolaboral.cl').searchParams.get('tienda');
        assert.ok(tienda.RUTAS[t], x.destination);
    });
});

caso('el enrutador quita su parámetro, despacha y responde 404 a lo desconocido', async () => {
    let res = respuesta();
    await tienda({ method: 'GET', query: { tienda: 'nada' }, headers: {} }, res);
    assert.strictEqual(res.statusCode, 404);
    res = respuesta();
    await tienda({ method: 'GET', query: {}, headers: {} }, res);
    assert.strictEqual(res.statusCode, 404);
    // download con verify=1 y sin firma: 403 en JSON (si se perdieran los parámetros originales respondería texto)
    const q = { tienda: 'download', verify: '1', p: 'x' };
    res = respuesta();
    await tienda({ method: 'GET', query: q, headers: {} }, res);
    assert.strictEqual(res.statusCode, 403);
    assert.deepStrictEqual(res.cuerpo, { ok: false, error: 'Enlace de descarga no válido o vencido.' });
    assert.ok(!('tienda' in q));
    // unlock por GET: 405, igual que antes
    res = respuesta();
    await tienda({ method: 'GET', query: { tienda: 'unlock' }, headers: {} }, res);
    assert.strictEqual(res.statusCode, 405);
});

caso('los crons apuntan a funciones que existen', () => {
    const lista = funciones(path.join(RAIZ, 'api'), '');
    for (const c of vercel.crons || []) {
        const p = c.path.replace(/^\/api\//, '');
        const existe = lista.indexOf(p + '.js') >= 0 || (p.startsWith('pyme/') && lista.indexOf('pyme/[ruta].js') >= 0);
        assert.ok(existe, c.path);
    }
});

pendientes.then(() => console.log('\n' + ok + ' pruebas correctas' + (process.exitCode ? ' (hay fallas)' : '')));
