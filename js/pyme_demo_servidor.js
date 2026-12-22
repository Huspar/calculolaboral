/*
 * CalculoLaboral · lógica de datos del Asistente para el modo de ejemplo (GENERADO por tools/build_pyme_demo.js: no editar a mano).
 * Contiene api/_pyme/validar.js, api/_pyme/datos.js, tools/pyme_almacen_memoria.js tal cual, con un require() mínimo.
 * Requiere rut_cl.js, liquidacion_parametros.js, feriados_cl.js y pyme_vacaciones.js antes. Expone window.CLPymeDemoServidor.
 */
(function (root) {
    'use strict';
    var hex = function (n) { var b = new Uint8Array(n); root.crypto.getRandomValues(b); return Array.prototype.map.call(b, function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join(''); };
    var externos = {
        crypto: {
            randomUUID: function () { if (root.crypto.randomUUID) return root.crypto.randomUUID(); var h = hex(16); return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-' + ((parseInt(h[16], 16) & 3) | 8).toString(16) + h.slice(17, 20) + '-' + h.slice(20, 32); },
            randomBytes: function (n) { var h = hex(n); return { toString: function () { return h; } }; }
        },
        CLRut: root.CLRut, CLLiquidacionParametros: root.CLLiquidacionParametros, CLFeriados: root.CLFeriados, CLPymeVacaciones: root.CLPymeVacaciones
    };
    // Sin cifrado, el almacén guarda texto: Buffer.from() solo copia
    var BufferMinimo = { from: function (x) { return x; } };
    var fabricas = {}, cache = {};
    function definir(id, mapa, fabrica) { fabricas[id] = { mapa: mapa, fabrica: fabrica }; }
    function cargar(id) {
        if (cache[id]) return cache[id].exports;
        var f = fabricas[id], module = { exports: {} };
        cache[id] = module;
        f.fabrica(module, module.exports, function (nombre) {
            var destino = f.mapa[nombre];
            if (!destino) throw new Error('Módulo no empaquetado: ' + nombre);
            if (destino.charAt(0) === '@') { var e = externos[destino.slice(1)]; if (!e) throw new Error('Falta ' + destino.slice(1)); return e; }
            return cargar(destino);
        }, BufferMinimo);
        return module.exports;
    }

    // ---- api/_pyme/validar.js ----
    definir("validar", {"crypto":"@crypto","../../js/rut_cl":"@CLRut","../../js/liquidacion_parametros":"@CLLiquidacionParametros","../../js/feriados_cl":"@CLFeriados","../../js/pyme_vacaciones":"@CLPymeVacaciones"}, function (module, exports, require, Buffer) {
/**
 * Validacion de lo que el cliente envia al Asistente Pyme (empresa y trabajadores).
 *
 * Solo se aceptan los campos de la lista (lo demas se descarta: no se guarda basura ni campos inesperados) y cada uno se
 * normaliza: textos recortados y con largo maximo, RUT con digito verificador y formato estandar, fechas AAAA-MM-DD reales,
 * numeros enteros dentro de un rango. Devuelve { ok: true, valor } o { ok: false, errores: { campo: mensaje } }.
 */
const crypto = require('crypto');
const Rut = require('../../js/rut_cl');
const P = require('../../js/liquidacion_parametros');
const F = require('../../js/feriados_cl');
const VAC = require('../../js/pyme_vacaciones');

const AFPS = Object.keys(P.VIGENCIAS[P.VIGENCIAS.length - 1].afp);
const MAX_LOGO = 150000; // caracteres del data URL (~110 KB de imagen)
const LOGO_FORMATO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

function esFechaIso(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(s + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === s && s >= '1900-01-01' && s <= '2100-12-31';
}

// Cada campo: tipo y reglas. 'req' obliga a que venga con valor.
const CAMPOS_EMPRESA = {
    razonSocial: { t: 'texto', max: 100, req: true },
    rut: { t: 'rut', req: true },
    giro: { t: 'texto', max: 100 },
    representante: { t: 'texto', max: 80 },
    rutRepresentante: { t: 'rut' },
    direccion: { t: 'texto', max: 120 },
    comuna: { t: 'texto', max: 60 },
    ciudad: { t: 'texto', max: 60 },
    // Cotización total de la mutual o el ISL en % (0,90 básica + 0,03 SANNA + adicional de la empresa)
    tasaMutual: { t: 'decimal', min: 0.93, max: 8, def: 0.93 },
    // Para el archivo de Previred: mutualidad y caja de compensación a las que está afiliada la empresa
    mutual: { t: 'enum', valores: ['ACHS', 'Mutual', 'IST', 'ISL'], def: '' },
    ccaf: { t: 'enum', valores: ['Los Andes', 'La Araucana', 'Los Héroes', '18 de Septiembre'], def: '' },
    logo: { t: 'logo' }
};

const CAMPOS_TRABAJADOR = {
    nombre: { t: 'texto', max: 80, req: true },
    rut: { t: 'rut', req: true },
    nacionalidad: { t: 'texto', max: 40 },
    // Para el archivo de Previred (opcionales: el archivo avisa cuál falta)
    sexo: { t: 'enum', valores: ['M', 'F'], def: '' },
    apellidoPaterno: { t: 'texto', max: 30 },
    apellidoMaterno: { t: 'texto', max: 30 },
    afTramo: { t: 'enum', valores: ['A', 'B', 'C', 'D'], def: '' },
    afCargas: { t: 'entero', min: 0, max: 20, def: 0 },
    apvContrato: { t: 'texto', max: 20 },
    fun: { t: 'texto', max: 16 },
    // Pensionado o mayor de 65 (tipo de trabajador de Previred y cód. 1109 del LRE) y sindicato al que paga cuota (cód. 1171)
    pension: { t: 'enum', valores: ['vejez_cotiza', 'vejez_no_cotiza', 'mayor65'], def: '' },
    rutSindicato: { t: 'rut' },
    // Término del contrato (finiquito): el mes del término el trabajador va en Previred y en el LRE como retiro; causal según la tabla 1 del LRE de la DT
    fechaTermino: { t: 'fecha' },
    causalTermino: { t: 'enum', valores: ['3', '4', '5', '6', '7', '8', '24', '25', '26', '27', '28', '29', '11', '12', '13', '14', '15', '16', '18', '19', '20'], def: '' },
    // Para la nómina de pagos (opcionales: la nómina avisa a quién le falta)
    banco: { t: 'texto', max: 40 },
    tipoCuenta: { t: 'enum', valores: ['corriente', 'vista', 'ahorro'], def: '' },
    numeroCuenta: { t: 'texto', max: 24 },
    fechaNacimiento: { t: 'fecha' },
    domicilio: { t: 'texto', max: 120 },
    comuna: { t: 'texto', max: 60 },
    cargo: { t: 'texto', max: 60 },
    fechaIngreso: { t: 'fecha' },
    contrato: { t: 'enum', valores: ['indefinido', 'plazo_fijo', 'obra'], def: 'indefinido' },
    fechaTerminoPlazo: { t: 'fecha' },
    renovaciones: { t: 'entero', min: 0, max: 5, def: 0 },
    jornadaHoras: { t: 'entero', min: 1, max: 45, def: 42 },
    distribucion: { t: 'enum', valores: ['5', '6'], def: '5' },
    sueldoBase: { t: 'entero', min: 0, max: 50000000, def: 0 },
    colacion: { t: 'entero', min: 0, max: 5000000, def: 0 },
    movilizacion: { t: 'entero', min: 0, max: 5000000, def: 0 },
    gratificacion: { t: 'enum', valores: ['legal', 'ninguna', 'pactada'], def: 'legal' },
    afp: { t: 'enum', valores: AFPS, def: 'Modelo' },
    salud: { t: 'enum', valores: ['fonasa', 'isapre'], def: 'fonasa' },
    isapreNombre: { t: 'texto', max: 40 },
    isaprePlanUF: { t: 'decimal', min: 0, max: 99.99, def: 0 },
    zonaExtrema: { t: 'bool', def: false },
    aniosOtrosEmpleadores: { t: 'entero', min: 0, max: 10, def: 0 },
    // Anticipo que se paga todos los meses (quincena): se propone en cada liquidación nueva
    anticipoMensual: { t: 'entero', min: 0, max: 50000000, def: 0 },
    // Reajuste por IPC pactado en el contrato: el asistente avisa en el mes que corresponde
    reajusteIPC: { t: 'enum', valores: ['no', 'semestral', 'anual'], def: 'no' },
    reajusteMes: { t: 'entero', min: 1, max: 12, def: 1 },
    // Ley Karin (art. 211-A): fecha en que se dio a conocer el protocolo de prevención y si hay constancia firmada
    karinEntrega: { t: 'fecha' },
    karinConstancia: { t: 'bool', def: false },
    // Ley 21.719: anexo o deber de información sobre tratamiento de datos personales laborales
    anexoDatosEntrega: { t: 'fecha' },
    anexoDatosConstancia: { t: 'bool', def: false },
    // Carpeta laboral DT y firma electrónica simple (Ley 19.799 + Dictamen 789/15 DT)
    correoPersonal: { t: 'texto', max: 120 },
    irlEntrega: { t: 'fecha' },
    irlConstancia: { t: 'bool', def: false },
    riohsEntrega: { t: 'fecha' },
    riohsConstancia: { t: 'bool', def: false },
    midtRegistrado: { t: 'bool', def: false },
    consentimientoElectronico: { t: 'bool', def: false },
    consentimientoFecha: { t: 'fecha' },
    activo: { t: 'bool', def: true }
};

function vacio(v) { return v === undefined || v === null || (typeof v === 'string' && v.trim() === ''); }

function normalizar(nombre, regla, v, errores) {
    if (vacio(v)) {
        if (regla.req) { errores[nombre] = 'Este dato es obligatorio.'; return undefined; }
        return regla.def !== undefined ? regla.def : (regla.t === 'bool' ? false : '');
    }
    switch (regla.t) {
        case 'texto': {
            if (typeof v !== 'string') { errores[nombre] = 'Debe ser texto.'; return undefined; }
            const s = v.replace(/\s+/g, ' ').trim();
            if (s.length > regla.max) { errores[nombre] = `Máximo ${regla.max} caracteres.`; return undefined; }
            return s;
        }
        case 'rut':
            if (typeof v !== 'string' || !Rut.valido(v)) { errores[nombre] = 'El RUT no es válido.'; return undefined; }
            return Rut.formatear(v);
        case 'fecha':
            if (!esFechaIso(v)) { errores[nombre] = 'La fecha no es válida.'; return undefined; }
            return v;
        case 'enum':
            if (regla.valores.indexOf(v) < 0) { errores[nombre] = 'Opción no válida.'; return undefined; }
            return v;
        case 'entero': {
            const n = typeof v === 'number' ? v : (/^-?\d+$/.test(String(v).trim()) ? Number(v) : NaN);
            if (!Number.isInteger(n) || n < regla.min || n > regla.max) { errores[nombre] = `Debe ser un número entero entre ${regla.min} y ${regla.max}.`; return undefined; }
            return n;
        }
        case 'decimal': {
            const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
            if (!isFinite(n) || n < regla.min || n > regla.max) { errores[nombre] = `Debe ser un número entre ${regla.min} y ${regla.max}.`; return undefined; }
            return Math.round(n * 100) / 100;
        }
        case 'bool':
            if (typeof v !== 'boolean') { errores[nombre] = 'Debe ser verdadero o falso.'; return undefined; }
            return v;
        case 'logo':
            if (typeof v !== 'string' || v.length > MAX_LOGO || !LOGO_FORMATO.test(v)) { errores[nombre] = 'El logo debe ser una imagen PNG, JPG o WebP de hasta 100 KB.'; return undefined; }
            return v;
        default:
            errores[nombre] = 'Campo no soportado.';
            return undefined;
    }
}

function validar(campos, entrada) {
    if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) return { ok: false, errores: { _: 'Los datos no tienen el formato esperado.' } };
    const errores = {}, valor = {};
    Object.keys(campos).forEach(function (k) {
        const r = normalizar(k, campos[k], entrada[k], errores);
        if (r !== undefined) valor[k] = r;
    });
    return Object.keys(errores).length ? { ok: false, errores } : { ok: true, valor };
}

function validarEmpresa(entrada) { return validar(CAMPOS_EMPRESA, entrada); }

// ---------- préstamos con cuotas (van en la ficha del trabajador) ----------
const MAX_PRESTAMOS = 12, MAX_CUOTAS = 48, MAX_PAUSAS = 24;
const ID_PRESTAMO = /^[a-z0-9]{6,20}$/;
const MENSAJES_PRESTAMO = {
    concepto: 'El concepto puede tener hasta 60 caracteres.',
    fecha: 'Indica la fecha en que entregaste el préstamo.',
    monto: 'El monto debe estar entre $1.000 y $50.000.000.',
    cuotas: `Las cuotas deben ser entre 1 y ${MAX_CUOTAS}.`,
    desde: 'Indica el mes de la primera cuota.',
    pausas: 'Los meses postergados no son válidos.'
};

// Devuelve la lista normalizada o undefined (con errores.prestamos). Los préstamos nuevos (sin id) reciben uno.
function validarPrestamos(v, errores) {
    if (vacio(v)) return [];
    if (!Array.isArray(v) || v.length > MAX_PRESTAMOS) { errores.prestamos = `Puedes registrar hasta ${MAX_PRESTAMOS} préstamos por trabajador. Elimina los que ya terminaron.`; return undefined; }
    const salida = [], usados = {};
    for (const it of v) {
        if (!it || typeof it !== 'object' || Array.isArray(it)) { errores.prestamos = 'Los préstamos no tienen el formato esperado.'; return undefined; }
        const e = {};
        let id = typeof it.id === 'string' && ID_PRESTAMO.test(it.id) ? it.id : '';
        while (!id || usados[id]) id = crypto.randomBytes(6).toString('hex');
        usados[id] = true;
        const concepto = normalizar('concepto', { t: 'texto', max: 60, def: 'Préstamo' }, it.concepto, e) || 'Préstamo';
        const fecha = normalizar('fecha', { t: 'fecha', req: true }, it.fecha, e);
        const monto = normalizar('monto', { t: 'entero', min: 1000, max: MONTO_MAX, req: true }, it.monto, e);
        const cuotas = normalizar('cuotas', { t: 'entero', min: 1, max: MAX_CUOTAS, req: true }, it.cuotas, e);
        const desde = validarPeriodo(it.desde) ? it.desde : (e.desde = true, '');
        let pausas = [];
        if (!vacio(it.pausas)) {
            if (!Array.isArray(it.pausas) || it.pausas.length > MAX_PAUSAS || !it.pausas.every(validarPeriodo)) e.pausas = true;
            else pausas = Array.from(new Set(it.pausas)).filter(p => !desde || p >= desde).sort();
        }
        const primero = Object.keys(MENSAJES_PRESTAMO).find(k => e[k]);
        if (primero) { errores.prestamos = MENSAJES_PRESTAMO[primero]; return undefined; }
        if (desde < fecha.slice(0, 7)) { errores.prestamos = 'La primera cuota no puede ser antes del mes en que entregaste el préstamo.'; return undefined; }
        salida.push({ id, concepto, fecha, monto, cuotas, desde, pausas });
    }
    return salida;
}

// ---------- bonos y asignaciones fijas de cada mes (van en la ficha) ----------
// Imponibles con el nombre que ponga el empleador; no imponibles solo las asignaciones del art. 41 inc. 2 que no son
// remuneración: pérdida de caja y desgaste de herramientas (colación y movilización tienen sus propios campos).
const MAX_BONOS_FIJOS = 8;
const BONOS_NO_IMPONIBLES = { perdida_caja: 'Asignación de pérdida de caja', desgaste_herramientas: 'Desgaste de herramientas' };
function validarBonosFijos(v, errores) {
    if (vacio(v)) return [];
    if (!Array.isArray(v) || v.length > MAX_BONOS_FIJOS) { errores.bonosFijos = `Puedes registrar hasta ${MAX_BONOS_FIJOS} bonos o asignaciones fijas.`; return undefined; }
    const salida = [];
    for (const it of v) {
        const e = {};
        const tipo = normalizar('tipo', { t: 'enum', valores: ['imponible'].concat(Object.keys(BONOS_NO_IMPONIBLES)), def: 'imponible' }, it && it.tipo, e);
        const monto = normalizar('monto', { t: 'entero', min: 1, max: MONTO_MAX, req: true }, it && it.monto, e);
        let nombre = tipo === 'imponible' ? normalizar('nombre', { t: 'texto', max: 60, req: true }, it && it.nombre, e) : BONOS_NO_IMPONIBLES[tipo];
        if (e.tipo) { errores.bonosFijos = 'El tipo de un bono no es válido.'; return undefined; }
        if (e.nombre) { errores.bonosFijos = 'Ponle nombre a cada bono imponible (hasta 60 caracteres).'; return undefined; }
        if (e.monto) { errores.bonosFijos = 'Indica el monto de cada bono o asignación (hasta $50.000.000).'; return undefined; }
        salida.push({ tipo, nombre, monto });
    }
    return salida;
}

function validarTrabajador(entrada) {
    const r = validar(CAMPOS_TRABAJADOR, entrada);
    if (!r.ok) return r;
    const v = r.valor, errores = {};
    // Sin "prestamos" en la entrada se conservan los guardados (lo resuelve datos.js); con la lista, se valida y reemplaza
    if (entrada.prestamos !== undefined) {
        const p = validarPrestamos(entrada.prestamos, errores);
        if (p !== undefined) v.prestamos = p;
    }
    // Lo mismo con los bonos fijos y las licencias y permisos
    if (entrada.ausencias !== undefined) {
        const a = validarAusencias(entrada.ausencias, errores);
        if (a !== undefined) v.ausencias = a;
    }
    if (entrada.bonosFijos !== undefined) {
        const b = validarBonosFijos(entrada.bonosFijos, errores);
        if (b !== undefined) v.bonosFijos = b;
    }
    if (v.contrato === 'plazo_fijo') {
        if (!v.fechaTerminoPlazo) errores.fechaTerminoPlazo = 'Indica la fecha en que vence el contrato a plazo fijo.';
        else if (v.fechaIngreso && v.fechaTerminoPlazo <= v.fechaIngreso) errores.fechaTerminoPlazo = 'Debe ser posterior a la fecha de ingreso.';
    } else {
        v.fechaTerminoPlazo = '';
        v.renovaciones = 0;
    }
    if (v.salud === 'fonasa') { v.isapreNombre = ''; v.isaprePlanUF = 0; }
    if (v.fechaTermino) {
        if (!v.causalTermino) errores.causalTermino = 'Elige la causal del término del contrato.';
        if (v.fechaIngreso && v.fechaTermino < v.fechaIngreso) errores.fechaTermino = 'No puede ser anterior a la fecha de ingreso.';
    } else v.causalTermino = '';
    if (v.correoPersonal && !esCorreoSimple(v.correoPersonal)) errores.correoPersonal = 'El correo personal no parece válido.';
    if (v.fechaNacimiento && v.fechaIngreso && v.fechaIngreso < v.fechaNacimiento) errores.fechaIngreso = 'No puede ser anterior a la fecha de nacimiento.';
    return Object.keys(errores).length ? { ok: false, errores } : { ok: true, valor: v };
}

// ---------- meses de liquidacion ----------
// Lo que cambia de un mes a otro (el "mes" del generador de liquidaciones). El sueldo base y la AFP vienen de la ficha.
const PERIODO_FORMATO = /^\d{4}-(0[1-9]|1[0-2])$/;
const PERIODO_MIN = '2020-01', PERIODO_MAX = '2100-12';
const MAX_LISTA = 8;
const MONTO_MAX = 50000000;

const CAMPOS_MES = {
    diasTrabajados: { t: 'entero', min: 0, max: 30, def: 30 },
    diasLicencia: { t: 'entero', min: 0, max: 30, def: 0 },
    horasExtra: { t: 'decimal', min: 0, max: 300, def: 0 },
    gratificacion: { t: 'enum', valores: ['legal', 'manual', 'ninguna'], def: 'legal' },
    gratificacionMonto: { t: 'entero', min: 0, max: MONTO_MAX, def: 0 },
    comisiones: { t: 'entero', min: 0, max: MONTO_MAX, def: 0 },
    tratos: { t: 'entero', min: 0, max: MONTO_MAX, def: 0 },
    // Semana corrida (art. 45): se calcula en el navegador con js/semana_corrida.js y se guarda el monto usado
    scModo: { t: 'enum', valores: ['calcular', 'no'], def: 'calcular' },
    semanaCorrida: { t: 'entero', min: 0, max: MONTO_MAX, def: 0 },
    semanaCorridaDetalle: { t: 'texto', max: 80 },
    viaticos: { t: 'entero', min: 0, max: MONTO_MAX, def: 0 },
    asignacionFamiliar: { t: 'entero', min: 0, max: MONTO_MAX, def: 0 },
    apvMonto: { t: 'entero', min: 0, max: MONTO_MAX, def: 0 },
    apvRegimen: { t: 'enum', valores: ['A', 'B'], def: 'B' },
    anticipo: { t: 'entero', min: 0, max: MONTO_MAX, def: 0 },
    creditoCCAF: { t: 'entero', min: 0, max: MONTO_MAX, def: 0 },
    cuotaSindical: { t: 'entero', min: 0, max: MONTO_MAX, def: 0 },
    emitida: { t: 'fecha' }
};
const LISTAS_MES = ['bonosImponibles', 'otrosNoImponibles', 'otrosDescuentos'];
const MAX_CUOTAS_MES = 12;
const DESGLOSE_MES = ['afp', 'salud', 'afcTrabajador', 'impuesto', 'apv', 'creditoCCAF', 'empAfp', 'empSis', 'empSeguroSocial', 'empAfc', 'empMutual', 'costoEmpleador'];

function listaMes(nombre, v, errores) {
    if (vacio(v)) return [];
    if (!Array.isArray(v) || v.length > MAX_LISTA) { errores[nombre] = `Máximo ${MAX_LISTA} conceptos.`; return undefined; }
    const salida = [];
    for (const it of v) {
        const e = {};
        const n = normalizar('nombre', { t: 'texto', max: 60 }, it && it.nombre, e);
        const m = normalizar('monto', { t: 'entero', min: 0, max: MONTO_MAX, def: 0 }, it && it.monto, e);
        if (e.nombre || e.monto) { errores[nombre] = 'Revisa el nombre (hasta 60 caracteres) y el monto de cada concepto.'; return undefined; }
        if (n && m > 0) salida.push({ nombre: n, monto: m });
    }
    return salida;
}

// Cuotas de préstamos descontadas en el mes (copia de lo que había en la ficha al guardar: el mes emitido no cambia si después se edita el préstamo)
function cuotasMes(v, errores) {
    if (vacio(v)) return [];
    if (!Array.isArray(v) || v.length > MAX_CUOTAS_MES) { errores.cuotasPrestamo = 'Las cuotas de préstamos no tienen el formato esperado.'; return undefined; }
    const salida = [];
    for (const it of v) {
        const e = {};
        const id = it && typeof it.id === 'string' && ID_PRESTAMO.test(it.id) ? it.id : '';
        const nombre = normalizar('nombre', { t: 'texto', max: 60, def: 'Préstamo' }, it && it.nombre, e) || 'Préstamo';
        const monto = normalizar('monto', { t: 'entero', min: 0, max: MONTO_MAX, def: 0 }, it && it.monto, e);
        const numero = normalizar('numero', { t: 'entero', min: 1, max: MAX_CUOTAS, req: true }, it && it.numero, e);
        const de = normalizar('de', { t: 'entero', min: 1, max: MAX_CUOTAS, req: true }, it && it.de, e);
        if (!id || Object.keys(e).length || numero > de) { errores.cuotasPrestamo = 'Las cuotas de préstamos no tienen el formato esperado.'; return undefined; }
        if (monto > 0) salida.push({ id, nombre, monto, numero, de });
    }
    return salida;
}

// Licencias médicas y permisos del mes (fechas): no cuentan en el promedio de la semana corrida. Sin diagnóstico ni otro dato de salud.
const MAX_AUSENCIAS_MES = 10;
const TIPOS_AUSENCIA = ['licencia', 'permiso', 'sin_goce'];

// Licencias y permisos registrados en la ficha (cada mes toma los suyos). Solo tipo y fechas.
const MAX_AUSENCIAS = 60, MAX_DIAS_AUSENCIA = 366;
function validarAusencias(v, errores) {
    if (vacio(v)) return [];
    if (!Array.isArray(v) || v.length > MAX_AUSENCIAS) { errores.ausencias = `Puedes registrar hasta ${MAX_AUSENCIAS} licencias o permisos por trabajador. Elimina los más antiguos.`; return undefined; }
    const salida = [], usados = {};
    for (const it of v) {
        if (!it || typeof it !== 'object' || Array.isArray(it)) { errores.ausencias = 'Las licencias y permisos no tienen el formato esperado.'; return undefined; }
        const e = {};
        let id = typeof it.id === 'string' && ID_PRESTAMO.test(it.id) ? it.id : '';
        while (!id || usados[id]) id = crypto.randomBytes(6).toString('hex');
        usados[id] = true;
        const tipo = normalizar('tipo', { t: 'enum', valores: TIPOS_AUSENCIA, def: 'licencia' }, it.tipo, e);
        const desde = normalizar('desde', { t: 'fecha', req: true }, it.desde, e);
        const hasta = normalizar('hasta', { t: 'fecha', req: true }, it.hasta, e);
        if (e.tipo) { errores.ausencias = 'El tipo de ausencia no es válido.'; return undefined; }
        if (e.desde || e.hasta) { errores.ausencias = 'Indica las fechas de inicio y término.'; return undefined; }
        if (hasta < desde) { errores.ausencias = 'La fecha de término no puede ser anterior a la de inicio.'; return undefined; }
        if ((Date.parse(hasta) - Date.parse(desde)) / 86400000 + 1 > MAX_DIAS_AUSENCIA) { errores.ausencias = 'Registra cada licencia o permiso por separado (hasta un año cada uno).'; return undefined; }
        salida.push({ id, tipo, desde, hasta });
    }
    salida.sort((a, b) => a.desde < b.desde ? -1 : a.desde > b.desde ? 1 : 0);
    return salida;
}
function ausenciasMes(v, errores) {
    if (vacio(v)) return [];
    if (!Array.isArray(v) || v.length > MAX_AUSENCIAS_MES) { errores.ausencias = `Máximo ${MAX_AUSENCIAS_MES} licencias o permisos en el mes.`; return undefined; }
    const salida = [];
    for (const it of v) {
        const e = {};
        const tipo = normalizar('tipo', { t: 'enum', valores: TIPOS_AUSENCIA, def: 'licencia' }, it && it.tipo, e);
        const desde = normalizar('desde', { t: 'fecha', req: true }, it && it.desde, e);
        const hasta = normalizar('hasta', { t: 'fecha', req: true }, it && it.hasta, e);
        if (Object.keys(e).length || hasta < desde) { errores.ausencias = 'Revisa las fechas de cada licencia o permiso (desde y hasta).'; return undefined; }
        salida.push({ tipo, desde, hasta });
    }
    return salida;
}

// Resultado calculado en el navegador al guardar: sirve para el certificado de remuneraciones y para mostrar el mes sin recalcular.
function calculoMes(v, errores) {
    if (vacio(v)) return null;
    if (typeof v !== 'object' || Array.isArray(v)) { errores.calculo = 'El resultado del cálculo no tiene el formato esperado.'; return undefined; }
    const e = {}, c = {};
    ['liquido', 'totalHaberes', 'totalImponible', 'totalDescuentos'].forEach(function (k) {
        c[k] = normalizar(k, { t: 'entero', min: 0, max: 200000000, def: 0 }, v[k], e);
    });
    c.uf = normalizar('uf', { t: 'decimal', min: 30000, max: 70000, req: true }, v.uf, e);
    c.utm = normalizar('utm', { t: 'entero', min: 50000, max: 150000, req: true }, v.utm, e);
    // Base del impuesto único del mes (resumen anual; desde la v1.5.0 de pyme_liquidaciones)
    if (v.baseTributable !== undefined && v.baseTributable !== null) c.baseTributable = normalizar('baseTributable', { t: 'entero', min: 0, max: 200000000, def: 0 }, v.baseTributable, e);
    // Bases para el finiquito: horas extra, gratificación y colación + movilización del mes (desde la v1.3.0 de pyme_liquidaciones)
    if (v.conBases === true) {
        c.conBases = true;
        ['horasExtra', 'gratificacion', 'colMov'].forEach(function (k) { c[k] = normalizar(k, { t: 'entero', min: 0, max: 200000000, def: 0 }, v[k], e); });
    }
    // Desglose para el resumen de Previred y el costo del empleador (desde la v1.1.0 de pyme_liquidaciones)
    if (v.conDesglose === true) {
        c.conDesglose = true;
        DESGLOSE_MES.forEach(function (k) { c[k] = normalizar(k, { t: 'entero', min: 0, max: 200000000, def: 0 }, v[k], e); });
        c.afpNombre = normalizar('afpNombre', { t: 'enum', valores: AFPS, def: '' }, v.afpNombre, e);
        c.saludInst = normalizar('saludInst', { t: 'enum', valores: ['fonasa', 'isapre'], def: 'fonasa' }, v.saludInst, e);
        c.isapreNombre = normalizar('isapreNombre', { t: 'texto', max: 40 }, v.isapreNombre, e);
    }
    if (Object.keys(e).length) { errores.calculo = 'El resultado del cálculo no tiene el formato esperado.'; return undefined; }
    return c;
}

function validarPeriodo(p) { return typeof p === 'string' && PERIODO_FORMATO.test(p) && p >= PERIODO_MIN && p <= PERIODO_MAX; }

function validarMes(entrada) {
    if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) return { ok: false, errores: { _: 'Los datos no tienen el formato esperado.' } };
    const r = validar(CAMPOS_MES, entrada);
    const errores = r.ok ? {} : Object.assign({}, r.errores);
    const valor = r.ok ? r.valor : {};
    LISTAS_MES.forEach(function (k) {
        const l = listaMes(k, entrada[k], errores);
        if (l !== undefined) valor[k] = l;
    });
    const cuotas = cuotasMes(entrada.cuotasPrestamo, errores);
    if (cuotas !== undefined) valor.cuotasPrestamo = cuotas;
    const aus = ausenciasMes(entrada.ausencias, errores);
    if (aus !== undefined) valor.ausencias = aus;
    const c = calculoMes(entrada.calculo, errores);
    if (c !== undefined) valor.calculo = c;
    if (valor.apvMonto === 0) valor.apvRegimen = 'B';
    return Object.keys(errores).length ? { ok: false, errores } : { ok: true, valor };
}

// Boletas de honorarios del mes: el nombre y el RUT del prestador van cifrados; la retención se calcula con js/pyme_honorarios.js
const MAX_BOLETAS_MES = 60;
function validarHonorarios(entrada, periodo) {
    if (vacio(entrada)) return { ok: true, valor: [] };
    if (!Array.isArray(entrada) || entrada.length > MAX_BOLETAS_MES) return { ok: false, errores: { boletas: `Puedes registrar hasta ${MAX_BOLETAS_MES} boletas en un mes.` } };
    const salida = [];
    for (let i = 0; i < entrada.length; i++) {
        const it = entrada[i], e = {}, n = i + 1;
        if (!it || typeof it !== 'object' || Array.isArray(it)) return { ok: false, errores: { boletas: 'Las boletas no tienen el formato esperado.' } };
        const fecha = normalizar('fecha', { t: 'fecha', req: true }, it.fecha, e);
        const nombre = normalizar('nombre', { t: 'texto', max: 80, req: true }, it.nombre, e);
        const rut = normalizar('rut', { t: 'rut', req: true }, it.rut, e);
        const numero = normalizar('numero', { t: 'entero', min: 0, max: 9999999999, def: 0 }, it.numero, e);
        const bruto = normalizar('bruto', { t: 'entero', min: 1, max: MONTO_MAX, req: true }, it.bruto, e);
        const retiene = normalizar('retiene', { t: 'enum', valores: ['empresa', 'prestador'], def: 'empresa' }, it.retiene, e);
        if (e.fecha || (fecha && fecha.slice(0, 7) !== periodo)) return { ok: false, errores: { boletas: `Boleta ${n}: la fecha debe ser de este mes.` } };
        if (e.nombre) return { ok: false, errores: { boletas: `Boleta ${n}: indica el nombre de quien la emitió (hasta 80 caracteres).` } };
        if (e.rut) return { ok: false, errores: { boletas: `Boleta ${n}: el RUT no es válido.` } };
        if (e.bruto) return { ok: false, errores: { boletas: `Boleta ${n}: indica el monto bruto (hasta $50.000.000).` } };
        if (Object.keys(e).length) return { ok: false, errores: { boletas: `Boleta ${n}: revisa los datos.` } };
        salida.push({ fecha, nombre, rut, numero, bruto, retiene });
    }
    salida.sort((a, b) => a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0);
    return { ok: true, valor: salida };
}

// Vacaciones: un período (desde, hasta; los días hábiles los cuenta el servidor) o un ajuste con los días tomados antes de usar el asistente
function textoNota(v, errores) {
    if (v === undefined || v === null || v === '') return '';
    if (typeof v !== 'string') { errores.nota = 'La nota debe ser texto.'; return ''; }
    const t = v.replace(/\s+/g, ' ').trim();
    if (t.length > 120) errores.nota = 'La nota puede tener hasta 120 caracteres.';
    return t.slice(0, 120);
}
function validarVacacion(entrada, hoy) {
    if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) return { ok: false, errores: { _: 'Los datos no tienen el formato esperado.' } };
    const errores = {};
    const nota = textoNota(entrada.nota, errores);
    if (entrada.tipo === 'ajuste') {
        const dias = Number(entrada.dias);
        if (!Number.isInteger(dias) || dias < 1 || dias > 200) errores.dias = 'Indica entre 1 y 200 días hábiles.';
        return Object.keys(errores).length ? { ok: false, errores } : { ok: true, valor: { tipo: 'ajuste', fecha: hoy, dias, nota } };
    }
    if (entrada.tipo !== 'periodo') return { ok: false, errores: { tipo: 'Tipo de registro no válido.' } };
    if (!esFechaIso(entrada.desde)) errores.desde = 'Indica el primer día de vacaciones.';
    if (!esFechaIso(entrada.hasta)) errores.hasta = 'Indica el último día de vacaciones.';
    if (Object.keys(errores).length) return { ok: false, errores };
    let r;
    try { r = VAC.diasHabiles(entrada.desde, entrada.hasta, F); } catch (e) {
        const msg = e instanceof F.ErrorFeriados ? 'Por ahora solo podemos contar días hábiles dentro de los años con feriados verificados (' + F.COBERTURA[0] + ' y ' + F.COBERTURA[F.COBERTURA.length - 1] + ').' : e.message;
        return { ok: false, errores: { hasta: msg } };
    }
    if (r.dias < 1) return { ok: false, errores: { hasta: 'En ese período no hay días hábiles de feriado.' } };
    return { ok: true, valor: { tipo: 'periodo', desde: entrada.desde, hasta: entrada.hasta, dias: r.dias, nota } };
}

function esCorreoSimple(v) { return typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()); }

function validarListaObjetos(lista, max, claveErr, msgFormato, validarItem, errores) {
    if (vacio(lista)) return [];
    if (!Array.isArray(lista) || lista.length > max) {
        errores[claveErr] = `Puedes registrar hasta ${max} elementos aquí.`;
        return undefined;
    }
    const salida = [], usados = {};
    for (let i = 0; i < lista.length; i++) {
        const it = lista[i];
        if (!it || typeof it !== 'object' || Array.isArray(it)) { errores[claveErr] = msgFormato; return undefined; }
        let id = typeof it.id === 'string' && ID_PRESTAMO.test(it.id) ? it.id : '';
        while (!id || usados[id]) id = crypto.randomBytes(6).toString('hex');
        usados[id] = true;
        const limpio = validarItem(it, id, i + 1);
        if (!limpio.ok) { errores[claveErr] = limpio.error; return undefined; }
        salida.push(limpio.valor);
    }
    return salida;
}

// «Primeros pasos SII» (js/ruta_sii_pasos.js): ids de los pasos y opciones de cada pregunta. Deben coincidir con ese archivo
// (tools/test_ruta_sii.js lo revisa). Un paso marcado guarda solo su fecha y una nota; lo demás se calcula en el navegador.
const IDS_PASOS_RUTA_SII = ['acceso', 'inicio', 'domicilio', 'regimen', 'documento', 'entrega', 'sin-boleta', 'f29', 'calendario', 'respaldos'];
const PREGUNTAS_RUTA_SII = {
    tipo: ['natural', 'empresa'],
    inicio: ['si', 'honorarios', 'no', 'nose'],
    vende: ['productos', 'servicios', 'ambos'],
    canal: ['internet', 'local', 'terreno'],
    factura: ['si', 'no', 'nose'],
    ventasSinBoleta: ['no', 'si']
};

// Finanzas de la empresa (flujo de caja, cobranzas, pagos, conciliación y Mi Contador): una fila por mes y una 'base'.
// Se valida la forma de lo conocido y el tamaño; el contenido es de la propia empresa y se guarda cifrado.
const MAX_BYTES_FINANZAS = 512 * 1024;
const LISTAS_FINANZAS_MES = ['cobranzas', 'pagos', 'movimientos', 'correosSimulados', 'remuneracionesHistoricas'];
const OBJETOS_FINANZAS_MES = ['obligacionesConciliadas', 'puenteLocal'];
const OBJETOS_FINANZAS_BASE = ['estudio', 'cuentaCobro', 'proveedoresBanco'];
function validarFinanzas(entrada) {
    const esObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
    if (!esObj(entrada)) return { ok: false, errores: { _: 'Las finanzas no tienen el formato esperado.' } };
    const periodo = entrada.periodo;
    if (periodo !== 'base' && !(typeof periodo === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(periodo))) return { ok: false, errores: { periodo: 'El periodo debe ser «base» o AAAA-MM.' } };
    const revision = entrada.revision;
    if (!Number.isInteger(revision) || revision < 0 || revision > 1e9) return { ok: false, errores: { revision: 'Falta la revisión.' } };
    const d = entrada.datos;
    if (!esObj(d)) return { ok: false, errores: { datos: 'Los datos no tienen el formato esperado.' } };
    const malos = periodo === 'base'
        ? OBJETOS_FINANZAS_BASE.filter(k => d[k] !== undefined && !esObj(d[k])).concat(d.regimen !== undefined && typeof d.regimen !== 'string' ? ['regimen'] : [])
        : LISTAS_FINANZAS_MES.filter(k => d[k] !== undefined && !Array.isArray(d[k]))
            .concat(OBJETOS_FINANZAS_MES.filter(k => d[k] !== undefined && d[k] !== null && !esObj(d[k])))
            .concat(['saldoInicialManual', 'ultimoSaldoCartola'].filter(k => d[k] !== undefined && d[k] !== null && !Number.isFinite(d[k])));
    if (malos.length) return { ok: false, errores: { datos: 'Formato no válido en: ' + malos.join(', ') + '.' } };
    const bytes = Buffer.byteLength(JSON.stringify(d), 'utf8');
    if (bytes > MAX_BYTES_FINANZAS) return { ok: false, errores: { datos: 'El mes supera el máximo de ' + Math.round(MAX_BYTES_FINANZAS / 1024) + ' KB. Revisa si subiste la misma cartola varias veces.' } };
    return { ok: true, valor: { periodo, revision, datos: d } };
}

/** Preferencias del panel guardadas con la empresa: por ahora, si el menú muestra las herramientas de negocio y contador. */
function validarPreferencias(entrada) {
    if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) return { ok: false, errores: { _: 'Las preferencias no tienen el formato esperado.' } };
    const h = entrada.herramientas;
    if (h !== 'on' && h !== 'off') return { ok: false, errores: { herramientas: 'Opción no válida.' } };
    return { ok: true, valor: { herramientas: h } };
}

function validarRutaSii(entrada) {
    if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) return { ok: false, errores: { _: 'Los primeros pasos SII no tienen el formato esperado.' } };
    const errores = {};
    const r = entrada.respuestas && typeof entrada.respuestas === 'object' && !Array.isArray(entrada.respuestas) ? entrada.respuestas : {};
    const respuestas = {};
    Object.keys(PREGUNTAS_RUTA_SII).forEach(id => {
        respuestas[id] = normalizar(id, { t: 'enum', valores: PREGUNTAS_RUTA_SII[id] }, r[id], errores);
    });
    const p = entrada.pasos && typeof entrada.pasos === 'object' && !Array.isArray(entrada.pasos) ? entrada.pasos : {};
    const pasos = {};
    Object.keys(p).forEach(id => {
        if (IDS_PASOS_RUTA_SII.indexOf(id) < 0) { errores.pasos = 'Hay un paso que no existe.'; return; }
        const it = p[id];
        if (!it || typeof it !== 'object' || Array.isArray(it)) { errores.pasos = 'Un paso no tiene el formato esperado.'; return; }
        const e = {};
        const fecha = normalizar('fecha', { t: 'fecha', req: true }, it.fecha, e);
        const nota = normalizar('nota', { t: 'texto', max: 200 }, it.nota, e);
        if (Object.keys(e).length) { errores.pasos = 'Paso «' + id + '»: ' + (e.fecha ? 'la fecha no es válida.' : 'la nota admite hasta 200 caracteres.'); return; }
        pasos[id] = { fecha, nota };
    });
    const ocultaEnInicio = normalizar('ocultaEnInicio', { t: 'bool', def: false }, entrada.ocultaEnInicio, errores);
    const consultas = validarConsultasSii(entrada.consultas, errores);
    if (Object.keys(errores).length) return { ok: false, errores };
    return { ok: true, valor: { respuestas, pasos, ocultaEnInicio, consultas } };
}

// Consultas escritas al SII que la persona registra para no olvidar insistir (fase 2). Solo el código que entrega el SII,
// el tema y las fechas: nunca el texto de la consulta ni la clave. insistirEl y respondida son opcionales.
const MAX_CONSULTAS_SII = 20;
function validarConsultasSii(lista, errores) {
    if (lista === undefined || lista === null) return [];
    if (!Array.isArray(lista)) { errores.consultas = 'Las consultas no tienen el formato esperado.'; return []; }
    if (lista.length > MAX_CONSULTAS_SII) { errores.consultas = 'Puedes registrar hasta ' + MAX_CONSULTAS_SII + ' consultas. Elimina las que ya no necesites.'; return []; }
    const out = [], ids = {};
    lista.forEach((it, i) => {
        if (errores.consultas) return;
        const n = 'Consulta ' + (i + 1) + ': ';
        if (!it || typeof it !== 'object' || Array.isArray(it)) { errores.consultas = n + 'no tiene el formato esperado.'; return; }
        const id = typeof it.id === 'string' ? it.id : '';
        if (!/^[a-z0-9]{6,16}$/.test(id) || ids[id]) { errores.consultas = n + 'falta un identificador válido.'; return; }
        ids[id] = true;
        const e = {};
        const codigo = normalizar('codigo', { t: 'texto', max: 30, req: true }, it.codigo, e);
        const tema = normalizar('tema', { t: 'texto', max: 120, req: true }, it.tema, e);
        const fecha = normalizar('fecha', { t: 'fecha', req: true }, it.fecha, e);
        const insistirEl = normalizar('insistirEl', { t: 'fecha' }, it.insistirEl, e);
        const respondida = normalizar('respondida', { t: 'fecha' }, it.respondida, e);
        if (e.codigo) { errores.consultas = n + 'escribe el código de seguimiento (hasta 30 caracteres).'; return; }
        if (e.tema) { errores.consultas = n + 'escribe el tema (hasta 120 caracteres).'; return; }
        if (e.fecha || e.insistirEl || e.respondida) { errores.consultas = n + 'revisa las fechas.'; return; }
        if (insistirEl && insistirEl < fecha) { errores.consultas = n + 'la fecha para insistir no puede ser anterior al envío.'; return; }
        if (respondida && respondida < fecha) { errores.consultas = n + 'la respuesta no puede ser anterior al envío.'; return; }
        out.push({ id, codigo, tema, fecha, insistirEl: insistirEl || '', respondida: respondida || '' });
    });
    return out;
}

const TIPOS_FIRMA_EXCLUIDOS = ['finiquito', 'carta_161', 'carta_159_4'];
const TIPOS_FIRMA_PERMITIDOS = ['contrato', 'anexo_contrato', 'pacto_horas_extra', 'anexo_datos', 'constancia_rihs_irl', 'consentimiento_firma', 'comprobante_feriado', 'cert_antiguedad', 'cert_remuneraciones', 'amonestacion'];

/** Valida el estado de cumplimiento laboral DT, Ley Karin, Ley 21.719 y firmas electrónicas simples. */
function validarDatosLey21719(entrada) {
    if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) return { ok: false, errores: { _: 'Los datos de cumplimiento y protección de datos no tienen el formato esperado.' } };
    const errores = {};
    const correoPrivacidad = normalizar('correoPrivacidad', { t: 'texto', max: 120 }, entrada.correoPrivacidad, errores);
    if (correoPrivacidad && !esCorreoSimple(correoPrivacidad)) errores.correoPrivacidad = 'El correo de privacidad no parece válido.';
    const responsableDatos = normalizar('responsableDatos', { t: 'texto', max: 80 }, entrada.responsableDatos, errores);
    const ck = entrada.checklist && typeof entrada.checklist === 'object' && !Array.isArray(entrada.checklist) ? entrada.checklist : {};
    const checklist = {
        protocoloBrechas: normalizar('protocoloBrechas', { t: 'bool', def: false }, ck.protocoloBrechas, errores),
        ratRevisado: normalizar('ratRevisado', { t: 'bool', def: false }, ck.ratRevisado, errores)
    };

    const encargados = validarListaObjetos(entrada.encargados, 30, 'encargados', 'Los proveedores encargados no tienen el formato esperado.', (it, id, n) => {
        const e = {};
        const nombre = normalizar('nombre', { t: 'texto', max: 80, req: true }, it.nombre, e);
        const servicio = normalizar('servicio', { t: 'texto', max: 80 }, it.servicio, e);
        const datosTratados = normalizar('datosTratados', { t: 'texto', max: 120 }, it.datosTratados, e);
        const pais = normalizar('pais', { t: 'texto', max: 60 }, it.pais, e);
        const duracion = normalizar('duracion', { t: 'texto', max: 80 }, it.duracion, e);
        const transferenciaInternacional = normalizar('transferenciaInternacional', { t: 'bool', def: false }, it.transferenciaInternacional, e);
        const dpaFirmado = normalizar('dpaFirmado', { t: 'bool', def: false }, it.dpaFirmado, e);
        const fechaFirma = normalizar('fechaFirma', { t: 'fecha' }, it.fechaFirma, e);
        const notas = normalizar('notas', { t: 'texto', max: 160 }, it.notas, e);
        if (Object.keys(e).length) return { ok: false, error: `Proveedor ${n}: revisa el nombre o la fecha de firma DPA.` };
        return { ok: true, valor: { id, nombre, servicio, datosTratados, pais, duracion, transferenciaInternacional, dpaFirmado, fechaFirma, notas } };
    }, errores);

    const solicitudesArcop = validarListaObjetos(entrada.solicitudesArcop, 100, 'solicitudesArcop', 'Las solicitudes ARCOP no tienen el formato esperado.', (it, id, n) => {
        const e = {};
        const nombre = normalizar('nombre', { t: 'texto', max: 80, req: true }, it.nombre, e);
        const rut = normalizar('rut', { t: 'rut' }, it.rut, e);
        const correo = normalizar('correo', { t: 'texto', max: 120 }, it.correo, e);
        if (correo && !esCorreoSimple(correo)) e.correo = true;
        const calidad = normalizar('calidad', { t: 'enum', valores: ['trabajador', 'ex_trabajador', 'cliente', 'contacto'], def: 'trabajador' }, it.calidad, e);
        const derecho = normalizar('derecho', { t: 'enum', valores: ['acceso', 'rectificacion', 'supresion', 'cancelacion', 'oposicion', 'portabilidad', 'bloqueo'], def: 'acceso' }, it.derecho, e);
        const fechaRecepcion = normalizar('fechaRecepcion', { t: 'fecha', req: true }, it.fechaRecepcion, e);
        const prorroga = normalizar('prorroga', { t: 'bool', def: false }, it.prorroga, e);
        const estado = normalizar('estado', { t: 'enum', valores: ['pendiente', 'respondida', 'denegada'], def: 'pendiente' }, it.estado, e);
        const fechaRespuesta = normalizar('fechaRespuesta', { t: 'fecha' }, it.fechaRespuesta, e);
        const notas = normalizar('notas', { t: 'texto', max: 200 }, it.notas, e);
        if (Object.keys(e).length) return { ok: false, error: `Solicitud ARCOP ${n}: revisa titular, RUT, correo o fecha de recepción.` };
        return { ok: true, valor: { id, nombre, rut, correo, calidad, derecho, fechaRecepcion, prorroga, estado, fechaRespuesta, notas } };
    }, errores);

    const brechas = validarListaObjetos(entrada.brechas, 50, 'brechas', 'La bitácora de incidentes no tiene el formato esperado.', (it, id, n) => {
        const e = {};
        const fechaHora = normalizar('fechaHora', { t: 'texto', max: 20, req: true }, it.fechaHora, e);
        const origen = normalizar('origen', { t: 'enum', valores: ['equipo', 'malware', 'correo', 'acceso', 'otro'], def: 'otro' }, it.origen, e);
        const datosComprometidos = normalizar('datosComprometidos', { t: 'texto', max: 160 }, it.datosComprometidos, e);
        const naturaleza = normalizar('naturaleza', { t: 'texto', max: 120 }, it.naturaleza, e);
        const efectos = normalizar('efectos', { t: 'texto', max: 160 }, it.efectos, e);
        const afectados = normalizar('afectados', { t: 'texto', max: 40 }, typeof it.afectados === 'number' ? String(it.afectados) : it.afectados, e);
        const notificarTitulares = normalizar('notificarTitulares', { t: 'bool', def: false }, it.notificarTitulares, e);
        const medidas = normalizar('medidas', { t: 'texto', max: 200 }, it.medidas, e);
        const estado = normalizar('estado', { t: 'enum', valores: ['abierta', 'notificada', 'cerrada_sin_riesgo'], def: 'abierta' }, it.estado, e);
        const fechaNotificacion = normalizar('fechaNotificacion', { t: 'fecha' }, it.fechaNotificacion, e);
        if (Object.keys(e).length) return { ok: false, error: `Incidente ${n}: revisa la fecha, tipo u observaciones.` };
        return { ok: true, valor: { id, fechaHora, origen, datosComprometidos, naturaleza, efectos, afectados, notificarTitulares, medidas, estado, fechaNotificacion } };
    }, errores);

    const rat = validarListaObjetos(entrada.rat, 25, 'rat', 'El registro RAT no tiene el formato esperado.', (it, id, n) => {
        const e = {};
        const actividad = normalizar('actividad', { t: 'texto', max: 80, req: true }, it.actividad, e);
        const baseLegal = normalizar('baseLegal', { t: 'texto', max: 80 }, it.baseLegal, e);
        const datosTratados = normalizar('datosTratados', { t: 'texto', max: 140 }, it.datosTratados, e);
        const plazoConservacion = normalizar('plazoConservacion', { t: 'texto', max: 80 }, it.plazoConservacion, e);
        if (Object.keys(e).length) return { ok: false, error: `Actividad RAT ${n}: revisa el nombre o los campos.` };
        return { ok: true, valor: { id, actividad, baseLegal, datosTratados, plazoConservacion } };
    }, errores);

    const cd = entrada.cumplimientoDt && typeof entrada.cumplimientoDt === 'object' && !Array.isArray(entrada.cumplimientoDt) ? entrada.cumplimientoDt : {};
    const cErr = {};
    const cumplimientoDt = {
        trabajadoresPermanentes: normalizar('trabajadoresPermanentes', { t: 'entero', min: 0, max: 5000, def: 0 }, cd.trabajadoresPermanentes, cErr),
        riohsVigente: normalizar('riohsVigente', { t: 'bool', def: false }, cd.riohsVigente, cErr),
        riohsFecha: normalizar('riohsFecha', { t: 'fecha' }, cd.riohsFecha, cErr),
        riohsRegistroDtIsp: normalizar('riohsRegistroDtIsp', { t: 'bool', def: false }, cd.riohsRegistroDtIsp, cErr),
        rihsVigente: normalizar('rihsVigente', { t: 'bool', def: false }, cd.rihsVigente, cErr),
        rihsFecha: normalizar('rihsFecha', { t: 'fecha' }, cd.rihsFecha, cErr),
        cphsActivo: normalizar('cphsActivo', { t: 'bool', def: false }, cd.cphsActivo, cErr),
        asistenciaSistema: normalizar('asistenciaSistema', { t: 'enum', valores: ['', 'libro_papel', 'electronico_res38', 'reloj_control', 'no_aplica'], def: '' }, cd.asistenciaSistema, cErr),
        asistenciaResolucion: normalizar('asistenciaResolucion', { t: 'texto', max: 60 }, cd.asistenciaResolucion, cErr),
        canalKarinActivo: normalizar('canalKarinActivo', { t: 'bool', def: false }, cd.canalKarinActivo, cErr),
        canalKarinMedio: normalizar('canalKarinMedio', { t: 'texto', max: 140 }, cd.canalKarinMedio, cErr),
        canalKarinFecha: normalizar('canalKarinFecha', { t: 'fecha' }, cd.canalKarinFecha, cErr),
        previredAlDia: normalizar('previredAlDia', { t: 'bool', def: false }, cd.previredAlDia, cErr),
        jornadaRevisada42h: normalizar('jornadaRevisada42h', { t: 'bool', def: false }, cd.jornadaRevisada42h, cErr),
        carpetaLinkNotas: normalizar('carpetaLinkNotas', { t: 'texto', max: 300 }, cd.carpetaLinkNotas, cErr)
    };
    if (Object.keys(cErr).length) errores.cumplimientoDt = 'Revisa los campos de la carpeta laboral DT.';

    const denunciasKarin = validarListaObjetos(entrada.denunciasKarin, 60, 'denunciasKarin', 'El registro reservado de denuncias Ley Karin no tiene el formato esperado.', (it, id, n) => {
        const e = {};
        const codigo = normalizar('codigo', { t: 'texto', max: 24 }, it.codigo, e) || `KARIN-${String(n).padStart(3, '0')}`;
        const fechaRecepcion = normalizar('fechaRecepcion', { t: 'fecha', req: true }, it.fechaRecepcion, e);
        const via = normalizar('via', { t: 'enum', valores: ['interna', 'dt', 'suseso'], def: 'interna' }, it.via, e);
        const clasificacion = normalizar('clasificacion', { t: 'enum', valores: ['acoso_sexual', 'acoso_laboral', 'violencia_trabajo'], def: 'acoso_laboral' }, it.clasificacion, e);
        const denunciadoInvolucraEmpleador = normalizar('denunciadoInvolucraEmpleador', { t: 'bool', def: false }, it.denunciadoInvolucraEmpleador, e);
        const medidasResguardo = normalizar('medidasResguardo', { t: 'texto', max: 240 }, it.medidasResguardo, e);
        const fechaResguardo = normalizar('fechaResguardo', { t: 'fecha' }, it.fechaResguardo, e);
        const investigadorInterno = normalizar('investigadorInterno', { t: 'texto', max: 80 }, it.investigadorInterno, e);
        const fechaDerivacionDt = normalizar('fechaDerivacionDt', { t: 'fecha' }, it.fechaDerivacionDt, e);
        const fechaInformeDt = normalizar('fechaInformeDt', { t: 'fecha' }, it.fechaInformeDt, e);
        const fechaPronunciamientoDt = normalizar('fechaPronunciamientoDt', { t: 'fecha' }, it.fechaPronunciamientoDt, e);
        const fechaMedidasFinales = normalizar('fechaMedidasFinales', { t: 'fecha' }, it.fechaMedidasFinales, e);
        const estado = normalizar('estado', { t: 'enum', valores: ['recibida', 'resguardo', 'investigando', 'derivada_dt', 'informe_dt', 'medidas_aplicadas', 'cerrada'], def: 'recibida' }, it.estado, e);
        const notas = normalizar('notas', { t: 'texto', max: 300 }, it.notas, e);
        if (Object.keys(e).length) return { ok: false, error: `Denuncia Ley Karin ${n}: revisa las fechas o clasificación.` };
        return { ok: true, valor: { id, codigo, fechaRecepcion, via, clasificacion, denunciadoInvolucraEmpleador, medidasResguardo, fechaResguardo, investigadorInterno, fechaDerivacionDt, fechaInformeDt, fechaPronunciamientoDt, fechaMedidasFinales, estado, notas } };
    }, errores);

    const documentosFirma = validarListaObjetos(entrada.documentosFirma, 300, 'documentosFirma', 'La matriz de firmas electrónicas no tiene el formato esperado.', (it, id, n) => {
        const e = {};
        if (TIPOS_FIRMA_EXCLUIDOS.indexOf(String(it.tipo || '')) >= 0) {
            return { ok: false, error: `Documento ${n}: finiquitos y cartas de despido no pueden tramitarse por firma electrónica simple.` };
        }
        const trabajadorId = normalizar('trabajadorId', { t: 'texto', max: 64, req: true }, it.trabajadorId, e);
        const tipo = normalizar('tipo', { t: 'enum', valores: TIPOS_FIRMA_PERMITIDOS, req: true }, it.tipo, e);
        const titulo = normalizar('titulo', { t: 'texto', max: 140, req: true }, it.titulo, e);
        const fechaEmision = normalizar('fechaEmision', { t: 'fecha', req: true }, it.fechaEmision, e);
        const correoEnvio = normalizar('correoEnvio', { t: 'texto', max: 120 }, it.correoEnvio, e);
        if (correoEnvio && !esCorreoSimple(correoEnvio)) e.correoEnvio = true;
        const estado = normalizar('estado', { t: 'enum', valores: ['pendiente_envio', 'pendiente_firma', 'firmado', 'anulado'], def: 'pendiente_firma' }, it.estado, e);
        const enviadoAt = normalizar('enviadoAt', { t: 'texto', max: 35 }, it.enviadoAt, e);
        const firmadoAt = normalizar('firmadoAt', { t: 'texto', max: 35 }, it.firmadoAt, e);
        const rutUlt4 = normalizar('rutUlt4', { t: 'texto', max: 6 }, it.rutUlt4, e);
        const hashSha256 = normalizar('hashSha256', { t: 'texto', max: 80 }, it.hashSha256, e);
        const consentido = normalizar('consentido', { t: 'bool', def: false }, it.consentido, e);
        const resumenContenido = normalizar('resumenContenido', { t: 'texto', max: 400 }, it.resumenContenido, e);
        if (Object.keys(e).length) return { ok: false, error: `Documento para firma ${n}: revisa tipo, trabajador, correo o fechas.` };
        return { ok: true, valor: { id, trabajadorId, tipo, titulo, fechaEmision, correoEnvio, estado, enviadoAt, firmadoAt, rutUlt4, hashSha256, consentido, resumenContenido } };
    }, errores);

    if (Object.keys(errores).length) return { ok: false, errores };
    return { ok: true, valor: { correoPrivacidad, responsableDatos, checklist, encargados, solicitudesArcop, brechas, rat, cumplimientoDt, denunciasKarin, documentosFirma } };
}

