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

caso('el texto cumple las reglas de venta (sin «oficial», sin promesas, sin abogados) y la clave es opcional', () => {
    const texto = JSON.stringify(R.PASOS).toLowerCase();
    ['evita multas', 'garantiza', 'cumplimiento total', '100%', 'abogado', 'oficial', 'escribe tu clave', 'ingresa tu clave'].forEach(f => assert.ok(texto.indexOf(f) < 0, 'contiene «' + f + '»'));
    const html = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');
    // Desde la fase 4 la clave se pide solo si la persona quiere revisar con el SII: el encabezado lo dice así
    assert.ok(/Revisar con el SII es opcional: solo si lo pides guardamos tu clave tributaria, cifrada/.test(html));
    assert.ok(!/nunca te pide (tu|la) clave/.test(html), 'quedó una promesa de no pedir la clave');
});

caso('la pantalla nunca guarda la clave: solo la lee del campo al enviar, lo vacía y no la deja en almacenamiento ni analítica', () => {
    const js = fs.readFileSync(path.join(__dirname, '..', 'js', 'pyme_ruta_sii.js'), 'utf8');
    assert.ok(!/localStorage|sessionStorage|indexedDB|gtag|dataLayer|console\.log/.test(js), 'usa almacenamiento, analítica o consola');
    // El campo se lee para validar que no esté vacío y una sola vez para enviar, y enseguida se vacía
    const lecturas = js.match(/campo\.value/g) || [];
    assert.strictEqual(lecturas.length, 3);
    assert.ok(/if \(!campo \|\| !campo\.value\.trim\(\)\)/.test(js));
    assert.ok(/var clave = campo \? campo\.value : '';\s*if \(campo\) campo\.value = '';/.test(js));
    // claveTributaria solo aparece en el envío a sii-credenciales y nunca se copia al estado sii
    assert.strictEqual((js.match(/claveTributaria/g) || []).length, 1);
    assert.ok(!/s\.clave|sii\.clave/.test(js));
    // La empresa nueva queda sin sincronización nocturna; la lectura es SITUACION_TRIBUTARIA, a pedido
    assert.ok(/syncEnabled: false/.test(js));
    assert.ok(/jobType: 'SITUACION_TRIBUTARIA'/.test(js));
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

// ---------- Fase 2: consultas al SII, Calendario y pendientes ----------
const PEND = require('../js/pyme_pendientes');
const CONSULTA = { id: 'c1a2b3c4d', codigo: '4109833', tema: 'Ventas sin boleta', fecha: '2026-12-03', insistirEl: '2026-12-17', respondida: '' };

caso('validarRutaSii acepta consultas, las limpia y rechaza las mal formadas', () => {
    let v = V.validarRutaSii({ respuestas: {}, consultas: [Object.assign({}, CONSULTA, { tema: '  Ventas   sin boleta ' })] });
    assert.ok(v.ok);
    assert.deepStrictEqual(v.valor.consultas, [CONSULTA]);
    assert.deepStrictEqual(V.validarRutaSii({}).valor.consultas, []);
    const mal = [
        { consultas: 'x' },
        { consultas: [Object.assign({}, CONSULTA, { codigo: '' })] },
        { consultas: [Object.assign({}, CONSULTA, { tema: 'x'.repeat(121) })] },
        { consultas: [Object.assign({}, CONSULTA, { fecha: '2026-13-01' })] },
        { consultas: [Object.assign({}, CONSULTA, { insistirEl: '2026-12-01' })] },
        { consultas: [Object.assign({}, CONSULTA, { respondida: '2026-11-30' })] },
        { consultas: [Object.assign({}, CONSULTA, { id: 'A!' })] },
        { consultas: [CONSULTA, CONSULTA] },
        { consultas: Array.from({ length: V.MAX_CONSULTAS_SII + 1 }, (x, i) => Object.assign({}, CONSULTA, { id: 'c' + String(100000 + i) })) }
    ];
    mal.forEach((e, i) => { v = V.validarRutaSii(e); assert.ok(!v.ok && v.errores.consultas, 'caso ' + i); });
});

caso('normalizar conserva las consultas; insistir se sugiere a 14 días y solo avisa las sin respuesta vencidas', () => {
    const r = { consultas: [CONSULTA, Object.assign({}, CONSULTA, { id: 'c2', insistirEl: '2026-12-10', respondida: '2026-12-08' }), { id: 'roto' }] };
    assert.strictEqual(R.normalizar(r).consultas.length, 2);
    assert.strictEqual(R.sugerirInsistir('2026-12-03'), '2026-12-17');
    assert.strictEqual(R.sugerirInsistir('2026-12-25'), '2027-01-08');
    assert.deepStrictEqual(R.consultasPorInsistir(r, '2026-12-16'), []);
    assert.deepStrictEqual(R.consultasPorInsistir(r, '2026-12-17').map(c => c.codigo), ['4109833']);
});

caso('eventos del Calendario: F29 según factura, día 28, ventana de régimen y consultas', () => {
    const fer = iso => Fer.esDiaHabil(iso);
    let ev = R.eventosMes({ respuestas: { factura: 'no' } }, '2026-12', fer);
    assert.deepStrictEqual(ev.map(e => e.tipo + ' ' + e.fecha), ['f29 2026-12-14', 'f29-sin 2026-12-28']);
    assert.ok(/noviembre/.test(ev[0].texto));
    ev = R.eventosMes({ respuestas: { factura: 'si' } }, '2026-12', fer);
    assert.strictEqual(ev[0].fecha, '2026-12-21');
    assert.deepStrictEqual(R.eventosMes({ respuestas: { tipo: 'natural' } }, '2026-12', fer), []);
    assert.deepStrictEqual(R.eventosMes({ respuestas: TODAS }, '2027-01', fer).filter(e => e.tipo === 'regimen').map(e => e.fecha), ['2027-01-01']);
    assert.deepStrictEqual(R.eventosMes({ respuestas: TODAS }, '2027-04', fer).filter(e => e.tipo === 'regimen').map(e => e.fecha), ['2027-04-30']);
    assert.deepStrictEqual(R.eventosMes({ respuestas: { tipo: 'natural', factura: 'no' } }, '2027-04', fer).filter(e => e.tipo === 'regimen'), []);
    ev = R.eventosMes({ consultas: [CONSULTA] }, '2026-12', fer);
    assert.deepStrictEqual(ev.map(e => e.tipo + ' ' + e.fecha), ['consulta 2026-12-17']);
    assert.deepStrictEqual(R.eventosMes({ consultas: [Object.assign({}, CONSULTA, { respondida: '2026-12-10' })] }, '2026-12', fer), []);
});

caso('pendientes: F29 desde 7 días antes (aviso a 3 días, urgente el día) y consultas por insistir como aviso', () => {
    // Persona natural sin trabajadores: el usuario típico de la ruta
    const est = (rutaSii) => ({ empresa: { razonSocial: 'X' }, trabajadores: [], rutaSii });
    const de = (hoy, rutaSii) => PEND.pendientes(est(rutaSii), { hoy, F: Fer, ultimoRespaldo: hoy }).filter(p => /^ruta-sii/.test(p.id));
    const ruta = { respuestas: { factura: 'no' } };
    assert.deepStrictEqual(de('2026-12-06', ruta), []);
    let l = de('2026-12-07', ruta);
    assert.strictEqual(l.length, 1);
    assert.strictEqual(l[0].id, 'ruta-sii-f29-2026-11');
    assert.strictEqual(l[0].nivel, 'info');
    assert.ok(/lunes 14 de diciembre/.test(l[0].texto) && /28 de diciembre/.test(l[0].texto), l[0].texto);
    assert.deepStrictEqual(l[0].accion, { tipo: 'primeros-pasos' });
    assert.strictEqual(de('2026-12-11', ruta)[0].nivel, 'aviso');
    assert.strictEqual(de('2026-12-14', ruta)[0].nivel, 'urgente');
    assert.deepStrictEqual(de('2026-12-15', ruta), []);
    assert.deepStrictEqual(de('2026-12-10', { respuestas: {} }), []);
    l = de('2026-12-18', { respuestas: {}, consultas: [CONSULTA] });
    assert.strictEqual(l.length, 1);
    assert.strictEqual(l[0].id, 'ruta-sii-consulta-c1a2b3c4d');
    assert.strictEqual(l[0].nivel, 'aviso');
    assert.ok(/4109833/.test(l[0].titulo) && /3 de diciembre/.test(l[0].texto));
    assert.deepStrictEqual(de('2026-12-18', { respuestas: {}, consultas: [Object.assign({}, CONSULTA, { respondida: '2026-12-17' })] }), []);
});

caso('PUT /ruta-sii guarda las consultas cifradas y las devuelve en el estado', async () => {
    const m = montar();
    const { cookie } = await m.entrar('consultas@ejemplo.cl');
    assert.strictEqual((await escribir(m, { query: { ruta: 'empresa' }, metodo: 'PUT', cookie, body: { empresa: EMPRESA } })).statusCode, 200);
    let r = await escribir(m, { query: { ruta: 'ruta-sii' }, metodo: 'PUT', cookie, body: { rutaSii: { respuestas: { factura: 'no' }, consultas: [CONSULTA] } } });
    assert.strictEqual(r.statusCode, 200);
    const est = (await leer(m, { query: { ruta: 'estado' }, cookie })).json;
    assert.deepStrictEqual(est.rutaSii.consultas, [CONSULTA]);
    assert.ok(JSON.stringify(m.almacen._estado).indexOf('4109833') < 0);
    // Sin el campo «consultas» (una pestaña con la versión anterior) se conservan; con una lista vacía se borran
    r = await escribir(m, { query: { ruta: 'ruta-sii' }, metodo: 'PUT', cookie, body: { rutaSii: { respuestas: { factura: 'si' } } } });
    assert.strictEqual(r.statusCode, 200);
    assert.deepStrictEqual(r.json.rutaSii.consultas, [CONSULTA]);
    assert.deepStrictEqual((await leer(m, { query: { ruta: 'estado' }, cookie })).json.rutaSii.consultas, [CONSULTA]);
    r = await escribir(m, { query: { ruta: 'ruta-sii' }, metodo: 'PUT', cookie, body: { rutaSii: { respuestas: {}, consultas: [] } } });
    assert.deepStrictEqual(r.json.rutaSii.consultas, []);
    r = await escribir(m, { query: { ruta: 'ruta-sii' }, metodo: 'PUT', cookie, body: { rutaSii: { consultas: [Object.assign({}, CONSULTA, { codigo: '' })] } } });
    assert.strictEqual(r.statusCode, 400);
    assert.ok(r.json.errores && r.json.errores.consultas);
});

// ---------- Borrador de consulta (fase 3) ----------
const PROHIBIDAS = ['evita multas', 'garantiza', 'cumplimiento total', '100%', 'abogado', 'oficial', 'escribe tu clave', 'ingresa tu clave', 'undefined', 'null', 'nan', '$0', '$.', ' : ', '..', ',,', ' .', ' ,'];
const RUTAS_PRUEBA = [
    {},
    { respuestas: TODAS },
    { respuestas: { tipo: 'natural', inicio: 'nose', vende: 'nose', canal: 'nose', factura: 'nose', ventasSinBoleta: 'nose' } },
    { respuestas: { tipo: 'empresa', inicio: 'si', vende: 'ambos', canal: 'terreno', factura: 'si', ventasSinBoleta: 'si' }, pasos: { inicio: { fecha: '2026-12-03', nota: '' }, documento: { fecha: '2026-12-03', nota: '' } } }
];
const DATOS_PRUEBA = [
    {},
    { desde: '2026-11', hasta: '2026-08' },
    { hasta: '2026-11' },
    { desde: 'basura', hasta: '2026-13', cantidad: 'abc', monto: '-5', medios: ['bitcoin'] },
    { desde: '2026-10', hasta: '2026-10', cantidad: '1', monto: '1', medios: ['efectivo'] },
    { desde: '2020-01', hasta: '2026-11', cantidad: '9'.repeat(40), monto: '9'.repeat(40), medios: ['transferencia', 'tarjeta', 'efectivo'], otrosIngresos: 'ñ'.repeat(5000), detalle: 'x\n'.repeat(5000) }
];

caso('el borrador nunca pasa los 1.500 caracteres ni deja datos vacíos o palabras prohibidas', () => {
    let peor = 0;
    R.CASOS_CONSULTA.filter(c => c.id !== 'libre').forEach(c => RUTAS_PRUEBA.forEach(ru => DATOS_PRUEBA.forEach(d => {
        const t = R.borradorConsulta(c.id, d, ru);
        assert.ok(t.length > 50, c.id + ': borrador vacío');
        const n = R.largoConsulta(t);
        peor = Math.max(peor, n);
        assert.ok(n <= R.LIMITE_CONSULTA - 300, c.id + ': ' + n + ' caracteres, sin margen');
        const bajo = t.toLowerCase();
        PROHIBIDAS.forEach(f => assert.ok(bajo.indexOf(f) < 0, c.id + ' contiene «' + f + '»:\n' + t));
        assert.ok(/\?/.test(t) && /Consulto:/.test(t), c.id + ': sin preguntas');
        assert.ok(!/\d{1,2}\.\d{3}\.\d{3}-[\dkK]/.test(t), c.id + ': parece un RUT');
    })));
    assert.ok(peor > 900, 'el peor caso debería acercarse al límite (' + peor + ')');
});

caso('el borrador solo afirma lo respondido: «no sé» y sin responder no aparecen', () => {
    const vacio = R.borradorConsulta('ventas-sin-boleta', {}, {});
    const nose = R.borradorConsulta('ventas-sin-boleta', {}, RUTAS_PRUEBA[2]);
    assert.strictEqual(nose, vacio.replace(/^/, 'Soy persona natural.\n\n'));
    assert.ok(!/inicio de actividades|factura|boleta electrónica/.test(vacio));
    const t = R.borradorConsulta('ventas-sin-boleta', { desde: '2026-11', hasta: '2026-08', cantidad: '12', monto: '1234567', medios: ['efectivo', 'transferencia'] }, { respuestas: TODAS });
    assert.ok(/entre agosto de 2026 y noviembre de 2026/.test(t), 'ordena los meses');
    assert.ok(/unas 12 ventas, por un total aproximado de \$1\.234\.567, pagadas por transferencia bancaria y efectivo\./.test(t), t);
    assert.ok(/Tengo inicio de actividades solo para boletas de honorarios\./.test(t));
    assert.ok(!/factura/.test(t), 'factura «no» no se menciona');
    const pasos = R.borradorConsulta('regimen', {}, RUTAS_PRUEBA[3]);
    assert.ok(/Ya hice el inicio de actividades para estas ventas\./.test(pasos) && /Ya puedo emitir boleta electrónica\./.test(pasos), pasos);
    assert.ok(!/\d{2}-\d{2}-\d{4}/.test(pasos), 'la fecha de la marca no se afirma');
    const honor = R.borradorConsulta('regimen', {}, { respuestas: { inicio: 'honorarios' }, pasos: { inicio: { fecha: '2026-12-03', nota: '' } } });
    assert.ok(/Ya hice la ampliación de giro para estas ventas\./.test(honor), honor);
    assert.strictEqual(R.borradorConsulta('libre', { detalle: 'hola' }, {}), '');
    assert.strictEqual(R.borradorConsulta('otro', {}, {}), '');
});

caso('los meses se entienden aunque el navegador muestre el campo como texto', () => {
    [['2026-08', '2026-08'], ['2026-8', '2026-08'], ['08/2026', '2026-08'], ['8-2026', '2026-08'], ['agosto 2026', '2026-08'], ['Agosto de 2026', '2026-08'], ['sept 2026', '2026-09'], ['setiembre 2026', '2026-09'], ['dic. 2026', ''], ['13/2026', ''], ['2026', ''], ['', ''], ['hola', '']]
        .forEach(([e, s]) => assert.strictEqual(R.mesIso(e), s, e));
    const t = R.borradorConsulta('ventas-sin-boleta', { desde: '11/2026', hasta: 'agosto 2026' }, {});
    assert.ok(/entre agosto de 2026 y noviembre de 2026/.test(t), t);
    assert.ok(/^Hice ventas sin emitir boleta\. /.test(R.borradorConsulta('ventas-sin-boleta', { desde: 'x', hasta: 'y' }, {})));
});

caso('el contador cuenta los saltos de línea como dos caracteres', () => {
    assert.strictEqual(R.largoConsulta('ab\ncd'), 6);
    assert.strictEqual(R.largoConsulta(''), 0);
    assert.strictEqual(R.largoConsulta(null), 0);
});

caso('cada caso del borrador apunta a un paso que pide consultar por escrito', () => {
    R.CASOS_CONSULTA.forEach(c => {
        if (!c.paso) return;
        const p = R.PASOS.filter(x => x.id === c.paso)[0];
        assert.ok(p, c.id + ': paso inexistente');
        assert.ok(/por escrito|consulta/i.test(JSON.stringify(p)), c.id + ': el paso no habla de consultar');
    });
});

caso('la pantalla del borrador no guarda el texto ni usa palabras prohibidas', () => {
    const ui = fs.readFileSync(path.join(__dirname, '..', 'js', 'pyme_ruta_sii.js'), 'utf8');
    const bajo = ui.toLowerCase();
    ['evita multas', 'garantiza', '100%', 'abogado', 'oficial', 'localstorage', 'sessionstorage', 'gtag(', 'datalayer'].forEach(f => assert.ok(bajo.indexOf(f) < 0, 'contiene «' + f + '»'));
    const sv = /function soloValidas[\s\S]*?\n        \}/.exec(ui)[0];
    assert.ok(sv.indexOf('bor') < 0, 'soloValidas no debe llevar el borrador');
});

// ---------- Diagnóstico con la situación de Mi SII (fase 4) ----------
const SITUACION = {
    autorizadoDia20: true,
    actividades: [
        { codigo: '749009', descripcion: 'OTRAS ACTIVIDADES PROFESIONALES N.C.P.', categoria: 2, fechaInicio: '2019-03-04' },
        { codigo: '620200', descripcion: 'ACTIVIDADES DE CONSULTORIA DE INFORMATICA', categoria: 1, fechaInicio: '2026-09-16' },
        { codigo: '477399', descripcion: 'VENTA AL POR MENOR DE OTROS PRODUCTOS EN COMERCIOS ESPECIALIZADOS', categoria: 1, fechaInicio: '2026-09-15' }
    ],
    documentos: [{ codigo: '66', fechaAutorizacion: '2019-03-05' }, { codigo: '41', fechaAutorizacion: '2026-11-20' }, { codigo: '39', fechaAutorizacion: '2026-11-20' }],
    domicilios: [{ tipo: 'DOMICILIO', propiedad: 'ARRENDADO SIMPLE' }],
    atributos: [{ codigo: 'NOTI', fechaInicio: '2026-10-01', fechaTermino: null }, { codigo: 'SGMI', fechaInicio: '2026-11-20', fechaTermino: null }],
    regimen: null
};

caso('el diagnóstico propone solo lo que el SII demuestra y nunca el régimen sin dato', () => {
    const d = R.diagnostico(SITUACION, {});
    assert.deepStrictEqual(d.propuestas.map(p => [p.paso, p.fecha]), [['acceso', '2026-10-01'], ['inicio', '2026-09-15'], ['domicilio', ''], ['documento', '2026-11-20']]);
    assert.ok(/«Venta al por menor de otros productos en comercios especializados» desde el 15-09-2026/.test(d.propuestas[1].prueba));
    assert.ok(/boleta exenta electrónica y boleta electrónica el 20-11-2026|boleta electrónica y boleta exenta electrónica el 20-11-2026/.test(d.propuestas[3].prueba), d.propuestas[3].prueba);
    assert.deepStrictEqual(d.respuestas, Object.assign({ inicio: 'si', factura: 'no' }, typeof SITUACION.esPersona === 'boolean' ? { tipo: SITUACION.esPersona ? 'natural' : 'empresa' } : {}));
    assert.strictEqual(d.dia20, true);
    assert.ok(!d.propuestas.some(p => p.paso === 'regimen'));
    d.propuestas.forEach(p => assert.ok(R.IDS.indexOf(p.paso) >= 0, p.paso));
});

caso('el diagnóstico omite pasos ya marcados, reconoce honorarios y el régimen vigente', () => {
    const marcados = { pasos: { acceso: { fecha: '2026-12-01', nota: '' }, documento: { fecha: '2026-11-20', nota: '' } } };
    assert.deepStrictEqual(R.diagnostico(SITUACION, marcados).propuestas.map(p => p.paso), ['inicio', 'domicilio']);
    const soloHonorarios = R.diagnostico({ actividades: [SITUACION.actividades[0]], documentos: [{ codigo: '66', fechaAutorizacion: '2019-03-05' }] }, {});
    assert.deepStrictEqual(soloHonorarios.propuestas, []);
    assert.deepStrictEqual(soloHonorarios.respuestas, { inicio: 'honorarios', factura: 'no' });
    const conRegimen = R.diagnostico(Object.assign({}, SITUACION, { regimen: { codigo: '14TT', descripcion: 'REGIMEN PRO PYME TRANSPARENTE', fechaInicio: '2026-01-01' } }), {});
    assert.ok(conRegimen.propuestas.some(p => p.paso === 'regimen' && /Regimen pro pyme transparente» desde el 01-01-2026/.test(p.prueba)));
    const conFactura = R.diagnostico({ documentos: [{ codigo: '33', fechaAutorizacion: '2026-01-02' }] }, {});
    assert.strictEqual(conFactura.respuestas.factura, 'si');
    assert.strictEqual(R.diagnostico({ esPersona: true }, {}).respuestas.tipo, 'natural');
    assert.strictEqual(R.diagnostico({ esPersona: false }, {}).respuestas.tipo, 'empresa');
    assert.ok(!('tipo' in R.diagnostico({ esPersona: null }, {}).respuestas));
});

caso('el diagnóstico tolera respuestas vacías o raras sin inventar', () => {
    [null, undefined, 'x', {}, { actividades: 'no', documentos: [null, 5], domicilios: [{}], atributos: [{ codigo: 'NOTI', fechaTermino: '2026-01-01' }] }].forEach(s => {
        const d = R.diagnostico(s, {});
        assert.deepStrictEqual(d.propuestas, [], JSON.stringify(s));
        assert.ok(!('inicio' in d.respuestas));
    });
    const texto = JSON.stringify(R.diagnostico(SITUACION, {})).toLowerCase();
    ['undefined', 'null', 'nan', 'oficial', 'garantiza'].forEach(f => assert.ok(texto.indexOf(f) < 0, f));
});

pendientes.then(() => { console.log('\n' + ok + ' pruebas correctas'); });
