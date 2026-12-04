// Finanzas en la cuenta: cola de guardado del navegador y subida única, contra el almacén en memoria.
// node tools/test_pyme_finanzas_cuenta.js
'use strict';
const assert = require('assert');
const crypto = require('crypto');
const A = require('../api/_pyme/auth');
const T = require('../api/_pyme/tokens');
const Cif = require('../api/_pyme/cifrado');
const D = require('../api/_pyme/datos');
const Rut = require('../js/rut_cl');
const F = require('../js/pyme_finanzas');
const { crearAlmacenMemoria } = require('./pyme_almacen_memoria');

let ok = 0, pendientes = Promise.resolve();
function caso(nombre, fn) {
    pendientes = pendientes.then(async () => {
        try { await fn(); ok++; console.log('  ok  ' + nombre); } catch (e) { console.error('  FALLA  ' + nombre + '\n         ' + (e.stack || e.message).split('\n').slice(0, 4).join('\n         ')); process.exitCode = 1; }
    });
}

const SITIO = 'https://calculolaboral.cl';
const rutValido = (cuerpo) => {
    let s = 0, m = 2;
    for (let i = String(cuerpo).length - 1; i >= 0; i--) { s += +String(cuerpo)[i] * m; m = m === 7 ? 2 : m + 1; }
    const r = 11 - (s % 11);
    return Rut.formatear(cuerpo + (r === 11 ? '0' : r === 10 ? 'K' : String(r)));
};
const EMPRESA = { razonSocial: 'Panadería La Espiga Ltda.', rut: rutValido(76845123), representante: 'Manuel Lagos', direccion: 'Av. Principal 123', comuna: 'Temuco' };

async function montar(opciones) {
    const reloj = { t: Date.parse('2026-12-04T15:00:00Z') };
    const almacen = crearAlmacenMemoria(opciones);
    const secreto = T.secretoDesdeEntorno({ PYME_SESSION_SECRET: crypto.randomBytes(32).toString('base64') });
    const cifrado = Cif.crear(Cif.clavesDesdeEntorno({ PYME_DATA_KEY: crypto.randomBytes(32).toString('base64') }));
    const enviados = [];
    const auth = A.crear({ almacen, secreto, siteUrl: SITIO, ahora: () => reloj.t, enviarCorreo: async m => { enviados.push(m); } });
    const datos = D.crear({ almacen, cifrado, ahora: () => reloj.t });
    await auth.solicitarAcceso({ email: 'caja@ejemplo.cl', ip: '10.0.0.1' });
    const token = new URL(enviados[enviados.length - 1].enlace).searchParams.get('t');
    const r = await auth.completar({ token, acepto: true, ip: '10.0.0.1' });
    const sesion = await auth.leerSesion(r.sesion.token);
    const cuenta = { cuentaId: sesion.cuentaId, email: sesion.email };
    await datos.guardarEmpresa(cuenta, EMPRESA);
    // Igual que api() de app_pyme: { ok, estado, datos }
    const llamadas = [];
    const enviar = async (fila) => {
        llamadas.push(fila);
        const x = await datos.guardarFinanzas(cuenta, JSON.parse(JSON.stringify(fila)));
        return x.ok ? { ok: true, estado: 200, datos: x } : { ok: false, estado: x.estado, datos: x };
    };
    return { datos, cuenta, enviar, llamadas, almacen };
}

// Temporizadores manuales: nada corre hasta llamar a correr()
function reloj() {
    const cola = [];
    return {
        programar: (fn, ms) => { const t = { fn, ms, vivo: true }; cola.push(t); return t; },
        cancelar: (t) => { if (t) t.vivo = false; },
        esperas: () => cola.filter(t => t.vivo).map(t => t.ms),
        async correr() {
            for (let vuelta = 0; vuelta < 20; vuelta++) {
                const listos = cola.splice(0).filter(t => t.vivo);
                if (!listos.length) { await new Promise(r => setImmediate(r)); if (!cola.some(t => t.vivo)) return; continue; }
                listos.forEach(t => t.fn());
                await new Promise(r => setImmediate(r));
                await new Promise(r => setImmediate(r));
            }
        }
    };
}
const tick = () => new Promise(r => setImmediate(r));