module.exports = { validarMes, validarHonorarios, validarAusencias, validarPeriodo, validarEmpresa, validarTrabajador, validarPrestamos, validarVacacion, validarDatosLey21719, validarRutaSii, validarPreferencias, validarFinanzas, MAX_BYTES_FINANZAS, IDS_PASOS_RUTA_SII, PREGUNTAS_RUTA_SII, MAX_CONSULTAS_SII, esFechaIso, CAMPOS_EMPRESA, CAMPOS_TRABAJADOR, CAMPOS_MES, AFPS, MAX_LOGO, MAX_PRESTAMOS, MAX_CUOTAS, TIPOS_FIRMA_EXCLUIDOS, TIPOS_FIRMA_PERMITIDOS };

    });

    // ---- api/_pyme/datos.js ----
    definir("datos", {"crypto":"@crypto","./validar":"validar"}, function (module, exports, require, Buffer) {
/**
 * Datos del Asistente Pyme: empresa y trabajadores de una cuenta.
 *
 * Reglas
 *  - Todo dato personal se cifra aqui (AES-256-GCM) antes de pasar al almacen; la base solo ve bytes.
 *  - Cada dato se cifra atado a su cuenta (y a su id en el caso de los trabajadores): copiarlo a otra fila o cuenta lo inutiliza.
 *  - Limite de trabajadores activos: 1 sin pase, 5 con pase vigente y 50 durante el piloto gratuito. Lo aplica el servidor en la misma sentencia SQL del INSERT.
 *  - No puede haber dos trabajadores con el mismo RUT en una empresa, y se permiten hasta 100 en total (activos + inactivos).
 *  - Los préstamos con cuotas van dentro de la ficha (cifrados con ella). Guardar la ficha sin la lista los conserva.
 *  - Las boletas de honorarios van en una fila cifrada por empresa y mes (tabla honorarios, migración 002).
 *
 * Todas las funciones devuelven { ok: true, ... } o { ok: false, estado, codigo, error, errores? } (estado = codigo HTTP).
 */
const crypto = require('crypto');
const V = require('./validar');

const MAX_SIN_PASE = 1;
const MAX_CON_PASE = 5;
const MAX_PILOTO = 50;
// Empresas por cuenta (estudios contables): durante el piloto hasta 25; después, una sola o según el plan de estudio
const MAX_EMPRESAS_PILOTO = 25;
const MAX_EMPRESAS = 1;
const PLANES_ESTUDIO = {
    estudio_independiente: { maxActivos: 50, maxEmpresas: 10 },
    estudio_estudio: { maxActivos: 50, maxEmpresas: 30 },
    estudio_ilimitado: { maxActivos: 50, maxEmpresas: 999 }
};
const MAX_TOTAL = 100;
const MAX_MESES_POR_TRABAJADOR = 120;
const MAX_DOCUMENTOS_POR_TRABAJADOR = 500;
const TIPOS_DOCUMENTO = ['anexo_contrato', 'pacto_horas_extra', 'cert_antiguedad', 'cert_remuneraciones', 'comprobante_feriado', 'carta_159_4', 'carta_161', 'amonestacion', 'anexo_datos', 'constancia_rihs_irl', 'consentimiento_firma', 'contrato', 'anexo_42h', 'finiquito', 'liquidacion'];
const MAX_VACACIONES_POR_TRABAJADOR = 200;
const MAX_MESES_HONORARIOS = 120;
const MAX_FILAS_FINANZAS = 121;       // 10 años de meses más la fila 'base'
const MESES_FINANZAS_INICIAL = 24;    // lo que el panel trae al entrar; un mes anterior se pide al abrirlo
const VERSION_EXPORTACION = 5;

function fallo(estado, codigo, error, errores) {
    const r = { ok: false, estado, codigo, error };
    if (errores) r.errores = errores;
    return r;
}

function crear({ almacen, cifrado, ahora, piloto }) {
    const reloj = ahora || Date.now;
    const iso = () => new Date(reloj()).toISOString();
    const ctxEmpresa = (cuentaId) => `empresas:${cuentaId}`;
    const ctxTrabajador = (cuentaId, id) => `trabajadores:${cuentaId}:${id}`;
    const ctxMes = (cuentaId, id, periodo) => `meses:${cuentaId}:${id}:${periodo}`;
    const ctxVacacion = (cuentaId, trabajadorId, id) => `vacaciones:${cuentaId}:${trabajadorId}:${id}`;
    const ctxHonorarios = (cuentaId, periodo) => `honorarios:${cuentaId}:${periodo}`;
    const ctxFinanzas = (cuentaId, empresaId, periodo) => `finanzas:${cuentaId}:${empresaId}:${periodo}`;

    async function limites(cuentaId) {
        const vence = await almacen.paseVigente(cuentaId, iso());
        // Piloto gratuito (api/_pyme/piloto.js): mientras dure, lo mismo que el Pase de 12 meses, salvo que la cuenta tenga un pase pagado que dure más
        if (piloto && piloto.activo() && (!vence || vence < Date.parse(piloto.vence()))) {
            return { maxActivos: MAX_PILOTO, maxEmpresas: MAX_EMPRESAS_PILOTO, paseVence: piloto.vence(), paseProducto: piloto.producto, piloto: true, pilotoHasta: piloto.fechaFin() };
        }
        const actual = vence ? await almacen.paseActual(cuentaId, iso()) : null;
        const planEstudio = actual && actual.producto ? PLANES_ESTUDIO[actual.producto] : null;
        if (planEstudio) {
            return { maxActivos: planEstudio.maxActivos, maxEmpresas: planEstudio.maxEmpresas, paseVence: new Date(vence).toISOString(), paseProducto: actual.producto };
        }
        return { maxActivos: vence ? MAX_CON_PASE : MAX_SIN_PASE, maxEmpresas: MAX_EMPRESAS, paseVence: vence ? new Date(vence).toISOString() : null, paseProducto: actual ? actual.producto : null };
    }

    /** ¿La cuenta tiene un pase vigente (pagado, de estudio o el piloto)? Lo usan las lecturas del RCV desde el SII. */
    async function tienePase(cuentaId) {
        const lim = await limites(cuentaId);
        return !!(lim.paseVence && Date.parse(lim.paseVence) > Date.parse(iso()));
    }

    /**
     * La empresa con la que trabaja la sesión. Quien tiene empresas asignadas (`cuenta.empresasPermitidas`, el equipo del estudio)
     * solo llega a esas: pedir otra, o no tener ninguna, es como si no existiera.
     */
    async function empresaDe(cuenta) {
        const permitidas = cuenta.empresasPermitidas;
        if (!permitidas) return almacen.obtenerEmpresa(cuenta.cuentaId, cuenta.empresaId);
        if (!permitidas.length) return null;
        if (cuenta.empresaId) return permitidas.indexOf(cuenta.empresaId) >= 0 ? almacen.obtenerEmpresa(cuenta.cuentaId, cuenta.empresaId) : null;
        const todas = await almacen.listarEmpresas(cuenta.cuentaId);
        return todas.find(e => permitidas.indexOf(e.id) >= 0) || null;
    }

    async function leerTrabajadores(cuentaId, empresaId) {
        const filas = await almacen.listarTrabajadores(empresaId);
        return filas.map(f => Object.assign({ id: f.id }, cifrado.descifrar(f.datos, f.version, ctxTrabajador(cuentaId, f.id)), { activo: f.activo }));
    }

    /** Resumen de cada empresa de la cuenta (nombre y RUT) para el selector del panel. */
    async function resumenEmpresas(cuentaId, permitidas) {
        const filas = (await almacen.listarEmpresas(cuentaId)).filter(f => !permitidas || permitidas.indexOf(f.id) >= 0);
        return filas.map(f => {
            const e = cifrado.descifrar(f.datos, f.version, ctxEmpresa(cuentaId));
            return { id: f.id, razonSocial: e.razonSocial || '', rut: e.rut || '' };
        });
    }

    function datosLeyDefecto() {
        return {
            correoPrivacidad: '',
            responsableDatos: '',
            checklist: { protocoloBrechas: false, ratRevisado: false },
            encargados: [],
            solicitudesArcop: [],
            brechas: [],
            rat: [],
            cumplimientoDt: {
                trabajadoresPermanentes: 0,
                riohsVigente: false,
                riohsFecha: '',
                riohsRegistroDtIsp: false,
                rihsVigente: false,
                rihsFecha: '',
                cphsActivo: false,
                asistenciaSistema: '',
                asistenciaResolucion: '',
                canalKarinActivo: false,
                canalKarinMedio: '',
                canalKarinFecha: '',
                previredAlDia: false,
                jornadaRevisada42h: false,
                carpetaLinkNotas: ''
            },
            denunciasKarin: [],
            documentosFirma: []
        };
    }

    /** Todo lo que el panel necesita para dibujarse. Con `cuenta.empresaId` es esa empresa; sin él, la primera. */
    async function estado(cuenta) {
        const lim = await limites(cuenta.cuentaId);
        const fila = await empresaDe(cuenta);
        const empresas = await resumenEmpresas(cuenta.cuentaId, cuenta.empresasPermitidas);
        if (!fila && cuenta.empresaId) return fallo(404, 'no_existe', 'No encontramos esa empresa en tu cuenta.');
        if (!fila) return { ok: true, cuenta: { email: cuenta.email }, empresa: null, empresaId: null, empresas, trabajadores: [], limites: lim, maxTotal: MAX_TOTAL };
        const desc = cifrado.descifrar(fila.datos, fila.version, ctxEmpresa(cuenta.cuentaId));
        const { datosLey21719, rutaSii, preferencias, ...empresa } = desc;
        const trabajadores = await leerTrabajadores(cuenta.cuentaId, fila.id);
        const usaFinanzas = (await almacen.contarFinanzas(fila.id)) > 0;
        return { ok: true, cuenta: { email: cuenta.email }, empresa, empresaId: fila.id, empresas, trabajadores, datosLey21719: datosLey21719 || datosLeyDefecto(), rutaSii: rutaSii || null, preferencias: preferencias || {}, usaFinanzas, limites: lim, maxTotal: MAX_TOTAL };
    }

    async function guardarEmpresa(cuenta, entrada) {
        const v = V.validarEmpresa(entrada);
        if (!v.ok) return fallo(400, 'validacion', 'Revisa los datos de la empresa.', v.errores);
        const fila = await empresaDe(cuenta);
        const previo = fila ? cifrado.descifrar(fila.datos, fila.version, ctxEmpresa(cuenta.cuentaId)) : null;
        // Editar la empresa conserva lo que vive junto a ella: Ley 21.719, primeros pasos SII y preferencias del panel
        const payload = Object.assign({}, v.valor);
        if (previo && previo.datosLey21719) payload.datosLey21719 = previo.datosLey21719;
        if (previo && previo.rutaSii) payload.rutaSii = previo.rutaSii;
        if (previo && previo.preferencias) payload.preferencias = previo.preferencias;
        const c = cifrado.cifrar(payload, ctxEmpresa(cuenta.cuentaId));
        const r = await almacen.guardarEmpresa(cuenta.cuentaId, c.datos, c.version, iso(), cuenta.empresaId);
        if (!r) return fallo(404, 'no_existe', 'No encontramos esa empresa en tu cuenta.');
        return { ok: true, empresa: v.valor, empresaId: r.id };
    }

    /** Guarda la configuración y registros operacionales de Ley 21.719 cifrados junto a la empresa. */
    async function guardarDatosLey21719(cuenta, entrada) {
        const fila = await empresaDe(cuenta);
        if (!fila) return fallo(409, 'sin_empresa', 'Primero guarda los datos de la empresa.');
        const v = V.validarDatosLey21719(entrada);
        if (!v.ok) return fallo(400, 'validacion', 'Revisa los datos de protección de datos.', v.errores);
        const actual = cifrado.descifrar(fila.datos, fila.version, ctxEmpresa(cuenta.cuentaId));
        const c = cifrado.cifrar(Object.assign({}, actual, { datosLey21719: v.valor }), ctxEmpresa(cuenta.cuentaId));
        const r = await almacen.guardarEmpresa(cuenta.cuentaId, c.datos, c.version, iso(), fila.id);
        if (!r) return fallo(404, 'no_existe', 'No encontramos esa empresa en tu cuenta.');
        return { ok: true, datosLey21719: v.valor };
    }

    /** Guarda las respuestas y los pasos hechos de «Primeros pasos SII», cifrados junto a la empresa. */
    async function guardarRutaSii(cuenta, entrada) {
        const fila = await empresaDe(cuenta);
        if (!fila) return fallo(409, 'sin_empresa', 'Primero guarda los datos de la empresa.');
        const v = V.validarRutaSii(entrada);
        if (!v.ok) return fallo(400, 'validacion', 'Revisa los primeros pasos SII.', v.errores);
        const actual = cifrado.descifrar(fila.datos, fila.version, ctxEmpresa(cuenta.cuentaId));
        // Quien no manda «consultas» (por ejemplo una pestaña con la versión anterior) no las borra; una lista vacía sí
        if (entrada && entrada.consultas === undefined) v.valor.consultas = (actual.rutaSii && Array.isArray(actual.rutaSii.consultas)) ? actual.rutaSii.consultas : [];
        const c = cifrado.cifrar(Object.assign({}, actual, { rutaSii: v.valor }), ctxEmpresa(cuenta.cuentaId));
        const r = await almacen.guardarEmpresa(cuenta.cuentaId, c.datos, c.version, iso(), fila.id);
        if (!r) return fallo(404, 'no_existe', 'No encontramos esa empresa en tu cuenta.');
        return { ok: true, rutaSii: v.valor };
    }

    /** Guarda las preferencias del panel de esta empresa (menú en modo Pyme o con todas las herramientas), cifradas con ella. */
    async function guardarPreferencias(cuenta, entrada) {
        const fila = await empresaDe(cuenta);
        if (!fila) return fallo(409, 'sin_empresa', 'Primero guarda los datos de la empresa.');
        const v = V.validarPreferencias(entrada);
        if (!v.ok) return fallo(400, 'validacion', 'Revisa las preferencias.', v.errores);
        const actual = cifrado.descifrar(fila.datos, fila.version, ctxEmpresa(cuenta.cuentaId));
        const preferencias = Object.assign({}, actual.preferencias || {}, v.valor);
        const c = cifrado.cifrar(Object.assign({}, actual, { preferencias }), ctxEmpresa(cuenta.cuentaId));
        const r = await almacen.guardarEmpresa(cuenta.cuentaId, c.datos, c.version, iso(), fila.id);
        if (!r) return fallo(404, 'no_existe', 'No encontramos esa empresa en tu cuenta.');
        return { ok: true, preferencias };
    }

    /** Agrega otra empresa a la cuenta (un cliente más del estudio), dentro del máximo de la cuenta. */
    async function crearEmpresa(cuenta, entrada) {
        const v = V.validarEmpresa(entrada);
        if (!v.ok) return fallo(400, 'validacion', 'Revisa los datos de la empresa.', v.errores);
        const lim = await limites(cuenta.cuentaId);
        const c = cifrado.cifrar(v.valor, ctxEmpresa(cuenta.cuentaId));
        const r = await almacen.crearEmpresa({ cuentaId: cuenta.cuentaId, datos: c.datos, version: c.version, ahoraIso: iso(), maxEmpresas: lim.maxEmpresas });
        if (!r) return fallo(409, 'limite_empresas', lim.piloto ? `El piloto permite hasta ${lim.maxEmpresas} empresas por cuenta.` : `Tu cuenta puede tener ${lim.maxEmpresas} empresa. Para manejar varias empresas escríbenos a contacto@calculolaboral.cl.`);
        return { ok: true, empresa: v.valor, empresaId: r.id };
    }

    /** Borra una empresa con todo lo suyo (trabajadores, meses, documentos, honorarios, enlaces). No se puede deshacer. */
    async function borrarEmpresa(cuenta, empresaId, confirmar) {
        if (!esUuid(empresaId)) return fallo(400, 'validacion', 'Falta indicar qué empresa borrar.');
        if (confirmar !== true) return fallo(400, 'confirmacion', 'Confirma que quieres borrar la empresa y todo lo suyo.');
        const ok = await almacen.borrarEmpresa(cuenta.cuentaId, empresaId);
        if (!ok) return fallo(404, 'no_existe', 'No encontramos esa empresa en tu cuenta.');
        return { ok: true };
    }

    async function crearTrabajador(cuenta, entrada) {
        const fila = await empresaDe(cuenta);
        if (!fila) return fallo(409, 'sin_empresa', 'Primero guarda los datos de la empresa.');
        const v = V.validarTrabajador(entrada);
        if (!v.ok) return fallo(400, 'validacion', 'Revisa los datos del trabajador.', v.errores);
        const existentes = await leerTrabajadores(cuenta.cuentaId, fila.id);
        if (existentes.length >= MAX_TOTAL) return fallo(409, 'limite_total', `Una empresa puede tener hasta ${MAX_TOTAL} trabajadores en el asistente.`);
        if (existentes.some(t => t.rut === v.valor.rut)) return fallo(409, 'rut_repetido', 'Ya existe un trabajador con este RUT.', { rut: 'Ya existe un trabajador con este RUT.' });
        const lim = await limites(cuenta.cuentaId);
        const id = crypto.randomUUID();
        const { activo, ...datos } = v.valor;
        const c = cifrado.cifrar(datos, ctxTrabajador(cuenta.cuentaId, id));
        const creado = await almacen.crearTrabajador({ id, empresaId: fila.id, activo, datos: c.datos, version: c.version, ahoraIso: iso(), maxActivos: lim.maxActivos });
        if (!creado) return fallo(409, 'limite', limiteTexto(lim));
        return { ok: true, trabajador: Object.assign({ id }, datos, { activo }) };
    }

    async function actualizarTrabajador(cuenta, id, entrada) {
        if (!esUuid(id)) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        const fila = await empresaDe(cuenta);
        if (!fila) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        const v = V.validarTrabajador(entrada);
        if (!v.ok) return fallo(400, 'validacion', 'Revisa los datos del trabajador.', v.errores);
        const existentes = await leerTrabajadores(cuenta.cuentaId, fila.id);
        const actual = existentes.find(t => t.id === id);
        if (!actual) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        if (existentes.some(t => t.id !== id && t.rut === v.valor.rut)) return fallo(409, 'rut_repetido', 'Ya existe un trabajador con este RUT.', { rut: 'Ya existe un trabajador con este RUT.' });
        if (v.valor.prestamos === undefined && Array.isArray(actual.prestamos)) v.valor.prestamos = actual.prestamos;
        if (v.valor.bonosFijos === undefined && Array.isArray(actual.bonosFijos)) v.valor.bonosFijos = actual.bonosFijos;
        if (v.valor.ausencias === undefined && Array.isArray(actual.ausencias)) v.valor.ausencias = actual.ausencias;
        const lim = await limites(cuenta.cuentaId);
        const { activo, ...datos } = v.valor;
        const c = cifrado.cifrar(datos, ctxTrabajador(cuenta.cuentaId, id));
        const ok = await almacen.actualizarTrabajador({ id, empresaId: fila.id, activo, datos: c.datos, version: c.version, ahoraIso: iso(), maxActivos: lim.maxActivos });
        if (!ok) return fallo(409, 'limite', limiteTexto(lim));
        return { ok: true, trabajador: Object.assign({ id }, datos, { activo }) };
    }

    /** Reemplaza una lista de la ficha ('prestamos' o 'ausencias') sin tocar el resto. */
    async function guardarListaFicha(cuenta, id, clave, lista, validador) {
        if (!esUuid(id)) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        const fila = await empresaDe(cuenta);
        if (!fila) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        const t = (await leerTrabajadores(cuenta.cuentaId, fila.id)).find(x => x.id === id);
        if (!t) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        const errores = {};
        const valor = validador(lista, errores);
        if (valor === undefined) return fallo(400, 'validacion', errores[clave], errores);
        const { id: _id, activo, ...datos } = t;
        datos[clave] = valor;
        const c = cifrado.cifrar(datos, ctxTrabajador(cuenta.cuentaId, id));
        const lim = await limites(cuenta.cuentaId);
        const ok = await almacen.actualizarTrabajador({ id, empresaId: fila.id, activo, datos: c.datos, version: c.version, ahoraIso: iso(), maxActivos: lim.maxActivos });
        if (!ok) return fallo(409, 'limite', limiteTexto(lim));
        return { ok: true, trabajador: Object.assign({ id }, datos, { activo }) };
    }

    /** Reemplaza las licencias y permisos de un trabajador. */
    async function guardarAusencias(cuenta, id, lista) { return guardarListaFicha(cuenta, id, 'ausencias', lista, V.validarAusencias); }

    /** Reemplaza la lista de préstamos de un trabajador (agregar, eliminar o postergar una cuota). */
    async function guardarPrestamos(cuenta, id, lista) {
        if (!esUuid(id)) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        const fila = await empresaDe(cuenta);
        if (!fila) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        const t = (await leerTrabajadores(cuenta.cuentaId, fila.id)).find(x => x.id === id);
        if (!t) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        const errores = {};
        const prestamos = V.validarPrestamos(lista, errores);
        if (prestamos === undefined) return fallo(400, 'validacion', errores.prestamos, errores);
        const { id: _id, activo, ...datos } = t;
        datos.prestamos = prestamos;
        const c = cifrado.cifrar(datos, ctxTrabajador(cuenta.cuentaId, id));
        const lim = await limites(cuenta.cuentaId);
        const ok = await almacen.actualizarTrabajador({ id, empresaId: fila.id, activo, datos: c.datos, version: c.version, ahoraIso: iso(), maxActivos: lim.maxActivos });
        if (!ok) return fallo(409, 'limite', limiteTexto(lim));
        return { ok: true, trabajador: Object.assign({ id }, datos, { activo }) };
    }

    async function borrarTrabajador(cuenta, id) {
        if (!esUuid(id)) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        const fila = await empresaDe(cuenta);
        if (!fila || !(await almacen.borrarTrabajador(id, fila.id))) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        return { ok: true };
    }

    /**
     * Importa empresa y trabajadores (por ejemplo, los que el usuario tenia en el generador de liquidaciones).
     * La empresa existente solo se reemplaza si viene con datos validos. Los trabajadores que ya existen por RUT se saltan.
     */
    async function importar(cuenta, entrada) {
        if (!entrada || typeof entrada !== 'object') return fallo(400, 'validacion', 'No hay datos para importar.');
        const salida = { ok: true, empresa: false, importados: 0, omitidos: [] };
        if (entrada.empresa) {
            const r = await guardarEmpresa(cuenta, entrada.empresa);
            if (!r.ok) return Object.assign(r, { error: 'Los datos de la empresa no son válidos: ' + Object.keys(r.errores || {}).join(', ') });
            salida.empresa = true;
        }
        const lista = Array.isArray(entrada.trabajadores) ? entrada.trabajadores.slice(0, MAX_TOTAL) : [];
        for (const t of lista) {
            const r = await crearTrabajador(cuenta, t);
            const nombre = (t && typeof t.nombre === 'string' && t.nombre.slice(0, 80)) || 'Sin nombre';
            if (r.ok) salida.importados++;
            else if (r.codigo === 'sin_empresa') return fallo(409, 'sin_empresa', 'Primero guarda los datos de la empresa.');
            else salida.omitidos.push({ nombre, motivo: r.codigo === 'limite' ? 'limite' : r.codigo === 'rut_repetido' ? 'repetido' : 'invalido', detalle: r.errores || null });
        }
        return salida;
    }

    /** Meses guardados de todos los trabajadores (o solo de un periodo), descifrados. */
    async function leerMeses(cuentaId, empresaId, periodo) {
        const filas = await almacen.listarMeses(empresaId, periodo);
        return filas.map(f => ({ trabajadorId: f.trabajadorId, periodo: f.periodo, mes: cifrado.descifrar(f.datos, f.version, ctxMes(cuentaId, f.trabajadorId, f.periodo)) }));
    }

    async function meses(cuenta, periodo) {
        if (!V.validarPeriodo(periodo)) return fallo(400, 'periodo', 'El periodo debe tener el formato AAAA-MM.');
        const fila = await empresaDe(cuenta);
        if (!fila) return { ok: true, periodo, meses: [] };
        return { ok: true, periodo, meses: await leerMeses(cuenta.cuentaId, fila.id, periodo) };
    }

    async function guardarMes(cuenta, trabajadorId, periodo, entrada) {
        if (!esUuid(trabajadorId)) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        if (!V.validarPeriodo(periodo)) return fallo(400, 'periodo', 'El periodo debe tener el formato AAAA-MM.');
        const fila = await empresaDe(cuenta);
        if (!fila || !(await almacen.trabajadorDeEmpresa(trabajadorId, fila.id))) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        const v = V.validarMes(entrada);
        if (!v.ok) return fallo(400, 'validacion', 'Revisa los datos del mes.', v.errores);
        const c = cifrado.cifrar(v.valor, ctxMes(cuenta.cuentaId, trabajadorId, periodo));
        const ok = await almacen.guardarMes({ trabajadorId, empresaId: fila.id, periodo, datos: c.datos, version: c.version, ahoraIso: iso(), maxMeses: MAX_MESES_POR_TRABAJADOR });
        if (!ok) return fallo(409, 'limite_meses', `Cada trabajador puede tener hasta ${MAX_MESES_POR_TRABAJADOR} meses guardados. Elimina los más antiguos.`);
        return { ok: true, trabajadorId, periodo, mes: v.valor };
    }

    async function borrarMes(cuenta, trabajadorId, periodo) {
        if (!esUuid(trabajadorId) || !V.validarPeriodo(periodo)) return fallo(404, 'no_existe', 'No encontramos ese mes.');
        const fila = await empresaDe(cuenta);
        if (!fila || !(await almacen.borrarMes(trabajadorId, fila.id, periodo))) return fallo(404, 'no_existe', 'No encontramos ese mes.');
        return { ok: true };
    }

    /** Anota que se emitió un documento (solo el tipo y la fecha: el texto nunca se guarda). */
    async function registrarDocumento(cuenta, trabajadorId, tipo) {
        if (!esUuid(trabajadorId)) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        if (TIPOS_DOCUMENTO.indexOf(tipo) < 0) return fallo(400, 'tipo', 'Tipo de documento no válido.');
        const fila = await empresaDe(cuenta);
        if (!fila || !(await almacen.trabajadorDeEmpresa(trabajadorId, fila.id))) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        const ok = await almacen.registrarDocumento({ trabajadorId, empresaId: fila.id, tipo, ahoraIso: iso(), maximo: MAX_DOCUMENTOS_POR_TRABAJADOR });
        if (!ok) return fallo(409, 'limite_documentos', 'Ya hay demasiados documentos registrados para este trabajador.');
        return { ok: true };
    }

    /** Historial de documentos emitidos de la empresa (tipo y fecha). */
    async function documentos(cuenta) {
        const fila = await empresaDe(cuenta);
        return { ok: true, documentos: fila ? await almacen.listarDocumentos(fila.id) : [] };
    }

    // ---------- vacaciones ----------
    async function leerVacaciones(cuentaId, empresaId) {
        const filas = await almacen.listarVacaciones(empresaId);
        return filas.map(f => Object.assign({ id: f.id, trabajadorId: f.trabajadorId, creado: f.creado }, cifrado.descifrar(f.datos, f.version, ctxVacacion(cuentaId, f.trabajadorId, f.id))));
    }

    async function vacaciones(cuenta) {
        const fila = await empresaDe(cuenta);
        return { ok: true, vacaciones: fila ? await leerVacaciones(cuenta.cuentaId, fila.id) : [] };
    }

    /** Registra un período de vacaciones (los días hábiles los cuenta el servidor) o un ajuste de días tomados antes. */
    async function guardarVacacion(cuenta, trabajadorId, entrada) {
        if (!esUuid(trabajadorId)) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        const fila = await empresaDe(cuenta);
        if (!fila || !(await almacen.trabajadorDeEmpresa(trabajadorId, fila.id))) return fallo(404, 'no_existe', 'No encontramos al trabajador.');
        const v = V.validarVacacion(entrada, iso().slice(0, 10));
        if (!v.ok) return fallo(400, 'validacion', 'Revisa los datos de las vacaciones.', v.errores);
        if (v.valor.tipo === 'periodo') {
            const otro = (await leerVacaciones(cuenta.cuentaId, fila.id)).find(x => x.trabajadorId === trabajadorId && x.tipo === 'periodo' && x.desde <= v.valor.hasta && v.valor.desde <= x.hasta);
            if (otro) return fallo(409, 'se_cruza', 'Se cruza con otro período registrado (' + otro.desde + ' al ' + otro.hasta + ').', { desde: 'Se cruza con otro período registrado.' });
        }
        const id = crypto.randomUUID();
        const c = cifrado.cifrar(v.valor, ctxVacacion(cuenta.cuentaId, trabajadorId, id));
        const ok = await almacen.crearVacacion({ id, trabajadorId, empresaId: fila.id, datos: c.datos, version: c.version, ahoraIso: iso(), maximo: MAX_VACACIONES_POR_TRABAJADOR });
        if (!ok) return fallo(409, 'limite_vacaciones', 'Ya hay demasiados registros de vacaciones para este trabajador.');
        return { ok: true, vacacion: Object.assign({ id, trabajadorId, creado: iso() }, v.valor) };
    }

    async function borrarVacacion(cuenta, id) {
        if (!esUuid(id)) return fallo(404, 'no_existe', 'No encontramos ese registro.');
        const fila = await empresaDe(cuenta);
        if (!fila || !(await almacen.borrarVacacion(id, fila.id))) return fallo(404, 'no_existe', 'No encontramos ese registro.');
        return { ok: true };
    }

    // ---------- boletas de honorarios ----------
    async function leerHonorarios(cuentaId, empresaId, periodo) {
        const filas = await almacen.listarHonorarios(empresaId, periodo);
        return filas.map(f => ({ periodo: f.periodo, boletas: cifrado.descifrar(f.datos, f.version, ctxHonorarios(cuentaId, f.periodo)) }));
    }

    async function honorarios(cuenta, periodo) {
        if (!V.validarPeriodo(periodo)) return fallo(400, 'periodo', 'El periodo debe tener el formato AAAA-MM.');
        const fila = await empresaDe(cuenta);
        if (!fila) return { ok: true, periodo, boletas: [] };
        const r = await leerHonorarios(cuenta.cuentaId, fila.id, periodo);
        return { ok: true, periodo, boletas: r[0] ? r[0].boletas : [] };
    }

    /** Reemplaza las boletas del mes; una lista vacía borra el mes. */
    async function guardarHonorarios(cuenta, periodo, entrada) {
        if (!V.validarPeriodo(periodo)) return fallo(400, 'periodo', 'El periodo debe tener el formato AAAA-MM.');
        const fila = await empresaDe(cuenta);
        if (!fila) return fallo(409, 'sin_empresa', 'Primero guarda los datos de la empresa.');
        const v = V.validarHonorarios(entrada, periodo);
        if (!v.ok) return fallo(400, 'validacion', v.errores.boletas, v.errores);
        if (!v.valor.length) {
            await almacen.borrarHonorarios(fila.id, periodo);
            return { ok: true, periodo, boletas: [] };
        }
        const c = cifrado.cifrar(v.valor, ctxHonorarios(cuenta.cuentaId, periodo));
        const ok = await almacen.guardarHonorarios({ empresaId: fila.id, periodo, datos: c.datos, version: c.version, ahoraIso: iso(), maxPeriodos: MAX_MESES_HONORARIOS });
        if (!ok) return fallo(409, 'limite_honorarios', `Puedes guardar boletas de hasta ${MAX_MESES_HONORARIOS} meses. Elimina las de los meses más antiguos.`);
        return { ok: true, periodo, boletas: v.valor };
    }

    // ---------- finanzas (flujo de caja, cobranzas, pagos, conciliación, Mi Contador) ----------
    function mesesAtras(periodo, n) {
        const [a, m] = periodo.split('-').map(Number);
        const t = a * 12 + (m - 1) - n;
        return Math.floor(t / 12) + '-' + String(t % 12 + 1).padStart(2, '0');
    }

    async function leerFinanzas(cuentaId, empresaId, desde, hasta) {
        const filas = await almacen.listarFinanzas(empresaId, desde, hasta);
        if (filas === null) return null;
        return filas.map(f => ({ periodo: f.periodo, revision: f.revision, datos: cifrado.descifrar(f.datos, f.version, ctxFinanzas(cuentaId, empresaId, f.periodo)) }));
    }

    /**
     * La fila 'base' y los meses entre `desde` y `hasta` (por defecto, los últimos 24 hasta el mes de hoy).
     * `disponible: false` si la tabla todavía no existe: el panel sigue con lo del navegador.
     */
    async function finanzas(cuenta, consulta) {
        const q = consulta || {};
        const hoy = iso().slice(0, 7);
        const hasta = q.hasta === undefined ? null : q.hasta;
        const desde = q.desde === undefined ? mesesAtras(hoy, MESES_FINANZAS_INICIAL - 1) : q.desde;
        if ((desde !== null && !V.validarPeriodo(desde)) || (hasta !== null && !V.validarPeriodo(hasta))) return fallo(400, 'periodo', 'El periodo debe tener el formato AAAA-MM.');
        const fila = await empresaDe(cuenta);
        if (!fila) return { ok: true, disponible: true, desde, hasta, filas: [] };
        const filas = await leerFinanzas(cuenta.cuentaId, fila.id, desde, hasta);
        if (filas === null) return { ok: true, disponible: false, desde, hasta, filas: [] };
        return { ok: true, disponible: true, desde, hasta, filas };
    }

    /** Guarda una fila (un mes o 'base') solo si se partió de su última revisión; si no, 409 «conflicto». */
    async function guardarFinanzas(cuenta, entrada) {
        const fila = await empresaDe(cuenta);
        if (!fila) return fallo(409, 'sin_empresa', 'Primero guarda los datos de la empresa.');
        const v = V.validarFinanzas(entrada);
        if (!v.ok) return fallo(400, 'validacion', Object.values(v.errores)[0], v.errores);
        const { periodo, revision, datos: d } = v.valor;
        const c = cifrado.cifrar(d, ctxFinanzas(cuenta.cuentaId, fila.id, periodo));
        const r = await almacen.guardarFinanzas({ empresaId: fila.id, periodo, datos: c.datos, version: c.version, revision, ahoraIso: iso(), maxFilas: MAX_FILAS_FINANZAS });
        if (r.ok) return { ok: true, periodo, revision: r.revision };
        if (r.motivo === 'sin_tabla') return fallo(503, 'finanzas_no_disponible', 'Las finanzas todavía se guardan solo en este navegador.');
        if (r.motivo === 'limite') return fallo(409, 'limite_finanzas', 'Llegaste al máximo de meses de finanzas guardados para esta empresa.');
        return fallo(409, 'conflicto', 'Este mes cambió en otro dispositivo o pestaña. Recarga para ver la versión guardada.');
    }

    // ---------- avisos por correo (preferencia de la cuenta) ----------
    async function avisosCorreo(cuenta) {
        return Object.assign({ ok: true }, await almacen.obtenerAvisosCorreo(cuenta.cuentaId));
    }
    async function guardarAvisosCorreo(cuenta, activo) {
        if (typeof activo !== 'boolean') return fallo(400, 'validacion', 'Indica si quieres recibir los avisos por correo.');
        await almacen.guardarAvisosCorreo(cuenta.cuentaId, activo, iso());
        return { ok: true, activo };
    }

    async function leerDocumentosExport(cuenta) {
        const fila = await empresaDe(cuenta);
        return fila ? almacen.listarDocumentos(fila.id) : [];
    }

    async function leerMesesExport(cuenta) {
        const fila = await empresaDe(cuenta);
        return fila ? leerMeses(cuenta.cuentaId, fila.id, null) : [];
    }

    async function leerFinanzasExport(cuenta) {
        const fila = await empresaDe(cuenta);
        const r = fila ? await leerFinanzas(cuenta.cuentaId, fila.id, null, null) : [];
        return (r || []).map(f => ({ periodo: f.periodo, datos: f.datos }));
    }

    async function leerHonorariosExport(cuenta) {
        const fila = await empresaDe(cuenta);
        return fila ? leerHonorarios(cuenta.cuentaId, fila.id, null) : [];
    }

    /** Todo lo guardado, descifrado, para que la persona lo descargue. */
    async function exportar(cuenta) {
        const e = await estado(cuenta);
        return {
            ok: true,
            archivo: {
                formato: 'calculolaboral-asistente-pyme',
                version: VERSION_EXPORTACION,
                exportado: iso(),
                cuenta: { email: cuenta.email },
                empresa: e.empresa,
                datosLey21719: e.datosLey21719,
                rutaSii: e.rutaSii,
                preferencias: e.preferencias,
                trabajadores: e.trabajadores,
                meses: await leerMesesExport(cuenta),
                documentos: await leerDocumentosExport(cuenta),
                vacaciones: (await vacaciones(cuenta)).vacaciones,
                honorarios: await leerHonorariosExport(cuenta),
                finanzas: await leerFinanzasExport(cuenta)
            }
        };
    }

    async function borrarCuenta(cuenta, confirmar) {
        if (typeof confirmar !== 'string' || confirmar.trim().toLowerCase() !== cuenta.email) {
            return fallo(400, 'confirmacion', 'Escribe tu correo exactamente para confirmar que quieres eliminar la cuenta.');
        }
        await almacen.borrarCuenta(cuenta.cuentaId);
        return { ok: true };
    }

    return { estado, tienePase, guardarEmpresa, crearEmpresa, borrarEmpresa, guardarDatosLey21719, guardarRutaSii, guardarPreferencias, crearTrabajador, actualizarTrabajador, guardarPrestamos, guardarAusencias, borrarTrabajador, meses, guardarMes, borrarMes, registrarDocumento, documentos, vacaciones, guardarVacacion, borrarVacacion, honorarios, guardarHonorarios, finanzas, guardarFinanzas, avisosCorreo, guardarAvisosCorreo, importar, exportar, borrarCuenta };
}

function limiteTexto(lim) {
    if (lim.piloto) return `El piloto gratuito permite hasta ${MAX_PILOTO} trabajadores activos.`;
    if (lim.paseVence) {
        const cap = lim.maxActivos || MAX_CON_PASE;
        return cap > MAX_CON_PASE
            ? `Tu plan de estudio permite hasta ${cap} trabajadores activos.`
            : `Tu pase permite hasta ${MAX_CON_PASE} trabajadores activos.`;
    }
    return `Sin pase puedes tener ${MAX_SIN_PASE} trabajador activo. Con el Pase Pyme son hasta ${MAX_CON_PASE}.`;
}

function esUuid(s) { return typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s); }

module.exports = { crear, MAX_SIN_PASE, MAX_CON_PASE, MAX_PILOTO, MAX_EMPRESAS, MAX_EMPRESAS_PILOTO, PLANES_ESTUDIO, MAX_TOTAL, MAX_MESES_POR_TRABAJADOR, MAX_MESES_HONORARIOS, MAX_DOCUMENTOS_POR_TRABAJADOR, MAX_VACACIONES_POR_TRABAJADOR, TIPOS_DOCUMENTO, VERSION_EXPORTACION };

    });

    // ---- tools/pyme_almacen_memoria.js ----
    definir("almacen", {"crypto":"@crypto"}, function (module, exports, require, Buffer) {
// Almacen en memoria con la misma interfaz que api/_pyme/almacen.js, para probar las cuentas sin base de datos.
'use strict';
const crypto = require('crypto');

function crearAlmacenMemoria(opciones) {
    const E = { enlaces: [], cuentas: [], sesiones: [], intentos: {}, auditoria: [], actividad: [], miembros: [], portalClientes: [], empresas: [], trabajadores: [], pases: [], meses: [], documentos: [], vacaciones: [], honorarios: [], finanzas: [], avisos: [], enlaces: [], comentarios: [] };
    const t = iso => Date.parse(iso);

    return {
        _estado: E,
        async limpiar(ahoraIso) {
            E.enlaces = E.enlaces.filter(e => t(e.vence) >= t(ahoraIso) - 86400000);
            E.sesiones = E.sesiones.filter(s => t(s.vence) >= t(ahoraIso) - 86400000);
            Object.keys(E.intentos).forEach(k => { if (t(E.intentos[k].ventana) < t(ahoraIso) - 2 * 86400000) delete E.intentos[k]; });
        },
        async sumarIntento(clave, ventanaIso) {
            const k = clave + '|' + ventanaIso;
            E.intentos[k] = E.intentos[k] || { ventana: ventanaIso, cuenta: 0 };
            return ++E.intentos[k].cuenta;
        },
        async crearEnlace({ email, tokenHash, creado, vence }) {
            if (E.enlaces.some(e => e.tokenHash === tokenHash)) throw new Error('token_hash repetido');
            E.enlaces.push({ email, tokenHash, creado, vence, usado: null });
        },
        async buscarEnlace(tokenHash, ahoraIso) {
            const e = E.enlaces.find(x => x.tokenHash === tokenHash && !x.usado && t(x.vence) > t(ahoraIso));
            return e ? { email: e.email } : null;
        },
        async consumirEnlace(tokenHash, ahoraIso) {
            const e = E.enlaces.find(x => x.tokenHash === tokenHash && !x.usado && t(x.vence) > t(ahoraIso));
            if (!e) return null;
            e.usado = ahoraIso;
            return e.email;
        },
        async buscarCuentaPorEmail(email) {
            const c = E.cuentas.find(x => x.email === email);
            return c ? { id: c.id, aceptoEncargo: !!c.aceptoEncargo } : null;
        },
        async upsertCuenta(email, aceptoIso, ahoraIso) {
            let c = E.cuentas.find(x => x.email === email);
            if (!c) { c = { id: crypto.randomUUID(), email, aceptoEncargo: null, creada: ahoraIso }; E.cuentas.push(c); }
            c.ultimoAcceso = ahoraIso;
            c.aceptoEncargo = c.aceptoEncargo || aceptoIso || null;
            return { id: c.id };
        },
        async crearSesion({ cuentaId, tokenHash, creada, vence }) {
            if (E.sesiones.some(s => s.tokenHash === tokenHash)) throw new Error('token_hash repetido');
            E.sesiones.push({ id: crypto.randomUUID(), cuentaId, tokenHash, creada, vence, revocada: null });
        },
        async buscarSesion(tokenHash, ahoraIso) {
            const s = E.sesiones.find(x => x.tokenHash === tokenHash && !x.revocada && t(x.vence) > t(ahoraIso));
            if (!s) return null;
            const c = E.cuentas.find(x => x.id === s.cuentaId);
            return { sesionId: s.id, cuentaId: s.cuentaId, email: c.email, vence: t(s.vence) };
        },
        async extenderSesion(sesionId, venceIso) { E.sesiones.find(x => x.id === sesionId).vence = venceIso; },
        async revocarSesion(tokenHash, ahoraIso) {
            const s = E.sesiones.find(x => x.tokenHash === tokenHash && !x.revocada);
            if (s) s.revocada = ahoraIso;
        },
        async registrarAuditoria(a) { E.auditoria.push(a); },
        async listarPortalClientes(estudioId, empresaId) {
            return E.portalClientes.filter(p => p.estudioId === estudioId && (!empresaId || p.empresaId === empresaId))
                .map(p => ({ id: p.id, empresaId: p.empresaId, email: p.email, secciones: Object.assign({}, p.secciones), creado: p.creado, ultimoAcceso: p.ultimoAcceso || null }));
        },
        async crearPortalCliente({ estudioId, empresaId, email, secciones, invitadoPor, maxPorEmpresa, ahoraIso }) {
            const actuales = E.portalClientes.filter(p => p.empresaId === empresaId);
            if (actuales.length >= (maxPorEmpresa || 1)) return null;
            if (actuales.some(p => p.email === email)) throw new Error('cliente repetido');
            const id = crypto.randomUUID();
            E.portalClientes.push({ id, estudioId, empresaId, email, secciones: Object.assign({}, secciones), invitadoPor, creado: ahoraIso || new Date().toISOString() });
            return { id };
        },
        async actualizarPortalCliente(estudioId, id, { secciones }) {
            const p = E.portalClientes.find(x => x.id === id && x.estudioId === estudioId);
            if (p) p.secciones = Object.assign({}, secciones);
        },
        async borrarPortalCliente(estudioId, id) {
            const n = E.portalClientes.length;
            E.portalClientes = E.portalClientes.filter(x => !(x.id === id && x.estudioId === estudioId));
            return E.portalClientes.length < n;
        },
        async buscarPortalPorEmail(email) {
            return E.portalClientes.filter(p => p.email === email).map(p => ({
                id: p.id, estudioId: p.estudioId, empresaId: p.empresaId, secciones: Object.assign({}, p.secciones),
                titular: (E.cuentas.find(c => c.id === p.estudioId) || {}).email
            }));
        },
        async tocarPortalCliente(id, ahoraIso) {
            const p = E.portalClientes.find(x => x.id === id);
            if (p) p.ultimoAcceso = ahoraIso;
        },
        async listarMiembros(estudioId) { return E.miembros.filter(m => m.estudioId === estudioId).map(m => ({ id: m.id, email: m.email, rol: m.rol, empresas: m.empresas.slice(), ultimoAcceso: m.ultimoAcceso || null })); },
        async crearMiembro({ estudioId, email, rol, empresas, invitadoPor, maxMiembros }) {
            if (E.miembros.filter(m => m.estudioId === estudioId).length >= maxMiembros) return null;
            if (E.miembros.some(m => m.estudioId === estudioId && m.email === email)) throw new Error('miembro repetido');
            const m = { id: crypto.randomUUID(), estudioId, email, rol, empresas: (empresas || []).slice(), invitadoPor };
            E.miembros.push(m);
            return { id: m.id };
        },
        async actualizarMiembro(estudioId, id, { rol, empresas }) { const m = E.miembros.find(x => x.id === id && x.estudioId === estudioId); if (m) { m.rol = rol; m.empresas = (empresas || []).slice(); } },
        async borrarMiembro(estudioId, id) { const n = E.miembros.length; E.miembros = E.miembros.filter(x => !(x.id === id && x.estudioId === estudioId)); return E.miembros.length < n; },
        async buscarMiembro(estudioId, email) { const m = E.miembros.find(x => x.estudioId === estudioId && x.email === email); return m ? { id: m.id, rol: m.rol, empresas: m.empresas.slice() } : null; },
        async tocarMiembro(id, ahoraIso) { const m = E.miembros.find(x => x.id === id); if (m) m.ultimoAcceso = ahoraIso; },
        async estudiosDeMiembro(email) { return E.miembros.filter(m => m.email === email).map(m => ({ estudioId: m.estudioId, rol: m.rol, titular: (E.cuentas.find(c => c.id === m.estudioId) || {}).email })); },
        async registrarActividad(a) { E.actividad.push(Object.assign({ id: E.actividad.length + 1 }, a)); },
        async listarActividad(cuentaId, limite) {
            return E.actividad.filter(x => x.cuentaId === cuentaId).sort((x, y) => y.id - x.id).slice(0, limite)
                .map(x => ({ id: x.id, empresaId: x.empresaId || null, actorId: x.actorId || null, accion: x.accion, origen: x.origen || 'servidor', cuando: x.cuando }));
        },

        // ---- empresa y trabajadores ----
        async obtenerEmpresa(cuentaId, empresaId) {
            const e = empresaId ? E.empresas.find(x => x.cuentaId === cuentaId && x.id === empresaId) : E.empresas.find(x => x.cuentaId === cuentaId);
            return e ? { id: e.id, datos: Buffer.from(e.datos), version: e.version } : null;
        },
        async listarEmpresas(cuentaId) {
            return E.empresas.filter(x => x.cuentaId === cuentaId).map(e => ({ id: e.id, datos: Buffer.from(e.datos), version: e.version }));
        },
        async guardarEmpresa(cuentaId, datos, version, ahoraIso, empresaId) {
            let e = empresaId ? E.empresas.find(x => x.cuentaId === cuentaId && x.id === empresaId) : E.empresas.find(x => x.cuentaId === cuentaId);
            if (!e && empresaId) return null;
            if (!e) { e = { id: crypto.randomUUID(), cuentaId }; E.empresas.push(e); }
            e.datos = Buffer.from(datos); e.version = version;
            return { id: e.id };
        },
        async crearEmpresa({ cuentaId, datos, version, maxEmpresas }) {
            if (E.empresas.filter(x => x.cuentaId === cuentaId).length >= maxEmpresas) return null;
            const e = { id: crypto.randomUUID(), cuentaId, datos: Buffer.from(datos), version };
            E.empresas.push(e);
            return { id: e.id };
        },
        async borrarEmpresa(cuentaId, empresaId) {
            if (!E.empresas.some(x => x.cuentaId === cuentaId && x.id === empresaId)) return false;
            const tids = E.trabajadores.filter(x => x.empresaId === empresaId).map(x => x.id);
            E.meses = E.meses.filter(m => tids.indexOf(m.trabajadorId) < 0);
            E.documentos = E.documentos.filter(m => tids.indexOf(m.trabajadorId) < 0);
            E.vacaciones = E.vacaciones.filter(m => tids.indexOf(m.trabajadorId) < 0);
            E.enlaces = E.enlaces.filter(m => tids.indexOf(m.trabajadorId) < 0);
            E.trabajadores = E.trabajadores.filter(x => x.empresaId !== empresaId);
            E.honorarios = E.honorarios.filter(x => x.empresaId !== empresaId);
            E.finanzas = E.finanzas.filter(x => x.empresaId !== empresaId);
            E.empresas = E.empresas.filter(x => x.id !== empresaId);
            return true;
        },
        async listarTrabajadores(empresaId) {
            return E.trabajadores.filter(x => x.empresaId === empresaId).map(x => ({ id: x.id, activo: x.activo, datos: Buffer.from(x.datos), version: x.version }));
        },
        async crearTrabajador({ id, empresaId, activo, datos, version, maxActivos }) {
            if (activo && E.trabajadores.filter(x => x.empresaId === empresaId && x.activo).length >= maxActivos) return false;
            E.trabajadores.push({ id, empresaId, activo, datos: Buffer.from(datos), version });
            return true;
        },
        async actualizarTrabajador({ id, empresaId, activo, datos, version, maxActivos }) {
            const t = E.trabajadores.find(x => x.id === id && x.empresaId === empresaId);
            if (!t) return false;
            if (activo && !t.activo && E.trabajadores.filter(x => x.empresaId === empresaId && x.activo).length >= maxActivos) return false;
            t.activo = activo; t.datos = Buffer.from(datos); t.version = version;
            return true;
        },
        async borrarTrabajador(id, empresaId) {
            const i = E.trabajadores.findIndex(x => x.id === id && x.empresaId === empresaId);
            if (i < 0) return false;
            E.meses = E.meses.filter(m => m.trabajadorId !== id);
            E.enlaces = E.enlaces.filter(m => m.trabajadorId !== id);
            E.documentos = E.documentos.filter(m => m.trabajadorId !== id);
            E.vacaciones = E.vacaciones.filter(m => m.trabajadorId !== id);
            E.trabajadores.splice(i, 1);
            return true;
        },
        // ---- meses de liquidacion ----
        async trabajadorDeEmpresa(id, empresaId) { return E.trabajadores.some(x => x.id === id && x.empresaId === empresaId); },
        async listarMeses(empresaId, periodo) {
            const ids = E.trabajadores.filter(x => x.empresaId === empresaId).map(x => x.id);
            return E.meses.filter(m => ids.indexOf(m.trabajadorId) >= 0 && (!periodo || m.periodo === periodo))
                .map(m => ({ trabajadorId: m.trabajadorId, periodo: m.periodo, datos: Buffer.from(m.datos), version: m.version }));
        },
        async obtenerMes(trabajadorId, empresaId, periodo) {
            if (!E.trabajadores.some(x => x.id === trabajadorId && x.empresaId === empresaId)) return null;
            const m = E.meses.find(x => x.trabajadorId === trabajadorId && x.periodo === periodo);
            return m ? { datos: Buffer.from(m.datos), version: m.version } : null;
        },
        async guardarMes({ trabajadorId, empresaId, periodo, datos, version, maxMeses }) {
            if (!E.trabajadores.some(x => x.id === trabajadorId && x.empresaId === empresaId)) return false;
            const m = E.meses.find(x => x.trabajadorId === trabajadorId && x.periodo === periodo);
            if (m) { m.datos = Buffer.from(datos); m.version = version; return true; }
            if (E.meses.filter(x => x.trabajadorId === trabajadorId).length >= maxMeses) return false;
            E.meses.push({ trabajadorId, periodo, datos: Buffer.from(datos), version });
            return true;
        },
        async borrarMes(trabajadorId, empresaId, periodo) {
            if (!E.trabajadores.some(x => x.id === trabajadorId && x.empresaId === empresaId)) return false;
            const i = E.meses.findIndex(x => x.trabajadorId === trabajadorId && x.periodo === periodo);
            if (i < 0) return false;
            E.meses.splice(i, 1);
            return true;
        },
        // ---- liquidación compartida por enlace ----
        async crearEnlaceLiquidacion({ cuentaId, empresaId, trabajadorId, periodo, tokenHash, pagada, ahoraIso, venceIso }) {
            if (!E.trabajadores.some(x => x.id === trabajadorId && x.empresaId === empresaId)) return false;
            E.enlaces = E.enlaces.filter(x => !(x.trabajadorId === trabajadorId && x.periodo === periodo));
            E.enlaces.push({ tokenHash, cuentaId, trabajadorId, periodo, pagada, creado: ahoraIso, vence: venceIso, primeraVista: null, ultimaVista: null, vistas: 0 });
            return true;
        },
        async listarEnlacesLiquidacion(cuentaId, periodo) {
            return E.enlaces.filter(x => x.cuentaId === cuentaId && x.periodo === periodo).map(x => ({ trabajadorId: x.trabajadorId, periodo: x.periodo, creado: x.creado, vence: x.vence, primeraVista: x.primeraVista, ultimaVista: x.ultimaVista, vistas: x.vistas }));
        },
        async borrarEnlaceLiquidacion(cuentaId, trabajadorId, periodo) {
            const n = E.enlaces.length;
            E.enlaces = E.enlaces.filter(x => !(x.cuentaId === cuentaId && x.trabajadorId === trabajadorId && x.periodo === periodo));
            return E.enlaces.length < n;
        },
        async abrirEnlaceLiquidacion(tokenHash, ahoraIso) {
            const x = E.enlaces.find(e => e.tokenHash === tokenHash && t(e.vence) > t(ahoraIso));
            if (!x) return null;
            x.vistas++; x.ultimaVista = ahoraIso; x.primeraVista = x.primeraVista || ahoraIso;
            return { cuentaId: x.cuentaId, trabajadorId: x.trabajadorId, periodo: x.periodo, pagada: x.pagada };
        },
        // ---- opiniones del piloto ----
        async guardarComentario({ cuentaId, tipo, pantalla, texto, contacto, ahoraIso, maxPorDia }) {
            const hoy = E.comentarios.filter(c => c.cuentaId === cuentaId && t(c.creado) > t(ahoraIso) - 86400000).length;
            if (hoy >= maxPorDia) return null;
            const id = crypto.randomUUID();
            E.comentarios.push({ id, cuentaId, tipo, pantalla, texto, contacto, creado: ahoraIso });
            return id;
        },

        // ---- avisos por correo ----
        async obtenerAvisosCorreo(cuentaId) {
            const a = E.avisos.find(x => x.cuentaId === cuentaId);
            return a ? { activo: a.activo, ultimoEnvio: a.ultimoEnvio || null } : { activo: false, ultimoEnvio: null };
        },
        async guardarAvisosCorreo(cuentaId, activo) {
            const a = E.avisos.find(x => x.cuentaId === cuentaId);
            if (a) a.activo = activo; else E.avisos.push({ cuentaId, activo, enviados: {}, ultimoEnvio: null });
        },
        async cuentasConAvisos(limite) {
            return E.avisos.filter(a => a.activo).slice(0, limite).map(a => ({ cuentaId: a.cuentaId, email: (E.cuentas.find(c => c.id === a.cuentaId) || {}).email, enviados: JSON.parse(JSON.stringify(a.enviados)) }))
                .filter(a => a.email);
        },
        async registrarEnvioAvisos(cuentaId, enviados, ahoraIso) {
            const a = E.avisos.find(x => x.cuentaId === cuentaId);
            if (a) { a.enviados = JSON.parse(JSON.stringify(enviados)); a.ultimoEnvio = ahoraIso; }
        },
        // ---- finanzas (misma regla de revisión que la base) ----
        async listarFinanzas(empresaId, desde, hasta) {
            if (opciones && opciones.sinFinanzas) return null;
            return E.finanzas.filter(f => f.empresaId === empresaId && (f.periodo === 'base' || ((!desde || f.periodo >= desde) && (!hasta || f.periodo <= hasta))))
                .sort((a, b) => a.periodo < b.periodo ? -1 : 1)
                .map(f => ({ periodo: f.periodo, datos: Buffer.from(f.datos), version: f.version, revision: f.revision }));
        },
        async contarFinanzas(empresaId) {
            if (opciones && opciones.sinFinanzas) return 0;
            return E.finanzas.filter(f => f.empresaId === empresaId).length;
        },
        async guardarFinanzas({ empresaId, periodo, datos, version, revision, maxFilas }) {
            if (opciones && opciones.sinFinanzas) return { ok: false, motivo: 'sin_tabla' };
            if (!E.empresas.some(x => x.id === empresaId)) return { ok: false, motivo: 'conflicto' };
            const f = E.finanzas.find(x => x.empresaId === empresaId && x.periodo === periodo);
            if (revision === 0) {
                if (f) return { ok: false, motivo: 'conflicto' };
                if (E.finanzas.filter(x => x.empresaId === empresaId).length >= maxFilas) return { ok: false, motivo: 'limite' };
                E.finanzas.push({ empresaId, periodo, datos: Buffer.from(datos), version, revision: 1 });
                return { ok: true, revision: 1 };
            }
            if (!f || f.revision !== revision) return { ok: false, motivo: 'conflicto' };
            f.datos = Buffer.from(datos); f.version = version; f.revision += 1;
            return { ok: true, revision: f.revision };
        },

        // ---- boletas de honorarios ----
        async listarHonorarios(empresaId, periodo) {
            return E.honorarios.filter(h => h.empresaId === empresaId && (!periodo || h.periodo === periodo)).sort((a, b) => a.periodo < b.periodo ? -1 : 1)
                .map(h => ({ periodo: h.periodo, datos: Buffer.from(h.datos), version: h.version }));
        },
        async guardarHonorarios({ empresaId, periodo, datos, version, maxPeriodos }) {
            if (!E.empresas.some(x => x.id === empresaId)) return false;
            const h = E.honorarios.find(x => x.empresaId === empresaId && x.periodo === periodo);
            if (h) { h.datos = Buffer.from(datos); h.version = version; return true; }
            if (E.honorarios.filter(x => x.empresaId === empresaId).length >= maxPeriodos) return false;
            E.honorarios.push({ empresaId, periodo, datos: Buffer.from(datos), version });
            return true;
        },
        async borrarHonorarios(empresaId, periodo) {
            const i = E.honorarios.findIndex(x => x.empresaId === empresaId && x.periodo === periodo);
            if (i < 0) return false;
            E.honorarios.splice(i, 1);
            return true;
        },
        // ---- documentos emitidos ----
        async registrarDocumento({ trabajadorId, empresaId, tipo, ahoraIso, maximo }) {
            if (!E.trabajadores.some(x => x.id === trabajadorId && x.empresaId === empresaId)) return false;
            if (E.documentos.filter(d => d.trabajadorId === trabajadorId).length >= maximo) return false;
            E.documentos.push({ trabajadorId, tipo, emitido: new Date(ahoraIso).toISOString() });
            return true;
        },
        async listarDocumentos(empresaId) {
            const ids = E.trabajadores.filter(x => x.empresaId === empresaId).map(x => x.id);
            return E.documentos.filter(d => ids.indexOf(d.trabajadorId) >= 0).map(d => Object.assign({}, d));
        },
        // ---- vacaciones ----
        async listarVacaciones(empresaId) {
            const ids = E.trabajadores.filter(x => x.empresaId === empresaId).map(x => x.id);
            return E.vacaciones.filter(v => ids.indexOf(v.trabajadorId) >= 0).map(v => ({ id: v.id, trabajadorId: v.trabajadorId, datos: Buffer.from(v.datos), version: v.version, creado: v.creado }));
        },
        async crearVacacion({ id, trabajadorId, empresaId, datos, version, ahoraIso, maximo }) {
            if (!E.trabajadores.some(x => x.id === trabajadorId && x.empresaId === empresaId)) return false;
            if (E.vacaciones.filter(v => v.trabajadorId === trabajadorId).length >= maximo) return false;
            E.vacaciones.push({ id, trabajadorId, datos: Buffer.from(datos), version, creado: new Date(ahoraIso).toISOString() });
            return true;
        },
        async borrarVacacion(id, empresaId) {
            const ids = E.trabajadores.filter(x => x.empresaId === empresaId).map(x => x.id);
            const i = E.vacaciones.findIndex(v => v.id === id && ids.indexOf(v.trabajadorId) >= 0);
            if (i < 0) return false;
            E.vacaciones.splice(i, 1);
            return true;
        },
        async paseVigente(cuentaId, ahoraIso) {
            const propios = E.pases.filter(p => p.cuentaId === cuentaId && t(p.vence) > t(ahoraIso));
            if (!propios.some(p => t(p.desde) <= t(ahoraIso))) return null;
            return Math.max.apply(null, propios.map(p => t(p.vence)));
        },
        async paseActual(cuentaId, ahoraIso) {
            const v = E.pases.filter(p => p.cuentaId === cuentaId && t(p.desde) <= t(ahoraIso) && t(p.vence) > t(ahoraIso)).sort((a, b) => t(b.vence) - t(a.vence))[0];
            return v ? { producto: v.producto, vence: t(v.vence) } : null;
        },
        async registrarPase({ cuentaId, producto, ordenFlow, dias, ahoraIso, venceDesdeIso = null, cortesia = false }) {
            if (E.pases.some(p => p.ordenFlow === ordenFlow)) return null;
            const desde = Math.max.apply(null, [t(ahoraIso)].concat(E.pases.filter(p => p.cuentaId === cuentaId && !(cortesia && String(p.ordenFlow).startsWith('KIT-'))).map(p => t(p.vence))));
            const baseVence = venceDesdeIso ? Math.max(desde, t(venceDesdeIso)) : desde;
            const vence = baseVence + dias * 86400000;
            E.pases.push({ cuentaId, producto, ordenFlow, desde: new Date(desde).toISOString(), vence: new Date(vence).toISOString() });
            return { desde, vence };
        },
        async paseDeOrden(ordenFlow) {
            const p = E.pases.find(x => x.ordenFlow === ordenFlow);
            return p ? { cuentaId: p.cuentaId, producto: p.producto, vence: t(p.vence) } : null;
        },
        async buscarCuentaPorId(cuentaId) {
            const c = E.cuentas.find(x => x.id === cuentaId);
            return c ? { id: c.id, email: c.email } : null;
        },
        async borrarCuenta(cuentaId) {
            const emp = E.empresas.filter(x => x.cuentaId === cuentaId).map(x => x.id);
            const tids = E.trabajadores.filter(x => emp.indexOf(x.empresaId) >= 0).map(x => x.id);
            E.meses = E.meses.filter(m => tids.indexOf(m.trabajadorId) < 0);
            E.documentos = E.documentos.filter(m => tids.indexOf(m.trabajadorId) < 0);
            E.vacaciones = E.vacaciones.filter(m => tids.indexOf(m.trabajadorId) < 0);
            E.trabajadores = E.trabajadores.filter(x => emp.indexOf(x.empresaId) < 0);
            E.honorarios = E.honorarios.filter(x => emp.indexOf(x.empresaId) < 0);
            E.finanzas = E.finanzas.filter(x => emp.indexOf(x.empresaId) < 0);
            E.empresas = E.empresas.filter(x => x.cuentaId !== cuentaId);
            E.sesiones = E.sesiones.filter(x => x.cuentaId !== cuentaId);
            E.pases = E.pases.filter(x => x.cuentaId !== cuentaId);
            E.avisos = E.avisos.filter(x => x.cuentaId !== cuentaId);
            E.comentarios = E.comentarios.filter(x => x.cuentaId !== cuentaId);
            E.enlaces = E.enlaces.filter(x => x.cuentaId !== cuentaId);
            E.actividad = E.actividad.filter(x => x.cuentaId !== cuentaId);
            E.miembros = E.miembros.filter(x => x.estudioId !== cuentaId);
            E.portalClientes = E.portalClientes.filter(x => x.estudioId !== cuentaId);
            E.cuentas = E.cuentas.filter(x => x.id !== cuentaId);
        }
    };
}

module.exports = { crearAlmacenMemoria };

    });

    root.CLPymeDemoServidor = { datos: function () { return cargar('datos'); }, almacen: function () { return cargar('almacen'); } };
})(typeof window !== 'undefined' ? window : this);
