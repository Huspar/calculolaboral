/*
 * CalculoLaboral · Ventas y compras del SII para el Asistente Pyme (/app)
 * Lógica sin pantalla, probada en Node (tools/test_pyme_sii_rcv.js):
 *  - crearCall: traduce las llamadas de CLSuiteSii.traerRcv (rutas /api/v1 del Gateway) a las rutas del
 *    Asistente (/api/pyme/sii-*), y sus respuestas a la forma { ok, status, data } que espera traerRcv.
 *  - llaveDoc / fusionar: una sola llave (tipo de documento + RUT + folio) para el CSV y el Gateway; la fusión
 *    solo agrega, nunca cambia lo que el usuario ya marcó (pagada, fecha de pago, teléfono, cuenta, proyecto).
 *  - recortarPorTamano: deja lo nuevo dentro del tope de un mes en la cuenta (512 KB, con margen).
 * Navegador: window.CLPymeSiiRcv. Node: require('./pyme_sii_rcv').
 */
(function (root) {
    'use strict';

    var MAX_BYTES_MES = 400 * 1024;          // el servidor acepta 512 KB por mes; se deja margen para la cartola y lo demás
    var MIN_ENTRE_LECTURAS_MS = 10 * 60 * 1000;   // el botón entra al SII como máximo cada 10 minutos por empresa y mes
    var ROLES_SYNC = { titular: true, admin: true, contador: true };   // permiso 'liquidar' del servidor (api/_pyme/permisos.js)
    var AUTO_MES_ACTUAL_MS = 6 * 3600 * 1000;      // lectura automática: el mes en curso, como máximo cada 6 horas
    var AUTO_MES_ANTERIOR_MS = 24 * 3600 * 1000;   // el mes que se declara cambia poco: como máximo una vez al día
    var TOP = 5;

    function rutNorm(v) {
        return String(v == null ? '' : v).toUpperCase().replace(/[^0-9K]/g, '').replace(/^0+/, '');
    }
    function folioNorm(v) {
        return String(v == null ? '' : v).trim().replace(/^0+(?=\d)/, '');
    }
    // Llave completa: tipo de documento + RUT + folio
    function llaveDoc(d) {
        return (Number(d && d.tipoDte) || 0) + '|' + rutNorm(d && d.rut) + '|' + folioNorm(d && d.folio);
    }
    // Llave sin tipo, para lo ingresado a mano o desde la cartola (tipoDte ausente o supuesto)
    function llaveSinTipo(d) {
        return rutNorm(d && d.rut) + '|' + folioNorm(d && d.folio);
    }
    function vieneDelSii(d) { return !!d && d.origen === 'RCV SII'; }
    function esCotizacion(d) { return !!d && d.tipoDoc === 'cotizacion'; }

    /**
     * Agrega a `lista` (se modifica) los documentos de `nuevos` que no estén. Devuelve { agregados, yaEstaban }.
     * Un documento del SII es el mismo que uno guardado si coincide la llave completa, o si el guardado no vino
     * del SII (a mano o cartola) y coinciden RUT y folio; en ese caso solo se completa el tipo si faltaba.
     * Las cotizaciones no cuentan: no son facturas, aunque tengan el mismo cliente y número.
     */
    function fusionar(lista, nuevos) {
        var completas = {}, sinTipo = {};
        lista.forEach(function (d) {
            if (esCotizacion(d)) return;
            completas[llaveDoc(d)] = d;
            if (!vieneDelSii(d)) {
                var k = llaveSinTipo(d);
                if (!sinTipo[k]) sinTipo[k] = d;
            }
        });
        var agregados = [], yaEstaban = 0;
        (nuevos || []).forEach(function (n) {
            var k = llaveDoc(n);
            if (completas[k]) { yaEstaban++; return; }
            var manual = sinTipo[llaveSinTipo(n)];
            if (manual) {
                if (!Number(manual.tipoDte)) manual.tipoDte = n.tipoDte;
                completas[llaveDoc(manual)] = manual;
                yaEstaban++;
                return;
            }
            lista.push(n);
            completas[k] = n;
            agregados.push(n);
        });
        return { agregados: agregados, yaEstaban: yaEstaban };
    }

    function bytesDe(o) {
        var s = JSON.stringify(o);
        if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s).length;
        return unescape(encodeURIComponent(s)).length;
    }

    /**
     * De `items` (candidatos a agregar), deja los que caben para que el mes no pase de `maxBytes`.
     * `bytesActuales` es el tamaño del mes antes de agregar. Prefiere los más recientes.
     * Devuelve { items, fuera }.
     */
    function recortarPorTamano(items, bytesActuales, maxBytes) {
        var max = maxBytes || MAX_BYTES_MES;
        var orden = (items || []).slice().sort(function (a, b) { return String(b.fecha || '').localeCompare(String(a.fecha || '')); });
        var total = bytesActuales || 0, quedan = [];
        for (var i = 0; i < orden.length; i++) {
            var t = bytesDe(orden[i]) + 1;
            if (total + t > max) break;
            total += t;
            quedan.push(orden[i]);
        }
        var dentro = {};
        quedan.forEach(function (x) { dentro[llaveDoc(x)] = true; });
        return { items: (items || []).filter(function (x) { return dentro[llaveDoc(x)]; }), fuera: orden.length - quedan.length };
    }

    // ¿Puede este rol pedir una lectura nueva al SII? (si no, solo se lee lo que ya está guardado en el Gateway)
    function puedeSincronizar(rol) { return !!ROLES_SYNC[rol || 'titular']; }

    // Minutos desde la última lectura forzada (null si nunca)
    function minutosDesde(iso, ahoraMs) {
        var t = Date.parse(iso || '');
        if (!isFinite(t)) return null;
        return Math.max(0, Math.floor(((ahoraMs || Date.now()) - t) / 60000));
    }
    function lecturaReciente(iso, ahoraMs) {
        var t = Date.parse(iso || '');
        return isFinite(t) && ((ahoraMs || Date.now()) - t) < MIN_ENTRE_LECTURAS_MS;
    }

    /**
     * Cómo leer según el rol y la última lectura del mes (`siiRcv` de la fila del mes):
     * { sync: el rol puede pedir lecturas, forzar: entrar al SII ahora (permitirSync y forzarSync de traerRcv),
     *   vaciosPrevios: lados que la última lectura reciente confirmó sin facturas }.
     * Con una lectura de hace menos de 10 minutos no se entra al SII, ni siquiera por un lado vacío.
     */
    function opcionesLectura(rol, siiRcv, ahoraMs) {
        var sync = puedeSincronizar(rol);
        var ultima = (siiRcv && siiRcv.leido) || '';
        var reciente = lecturaReciente(ultima, ahoraMs);
        return {
            sync: sync,
            forzar: sync && !reciente,
            ultima: ultima,
            vaciosPrevios: (reciente && siiRcv && Array.isArray(siiRcv.vacios)) ? siiRcv.vacios.slice() : []
        };
    }

    /**
     * Totales de un lado del RCV (documentos de CLContadoresF29.parsearRcv): lo facturado del mes con IVA,
     * neto (más exento), boletas como resumen diario, notas de crédito restadas y los 5 principales RUT.
     */
    function resumirLado(docs) {
        var r = { total: 0, neto: 0, facturas: 0, boletas: 0, diasBoletas: 0, notasCredito: { cantidad: 0, monto: 0 }, top: [] };
        var porRut = {};
        (docs || []).forEach(function (d) {
            var t = Math.abs(Math.round(Number(d.total) || 0));
            var n = Math.abs(Math.round(Number(d.neto) || 0)) + Math.abs(Math.round(Number(d.exento) || 0));
            if (d.esResumen || d.tipoDoc === 39 || d.tipoDoc === 41) {
                r.boletas += t; r.diasBoletas++; r.total += t; r.neto += n;
                return;
            }
            var signo = (d.resta || d.tipoDoc === 60 || d.tipoDoc === 61) ? -1 : 1;
            if (signo < 0) { r.notasCredito.cantidad++; r.notasCredito.monto += t; } else r.facturas++;
            r.total += signo * t; r.neto += signo * n;
            var k = rutNorm(d.rut);
            if (!k) return;
            if (!porRut[k]) porRut[k] = { rut: String(d.rut || ''), nombre: String(d.razonSocial || '').slice(0, 80), monto: 0, documentos: 0 };
            porRut[k].monto += signo * t;
            if (signo > 0) porRut[k].documentos++;
            if (!porRut[k].nombre && d.razonSocial) porRut[k].nombre = String(d.razonSocial).slice(0, 80);
        });
        r.top = Object.keys(porRut).map(function (k) { return porRut[k]; })
            .filter(function (x) { return x.monto > 0; })
            .sort(function (a, b) { return b.monto - a.monto; })
            .slice(0, TOP);
        return r;
    }

    // Variación en % (entero) entre dos montos; null si no hay base para comparar
    function variacion(actual, anterior) {
        if (!(anterior > 0) || typeof actual !== 'number') return null;
        return Math.round(((actual - anterior) / anterior) * 100);
    }

    /**
     * ¿Toca la lectura automática? Solo si el usuario la activó, su rol puede pedir lecturas, el mes es el actual o el
     * anterior (el que se declara) y la última lectura es más vieja que 6 horas (actual) o 24 horas (anterior).
     * o: { activa, rol, periodo, hoy ('AAAA-MM-DD'), mesAnterior ('AAAA-MM'), leido, ahoraMs }
     */
    function tocaLecturaAuto(o) {
        if (!o || !o.activa || !puedeSincronizar(o.rol)) return false;
        var actual = String(o.hoy || '').slice(0, 7);
        var esActual = o.periodo === actual, esAnterior = o.periodo === o.mesAnterior;
        if (!esActual && !esAnterior) return false;
        // Cuenta la última lectura confirmada o el último intento automático (aunque haya fallado), el más reciente
        var t = Math.max(Date.parse(o.leido || '') || 0, Date.parse(o.intento || '') || 0);
        if (!t) return true;
        return ((o.ahoraMs || Date.now()) - t) >= (esActual ? AUTO_MES_ACTUAL_MS : AUTO_MES_ANTERIOR_MS);
    }

    // ---- Facturas de proveedores por aceptar en el SII (Ley 19.983: 8 días corridos desde la recepción) ----
    var MAX_POR_ACEPTAR = 100;
    var PLAZO_ACUSE_DIAS = 8;

    function diaUtc(iso) {
        var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
        return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null;
    }
    function isoDeUtc(ms) { return new Date(ms).toISOString().slice(0, 10); }

    var TIPOS_CON_ACUSE = { 33: true, 34: true, 43: true, 46: true };   // facturas (Ley 19.983); las notas no se aceptan ni reclaman

    // Documentos del espejo del RCV que de verdad están por aceptar: compra, estado PENDIENTE y factura, todo explícito
    function documentosPorAceptar(docs) {
        return (docs || []).filter(function (d) {
            return d && String(d.operacion || '').toUpperCase() === 'COMPRA' &&
                String(d.estadoContab || '').toUpperCase() === 'PENDIENTE' && !!TIPOS_CON_ACUSE[Number(d.tipoDoc)];
        });
    }

    // Lo mínimo para avisar (de CLSii.normalizarPendientesDesdeGateway): sin IVA ni neto, máximo 100
    function compactarPorAceptar(items) {
        return (items || []).filter(function (d) { return !!TIPOS_CON_ACUSE[Number(d && d.tipoDoc)]; }).slice(0, MAX_POR_ACEPTAR).map(function (d) {
            return {
                tipoDoc: Number(d.tipoDoc) || 0,
                folio: String(d.folio == null ? '' : d.folio).slice(0, 20),
                rut: String(d.rut || '').slice(0, 14),
                razonSocial: String(d.razonSocial || '').slice(0, 80),
                total: Math.round(Number(d.total) || 0),
                fechaBase: String(d.fechaRecepcion || d.fechaEmision || '').slice(0, 10)
            };
        });
    }

    /**
     * Junta las listas guardadas (de uno o más meses), quita repetidos y calcula el plazo a la fecha `hoyIso`.
     * Devuelve { enPlazo: [{ ...doc, limite, diasRestantes }], fueraPlazo, total, proximoLimite }.
     * Una factura sin fecha se trata como recibida hoy. Pasado el día límite, la factura se entiende aceptada.
     */
    function estadoPorAceptar(listas, hoyIso) {
        var hoy = diaUtc(hoyIso);
        if (hoy === null) return { enPlazo: [], fueraPlazo: 0, total: 0, proximoLimite: '' };
        var vistos = {}, enPlazo = [], fuera = 0;
        (listas || []).forEach(function (lista) {
            (lista || []).forEach(function (d) {
                var k = llaveDoc({ tipoDte: d.tipoDoc, rut: d.rut, folio: d.folio });
                if (vistos[k]) return;
                vistos[k] = true;
                var base = diaUtc(d.fechaBase);
                if (base === null) base = hoy;
                var limite = base + PLAZO_ACUSE_DIAS * 86400000;
                var restantes = Math.round((limite - hoy) / 86400000);
                if (restantes < 0) { fuera++; return; }
                enPlazo.push(Object.assign({}, d, { limite: isoDeUtc(limite), diasRestantes: restantes }));
            });
        });
        enPlazo.sort(function (a, b) { return a.diasRestantes - b.diasRestantes || b.total - a.total; });
        return {
            enPlazo: enPlazo,
            fueraPlazo: fuera,
            total: enPlazo.reduce(function (t, d) { return t + d.total; }, 0),
            proximoLimite: enPlazo.length ? enPlazo[0].limite : ''
        };
    }

    // Respuesta de una ruta del Asistente ({ ok, estado, datos }) a la forma de traerRcv ({ ok, status, data })
    function aGateway(r, sacar) {
        if (!r) return null;
        if (r.estado === 0) return null;   // sin conexión
        var d = r.datos || {};
        if (!r.ok) return { ok: false, status: r.estado, data: { error: d.codigo || d.error || '', code: d.codigo || '', message: d.error || '' } };
        return { ok: true, status: r.estado, data: sacar(d) };
    }

    /**
     * call(método, ruta, cuerpo) para CLSuiteSii.traerRcv, sobre `api(ruta, o)` del Asistente.
     * `fijo` ({ empresaId, estudioId }) fija todas las llamadas al contexto en que se empezó.
     */
    function crearCall(api, fijo) {
        var ctx = fijo || {};
        function pedir(ruta, o) {
            var op = Object.assign({}, o);
            if (ctx.empresaId !== undefined) op.empresaId = ctx.empresaId;
            if (ctx.estudioId !== undefined) op.estudioId = ctx.estudioId;
            return api(ruta, op);
        }
        return function call(metodo, ruta, cuerpo) {
            var u;
            try { u = new URL(ruta, 'https://gateway.local'); } catch (e) { return Promise.resolve({ ok: false, status: 400, data: { message: 'Ruta no válida.' } }); }
            var p = u.pathname, q = u.searchParams, m;
            if (metodo === 'GET' && p === '/api/v1/companies') {
                return pedir('sii-empresas', { query: { rut: q.get('rut') || '' } }).then(function (r) {
                    return aGateway(r, function (d) { return { items: Array.isArray(d.items) ? d.items : [] }; });
                });
            }
            if (metodo === 'GET' && (m = /^\/api\/v1\/companies\/([^/]+)\/status$/.exec(p))) {
                return pedir('sii-estado', { query: { companyId: decodeURIComponent(m[1]) } }).then(function (r) {
                    return aGateway(r, function (d) { return d.status || {}; });
                });
            }
            if (metodo === 'POST' && (m = /^\/api\/v1\/accounting\/([^/]+)\/sync$/.exec(p))) {
                var b = cuerpo || {};
                return pedir('sii-sync', { metodo: 'POST', query: { companyId: decodeURIComponent(m[1]) }, cuerpo: { period: b.period, jobType: b.jobType } }).then(function (r) {
                    return aGateway(r, function (d) { return d.job || {}; });
                });
            }
            if (metodo === 'GET' && (m = /^\/api\/v1\/accounting\/([^/]+)\/sync\/([^/]+)$/.exec(p))) {
                return pedir('sii-sync', { query: { companyId: decodeURIComponent(m[1]), jobId: decodeURIComponent(m[2]) } }).then(function (r) {
                    return aGateway(r, function (d) { return d.job || {}; });
                });
            }
            if (metodo === 'GET' && (m = /^\/api\/v1\/accounting\/([^/]+)\/rcv$/.exec(p))) {
                var query = { tipo: 'rcv', companyId: decodeURIComponent(m[1]), period: q.get('period') || '' };
                if (q.get('limit')) query.limit = q.get('limit');
                if (q.get('offset')) query.offset = q.get('offset');
                return pedir('sii-datos', { query: query }).then(function (r) {
                    return aGateway(r, function (d) { return d.rcv || {}; });
                });
            }
            return Promise.resolve({ ok: false, status: 400, data: { message: 'Llamada al SII no prevista: ' + metodo + ' ' + p } });
        };
    }

    // ¿Se puede confiar en el total de este lado? Solo si esta misma llamada leyó el SII y terminó (nunca un 0
    // falso ni un total viejo del espejo)
    function ladoConfirmado(res, lado) {
        if (!res || res.enCurso || !res.sincronizado) return false;
        if (res.estado !== 'ok' && res.estado !== 'sin_movimiento' && res.estado !== 'parcial') return false;
        var l = res.lados && res.lados[lado];
        return l === 'datos' || l === 'vacio_confirmado';
    }

    var api = {
        rutNorm: rutNorm,
        llaveDoc: llaveDoc,
        llaveSinTipo: llaveSinTipo,
        fusionar: fusionar,
        bytesDe: bytesDe,
        recortarPorTamano: recortarPorTamano,
        puedeSincronizar: puedeSincronizar,
        minutosDesde: minutosDesde,
        lecturaReciente: lecturaReciente,
        opcionesLectura: opcionesLectura,
        resumirLado: resumirLado,
        variacion: variacion,
        tocaLecturaAuto: tocaLecturaAuto,
        documentosPorAceptar: documentosPorAceptar,
        compactarPorAceptar: compactarPorAceptar,
        estadoPorAceptar: estadoPorAceptar,
        MAX_POR_ACEPTAR: MAX_POR_ACEPTAR,
        crearCall: crearCall,
        ladoConfirmado: ladoConfirmado,
        MAX_BYTES_MES: MAX_BYTES_MES,
        MIN_ENTRE_LECTURAS_MS: MIN_ENTRE_LECTURAS_MS
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.CLPymeSiiRcv = api;
})(typeof window !== 'undefined' ? window : this);
