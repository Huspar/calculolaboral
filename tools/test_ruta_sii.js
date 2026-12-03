// Pruebas de «Primeros pasos SII» (contenido, reglas, plazo del F29, validación y guardado cifrado): node tools/test_ruta_sii.js
'use strict';
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const R = require('../js/ruta_sii_pasos');
const Fer = require('../js/feriados_cl');
const V = require('../api/_pyme/validar');
const A = require('../api/_pyme/auth');
const T = require('../api/_pyme/tokens');
const Cif = require('../api/_pyme/cifrado');
const D = require('../api/_pyme/datos');
const PERM = require('../api/_pyme/permisos');
const Rut = require('../js/rut_cl');
const { crearRutas } = require('../api/_pyme/rutas');
const { crearAlmacenMemoria } = require('./pyme_almacen_memoria');

let ok = 0, pendientes = Promise.resolve();
function caso(nombre, fn) {
    pendientes = pendientes.then(async () => {
        try { await fn(); ok++; console.log('  ok  ' + nombre); } catch (e) { console.error('  FALLA  ' + nombre + '\n         ' + (e.stack || e.message).split('\n').slice(0, 4).join('\n         ')); process.exitCode = 1; }
    });
}

const TODAS = { tipo: 'natural', inicio: 'honorarios', vende: 'productos', canal: 'internet', factura: 'no', ventasSinBoleta: 'si' };

// ---------- Contenido ----------
caso('los ids de los pasos y las opciones coinciden con la validación del servidor', () => {
    assert.deepStrictEqual(R.IDS, V.IDS_PASOS_RUTA_SII);
    const opciones = {};
    R.PREGUNTAS.forEach(q => { opciones[q.id] = q.opciones.map(o => o[0]); });
    assert.deepStrictEqual(opciones, V.PREGUNTAS_RUTA_SII);
});

caso('cada paso tiene sus partes, y las fuentes llevan enlace y fecha de revisión', () => {
    assert.strictEqual(R.PASOS.length, 10);
    R.PASOS.forEach(p => {
        ['titulo', 'que', 'porque', 'demora'].forEach(k => assert.ok(typeof p[k] === 'string' && p[k].length > 10, p.id + '.' + k));
        assert.ok(Array.isArray(p.como) && p.como.length, p.id + '.como');
        p.fuentes.forEach(f => {
            assert.ok(/^https:\/\/(www\.bcn\.cl|www\.sii\.cl)\//.test(f.url), p.id + ': fuente fuera de BCN o sii.cl');
            assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(f.revisada), p.id + ': fuente sin fecha');
        });
        if (p.id !== 'sin-boleta') assert.ok(p.fuentes.length, p.id + ' sin fuente');
    });
});

caso('el texto cumple las reglas de venta (sin «oficial», sin promesas, sin abogados) y nunca pide la clave', () => {
    const texto = JSON.stringify(R.PASOS).toLowerCase();
    ['evita multas', 'garantiza', 'cumplimiento total', '100%', 'abogado', 'oficial', 'escribe tu clave', 'ingresa tu clave'].forEach(f => assert.ok(texto.indexOf(f) < 0, 'contiene «' + f + '»'));
    const html = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');
    assert.ok(/nunca te pide tu clave tributaria/.test(html));
});

// ---------- Reglas ----------
caso('sin respuestas todo aplica salvo «si ya vendiste sin boleta»; nada está hecho', () => {
    const e = R.estados({});
    assert.strictEqual(e['sin-boleta'], 'no_aplica');
    assert.strictEqual(e.inicio, 'pendiente');
    const r = R.resumen({});
    assert.deepStrictEqual([r.total, r.hechos, r.completa, r.respondida], [9, 0, false, false]);
    assert.strictEqual(r.siguiente.id, 'acceso');
});

caso('las respuestas encienden y apagan pasos', () => {
    assert.strictEqual(R.estados({ respuestas: TODAS })['sin-boleta'], 'pendiente');
    assert.strictEqual(R.estados({ respuestas: Object.assign({}, TODAS, { inicio: 'si' }) }).inicio, 'no_aplica');
    assert.strictEqual(R.estados({ respuestas: Object.assign({}, TODAS, { inicio: 'nose' }) }).inicio, 'pendiente');
    assert.strictEqual(R.resumen({ respuestas: TODAS }).total, 10);
    assert.strictEqual(R.resumen({ respuestas: TODAS }).respondida, true);
});

caso('un paso marcado cuenta como hecho aunque no aplique, y el resumen avanza al siguiente', () => {
    const ruta = { respuestas: Object.assign({}, TODAS, { inicio: 'si' }), pasos: { acceso: { fecha: '2026-12-03', nota: '' }, inicio: { fecha: '2026-12-03', nota: 'trámite 5084' } } };
    const e = R.estados(ruta), r = R.resumen(ruta);
    assert.strictEqual(e.inicio, 'hecho');
    assert.strictEqual(r.hechos, 2);
    assert.strictEqual(r.total, 10);
    assert.strictEqual(r.siguiente.id, 'domicilio');
});

