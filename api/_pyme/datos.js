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