console.log('Cola de guardado');

caso('junta los cambios seguidos en un solo envío y sigue la revisión del servidor', async () => {
    const m = await montar();
    const t = reloj();
    const c = F.crearColaGuardado({ enviar: m.enviar, programar: t.programar, cancelar: t.cancelar });
    c.encolar('2026-11', { cobranzas: [{ id: 'a' }] });
    c.encolar('2026-11', { cobranzas: [{ id: 'a' }, { id: 'b' }] });
    c.encolar('2026-11', { cobranzas: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
    assert.deepStrictEqual(c.pendientes(), ['2026-11']);
    await t.correr();
    assert.strictEqual(m.llamadas.length, 1, 'un solo PUT');
    assert.strictEqual(m.llamadas[0].revision, 0);
    assert.strictEqual(c.revision('2026-11'), 1);
    assert.deepStrictEqual(c.pendientes(), []);
    // Otro cambio parte de la revisión 1
    c.encolar('2026-11', { cobranzas: [] });
    await t.correr();
    assert.deepStrictEqual(m.llamadas.map(x => x.revision), [0, 1]);
    assert.strictEqual(c.revision('2026-11'), 2);
    const f = await m.datos.finanzas(m.cuenta, {});
    assert.deepStrictEqual(f.filas.map(x => [x.periodo, x.revision, x.datos.cobranzas.length]), [['2026-11', 2, 0]]);
});

caso('un cambio que llega con el envío en vuelo sale después, con la revisión nueva', async () => {
    const m = await montar();
    let soltar;
    const lento = (fila) => new Promise(r => { soltar = () => r(m.enviar(fila)); });
    const t = reloj();
    const c = F.crearColaGuardado({ enviar: lento, programar: t.programar, cancelar: t.cancelar });
    c.encolar('base', { regimen: '14A' });
    await t.correr();
    assert.ok(c.estado('base').enVuelo);
    c.encolar('base', { regimen: '14D8' });
    await t.correr();
    assert.strictEqual(m.llamadas.length, 0, 'no sale un segundo envío mientras el primero está en vuelo');
    soltar(); await tick(); await tick(); await tick();
    await t.correr();
    soltar(); await tick(); await tick(); await tick();
    assert.deepStrictEqual(m.llamadas.map(x => [x.revision, x.datos.regimen]), [[0, '14A'], [1, '14D8']]);
    assert.strictEqual(c.revision('base'), 2);
    assert.deepStrictEqual(c.pendientes(), []);
});

caso('dos pestañas en el mismo mes: la segunda queda bloqueada por conflicto y no reintenta', async () => {
    const m = await montar();
    const t = reloj();
    const avisos = [];
    const a = F.crearColaGuardado({ enviar: m.enviar, programar: t.programar, cancelar: t.cancelar });
    const b = F.crearColaGuardado({ enviar: m.enviar, programar: t.programar, cancelar: t.cancelar, alCambiar: (p, e) => avisos.push(e) });
    a.encolar('2026-11', { pagos: [{ id: 'a' }] });
    await t.correr();
    b.encolar('2026-11', { pagos: [{ id: 'b' }] });
    await t.correr();
    assert.ok(b.bloqueada('2026-11'));
    assert.strictEqual(b.estado('2026-11').bloqueo.codigo, 'conflicto');
    assert.ok(avisos.some(e => e.bloqueo && e.bloqueo.codigo === 'conflicto'));
    assert.deepStrictEqual(t.esperas(), [], 'no queda un reintento agendado');
    b.encolar('2026-11', { pagos: [{ id: 'b2' }] });
    await t.correr();
    assert.strictEqual(m.llamadas.length, 2, 'bloqueada: no manda más');
    // Lo guardado es lo de la primera pestaña
    const f = await m.datos.finanzas(m.cuenta, {});
    assert.strictEqual(f.filas[0].datos.pagos[0].id, 'a');
    // Tras recargar la fila, sigue desde la revisión del servidor
    b.reiniciar('2026-11', f.filas[0].revision);
    b.encolar('2026-11', { pagos: [{ id: 'a' }, { id: 'b' }] });
    await t.correr();
    assert.strictEqual(b.revision('2026-11'), 2);
});

caso('sin conexión reintenta con espera creciente; con 403 o 400 se detiene', async () => {
    const m = await montar();
    const t = reloj();
    let caidas = 2;
    const enviar = (fila) => caidas-- > 0 ? Promise.resolve({ ok: false, estado: 0, datos: { error: 'sin red' } }) : m.enviar(fila);
    const c = F.crearColaGuardado({ enviar, programar: t.programar, cancelar: t.cancelar, espera: 10 });
    c.encolar('2026-10', { movimientos: [] });
    assert.deepStrictEqual(t.esperas(), [10], 'primer intento tras la espera para juntar cambios');
    await t.correr();
    assert.strictEqual(c.revision('2026-10'), 1, 'guardó al tercer intento');
    assert.ok(!c.estado('2026-10').error);

    const prohibido = F.crearColaGuardado({ enviar: () => Promise.resolve({ ok: false, estado: 403, datos: { codigo: 'sin_permiso', error: 'No' } }), programar: t.programar, cancelar: t.cancelar });
    prohibido.encolar('2026-10', { pagos: [] });
    await t.correr();
    assert.strictEqual(prohibido.estado('2026-10').bloqueo.codigo, 'sin_permiso');
    assert.deepStrictEqual(prohibido.pendientes(), ['2026-10'], 'el cambio sigue marcado como no guardado');

    const grande = { movimientos: [{ glosa: 'x'.repeat(600 * 1024) }] };
    const c2 = F.crearColaGuardado({ enviar: m.enviar, programar: t.programar, cancelar: t.cancelar });
    c2.encolar('2026-09', grande);
    await t.correr();
    assert.strictEqual(c2.estado('2026-09').bloqueo.estado, 400);
    assert.ok(/KB/.test(c2.estado('2026-09').bloqueo.error));
});

caso('la espera entre reintentos crece y se queda en el máximo', async () => {
    const esperas = [];
    let n = 0;
    const c3 = F.crearColaGuardado({
        enviar: () => Promise.resolve({ ok: false, estado: 503, datos: {} }),
        programar: (fn, ms) => { esperas.push(ms); if (++n < 6) setImmediate(fn); return {}; },
        cancelar: () => {}, espera: 1, reintentos: [5, 15, 60]
    });
    c3.encolar('2026-08', {});
    for (let i = 0; i < 20; i++) await tick();
    assert.deepStrictEqual(esperas.slice(0, 6), [1, 5, 15, 60, 60, 60]);
    assert.ok(c3.estado('2026-08').error);
    assert.ok(!c3.estado('2026-08').bloqueo);
    assert.deepStrictEqual(c3.pendientes(), ['2026-08']);
});

console.log('Subida única');

const mesCon = (extra) => Object.assign({ saldoInicialManual: 0, ultimoSaldoCartola: null, fechaCartola: '', cobranzas: [], pagos: [], movimientos: [], obligacionesConciliadas: { sueldos: false, previred: false, f29: false }, puenteLocal: { cerradoTributario: false, solicitudesReapertura: [] } }, extra);
const LOCAL = {
    estudio: { nombreEstudio: 'Estudio Sur', contadorNombre: '', correo: '', telefono: '' },
    cuentaCobro: { banco: '', tipoCuenta: 'corriente', numeroCuenta: '', correo: '', enlacePago: '' },
    regimen: '14D3',
    proveedoresBanco: {},
    periodos: {
        '2024-03': mesCon({ saldoInicialManual: 100 }),          // más de 24 meses atrás
        '2026-10': mesCon({ cobranzas: [{ id: 'c1', monto: 1000 }] }),
        '2026-11': mesCon({}),                                    // esqueleto: no se sube
        '2026-12': mesCon({ obligacionesConciliadas: { sueldos: true, previred: false, f29: false } })
    }
};

caso('sin nada en la cuenta: sube la base y los meses con datos, no los esqueletos', () => {
    const d = F.decidirSubida(LOCAL, []);
    assert.deepStrictEqual(d.subir.map(x => [x.periodo, x.revision]), [['base', 0], ['2024-03', 0], ['2026-10', 0], ['2026-12', 0]]);
    assert.deepStrictEqual(d.conflictos, []);
    assert.deepStrictEqual(Object.keys(d.subir[0].datos).sort(), ['cuentaCobro', 'estudio', 'proveedoresBanco', 'regimen']);
    assert.ok(!F.baseConDatos({ estudio: {}, cuentaCobro: { tipoCuenta: 'vista' }, regimen: '14D3', proveedoresBanco: {} }));
    assert.ok(!F.periodoConDatos(LOCAL.periodos['2026-11']));
});

caso('un mes con solo el resumen del F29, la fecha de cartola o un correo de cobranza también se sube', () => {
    const solo = (x) => ({ periodos: { '2026-09': x } });
    const f29 = mesCon({ puenteLocal: { cerradoTributario: false, solicitudesReapertura: [], estudio: { nombreEstudio: 'X' }, regimen: '14A', f29Resumen: { ivaDebito: 19000, ivaCredito: 0 } } });
    assert.deepStrictEqual(F.decidirSubida(solo(f29), []).subir.map(x => x.periodo), ['2026-09']);
    assert.deepStrictEqual(F.decidirSubida(solo(mesCon({ fechaCartola: '2026-09-30' })), []).subir.map(x => x.periodo), ['2026-09']);
    assert.deepStrictEqual(F.decidirSubida(solo(mesCon({ correosSimulados: [{ id: 'm1' }] })), []).subir.map(x => x.periodo), ['2026-09']);
    assert.deepStrictEqual(F.decidirSubida(solo(mesCon({ ultimoSaldoCartola: 0 })), []).subir.map(x => x.periodo), ['2026-09']);
    // El esqueleto con la copia del estudio y el régimen de la empresa no cuenta
    const esqueleto = mesCon({ puenteLocal: { regimen: '14D8', cerradoTributario: false, fechaCierre: '', estudio: { nombreEstudio: 'Estudio Sur' }, f29Resumen: { ivaDebito: 0, ppm: 0 }, solicitudesReapertura: [] } });
    assert.deepStrictEqual(F.decidirSubida(solo(esqueleto), []).subir, []);
    assert.ok(F.baseConDatos({ regimen: '14A' }) && F.baseConDatos({ proveedoresBanco: { '1-9': { banco: 'B' } } }));
});

caso('igual en los dos lados se salta; distinto es conflicto con la revisión de la cuenta', () => {
    const remotas = [
        { periodo: '2026-10', revision: 3, datos: JSON.parse(JSON.stringify(LOCAL.periodos['2026-10'])) },
        { periodo: '2026-12', revision: 2, datos: mesCon({}) }
    ];
    // el orden de las claves no cuenta
    remotas[0].datos = Object.fromEntries(Object.entries(remotas[0].datos).reverse());
    const d = F.decidirSubida(LOCAL, remotas);
    assert.deepStrictEqual(d.iguales, ['2026-10']);
    assert.deepStrictEqual(d.conflictos.map(x => [x.periodo, x.revision]), [['2026-12', 2]]);
    assert.deepStrictEqual(d.subir.map(x => x.periodo), ['base', '2024-03']);
    assert.deepStrictEqual(F.decidirSubida(null, remotas), { subir: [], conflictos: [], iguales: [] });
});

caso('lo subido se lee de vuelta igual, también los meses de hace más de 24', async () => {
    const m = await montar();
    const d = F.decidirSubida(LOCAL, []);
    for (const it of d.subir) {
        const r = await m.enviar({ periodo: it.periodo, revision: it.revision, datos: it.datos });
        assert.ok(r.ok, it.periodo);
    }
    const porDefecto = await m.datos.finanzas(m.cuenta, {});
    assert.ok(!porDefecto.filas.some(f => f.periodo === '2024-03'), 'la ventana inicial no trae 2024-03');
    const todo = await m.datos.finanzas(m.cuenta, { desde: null, hasta: null });
    const otra = F.decidirSubida(LOCAL, todo.filas);
    assert.deepStrictEqual([otra.subir.length, otra.conflictos.length], [0, 0], 'todo coincide al leer de vuelta');
    assert.deepStrictEqual(otra.iguales, ['base', '2024-03', '2026-10', '2026-12']);
    assert.strictEqual((await m.datos.estado(m.cuenta)).usaFinanzas, true);
});

pendientes.then(() => console.log('\n' + ok + ' pruebas correctas'));