caso('normalizar descarta respuestas, pasos y fechas desconocidas', () => {
    const n = R.normalizar({ respuestas: { tipo: 'marciano', canal: 'local' }, pasos: { nada: { fecha: '2026-12-03' }, f29: { fecha: 'ayer' }, regimen: { fecha: '2026-12-01', nota: 'Pro Pyme' } } });
    assert.strictEqual(n.respuestas.tipo, '');
    assert.strictEqual(n.respuestas.canal, 'local');
    assert.deepStrictEqual(Object.keys(n.pasos), ['regimen']);
});

caso('con todos los pasos que aplican hechos, la ruta queda completa', () => {
    const pasos = {};
    R.IDS.forEach(id => { if (id !== 'sin-boleta') pasos[id] = { fecha: '2026-12-03', nota: '' }; });
    const r = R.resumen({ respuestas: Object.assign({}, TODAS, { ventasSinBoleta: 'no' }), pasos });
    assert.strictEqual(r.completa, true);
    assert.strictEqual(r.siguiente, null);
});

// ---------- Plazo del F29 ----------
const habil = iso => Fer.esDiaHabil(iso);
caso('F29 de noviembre 2026 sin factura: el 12 de diciembre es sábado y pasa al lunes 14', () => {
    const p = R.plazoF29('2026-11', 'no', habil);
    assert.deepStrictEqual([p.dia, p.base, p.fecha, p.corrida, p.feriadosRevisados], [12, '2026-12-12', '2026-12-14', true, true]);
});
caso('con factura el día es el 20 (domingo 20-dic pasa al lunes 21); «no sé» usa el 12', () => {
    assert.strictEqual(R.plazoF29('2026-11', 'si', habil).fecha, '2026-12-21');
    assert.strictEqual(R.plazoF29('2026-11', 'nose', habil).dia, 12);
    assert.strictEqual(R.plazoF29('2026-11', '', habil).dia, 12);
});
caso('el F29 de diciembre vence en enero del año siguiente y salta feriados', () => {
    const p = R.plazoF29('2026-12', 'no', habil);
    assert.strictEqual(p.base, '2027-01-12');
    assert.strictEqual(p.fecha, '2027-01-12');
    // 12-oct-2026 es lunes feriado (Encuentro de Dos Mundos): el F29 de septiembre pasa al martes 13
    assert.strictEqual(R.plazoF29('2026-09', 'no', habil).fecha, '2026-10-13');
});
caso('sin calendario de feriados del año, corre solo por fin de semana y lo avisa', () => {
    const p = R.plazoF29('2030-01', 'no', habil);
    assert.strictEqual(p.feriadosRevisados, false);
    assert.strictEqual(p.fecha, '2030-02-12');
    assert.strictEqual(R.plazoF29('mal', 'no', habil), null);
});

// ---------- Validación ----------
caso('validarRutaSii acepta lo correcto y limpia la nota', () => {
    const v = V.validarRutaSii({ respuestas: { tipo: 'natural' }, pasos: { inicio: { fecha: '2026-12-03', nota: '  trámite   5084 ' } }, ocultaEnInicio: true });
    assert.ok(v.ok);
    assert.strictEqual(v.valor.respuestas.tipo, 'natural');
    assert.strictEqual(v.valor.respuestas.canal, '');
    assert.deepStrictEqual(v.valor.pasos.inicio, { fecha: '2026-12-03', nota: 'trámite 5084' });
    assert.strictEqual(v.valor.ocultaEnInicio, true);
});
caso('validarRutaSii rechaza opciones, pasos, fechas y notas inválidas', () => {
    assert.ok(!V.validarRutaSii(null).ok);
    assert.ok(!V.validarRutaSii([]).ok);
    assert.ok(V.validarRutaSii({ respuestas: { tipo: 'marciano' } }).errores.tipo);
    assert.ok(V.validarRutaSii({ pasos: { inventado: { fecha: '2026-12-03' } } }).errores.pasos);
    assert.ok(V.validarRutaSii({ pasos: { f29: { fecha: '2026-13-40' } } }).errores.pasos);
    assert.ok(V.validarRutaSii({ pasos: { f29: {} } }).errores.pasos);
    assert.ok(V.validarRutaSii({ pasos: { f29: { fecha: '2026-12-03', nota: 'x'.repeat(201) } } }).errores.pasos);
    assert.ok(V.validarRutaSii({ ocultaEnInicio: 'sí' }).errores.ocultaEnInicio);
});
caso('la ruta exige el permiso de editar fichas (lectura no puede guardar)', () => {
    assert.strictEqual(PERM.accionDe('ruta-sii', 'PUT'), 'ficha_editar');
    assert.ok(!PERM.permitir('lectura', 'ficha_editar'));
});

