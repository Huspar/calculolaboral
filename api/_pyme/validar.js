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
