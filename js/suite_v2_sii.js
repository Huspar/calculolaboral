/* Suite Contadores v2 · RCV desde el SII (vía SII Gateway).
 * Lógica sin pantalla, probada en Node (tools/test_suite_sii.js):
 *  - traerRcv: busca la empresa en el Gateway por RUT, lee el espejo del mes y, si está vacío y se permite,
 *    encola la sincronización de compras y ventas con el SII, espera los jobs y vuelve a leer.
 *  - leerRcv: convierte la respuesta del Gateway en lo que usa el motor F29 (ventas, compras y pendientes de acuse).
 * Navegador: window.CLSuiteSii. Node: require('./suite_v2_sii').
 */
(function (root) {
    'use strict';

    var TERMINALES = { COMPLETED: true, FAILED: true, CANCELLED: true, ERROR: true };
    var JOBS_RCV = ['RCV_COMPRAS', 'RCV_VENTAS'];
    var JOB_DE_LADO = { COMPRA: 'RCV_COMPRAS', VENTA: 'RCV_VENTAS' };

    function ladosConDatos(docs) {
        var l = { COMPRA: false, VENTA: false };
        (docs || []).forEach(function (d) {
            var op = String((d && d.operacion) || '').toUpperCase();
            if (l.hasOwnProperty(op)) l[op] = true;
        });
        return l;
    }
    var LIMITE = 2000;
    var MAX_PAGINAS = 10;

    function rutLimpio(v) {
        return String(v == null ? '' : v).toUpperCase().replace(/[^0-9K]/g, '').replace(/^0+/, '');
    }

    function periodoGateway(iso) {
        var m = /^(\d{4})-?(0[1-9]|1[0-2])$/.exec(String(iso || '').trim());
        return m ? (m[1] + '-' + m[2]) : '';
    }

    function mensajeDe(r, porDefecto) {
        var d = (r && r.data) || {};
        return String(d.message || d.error || porDefecto || 'Error del Gateway');
    }

    function esperarMs(ms) {
        return new Promise(function (ok) { setTimeout(ok, ms); });
    }

    // Lee todas las páginas del espejo RCV del período
    async function leerEspejo(call, id, periodo) {
        var docs = [];
        var primera = null;
        var offset = 0;
        for (var p = 0; p < MAX_PAGINAS; p++) {
            var qs = '?period=' + periodo + '&amountFormat=number&limit=' + LIMITE + '&offset=' + offset;
            var r = await call('GET', '/api/v1/accounting/' + encodeURIComponent(id) + '/rcv' + qs);
            if (!r) return { ok: false, estado: 'sin_conexion' };
            if (!r.ok) return { ok: false, estado: r.status === 404 ? 'no_conectada' : 'error', mensaje: mensajeDe(r), status: r.status };
            var d = r.data || {};
            var pagina = Array.isArray(d.documents) ? d.documents : [];
            if (!primera) primera = d;
            docs = docs.concat(pagina);
            var total = Number(d.totalCount) || docs.length;
            if (pagina.length < LIMITE || docs.length >= total) break;
            offset += pagina.length;
        }
        return { ok: true, rcv: Object.assign({}, primera || {}, { documents: docs }) };
    }

    /**
     * opts: { call(method, path, body) -> {ok,status,data}|null, rut, period ('YYYY-MM'),
     *         permitirSync, forzarSync, onEstado(texto), esperar(ms), maxIntentos, intervaloMs }
     *  - permitirSync: si al espejo le faltan compras, ventas o ambas, se piden al SII solo las que faltan.
     *  - forzarSync: se piden al SII compras y ventas aunque el espejo tenga datos (botón «Actualizar»).
     * Devuelve { estado, companyId?, rcv?, lados?, faltan?, sincronizado?, mensaje?, errorCode? }
     *  lados: { COMPRA, VENTA } con 'datos' | 'vacio_confirmado' | 'desconocido'. Un lado vacío solo se da por
     *  confirmado si su job tuvo id y terminó COMPLETED en esta llamada.
     * estados: ok | parcial | sin_movimiento | vacio | no_conectada | sin_clave | fallo | error | sin_conexion | datos_invalidos
     */
    async function traerRcv(opts) {
        var o = opts || {};
        var call = o.call;
        var avisar = typeof o.onEstado === 'function' ? o.onEstado : function () {};
        var esperar = typeof o.esperar === 'function' ? o.esperar : esperarMs;
        var periodo = periodoGateway(o.period);
        var rut = rutLimpio(o.rut);
        if (!periodo || rut.length < 2) return { estado: 'datos_invalidos', mensaje: 'Falta el RUT de la empresa o el período.' };

        // 1. La empresa tiene que estar registrada en el Gateway (Conexiones)
        avisar('Buscando la empresa en el Gateway SII…');
        var lista = await call('GET', '/api/v1/companies?rut=' + encodeURIComponent(o.rut));
        if (!lista) return { estado: 'sin_conexion' };
        if (!lista.ok) return { estado: 'error', mensaje: mensajeDe(lista), status: lista.status };
        var items = Array.isArray(lista.data && lista.data.items) ? lista.data.items : (Array.isArray(lista.data) ? lista.data : []);
        var empresa = null;
        for (var i = 0; i < items.length; i++) {
            if (items[i] && rutLimpio(items[i].rut) === rut) { empresa = items[i]; break; }
        }
        if (!empresa) return { estado: 'no_conectada' };
        var id = String(empresa.id || o.rut);

        // 2. Espejo del Gateway (rápido, no entra al SII)
        avisar('Leyendo el RCV guardado…');
        var espejo = await leerEspejo(call, id, periodo);
        if (!espejo.ok) return Object.assign({ companyId: id }, espejo);
        var antes = ladosConDatos(espejo.rcv.documents);
        var faltanAntes = Object.keys(antes).filter(function (k) { return !antes[k]; });
        if (!o.forzarSync) {
            if (!faltanAntes.length) return { estado: 'ok', companyId: id, rcv: espejo.rcv, lados: { COMPRA: 'datos', VENTA: 'datos' }, sincronizado: false };
            if (!o.permitirSync) {
                if (!espejo.rcv.documents.length) return { estado: 'vacio', companyId: id };
                return resultado('parcial', id, espejo.rcv, antes, {}, false);
            }
        }
        var tipos = o.forzarSync ? JOBS_RCV.slice() : faltanAntes.map(function (k) { return JOB_DE_LADO[k]; });

        // 3. Sin clave guardada no se puede sincronizar
        var st = await call('GET', '/api/v1/companies/' + encodeURIComponent(id) + '/status');
        if (st && st.ok && st.data && st.data.hasCredentials === false) return { estado: 'sin_clave', companyId: id };

        // 4. Encolar compras y ventas del mes
        avisar('Pidiendo compras y ventas al SII…');
        var jobs = [];
        for (var j = 0; j < tipos.length; j++) {
            var r = await call('POST', '/api/v1/accounting/' + encodeURIComponent(id) + '/sync', { period: periodo, jobType: tipos[j] });
            if (!r) return { estado: 'sin_conexion', companyId: id };
            if (!r.ok) {
                var cod = String((r.data && (r.data.error || r.data.code)) || '');
                if (r.status === 422 || /CREDENTIAL/i.test(cod)) return { estado: 'sin_clave', companyId: id };
                return { estado: 'error', companyId: id, mensaje: mensajeDe(r, 'No se pudo pedir la sincronización'), status: r.status };
            }
            var job = r.data || {};
            var jobId = String(job.jobId || job.id || '');
            if (!jobId) return { estado: 'error', companyId: id, mensaje: 'El Gateway no confirmó la sincronización (sin número de job).' };
            jobs.push({ id: jobId, tipo: tipos[j], status: String(job.status || 'QUEUED').toUpperCase() });
        }

        // 5. Esperar a que terminen
        var max = o.maxIntentos || 45;
        var intervalo = o.intervaloMs || 2000;
        for (var n = 0; n < max; n++) {
            var pendientes = jobs.filter(function (x) { return x.id && !TERMINALES[x.status]; });
            if (!pendientes.length) break;
            avisar('El SII está respondiendo… (' + (jobs.length - pendientes.length) + ' de ' + jobs.length + ')');
            await esperar(intervalo);
            for (var k = 0; k < pendientes.length; k++) {
                var s = await call('GET', '/api/v1/accounting/' + encodeURIComponent(id) + '/sync/' + encodeURIComponent(pendientes[k].id));
                if (s && s.ok && s.data) {
                    pendientes[k].status = String(s.data.status || pendientes[k].status).toUpperCase();
                    pendientes[k].errorCode = s.data.errorCode || s.data.error || '';
                }
            }
        }
        var fallido = jobs.filter(function (x) { return x.status === 'FAILED' || x.status === 'ERROR' || x.status === 'CANCELLED'; })[0];
        if (fallido) return { estado: 'fallo', companyId: id, errorCode: String(fallido.errorCode || fallido.status) };
        var completados = {};
        jobs.forEach(function (x) { if (x.status === 'COMPLETED') completados[x.tipo] = true; });

        // 6. Volver a leer el espejo
        espejo = await leerEspejo(call, id, periodo);
        if (!espejo.ok) return Object.assign({ companyId: id }, espejo);
        var despues = ladosConDatos(espejo.rcv.documents);
        var sinTerminar = jobs.some(function (x) { return !TERMINALES[x.status]; });
        var r2 = resultado(null, id, espejo.rcv, despues, completados, true);
        if (sinTerminar) {
            // Jobs sin terminar: lo leído puede ser lo guardado antes, no lo que el SII tiene hoy
            if (!espejo.rcv.documents.length) return { estado: 'vacio', companyId: id, enCurso: true };
            if (r2.estado !== 'ok') r2.estado = 'parcial';
            r2.enCurso = true;
        }
        return r2;
    }

    // Arma el resultado según qué lados tienen datos o quedaron confirmados vacíos por un job COMPLETED
    function resultado(estado, id, rcv, conDatos, completados, sincronizado) {
        var lados = {};
        Object.keys(JOB_DE_LADO).forEach(function (k) {
            lados[k] = conDatos[k] ? 'datos' : (completados[JOB_DE_LADO[k]] ? 'vacio_confirmado' : 'desconocido');
        });
        var faltan = Object.keys(lados).filter(function (k) { return lados[k] === 'desconocido'; });
        var hayDatos = conDatos.COMPRA || conDatos.VENTA;
        var est = estado || (faltan.length ? 'parcial' : (hayDatos ? 'ok' : 'sin_movimiento'));
        return { estado: est, companyId: id, rcv: rcv, lados: lados, faltan: faltan, sincronizado: sincronizado };
    }

    /**
     * Convierte la respuesta del Gateway en ventas y compras para el motor F29 (solo documentos en REGISTRO)
     * y la lista de compras pendientes de acuse. F = CLContadoresF29, Sii = CLSii.
     */
    function leerRcv(rcv, F, Sii, fechaRef) {
        var resp = { rcv: rcv || {} };
        var v = Sii.normalizarRcvDesdeGateway(resp, 'ventas');
        var c = Sii.normalizarRcvDesdeGateway(resp, 'compras');
        var pendientes = Sii.normalizarPendientesDesdeGateway(resp, fechaRef || new Date());
        return {
            ventas: F.parsearRcv(v.rows, 'ventas'),
            compras: F.parsearRcv(c.rows, 'compras'),
            pendientes: pendientes,
            avisos: [].concat(v.avisos || [], c.avisos || []).filter(function (a, idx, arr) { return arr.indexOf(a) === idx; }),
            conteo: { ventas: v.rows.length, compras: c.rows.length, pendientes: pendientes.length, reclamados: c.reclamadosCount || 0 }
        };
    }

    var api = { traerRcv: traerRcv, leerRcv: leerRcv, periodoGateway: periodoGateway, rutLimpio: rutLimpio, JOBS_RCV: JOBS_RCV };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.CLSuiteSii = api;
})(typeof window !== 'undefined' ? window : this);