// ---------- Guardado ----------
const SITIO = 'https://calculolaboral.cl';
const JSON_OK = { 'content-type': 'application/json', 'x-cl-pyme': '1', origin: SITIO };
function rutValido(cuerpo) {
    let s = 0, m = 2;
    for (let i = String(cuerpo).length - 1; i >= 0; i--) { s += +String(cuerpo)[i] * m; m = m === 7 ? 2 : m + 1; }
    const r = 11 - (s % 11);
    return Rut.formatear(cuerpo + (r === 11 ? '0' : r === 10 ? 'K' : String(r)));
}
const EMPRESA = { razonSocial: 'Tienda Ejemplo', rut: rutValido(12345678), representante: 'Ana Pérez', direccion: 'Calle 1', comuna: 'Temuco' };
function montar() {
    const reloj = { t: Date.parse('2026-12-03T15:00:00Z') };
    const almacen = crearAlmacenMemoria();
    const secreto = T.secretoDesdeEntorno({ PYME_SESSION_SECRET: crypto.randomBytes(32).toString('base64') });
    const cifrado = Cif.crear(Cif.clavesDesdeEntorno({ PYME_DATA_KEY: crypto.randomBytes(32).toString('base64') }));
    const enviados = [];
    const auth = A.crear({ almacen, secreto, siteUrl: SITIO, ahora: () => reloj.t, enviarCorreo: async m => { enviados.push(m); } });
    const datos = D.crear({ almacen, cifrado, ahora: () => reloj.t });
    const rutas = crearRutas({ auth, datos, env: { VERCEL_ENV: 'production' }, siteUrl: SITIO });
    async function entrar(correo) {
        await auth.solicitarAcceso({ email: correo, ip: '10.0.0.9' });
        const token = new URL(enviados[enviados.length - 1].enlace).searchParams.get('t');
        const r = await auth.completar({ token, acepto: true, ip: '10.0.0.9' });
        return { cookie: 'cl_pyme=' + r.sesion.token };
    }
    return { almacen, rutas, entrar };
}
function pedir(rutas, o) {
    const req = { method: o.metodo || 'GET', query: o.query || {}, headers: o.headers || {}, body: o.body };
    const res = { statusCode: 0, headers: {}, cuerpo: '', setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(c) { this.cuerpo = c || ''; } };
    return Promise.resolve(rutas(req, res)).then(() => { try { res.json = JSON.parse(res.cuerpo); } catch (e) { res.json = null; } return res; });
}
const escribir = (m, o) => pedir(m.rutas, { ...o, headers: { ...JSON_OK, cookie: o.cookie } });
const leer = (m, o) => pedir(m.rutas, { ...o, headers: { cookie: o.cookie } });

caso('PUT /ruta-sii: pide empresa, guarda cifrado, aparece en el estado y en el respaldo, y editar la empresa la conserva', async () => {
    const m = montar();
    const { cookie } = await m.entrar('ruta@ejemplo.cl');
    const carga = { respuestas: TODAS, pasos: { inicio: { fecha: '2026-12-03', nota: 'trámite 5084' } } };

    let r = await escribir(m, { query: { ruta: 'ruta-sii' }, metodo: 'PUT', cookie, body: { rutaSii: carga } });
    assert.strictEqual(r.statusCode, 409);

    assert.strictEqual((await escribir(m, { query: { ruta: 'empresa' }, metodo: 'PUT', cookie, body: { empresa: EMPRESA } })).statusCode, 200);
    let est = (await leer(m, { query: { ruta: 'estado' }, cookie })).json;
    assert.strictEqual(est.rutaSii, null);
    assert.strictEqual(est.empresa.rutaSii, undefined);

    r = await escribir(m, { query: { ruta: 'ruta-sii' }, metodo: 'PUT', cookie, body: { rutaSii: carga } });
    assert.strictEqual(r.statusCode, 200);
    assert.strictEqual(r.json.rutaSii.pasos.inicio.nota, 'trámite 5084');


    est = (await leer(m, { query: { ruta: 'estado' }, cookie })).json;
    assert.strictEqual(est.rutaSii.respuestas.canal, 'internet');
    assert.strictEqual(est.empresa.rutaSii, undefined);

    assert.strictEqual((await escribir(m, { query: { ruta: 'empresa' }, metodo: 'PUT', cookie, body: { empresa: Object.assign({}, EMPRESA, { comuna: 'Villarrica' }) } })).statusCode, 200);
    est = (await leer(m, { query: { ruta: 'estado' }, cookie })).json;
    assert.strictEqual(est.empresa.comuna, 'Villarrica');
    assert.strictEqual(est.rutaSii.pasos.inicio.fecha, '2026-12-03');

    const exp = (await leer(m, { query: { ruta: 'exportar' }, cookie })).json;
    assert.strictEqual(exp.rutaSii.pasos.inicio.nota, 'trámite 5084');
    // Cifrada: la nota no aparece legible en lo que guarda el almacén
    assert.ok(JSON.stringify(m.almacen._estado).indexOf('5084') < 0);

    r = await escribir(m, { query: { ruta: 'ruta-sii' }, metodo: 'PUT', cookie, body: { rutaSii: { pasos: { nada: { fecha: '2026-12-03' } } } } });
    assert.strictEqual(r.statusCode, 400);
    r = await leer(m, { query: { ruta: 'ruta-sii' }, cookie });
    assert.strictEqual(r.statusCode, 405);
});

pendientes.then(() => { console.log('\n' + ok + ' pruebas correctas'); });
