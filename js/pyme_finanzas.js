/*
 * CalculoLaboral · Finanzas operativas y puente contable para Asistente Pyme (/app, v1.0.0)
 * Incluye: Flujo de caja operacional, Cobranzas (CxC), Cuentas por pagar (CxP),
 * Conciliacion bancaria en 1 clic y Mi Contador con protocolo CERRADO_TRIBUTARIO.
 * Funciona en navegador (window.CLPymeFinanzas) y en Node (require) para pruebas unitarias.
 */
(function (root) {
    'use strict';

    var esNode = typeof module !== 'undefined' && module.exports;
    function Rut() { return esNode ? require('./rut_cl.js') : root.CLRut; }
    function F29Mod() { return esNode ? require('./contadores_f29.js') : root.CLContadoresF29; }
    function SiiRcv() { return esNode ? require('./pyme_sii_rcv.js') : root.CLPymeSiiRcv; }

    var K_FINANZAS = 'cl_pyme_finanzas_v1';
    var K_SUITE_CONTABLE = 'cl-suite-contable';
    var K_FINANZAS_MIGRADAS = 'cl_pyme_finanzas_migradas_v1';   // copias del navegador ya subidas a la cuenta (se guardan sin usarse)

    var BANCOS_CHILE = [
        'BancoEstado',
        'Banco de Chile',
        'Banco Santander',
        'Banco BCI',
        'Scotiabank Chile',
        'Banco Itaú',
        'Banco BICE',
        'Banco Security',
        'Banco Falabella',
        'Banco Consorcio',
        'Tenpo / Mercado Pago'
    ];

    var TIPOS_CUENTA = {
        corriente: 'Cuenta corriente',
        vista: 'Cuenta vista / RUT',
        ahorro: 'Cuenta de ahorro'
    };

    var REGIMENES = {
        '14D3': 'ProPyme General (Art. 14 D N°3)',
        '14D8': 'ProPyme Transparente (Art. 14 D N°8)',
        '14A': 'Régimen General Semi Integrado (Art. 14 A)'
    };

    var PROYECTOS_PYME = [
        'General / Casa Matriz',
        'Panadería Central',
        'Despacho a Minimarkets',
        'Eventos y Banquetería'
    ];

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function entero(v) {
        if (typeof v === 'number') return isFinite(v) ? Math.round(v) : 0;
        var s = String(v == null ? '' : v).trim();
        if (!s) return 0;
        var neg = /^-|\(.*\)$/.test(s);
        var limpio = s.replace(/[^\d]/g, '');
        if (!limpio) return 0;
        var n = parseInt(limpio, 10) || 0;
        return neg ? -n : n;
    }

    function pesos(n) {
        var v = Math.round(Number(n) || 0);
        return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('es-CL');
    }

    function dos(n) { return n < 10 ? '0' + n : String(n); }

    function sumarDias(iso, dias) {
        var p = String(iso || '2026-10-01').slice(0, 10).split('-').map(Number);
        var d = new Date(Date.UTC(p[0] || 2026, (p[1] || 1) - 1, p[2] || 1) + (dias * 86400000));
        return d.getUTCFullYear() + '-' + dos(d.getUTCMonth() + 1) + '-' + dos(d.getUTCDate());
    }

    function diasEntre(desdeIso, hastaIso) {
        var a = String(desdeIso || '').slice(0, 10).split('-').map(Number);
        var b = String(hastaIso || '').slice(0, 10).split('-').map(Number);
        if (a.length < 3 || b.length < 3) return 0;
        var utcA = Date.UTC(a[0], a[1] - 1, a[2]);
        var utcB = Date.UTC(b[0], b[1] - 1, b[2]);
        return Math.round((utcB - utcA) / 86400000);
    }

    function normalizarFecha(raw, periodoFallback) {
        var s = String(raw == null ? '' : raw).trim();
        var fb = (periodoFallback || '2026-10') + '-01';
        if (!s) return fb;
        var mIso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
        if (mIso) return mIso[1] + '-' + dos(+mIso[2]) + '-' + dos(+mIso[3]);
        var mCl = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
        if (mCl) {
            var y = mCl[3].length === 2 ? '20' + mCl[3] : mCl[3];
            return y + '-' + dos(+mCl[2]) + '-' + dos(+mCl[1]);
        }
        return fb;
    }

    function normalizarTexto(s) {
        return String(s == null ? '' : s)
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim();
    }

    function partirLineaCsv(linea, sep) {
        var res = [], cur = '', enComillas = false;
        for (var i = 0; i < linea.length; i++) {
            var c = linea[i];
            if (c === '"') {
                if (enComillas && linea[i + 1] === '"') { cur += '"'; i++; }
                else enComillas = !enComillas;
            } else if (c === sep && !enComillas) {
                res.push(cur.trim());
                cur = '';
            } else {
                cur += c;
            }
        }
        res.push(cur.trim());
        return res;
    }

    function parsearCartolaFilas(filas, periodoFallback) {
        var lista = Array.isArray(filas) ? filas : [];
        var idxHead = -1;
        var mapa = null;

        for (var i = 0; i < Math.min(lista.length, 25); i++) {
            var cols = (lista[i] || []).map(normalizarTexto);
            var iFecha = -1, iGlosa = -1, iCargo = -1, iAbono = -1, iMonto = -1, iSaldo = -1;
            for (var j = 0; j < cols.length; j++) {
                var h = cols[j];
                if (!h) continue;
                if (iFecha < 0 && /fecha/.test(h)) iFecha = j;
                else if (iGlosa < 0 && /(descripcion|detalle|glosa|movimiento|concepto|referencia)/.test(h)) iGlosa = j;
                else if (iCargo < 0 && /(cargo|egreso|giro|debito)/.test(h)) iCargo = j;
                else if (iAbono < 0 && /(abono|ingreso|deposito|credito)/.test(h)) iAbono = j;
                else if (iMonto < 0 && /^(monto|importe|valor)$/.test(h)) iMonto = j;
                else if (iSaldo < 0 && /saldo/.test(h)) iSaldo = j;
            }
            if (iFecha >= 0 && (iCargo >= 0 || iAbono >= 0 || iMonto >= 0)) {
                idxHead = i;
                mapa = {
                    fecha: iFecha,
                    glosa: iGlosa >= 0 ? iGlosa : Math.min(iFecha + 1, cols.length - 1),
                    cargo: iCargo,
                    abono: iAbono,
                    monto: iMonto,
                    saldo: iSaldo
                };
                break;
            }
        }

        if (idxHead < 0 || !mapa) {
            return { ok: false, error: 'No reconocimos las columnas de la cartola. Incluye encabezados Fecha, Descripción y Cargo/Abono (o Monto).', movimientos: [], ultimoSaldo: null };
        }

        var movs = [];
        var ultimoSaldo = null;
        for (var r = idxHead + 1; r < lista.length; r++) {
            var fila = lista[r];
            if (!fila || !fila.length) continue;
            var rawFecha = fila[mapa.fecha];
            var glosa = String(fila[mapa.glosa] == null ? '' : fila[mapa.glosa]).trim();
            if (!rawFecha && !glosa) continue;

            var cargo = mapa.cargo >= 0 ? Math.abs(entero(fila[mapa.cargo])) : 0;
            var abono = mapa.abono >= 0 ? Math.abs(entero(fila[mapa.abono])) : 0;
            if (!cargo && !abono && mapa.monto >= 0) {
                var m = entero(fila[mapa.monto]);
                if (m < 0) cargo = Math.abs(m);
                else if (m > 0) abono = m;
            }
            if (!cargo && !abono) continue;

            var saldoFila = mapa.saldo >= 0 && String(fila[mapa.saldo] == null ? '' : fila[mapa.saldo]).trim() !== '' ? entero(fila[mapa.saldo]) : null;
            if (saldoFila !== null) ultimoSaldo = saldoFila;

            movs.push({
                id: 'mov-' + (r - idxHead) + '-' + (abono || cargo),
                fecha: normalizarFecha(rawFecha, periodoFallback),
                glosa: glosa || (abono > 0 ? 'Abono en cuenta' : 'Cargo en cuenta'),
                tipo: abono > 0 ? 'abono' : 'cargo',
                monto: abono > 0 ? abono : cargo,
                saldo: saldoFila,
                conciliadoCon: null
            });
        }

        if (!movs.length) {
            return { ok: false, error: 'El archivo no trae movimientos con montos mayores a cero.', movimientos: [], ultimoSaldo: null };
        }
        return { ok: true, movimientos: movs, ultimoSaldo: ultimoSaldo };
    }

    function parsearCartolaCsv(texto, periodoFallback) {
        var limpio = String(texto == null ? '' : texto).replace(/^\uFEFF/, '').trim();
        if (!limpio) return { ok: false, error: 'El archivo está vacío.', movimientos: [], ultimoSaldo: null };
        var lineas = limpio.split(/\r?\n/).filter(function (l) { return l.trim().length > 0; });
        var muestra = lineas.slice(0, 5).join('\n');
        var sep = (muestra.match(/;/g) || []).length >= (muestra.match(/,/g) || []).length ? ';' : ',';
        if ((muestra.match(/\t/g) || []).length > (muestra.match(new RegExp('\\' + sep, 'g')) || []).length) sep = '\t';
        var filas = lineas.map(function (l) { return partirLineaCsv(l, sep); });
        return parsearCartolaFilas(filas, periodoFallback);
    }

    function esCotizacion(doc) {
        return !!(doc && doc.tipoDoc === 'cotizacion');
    }

    function normalizarEnlacePago(raw) {
        var s = String(raw || '').trim();
        if (!s || /\s/.test(s)) return { ok: !s, url: '', error: s ? 'El enlace de pago no puede tener espacios.' : '' };
        if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
        if (!/^https?:\/\/[^\s/.]+\.[^\s]+$/i.test(s)) {
            return { ok: false, url: s, error: 'Ingresa una URL válida (por ejemplo https://mpago.la/...).' };
        }
        return { ok: true, url: s, error: '' };
    }

    function estadoVencimiento(doc, hoyIso) {
        if (!doc) return { codigo: 'al_dia', etiqueta: 'Al día', dias: 0 };
        if (esCotizacion(doc)) return { codigo: 'cotizacion', etiqueta: 'Cotización', dias: 0 };
        if (doc.pagada) return { codigo: 'pagada', etiqueta: doc.tipoDoc === 'cxp' ? 'Pagada' : 'Cobrada', dias: 0 };
        var dias = diasEntre(hoyIso, doc.vencimiento || doc.fecha);
        if (dias < 0) return { codigo: 'vencida', etiqueta: 'Vencida (' + Math.abs(dias) + ' d)', dias: dias };
        if (dias <= 7) return { codigo: 'por_vencer', etiqueta: dias === 0 ? 'Vence hoy' : 'Vence en ' + dias + ' d', dias: dias };
        return { codigo: 'al_dia', etiqueta: 'Al día', dias: dias };
    }

    // Id de un documento traído del SII (CSV o Gateway): tipo + RUT + folio, para que dos clientes o proveedores
    // con el mismo folio no choquen. Los guardados antes (sin RUT en el id) se reconocen por la llave, no por el id.
    function idRcv(prefijo, r, idx) {
        var rut = String(r.rut || '').toUpperCase().replace(/[^0-9K]/g, '');
        return prefijo + r.tipoDoc + '-' + (rut ? rut + '-' : '') + escId(r.folio || idx);
    }

    // entrada: texto CSV del RCV de Ventas o filas ya normalizadas (Gateway, vía CLSii.normalizarRcvDesdeGateway)
    function importarRcvACobranzas(entrada, opciones) {
        opciones = opciones || {};
        var F29 = F29Mod();
        if (!F29 || !F29.parsearRcv) return { ok: false, error: 'Falta el lector RCV.', items: [] };
        var parsed = F29.parsearRcv(entrada, 'ventas');
        var docs = parsed && Array.isArray(parsed.documentos) ? parsed.documentos : [];
        if (!docs.length && !opciones.permitirVacio) return { ok: false, error: 'No encontramos documentos válidos en el archivo RCV de Ventas.', items: [] };
        var plazo = typeof opciones.plazoDias === 'number' ? opciones.plazoDias : 30;
        var periodo = opciones.periodo || '2026-10';
        var items = [];
        docs.forEach(function (r, idx) {
            if (r.esResumen || r.resta || r.total <= 0) return;
            var fEmision = normalizarFecha(r.fecha, periodo);
            items.push({
                id: idRcv('cxc-rcv-', r, idx),
                rut: Rut() && r.rut ? Rut().formatear(r.rut) : (r.rut || ''),
                razonSocial: r.razonSocial || 'Cliente SII',
                folio: String(r.folio || (idx + 1)),
                tipoDte: r.tipoDoc,
                fecha: fEmision,
                vencimiento: sumarDias(fEmision, plazo),
                monto: Math.round(r.total),
                telefono: '',
                pagada: false,
                fechaPago: '',
                origen: 'RCV SII'
            });
        });
        var ivaDeb = Math.max(0, (parsed.ivaGiro || 0) + (parsed.ivaFueraGiro || 0) + (parsed.ivaBoletas39 || 0) + (parsed.ivaNotasDebito || 0) - (parsed.ivaNotasCredito || 0));
        return { ok: true, items: items, resumen: { ivaDebito: ivaDeb, notasCredito: resumenNotasCredito(docs), raw: parsed } };
    }

    // entrada: texto CSV del RCV de Compras o filas ya normalizadas del Gateway
    function importarRcvAPagos(entrada, opciones) {
        opciones = opciones || {};
        var F29 = F29Mod();
        if (!F29 || !F29.parsearRcv) return { ok: false, error: 'Falta el lector RCV.', items: [] };
        var parsed = F29.parsearRcv(entrada, 'compras');
        var docs = parsed && Array.isArray(parsed.documentos) ? parsed.documentos : [];
        if (!docs.length && !opciones.permitirVacio) return { ok: false, error: 'No encontramos documentos válidos en el archivo RCV de Compras.', items: [] };
        var plazo = typeof opciones.plazoDias === 'number' ? opciones.plazoDias : 30;
        var periodo = opciones.periodo || '2026-10';
        var cuentasPrevias = opciones.cuentasProveedores || {};
        var items = [];
        docs.forEach(function (r, idx) {
            if (r.esResumen || r.resta || r.total <= 0) return;
            var rutFmt = Rut() && r.rut ? Rut().formatear(r.rut) : (r.rut || '');
            var cta = cuentasPrevias[rutFmt] || {};
            var fEmision = normalizarFecha(r.fecha, periodo);
            items.push({
                id: idRcv('cxp-rcv-', r, idx),
                tipoDoc: 'cxp',
                rut: rutFmt,
                razonSocial: r.razonSocial || 'Proveedor SII',
                folio: String(r.folio || (idx + 1)),
                tipoDte: r.tipoDoc,
                fecha: fEmision,
                vencimiento: sumarDias(fEmision, plazo),
                monto: Math.round(r.total),
                banco: cta.banco || '',
                tipoCuenta: cta.tipoCuenta || '',
                numeroCuenta: cta.numeroCuenta || '',
                correo: cta.correo || '',
                pagada: false,
                fechaPago: '',
                origen: 'RCV SII'
            });
        });
        var ivaCred = Math.max(0, (parsed.ivaGiro || 0) + (parsed.ivaSupermercado || 0) + (parsed.ivaActivoFijo || 0) + (parsed.ivaNotasDebito || 0) - (parsed.ivaNotasCredito || 0));
        return { ok: true, items: items, resumen: { ivaCredito: ivaCred, notasCredito: resumenNotasCredito(docs), raw: parsed } };
    }

    // Notas de crédito (tipo 61) del archivo: no se descuentan solas de ninguna factura; se informan
    function resumenNotasCredito(docs) {
        var n = 0, monto = 0;
        (docs || []).forEach(function (r) { if (r.tipoDoc === 61) { n++; monto += Math.abs(Math.round(r.total || 0)); } });
        return { cantidad: n, monto: monto };
    }

    // Agrega a la lista los documentos que no estén (misma llave para CSV y Gateway); no toca los que ya están
    function agregarDocsRcv(lista, items) {
        return SiiRcv().fusionar(lista, items);
    }

    function escId(v) { return String(v).replace(/[^a-zA-Z0-9_-]/g, ''); }

    function mensajeCobranza(doc, empresa, cuentaCobro) {
        var empNombre = (empresa && empresa.razonSocial) ? empresa.razonSocial : 'nuestra empresa';
        var empRut = (empresa && empresa.rut) ? (Rut() ? Rut().formatear(empresa.rut) : empresa.rut) : '';
        var cliente = (doc && doc.razonSocial) ? doc.razonSocial : 'cliente';
        var folio = (doc && doc.folio) ? doc.folio : 'S/N';
        var monto = pesos(doc && doc.monto);
        var vence = (doc && doc.vencimiento) ? doc.vencimiento.split('-').reverse().join('-') : '';
        var esCot = esCotizacion(doc);
        var lineas = [
            'Estimados ' + cliente + ', junto con saludar, les escribimos de ' + empNombre + (empRut ? ' (RUT ' + empRut + ')' : '') + '.',
            esCot
                ? 'Les compartimos la Cotización N° ' + folio + ' por ' + monto + (vence ? ', válida hasta el ' + vence : '') + '.'
                : 'Les recordamos el pago de la Factura N° ' + folio + ' por ' + monto + (vence ? ', con vencimiento el ' + vence : '') + '.'
        ];
        if (cuentaCobro && cuentaCobro.banco && cuentaCobro.numeroCuenta) {
            lineas.push(
                'Datos para transferencia: ' + cuentaCobro.banco +
                ' · ' + (TIPOS_CUENTA[cuentaCobro.tipoCuenta] || cuentaCobro.tipoCuenta || 'Cuenta corriente') +
                ' N° ' + cuentaCobro.numeroCuenta +
                (empRut ? ' · RUT ' + empRut : '') +
                (cuentaCobro.correo ? ' · ' + cuentaCobro.correo : '') + '.'
            );
        }
        var enlace = cuentaCobro && cuentaCobro.enlacePago ? String(cuentaCobro.enlacePago).trim() : '';
        if (enlace) {
            var normL = normalizarEnlacePago(enlace);
            if (normL.ok && normL.url) {
                lineas.push('Pagar en línea: ' + normL.url);
            }
        }
        lineas.push(esCot
            ? 'Quedamos atentos a su confirmación para avanzar. Muchas gracias.'
            : 'Si el pago ya fue realizado, agradecemos enviarnos el comprobante para conciliarlo. Muchas gracias.');
        return lineas.join('\n\n');
    }

    function celdaCsv(v) {
        var s = String(v == null ? '' : v);
        return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }

    function generarNominaProveedores(items, meta) {
        meta = meta || {};
        var lineas = [], filasDatos = [], incluidos = 0, omitidos = [], total = 0;
        var periodoNombre = meta.periodoNombre || meta.periodo || '';
        lineas.push(['Nómina de pago a proveedores · ' + periodoNombre, '', '', '', '', '', '', ''].map(celdaCsv).join(';'));
        lineas.push(['Planilla para revisión y carga en portal bancario empresa. No ejecuta transferencias automáticas.', '', '', '', '', '', '', ''].map(celdaCsv).join(';'));
        lineas.push('');
        lineas.push(['RUT Proveedor', 'Razón Social', 'Banco', 'Tipo de cuenta', 'Número de cuenta', 'Monto a pagar', 'Glosa', 'Correo aviso'].map(celdaCsv).join(';'));

        (items || []).forEach(function (it) {
            var quien = String(it.razonSocial || it.rut || 'Proveedor').trim();
            var monto = entero(it.monto);
            if (it.pagada) { omitidos.push({ nombre: quien, motivo: 'la factura ya figura como pagada.' }); return; }
            if (monto <= 0) { omitidos.push({ nombre: quien, motivo: 'el monto es cero.' }); return; }
            var faltan = [];
            if (!String(it.rut || '').trim()) faltan.push('RUT');
            if (!String(it.banco || '').trim()) faltan.push('banco');
            if (!TIPOS_CUENTA[it.tipoCuenta]) faltan.push('tipo de cuenta');
            var numLimpio = String(it.numeroCuenta || '').replace(/[\s.-]/g, '');
            if (!/^\d{4,22}$/.test(numLimpio)) faltan.push('número de cuenta');
            if (faltan.length) {
                omitidos.push({ nombre: quien + ' (Factura ' + (it.folio || 'S/N') + ')', motivo: 'falta ' + faltan.join(', ') + '.' });
                return;
            }
            var fila = [
                it.rut,
                quien,
                it.banco,
                TIPOS_CUENTA[it.tipoCuenta],
                numLimpio,
                monto,
                'Pago Factura ' + (it.folio || 'S/N'),
                it.correo || ''
            ];
            filasDatos.push(fila);
            lineas.push(fila.map(celdaCsv).join(';'));
            incluidos++;
            total += monto;
        });

        lineas.push('');
        lineas.push(['', 'Total seleccionado', '', '', '', total, '', ''].map(celdaCsv).join(';'));
        return { texto: lineas.join('\r\n') + '\r\n', filasDatos: filasDatos, incluidos: incluidos, omitidos: omitidos, total: total };
    }

    function generarNominaProveedoresXlsx(items, meta, xlsxMod) {
        meta = meta || {};
        var nom = generarNominaProveedores(items, meta);
        var periodoNombre = meta.periodoNombre || meta.periodo || '';
        var filas = [
            ['Nómina de pago a proveedores · ' + periodoNombre],
            ['Planilla para revisión y carga en portal bancario empresa. No ejecuta transferencias automáticas.'],
            [],
            ['RUT Proveedor', 'Razón Social', 'Banco', 'Tipo de cuenta', 'Número de cuenta', 'Monto a pagar', 'Glosa', 'Correo aviso']
        ].concat(nom.filasDatos).concat([
            ['', 'Total seleccionado', '', '', '', nom.total, '', '']
        ]);
        var ex = typeof module !== 'undefined' && module.exports ? require('./pyme_excel.js') : root.CLPymeExcel;
        return {
            nom: nom,
            bytes: ex.construirLibro([{
                nombre: 'Nomina proveedores',
                filas: filas,
                textos: { 0: true, 4: true },
                monedas: { 5: true },
                alinear: { 0: 'center', 1: 'left', 2: 'left', 3: 'center', 4: 'center', 5: 'right', 6: 'left', 7: 'left' },
                anchos: { 0: 15, 1: 28, 2: 20, 3: 18, 4: 20, 5: 16, 6: 24, 7: 26 },
                estilo: {
                    tituloFilas: [0],
                    subtituloFilas: [1],
                    encabezadoFila: 3,
                    totalesFilas: [filas.length - 1],
                    congelarFila: 4,
                    orientacion: 'landscape',
                    zebra: true
                }
            }], xlsxMod)
        };
    }

    function sugerirConciliacion(movimientos, contexto) {
        contexto = contexto || {};
        var cobranzas = (contexto.cobranzas || []).filter(function (c) { return !c.pagada && !esCotizacion(c); });
        var pagos = (contexto.pagos || []).filter(function (p) { return !p.pagada; });
        var ob = contexto.obligacionesMes || {};

        return (movimientos || []).map(function (mov) {
            if (mov.conciliadoCon) return { movimiento: mov, candidatos: [], mejorMatch: null };
            var glosaNorm = normalizarTexto(mov.glosa);
            var candidatos = [];

            if (mov.tipo === 'abono') {
                cobranzas.forEach(function (c) {
                    var score = puntajeMonto(mov.monto, c.monto);
                    if (c.folio && glosaNorm.indexOf(String(c.folio).toLowerCase()) >= 0) score += 25;
                    var palabras = normalizarTexto(c.razonSocial).split(/\s+/).filter(function (w) { return w.length > 3; });
                    if (palabras.some(function (w) { return glosaNorm.indexOf(w) >= 0; })) score += 25;
                    if (c.rut && glosaNorm.indexOf(c.rut.replace(/\./g, '').toLowerCase()) >= 0) score += 30;
                    if (score > 0) {
                        candidatos.push({
                            tipoDestino: 'cxc',
                            destinoId: c.id,
                            titulo: c.razonSocial + ' · Factura ' + c.folio,
                            subtitulo: 'Vence ' + c.vencimiento + ' · ' + c.rut,
                            monto: c.monto,
                            score: score,
                            confianza: score >= 100 ? 'alta' : 'media'
                        });
                    }
                });
            } else {
                pagos.forEach(function (p) {
                    var score = puntajeMonto(mov.monto, p.monto);
                    if (p.folio && glosaNorm.indexOf(String(p.folio).toLowerCase()) >= 0) score += 25;
                    var palabras = normalizarTexto(p.razonSocial).split(/\s+/).filter(function (w) { return w.length > 3; });
                    if (palabras.some(function (w) { return glosaNorm.indexOf(w) >= 0; })) score += 25;
                    if (p.rut && glosaNorm.indexOf(p.rut.replace(/\./g, '').toLowerCase()) >= 0) score += 30;
                    if (score > 0) {
                        candidatos.push({
                            tipoDestino: 'cxp',
                            destinoId: p.id,
                            titulo: p.razonSocial + ' · Factura ' + p.folio,
                            subtitulo: 'Proveedor · Vence ' + p.vencimiento,
                            monto: p.monto,
                            score: score,
                            confianza: score >= 100 ? 'alta' : 'media'
                        });
                    }
                });

                if (ob.sueldosLiquidos > 0 && !ob.sueldosConciliados) {
                    var scSueldo = puntajeMonto(mov.monto, ob.sueldosLiquidos) + (/(remunerac|sueldo|nomina)/.test(glosaNorm) ? 30 : 0);
                    if (scSueldo > 0) {
                        candidatos.push({
                            tipoDestino: 'sueldos',
                            destinoId: 'ob-sueldos',
                            titulo: 'Nómina de sueldos líquidos del mes',
                            subtitulo: 'Liquidaciones guardadas en Asistente Pyme',
                            monto: ob.sueldosLiquidos,
                            score: scSueldo,
                            confianza: scSueldo >= 100 ? 'alta' : 'media'
                        });
                    }
                }
                if (ob.previred > 0 && !ob.previredConciliado) {
                    var scPrev = puntajeMonto(mov.monto, ob.previred) + (/previred|cotizacion/.test(glosaNorm) ? 35 : 0);
                    if (scPrev > 0) {
                        candidatos.push({
                            tipoDestino: 'previred',
                            destinoId: 'ob-previred',
                            titulo: 'Cotizaciones previsionales Previred',
                            subtitulo: 'Vencimiento día 13 del mes siguiente',
                            monto: ob.previred,
                            score: scPrev,
                            confianza: scPrev >= 100 ? 'alta' : 'media'
                        });
                    }
                }
                if (ob.f29Total > 0 && !ob.f29Conciliado) {
                    var scF29 = puntajeMonto(mov.monto, ob.f29Total) + (/(tesoreria|tgr|sii|f29|impuesto)/.test(glosaNorm) ? 35 : 0);
                    if (scF29 > 0) {
                        candidatos.push({
                            tipoDestino: 'f29',
                            destinoId: 'ob-f29',
                            titulo: 'Pago de impuestos mensuales F29 (SII / TGR)',
                            subtitulo: 'Formulario 29 informado por contabilidad',
                            monto: ob.f29Total,
                            score: scF29,
                            confianza: scF29 >= 100 ? 'alta' : 'media'
                        });
                    }
                }
            }

            candidatos.sort(function (a, b) { return b.score - a.score; });
            return {
                movimiento: mov,
                candidatos: candidatos,
                mejorMatch: candidatos[0] && candidatos[0].score >= 95 ? candidatos[0] : null
            };
        });
    }

    function explicarDiferenciaConciliacion(datos) {
        datos = datos || {};
        var movs = datos.movimientos || [];
        var cxc = (datos.cobranzas || []).filter(function (c) { return !esCotizacion(c); });
        var cxp = datos.pagos || [];
        var saldoCartola = datos.ultimoSaldoCartola !== null && datos.ultimoSaldoCartola !== undefined
            ? entero(datos.ultimoSaldoCartola)
            : entero(datos.saldoInicial);

        var idsMovCxc = {};
        var idsMovCxp = {};
        movs.forEach(function (m) {
            if (!m.conciliadoCon) return;
            if (m.conciliadoCon.tipoDestino === 'cxc' && m.conciliadoCon.destinoId) idsMovCxc[m.conciliadoCon.destinoId] = true;
            if (m.conciliadoCon.tipoDestino === 'cxp' && m.conciliadoCon.destinoId) idsMovCxp[m.conciliadoCon.destinoId] = true;
        });

        var sinConc = movs.filter(function (m) { return !m.conciliadoCon; });
        var abonosSinConc = sinConc.filter(function (m) { return m.tipo === 'abono'; });
        var cargosSinConc = sinConc.filter(function (m) { return m.tipo === 'cargo'; });
        var totalAbonosSinConc = abonosSinConc.reduce(function (s, m) { return s + entero(m.monto); }, 0);
        var totalCargosSinConc = cargosSinConc.reduce(function (s, m) { return s + entero(m.monto); }, 0);

        var cobrosPagSinCartola = cxc.filter(function (c) { return !!c.pagada && !idsMovCxc[c.id]; });
        var pagosPagSinCartola = cxp.filter(function (p) { return !!p.pagada && !idsMovCxp[p.id]; });
        var totalCobrosSinCartola = cobrosPagSinCartola.reduce(function (s, c) { return s + entero(c.monto); }, 0);
        var totalPagosSinCartola = pagosPagSinCartola.reduce(function (s, p) { return s + entero(p.monto); }, 0);

        var cxcPendientes = cxc.filter(function (c) { return !c.pagada; });
        var cxpPendientes = cxp.filter(function (p) { return !p.pagada; });

        var ajusteNetoLibro = (totalCargosSinConc - totalAbonosSinConc) + (totalCobrosSinCartola - totalPagosSinCartola);
        var saldoLibroExplicado = saldoCartola + ajusteNetoLibro;
        var cuadrado = sinConc.length === 0 && cobrosPagSinCartola.length === 0 && pagosPagSinCartola.length === 0;

        return {
            saldoCartola: saldoCartola,
            saldoLibroExplicado: saldoLibroExplicado,
            diferenciaNeta: saldoLibroExplicado - saldoCartola,
            abonosSinConciliar: { count: abonosSinConc.length, total: totalAbonosSinConc, items: abonosSinConc },
            cargosSinConciliar: { count: cargosSinConc.length, total: totalCargosSinConc, items: cargosSinConc },
            cobrosLibroSinCartola: { count: cobrosPagSinCartola.length, total: totalCobrosSinCartola, items: cobrosPagSinCartola },
            pagosLibroSinCartola: { count: pagosPagSinCartola.length, total: totalPagosSinCartola, items: pagosPagSinCartola },
            pendientesEnLibro: {
                cobranzas: cxcPendientes,
                pagos: cxpPendientes,
                totalCount: cxcPendientes.length + cxpPendientes.length
            },
            cuadrado: cuadrado
        };
    }

    function resumenPorProyecto(cobranzas, pagos) {
        var mapa = {};
        function asegurar(nombre) {
            var key = String(nombre || '').trim() || 'General / Casa Matriz';
            if (!mapa[key]) {
                mapa[key] = { proyecto: key, ingresos: 0, porCobrar: 0, gastos: 0, porPagar: 0, margen: 0, docs: 0 };
            }
            return mapa[key];
        }
        (cobranzas || []).forEach(function (c) {
            if (esCotizacion(c)) return;
            var p = asegurar(c.proyecto);
            var m = entero(c.monto);
            p.ingresos += m;
            if (!c.pagada) p.porCobrar += m;
            p.docs++;
        });
        (pagos || []).forEach(function (g) {
            var p = asegurar(g.proyecto);
            var m = entero(g.monto);
            p.gastos += m;
            if (!g.pagada) p.porPagar += m;
            p.docs++;
        });
        var lista = Object.keys(mapa).map(function (k) {
            var r = mapa[k];
            r.margen = r.ingresos - r.gastos;
            return r;
        });
        lista.sort(function (a, b) { return (b.ingresos + b.gastos) - (a.ingresos + a.gastos); });
        return lista;
    }

    function puntajeMonto(a, b) {
        var ma = Math.abs(entero(a)), mb = Math.abs(entero(b));
        if (!ma || !mb) return 0;
        if (ma === mb) return 100;
        var diff = Math.abs(ma - mb) / Math.max(ma, mb);
        if (diff <= 0.01) return 75;
        if (diff <= 0.03) return 45;
        return 0;
    }

    function mesSiguiente(periodo) {
        var p = String(periodo || '2026-10').split('-').map(Number);
        var y = p[0] || 2026, m = (p[1] || 10) + 1;
        if (m > 12) { m = 1; y++; }
        return y + '-' + dos(m);
    }

    function mesAnterior(periodo) {
        var p = String(periodo || '2026-10').split('-').map(Number);
        var y = p[0] || 2026, m = (p[1] || 10) - 1;
        if (m < 1) { m = 12; y--; }
        return y + '-' + dos(m);
    }

    function mesSiguienteDe(periodo) {
        var p = String(periodo).split('-').map(Number);
        var y = p[0], m = p[1] + 1;
        if (m > 12) { m = 1; y++; }
        return y + '-' + dos(m);
    }
    function mesesAtrasDe(periodo, n) {
        var p = periodo;
        for (var i = 0; i < n; i++) p = mesAnterior(p);
        return p;
    }

    var MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    function nombreCortoMes(periodo) {
        var p = String(periodo || '2026-10').split('-').map(Number);
        var m = p[1] || 1;
        return (MESES_CORTOS[m - 1] || String(m)) + ' ' + String(p[0] || 2026).slice(-2);
    }

    function pesosCompacto(n) {
        var abs = Math.abs(Math.round(Number(n) || 0));
        var signo = n < 0 ? '-' : '';
        if (abs >= 1000000) {
            return signo + '$' + (abs / 1000000).toFixed(1).replace('.', ',') + 'M';
        }
        if (abs >= 1000) {
            return signo + '$' + Math.round(abs / 1000) + 'k';
        }
        return signo + '$' + abs;
    }

    function finDeMes(periodo) {
        var p = String(periodo || '2026-10').split('-').map(Number);
        var d = new Date(Date.UTC(p[0] || 2026, p[1] || 10, 0));
        return (p[0] || 2026) + '-' + dos(p[1] || 10) + '-' + dos(d.getUTCDate());
    }

    function calcularFlujoCaja(datos) {
        datos = datos || {};
        var periodo = datos.periodo || '2026-10';
        var saldoHoy = entero(datos.saldoBancoHoy);
        var cobranzasPend = (datos.cobranzas || []).filter(function (c) { return !c.pagada && !esCotizacion(c); });
        var pagosPend = (datos.pagos || []).filter(function (p) { return !p.pagada; });

        var porEntrar = cobranzasPend.reduce(function (s, c) { return s + entero(c.monto); }, 0);
        var totalCxP = pagosPend.reduce(function (s, p) { return s + entero(p.monto); }, 0);

        var ob = datos.obligacionesMes || {};
        var sueldosPend = ob.sueldosConciliados ? 0 : entero(ob.sueldosLiquidos);
        var previredPend = ob.previredConciliado ? 0 : entero(ob.previred);
        var f29Pend = ob.f29Conciliado ? 0 : entero(ob.f29Total);

        var porSalir = totalCxP + sueldosPend + previredPend + f29Pend;
        var proyeccion = saldoHoy + porEntrar - porSalir;

        var gastoDiario = porSalir > 0 ? (porSalir / 30) : 0;
        var diasHolgura = gastoDiario > 0 ? Math.max(0, Math.round(Math.max(0, saldoHoy + porEntrar) / gastoDiario)) : null;

        var compromisos = [];
        if (sueldosPend > 0) {
            compromisos.push({
                id: 'comp-sueldos',
                fecha: finDeMes(periodo),
                titulo: 'Pago de sueldos líquidos del equipo',
                detalle: 'Calculado desde tus liquidaciones del mes',
                monto: sueldosPend,
                tipo: 'egreso',
                ruta: 'liquidaciones'
            });
        }
        var sigMes = mesSiguiente(periodo);
        if (previredPend > 0) {
            compromisos.push({
                id: 'comp-previred',
                fecha: sigMes + '-13',
                titulo: 'Cotizaciones previsionales Previred',
                detalle: 'Tope electrónico día 13 a las 13:45 h',
                monto: previredPend,
                tipo: 'egreso',
                ruta: 'liquidaciones'
            });
        }
        if (f29Pend > 0) {
            compromisos.push({
                id: 'comp-f29',
                fecha: sigMes + '-20',
                titulo: 'Impuestos mensuales Formulario 29 (SII)',
                detalle: ob.f29Cerrado ? 'Monto declarado por tu contador' : 'Provisión estimada de IVA, PPM y retenciones',
                monto: f29Pend,
                tipo: 'egreso',
                ruta: 'mi-contador'
            });
        }
        pagosPend.forEach(function (p) {
            compromisos.push({
                id: 'comp-' + p.id,
                fecha: p.vencimiento || p.fecha,
                titulo: p.razonSocial + ' · Factura ' + p.folio,
                detalle: 'Proveedor por pagar',
                monto: entero(p.monto),
                tipo: 'egreso',
                ruta: 'pagos'
            });
        });

        compromisos.sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0; });

        return {
            saldoBancoHoy: saldoHoy,
            porEntrarMes: porEntrar,
            facturasPorCobrar: cobranzasPend.length,
            porSalirMes: porSalir,
            facturasPorPagar: pagosPend.length,
            proyeccionFinMes: proyeccion,
            diasHolgura: diasHolgura,
            compromisos: compromisos
        };
    }

    function resolverPuenteContable(empresa, periodo, suiteStore, localBridge) {
        suiteStore = suiteStore || {};
        localBridge = localBridge || {};
        var nombreNorm = normalizarTexto(empresa && empresa.razonSocial);
        var rutLimpio = String((empresa && empresa.rut) || '').replace(/[\s.-]/g, '').toLowerCase();

        var regSuite = null;
        Object.keys(suiteStore).forEach(function (k) {
            var partes = k.split('::');
            if (partes[1] !== periodo) return;
            var claveCli = normalizarTexto(partes[0]);
            if ((nombreNorm && claveCli === nombreNorm) || (rutLimpio && claveCli.replace(/[\s.-]/g, '') === rutLimpio) || (localBridge.claveSuite && claveCli === normalizarTexto(localBridge.claveSuite))) {
                regSuite = suiteStore[k];
            }
        });

        var regimen = (regSuite && regSuite.regimen) || localBridge.regimen || '14D3';
        var cerrado = regSuite ? !!regSuite.cerradoTributario : !!localBridge.cerradoTributario;
        var fechaCierre = (regSuite && regSuite.fechaCierre) || localBridge.fechaCierre || '';

        var f29 = Object.assign({
            ivaDebito: 0,
            ivaCredito: 0,
            iusc48: 0,
            retencion151: 0,
            ppm: 0,
            totalPagar91: 0
        }, localBridge.f29Resumen || {});

        if (regSuite && F29Mod() && F29Mod().calcularF29) {
            try {
                var rVentas = regSuite.ventasCsv ? F29Mod().parsearRcv(regSuite.ventasCsv, 'ventas') : null;
                var rCompras = regSuite.comprasCsv ? F29Mod().parsearRcv(regSuite.comprasCsv, 'compras') : null;
                if (rVentas || rCompras || entero(regSuite.honorariosBruto) > 0) {
                    var calc = F29Mod().calcularF29({
                        periodo: periodo,
                        regimen: regimen,
                        ventas: rVentas || undefined,
                        compras: rCompras || undefined,
                        remanenteAnterior: entero(regSuite.remanenteAnterior),
                        impuestoUnico48: f29.iusc48 || entero(regSuite.iuscManual),
                        honorariosBruto: entero(regSuite.honorariosBruto)
                    });
                    var cods = calc.codigos || {};
                    f29 = {
                        ivaDebito: cods[538] || 0,
                        ivaCredito: cods[537] || 0,
                        iusc48: cods[48] || 0,
                        retencion151: cods[151] || 0,
                        ppm: cods[62] || 0,
                        totalPagar91: cods[91] || 0
                    };
                }
            } catch (e) { /* mantiene resumen previo */ }
        }

        return {
            conectadoSuite: !!regSuite,
            regimen: regimen,
            regimenNombre: REGIMENES[regimen] || REGIMENES['14D3'],
            cerradoTributario: cerrado,
            fechaCierre: fechaCierre,
            estudio: Object.assign({
                nombreEstudio: 'Sin estudio vinculado',
                contadorNombre: '',
                correo: '',
                telefono: ''
            }, localBridge.estudio || {}),
            f29Resumen: f29,
            solicitudesReapertura: Array.isArray(localBridge.solicitudesReapertura) ? localBridge.solicitudesReapertura : []
        };
    }

    function semillaEjemploFinanzas(periodo, periodoAnterior, hoyIso, laboralActual, laboralAnterior) {
        laboralActual = laboralActual || { liquido: 1850000, previred: 540000, impuesto: 0, retencion: 27450 };
        laboralAnterior = laboralAnterior || { liquido: 1920000, previred: 565000, impuesto: 0, retencion: 0 };

        var estudioDemo = {
            nombreEstudio: 'Soto y Asociados Contadores Auditores',
            contadorNombre: 'Paula Soto Riquelme',
            correo: 'paula.soto@sotocontadores.cl',
            telefono: '+56987654321'
        };
        var cuentaCobroDemo = {
            banco: 'BancoEstado',
            tipoCuenta: 'corriente',
            numeroCuenta: '6250014892',
            enlacePago: '',
            correo: 'pagos@losaromos.cl'
        };

        var porPeriodo = {};

        // Meses historicos m-5 .. m-2 cerrados para dar contexto de 6 meses en flujo e historial
        var plantillasHist = [
            { ventas: [618800, 844900], compras: [583100, 297500], saldoIni: 2680000, saldoFin: 2940000, f29: 312400, ivaDeb: 698500, ivaCre: 412100, sueldos: 1780000, prev: 515000 },
            { ventas: [761600, 928200], compras: [666400, 321300], saldoIni: 2940000, saldoFin: 3185000, f29: 354200, ivaDeb: 765200, ivaCre: 441800, sueldos: 1810000, prev: 522000 },
            { ventas: [892500, 1047200], compras: [737800, 357000], saldoIni: 3185000, saldoFin: 3340000, f29: 389600, ivaDeb: 834100, ivaCre: 479300, sueldos: 1840000, prev: 534000 },
            { ventas: [809200, 987700], compras: [714000, 345100], saldoIni: 3340000, saldoFin: 3420000, f29: 368900, ivaDeb: 801400, ivaCre: 462100, sueldos: 1860000, prev: 541000 }
        ];
        var cursorHist = periodoAnterior;
        for (var hi = plantillasHist.length - 1; hi >= 0; hi--) {
            cursorHist = mesAnterior(cursorHist);
            var tpl = plantillasHist[hi];
            var mesPost = mesSiguiente(cursorHist);
            porPeriodo[cursorHist] = {
                saldoInicialManual: tpl.saldoIni,
                ultimoSaldoCartola: tpl.saldoFin,
                fechaCartola: finDeMes(cursorHist),
                cobranzas: [
                    { id: 'cxc-h-' + cursorHist + '-1', rut: '76.112.340-8', razonSocial: 'Cafetería El Rincón del Sur Ltda.', folio: String(1040 + hi * 8), tipoDte: 33, fecha: cursorHist + '-07', vencimiento: cursorHist + '-22', monto: tpl.ventas[0], telefono: '+56991234567', pagada: true, fechaPago: cursorHist + '-21', origen: 'RCV SII' },
                    { id: 'cxc-h-' + cursorHist + '-2', rut: '77.450.890-1', razonSocial: 'Hotel Frontera Temuco SpA', folio: String(1043 + hi * 8), tipoDte: 33, fecha: cursorHist + '-15', vencimiento: cursorHist + '-28', monto: tpl.ventas[1], telefono: '+56992345678', pagada: true, fechaPago: cursorHist + '-27', origen: 'RCV SII' }
                ],
                pagos: [
                    { id: 'cxp-h-' + cursorHist + '-1', tipoDoc: 'cxp', rut: '96.540.110-K', razonSocial: 'Molinos Cunco S.A.', folio: String(44800 + hi * 75), tipoDte: 33, fecha: cursorHist + '-04', vencimiento: cursorHist + '-18', monto: tpl.compras[0], banco: 'Banco de Chile', tipoCuenta: 'corriente', numeroCuenta: '0018945002', correo: 'cobranzas@molinoscunco.cl', pagada: true, fechaPago: cursorHist + '-18', origen: 'RCV SII' },
                    { id: 'cxp-h-' + cursorHist + '-2', tipoDoc: 'cxp', rut: '76.204.990-7', razonSocial: 'Lácteos y Mantequillas del Sur Ltda.', folio: String(9120 + hi * 42), tipoDte: 33, fecha: cursorHist + '-11', vencimiento: cursorHist + '-24', monto: tpl.compras[1], banco: 'Banco Santander', tipoCuenta: 'corriente', numeroCuenta: '0681239901', correo: 'pagos@lacteosdelsur.cl', pagada: true, fechaPago: cursorHist + '-24', origen: 'RCV SII' }
                ],
                movimientos: [
                    { id: 'mov-h-' + cursorHist + '-1', fecha: cursorHist + '-18', glosa: 'TEF A MOLINOS CUNCO FACT ' + (44800 + hi * 75), tipo: 'cargo', monto: tpl.compras[0], saldo: tpl.saldoFin - tpl.ventas[1], conciliadoCon: { tipoDestino: 'cxp', destinoId: 'cxp-h-' + cursorHist + '-1', titulo: 'Molinos Cunco S.A.' } },
                    { id: 'mov-h-' + cursorHist + '-2', fecha: cursorHist + '-27', glosa: 'ABONO HOTEL FRONTERA TEMUCO', tipo: 'abono', monto: tpl.ventas[1], saldo: tpl.saldoFin, conciliadoCon: { tipoDestino: 'cxc', destinoId: 'cxc-h-' + cursorHist + '-2', titulo: 'Hotel Frontera Temuco SpA' } }
                ],
                obligacionesConciliadas: { sueldos: true, previred: true, f29: true },
                remuneracionesHistoricas: { sueldos: tpl.sueldos, previred: tpl.prev },
                puenteLocal: {
                    regimen: '14D3',
                    cerradoTributario: true,
                    fechaCierre: mesPost + '-18',
                    estudio: estudioDemo,
                    f29Resumen: {
                        ivaDebito: tpl.ivaDeb,
                        ivaCredito: tpl.ivaCre,
                        iusc48: 0,
                        retencion151: 24500,
                        ppm: 5400,
                        totalPagar91: tpl.f29
                    },
                    solicitudesReapertura: []
                }
            };
        }

        porPeriodo[periodoAnterior] = {
            saldoInicialManual: 3420000,
            ultimoSaldoCartola: 4180000,
            fechaCartola: finDeMes(periodoAnterior),
            cobranzas: [
                { id: 'cxc-pa-1', rut: '76.112.340-8', razonSocial: 'Cafetería El Rincón del Sur Ltda.', folio: '1084', tipoDte: 33, fecha: periodoAnterior + '-08', vencimiento: periodoAnterior + '-25', monto: 690200, telefono: '+56991234567', pagada: true, fechaPago: periodoAnterior + '-24', origen: 'RCV SII' },
                { id: 'cxc-pa-2', rut: '77.450.890-1', razonSocial: 'Hotel Frontera Temuco SpA', folio: '1089', tipoDte: 33, fecha: periodoAnterior + '-14', vencimiento: periodoAnterior + '-29', monto: 952000, telefono: '+56992345678', pagada: true, fechaPago: periodoAnterior + '-28', origen: 'RCV SII' }
            ],
            pagos: [
                { id: 'cxp-pa-1', tipoDoc: 'cxp', rut: '96.540.110-K', razonSocial: 'Molinos Cunco S.A.', folio: '45120', tipoDte: 33, fecha: periodoAnterior + '-05', vencimiento: periodoAnterior + '-20', monto: 785400, banco: 'Banco de Chile', tipoCuenta: 'corriente', numeroCuenta: '0018945002', correo: 'cobranzas@molinoscunco.cl', pagada: true, fechaPago: periodoAnterior + '-19', origen: 'RCV SII' }
            ],
            movimientos: [
                { id: 'mov-pa-1', fecha: periodoAnterior + '-19', glosa: 'TEF A MOLINOS CUNCO FACT 45120', tipo: 'cargo', monto: 785400, saldo: 3228000, conciliadoCon: { tipoDestino: 'cxp', destinoId: 'cxp-pa-1', titulo: 'Molinos Cunco S.A. · Factura 45120' } },
                { id: 'mov-pa-2', fecha: periodoAnterior + '-28', glosa: 'ABONO HOTEL FRONTERA TEMUCO F1089', tipo: 'abono', monto: 952000, saldo: 4180000, conciliadoCon: { tipoDestino: 'cxc', destinoId: 'cxc-pa-2', titulo: 'Hotel Frontera Temuco SpA · Factura 1089' } }
            ],
            obligacionesConciliadas: { sueldos: true, previred: true, f29: true },
            puenteLocal: {
                regimen: '14D3',
                cerradoTributario: true,
                fechaCierre: periodo + '-18',
                estudio: estudioDemo,
                f29Resumen: {
                    ivaDebito: 896800,
                    ivaCredito: 512400,
                    iusc48: laboralAnterior.impuesto || 0,
                    retencion151: 27450,
                    ppm: 5900,
                    totalPagar91: 417750
                },
                solicitudesReapertura: []
            }
        };

        porPeriodo[periodo] = {
            saldoInicialManual: 4180000,
            ultimoSaldoCartola: 4685800,
            fechaCartola: hoyIso,
            cobranzas: [
                { id: 'cxc-p-1', rut: '76.112.340-8', razonSocial: 'Cafetería El Rincón del Sur Ltda.', folio: '1102', tipoDte: 33, fecha: sumarDias(hoyIso, -34), vencimiento: sumarDias(hoyIso, -4), monto: 749700, proyecto: 'Panadería Central', telefono: '+56991234567', pagada: false, fechaPago: '', origen: 'RCV SII' },
                { id: 'cxc-p-2', rut: '78.320.410-5', razonSocial: 'Minimarket Araucanía SpA', folio: '1108', tipoDte: 33, fecha: sumarDias(hoyIso, -12), vencimiento: sumarDias(hoyIso, 3), monto: 535500, proyecto: 'Despacho a Minimarkets', telefono: '+56993456789', pagada: false, fechaPago: '', origen: 'RCV SII' },
                { id: 'cxc-p-3', rut: '77.450.890-1', razonSocial: 'Hotel Frontera Temuco SpA', folio: '1115', tipoDte: 33, fecha: sumarDias(hoyIso, -5), vencimiento: sumarDias(hoyIso, 18), monto: 1190000, proyecto: 'Eventos y Banquetería', telefono: '+56992345678', pagada: false, fechaPago: '', origen: 'RCV SII' },
                { id: 'cxc-p-4', rut: '76.890.230-2', razonSocial: 'Banquetería Cautín Ltda.', folio: '1099', tipoDte: 33, fecha: sumarDias(hoyIso, -18), vencimiento: sumarDias(hoyIso, -2), monto: 428400, proyecto: 'Eventos y Banquetería', telefono: '+56994567890', pagada: true, fechaPago: sumarDias(hoyIso, -3), origen: 'RCV SII' }
            ],
            pagos: [
                { id: 'cxp-p-1', tipoDoc: 'cxp', rut: '96.540.110-K', razonSocial: 'Molinos Cunco S.A.', folio: '46088', tipoDte: 33, fecha: sumarDias(hoyIso, -20), vencimiento: sumarDias(hoyIso, 2), monto: 844900, proyecto: 'Panadería Central', banco: 'Banco de Chile', tipoCuenta: 'corriente', numeroCuenta: '0018945002', correo: 'cobranzas@molinoscunco.cl', pagada: false, fechaPago: '', origen: 'RCV SII' },
                { id: 'cxp-p-2', tipoDoc: 'cxp', rut: '76.204.990-7', razonSocial: 'Lácteos y Mantequillas del Sur Ltda.', folio: '9314', tipoDte: 33, fecha: sumarDias(hoyIso, -25), vencimiento: sumarDias(hoyIso, -3), monto: 464100, proyecto: 'Panadería Central', banco: 'Banco Santander', tipoCuenta: 'corriente', numeroCuenta: '0681239901', correo: 'pagos@lacteosdelsur.cl', pagada: false, fechaPago: '', origen: 'RCV SII' },
                { id: 'cxp-p-3', tipoDoc: 'cxp', rut: '88.272.600-2', razonSocial: 'Distribuidora Envases BioBío SpA', folio: '1820', tipoDte: 33, fecha: sumarDias(hoyIso, -6), vencimiento: sumarDias(hoyIso, 14), monto: 297500, proyecto: 'Despacho a Minimarkets', banco: '', tipoCuenta: '', numeroCuenta: '', correo: '', pagada: false, fechaPago: '', origen: 'RCV SII' }
            ],
            correosSimulados: [
                {
                    id: 'mail-demo-1',
                    fecha: sumarDias(hoyIso, -2),
                    tipo: 'Cobranza',
                    destinatario: 'Cafetería El Rincón del Sur Ltda.',
                    asunto: 'Recordatorio formal de pago · Factura N° 1102 ($749.700)',
                    extracto: 'Se adjuntó detalle de transferencia a BancoEstado cta. cte. 6250014892.'
                },
                {
                    id: 'mail-demo-2',
                    fecha: sumarDias(hoyIso, -1),
                    tipo: 'Contabilidad',
                    destinatario: 'Paula Soto Riquelme (Soto y Asociados)',
                    asunto: 'Respaldo mensual ' + periodo + ' · RCV, cartola y sueldos listos para F29',
                    extracto: 'Paquete colaborativo compartido para revisión previa al vencimiento día 20.'
                }
            ],
            movimientos: [
                { id: 'mov-p-0', fecha: sumarDias(hoyIso, -4), glosa: 'CARGO COMISION MANTENCION CTA CTE BANCO', tipo: 'cargo', monto: 14900, saldo: 4566800, conciliadoCon: null },
                { id: 'mov-p-1', fecha: sumarDias(hoyIso, -3), glosa: 'TRANSF BANQUETERIA CAUTIN F1099', tipo: 'abono', monto: 428400, saldo: 4995200, conciliadoCon: { tipoDestino: 'cxc', destinoId: 'cxc-p-4', titulo: 'Banquetería Cautín Ltda. · Factura 1099' } },
                { id: 'mov-p-2', fecha: sumarDias(hoyIso, -1), glosa: 'ABONO TEF MINIMARKET ARAUCANIA FACT 1108', tipo: 'abono', monto: 535500, saldo: 5530700, conciliadoCon: null },
                { id: 'mov-p-3', fecha: hoyIso, glosa: 'CARGO PAC MOLINOS CUNCO 46088', tipo: 'cargo', monto: 844900, saldo: 4685800, conciliadoCon: null }
            ],
            obligacionesConciliadas: { sueldos: false, previred: false, f29: false },
            puenteLocal: {
                regimen: '14D3',
                cerradoTributario: false,
                fechaCierre: '',
                estudio: estudioDemo,
                f29Resumen: {
                    ivaDebito: 1024100,
                    ivaCredito: 586150,
                    iusc48: laboralActual.impuesto || 0,
                    retencion151: laboralActual.retencion || 27450,
                    ppm: 6750,
                    totalPagar91: (1024100 - 586150) + (laboralActual.impuesto || 0) + (laboralActual.retencion || 27450) + 6750
                },
                solicitudesReapertura: []
            }
        };

        return {
            estudio: estudioDemo,
            cuentaCobro: cuentaCobroDemo,
            regimen: '14D3',
            proveedoresBanco: {
                '96.540.110-K': { banco: 'Banco de Chile', tipoCuenta: 'corriente', numeroCuenta: '0018945002', correo: 'cobranzas@molinoscunco.cl' },
                '76.204.990-7': { banco: 'Banco Santander', tipoCuenta: 'corriente', numeroCuenta: '0681239901', correo: 'pagos@lacteosdelsur.cl' }
            },
            periodos: porPeriodo
        };
    }

    // =========================================================================
    // GUARDADO EN LA CUENTA (Neon): helpers sin DOM, probados en Node
    // =========================================================================
    var CAMPOS_BASE = ['estudio', 'cuentaCobro', 'regimen', 'proveedoresBanco', 'siiAuto'];   // siiAuto: lectura automática del RCV activada

    // JSON con las claves ordenadas: compara lo que hay en memoria con lo que volvió del servidor
    function jsonEstable(v) {
        if (v === undefined) return 'null';
        if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
        if (Array.isArray(v)) return '[' + v.map(function (x) { return x === undefined ? 'null' : jsonEstable(x); }).join(',') + ']';
        return '{' + Object.keys(v).filter(function (k) { return v[k] !== undefined && typeof v[k] !== 'function'; }).sort().map(function (k) {
            return JSON.stringify(k) + ':' + jsonEstable(v[k]);
        }).join(',') + '}';
    }

    function clonar(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }

    function baseDeEmpresa(emp) {
        var b = {};
        CAMPOS_BASE.forEach(function (k) { if (emp && emp[k] !== undefined) b[k] = clonar(emp[k]); });
        return b;
    }

    // Vacío: null, '', 0, false, listas vacías y objetos con todo vacío
    function vacioProfundo(v) {
        if (v == null || v === '' || v === 0 || v === false) return true;
        if (Array.isArray(v)) return v.length === 0;
        if (typeof v === 'object') return Object.keys(v).every(function (k) { return vacioProfundo(v[k]); });
        return false;
    }

    // ¿Se escribió algo en los datos de la empresa? (el tipo de cuenta y el régimen traen valor por defecto)
    function baseConDatos(emp) {
        if (!emp) return false;
        var b = baseDeEmpresa(emp);
        if (b.cuentaCobro && typeof b.cuentaCobro === 'object') delete b.cuentaCobro.tipoCuenta;
        if (b.regimen === '14D3') delete b.regimen;
        return !vacioProfundo(b);
    }

    // ¿El mes tiene algo además del esqueleto que se arma al mirarlo? Cualquier campo con valor cuenta
    // (también el resumen del F29, la fecha de cierre o los correos de cobranza), salvo la copia del
    // estudio y el régimen que el esqueleto trae de la empresa.
    function periodoConDatos(per) {
        if (!per || typeof per !== 'object') return false;
        if (per.ultimoSaldoCartola === 0) return true;   // un saldo de cartola en cero también es un dato
        var c = clonar(per);
        if (c.puenteLocal && typeof c.puenteLocal === 'object') { delete c.puenteLocal.estudio; delete c.puenteLocal.regimen; }
        return !vacioProfundo(c);
    }

    /**
     * Qué subir de la copia del navegador a la cuenta, la primera vez.
     * local: { estudio, cuentaCobro, regimen, proveedoresBanco, periodos: { 'AAAA-MM': {...} } }
     * remotas: filas del servidor [{ periodo, revision, datos }]
     * Devuelve { subir: [{ periodo, datos, revision }], conflictos: [{ periodo, datos, revision }], iguales: [periodo] }.
     * Un mes que la cuenta no tiene se sube; uno igual se salta; uno distinto es conflicto (se pregunta).
     */
    function decidirSubida(local, remotas) {
        var porPeriodo = {};
        (remotas || []).forEach(function (f) { porPeriodo[f.periodo] = f; });
        var out = { subir: [], conflictos: [], iguales: [] };
        function revisar(periodo, datos) {
            var r = porPeriodo[periodo];
            if (!r) { out.subir.push({ periodo: periodo, datos: datos, revision: 0 }); return; }
            if (jsonEstable(r.datos) === jsonEstable(datos)) { out.iguales.push(periodo); return; }
            out.conflictos.push({ periodo: periodo, datos: datos, revision: r.revision });
        }
        if (!local) return out;
        if (baseConDatos(local)) revisar('base', baseDeEmpresa(local));
        var pers = local.periodos || {};
        Object.keys(pers).sort().forEach(function (p) {
            if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(p)) return;
            if (periodoConDatos(pers[p])) revisar(p, clonar(pers[p]));
        });
        return out;
    }

    /**
     * Cola de guardado por fila (un mes o 'base'): una petición en vuelo por fila, los cambios
     * se juntan durante `espera` ms y cada envío parte de la última revisión confirmada.
     * enviar({ periodo, revision, datos }) → Promise<{ ok, estado, datos }> (la forma de api() en app_pyme).
     * Ante 409, 403, 400 o 401 la fila queda bloqueada con su motivo y no se reintenta sola;
     * ante falla de red, 5xx o 429 se reintenta con espera creciente.
     */
    function crearColaGuardado(opciones) {
        var o = opciones || {};
        var enviar = o.enviar;
        var espera = o.espera == null ? 1500 : o.espera;
        var reintentos = o.reintentos || [5000, 15000, 60000];
        var alCambiar = o.alCambiar || function () {};
        var programar = o.programar || function (fn, ms) { return setTimeout(fn, ms); };
        var cancelar = o.cancelar || function (t) { clearTimeout(t); };
        var filas = {};

        function fila(p) {
            if (!filas[p]) filas[p] = { revision: 0, pendiente: null, enVuelo: false, temporizador: null, bloqueo: null, error: null, fallos: 0 };
            return filas[p];
        }
        function agendar(p, ms) {
            var f = fila(p);
            if (f.temporizador) cancelar(f.temporizador);
            f.temporizador = programar(function () { f.temporizador = null; despachar(p); }, ms);
        }
        function despachar(p) {
            var f = fila(p);
            if (f.enVuelo || f.bloqueo || f.pendiente === null) return;
            var datos = f.pendiente;
            f.pendiente = null;
            f.enVuelo = true;
            alCambiar(p, estadoDe(p));
            Promise.resolve(enviar({ periodo: p, revision: f.revision, datos: datos })).then(function (r) {
                r = r || { ok: false, estado: 0, datos: {} };
                f.enVuelo = false;
                if (r.ok) {
                    f.revision = r.datos && Number.isInteger(r.datos.revision) ? r.datos.revision : f.revision + 1;
                    f.error = null; f.fallos = 0;
                    if (f.pendiente !== null) agendar(p, 0);
                } else {
                    if (f.pendiente === null) f.pendiente = datos;   // lo que no se guardó vuelve a la fila
                    var codigo = (r.datos && r.datos.codigo) || '';
                    if (r.estado === 401 || r.estado === 403 || r.estado === 400 || r.estado === 409 || r.estado === 413) {
                        f.bloqueo = { estado: r.estado, codigo: codigo || String(r.estado), error: (r.datos && r.datos.error) || '' };
                    } else {
                        f.error = { estado: r.estado, error: (r.datos && r.datos.error) || '' };
                        var ms = reintentos[Math.min(f.fallos, reintentos.length - 1)];
                        f.fallos++;
                        agendar(p, ms);
                    }
                }
                alCambiar(p, estadoDe(p));
            });
        }
        function estadoDe(p) {
            var f = filas[p];
            if (!f) return { sucio: false, enVuelo: false, bloqueo: null, error: null, revision: 0 };
            return { sucio: f.pendiente !== null, enVuelo: f.enVuelo, bloqueo: f.bloqueo, error: f.error, revision: f.revision };
        }
        return {
            fijarRevision: function (p, rev) { fila(p).revision = rev || 0; },
            revision: function (p) { return filas[p] ? filas[p].revision : 0; },
            encolar: function (p, datos) {
                var f = fila(p);
                f.pendiente = clonar(datos);
                if (!f.bloqueo) agendar(p, espera);
                alCambiar(p, estadoDe(p));
            },
            // Manda ya todo lo pendiente (al esconder la pestaña)
            vaciar: function () { Object.keys(filas).forEach(function (p) { if (filas[p].pendiente !== null && !filas[p].enVuelo && !filas[p].bloqueo) agendar(p, 0); }); },
            // Después de recargar la fila desde el servidor: se descarta lo pendiente y se sigue desde esa revisión
            reiniciar: function (p, rev) {
                var f = fila(p);
                if (f.temporizador) cancelar(f.temporizador);
                f.temporizador = null; f.pendiente = null; f.bloqueo = null; f.error = null; f.fallos = 0; f.revision = rev || 0;
                alCambiar(p, estadoDe(p));
            },
            estado: estadoDe,
            bloqueada: function (p) { return !!(filas[p] && filas[p].bloqueo); },
            // Filas con cambios que todavía no llegan a la cuenta
            pendientes: function () {
                return Object.keys(filas).filter(function (p) { var f = filas[p]; return f.pendiente !== null || f.enVuelo; });
            },
            filas: function () { return Object.keys(filas); }
        };
    }

    // =========================================================================
    // CONTROLADOR DE INTERFAZ (/app)
    // =========================================================================
    function montarUI(app) {
        if (!app || typeof document === 'undefined') return null;

        var $ = function (id) { return document.getElementById(id); };
        var memoriaEjemplo = null;
        var ejemploSembradoPara = '';

        var ui = {
            filtroCobranzas: 'todas',
            filtroPagos: 'pendientes',
            filtroConciliacion: 'pendientes',
            seleccionPagos: {},
            movSeleccionadoId: null,
            cobroDocActivo: null,
            provDocActivo: null
        };

        function claveEmpresa() {
            var est = app.getEstado();
            if (!est) return 'unica';
            if (app.esEjemplo()) return 'ejemplo';
            return est.empresaId || ((est.empresa && est.empresa.rut) ? est.empresa.rut.replace(/\D/g, '') : 'unica');
        }

        function esqueletoEmpresa() {
            return {
                estudio: { nombreEstudio: '', contadorNombre: '', correo: '', telefono: '' },
                cuentaCobro: { banco: '', tipoCuenta: 'corriente', numeroCuenta: '', correo: '', enlacePago: '' },
                regimen: '14D3',
                proveedoresBanco: {},
                periodos: {}
            };
        }

        // ---------------------------------------------------------------------
        // Dónde viven los datos. Con sesión y empresa guardada, en la cuenta (tabla `finanzas`):
        // se cargan una vez a memoria y cada cambio se manda por fila (un mes o 'base').
        // Solo si el servidor dice `disponible: false` (tabla sin crear) se sigue con el navegador.
        // ---------------------------------------------------------------------
        var remoto = { modo: 'inactivo', empresaId: null, estudioId: null, emp: null, desde: null, cubiertos: {}, pidiendo: {}, cola: null, generacion: 0, avisoGuardado: false, fallosCarga: 0, avisoCarga: false, reintentaCarga: false, subiendo: false };
        var colas = [];

        function leerLocal() {
            try {
                var raw = window.localStorage.getItem(K_FINANZAS);
                var parsed = raw ? JSON.parse(raw) : {};
                return (parsed && typeof parsed === 'object') ? parsed : {};
            } catch (e) {
                return {};
            }
        }

        function enCuenta() {
            var est = app.getEstado();
            return !!(app.api && est && est.empresaId && !app.esEjemplo());
        }
        function usaServidor() {
            var est = app.getEstado();
            return enCuenta() && remoto.empresaId === est.empresaId && remoto.modo === 'listo';
        }
        function usaNavegador() {
            if (app.esEjemplo()) return false;
            if (!enCuenta()) return true;
            return remoto.empresaId === app.getEstado().empresaId && remoto.modo === 'local';
        }
        function asegurarCarga() {
            var est = app.getEstado();
            if (enCuenta() && remoto.empresaId !== est.empresaId) cargar();
        }

        function leerAlmacenRaiz() {
            if (app.esEjemplo()) {
                asegurarSemillaEjemplo();
                return { ejemplo: memoriaEjemplo };
            }
            if (usaServidor()) {
                var r = {};
                r[claveEmpresa()] = remoto.emp;
                return r;
            }
            if (usaNavegador()) return leerLocal();
            asegurarCarga();
            return {};   // cargando: esqueletos en blanco que no se guardan
        }

        function guardarAlmacenRaiz(raiz) {
            if (app.esEjemplo()) {
                memoriaEjemplo = raiz.ejemplo;
                return;
            }
            if (!usaNavegador()) return;
            try { window.localStorage.setItem(K_FINANZAS, JSON.stringify(raiz)); } catch (e) { /* sin espacio */ }
        }

        function nombreFila(p) { return p === 'base' ? 'los datos del contador y la cuenta de cobro' : app.nombrePeriodo(p); }

        // Las peticiones llevan la empresa y el estudio con que se cargaron: un guardado que sale
        // después de cambiar de empresa no puede caer en la otra.
        function pedir(o, empresaId, estudioId) {
            return app.api('finanzas', Object.assign({ empresaId: empresaId, estudioId: estudioId == null ? null : estudioId }, o));
        }

        function cubierto(p) {
            return remoto.desde === null || p >= remoto.desde || !!remoto.cubiertos[p];
        }

        function aplicarFila(f) {
            if (f.periodo === 'base') {
                CAMPOS_BASE.forEach(function (k) { if (f.datos && f.datos[k] !== undefined) remoto.emp[k] = f.datos[k]; });
                if (!remoto.emp.proveedoresBanco || typeof remoto.emp.proveedoresBanco !== 'object') remoto.emp.proveedoresBanco = {};
            } else {
                remoto.emp.periodos[f.periodo] = f.datos || {};
            }
            remoto.cola.fijarRevision(f.periodo, f.revision);
        }

        function cargar(forzar) {
            var est = app.getEstado();
            if (!enCuenta()) return Promise.resolve();
            if (!forzar && remoto.empresaId === est.empresaId && remoto.modo !== 'error') return Promise.resolve();
            var gen = ++remoto.generacion;
            var empresaId = est.empresaId;
            if (remoto.empresaId !== empresaId) { remoto.fallosCarga = 0; remoto.avisoCarga = false; }
            var estudioId = app.getEstudioId ? app.getEstudioId() : null;
            remoto.modo = 'cargando'; remoto.empresaId = empresaId; remoto.estudioId = estudioId;
            remoto.emp = null; remoto.cola = null; remoto.desde = null; remoto.cubiertos = {}; remoto.pidiendo = {};
            return pedir({}, empresaId, estudioId).then(function (r) {
                if (gen !== remoto.generacion) return;
                if (!r.ok) {
                    if (app.sinSesion && app.sinSesion(r)) return;
                    remoto.modo = 'error';
                    remoto.reintentaCarga = r.estado === 0 || r.estado >= 500 || r.estado === 429;
                    remoto.fallosCarga++;
                    avisarErrorCarga();
                    if (remoto.reintentaCarga) {
                        var ms = [10000, 30000, 60000, 120000][Math.min(remoto.fallosCarga - 1, 3)];
                        setTimeout(function () { if (gen === remoto.generacion && remoto.modo === 'error') cargar(true); }, ms);
                    }
                    return;
                }
                remoto.fallosCarga = 0;
                if (remoto.avisoCarga) { remoto.avisoCarga = false; app.avisoGlobal('', ''); }
                if (r.datos.disponible === false) {
                    remoto.modo = 'local';
                    if (app.alCargarFinanzas) app.alCargarFinanzas(); else redibujarVistaActiva();
                    return;
                }
                remoto.emp = esqueletoEmpresa();
                remoto.desde = r.datos.desde || null;
                remoto.cola = crearColaGuardado({
                    enviar: function (fila) { return pedir({ metodo: 'PUT', cuerpo: fila }, empresaId, estudioId); },
                    alCambiar: function (p, e) { alCambiarFila(gen, empresaId, p, e); }
                });
                colas.push(remoto.cola);
                (r.datos.filas || []).forEach(aplicarFila);
                remoto.modo = 'listo';
                if (app.alCargarFinanzas) app.alCargarFinanzas(); else redibujarVistaActiva();
                return subirCopiaDelNavegador(gen);
            });
        }

        // Un mes fuera de los 24 que se cargan al entrar: se trae con sus 5 anteriores (el gráfico usa 6)
        function pedirMeses(p) {
            if (!usaServidor() || cubierto(p) || remoto.pidiendo[p]) return;
            var gen = remoto.generacion, desde = mesesAtrasDe(p, 5);
            remoto.pidiendo[p] = true;
            pedir({ query: { desde: desde, hasta: p } }, remoto.empresaId, remoto.estudioId).then(function (r) {
                if (gen !== remoto.generacion) return;
                delete remoto.pidiendo[p];
                if (!r.ok) {
                    if (app.sinSesion && app.sinSesion(r)) return;
                    app.avisoGlobal('error', 'No pudimos cargar ' + app.nombrePeriodo(p) + ' desde tu cuenta. Intenta de nuevo en un momento.');
                    return;
                }
                (r.datos.filas || []).forEach(function (f) {
                    if (f.periodo === 'base') return;
                    var e = remoto.cola.estado(f.periodo);
                    if (e.sucio || e.enVuelo) return;
                    aplicarFila(f);
                });
                for (var m = desde; m <= p; m = mesSiguienteDe(m)) remoto.cubiertos[m] = true;
                redibujarVistaActiva();
            });
        }

        // Vuelve a leer una fila de la cuenta y descarta lo que no se pudo guardar (conflicto o rol)
        function recargarFila(p) {
            var gen = remoto.generacion, q = p === 'base' ? app.getPeriodo() : p;
            return pedir({ query: { desde: q, hasta: q } }, remoto.empresaId, remoto.estudioId).then(function (r) {
                if (gen !== remoto.generacion || !r.ok) return;
                var f = (r.datos.filas || []).filter(function (x) { return x.periodo === p; })[0];
                remoto.cola.reiniciar(p, f ? f.revision : 0);
                if (f) aplicarFila(f);
                else if (p === 'base') { var b = esqueletoEmpresa(); CAMPOS_BASE.forEach(function (k) { remoto.emp[k] = b[k]; }); }
                else delete remoto.emp.periodos[p];
                redibujarVistaActiva();
            });
        }

        function alCambiarFila(gen, empresaId, p, e) {
            if (gen !== remoto.generacion) return;   // otra empresa: su cola sigue guardando sola
            if (e.bloqueo) {
                var b = e.bloqueo;
                if (b.estado === 401) { if (app.sinSesion) app.sinSesion({ estado: 401 }); return; }
                remoto.avisoGuardado = false;   // este aviso se queda hasta cambiar de pantalla
                if (b.codigo === 'conflicto') {
                    app.avisoGlobal('error', 'Alguien más (u otra pestaña) cambió ' + nombreFila(p) + ' al mismo tiempo. Cargamos la versión guardada en tu cuenta: revisa y vuelve a hacer tu último cambio.');
                    recargarFila(p);
                } else if (b.codigo === 'sin_permiso') {
                    app.avisoGlobal('error', 'Tu rol en este estudio no permite cambiar las finanzas de esta empresa. Volvimos a la versión guardada.');
                    recargarFila(p);
                } else {
                    app.avisoGlobal('error', (b.error || 'No pudimos guardar ' + nombreFila(p) + '.') + ' Este cambio no quedó guardado en tu cuenta.');
                }
                return;
            }
            if (e.error && !e.enVuelo) {
                remoto.avisoGuardado = true;    // se borra solo cuando todo quede guardado
                app.avisoGlobal('error', 'No pudimos guardar ' + nombreFila(p) + ' en tu cuenta. Reintentamos solos en unos segundos; no cierres esta pestaña.');
                return;
            }
            if (!e.error && !e.sucio && !e.enVuelo && remoto.avisoGuardado && !remoto.cola.pendientes().length) {
                remoto.avisoGuardado = false;
                app.avisoGlobal('', '');
            }
        }

        var VISTAS_FINANZAS = ['flujo-caja', 'cobranzas', 'pagos', 'conciliacion', 'mi-contador'];
        // El error de carga se muestra solo donde se ven las finanzas (o al intentar un cambio), no en todo el Asistente
        function avisarErrorCarga() {
            if (remoto.modo !== 'error' || VISTAS_FINANZAS.indexOf(app.getVistaActual()) < 0) return;
            remoto.avisoCarga = true;
            app.avisoGlobal('error', remoto.reintentaCarga
                ? 'No pudimos cargar las finanzas de tu cuenta. Volvemos a intentar solos; mientras tanto no se guardan cambios en ellas.'
                : 'No pudimos cargar las finanzas de tu cuenta. Recarga la página para intentar de nuevo.');
        }

        // Mientras se cargan no se sabe si el mes está cerrado: lo laboral espera unos instantes.
        // Si la carga falla no se traba: las liquidaciones no pueden depender de que carguen las finanzas.
        function cierrePendiente() {
            if (!enCuenta()) return false;
            if (remoto.empresaId !== app.getEstado().empresaId) { asegurarCarga(); return true; }
            return remoto.modo === 'cargando';
        }

        function soloLectura() {
            var est = app.getEstado();
            return !!(est && est.cuenta && est.cuenta.rol === 'lectura');
        }

        // ¿Se puede cambiar este mes ahora? Si no, avisa por qué
        function puedeCambiar(periodo) {
            if (app.esEjemplo() || usaNavegador()) return true;
            if (soloLectura()) { app.avisoGlobal('info', 'Tu rol en este estudio es de solo lectura: puedes ver las finanzas, pero no cambiarlas.'); return false; }
            if (!usaServidor()) {
                asegurarCarga();
                app.avisoGlobal(remoto.modo === 'error' ? 'error' : 'info', remoto.modo === 'error'
                    ? 'No pudimos cargar las finanzas de tu cuenta, así que el cambio no se hizo. ' + (remoto.reintentaCarga ? 'Volvemos a intentar solos en unos segundos.' : 'Recarga la página para intentar de nuevo.')
                    : 'Estamos cargando las finanzas de tu cuenta. Intenta de nuevo en un momento.');
                return false;
            }
            if (remoto.subiendo) {
                app.avisoGlobal('info', 'Estamos subiendo a tu cuenta las finanzas que tenía este navegador. Intenta de nuevo en un momento.');
                return false;
            }
            if (!cubierto(periodo)) {
                pedirMeses(periodo);
                app.avisoGlobal('info', 'Estamos cargando ' + app.nombrePeriodo(periodo) + ' desde tu cuenta. Intenta de nuevo en un momento.');
                return false;
            }
            if (remoto.cola.bloqueada(periodo) || remoto.cola.bloqueada('base')) {
                app.avisoGlobal('error', 'Hay un cambio de ' + nombreFila(remoto.cola.bloqueada('base') ? 'base' : periodo) + ' que no quedó guardado en tu cuenta. Recarga la página para seguir con la versión guardada.');
                return false;
            }
            return true;
        }

        // Al cerrar o esconder la pestaña: se manda lo pendiente y se avisa si queda algo sin guardar
        if (typeof window !== 'undefined' && window.addEventListener) {
            window.addEventListener('beforeunload', function (ev) {
                var hay = colas.some(function (c) { return c.pendientes().length > 0; });
                if (hay) { ev.preventDefault(); ev.returnValue = ''; }
            });
            document.addEventListener('visibilitychange', function () {
                if (document.visibilityState === 'hidden') colas.forEach(function (c) { c.vaciar(); });
            });
        }

        // ---------------------------------------------------------------------
        // Subida única: lo que este navegador guardó antes de que las finanzas vivieran en la cuenta.
        // La copia local se borra solo cuando la cuenta devuelve lo mismo; si no, queda intacta.
        // ---------------------------------------------------------------------
        function empConDatos(emp) {
            if (!emp) return false;
            if (baseConDatos(emp)) return true;
            var pers = emp.periodos || {};
            return Object.keys(pers).some(function (k) { return periodoConDatos(pers[k]); });
        }

        function leerMigradas() {
            try { var m = JSON.parse(window.localStorage.getItem(K_FINANZAS_MIGRADAS) || '{}'); return (m && typeof m === 'object') ? m : {}; } catch (e) { return {}; }
        }

        // La copia del navegador de esta empresa que todavía no se sube: { clave, emp } o null
        function copiaLocalPendiente() {
            var est = app.getEstado();
            if (!est || !est.empresaId || app.esEjemplo()) return null;
            var raiz = leerLocal(), migradas = leerMigradas();
            var claves = [est.empresaId];
            if (est.empresa && est.empresa.rut) claves.push(String(est.empresa.rut).replace(/\D/g, ''));
            if ((est.empresas || []).length <= 1) claves.push('unica');   // anterior a registrar la empresa: se pregunta
            for (var i = 0; i < claves.length; i++) {
                var k = claves[i];
                if (k && raiz[k] && !migradas[est.empresaId + ':' + k] && empConDatos(raiz[k])) return { clave: k, emp: raiz[k] };
            }
            return null;
        }

        function cerrarCopiaLocal(clave, borrar) {
            var est = app.getEstado();
            try {
                if (borrar) {
                    var raiz = leerLocal();
                    delete raiz[clave];
                    if (Object.keys(raiz).length) window.localStorage.setItem(K_FINANZAS, JSON.stringify(raiz));
                    else window.localStorage.removeItem(K_FINANZAS);
                } else {
                    var m = leerMigradas();
                    m[est.empresaId + ':' + clave] = app.hoyIso();
                    window.localStorage.setItem(K_FINANZAS_MIGRADAS, JSON.stringify(m));
                }
            } catch (e) { /* sin almacenamiento */ }
        }

        function subirCopiaDelNavegador(gen) {
            if (soloLectura()) return Promise.resolve();
            var copia = copiaLocalPendiente();
            if (!copia) return Promise.resolve();
            var est = app.getEstado(), empresaId = remoto.empresaId, estudioId = remoto.estudioId;
            var todo = { query: { desde: '', hasta: '' } };   // sin límites: también los meses de hace más de 24
            var vigente = function () { return gen === remoto.generacion; };
            remoto.subiendo = true;
            var terminar = function () { remoto.subiendo = false; };
            return pedir(todo, empresaId, estudioId).then(function (r) {
                if (!vigente() || !r.ok) return;
                var d = decidirSubida(copia.emp, r.datos.filas);
                if (!d.subir.length && !d.conflictos.length) { cerrarCopiaLocal(copia.clave, true); return; }
                var razon = (est.empresa && est.empresa.razonSocial) || 'tu empresa';
                var paso = copia.clave === 'unica'
                    ? app.confirmar('¿Subimos las finanzas de este navegador?', 'Este navegador tiene finanzas anotadas antes de registrar la empresa. ¿Las subimos a ' + razon + '? Las verá todo el equipo con acceso a la empresa.', 'Subirlas')
                    : Promise.resolve(true);
                return paso.then(function (si) {
                    if (!vigente()) return;
                    if (!si) { cerrarCopiaLocal(copia.clave, false); return; }
                    var lista = d.conflictos.map(function (c) { return nombreFila(c.periodo); }).join(', ');
                    var pregunta = d.conflictos.length
                        ? app.confirmar('Tus finanzas están en dos lugares', 'Este navegador tiene datos distintos a los de tu cuenta en: ' + lista + '. ¿Reemplazamos los de la cuenta con los de este navegador? Si cancelas, se mantienen los de la cuenta y la copia de este navegador queda guardada aquí, sin usarse.', 'Usar los de este navegador')
                        : Promise.resolve(false);
                    return pregunta.then(function (reemplazar) {
                        if (!vigente()) return;
                        var envio = d.subir.concat(reemplazar ? d.conflictos : []);
                        var fallos = [], detenido = null;
                        var cadena = envio.reduce(function (pr, item) {
                            return pr.then(function () {
                                if (detenido || !vigente()) return;
                                return pedir({ metodo: 'PUT', cuerpo: { periodo: item.periodo, revision: item.revision, datos: item.datos } }, empresaId, estudioId).then(function (rp) {
                                    if (rp.ok) return;
                                    if (rp.estado === 401 || rp.estado === 403 || rp.estado === 429 || rp.estado === 0 || rp.estado >= 500) detenido = rp;
                                    else fallos.push({ periodo: item.periodo, error: (rp.datos && rp.datos.error) || '' });
                                });
                            });
                        }, Promise.resolve());
                        return cadena.then(function () {
                            if (!vigente()) return;
                            if (detenido && detenido.estado === 401) { if (app.sinSesion) app.sinSesion(detenido); return; }
                            // Se lee de vuelta: lo que la cuenta tiene pasa a memoria y se compara con lo enviado
                            return pedir(todo, empresaId, estudioId).then(function (r2) {
                                if (!vigente() || !r2.ok) return;
                                var porPeriodo = {};
                                (r2.datos.filas || []).forEach(function (f) { porPeriodo[f.periodo] = f; });
                                envio.forEach(function (item) {
                                    var f = porPeriodo[item.periodo];
                                    if (f && (item.periodo === 'base' || cubierto(item.periodo))) aplicarFila(f);
                                });
                                var coinciden = envio.every(function (item) { var f = porPeriodo[item.periodo]; return f && jsonEstable(f.datos) === jsonEstable(item.datos); });
                                if (coinciden && !fallos.length && !detenido) {
                                    // Todo quedó en la cuenta: la copia se borra; si el usuario se quedó con la de la cuenta, se guarda sin usarse
                                    cerrarCopiaLocal(copia.clave, !d.conflictos.length || reemplazar);
                                } else {
                                    var malos = fallos.map(function (x) { return nombreFila(x.periodo) + (x.error ? ' (' + x.error + ')' : ''); });
                                    app.avisoGlobal('error', detenido
                                        ? (detenido.estado === 403 ? 'Tu rol no permite subir las finanzas de este navegador a la cuenta. Siguen guardadas aquí.' : 'No pudimos terminar de subir las finanzas de este navegador. Siguen guardadas aquí y lo intentamos de nuevo la próxima vez que entres.')
                                        : 'No pudimos subir a tu cuenta: ' + (malos.join('; ') || 'algunos meses') + '. Siguen guardados en este navegador.');
                                }
                                if (app.alCargarFinanzas) app.alCargarFinanzas(); else redibujarVistaActiva();
                            });
                        });
                    });
                });
            }).then(terminar, function (e) { terminar(); throw e; });
        }

        function asegurarSemillaEjemplo() {
            if (memoriaEjemplo) return;
            var p = app.getPeriodo() || '2026-10';
            var pa = app.mesAnteriorDe(p);
            memoriaEjemplo = semillaEjemploFinanzas(
                p,
                pa,
                app.hoyIso(),
                app.resumenLaboralMes(p),
                app.resumenLaboralMes(pa)
            );
            ejemploSembradoPara = p + '::' + pa;
        }

        function limpiarEjemplo() {
            // También se olvida lo cargado de la cuenta (al salir, al eliminarla o al entrar y salir del ejemplo)
            remoto.generacion++;
            remoto.modo = 'inactivo'; remoto.empresaId = null; remoto.emp = null; remoto.cola = null; remoto.subiendo = false;
            memoriaEjemplo = null;
            ejemploSembradoPara = '';
            ui.seleccionPagos = {};
            ui.movSeleccionadoId = null;
        }

        function datosEmpresaFinanzas() {
            var raiz = leerAlmacenRaiz();
            var k = claveEmpresa();
            if (!raiz[k]) raiz[k] = esqueletoEmpresa();
            return { raiz: raiz, emp: raiz[k], k: k };
        }

        function datosPeriodoActual(periodo) {
            periodo = periodo || app.getPeriodo();
            var d = datosEmpresaFinanzas();
            if (usaServidor() && !cubierto(periodo)) pedirMeses(periodo);
            if (!d.emp.periodos) d.emp.periodos = {};
            if (!d.emp.periodos[periodo]) {
                d.emp.periodos[periodo] = {
                    saldoInicialManual: 0,
                    ultimoSaldoCartola: null,
                    fechaCartola: '',
                    cobranzas: [],
                    pagos: [],
                    movimientos: [],
                    obligacionesConciliadas: { sueldos: false, previred: false, f29: false },
                    puenteLocal: {
                        regimen: d.emp.regimen || '14D3',
                        cerradoTributario: false,
                        fechaCierre: '',
                        estudio: d.emp.estudio || {},
                        f29Resumen: { ivaDebito: 0, ivaCredito: 0, iusc48: 0, retencion151: 0, ppm: 0, totalPagar91: 0 },
                        solicitudesReapertura: []
                    }
                };
            }
            return { raiz: d.raiz, emp: d.emp, per: d.emp.periodos[periodo], periodo: periodo };
        }

        // Todo cambio pasa por aquí. En la cuenta se manda solo la fila que cambió (el mes o 'base'):
        // los esqueletos que se arman al mirar un mes no se suben.
        function mutarPeriodoActual(fn) {
            return mutarPeriodo(app.getPeriodo(), fn);
        }

        // Lo mismo para un mes dado (no necesariamente el que está abierto): lo usa la lectura del SII,
        // que puede terminar cuando el usuario ya pasó a otro mes
        function mutarPeriodo(periodo, fn) {
            if (!puedeCambiar(periodo)) return null;
            var ctx = datosPeriodoActual(periodo);
            if (usaServidor()) {
                var antesPer = jsonEstable(ctx.per), antesBase = jsonEstable(baseDeEmpresa(ctx.emp));
                fn(ctx.per, ctx.emp);
                if (jsonEstable(ctx.per) !== antesPer) remoto.cola.encolar(periodo, ctx.per);
                var base = baseDeEmpresa(ctx.emp);
                if (jsonEstable(base) !== antesBase) remoto.cola.encolar('base', base);
            } else {
                fn(ctx.per, ctx.emp);
                guardarAlmacenRaiz(ctx.raiz);
            }
            actualizarInsigniasYBanner();
            return ctx;
        }

        // ---------------------------------------------------------------------
        // «Traer del SII»: facturas de venta y compra del mes desde el Registro de Compras y Ventas, vía la
        // conexión con el SII (rutas /api/pyme/sii-*). Solo agrega lo que no está; nunca toca lo ya marcado.
        // ---------------------------------------------------------------------
        var siiEnCurso = false;
        var siiEstado = null;          // última noticia de la lectura automática, para la tarjeta del resumen: { tipo, texto }
        var autoIntentado = {};        // empresa:mes ya intentados en esta pestaña (la automática no reintenta sola)

        function siiDisponible() {
            return enCuenta() && !app.esEjemplo() && !soloLectura() && !!(app.tienePase && app.tienePase()) &&
                !!(root.CLSuiteSii && root.CLSii && SiiRcv());
        }

        function botonesSii() {
            var mostrar = siiDisponible(), cerrado = mostrar && estaCerrado(app.getPeriodo());
            ['cob-btn-sii', 'pag-btn-sii', 'fc-btn-sii'].forEach(function (id) {
                var b = $(id);
                if (!b) return;
                b.hidden = !mostrar;
                b.disabled = siiEnCurso || cerrado;
                b.title = cerrado ? 'El mes está cerrado.' : '';
                b.setAttribute('aria-busy', siiEnCurso ? 'true' : 'false');
            });
        }

        function textoEstadoSii(t) {
            return String(t || '').replace('en el Gateway SII', 'en tu conexión con el SII').replace('el RCV guardado', 'las facturas ya leídas del SII');
        }

        // Con la lectura automática las noticias van a la tarjeta del resumen, no arriba de la pantalla
        function noticiaSii(c, tipo, texto) {
            if (c && c.auto) {
                siiEstado = texto ? { tipo: tipo, texto: texto, periodo: c.periodo } : null;
                if (app.getVistaActual() === 'flujo-caja') renderResumenSii(app.getPeriodo());
            } else app.avisoGlobal(tipo, texto);
        }

        // opts.auto: lectura automática al entrar (opción activada por el usuario)
        function traerDelSii(opts) {
            var auto = !!(opts && opts.auto);
            if (siiEnCurso || !siiDisponible()) return;
            var est = app.getEstado(), periodo = app.getPeriodo(), R = SiiRcv();
            if (estaCerrado(periodo)) { if (!auto) app.avisoGlobal('info', app.nombrePeriodo(periodo) + ' está cerrado: no se agregan facturas.'); return; }
            if (!puedeCambiar(periodo)) return;
            var rut = est.empresa && est.empresa.rut;
            if (!rut) { if (!auto) app.avisoGlobal('info', 'Completa el RUT de la empresa para traer sus facturas del SII.'); return; }
            var per = datosPeriodoActual(periodo).per;
            var c = Object.assign({ empresaId: est.empresaId, periodo: periodo, auto: auto }, R.opcionesLectura(est.cuenta && est.cuenta.rol, per.siiRcv));
            siiEnCurso = true;
            botonesSii();
            noticiaSii(c, 'info', auto ? 'Actualizando ventas y compras desde el SII…' : 'Buscando tu empresa en tu conexión con el SII…');
            var traer;
            try {
                traer = root.CLSuiteSii.traerRcv({
                    call: R.crearCall(app.api, { empresaId: est.empresaId, estudioId: app.getEstudioId ? app.getEstudioId() : null }),
                    rut: rut,
                    period: periodo,
                    permitirSync: c.forzar,
                    forzarSync: c.forzar,
                    onEstado: function (t) { if (siiEnCurso) noticiaSii(c, 'info', textoEstadoSii(t)); }
                });
            } catch (e) { traer = Promise.reject(e); }
            Promise.resolve(traer).then(function (res) {
                siiEnCurso = false;
                aplicarRcvDelSii(res || {}, c);
            }, function () {
                siiEnCurso = false;
                noticiaSii(c, 'error', 'No pudimos leer el SII. Intenta de nuevo en unos minutos.');
            }).then(function () {
                botonesSii();
                if (app.getVistaActual() === 'flujo-caja') renderResumenSii(app.getPeriodo());
            });
        }

        // Lectura automática al abrir Flujo de caja, Cobranzas o Pagos: solo si el usuario la activó (fila 'base'),
        // para el mes actual (cada 6 h) o el que se declara (cada 24 h), una vez por pestaña y mes
        function quizasLeerAuto() {
            if (siiEnCurso || !siiDisponible() || !usaServidor() || remoto.subiendo || soloLectura()) return;
            var est = app.getEstado(), p = app.getPeriodo(), R = SiiRcv();
            var emp = datosEmpresaFinanzas().emp;
            if (!emp || !emp.siiAuto || !cubierto(p) || estaCerrado(p)) return;
            var k = est.empresaId + ':' + p;
            if (autoIntentado[k]) return;
            var hoy = app.hoyIso();
            var per = (emp.periodos || {})[p];
            if (!R.tocaLecturaAuto({ activa: true, rol: est.cuenta && est.cuenta.rol, periodo: p, hoy: hoy, mesAnterior: app.mesAnteriorDe(hoy.slice(0, 7)), leido: per && per.siiRcv && per.siiRcv.leido, intento: per && per.siiRcv && per.siiRcv.autoIntento })) return;
            if (remoto.cola && (remoto.cola.bloqueada(p) || remoto.cola.bloqueada('base'))) return;
            autoIntentado[k] = true;
            // La hora del intento queda en la cuenta antes de entrar al SII: si la lectura falla (clave mala, SII caído),
            // la próxima carga de página no vuelve a intentar hasta que pase el mismo plazo
            var ok = mutarPeriodo(p, function (perM) { perM.siiRcv = Object.assign({}, perM.siiRcv || {}, { autoIntento: new Date().toISOString() }); });
            if (!ok) return;
            traerDelSii({ auto: true });
        }

        function notaUltimaLectura(c) {
            var min = SiiRcv().minutosDesde(c.ultima);
            return 'Consultamos el SII hace ' + (min === null ? 'poco' : (min === 0 ? 'menos de un minuto' : min + (min === 1 ? ' minuto' : ' minutos'))) + '; puedes volver a consultarlo pasados 10 minutos.';
        }

        function pausarAuto(c, texto) {
            mutarPeriodo(c.periodo, function (per, emp) { delete emp.siiAuto; });
            noticiaSii(c, 'error', texto);
        }

        function aplicarRcvDelSii(res, c) {
            var R = SiiRcv(), Sii = root.CLSii;
            var mes = app.nombrePeriodo(c.periodo);
            if (res.estado === 'no_conectada' || res.estado === 'sin_clave') {
                if (c.auto) { pausarAuto(c, 'Pausamos la actualización automática: falta la Clave Tributaria de la empresa. Guárdala en Primeros pasos y vuelve a activarla.'); return; }
                app.avisoGlobal('', '');
                app.confirmar('Falta tu clave del SII', 'Para traer tus facturas, primero guarda la Clave Tributaria de la empresa en Primeros pasos, con «Revisar con el SII».', 'Ir a Primeros pasos').then(function (ok) {
                    if (ok && app.navegar) app.navegar('primeros-pasos');
                });
                return;
            }
            if (res.estado === 'sin_conexion') { noticiaSii(c, 'error', 'No pudimos conectar. Revisa tu conexión e intenta de nuevo.'); return; }
            // Una lectura automática que el SII rechaza no se repite sola: varios ingresos fallidos pueden bloquear la clave en el SII
            if (res.estado === 'fallo' && c.auto) { pausarAuto(c, 'Pausamos la actualización automática porque el SII no entregó las facturas de ' + mes + (res.errorCode ? ' (' + res.errorCode + ')' : '') + '. Revisa tu clave en Primeros pasos y vuelve a activarla, o usa «Actualizar».'); return; }
            if (res.estado === 'fallo') { noticiaSii(c, 'error', 'El SII no entregó las facturas de ' + mes + (res.errorCode ? ' (' + res.errorCode + ')' : '') + '. Intenta de nuevo en unos minutos.'); return; }
            if (res.estado === 'error' || res.estado === 'datos_invalidos') {
                noticiaSii(c, 'error', res.status === 403 && /pase/i.test(res.mensaje || '') ? 'Traer las facturas del SII está disponible con el Pase Pyme.' : 'No pudimos leer el SII: ' + (res.mensaje || 'error desconocido') + '.');
                return;
            }
            if (res.estado === 'vacio') {
                noticiaSii(c, 'info', res.enCurso
                    ? 'El SII todavía está preparando las facturas de ' + mes + '. Intenta de nuevo en unos minutos.'
                    : c.forzar ? 'El SII no tiene facturas de ' + mes + ' para esta empresa.'
                        : c.sync ? 'El SII no tenía facturas de ' + mes + ' para esta empresa. ' + notaUltimaLectura(c)
                            : 'Todavía no hay facturas de ' + mes + ' leídas del SII. Pídele a quien administra la cuenta que use «Traer del SII».');
                return;
            }
            if (res.estado !== 'ok' && res.estado !== 'parcial' && res.estado !== 'sin_movimiento') { noticiaSii(c, 'error', 'No pudimos leer el SII. Intenta de nuevo en unos minutos.'); return; }
            if (app.getEstado().empresaId !== c.empresaId) {
                noticiaSii(c, 'info', 'Cambiaste de empresa mientras leíamos el SII, así que no agregamos nada. Vuelve a usar «Traer del SII».');
                return;
            }

            var resp = { rcv: res.rcv || {} };
            var normV = Sii.normalizarRcvDesdeGateway(resp, 'ventas'), normC = Sii.normalizarRcvDesdeGateway(resp, 'compras');
            var listaPendientes = Sii.normalizarPendientesDesdeGateway({ rcv: { documents: R.documentosPorAceptar((resp.rcv || {}).documents) } }, new Date());
            var pendientes = listaPendientes.length;
            var ctxAntes = datosPeriodoActual(c.periodo);
            var ventas = importarRcvACobranzas(normV.rows, { periodo: c.periodo, permitirVacio: true });
            var compras = importarRcvAPagos(normC.rows, { periodo: c.periodo, permitirVacio: true, cuentasProveedores: ctxAntes.emp.proveedoresBanco });
            var confV = R.ladoConfirmado(res, 'VENTA'), confC = R.ladoConfirmado(res, 'COMPRA');
            var out = { v: null, c: null, fuera: 0 };

            var hecho = mutarPeriodo(c.periodo, function (per) {
                if (per.puenteLocal && per.puenteLocal.cerradoTributario) return;
                // Solo lo nuevo, y solo lo que cabe en el mes (tope de la cuenta)
                function nuevos(lista, items) {
                    var copia = JSON.parse(JSON.stringify(lista));
                    return R.fusionar(copia, items).agregados;
                }
                var candV = ventas.ok ? nuevos(per.cobranzas, ventas.items) : [];
                var candC = compras.ok ? nuevos(per.pagos, compras.items) : [];
                var recorte = R.recortarPorTamano(candV.concat(candC), R.bytesDe(per));
                out.fuera = recorte.fuera;
                var caben = {}, sobran = {};
                recorte.items.forEach(function (x) { caben[R.llaveDoc(x)] = true; });
                candV.concat(candC).forEach(function (x) { if (!caben[R.llaveDoc(x)]) sobran[R.llaveDoc(x)] = true; });
                function queCabe(x) { return !sobran[R.llaveDoc(x)]; }
                out.v = R.fusionar(per.cobranzas, (ventas.items || []).filter(queCabe));
                out.c = R.fusionar(per.pagos, (compras.items || []).filter(queCabe));
                // IVA del mes: solo con el lado confirmado por el SII (nunca un 0 falso)
                if (per.puenteLocal && per.puenteLocal.f29Resumen) {
                    if (confV && ventas.ok) per.puenteLocal.f29Resumen.ivaDebito = ventas.resumen.ivaDebito;
                    if (confC && compras.ok) per.puenteLocal.f29Resumen.ivaCredito = compras.resumen.ivaCredito;
                }
                // Hora de la lectura y totales del mes (solo de los lados confirmados; el otro conserva lo anterior)
                var ahoraIso = new Date().toISOString();
                var sii = Object.assign({}, per.siiRcv || {});
                if (c.forzar && res.sincronizado && !res.enCurso) {
                    sii.leido = ahoraIso;
                    sii.vacios = ['VENTA', 'COMPRA'].filter(function (l) { return res.lados && res.lados[l] === 'vacio_confirmado'; });
                }
                var resu = Object.assign({}, sii.resumen || {});
                if (confV && ventas.ok) resu.ventas = Object.assign(R.resumirLado(ventas.resumen.raw.documentos), { iva: ventas.resumen.ivaDebito, leido: ahoraIso });
                if (confC && compras.ok) {
                    resu.compras = Object.assign(R.resumirLado(compras.resumen.raw.documentos), { iva: compras.resumen.ivaCredito, leido: ahoraIso });
                    resu.pendientesAcuse = pendientes;
                    // Facturas de proveedores por aceptar o reclamar en el SII: solo se avisan (nunca se acusan desde aquí)
                    sii.porAceptar = R.compactarPorAceptar(listaPendientes);
                    sii.porAceptarLeido = ahoraIso;
                }
                if (Object.keys(resu).length) sii.resumen = resu;
                if (Object.keys(sii).length) per.siiRcv = sii;
            });
            if (!hecho) return;
            if (hecho.per.puenteLocal && hecho.per.puenteLocal.cerradoTributario) { noticiaSii(c, 'info', mes + ' está cerrado: no se agregan facturas.'); return; }

            var nv = out.v ? out.v.agregados.length : 0, nc = out.c ? out.c.agregados.length : 0;
            var ya = (out.v ? out.v.yaEstaban : 0) + (out.c ? out.c.yaEstaban : 0);
            var partes = [];
            partes.push(mes.charAt(0).toUpperCase() + mes.slice(1) + ': ' + (nv || nc
                ? 'agregamos ' + nv + (nv === 1 ? ' factura de venta' : ' facturas de venta') + ' y ' + nc + (nc === 1 ? ' de compra' : ' de compra') + ' desde el SII'
                : 'no hay facturas nuevas en el SII') + (ya ? ' (' + ya + ' ya estaban)' : '') + '.');
            // Un lado que la última lectura confirmó vacío no «falta»: simplemente no tiene facturas
            var faltan = (res.faltan || []).filter(function (l) { return c.vaciosPrevios.indexOf(l) < 0; });
            if (faltan.length && c.sync) {
                partes.push((faltan.indexOf('COMPRA') >= 0 && faltan.indexOf('VENTA') >= 0 ? 'Las ventas y las compras' : faltan.indexOf('COMPRA') >= 0 ? 'Las compras' : 'Las ventas') +
                    (c.forzar ? ' no llegaron completas del SII; inténtalo de nuevo en unos minutos.' : ' todavía no están leídas del SII; vuelve a intentarlo pasados 10 minutos.'));
            } else if (res.enCurso) {
                partes.push('El SII todavía está respondiendo; puede haber más facturas en unos minutos.');
            }
            if (pendientes) partes.push(pendientes + (pendientes === 1 ? ' factura de proveedor está' : ' facturas de proveedores están') + ' por aceptar en el SII y se agregan cuando las aceptes.');
            var ncTot = { cantidad: ((ventas.resumen && ventas.resumen.notasCredito.cantidad) || 0) + ((compras.resumen && compras.resumen.notasCredito.cantidad) || 0) };
            if (ncTot.cantidad) partes.push('Hay ' + ncTot.cantidad + (ncTot.cantidad === 1 ? ' nota de crédito' : ' notas de crédito') + ' en el mes: revisa si anulan alguna factura, porque no se descuentan solas.');
            if (out.fuera) partes.push(out.fuera + (out.fuera === 1 ? ' factura antigua no cupo' : ' facturas antiguas no cupieron') + ' en el mes guardado en tu cuenta.');
            if (!c.sync) partes.push('Leímos lo que ya estaba guardado del SII: tu rol no permite pedir una lectura nueva.');
            else if (!c.forzar) partes.push(notaUltimaLectura(c));
            if (c.auto) {
                siiEstado = faltan.length ? { tipo: 'info', texto: partes.slice(1).join(' '), periodo: c.periodo } : null;
                if (nv || nc) app.avisoGlobal('ok', 'Actualizamos desde el SII: ' + nv + (nv === 1 ? ' factura de venta' : ' facturas de venta') + ' y ' + nc + (nc === 1 ? ' de compra' : ' de compra') + ' nuevas en ' + mes + '.');
            } else noticiaSii(c, faltan.length ? 'info' : 'ok', partes.join(' '));
            redibujarVistaActiva();
        }

        function leerSuiteLocalStorage() {
            try {
                var raw = window.localStorage.getItem(K_SUITE_CONTABLE);
                return raw ? JSON.parse(raw) : {};
            } catch (e) {
                return {};
            }
        }

        function puenteDePeriodo(periodo) {
            var est = app.getEstado();
            var ctx = datosPeriodoActual(periodo);
            var local = Object.assign({}, ctx.per.puenteLocal || {}, {
                estudio: ctx.emp.estudio || (ctx.per.puenteLocal && ctx.per.puenteLocal.estudio) || {},
                regimen: ctx.emp.regimen || (ctx.per.puenteLocal && ctx.per.puenteLocal.regimen) || '14D3'
            });
            var lab = app.resumenLaboralMes(periodo);
            if (local.f29Resumen) {
                if (!local.cerradoTributario) {
                    var ivaNeto = Math.max(0, entero(local.f29Resumen.ivaDebito) - entero(local.f29Resumen.ivaCredito));
                    var iusc = lab.impuesto || entero(local.f29Resumen.iusc48);
                    var ret = lab.retencion || entero(local.f29Resumen.retencion151);
                    var ppm = entero(local.f29Resumen.ppm);
                    local.f29Resumen = Object.assign({}, local.f29Resumen, {
                        iusc48: iusc,
                        retencion151: ret,
                        totalPagar91: ivaNeto + iusc + ret + ppm
                    });
                }
            }
            return resolverPuenteContable(est && est.empresa, periodo, leerSuiteLocalStorage(), local);
        }

        // ¿La empresa ya usa las herramientas de negocio? Lee sin crear ni guardar nada (el menú en modo Pyme las oculta si no).
        // Cuenta lo guardado en la cuenta y también la copia de este navegador que todavía no se sube.
        function tieneDatos() {
            var est = app.getEstado();
            if (!est || app.esEjemplo()) return false;
            if (est.usaFinanzas) return true;
            if (usaServidor() && empConDatos(remoto.emp)) return true;
            if (usaNavegador() ? empConDatos(leerLocal()[claveEmpresa()]) : !!copiaLocalPendiente()) return true;
            try { return estaCerrado(app.getPeriodo()); } catch (e) { return false; }
        }

        function estaCerrado(periodo) {
            if (!app.getEstado()) return false;
            return !!puenteDePeriodo(periodo || app.getPeriodo()).cerradoTributario;
        }

        function obligacionesDelMes(periodo) {
            periodo = periodo || app.getPeriodo();
            var ctx = datosPeriodoActual(periodo);
            var lab = app.resumenLaboralMes(periodo);
            var puente = puenteDePeriodo(periodo);
            var conc = ctx.per.obligacionesConciliadas || {};
            return {
                sueldosLiquidos: entero(lab.liquido),
                previred: entero(lab.previred),
                f29Total: entero(puente.f29Resumen && puente.f29Resumen.totalPagar91),
                f29Cerrado: puente.cerradoTributario,
                sueldosConciliados: !!conc.sueldos,
                previredConciliado: !!conc.previred,
                f29Conciliado: !!conc.f29
            };
        }

        function actualizarInsigniasYBanner() {
            if (!app.getEstado()) return;
            avisarErrorCarga();
            var p = app.getPeriodo();
            var ctx = datosPeriodoActual(p);
            var cxcPend = (ctx.per.cobranzas || []).filter(function (c) { return !c.pagada && !esCotizacion(c); }).length;
            var cxpPend = (ctx.per.pagos || []).filter(function (x) { return !x.pagada; }).length;
            var movSin = (ctx.per.movimientos || []).filter(function (m) { return !m.conciliadoCon; }).length;
            var puente = puenteDePeriodo(p);

            var elCxc = $('nav-cobranzas-pendientes');
            if (elCxc) elCxc.textContent = cxcPend > 0 ? String(cxcPend) : '';
            var elCxp = $('nav-pagos-pendientes');
            if (elCxp) elCxp.textContent = cxpPend > 0 ? String(cxpPend) : '';
            var elMov = $('nav-mov-sin-conciliar');
            if (elMov) elMov.textContent = movSin > 0 ? String(movSin) : '';
            var elChip = $('nav-chip-cierre');
            if (elChip) {
                elChip.textContent = puente.cerradoTributario ? 'Cerrado' : 'Abierto';
                elChip.className = 'app-nav-chip ' + (puente.cerradoTributario ? 'cerrado' : 'abierto');
            }

            var banner = $('pm-cierre-banner');
            if (banner) {
                banner.hidden = !puente.cerradoTributario;
                if (puente.cerradoTributario) {
                    $('pm-cierre-banner-txt').textContent =
                        'Período ' + app.nombrePeriodo(p) + ' cerrado tributariamente por contabilidad' +
                        (puente.fechaCierre ? ' el ' + puente.fechaCierre.split('-').reverse().join('-') : '') +
                        '. Las facturas, conciliaciones y liquidaciones de este mes están protegidas para cuadrar con el F29.';
                }
            }
        }

        // ---------------- 1. FLUJO DE CAJA ----------------
        function leerPeriodoSoloLectura(emp, periodo) {
            return (emp && emp.periodos && emp.periodos[periodo]) || null;
        }

        function renderRevisarHoy(p, ctx, puente) {
            var caja = $('fc-revisar-hoy');
            if (!caja) return;
            var hoy = app.hoyIso();
            var esContador = app.getPerfilDemo && app.getPerfilDemo() === 'contador';
            var items = [];

            var cobVencidas = (ctx.per.cobranzas || []).filter(function (c) {
                return !esCotizacion(c) && estadoVencimiento(c, hoy).codigo === 'vencida';
            });
            if (cobVencidas.length) {
                var totVenc = cobVencidas.reduce(function (s, c) { return s + entero(c.monto); }, 0);
                var prim = cobVencidas[0];
                items.push({
                    tono: 'riesgo',
                    titulo: cobVencidas.length === 1 ? '1 factura por cobrar vencida' : cobVencidas.length + ' facturas por cobrar vencidas',
                    detalle: prim.razonSocial + ' (Fact. ' + (prim.folio || 'S/N') + ') · ' + estadoVencimiento(prim, hoy).etiqueta,
                    monto: pesos(totVenc),
                    ruta: 'cobranzas',
                    cta: 'Cobrar ahora'
                });
            }

            var pagUrgentes = (ctx.per.pagos || []).filter(function (d) {
                var cod = estadoVencimiento(d, hoy).codigo;
                return cod === 'vencida' || cod === 'por_vencer';
            });
            if (pagUrgentes.length) {
                var totPag = pagUrgentes.reduce(function (s, d) { return s + entero(d.monto); }, 0);
                var pag0 = pagUrgentes[0];
                items.push({
                    tono: 'aviso',
                    titulo: pagUrgentes.length === 1 ? '1 pago a proveedor urgente' : pagUrgentes.length + ' pagos a proveedores urgentes',
                    detalle: pag0.razonSocial + ' · ' + estadoVencimiento(pag0, hoy).etiqueta,
                    monto: pesos(totPag),
                    ruta: 'pagos',
                    cta: 'Preparar nómina'
                });
            }

            var acuses = porAceptarDe(p);
            if (acuses.enPlazo.length) {
                var a0 = acuses.enPlazo[0];
                items.push({
                    tono: a0.diasRestantes <= 3 ? 'riesgo' : 'aviso',
                    titulo: acuses.enPlazo.length === 1 ? '1 factura de proveedor por aceptar en el SII' : acuses.enPlazo.length + ' facturas de proveedores por aceptar en el SII',
                    detalle: (a0.razonSocial || a0.rut) + ' · ' + textoPlazo(a0) + '; si no la reclamas, se entiende aceptada',
                    monto: pesos(acuses.total),
                    ruta: 'pagos',
                    cta: 'Revisar'
                });
            }

            var sinConc = (ctx.per.movimientos || []).filter(function (m) { return !m.conciliadoCon; });
            if (sinConc.length) {
                var totSin = sinConc.reduce(function (s, m) { return s + entero(m.monto); }, 0);
                items.push({
                    tono: 'aviso',
                    titulo: sinConc.length === 1 ? '1 movimiento de cartola sin conciliar' : sinConc.length + ' movimientos de cartola por conciliar',
                    detalle: esContador
                        ? 'Crúzalos en 1 clic antes de cuadrar el Libro de Caja y F29.'
                        : 'Asocia las transferencias de tu banco con tus facturas o sueldos.',
                    monto: pesos(totSin),
                    ruta: 'conciliacion',
                    cta: 'Conciliar 1 clic'
                });
            }

            var f29Total = entero(puente && puente.f29Resumen && puente.f29Resumen.totalPagar91);
            if (!puente.cerradoTributario && f29Total > 0) {
                items.push({
                    tono: 'ok',
                    titulo: esContador ? 'Borrador F29 del mes listo para revisión' : 'Tu contador prepara el cierre F29 del mes',
                    detalle: esContador
                        ? 'Revisa IVA Débito/Crédito, retención 15,25% y cierra el período.'
                        : 'Estimado F29 (cód. 91) con vencimiento día 20 · Revisa el respaldo.',
                    monto: pesos(f29Total),
                    ruta: 'mi-contador',
                    cta: esContador ? 'Revisar y cerrar' : 'Ver F29'
                });
            }

            var sub = esContador
                ? 'Prioridades contables del período (' + app.nombrePeriodo(p) + ')'
                : 'Acciones concretas para cuidar la caja hoy';

            var htmlHead = '<div class="panel-head"><h2 id="fc-revisar-titulo">Para revisar hoy</h2><span class="revisar-hoy-sub">' + esc(sub) + '</span></div>';
            if (!items.length) {
                caja.innerHTML = htmlHead + '<div class="revisar-hoy-vacio"><span class="material-icons" aria-hidden="true">check_circle</span><span>Todo al día en este período: sin facturas vencidas ni cartola pendiente por conciliar.</span></div>';
                return;
            }
            caja.innerHTML = htmlHead + '<div class="revisar-hoy-grid">' + items.map(function (it) {
                return '<a href="/app/' + esc(it.ruta) + '" data-ruta="' + esc(it.ruta) + '" class="revisar-item ' + esc(it.tono) + '">' +
                    '<div class="revisar-item-info"><strong>' + esc(it.titulo) + '</strong><span>' + esc(it.detalle) + '</span></div>' +
                    '<div class="revisar-item-der"><span class="revisar-item-monto">' + esc(it.monto) + '</span><span class="revisar-item-cta">' + esc(it.cta) + ' →</span></div>' +
                '</a>';
            }).join('') + '</div>';
        }

        function dibujarGraficoCaja6Meses(p) {
            var wrap = $('fc-svg-grafico');
            var resumenEl = $('fc-grafico-resumen');
            if (!wrap) return;
            var d = datosEmpresaFinanzas();
            var meses = [];
            var cur = p;
            for (var i = 0; i < 6; i++) {
                meses.unshift(cur);
                cur = mesAnterior(cur);
            }

            var serie = meses.map(function (pm) {
                var per = leerPeriodoSoloLectura(d.emp, pm);
                var lab = app.resumenLaboralMes(pm);
                var ob = per ? obligacionesDelMes(pm) : { sueldosLiquidos: 0, previred: 0, f29Total: 0 };
                var cxcSum = per ? (per.cobranzas || []).filter(function (c) { return !esCotizacion(c); }).reduce(function (s, c) { return s + entero(c.monto); }, 0) : 0;
                var cxpSum = per ? (per.pagos || []).reduce(function (s, pg) { return s + entero(pg.monto); }, 0) : 0;
                var histRem = per && per.remuneracionesHistoricas ? per.remuneracionesHistoricas : null;
                var sueldos = ob.sueldosLiquidos || (histRem ? entero(histRem.sueldos) : entero(lab && lab.liquido));
                var prev = ob.previred || (histRem ? entero(histRem.previred) : entero(lab && lab.previred));
                var f29 = ob.f29Total || (per && per.puenteLocal && per.puenteLocal.f29Resumen ? entero(per.puenteLocal.f29Resumen.totalPagar91) : 0);
                // Si el mes tiene pocos documentos cargados en RCV pero si abonos bancarios, usar el mayor para reflejar entradas reales
                var abonos = per ? (per.movimientos || []).filter(function (m) { return m.tipo === 'abono'; }).reduce(function (s, m) { return s + entero(m.monto); }, 0) : 0;
                var entradas = Math.max(cxcSum, abonos);
                var salidas = cxpSum + sueldos + prev + f29;
                return { periodo: pm, etiqueta: nombreCortoMes(pm), entradas: entradas, salidas: salidas };
            });

            var maxVal = serie.reduce(function (mx, s) { return Math.max(mx, s.entradas, s.salidas); }, 0);
            if (maxVal <= 0) maxVal = 1000000;
            // Redondear techo limpio hacia arriba (multiplos de 500k o 1M)
            var paso = maxVal >= 3000000 ? 1000000 : 500000;
            var techo = Math.ceil(maxVal / paso) * paso;

            var W = 640, H = 205, padL = 56, padR = 16, padT = 20, padB = 34;
            var chartW = W - padL - padR;
            var chartH = H - padT - padB;
            var groupW = chartW / serie.length;
            var barW = Math.min(22, Math.max(12, Math.floor(groupW * 0.28)));
            var gapBars = 5;

            var gridLines = [0, 0.5, 1].map(function (frac) {
                var y = Math.round((padT + chartH * (1 - frac)) * 10) / 10;
                var val = Math.round(techo * frac);
                return '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" stroke="#E3E8E5" stroke-width="1" />' +
                    '<text x="' + (padL - 8) + '" y="' + (y + 4) + '" text-anchor="end" fill="#4B5563" font-size="10.5" font-family="Geist Mono, monospace">' + esc(pesosCompacto(val)) + '</text>';
            }).join('');

            var barsSvg = serie.map(function (s, idx) {
                var cx = padL + groupW * idx + groupW / 2;
                var hEnt = Math.max(s.entradas > 0 ? 4 : 0, Math.round((s.entradas / techo) * chartH));
                var hSal = Math.max(s.salidas > 0 ? 4 : 0, Math.round((s.salidas / techo) * chartH));
                var yEnt = padT + chartH - hEnt;
                var ySal = padT + chartH - hSal;
                var xEnt = Math.round((cx - barW - gapBars / 2) * 10) / 10;
                var xSal = Math.round((cx + gapBars / 2) * 10) / 10;
                var esMesActual = s.periodo === p;
                var txtPeso = esMesActual ? '700' : '500';
                var txtColor = esMesActual ? '#00382E' : '#4B5563';
                return '<g>' +
                    '<rect x="' + xEnt + '" y="' + yEnt + '" width="' + barW + '" height="' + hEnt + '" rx="3" fill="' + (esMesActual ? '#00382E' : '#0F5E4F') + '"><title>Entradas ' + esc(s.etiqueta) + ': ' + esc(pesos(s.entradas)) + '</title></rect>' +
                    '<rect x="' + xSal + '" y="' + ySal + '" width="' + barW + '" height="' + hSal + '" rx="3" fill="#D99B00"><title>Salidas ' + esc(s.etiqueta) + ': ' + esc(pesos(s.salidas)) + '</title></rect>' +
                    (s.entradas > 0 ? '<text x="' + (xEnt + barW / 2) + '" y="' + Math.max(11, yEnt - 4) + '" text-anchor="middle" fill="#00382E" font-size="9.5" font-family="Geist Mono, monospace">' + esc(pesosCompacto(s.entradas)) + '</text>' : '') +
                    '<text x="' + Math.round(cx) + '" y="' + (H - 12) + '" text-anchor="middle" fill="' + txtColor + '" font-size="11" font-weight="' + txtPeso + '">' + esc(s.etiqueta) + '</text>' +
                '</g>';
            }).join('');

            wrap.innerHTML = '<svg class="fc-grafico-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-labelledby="fc-svg-title">' +
                '<title id="fc-svg-title">Evolución de entradas y salidas de caja en los últimos 6 meses</title>' +
                gridLines + barsSvg +
            '</svg>';

            if (resumenEl) {
                var conDatos = serie.filter(function (s) { return s.entradas > 0 || s.salidas > 0; });
                if (conDatos.length) {
                    var totEnt = conDatos.reduce(function (a, b) { return a + b.entradas; }, 0);
                    var totSal = conDatos.reduce(function (a, b) { return a + b.salidas; }, 0);
                    resumenEl.textContent = 'Acumulado en ' + conDatos.length + (conDatos.length === 1 ? ' mes con registros: ' : ' meses con registros: ') +
                        pesos(totEnt) + ' en entradas y ' + pesos(totSal) + ' en salidas totales (incluye proveedores, sueldos, Previred y F29).';
                } else {
                    resumenEl.textContent = 'Aún no hay movimientos registrados en estos 6 meses.';
                }
            }
        }

        // ---------------- Resumen del negocio desde el SII (totales guardados en la fila del mes) ----------------
        function fechaHoraCorta(iso) {
            var d = new Date(iso);
            if (!isFinite(d.getTime())) return '';
            try {
                var f = d.toLocaleDateString('es-CL', { timeZone: 'America/Santiago', day: 'numeric', month: 'long' });
                var h = d.toLocaleTimeString('es-CL', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hour12: false });
                return f + ' a las ' + h;
            } catch (e) { return iso.slice(8, 10) + '-' + iso.slice(5, 7); }
        }

        function fechaDiaMes(iso) {
            var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
            if (!m) return '';
            var meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
            return Number(m[3]) + ' de ' + meses[Number(m[2]) - 1];
        }

        // Facturas por aceptar del mes que se mira y del anterior (cada uno con su última lectura)
        function porAceptarDe(p) {
            var emp = datosEmpresaFinanzas().emp || {}, pers = emp.periodos || {};
            var R = SiiRcv();
            if (!R || !R.estadoPorAceptar) return { enPlazo: [], fueraPlazo: 0, total: 0, proximoLimite: '', leido: '', meses: [] };
            var listas = [], leidos = [], meses = [];
            [p, app.mesAnteriorDe(p)].forEach(function (k) {
                var sii = (pers[k] || {}).siiRcv;
                if (!sii || !Array.isArray(sii.porAceptar)) return;
                if (!R.estadoPorAceptar([sii.porAceptar], app.hoyIso()).enPlazo.length) return;
                listas.push(sii.porAceptar); meses.push(k);
                if (sii.porAceptarLeido) leidos.push(sii.porAceptarLeido);
            });
            var est = R.estadoPorAceptar(listas, app.hoyIso());
            est.leido = leidos.sort()[0] || '';   // la lectura más antigua de las que se juntaron
            est.meses = meses;                    // de qué meses salen (para decir dónde actualizar)
            return est;
        }

        function textoPlazo(d) {
            return d.diasRestantes === 0 ? 'vence hoy' : (d.diasRestantes === 1 ? 'vence mañana' : 'vence el ' + fechaDiaMes(d.limite));
        }

        function renderPorAceptar(p) {
            var box = $('pag-acuses');
            if (!box) return;
            var est = porAceptarDe(p);
            // Solo las que siguen en plazo según la última lectura; de las vencidas no sabemos si se reclamaron en sii.cl
            if (!est.enPlazo.length) { box.hidden = true; box.innerHTML = ''; return; }
            box.hidden = false;
            var n = est.enPlazo.length;
            var urgente = est.enPlazo[0].diasRestantes <= 3;
            var titulo = n === 1 ? '1 factura de proveedor por aceptar o reclamar en el SII' : n + ' facturas de proveedores por aceptar o reclamar en el SII';
            var sub = (n === 1 ? 'Vence' : 'La primera vence') + textoPlazo(est.enPlazo[0]).replace(/^vence/, '') + '. Una factura que no se reclama dentro de 8 días desde que el SII la recibió se entiende aceptada.';
            var dondeActualizar = est.meses.length && !(est.meses.length === 1 && est.meses[0] === p)
                ? 'usa «Traer del SII» en ' + est.meses.map(function (k) { return app.nombrePeriodo(k); }).join(' y ') + ' para actualizar'
                : 'usa «Traer del SII» para actualizar';
            var filas = est.enPlazo.map(function (d) {
                return '<li><span class="pag-acuse-nombre">' + esc(d.razonSocial || d.rut) + ' · Fact. ' + esc(d.folio || 'S/N') + '</span>' +
                    '<span class="pag-acuse-plazo' + (d.diasRestantes <= 3 ? ' riesgo' : '') + '">' + esc(textoPlazo(d)) + '</span>' +
                    '<strong class="mono">' + pesos(d.total) + '</strong></li>';
            }).join('');
            box.className = 'panel pag-acuses' + (urgente ? ' riesgo' : '');
            box.innerHTML = '<div class="pag-acuses-head"><span class="material-icons" aria-hidden="true">' + (urgente ? 'priority_high' : 'fact_check') + '</span><div>' +
                '<h2>' + titulo + '</h2><p>' + sub + '</p></div></div>' +
                ('<details class="pag-acuses-lista"><summary>Ver ' + (n === 1 ? 'la factura' : 'las ' + n + ' facturas') + ' (' + pesos(est.total) + ')</summary><ul>' + filas + '</ul></details>') +
                '<p class="texto-ayuda pag-acuses-pie">Se aceptan o reclaman en sii.cl, en el <a href="https://www4.sii.cl/consdcvinternetui/" target="_blank" rel="noopener">Registro de Compras y Ventas</a>; aquí solo te avisamos. ' +
                (est.leido ? 'Según la lectura del SII del ' + esc(fechaHoraCorta(est.leido)) + ': si ya ' + (n === 1 ? 'la aceptaste o reclamaste' : 'las aceptaste o reclamaste') + ', ' + dondeActualizar + '.' : '') + '</p>';
        }

        function renderResumenSii(p) {
            var box = $('fc-sii-resumen');
            if (!box) return;
            var disponible = siiDisponible();
            var emp = datosEmpresaFinanzas().emp || {};
            var per = (emp.periodos || {})[p] || {};
            var resu = (per.siiRcv && per.siiRcv.resumen) || null;
            if (!disponible && !resu) { box.hidden = true; box.innerHTML = ''; return; }
            box.hidden = false;
            var R = SiiRcv(), est = app.getEstado();
            var puedeLeer = disponible && R.puedeSincronizar(est && est.cuenta && est.cuenta.rol);
            var mes = app.nombrePeriodo(p);
            var head = '<div class="panel-head"><div><h2 id="fc-sii-titulo">Resumen del negocio</h2><p class="revisar-hoy-sub" style="margin:2px 0 0">Lo que facturaste y te facturaron en ' + esc(mes) + ', según el SII.</p></div>' +
                (disponible ? '<button type="button" class="btn btn-chico" id="fc-btn-sii"' + (siiEnCurso || estaCerrado(p) ? ' disabled' : '') + '><span class="material-icons" aria-hidden="true">sync</span>' + (resu ? 'Actualizar' : 'Traer del SII') + '</button>' : '') + '</div>';
            var aviso = (siiEstado && siiEstado.periodo === p) ? '<p class="fc-sii-estado ' + (siiEstado.tipo === 'error' ? 'riesgo' : '') + '" role="status">' + esc(siiEstado.texto) + '</p>' : '';
            var pie = '';
            if (puedeLeer) {
                pie = '<label class="fc-sii-auto"><input type="checkbox" id="fc-sii-auto"' + (emp.siiAuto ? ' checked' : '') + (soloLectura() ? ' disabled' : '') + '> ' +
                    'Actualizar solo al entrar (el mes en curso como máximo cada 6 horas y el anterior una vez al día). Cada lectura entra al SII con la clave que guardaste.</label>';
            }
            if (!resu || (!resu.ventas && !resu.compras)) {
                box.innerHTML = head + aviso + '<div class="revisar-hoy-vacio">' + (disponible
                    ? 'Trae tus ventas y compras del SII para ver cuánto vendiste, cuánto compraste y el IVA estimado de ' + esc(mes) + '.'
                    : 'Todavía no hay ventas ni compras leídas del SII para ' + esc(mes) + '.') + '</div>' + (pie ? '<div class="fc-sii-pie">' + pie + '</div>' : '');
                return;
            }
            var v = resu.ventas, c = resu.compras;
            var ant = ((emp.periodos || {})[app.mesAnteriorDe(p)] || {}).siiRcv;
            var vAnt = ant && ant.resumen && ant.resumen.ventas;
            var varV = v && vAnt && p !== app.hoyIso().slice(0, 7) ? R.variacion(v.total, vAnt.total) : null;   // el mes en curso va incompleto: no se compara
            // Cobrado en el mes: facturas marcadas pagadas o conciliadas con fecha de pago en este mes (de cualquier mes de emisión)
            var cobrado = 0;
            Object.keys(emp.periodos || {}).forEach(function (k) {
                ((emp.periodos[k] || {}).cobranzas || []).forEach(function (x) {
                    if (!esCotizacion(x) && x.pagada && String(x.fechaPago || '').slice(0, 7) === p) cobrado += entero(x.monto);
                });
            });
            function kpi(label, valor, meta, cls) {
                return '<div class="fin-kpi"><span class="fin-kpi-label">' + label + '</span><strong class="fin-kpi-val mono' + (cls ? ' ' + cls : '') + '">' + valor + '</strong><span class="fin-kpi-meta">' + meta + '</span></div>';
            }
            var sinV = '<span class="fc-sii-sin">Sin datos de ventas todavía</span>', sinC = '<span class="fc-sii-sin">Sin datos de compras todavía</span>';
            var metaV = v ? (v.facturas + (v.facturas === 1 ? ' factura' : ' facturas') + (v.boletas ? ' y boletas por ' + pesos(v.boletas) : '') +
                (varV !== null ? ' · ' + (varV >= 0 ? '+' : '') + varV + '% vs. mes anterior' : '') + (v.notasCredito && v.notasCredito.cantidad ? ' · descontadas ' + v.notasCredito.cantidad + ' notas de crédito' : '')) : '';
            var metaC = c ? (c.facturas + (c.facturas === 1 ? ' factura' : ' facturas') + ' de proveedores' + (resu.pendientesAcuse ? ' · ' + resu.pendientesAcuse + ' por aceptar en el SII, fuera de este total' : '')) : '';
            var ivaTxt = (v && c) ? pesos(Math.max(0, (v.iva || 0) - (c.iva || 0))) : '—';
            var ivaMeta = (v && c) ? ((v.iva || 0) - (c.iva || 0) < 0 ? 'Remanente de crédito a favor de ' + pesos((c.iva || 0) - (v.iva || 0)) + '. ' : '') + 'Débito menos crédito; el F29 lo confirma tu contador.' : 'Falta leer ' + (v ? 'las compras' : 'las ventas') + ' para estimarlo.';
            var kpis = '<div class="fin-kpis fin-kpis-4 fc-sii-kpis">' +
                kpi('Vendiste (con IVA)', v ? pesos(v.total) : sinV, metaV, v ? 'ok' : '') +
                kpi('Compraste (con IVA)', c ? pesos(c.total) : sinC, metaC) +
                kpi('IVA estimado del mes', ivaTxt, ivaMeta) +
                kpi('Te pagaron en el mes', pesos(cobrado), 'Lo facturado no es plata en el banco: esto es lo marcado como cobrado o conciliado con la cartola.') +
                '</div>';
            function lista(titulo, top, vacio) {
                if (!top || !top.length) return '<div class="fc-sii-top"><h3>' + titulo + '</h3><p class="texto-ayuda">' + vacio + '</p></div>';
                return '<div class="fc-sii-top"><h3>' + titulo + '</h3><ol>' + top.map(function (x) {
                    return '<li><span class="fc-sii-nombre">' + esc(x.nombre || x.rut) + '</span><strong class="mono">' + pesos(x.monto) + '</strong></li>';
                }).join('') + '</ol></div>';
            }
            var tops = '<div class="fc-sii-tops">' +
                lista('Principales clientes', v && v.top, v ? 'Sin facturas a clientes con RUT este mes.' : 'Sin datos de ventas todavía.') +
                lista('Principales proveedores', c && c.top, c ? 'Sin facturas de proveedores este mes.' : 'Sin datos de compras todavía.') +
                '</div>';
            var leido = [v && v.leido, c && c.leido].filter(Boolean).sort().pop();
            var nota = '<p class="texto-ayuda fc-sii-nota">' + (leido ? 'Leído del SII el ' + esc(fechaHoraCorta(leido)) + '. ' : '') +
                'Las compras aparecen a medida que tus proveedores emiten sus facturas. Montos según el Registro de Compras y Ventas; las boletas llegan como total del día.</p>';
            box.innerHTML = head + aviso + '<div class="panel-cuerpo">' + kpis + tops + nota + (pie ? '<div class="fc-sii-pie">' + pie + '</div>' : '') + '</div>';
        }

        function renderResumenProyectos(ctx) {
            var box = $('fc-proyectos-panel');
            if (!box) return;
            var lista = resumenPorProyecto(ctx.per.cobranzas, ctx.per.pagos);
            var maxMov = lista.reduce(function (mx, r) { return Math.max(mx, r.ingresos, r.gastos); }, 0) || 1;
            var head = '<div class="panel-head"><h2 id="fc-proy-titulo">Resultados por proyecto / centro de costo</h2><span class="revisar-hoy-sub">Ingresos y gastos agrupados por área</span></div>';
            if (!lista.length) {
                box.innerHTML = head + '<div class="revisar-hoy-vacio">Asigna un proyecto al registrar tus facturas para comparar la rentabilidad por línea de negocio.</div>';
                return;
            }
            box.innerHTML = head + '<div class="proy-grid">' + lista.map(function (r) {
                var pctIng = Math.max(4, Math.round((r.ingresos / maxMov) * 100));
                var clsM = r.margen < 0 ? 'riesgo' : 'ok';
                return '<div class="proy-card">' +
                    '<div class="proy-card-head"><strong>' + esc(r.proyecto) + '</strong><span class="proy-margen ' + clsM + '">' + pesos(r.margen) + '</span></div>' +
                    '<div class="proy-barra-bg" aria-hidden="true"><div class="proy-barra-fill" style="width:' + pctIng + '%"></div></div>' +
                    '<div class="proy-cifras"><span>Ingresos: <strong class="mono">' + pesos(r.ingresos) + '</strong></span><span>Gastos: <strong class="mono">' + pesos(r.gastos) + '</strong></span></div>' +
                    (r.porCobrar > 0 ? '<div class="proy-cifras"><span>Por cobrar: <span class="mono">' + pesos(r.porCobrar) + '</span></span><span>' + r.docs + ' doc(s).</span></div>' : '<div class="proy-cifras"><span>Sin cobros pendientes</span><span>' + r.docs + ' doc(s).</span></div>') +
                '</div>';
            }).join('') + '</div>';
        }

        function dibujarFlujoCaja() {
            actualizarInsigniasYBanner();
            quizasLeerAuto();
            var p = app.getPeriodo();
            var ctx = datosPeriodoActual(p);
            var puente = puenteDePeriodo(p);
            var esContador = app.getPerfilDemo && app.getPerfilDemo() === 'contador';
            var saldoBanco = ctx.per.ultimoSaldoCartola !== null && ctx.per.ultimoSaldoCartola !== undefined
                ? ctx.per.ultimoSaldoCartola
                : ctx.per.saldoInicialManual;
            var flujo = calcularFlujoCaja({
                periodo: p,
                saldoBancoHoy: saldoBanco,
                cobranzas: (ctx.per.cobranzas || []).filter(function (c) { return !esCotizacion(c); }),
                pagos: ctx.per.pagos,
                obligacionesMes: obligacionesDelMes(p)
            });

            $('fc-titulo').textContent = 'Flujo de caja de ' + app.nombrePeriodo(p);
            $('fc-sub').textContent = esContador
                ? 'Resumen de caja, conciliación bancaria, obligaciones previsionales y borrador F29 del período.'
                : 'Tu liquidez real y los próximos pagos laborales, previsionales y de proveedores en palabras simples.';

            renderRevisarHoy(p, ctx, puente);
            renderResumenSii(p);
            dibujarGraficoCaja6Meses(p);
            renderResumenProyectos(ctx);

            var notaBanco = ctx.per.fechaCartola
                ? 'Según cartola al ' + ctx.per.fechaCartola.split('-').reverse().join('-')
                : 'Saldo manual registrado';
            var holguraTxt = flujo.diasHolgura !== null
                ? 'Alcanza para ~' + flujo.diasHolgura + ' días de operación'
                : 'Sin compromisos pendientes este mes';
            var claseProy = flujo.proyeccionFinMes < 0 ? 'riesgo' : 'ok';

            $('fc-kpis').innerHTML =
                '<div class="fin-kpi"><span class="fin-kpi-label">Hoy en el banco</span><strong class="fin-kpi-val mono">' + pesos(flujo.saldoBancoHoy) + '</strong><span class="fin-kpi-meta">' + esc(notaBanco) + '</span></div>' +
                '<div class="fin-kpi"><span class="fin-kpi-label">Por entrar este mes</span><strong class="fin-kpi-val mono ok">' + pesos(flujo.porEntrarMes) + '</strong><span class="fin-kpi-meta">' + flujo.facturasPorCobrar + (flujo.facturasPorCobrar === 1 ? ' factura por cobrar' : ' facturas por cobrar') + '</span></div>' +
                '<div class="fin-kpi"><span class="fin-kpi-label">Por salir este mes</span><strong class="fin-kpi-val mono">' + pesos(flujo.porSalirMes) + '</strong><span class="fin-kpi-meta">Sueldos, Previred, F29 y proveedores</span></div>' +
                '<div class="fin-kpi fin-kpi-destacado ' + claseProy + '"><span class="fin-kpi-label">Proyección fin de mes</span><strong class="fin-kpi-val mono">' + pesos(flujo.proyeccionFinMes) + '</strong><span class="fin-kpi-meta">' + esc(holguraTxt) + '</span></div>';

            var listaEl = $('fc-compromisos');
            if (!flujo.compromisos.length) {
                listaEl.innerHTML = '<li class="fin-vacio-li">No tienes pagos pendientes registrados para ' + esc(app.nombrePeriodo(p)) + '.</li>';
            } else {
                listaEl.innerHTML = flujo.compromisos.map(function (c) {
                    var estVenc = estadoVencimiento({ vencimiento: c.fecha, pagada: false }, app.hoyIso());
                    var selloCls = estVenc.codigo === 'vencida' ? 'sello-riesgo' : estVenc.codigo === 'por_vencer' ? 'sello-preparada' : 'sello-guardada';
                    return '<li class="fin-comp-item">' +
                        '<div class="fin-comp-fecha mono">' + esc(c.fecha.slice(8, 10) + '/' + c.fecha.slice(5, 7)) + '</div>' +
                        '<div class="fin-comp-info"><strong>' + esc(c.titulo) + '</strong><span>' + esc(c.detalle) + '</span></div>' +
                        '<div class="fin-comp-der"><span class="sello ' + selloCls + '">' + esc(estVenc.etiqueta) + '</span><strong class="mono">' + pesos(c.monto) + '</strong><a href="/app/' + esc(c.ruta) + '" data-ruta="' + esc(c.ruta) + '" class="btn-texto">Ver</a></div>' +
                        '</li>';
                }).join('');
            }

            var movsCount = (ctx.per.movimientos || []).length;
            var sinConciliar = (ctx.per.movimientos || []).filter(function (m) { return !m.conciliadoCon; }).length;
            $('fc-cartola-resumen').innerHTML = movsCount
                ? '<p class="texto-ayuda"><strong>' + movsCount + ' movimientos cargados</strong> en este período · ' +
                    (sinConciliar ? '<a href="/app/conciliacion" data-ruta="conciliacion">' + sinConciliar + ' listos para conciliar en 1 clic</a>.' : 'todos conciliados al día.') + '</p>'
                : '<p class="texto-ayuda">Aún no subes una cartola en ' + esc(app.nombrePeriodo(p)) + '. Sube el archivo CSV o Excel de tu banco para actualizar el saldo y conciliar pagos.</p>';
        }

        // ---------------- 2. COBRANZAS ----------------
        function imprimirDocumentoCobro(doc) {
            if (!doc || typeof window === 'undefined' || !window.CLPrint) return;
            var ctx = datosPeriodoActual();
            var emp = ctx.emp || {};
            var cta = emp.cuentaCobro || {};
            var escP = window.CLPrint.esc;
            var esCot = esCotizacion(doc);
            var folioTxt = doc.folio || 'S/N';
            var fechaEm = (doc.fecha || '').split('-').reverse().join('-') || '-';
            var fechaVence = (doc.vencimiento || '').split('-').reverse().join('-') || '-';
            var empRut = emp.rut ? (Rut() ? Rut().formatear(emp.rut) : emp.rut) : '';
            var neto = entero(doc.neto) > 0 ? entero(doc.neto) : (doc.exento ? entero(doc.monto) : Math.round(entero(doc.monto) / 1.19));
            var iva = doc.exento ? 0 : Math.max(0, entero(doc.monto) - neto);

            var pagoHtml = '';
            if ((cta.banco && cta.numeroCuenta) || cta.enlacePago) {
                var partes = [];
                if (cta.banco && cta.numeroCuenta) {
                    partes.push('Transferencia: <strong>' + escP(cta.banco) + '</strong> · ' +
                        escP(TIPOS_CUENTA[cta.tipoCuenta] || cta.tipoCuenta || 'Cuenta corriente') +
                        ' N° <span class="mono">' + escP(cta.numeroCuenta) + '</span>' +
                        (empRut ? ' · RUT ' + escP(empRut) : '') +
                        (cta.correo ? ' · ' + escP(cta.correo) : ''));
                }
                if (cta.enlacePago) {
                    partes.push('Pagar en línea: <span class="mono">' + escP(cta.enlacePago) + '</span>');
                }
                pagoHtml = '<div class="clr-note"><b class="t">Medios de pago</b>' + partes.join('<br>') + '</div>';
            }

            var html = window.CLPrint.header({
                doctype: (esCot ? 'Cotización N° ' : 'Aviso de cobro · Factura N° ') + folioTxt,
                date: window.CLPrint.fechaHoy(),
                folio: (esCot ? 'COT-' : 'COB-') + folioTxt
            }) +
                '<h1 class="clr-title">' + escP(esCot ? 'Cotización: ' : 'Detalle de cobro: ') + escP(doc.razonSocial) + '</h1>' +
                '<p class="clr-sub">Emitido el <strong>' + escP(fechaEm) + '</strong> · ' +
                    escP(esCot ? 'Válida hasta ' : 'Vencimiento ') + '<strong>' + escP(fechaVence) + '</strong>' +
                    (doc.rut ? ' · RUT cliente <span class="mono">' + escP(doc.rut) + '</span>' : '') + '</p>' +
                '<p class="clr-cite">' + escP(emp.razonSocial || 'Empresa') + (empRut ? ' · RUT ' + escP(empRut) : '') +
                    (esCot ? ' · Propuesta comercial sin valor tributario ante el SII' : ' · Documento de cobro referencial') + '</p>' +
                '<div class="clr-sec"><div class="clr-h">Resumen de montos (CLP)</div>' +
                '<table class="clr-t"><tbody>' +
                '<tr><td class="k">' + escP(doc.exento ? 'Monto exento' : 'Monto Neto') + '</td><td class="v">' + escP(pesos(neto)) + '</td></tr>' +
                (doc.exento ? '' : '<tr><td class="k">IVA (19%)</td><td class="v">' + escP(pesos(iva)) + '</td></tr>') +
                '<tr class="sum"><td class="k">' + escP(esCot ? 'Total cotización' : 'Total factura') + '</td><td class="v">' + escP(pesos(doc.monto)) + '</td></tr>' +
                '</tbody></table></div>' +
                '<div class="clr-total"><div class="lbl">' + escP(esCot ? 'Total cotizado' : 'Total por pagar') +
                    '<small>' + escP(doc.proyecto ? 'Proyecto: ' + doc.proyecto : 'Gestión comercial') + '</small></div>' +
                    '<div class="amt">' + escP(pesos(doc.monto)) + '</div></div>' +
                pagoHtml +
                '<footer class="clr-foot"><span class="brand">' + escP(emp.razonSocial || 'CálculoLaboral') + '</span> · Generado en calculolaboral.cl/app</footer>';

            window.CLPrint.imprimir({ html: html });
        }

        function dibujarCobranzas() {
            actualizarInsigniasYBanner();
            botonesSii();
            quizasLeerAuto();
            var p = app.getPeriodo();
            var cerrado = estaCerrado(p);
            var ctx = datosPeriodoActual(p);
            var hoy = app.hoyIso();
            var todas = ctx.per.cobranzas || [];

            $('cob-titulo').textContent = 'Cobranzas · ' + app.nombrePeriodo(p);
            $('cob-btn-nueva').disabled = cerrado;
            $('cob-btn-rcv').disabled = cerrado;
            if (cerrado) $('cob-form-panel').hidden = true;

            var totalPend = 0, totalVencido = 0, totalPronto = 0, totalCobrado = 0, cntCot = 0;
            todas.forEach(function (c) {
                if (esCotizacion(c)) { cntCot++; return; }
                var st = estadoVencimiento(c, hoy);
                if (st.codigo === 'pagada') totalCobrado += entero(c.monto);
                else {
                    totalPend += entero(c.monto);
                    if (st.codigo === 'vencida') totalVencido += entero(c.monto);
                    else if (st.codigo === 'por_vencer') totalPronto += entero(c.monto);
                }
            });

            var elCntCot = $('cob-cnt-cot');
            if (elCntCot) elCntCot.textContent = String(cntCot);

            $('cob-kpis').innerHTML =
                '<div class="fin-kpi"><span class="fin-kpi-label">Total por cobrar</span><strong class="fin-kpi-val mono">' + pesos(totalPend) + '</strong>' +
                    (cntCot > 0 ? '<small class="cob-kpi-sub">Solo facturas y cuentas por cobrar</small>' : '') + '</div>' +
                '<div class="fin-kpi"><span class="fin-kpi-label">Vencido hoy</span><strong class="fin-kpi-val mono ' + (totalVencido > 0 ? 'riesgo' : '') + '">' + pesos(totalVencido) + '</strong></div>' +
                '<div class="fin-kpi"><span class="fin-kpi-label">Vence en 7 días</span><strong class="fin-kpi-val mono">' + pesos(totalPronto) + '</strong></div>' +
                '<div class="fin-kpi"><span class="fin-kpi-label">Cobrado en el mes</span><strong class="fin-kpi-val mono ok">' + pesos(totalCobrado) + '</strong></div>';

            Array.prototype.forEach.call(document.querySelectorAll('[data-cob-filtro]'), function (b) {
                var act = b.getAttribute('data-cob-filtro') === ui.filtroCobranzas;
                b.classList.toggle('activo', act);
                b.setAttribute('aria-pressed', act ? 'true' : 'false');
            });

            var filtradas = todas.filter(function (c) {
                var esCot = esCotizacion(c);
                var st = estadoVencimiento(c, hoy).codigo;
                if (ui.filtroCobranzas === 'cotizaciones') return esCot;
                if (ui.filtroCobranzas === 'todas') return true;
                if (esCot) return false;
                if (ui.filtroCobranzas === 'vencidas') return st === 'vencida';
                if (ui.filtroCobranzas === 'por_vencer') return st === 'por_vencer';
                if (ui.filtroCobranzas === 'al_dia') return st === 'al_dia';
                if (ui.filtroCobranzas === 'pagadas') return st === 'pagada';
                return true;
            });

            if (ui.filtroCobranzas === 'todas') {
                filtradas = filtradas.slice().sort(function (a, b) {
                    return (esCotizacion(a) ? 1 : 0) - (esCotizacion(b) ? 1 : 0);
                });
            }

            var tbody = $('cob-filas');
            var cards = $('cob-cards');
            if (!filtradas.length) {
                var vacioMsg = ui.filtroCobranzas === 'cotizaciones'
                    ? 'No hay cotizaciones en este período. Crea una con "Nueva cuenta por cobrar" eligiendo Cotización.'
                    : 'No hay facturas en esta vista. Importa el archivo RCV de Ventas del SII o agrega una cuenta por cobrar.';
                tbody.innerHTML = '<tr><td colspan="6" class="vacio">' + esc(vacioMsg) + '</td></tr>';
                if (cards) cards.innerHTML = '<div class="fin-card-item"><p class="texto-ayuda" style="margin:0">' + esc(vacioMsg) + '</p></div>';
                return;
            }

            tbody.innerHTML = filtradas.map(function (c) {
                var esCot = esCotizacion(c);
                var st = estadoVencimiento(c, hoy);
                var cls = esCot ? 'sello-guardada' : (st.codigo === 'pagada' ? 'sello-emitida' : st.codigo === 'vencida' ? 'sello-riesgo' : st.codigo === 'por_vencer' ? 'sello-preparada' : 'sello-guardada');
                var estadoHtml = esCot
                    ? '<span class="sello sello-guardada">Cotización</span><span class="cob-estado-sub">Sin deuda · No suma a caja</span>'
                    : '<span class="sello ' + cls + '">' + esc(st.etiqueta) + '</span>';
                var docLabel = (esCot ? 'Cotización ' : 'Factura ') + esc(c.folio);
                var acciones;
                if (esCot) {
                    acciones = '<div class="acciones-pila acciones-fila">' +
                        (cerrado ? '<span class="texto-ayuda">Protegida</span>' : '<button type="button" class="btn btn-primario btn-chico" data-cob-pasar="' + esc(c.id) + '">Pasar a cobro</button>') +
                        '<button type="button" class="btn btn-chico" data-cob-pdf="' + esc(c.id) + '"><span class="material-icons" aria-hidden="true">print</span>Imprimir PDF</button>' +
                        (cerrado ? '' : '<button type="button" class="btn-peligro-texto" data-cob-eliminar="' + esc(c.id) + '" aria-label="Eliminar cotización">Eliminar</button>') +
                      '</div>';
                } else if (c.pagada) {
                    acciones = '<div class="acciones-pila acciones-fila">' +
                        '<button type="button" class="btn btn-chico" data-cob-pdf="' + esc(c.id) + '"><span class="material-icons" aria-hidden="true">print</span>Imprimir PDF</button>' +
                        (cerrado ? '<span class="texto-ayuda">Protegida</span>' : '<button type="button" class="btn-texto" data-cob-accion="desmarcar" data-id="' + esc(c.id) + '">Reabrir</button>') +
                      '</div>';
                } else {
                    acciones = '<div class="acciones-pila acciones-fila">' +
                        '<button type="button" class="btn btn-chico" data-cob-accion="cobrar" data-id="' + esc(c.id) + '"><span class="material-icons" aria-hidden="true">send</span>Cobrar</button>' +
                        '<button type="button" class="btn btn-chico" data-cob-pdf="' + esc(c.id) + '"><span class="material-icons" aria-hidden="true">print</span>Imprimir PDF</button>' +
                        (cerrado ? '' : '<button type="button" class="btn-texto" data-cob-accion="pagada" data-id="' + esc(c.id) + '">Marcar cobrada</button>') +
                      '</div>';
                }
                return '<tr>' +
                    '<td class="celda-nombre"><strong>' + esc(c.razonSocial) + '</strong><span class="mono">' + esc(c.rut || 'Sin RUT') + '</span></td>' +
                    '<td class="mono">' + docLabel + '</td>' +
                    '<td class="fecha">' + esc(c.vencimiento) + '</td>' +
                    '<td>' + estadoHtml + '</td>' +
                    '<td class="num">' + pesos(c.monto) + '</td>' +
                    '<td class="celda-acciones">' + acciones + '</td>' +
                    '</tr>';
            }).join('');

            if (cards) {
                cards.innerHTML = filtradas.map(function (c) {
                    var esCot = esCotizacion(c);
                    var st = estadoVencimiento(c, hoy);
                    var cls = esCot ? 'sello-guardada' : (st.codigo === 'pagada' ? 'sello-emitida' : st.codigo === 'vencida' ? 'sello-riesgo' : st.codigo === 'por_vencer' ? 'sello-preparada' : 'sello-guardada');
                    var estCls = esCot ? 'es-cotizacion' : (st.codigo === 'pagada' ? 'estado-activo' : st.codigo === 'vencida' ? 'estado-vencida' : st.codigo === 'por_vencer' ? 'estado-aviso' : '');
                    var pie;
                    if (esCot) {
                        pie = (cerrado ? '<span class="texto-ayuda">Protegida</span>' : '<button type="button" class="btn btn-primario btn-chico" data-cob-pasar="' + esc(c.id) + '">Pasar a cobro</button>') +
                            '<button type="button" class="btn btn-chico" data-cob-pdf="' + esc(c.id) + '"><span class="material-icons" aria-hidden="true">print</span>Imprimir PDF</button>' +
                            (cerrado ? '' : '<button type="button" class="btn btn-chico" data-cob-eliminar="' + esc(c.id) + '" aria-label="Eliminar cotización">Eliminar</button>');
                    } else if (c.pagada) {
                        pie = '<button type="button" class="btn btn-chico" data-cob-pdf="' + esc(c.id) + '"><span class="material-icons" aria-hidden="true">print</span>Imprimir PDF</button>' +
                            (cerrado ? '<span class="texto-ayuda">Protegida</span>' : '<button type="button" class="btn btn-chico" data-cob-accion="desmarcar" data-id="' + esc(c.id) + '">Reabrir</button>');
                    } else {
                        pie = '<button type="button" class="btn btn-chico btn-whatsapp" data-cob-accion="cobrar" data-id="' + esc(c.id) + '"><span class="material-icons" aria-hidden="true">send</span>Cobrar por WhatsApp</button>' +
                            '<button type="button" class="btn btn-chico" data-cob-pdf="' + esc(c.id) + '"><span class="material-icons" aria-hidden="true">print</span>Imprimir PDF</button>' +
                            (cerrado ? '' : '<button type="button" class="btn btn-chico" data-cob-accion="pagada" data-id="' + esc(c.id) + '"><span class="material-icons" aria-hidden="true">check</span>Cobrada</button>');
                    }
                    var docLabel = (esCot ? 'Cotización ' : 'Factura ') + esc(c.folio);
                    var venceLabel = (esCot ? 'Válida hasta: ' : 'Vence: ') + esc(c.vencimiento);
                    return '<div class="fin-card-item ' + estCls + '">' +
                        '<div class="fin-card-head"><div class="fin-card-id"><span class="mono fin-folio">' + docLabel + '</span><span class="fin-fecha">' + venceLabel + '</span></div>' +
                        '<div><span class="sello ' + cls + '">' + esc(st.etiqueta) + '</span>' + (esCot ? '<span class="cob-estado-sub">Sin deuda · No suma a caja</span>' : '') + '</div></div>' +
                        '<div class="fin-card-cuerpo"><p class="fin-card-empresa">' + esc(c.razonSocial) + '</p><p class="fin-card-rut mono">' + esc(c.rut || 'Sin RUT') + '</p>' +
                        '<div class="fin-card-monto-wrap"><span class="fin-card-lbl">Monto</span><span class="fin-card-val mono">' + pesos(c.monto) + '</span></div></div>' +
                        '<div class="fin-card-pie">' + pie + '</div></div>';
                }).join('');
            }
        }

        // ---------------- 3. CUENTAS POR PAGAR ----------------
        function dibujarPagos() {
            actualizarInsigniasYBanner();
            botonesSii();
            quizasLeerAuto();
            var p = app.getPeriodo();
            var cerrado = estaCerrado(p);
            var ctx = datosPeriodoActual(p);
            var hoy = app.hoyIso();
            var todas = ctx.per.pagos || [];

            $('pag-titulo').textContent = 'Cuentas por pagar · ' + app.nombrePeriodo(p);
            renderPorAceptar(p);
            $('pag-btn-nueva').disabled = cerrado;
            $('pag-btn-rcv').disabled = cerrado;
            if (cerrado) $('pag-form-panel').hidden = true;

            var totalPend = 0, totalVencido = 0, totalSel = 0, cantSel = 0;
            todas.forEach(function (x) {
                var st = estadoVencimiento(x, hoy);
                if (st.codigo !== 'pagada') {
                    totalPend += entero(x.monto);
                    if (st.codigo === 'vencida') totalVencido += entero(x.monto);
                    if (ui.seleccionPagos[x.id]) {
                        totalSel += entero(x.monto);
                        cantSel++;
                    }
                }
            });

            $('pag-kpis').innerHTML =
                '<div class="fin-kpi"><span class="fin-kpi-label">Pendiente proveedores</span><strong class="fin-kpi-val mono">' + pesos(totalPend) + '</strong></div>' +
                '<div class="fin-kpi"><span class="fin-kpi-label">Facturas vencidas</span><strong class="fin-kpi-val mono ' + (totalVencido > 0 ? 'riesgo' : '') + '">' + pesos(totalVencido) + '</strong></div>' +
                '<div class="fin-kpi fin-kpi-destacado"><span class="fin-kpi-label">Seleccionado para nómina</span><strong class="fin-kpi-val mono">' + pesos(totalSel) + '</strong><span class="fin-kpi-meta">' + cantSel + (cantSel === 1 ? ' factura marcada' : ' facturas marcadas') + '</span></div>';

            $('pag-btn-nomina-txt').textContent = cantSel > 0 ? 'Descargar nómina (' + cantSel + ')' : 'Descargar nómina bancaria';

            Array.prototype.forEach.call(document.querySelectorAll('[data-pag-filtro]'), function (b) {
                var act = b.getAttribute('data-pag-filtro') === ui.filtroPagos;
                b.classList.toggle('activo', act);
                b.setAttribute('aria-pressed', act ? 'true' : 'false');
            });

            var filtradas = todas.filter(function (x) {
                var st = estadoVencimiento(x, hoy).codigo;
                if (ui.filtroPagos === 'todas') return true;
                if (ui.filtroPagos === 'pendientes') return st !== 'pagada';
                if (ui.filtroPagos === 'vencidas') return st === 'vencida';
                if (ui.filtroPagos === 'pagadas') return st === 'pagada';
                return true;
            });

            var tbody = $('pag-filas');
            var cards = $('pag-cards');
            if (!filtradas.length) {
                tbody.innerHTML = '<tr><td colspan="7" class="vacio">No hay facturas de proveedores en esta vista. Importa el RCV de Compras del SII o registra una factura.</td></tr>';
                if (cards) cards.innerHTML = '<div class="fin-card-item"><p class="texto-ayuda" style="margin:0">No hay facturas de proveedores en esta vista. Importa el RCV de Compras del SII o registra una factura.</p></div>';
                return;
            }

            tbody.innerHTML = filtradas.map(function (x) {
                var st = estadoVencimiento(x, hoy);
                var cls = st.codigo === 'pagada' ? 'sello-emitida' : st.codigo === 'vencida' ? 'sello-riesgo' : st.codigo === 'por_vencer' ? 'sello-preparada' : 'sello-guardada';
                var tieneBanco = x.banco && x.tipoCuenta && x.numeroCuenta;
                var infoBanco = tieneBanco
                    ? '<span class="fin-banco-ok">' + esc(x.banco) + ' · ' + esc(x.numeroCuenta) + '</span>'
                    : '<button type="button" class="btn-texto" data-pag-accion="banco" data-id="' + esc(x.id) + '">Completar cuenta bancaria</button>';
                var check = x.pagada
                    ? ''
                    : '<input type="checkbox" class="pag-check" data-id="' + esc(x.id) + '" aria-label="Seleccionar factura ' + esc(x.folio) + '"' + (ui.seleccionPagos[x.id] ? ' checked' : '') + '>';
                var acc = x.pagada
                    ? (cerrado ? '<span class="texto-ayuda">Protegida</span>' : '<button type="button" class="btn-texto" data-pag-accion="desmarcar" data-id="' + esc(x.id) + '">Reabrir</button>')
                    : '<div class="acciones-pila acciones-fila">' +
                        '<button type="button" class="btn-texto" data-pag-accion="banco" data-id="' + esc(x.id) + '">Cuenta</button>' +
                        (cerrado ? '' : '<button type="button" class="btn-texto" data-pag-accion="pagada" data-id="' + esc(x.id) + '">Marcar pagada</button>') +
                      '</div>';
                return '<tr>' +
                    '<td class="fin-col-check">' + check + '</td>' +
                    '<td class="celda-nombre"><strong>' + esc(x.razonSocial) + '</strong><span>' + esc(x.rut || 'Sin RUT') + ' · ' + infoBanco + '</span></td>' +
                    '<td class="mono">Factura ' + esc(x.folio) + '</td>' +
                    '<td class="fecha">' + esc(x.vencimiento) + '</td>' +
                    '<td><span class="sello ' + cls + '">' + esc(st.etiqueta) + '</span></td>' +
                    '<td class="num">' + pesos(x.monto) + '</td>' +
                    '<td class="celda-acciones">' + acc + '</td>' +
                    '</tr>';
            }).join('');

            if (cards) {
                cards.innerHTML = filtradas.map(function (x) {
                    var st = estadoVencimiento(x, hoy);
                    var cls = st.codigo === 'pagada' ? 'sello-emitida' : st.codigo === 'vencida' ? 'sello-riesgo' : st.codigo === 'por_vencer' ? 'sello-preparada' : 'sello-guardada';
                    var estCls = st.codigo === 'pagada' ? 'estado-activo' : st.codigo === 'vencida' ? 'estado-vencida' : st.codigo === 'por_vencer' ? 'estado-aviso' : '';
                    var tieneBanco = x.banco && x.tipoCuenta && x.numeroCuenta;
                    var infoBanco = tieneBanco
                        ? '<div class="fin-card-banco mono">' + esc(x.banco) + ' · ' + esc(x.numeroCuenta) + '</div>'
                        : '';
                    var checkHtml = x.pagada
                        ? ''
                        : '<div class="fin-card-check"><input type="checkbox" class="pag-check" data-id="' + esc(x.id) + '" aria-label="Seleccionar factura ' + esc(x.folio) + '"' + (ui.seleccionPagos[x.id] ? ' checked' : '') + '></div>';
                    var pie = x.pagada
                        ? (cerrado ? '<span class="texto-ayuda">Protegida</span>' : '<button type="button" class="btn btn-chico" data-pag-accion="desmarcar" data-id="' + esc(x.id) + '">Reabrir</button>')
                        : '<button type="button" class="btn btn-chico" data-pag-accion="banco" data-id="' + esc(x.id) + '">' + (tieneBanco ? 'Editar cuenta' : 'Completar cuenta') + '</button>' +
                          (cerrado ? '' : '<button type="button" class="btn btn-chico btn-primario" data-pag-accion="pagada" data-id="' + esc(x.id) + '">Marcar pagada</button>');
                    return '<div class="fin-card-item ' + estCls + (x.pagada ? '' : ' fin-card-con-check') + '">' +
                        checkHtml +
                        '<div class="fin-card-contenido">' +
                        '<div class="fin-card-head"><div class="fin-card-id"><span class="mono fin-folio">Factura ' + esc(x.folio) + '</span><span class="fin-fecha">Vence: ' + esc(x.vencimiento) + '</span></div><span class="sello ' + cls + '">' + esc(st.etiqueta) + '</span></div>' +
                        '<p class="fin-card-empresa">' + esc(x.razonSocial) + '</p>' +
                        '<p class="fin-card-rut mono">' + esc(x.rut || 'Sin RUT') + '</p>' +
                        infoBanco +
                        '<div class="fin-card-monto-wrap"><span class="fin-card-lbl">Total factura</span><span class="fin-card-val mono">' + pesos(x.monto) + '</span></div>' +
                        '<div class="fin-card-pie">' + pie + '</div></div></div>';
                }).join('');
            }
        }

        // ---------------- 4. CONCILIACION BANCARIA ----------------
        function sugerirNombreDesdeGlosa(glosa) {
            var limpia = String(glosa || '')
                .replace(/\b(ABONO|CARGO|TEF|TRANSF|TRANSFERENCIA|PAC|PAGO|FACT|FACTURA|NRO|F)\b/gi, ' ')
                .replace(/\b\d{3,}\b/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
            if (!limpia) return String(glosa || 'Movimiento bancario').slice(0, 60);
            return limpia.toLowerCase().replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); }).slice(0, 80);
        }

        function renderExplicacionConciliacion(exp, esContador) {
            var box = $('conc-explicacion-panel');
            if (!box) return;
            var sinConcCount = exp.abonosSinConciliar.count + exp.cargosSinConciliar.count;
            var libPagSinCount = exp.cobrosLibroSinCartola.count + exp.pagosLibroSinCartola.count;
            var claseEstado = exp.cuadrado ? 'estado-ok' : 'estado-aviso';
            var veredicto = exp.cuadrado
                ? 'Cartola y libro están 100% cuadrados al peso en este período.'
                : (esContador
                    ? 'Hay ' + sinConcCount + ' movimientos bancarios sin cruzar y ' + libPagSinCount + ' registros pagados en libro sin movimiento bancario asociado.'
                    : 'Faltan ' + sinConcCount + ' movimientos del banco por asociar a tus facturas o gastos para que el libro cuadre con el banco.');

            box.innerHTML =
                '<div class="panel-head"><h2 id="conc-exp-titulo">Cómo se explica la diferencia</h2>' +
                '<span class="sello ' + (exp.cuadrado ? 'sello-emitida' : 'sello-preparada') + '">' + (exp.cuadrado ? 'Cuadrado al peso' : 'Diferencia explicada') + '</span></div>' +
                '<div class="panel-cuerpo">' +
                    '<div class="conc-diff-grid">' +
                        '<div class="conc-diff-box"><span class="conc-diff-lbl">Saldo en cartola banco</span><strong class="conc-diff-val">' + pesos(exp.saldoCartola) + '</strong><span class="conc-diff-meta">Último saldo importado</span></div>' +
                        '<div class="conc-diff-box"><span class="conc-diff-lbl">Cartola sin conciliar</span><strong class="conc-diff-val">' + pesos(exp.abonosSinConciliar.total - exp.cargosSinConciliar.total) + '</strong><span class="conc-diff-meta">+' + pesos(exp.abonosSinConciliar.total) + ' abonos · -' + pesos(exp.cargosSinConciliar.total) + ' cargos</span></div>' +
                        '<div class="conc-diff-box"><span class="conc-diff-lbl">En libro pagado, sin cartola</span><strong class="conc-diff-val">' + pesos(exp.cobrosLibroSinCartola.total - exp.pagosLibroSinCartola.total) + '</strong><span class="conc-diff-meta">' + exp.cobrosLibroSinCartola.count + ' cobros · ' + exp.pagosLibroSinCartola.count + ' pagos (' + exp.pendientesEnLibro.totalCount + ' abiertas)</span></div>' +
                        '<div class="conc-diff-box ' + claseEstado + '"><span class="conc-diff-lbl">Saldo libro conciliado</span><strong class="conc-diff-val">' + pesos(exp.saldoLibroExplicado) + '</strong><span class="conc-diff-meta">Diferencia neta: ' + pesos(exp.diferenciaNeta) + '</span></div>' +
                    '</div>' +
                    '<p class="conc-diff-nota"><strong>Resumen:</strong> ' + esc(veredicto) + '</p>' +
                '</div>';
        }

        function dibujarConciliacion() {
            actualizarInsigniasYBanner();
            var p = app.getPeriodo();
            var cerrado = estaCerrado(p);
            var ctx = datosPeriodoActual(p);
            var movs = ctx.per.movimientos || [];
            var ob = obligacionesDelMes(p);
            var esContador = app.getPerfilDemo && app.getPerfilDemo() === 'contador';

            $('conc-titulo').textContent = 'Conciliación bancaria · ' + app.nombrePeriodo(p);
            $('conc-btn-cartola').disabled = cerrado;

            var cruces = sugerirConciliacion(movs, {
                cobranzas: ctx.per.cobranzas,
                pagos: ctx.per.pagos,
                obligacionesMes: ob
            });
            var exp = explicarDiferenciaConciliacion({
                saldoInicial: ctx.per.saldoInicialManual,
                ultimoSaldoCartola: ctx.per.ultimoSaldoCartola,
                movimientos: movs,
                cobranzas: ctx.per.cobranzas,
                pagos: ctx.per.pagos
            });
            renderExplicacionConciliacion(exp, esContador);

            var conciliados = movs.filter(function (m) { return !!m.conciliadoCon; }).length;
            var sinConciliar = movs.length - conciliados;
            var sugeridos1Clic = cruces.filter(function (c) { return !c.movimiento.conciliadoCon && !!c.mejorMatch; }).length;
            var totalLibroSinCartola = exp.cobrosLibroSinCartola.count + exp.pagosLibroSinCartola.count + exp.pendientesEnLibro.totalCount;

            var btnMasivo = $('conc-btn-masivo');
            var spanMasivoN = $('conc-masivo-n');
            if (btnMasivo && spanMasivoN) {
                spanMasivoN.textContent = String(sugeridos1Clic);
                btnMasivo.hidden = cerrado || sugeridos1Clic === 0;
            }
            var tabLibroN = $('conc-tab-libro-n');
            if (tabLibroN) tabLibroN.textContent = totalLibroSinCartola ? '(' + totalLibroSinCartola + ')' : '';

            $('conc-kpis').innerHTML =
                '<div class="fin-kpi"><span class="fin-kpi-label">Movimientos en cartola</span><strong class="fin-kpi-val mono">' + movs.length + '</strong></div>' +
                '<div class="fin-kpi"><span class="fin-kpi-label">Conciliados</span><strong class="fin-kpi-val mono ok">' + conciliados + '</strong></div>' +
                '<div class="fin-kpi"><span class="fin-kpi-label">Sin conciliar</span><strong class="fin-kpi-val mono">' + sinConciliar + '</strong></div>' +
                '<div class="fin-kpi fin-kpi-destacado"><span class="fin-kpi-label">Listos en 1 clic</span><strong class="fin-kpi-val mono">' + sugeridos1Clic + '</strong><span class="fin-kpi-meta">Coincidencia exacta de monto y glosa</span></div>';

            Array.prototype.forEach.call(document.querySelectorAll('[data-conc-filtro]'), function (b) {
                var act = b.getAttribute('data-conc-filtro') === ui.filtroConciliacion;
                b.classList.toggle('activo', act);
                b.setAttribute('aria-pressed', act ? 'true' : 'false');
            });

            var colIzq = $('conc-lista-banco');
            var colDer = $('conc-lista-empresa');
            var titIzq = $('conc-izq-titulo');
            var titDer = $('conc-der-titulo');

            if (ui.filtroConciliacion === 'sin_cartola') {
                if (titIzq) titIzq.textContent = 'Facturas del período sin movimiento en cartola';
                if (titDer) titDer.textContent = 'Cómo cerrar estas partidas';

                var filasLibro = [];
                exp.cobrosLibroSinCartola.items.forEach(function (c) {
                    filasLibro.push({ tipo: 'Pagado sin cartola (CxC)', titulo: c.razonSocial + ' · Fact. ' + (c.folio || 'S/N'), meta: 'Marcada pagada el ' + (c.fechaPago || c.fecha) + ' sin abono bancario enlazado', monto: c.monto, ruta: 'cobranzas', tono: 'aviso' });
                });
                exp.pagosLibroSinCartola.items.forEach(function (pg) {
                    filasLibro.push({ tipo: 'Pagado sin cartola (CxP)', titulo: pg.razonSocial + ' · Fact. ' + (pg.folio || 'S/N'), meta: 'Marcada pagada sin cargo bancario (cheque en tránsito o caja)', monto: pg.monto, ruta: 'pagos', tono: 'aviso' });
                });
                exp.pendientesEnLibro.cobranzas.forEach(function (c) {
                    filasLibro.push({ tipo: 'Por cobrar abierta', titulo: c.razonSocial + ' · Fact. ' + (c.folio || 'S/N'), meta: 'Vence ' + (c.vencimiento || c.fecha) + ' · Aún sin abono en cartola', monto: c.monto, ruta: 'cobranzas', tono: 'pendiente' });
                });
                exp.pendientesEnLibro.pagos.forEach(function (pg) {
                    filasLibro.push({ tipo: 'Por pagar abierta', titulo: pg.razonSocial + ' · Fact. ' + (pg.folio || 'S/N'), meta: 'Vence ' + (pg.vencimiento || pg.fecha) + ' · Aún sin cargo en cartola', monto: pg.monto, ruta: 'pagos', tono: 'pendiente' });
                });

                colIzq.innerHTML = filasLibro.length
                    ? '<div class="conc-libro-lista">' + filasLibro.map(function (it) {
                        return '<div class="conc-libro-item">' +
                            '<div class="conc-libro-info"><strong>' + esc(it.titulo) + '</strong><span>' + esc(it.tipo) + ' · ' + esc(it.meta) + '</span></div>' +
                            '<div class="conc-libro-der"><strong class="mono">' + pesos(it.monto) + '</strong><a href="/app/' + esc(it.ruta) + '" data-ruta="' + esc(it.ruta) + '" class="btn btn-chico">Ver</a></div>' +
                        '</div>';
                    }).join('') + '</div>'
                    : '<div class="detalle-vacio">Todas las facturas del período ya tienen movimiento bancario conciliado.</div>';

                colDer.innerHTML = '<div class="panel-cuerpo">' +
                    '<p class="h-seccion">Qué hacer con estas partidas</p>' +
                    '<p class="texto-ayuda"><strong>1. Facturas pagadas sin cartola:</strong> ocurren cuando pagas por caja chica, recibes efectivo o giraste un cheque aún no cobrado en el banco.</p>' +
                    '<p class="texto-ayuda" style="margin-top:8px"><strong>2. Facturas abiertas:</strong> cuando subas la próxima cartola con la transferencia, podrás conciliarlas en 1 clic desde la pestaña <em>Sin conciliar</em>.</p>' +
                    '<div class="form-acciones" style="margin-top:14px"><button type="button" class="btn btn-chico" data-conc-filtro="pendientes">Volver a movimientos del banco</button></div>' +
                    '</div>';
                return;
            }

            if (titIzq) titIzq.textContent = 'Movimientos del banco';
            if (titDer) titDer.textContent = 'Con qué cruzarlo en tu empresa';

            var visibles = cruces.filter(function (c) {
                if (ui.filtroConciliacion === 'pendientes') return !c.movimiento.conciliadoCon;
                if (ui.filtroConciliacion === 'conciliados') return !!c.movimiento.conciliadoCon;
                return true;
            });

            if (!ui.movSeleccionadoId || !visibles.some(function (c) { return c.movimiento.id === ui.movSeleccionadoId; })) {
                ui.movSeleccionadoId = visibles[0] ? visibles[0].movimiento.id : null;
            }

            if (!visibles.length) {
                colIzq.innerHTML = '<div class="detalle-vacio">No hay movimientos bancarios en esta vista. Sube tu cartola CSV o Excel arriba a la derecha.</div>';
                colDer.innerHTML = '<div class="detalle-vacio">Selecciona un movimiento bancario para ver con qué factura, sueldo o impuesto cruzarlo.</div>';
                return;
            }

            colIzq.innerHTML = visibles.map(function (c) {
                var m = c.movimiento;
                var sel = m.id === ui.movSeleccionadoId;
                var signo = m.tipo === 'abono' ? '+' : '-';
                var clsMonto = m.tipo === 'abono' ? 'ok' : '';
                var badge = m.conciliadoCon
                    ? '<span class="sello sello-emitida"><span class="material-icons" aria-hidden="true">check_circle</span>' + esc(m.conciliadoCon.titulo) + '</span>'
                    : (c.mejorMatch
                        ? '<span class="sello sello-preparada">Sugerencia lista</span>'
                        : '<span class="sello sello-sin">Sin cruzar</span>');
                var btnRapido = (!m.conciliadoCon && c.mejorMatch && !cerrado)
                    ? '<button type="button" class="btn btn-chico btn-primario" data-conc-rapido="' + esc(m.id) + '" data-tipo="' + esc(c.mejorMatch.tipoDestino) + '" data-destino="' + esc(c.mejorMatch.destinoId) + '"><span class="material-icons" aria-hidden="true">bolt</span>Conciliar en 1 clic</button>'
                    : (m.conciliadoCon && !cerrado
                        ? '<button type="button" class="btn-texto" data-conc-deshacer="' + esc(m.id) + '">Deshacer</button>'
                        : '');

                return '<div class="conc-card' + (sel ? ' activo' : '') + '" data-conc-sel="' + esc(m.id) + '" tabindex="0">' +
                    '<div class="conc-card-top"><span class="mono conc-fecha">' + esc(m.fecha) + '</span><strong class="mono ' + clsMonto + '">' + signo + pesos(m.monto).replace('$', '$') + '</strong></div>' +
                    '<p class="conc-glosa">' + esc(m.glosa) + '</p>' +
                    '<div class="conc-card-pie">' + badge + btnRapido + '</div>' +
                    '</div>';
            }).join('');

            var activo = cruces.filter(function (c) { return c.movimiento.id === ui.movSeleccionadoId; })[0];
            if (!activo) {
                colDer.innerHTML = '<div class="detalle-vacio">Elige un movimiento de la columna izquierda.</div>';
                return;
            }
            var movA = activo.movimiento;
            if (movA.conciliadoCon) {
                colDer.innerHTML = '<div class="panel-cuerpo">' +
                    '<p class="h-seccion">Movimiento ya conciliado</p>' +
                    '<p class="texto-ayuda">Cruzado con <strong>' + esc(movA.conciliadoCon.titulo) + '</strong> por <strong class="mono">' + pesos(movA.monto) + '</strong>.</p>' +
                    (cerrado ? '<p class="texto-ayuda" style="margin-top:10px">El período está cerrado por contabilidad.</p>' : '<div class="form-acciones"><button type="button" class="btn" data-conc-deshacer="' + esc(movA.id) + '">Deshacer conciliación</button></div>') +
                    '</div>';
                return;
            }

            var htmlCand = activo.candidatos.map(function (cand) {
                return '<div class="conc-cand">' +
                    '<div><strong>' + esc(cand.titulo) + '</strong><span>' + esc(cand.subtitulo) + '</span></div>' +
                    '<div class="conc-cand-der"><strong class="mono">' + pesos(cand.monto) + '</strong>' +
                    (cerrado ? '' : '<button type="button" class="btn btn-chico' + (cand.confianza === 'alta' ? ' btn-primario' : '') + '" data-conc-aplicar="' + esc(movA.id) + '" data-tipo="' + esc(cand.tipoDestino) + '" data-destino="' + esc(cand.destinoId) + '" data-titulo="' + esc(cand.titulo) + '">Conciliar</button>') +
                    '</div></div>';
            }).join('');

            var netoSugerido = Math.round(movA.monto / 1.19);
            var ivaSugerido = Math.max(0, movA.monto - netoSugerido);
            var formCrear = cerrado ? '' :
                '<form class="conc-crear-panel" id="conc-crear-form" data-mov-id="' + esc(movA.id) + '">' +
                    '<div class="conc-crear-head">' +
                        '<strong>¿No está en tu libro? Regístralo y concilia ahora</strong>' +
                        '<label class="fin-desglose-exento" for="conc-cr-exento"><input id="conc-cr-exento" type="checkbox">Exento de IVA</label>' +
                    '</div>' +
                    '<div class="conc-crear-grid">' +
                        '<div class="lq-field"><label for="conc-cr-nombre">' + (movA.tipo === 'abono' ? 'Cliente / Origen' : 'Proveedor / Concepto') + '</label><input id="conc-cr-nombre" type="text" maxlength="100" required value="' + esc(sugerirNombreDesdeGlosa(movA.glosa)) + '"></div>' +
                        '<div class="lq-field"><label for="conc-cr-folio">N° Documento (opcional)</label><input id="conc-cr-folio" type="text" maxlength="20" placeholder="S/N"></div>' +
                    '</div>' +
                    '<div class="conc-crear-pie">' +
                        '<span class="conc-crear-resumen" id="conc-cr-desglose" data-total="' + entero(movA.monto) + '">Total: ' + pesos(movA.monto) + ' · Neto: ' + pesos(netoSugerido) + ' + IVA: ' + pesos(ivaSugerido) + '</span>' +
                        '<button type="submit" class="btn btn-chico btn-primario">Crear ' + (movA.tipo === 'abono' ? 'cobro' : 'pago/gasto') + ' y conciliar</button>' +
                    '</div>' +
                '</form>';

            var directoTxt = movA.tipo === 'abono' ? 'Otro ingreso bancario sin factura' : 'Gasto bancario / comisión directa';
            colDer.innerHTML = '<div class="panel-cuerpo">' +
                '<p class="h-seccion">' + (movA.tipo === 'abono' ? 'Facturas por cobrar sugeridas' : 'Pagos y obligaciones sugeridas') + '</p>' +
                '<p class="texto-ayuda" style="margin-bottom:12px">Para <strong>' + esc(movA.glosa) + '</strong> (<span class="mono">' + pesos(movA.monto) + '</span>):</p>' +
                (htmlCand || '<p class="texto-ayuda">No encontramos una factura por ese mismo monto. Puedes crear el registro al instante abajo o marcarlo como movimiento directo.</p>') +
                formCrear +
                (cerrado ? '' : '<div class="conc-directo"><button type="button" class="btn-texto" data-conc-aplicar="' + esc(movA.id) + '" data-tipo="directo" data-destino="directo" data-titulo="' + esc(directoTxt) + '">Marcar como «' + esc(directoTxt) + '»</button></div>') +
                '</div>';
        }

        // ---------------- 5. MI CONTADOR Y CIERRE ----------------
        function dibujarMiContador() {
            actualizarInsigniasYBanner();
            var p = app.getPeriodo();
            var ctx = datosPeriodoActual(p);
            var puente = puenteDePeriodo(p);

            $('mc-titulo').textContent = 'Mi Contador y Cierre · ' + app.nombrePeriodo(p);

            $('mc-est-nombre').value = ctx.emp.estudio.nombreEstudio || puente.estudio.nombreEstudio || '';
            $('mc-est-contador').value = ctx.emp.estudio.contadorNombre || puente.estudio.contadorNombre || '';
            $('mc-est-correo').value = ctx.emp.estudio.correo || puente.estudio.correo || '';
            $('mc-est-telefono').value = ctx.emp.estudio.telefono || puente.estudio.telefono || '';
            $('mc-regimen').value = puente.regimen || '14D3';

            $('mc-cobro-banco').value = ctx.emp.cuentaCobro.banco || '';
            $('mc-cobro-tipo').value = ctx.emp.cuentaCobro.tipoCuenta || 'corriente';
            $('mc-cobro-numero').value = ctx.emp.cuentaCobro.numeroCuenta || '';
            $('mc-cobro-correo').value = ctx.emp.cuentaCobro.correo || '';

            var badgeEstado = puente.cerradoTributario
                ? '<span class="sello sello-emitida"><span class="material-icons" aria-hidden="true">lock</span>Cerrado tributariamente</span>'
                : '<span class="sello sello-preparada"><span class="material-icons" aria-hidden="true">schedule</span>Abierto · En preparación</span>';

            var notaOrigen = puente.conectadoSuite
                ? 'Sincronizado en vivo con Suite Contadores en este navegador.'
                : 'Conectado mediante respaldo colaborativo del estudio.';

            var f = puente.f29Resumen || {};
            $('mc-cierre-panel').innerHTML =
                '<div class="mc-estado-top">' + badgeEstado + '<span class="texto-ayuda">' + esc(notaOrigen) + '</span></div>' +
                '<p class="texto-ayuda" style="margin-top:8px">Régimen vigente: <strong>' + esc(puente.regimenNombre) + '</strong></p>' +
                '<dl class="detalle-dl">' +
                    '<div><dt>IVA Débito Fiscal del mes</dt><dd class="mono">' + pesos(f.ivaDebito) + '</dd></div>' +
                    '<div><dt>IVA Crédito Fiscal recuperable</dt><dd class="mono">' + pesos(f.ivaCredito) + '</dd></div>' +
                    '<div><dt>Impuesto retenido a los sueldos (F29 cód. 48)</dt><dd class="mono">' + pesos(f.iusc48) + '</dd></div>' +
                    '<div><dt>Retención boletas de honorarios (F29 cód. 151)</dt><dd class="mono">' + pesos(f.retencion151) + '</dd></div>' +
                    '<div><dt>PPM mensual estimado (cód. 62)</dt><dd class="mono">' + pesos(f.ppm) + '</dd></div>' +
                    '<div class="mc-total-f29"><dt>Total F29 del período (cód. 91)</dt><dd class="mono">' + pesos(f.totalPagar91) + '</dd></div>' +
                '</dl>' +
                '<div class="form-acciones" style="margin-top:16px">' +
                    (puente.cerradoTributario
                        ? '<button type="button" class="btn btn-primario" id="mc-btn-solicitar-reapertura"><span class="material-icons" aria-hidden="true">lock_open</span>Solicitar reapertura al contador</button>' +
                          '<button type="button" class="btn-texto" id="mc-btn-simular-toggle">Simular reapertura del contador</button>'
                        : '<button type="button" class="btn" id="mc-btn-simular-toggle"><span class="material-icons" aria-hidden="true">verified_user</span>Simular cierre tributario del contador</button>') +
                '</div>';

            var solicitudes = puente.solicitudesReapertura || [];
            var solCaja = $('mc-solicitudes-lista');
            solCaja.hidden = !solicitudes.length;
            if (solicitudes.length) {
                solCaja.innerHTML = '<p class="h-seccion" style="margin-top:14px">Solicitudes de reapertura enviadas</p><ul class="avisos-mes">' +
                    solicitudes.map(function (s) {
                        return '<li class="n-aviso"><span class="material-icons" aria-hidden="true">history</span><div><strong>Enviada el ' + esc(s.fecha) + '</strong><p>' + esc(s.motivo) + '</p></div><span class="sello sello-preparada">Pendiente contador</span></li>';
                    }).join('') + '</ul>';
            }

            // Historial de los ultimos 4 meses
            var periodosHist = [];
            var cur = p;
            for (var i = 0; i < 4; i++) {
                periodosHist.push(cur);
                cur = app.mesAnteriorDe(cur);
            }
            $('mc-historial-filas').innerHTML = periodosHist.map(function (perItem) {
                var pt = puenteDePeriodo(perItem);
                var cls = pt.cerradoTributario ? 'sello-emitida' : 'sello-guardada';
                var txt = pt.cerradoTributario ? 'Cerrado (' + (pt.fechaCierre || 'F29') + ')' : 'Abierto';
                return '<tr>' +
                    '<td><strong>' + esc(app.nombrePeriodo(perItem)) + '</strong></td>' +
                    '<td>' + esc(REGIMENES[pt.regimen] || pt.regimen) + '</td>' +
                    '<td><span class="sello ' + cls + '">' + esc(txt) + '</span></td>' +
                    '<td class="num">' + pesos(pt.f29Resumen && pt.f29Resumen.totalPagar91) + '</td>' +
                    '<td class="celda-acciones"><button type="button" class="btn-texto" data-mc-ver-mes="' + esc(perItem) + '">Ir al mes</button></td>' +
                    '</tr>';
            }).join('');

            renderCorreosSimulados(ctx);
        }

        function registrarCorreoSimulado(tipo, destinatario, asunto, extracto) {
            mutarPeriodoActual(function (per) {
                per.correosSimulados = per.correosSimulados || [];
                per.correosSimulados.unshift({
                    id: 'mail-' + Date.now(),
                    fecha: app.hoyIso(),
                    tipo: tipo,
                    destinatario: destinatario,
                    asunto: asunto,
                    extracto: extracto
                });
            });
        }

        function renderCorreosSimulados(ctx) {
            var box = $('mc-correos-panel');
            if (!box) return;
            var lista = (ctx && ctx.per && ctx.per.correosSimulados) || [];
            var head = '<div class="panel-head"><h2 id="mc-correos-titulo">Bandeja de avisos y correos contables</h2><span class="revisar-hoy-sub">Registro local de envíos y recordatorios</span></div>';
            if (!lista.length) {
                box.innerHTML = head + '<div class="detalle-vacio">Aún no hay avisos registrados en este período. Cuando envíes un recordatorio de cobro, una solicitud o descargues el paquete contable, aparecerá aquí.</div>';
                return;
            }
            box.innerHTML = head + '<div class="correos-lista">' + lista.map(function (m) {
                return '<div class="correo-item">' +
                    '<div class="correo-item-top"><strong>' + esc(m.asunto) + '</strong><span class="sello sello-guardada">' + esc(m.tipo || 'Aviso') + ' · ' + esc(m.fecha) + '</span></div>' +
                    '<span class="correo-meta">Para: ' + esc(m.destinatario) + '</span>' +
                    '<p class="correo-extracto">' + esc(m.extracto) + '</p>' +
                '</div>';
            }).join('') + '</div>';
        }

        // ---------------- ARCHIVOS Y EVENTOS ----------------
        function procesarArchivoCartola(file) {
            if (!file) return;
            if (estaCerrado()) { app.avisoGlobal('error', 'Este período está cerrado tributariamente por tu contador.'); return; }
            var nombre = file.name || '';
            var p = app.getPeriodo();

            if (/\.xlsx?$/i.test(nombre)) {
                var asegurarXlsx = root.XLSX
                    ? Promise.resolve(root.XLSX)
                    : new Promise(function (res, rej) {
                        var s = document.createElement('script');
                        s.src = '/assets/vendor/xlsx.full.min.js';
                        s.onload = function () { res(root.XLSX); };
                        s.onerror = function () { rej(new Error('xlsx')); };
                        document.head.appendChild(s);
                    });
                asegurarXlsx.then(function (XLSX) {
                    var fr = new FileReader();
                    fr.onload = function () {
                        try {
                            var wb = XLSX.read(new Uint8Array(fr.result), { type: 'array' });
                            var hoja = wb.Sheets[wb.SheetNames[0]];
                            var filas = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: false });
                            aplicarResultadoCartola(parsearCartolaFilas(filas, p));
                        } catch (e) {
                            app.avisoGlobal('error', 'No pudimos leer el archivo Excel de la cartola.');
                        }
                    };
                    fr.readAsArrayBuffer(file);
                }).catch(function () {
                    app.avisoGlobal('error', 'No pudimos cargar el lector de archivos Excel.');
                });
                return;
            }

            var frCsv = new FileReader();
            frCsv.onload = function () {
                aplicarResultadoCartola(parsearCartolaCsv(frCsv.result, p));
            };
            frCsv.readAsText(file, 'utf-8');
        }

        function aplicarResultadoCartola(res) {
            if (!res.ok) {
                app.avisoGlobal('error', res.error);
                return;
            }
            mutarPeriodoActual(function (per) {
                per.movimientos = res.movimientos;
                if (res.ultimoSaldo !== null) per.ultimoSaldoCartola = res.ultimoSaldo;
                per.fechaCartola = app.hoyIso();
            });
            app.avisoGlobal('ok', 'Cartola actualizada: ' + res.movimientos.length + ' movimientos listos para revisar.');
            redibujarVistaActiva();
        }

        function enlazarConciliacionItem(per, mov, tipoDestino, destinoId, tituloCustom) {
            var titulo = tituloCustom || '';
            if (tipoDestino === 'cxc') {
                var c = (per.cobranzas || []).filter(function (x) { return x.id === destinoId; })[0];
                if (c) { c.pagada = true; c.fechaPago = mov.fecha; titulo = c.razonSocial + ' · Factura ' + c.folio; }
            } else if (tipoDestino === 'cxp') {
                var p = (per.pagos || []).filter(function (x) { return x.id === destinoId; })[0];
                if (p) { p.pagada = true; p.fechaPago = mov.fecha; titulo = p.razonSocial + ' · Factura ' + p.folio; delete ui.seleccionPagos[p.id]; }
            } else if (tipoDestino === 'sueldos') {
                per.obligacionesConciliadas.sueldos = true;
                titulo = 'Nómina de sueldos líquidos';
            } else if (tipoDestino === 'previred') {
                per.obligacionesConciliadas.previred = true;
                titulo = 'Cotizaciones Previred';
            } else if (tipoDestino === 'f29') {
                per.obligacionesConciliadas.f29 = true;
                titulo = 'Impuestos F29';
            }
            mov.conciliadoCon = { tipoDestino: tipoDestino, destinoId: destinoId, titulo: titulo || 'Movimiento conciliado' };
        }

        function aplicarConciliacion(movId, tipoDestino, destinoId, tituloCustom) {
            if (estaCerrado()) return;
            mutarPeriodoActual(function (per) {
                var mov = (per.movimientos || []).filter(function (m) { return m.id === movId; })[0];
                if (!mov) return;
                enlazarConciliacionItem(per, mov, tipoDestino, destinoId, tituloCustom);
            });
            ui.movSeleccionadoId = null;
            redibujarVistaActiva();
        }

        function conciliarSugeridasMasivo() {
            if (estaCerrado()) return 0;
            var count = 0;
            var p = app.getPeriodo();
            var ob = obligacionesDelMes(p);
            mutarPeriodoActual(function (per) {
                var cruces = sugerirConciliacion(per.movimientos || [], {
                    cobranzas: per.cobranzas,
                    pagos: per.pagos,
                    obligacionesMes: ob
                });
                var usados = {};
                cruces.forEach(function (c) {
                    if (c.movimiento.conciliadoCon || !c.mejorMatch) return;
                    var key = c.mejorMatch.tipoDestino + '::' + c.mejorMatch.destinoId;
                    if (usados[key]) return;
                    usados[key] = true;
                    enlazarConciliacionItem(per, c.movimiento, c.mejorMatch.tipoDestino, c.mejorMatch.destinoId, c.mejorMatch.titulo);
                    count++;
                });
            });
            ui.movSeleccionadoId = null;
            if (count > 0) {
                app.avisoGlobal('ok', 'Conciliamos ' + count + (count === 1 ? ' movimiento sugerido automáticamente.' : ' movimientos sugeridos automáticamente.'));
            }
            redibujarVistaActiva();
            return count;
        }

        function crearYConciliarMovimiento(movId, nombre, folio, exento) {
            if (estaCerrado()) return;
            mutarPeriodoActual(function (per) {
                var mov = (per.movimientos || []).filter(function (m) { return m.id === movId; })[0];
                if (!mov || mov.conciliadoCon) return;
                var total = entero(mov.monto);
                var neto = exento ? total : Math.round(total / 1.19);
                var iva = exento ? 0 : Math.max(0, total - neto);
                var fol = folio || 'S/N';
                if (mov.tipo === 'abono') {
                    var idCxc = 'cxc-cart-' + Date.now();
                    per.cobranzas.unshift({
                        id: idCxc,
                        rut: '',
                        razonSocial: nombre,
                        folio: fol,
                        tipoDte: exento ? 34 : 33,
                        fecha: mov.fecha,
                        vencimiento: mov.fecha,
                        neto: neto,
                        iva: iva,
                        exento: !!exento,
                        monto: total,
                        telefono: '',
                        pagada: true,
                        fechaPago: mov.fecha,
                        origen: 'Cartola'
                    });
                    mov.conciliadoCon = { tipoDestino: 'cxc', destinoId: idCxc, titulo: nombre + ' · Doc. ' + fol };
                } else {
                    var idCxp = 'cxp-cart-' + Date.now();
                    per.pagos.unshift({
                        id: idCxp,
                        tipoDoc: 'cxp',
                        rut: '',
                        razonSocial: nombre,
                        folio: fol,
                        tipoDte: exento ? 34 : 33,
                        fecha: mov.fecha,
                        vencimiento: mov.fecha,
                        neto: neto,
                        iva: iva,
                        exento: !!exento,
                        monto: total,
                        banco: '',
                        tipoCuenta: '',
                        numeroCuenta: '',
                        correo: '',
                        pagada: true,
                        fechaPago: mov.fecha,
                        origen: 'Cartola'
                    });
                    mov.conciliadoCon = { tipoDestino: 'cxp', destinoId: idCxp, titulo: nombre + ' · Doc. ' + fol };
                }
            });
            ui.movSeleccionadoId = null;
            app.avisoGlobal('ok', 'Movimiento registrado en tu libro y conciliado con la cartola.');
            redibujarVistaActiva();
        }

        function deshacerConciliacion(movId) {
            if (estaCerrado()) return;
            mutarPeriodoActual(function (per) {
                var mov = (per.movimientos || []).filter(function (m) { return m.id === movId; })[0];
                if (!mov || !mov.conciliadoCon) return;
                var cc = mov.conciliadoCon;
                if (cc.tipoDestino === 'cxc') {
                    var c = (per.cobranzas || []).filter(function (x) { return x.id === cc.destinoId; })[0];
                    if (c) { c.pagada = false; c.fechaPago = ''; }
                } else if (cc.tipoDestino === 'cxp') {
                    var p = (per.pagos || []).filter(function (x) { return x.id === cc.destinoId; })[0];
                    if (p) { p.pagada = false; p.fechaPago = ''; }
                } else if (cc.tipoDestino === 'sueldos') per.obligacionesConciliadas.sueldos = false;
                else if (cc.tipoDestino === 'previred') per.obligacionesConciliadas.previred = false;
                else if (cc.tipoDestino === 'f29') per.obligacionesConciliadas.f29 = false;
                mov.conciliadoCon = null;
            });
            redibujarVistaActiva();
        }

        function abrirModalCobro(docId) {
            var ctx = datosPeriodoActual();
            var doc = (ctx.per.cobranzas || []).filter(function (c) { return c.id === docId; })[0];
            if (!doc) return;
            ui.cobroDocActivo = doc;
            var dlg = $('pm-cobro-dlg');
            $('pm-cobro-titulo').textContent = (esCotizacion(doc) ? 'Enviar Cotización ' : 'Cobrar Factura ') + doc.folio + ' · ' + doc.razonSocial;
            $('pm-cobro-tel').value = doc.telefono || '';
            $('pm-cobro-banco').value = ctx.emp.cuentaCobro.banco || '';
            $('pm-cobro-tipo').value = ctx.emp.cuentaCobro.tipoCuenta || 'corriente';
            $('pm-cobro-num').value = ctx.emp.cuentaCobro.numeroCuenta || '';
            if ($('pm-cobro-enlace')) $('pm-cobro-enlace').value = ctx.emp.cuentaCobro.enlacePago || '';
            if ($('pm-cobro-copiado')) $('pm-cobro-copiado').textContent = '';
            actualizarTextoModalCobro();
            if (dlg && dlg.showModal) dlg.showModal();
        }

        function actualizarTextoModalCobro() {
            if (!ui.cobroDocActivo) return;
            var est = app.getEstado();
            var rawEnlace = $('pm-cobro-enlace') ? $('pm-cobro-enlace').value.trim() : '';
            var normE = normalizarEnlacePago(rawEnlace);
            var cta = {
                banco: $('pm-cobro-banco').value.trim(),
                tipoCuenta: $('pm-cobro-tipo').value,
                numeroCuenta: $('pm-cobro-num').value.trim(),
                enlacePago: normE.ok ? normE.url : ''
            };
            if ($('pm-cobro-copiado')) {
                $('pm-cobro-copiado').textContent = (!normE.ok && rawEnlace) ? normE.error : '';
            }
            var msg = mensajeCobranza(ui.cobroDocActivo, est && est.empresa, cta);
            $('pm-cobro-texto').value = msg;
            var tel = $('pm-cobro-tel').value.replace(/[^\d]/g, '');
            $('pm-cobro-wa').href = 'https://wa.me/' + tel + '?text=' + encodeURIComponent(msg);
        }

        function abrirModalBancoProveedor(docId) {
            var ctx = datosPeriodoActual();
            var doc = (ctx.per.pagos || []).filter(function (p) { return p.id === docId; })[0];
            if (!doc) return;
            ui.provDocActivo = doc;
            $('pm-prov-titulo').textContent = 'Cuenta bancaria · ' + doc.razonSocial;
            $('pm-prov-banco').value = doc.banco || '';
            $('pm-prov-tipo').value = doc.tipoCuenta || 'corriente';
            $('pm-prov-num').value = doc.numeroCuenta || '';
            $('pm-prov-correo').value = doc.correo || '';
            var dlg = $('pm-prov-banco-dlg');
            if (dlg && dlg.showModal) dlg.showModal();
        }

        function abrirModalReapertura() {
            $('pm-reap-motivo').value = '';
            $('pm-reap-estado').textContent = '';
            var dlg = $('pm-reapertura-dlg');
            if (dlg && dlg.showModal) dlg.showModal();
        }

        function bajarTexto(nombre, contenido, mime) {
            var a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob(['\ufeff', contenido], { type: mime || 'text/csv;charset=utf-8' }));
            a.download = nombre;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
        }

        function redibujarVistaActiva() {
            var v = app.getVistaActual();
            if (v === 'flujo-caja') dibujarFlujoCaja();
            else if (v === 'cobranzas') dibujarCobranzas();
            else if (v === 'pagos') dibujarPagos();
            else if (v === 'conciliacion') dibujarConciliacion();
            else if (v === 'mi-contador') dibujarMiContador();
            else actualizarInsigniasYBanner();
        }

        function poblarSelectsBancos() {
            var opts = '<option value="">Selecciona banco…</option>' + BANCOS_CHILE.map(function (b) { return '<option value="' + esc(b) + '">' + esc(b) + '</option>'; }).join('');
            ['pag-f-banco', 'pm-cobro-banco', 'pm-prov-banco', 'mc-cobro-banco'].forEach(function (id) {
                var el = $(id);
                if (el) el.innerHTML = opts;
            });
            var optsProy = PROYECTOS_PYME.map(function (pr) { return '<option value="' + esc(pr) + '">' + esc(pr) + '</option>'; }).join('');
            ['cob-f-proyecto', 'pag-f-proyecto'].forEach(function (id) {
                var el = $(id);
                if (el) el.innerHTML = optsProy;
            });
        }

        function enlazarDesgloseIva(prefijo) {
            var netoEl = $(prefijo + '-f-neto');
            var ivaEl = $(prefijo + '-f-iva');
            var totalEl = $(prefijo + '-f-monto');
            var exentoEl = $(prefijo + '-f-exento');
            var notaEl = $(prefijo + '-desglose-nota');
            if (!netoEl || !ivaEl || !totalEl || !exentoEl) return function () {};

            var actualizando = false;
            var ultimoEditado = 'total';

            function textoPesos(n) { return n > 0 ? pesos(n) : ''; }
            function actualizarNota(exento) {
                if (!notaEl) return;
                notaEl.textContent = exento
                    ? 'Documento exento: IVA = $0, el Neto coincide con el Total.'
                    : 'Ingresa el Neto o el Total: recalculamos el 19% de IVA al instante.';
            }

            function desdeNeto() {
                if (actualizando) return;
                actualizando = true;
                ultimoEditado = 'neto';
                var neto = Math.max(0, entero(netoEl.value));
                var exento = !!exentoEl.checked;
                var iva = exento ? 0 : Math.round(neto * 0.19);
                var total = neto + iva;
                ivaEl.value = neto > 0 ? pesos(iva) : '';
                totalEl.value = textoPesos(total);
                actualizarNota(exento);
                actualizando = false;
            }

            function desdeTotal() {
                if (actualizando) return;
                actualizando = true;
                ultimoEditado = 'total';
                var total = Math.max(0, entero(totalEl.value));
                var exento = !!exentoEl.checked;
                var neto = exento ? total : Math.round(total / 1.19);
                var iva = exento ? 0 : Math.max(0, total - neto);
                netoEl.value = textoPesos(neto);
                ivaEl.value = total > 0 ? pesos(iva) : '';
                actualizarNota(exento);
                actualizando = false;
            }

            netoEl.addEventListener('input', desdeNeto);
            totalEl.addEventListener('input', desdeTotal);
            exentoEl.addEventListener('change', function () {
                if (ultimoEditado === 'neto' && entero(netoEl.value) > 0) desdeNeto();
                else desdeTotal();
            });

            return function limpiarDesglose() {
                actualizando = true;
                netoEl.value = '';
                ivaEl.value = '';
                totalEl.value = '';
                exentoEl.checked = false;
                ultimoEditado = 'total';
                actualizarNota(false);
                actualizando = false;
            };
        }

        function enlazarEventos() {
            poblarSelectsBancos();
            var resetDesgloseCob = enlazarDesgloseIva('cob');
            var resetDesglosePag = enlazarDesgloseIva('pag');

            // Banner global CERRADO_TRIBUTARIO
            var btnBannerReap = $('pm-cierre-solicitar');
            if (btnBannerReap) btnBannerReap.addEventListener('click', function () {
                app.navegar('mi-contador');
                setTimeout(abrirModalReapertura, 60);
            });

            // Flujo de caja: saldo manual + cartola
            $('fc-btn-saldo').addEventListener('click', function () {
                var ctx = datosPeriodoActual();
                $('pm-saldo-input').value = ctx.per.ultimoSaldoCartola !== null ? ctx.per.ultimoSaldoCartola : (ctx.per.saldoInicialManual || '');
                if ($('pm-saldo-dlg').showModal) $('pm-saldo-dlg').showModal();
            });
            $('pm-saldo-form').addEventListener('submit', function (e) {
                e.preventDefault();
                var monto = entero($('pm-saldo-input').value);
                mutarPeriodoActual(function (per) {
                    per.saldoInicialManual = monto;
                    per.ultimoSaldoCartola = monto;
                    per.fechaCartola = app.hoyIso();
                });
                $('pm-saldo-dlg').close();
                dibujarFlujoCaja();
            });
            $('pm-saldo-cerrar').addEventListener('click', function () { $('pm-saldo-dlg').close(); });

            $('fc-btn-subir-cartola').addEventListener('click', function () { $('fc-cartola-file').click(); });
            $('fc-dropzone').addEventListener('click', function () { $('fc-cartola-file').click(); });
            $('fc-dropzone').addEventListener('dragover', function (e) { e.preventDefault(); this.classList.add('arrastrando'); });
            $('fc-dropzone').addEventListener('dragleave', function () { this.classList.remove('arrastrando'); });
            $('fc-dropzone').addEventListener('drop', function (e) {
                e.preventDefault();
                this.classList.remove('arrastrando');
                var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
                if (f) procesarArchivoCartola(f);
            });
            $('fc-cartola-file').addEventListener('change', function () {
                if (this.files && this.files[0]) procesarArchivoCartola(this.files[0]);
                this.value = '';
            });
            $('fc-btn-cartola-demo').addEventListener('click', function () {
                var hoy = app.hoyIso();
                var csvDemo = [
                    'Fecha;Descripción;Cargo;Abono;Saldo',
                    sumarDias(hoy, -2) + ';ABONO CLIENTE FACTURA 1102;;749700;5435500',
                    sumarDias(hoy, -1) + ';TEF PROVEEDOR LACTEOS DEL SUR 9314;464100;;4971400',
                    hoy + ';COMISION MANTENCION CUENTA EMPRESA;8900;;4962500'
                ].join('\n');
                aplicarResultadoCartola(parsearCartolaCsv(csvDemo, app.getPeriodo()));
            });

            // Cobranzas
            function setTipoDocCob(tipo) {
                var esCot = tipo === 'cotizacion';
                if ($('cob-f-tipo')) $('cob-f-tipo').value = esCot ? 'cotizacion' : 'factura';
                if ($('cob-f-tipo-factura')) {
                    $('cob-f-tipo-factura').classList.toggle('activo', !esCot);
                    $('cob-f-tipo-factura').setAttribute('aria-checked', !esCot ? 'true' : 'false');
                }
                if ($('cob-f-tipo-cotizacion')) {
                    $('cob-f-tipo-cotizacion').classList.toggle('activo', esCot);
                    $('cob-f-tipo-cotizacion').setAttribute('aria-checked', esCot ? 'true' : 'false');
                }
                if ($('cob-cot-nota')) $('cob-cot-nota').hidden = !esCot;
                if ($('cob-form-titulo')) $('cob-form-titulo').textContent = esCot ? 'Crear cotización' : 'Registrar cuenta por cobrar';
                if ($('cob-f-folio-lbl')) $('cob-f-folio-lbl').textContent = esCot ? 'N° Cotización' : 'N° Factura / Folio';
                if ($('cob-f-folio')) $('cob-f-folio').placeholder = esCot ? 'COT-001' : '1120';
                if ($('cob-f-vence-lbl')) $('cob-f-vence-lbl').textContent = esCot ? 'Válida hasta' : 'Fecha vencimiento';
                if ($('cob-form-submit')) $('cob-form-submit').textContent = esCot ? 'Guardar cotización' : 'Guardar factura';
            }
            if ($('cob-f-tipo-factura')) $('cob-f-tipo-factura').addEventListener('click', function () { setTipoDocCob('factura'); });
            if ($('cob-f-tipo-cotizacion')) $('cob-f-tipo-cotizacion').addEventListener('click', function () { setTipoDocCob('cotizacion'); });

            $('cob-btn-nueva').addEventListener('click', function () {
                $('cob-form-panel').hidden = !$('cob-form-panel').hidden;
                if (!$('cob-form-panel').hidden) {
                    setTipoDocCob('factura');
                    resetDesgloseCob();
                    $('cob-f-fecha').value = app.hoyIso();
                    $('cob-f-vence').value = sumarDias(app.hoyIso(), 30);
                    $('cob-f-razon').focus();
                }
            });
            $('cob-form-cancelar').addEventListener('click', function () { $('cob-form-panel').hidden = true; });
            $('cob-form').addEventListener('submit', function (e) {
                e.preventDefault();
                if (estaCerrado()) return;
                var tipoDoc = $('cob-f-tipo') && $('cob-f-tipo').value === 'cotizacion' ? 'cotizacion' : 'factura';
                var razon = $('cob-f-razon').value.trim();
                var monto = entero($('cob-f-monto').value);
                var exento = !!($('cob-f-exento') && $('cob-f-exento').checked);
                var neto = $('cob-f-neto') && entero($('cob-f-neto').value) > 0
                    ? entero($('cob-f-neto').value)
                    : (exento ? monto : Math.round(monto / 1.19));
                var iva = exento ? 0 : Math.max(0, monto - neto);
                if (!razon || monto <= 0) {
                    $('cob-form-err').textContent = 'Ingresa la razón social del cliente y un monto mayor a cero.';
                    $('cob-form-err').hidden = false;
                    return;
                }
                $('cob-form-err').hidden = true;
                var rutRaw = $('cob-f-rut').value.trim();
                var folioDef = tipoDoc === 'cotizacion' ? ('COT-' + String(Date.now()).slice(-4)) : 'S/N';
                mutarPeriodoActual(function (per) {
                    per.cobranzas.unshift({
                        id: (tipoDoc === 'cotizacion' ? 'cot-man-' : 'cxc-man-') + Date.now(),
                        tipoDoc: tipoDoc,
                        rut: Rut() && rutRaw ? Rut().formatear(rutRaw) : rutRaw,
                        razonSocial: razon,
                        folio: $('cob-f-folio').value.trim() || folioDef,
                        tipoDte: exento ? 34 : 33,
                        fecha: $('cob-f-fecha').value || app.hoyIso(),
                        vencimiento: $('cob-f-vence').value || sumarDias(app.hoyIso(), 30),
                        neto: neto,
                        iva: iva,
                        exento: exento,
                        monto: monto,
                        proyecto: $('cob-f-proyecto') ? $('cob-f-proyecto').value : 'General / Casa Matriz',
                        telefono: $('cob-f-tel').value.trim(),
                        pagada: false,
                        fechaPago: '',
                        origen: 'Manual'
                    });
                });
                this.reset();
                setTipoDocCob('factura');
                resetDesgloseCob();
                $('cob-form-panel').hidden = true;
                dibujarCobranzas();
            });
            $('cob-btn-rcv').addEventListener('click', function () { $('cob-rcv-file').click(); });
            if ($('cob-btn-sii')) $('cob-btn-sii').addEventListener('click', function () { traerDelSii(); });
            if ($('pag-btn-sii')) $('pag-btn-sii').addEventListener('click', function () { traerDelSii(); });
            if ($('fc-sii-resumen')) {
                $('fc-sii-resumen').addEventListener('click', function (e) {
                    if (e.target.closest('#fc-btn-sii')) { siiEstado = null; traerDelSii(); }
                });
                $('fc-sii-resumen').addEventListener('change', function (e) {
                    if (e.target.id !== 'fc-sii-auto') return;
                    var activar = e.target.checked;
                    var hecho = mutarPeriodoActual(function (per, emp) { if (activar) emp.siiAuto = true; else delete emp.siiAuto; });
                    if (!hecho) { e.target.checked = !activar; return; }
                    app.avisoGlobal('ok', activar ? 'Listo: las ventas y compras del SII se actualizarán solas al entrar a Flujo de caja, Cobranzas o Pagos.' : 'Desactivamos la actualización automática. Puedes traer las facturas con el botón cuando quieras.');
                    if (activar) quizasLeerAuto();
                });
            }
            $('cob-rcv-file').addEventListener('change', function () {
                var f = this.files && this.files[0];
                if (!f) return;
                var fr = new FileReader();
                fr.onload = function () {
                    var res = importarRcvACobranzas(fr.result, { periodo: app.getPeriodo() });
                    if (!res.ok) { app.avisoGlobal('error', res.error); return; }
                    var fus = null;
                    mutarPeriodoActual(function (per) {
                        fus = agregarDocsRcv(per.cobranzas, res.items);
                        if (res.resumen && res.resumen.ivaDebito) per.puenteLocal.f29Resumen.ivaDebito = res.resumen.ivaDebito;
                    });
                    if (fus) app.avisoGlobal('ok', 'Agregamos ' + fus.agregados.length + ' documentos desde el RCV de Ventas del SII' + (fus.yaEstaban ? ' (' + fus.yaEstaban + ' ya estaban)' : '') + '.');
                    dibujarCobranzas();
                };
                fr.readAsText(f, 'utf-8');
                this.value = '';
            });
            document.addEventListener('click', function (e) {
                var bf = e.target.closest('[data-cob-filtro]');
                if (bf) { ui.filtroCobranzas = bf.getAttribute('data-cob-filtro'); dibujarCobranzas(); return; }
                var bp = e.target.closest('[data-cob-pasar]');
                if (bp && !estaCerrado()) {
                    var pid = bp.getAttribute('data-cob-pasar');
                    mutarPeriodoActual(function (per) {
                        var d = per.cobranzas.filter(function (c) { return c.id === pid; })[0];
                        if (d) { d.tipoDoc = 'factura'; d.pagada = false; }
                    });
                    if ($('cob-estado-msg')) {
                        $('cob-estado-msg').textContent = 'Cotización pasada a cuenta por cobrar.';
                        $('cob-estado-msg').hidden = false;
                    }
                    dibujarCobranzas();
                    return;
                }
                var be = e.target.closest('[data-cob-eliminar]');
                if (be && !estaCerrado()) {
                    var eid = be.getAttribute('data-cob-eliminar');
                    mutarPeriodoActual(function (per) {
                        per.cobranzas = (per.cobranzas || []).filter(function (c) { return c.id !== eid; });
                    });
                    dibujarCobranzas();
                    return;
                }
                var bpdf = e.target.closest('[data-cob-pdf]');
                if (bpdf) {
                    var pdfId = bpdf.getAttribute('data-cob-pdf');
                    var ctxP = datosPeriodoActual();
                    var docP = (ctxP.per.cobranzas || []).filter(function (c) { return c.id === pdfId; })[0];
                    if (docP) imprimirDocumentoCobro(docP);
                    return;
                }
                var ba = e.target.closest('[data-cob-accion]');
                if (ba) {
                    var id = ba.getAttribute('data-id'), acc = ba.getAttribute('data-cob-accion');
                    if (acc === 'cobrar') abrirModalCobro(id);
                    else if (acc === 'pagada' && !estaCerrado()) {
                        mutarPeriodoActual(function (per) {
                            var d = per.cobranzas.filter(function (c) { return c.id === id; })[0];
                            if (d) { d.pagada = true; d.fechaPago = app.hoyIso(); }
                        });
                        dibujarCobranzas();
                    } else if (acc === 'desmarcar' && !estaCerrado()) {
                        mutarPeriodoActual(function (per) {
                            var d = per.cobranzas.filter(function (c) { return c.id === id; })[0];
                            if (d) { d.pagada = false; d.fechaPago = ''; }
                        });
                        dibujarCobranzas();
                    }
                }
            });

            // Modal cobro WhatsApp / copiar
            function persistirCuentaCobroModal() {
                var rawEnlace = $('pm-cobro-enlace') ? $('pm-cobro-enlace').value.trim() : '';
                var normE = normalizarEnlacePago(rawEnlace);
                mutarPeriodoActual(function (per, emp) {
                    emp.cuentaCobro = {
                        banco: $('pm-cobro-banco').value.trim(),
                        tipoCuenta: $('pm-cobro-tipo').value,
                        numeroCuenta: $('pm-cobro-num').value.trim(),
                        correo: (emp.cuentaCobro && emp.cuentaCobro.correo) || '',
                        enlacePago: normE.ok ? normE.url : ((emp.cuentaCobro && emp.cuentaCobro.enlacePago) || '')
                    };
                    if (ui.cobroDocActivo) ui.cobroDocActivo.telefono = $('pm-cobro-tel').value.trim();
                });
            }
            ['pm-cobro-tel', 'pm-cobro-banco', 'pm-cobro-tipo', 'pm-cobro-num', 'pm-cobro-enlace'].forEach(function (id) {
                var el = $(id);
                if (!el) return;
                el.addEventListener('input', actualizarTextoModalCobro);
                el.addEventListener('change', actualizarTextoModalCobro);
            });
            $('pm-cobro-copiar').addEventListener('click', function () {
                persistirCuentaCobroModal();
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText($('pm-cobro-texto').value).catch(function () {});
                }
                $('pm-cobro-copiado').textContent = 'Mensaje copiado al portapapeles.';
            });
            if ($('pm-cobro-wa')) {
                $('pm-cobro-wa').addEventListener('click', function () { persistirCuentaCobroModal(); });
            }
            if ($('pm-cobro-registrar')) {
                $('pm-cobro-registrar').addEventListener('click', function () {
                    if (!ui.cobroDocActivo) return;
                    persistirCuentaCobroModal();
                    registrarCorreoSimulado(
                        'Cobranza',
                        ui.cobroDocActivo.razonSocial,
                        'Recordatorio de pago · Factura N° ' + (ui.cobroDocActivo.folio || 'S/N') + ' (' + pesos(ui.cobroDocActivo.monto) + ')',
                        $('pm-cobro-texto').value.slice(0, 140) + '…'
                    );
                    $('pm-cobro-copiado').textContent = 'Aviso guardado en tu Bandeja de avisos (Mi Contador).';
                });
            }
            $('pm-cobro-cerrar').addEventListener('click', function () { $('pm-cobro-dlg').close(); });

            // Guía RCV SII sin compartir claves
            var dlgRcvAyuda = $('pm-rcv-ayuda-dlg');
            if (dlgRcvAyuda) {
                ['cob-btn-rcv-ayuda', 'pag-btn-rcv-ayuda'].forEach(function (id) {
                    var btn = $(id);
                    if (btn) btn.addEventListener('click', function () { dlgRcvAyuda.showModal(); });
                });
                ['pm-rcv-ayuda-cerrar', 'pm-rcv-ayuda-listo'].forEach(function (id) {
                    var btn = $(id);
                    if (btn) btn.addEventListener('click', function () { dlgRcvAyuda.close(); });
                });
            }

            // Cuentas por pagar
            $('pag-btn-nueva').addEventListener('click', function () {
                $('pag-form-panel').hidden = !$('pag-form-panel').hidden;
                if (!$('pag-form-panel').hidden) {
                    resetDesglosePag();
                    $('pag-f-fecha').value = app.hoyIso();
                    $('pag-f-vence').value = sumarDias(app.hoyIso(), 30);
                    $('pag-f-razon').focus();
                }
            });
            $('pag-form-cancelar').addEventListener('click', function () { $('pag-form-panel').hidden = true; });
            $('pag-form').addEventListener('submit', function (e) {
                e.preventDefault();
                if (estaCerrado()) return;
                var razon = $('pag-f-razon').value.trim();
                var monto = entero($('pag-f-monto').value);
                var exento = !!($('pag-f-exento') && $('pag-f-exento').checked);
                var neto = $('pag-f-neto') && entero($('pag-f-neto').value) > 0
                    ? entero($('pag-f-neto').value)
                    : (exento ? monto : Math.round(monto / 1.19));
                var iva = exento ? 0 : Math.max(0, monto - neto);
                if (!razon || monto <= 0) {
                    $('pag-form-err').textContent = 'Ingresa la razón social del proveedor y un monto mayor a cero.';
                    $('pag-form-err').hidden = false;
                    return;
                }
                $('pag-form-err').hidden = true;
                var rutRaw = $('pag-f-rut').value.trim();
                var rutFmt = Rut() && rutRaw ? Rut().formatear(rutRaw) : rutRaw;
                var banco = $('pag-f-banco').value;
                var tipoCta = $('pag-f-tipo').value;
                var numCta = $('pag-f-num').value.trim();
                mutarPeriodoActual(function (per, emp) {
                    if (rutFmt && banco && numCta) emp.proveedoresBanco[rutFmt] = { banco: banco, tipoCuenta: tipoCta, numeroCuenta: numCta, correo: '' };
                    per.pagos.unshift({
                        id: 'cxp-man-' + Date.now(),
                        tipoDoc: 'cxp',
                        rut: rutFmt,
                        razonSocial: razon,
                        folio: $('pag-f-folio').value.trim() || 'S/N',
                        tipoDte: exento ? 34 : 33,
                        fecha: $('pag-f-fecha').value || app.hoyIso(),
                        vencimiento: $('pag-f-vence').value || sumarDias(app.hoyIso(), 30),
                        neto: neto,
                        iva: iva,
                        exento: exento,
                        monto: monto,
                        proyecto: $('pag-f-proyecto') ? $('pag-f-proyecto').value : 'General / Casa Matriz',
                        banco: banco,
                        tipoCuenta: tipoCta,
                        numeroCuenta: numCta,
                        correo: '',
                        pagada: false,
                        fechaPago: '',
                        origen: 'Manual'
                    });
                });
                this.reset();
                resetDesglosePag();
                $('pag-form-panel').hidden = true;
                dibujarPagos();
            });
            $('pag-btn-rcv').addEventListener('click', function () { $('pag-rcv-file').click(); });
            $('pag-rcv-file').addEventListener('change', function () {
                var f = this.files && this.files[0];
                if (!f) return;
                var fr = new FileReader();
                fr.onload = function () {
                    var ctx = datosPeriodoActual();
                    var res = importarRcvAPagos(fr.result, { periodo: app.getPeriodo(), cuentasProveedores: ctx.emp.proveedoresBanco });
                    if (!res.ok) { app.avisoGlobal('error', res.error); return; }
                    var fus = null;
                    mutarPeriodoActual(function (per) {
                        fus = agregarDocsRcv(per.pagos, res.items);
                        if (res.resumen && res.resumen.ivaCredito) per.puenteLocal.f29Resumen.ivaCredito = res.resumen.ivaCredito;
                    });
                    if (fus) app.avisoGlobal('ok', 'Agregamos ' + fus.agregados.length + ' facturas de proveedores desde el RCV de Compras' + (fus.yaEstaban ? ' (' + fus.yaEstaban + ' ya estaban)' : '') + '.');
                    dibujarPagos();
                };
                fr.readAsText(f, 'utf-8');
                this.value = '';
            });
            $('pag-sel-todas').addEventListener('change', function () {
                var marcar = this.checked;
                var ctx = datosPeriodoActual();
                (ctx.per.pagos || []).forEach(function (x) {
                    if (!x.pagada) {
                        if (marcar) ui.seleccionPagos[x.id] = true;
                        else delete ui.seleccionPagos[x.id];
                    }
                });
                dibujarPagos();
            });
            $('pag-filas').addEventListener('change', function (e) {
                if (e.target && e.target.classList.contains('pag-check')) {
                    var id = e.target.getAttribute('data-id');
                    if (e.target.checked) ui.seleccionPagos[id] = true;
                    else delete ui.seleccionPagos[id];
                    dibujarPagos();
                }
            });
            if ($('pag-cards')) {
                $('pag-cards').addEventListener('change', function (e) {
                    if (e.target && e.target.classList.contains('pag-check')) {
                        var id = e.target.getAttribute('data-id');
                        if (e.target.checked) ui.seleccionPagos[id] = true;
                        else delete ui.seleccionPagos[id];
                        dibujarPagos();
                    }
                });
            }
            $('pag-btn-nomina').addEventListener('click', function () {
                var ctx = datosPeriodoActual();
                var pendientes = (ctx.per.pagos || []).filter(function (x) { return !x.pagada; });
                var elegidos = pendientes.filter(function (x) { return !!ui.seleccionPagos[x.id]; });
                if (!elegidos.length) elegidos = pendientes;
                var nom = generarNominaProveedores(elegidos, { periodoNombre: app.nombrePeriodo(app.getPeriodo()) });
                var caja = $('pag-nomina-detalle');
                var listaOmit = nom.omitidos.length
                    ? '<ul>' + nom.omitidos.map(function (o) { return '<li>' + esc(o.nombre + ': ' + o.motivo) + '</li>'; }).join('') + '</ul>'
                    : '';
                if (!nom.incluidos) {
                    caja.hidden = false;
                    caja.innerHTML = '<p><strong>No pudimos armar la nómina:</strong> completa los datos bancarios de los proveedores seleccionados.</p>' + listaOmit;
                    return;
                }
                var period = app.getPeriodo();
                var ex = root.CLPymeExcel;
                ex.asegurarXlsx().then(function (XLSX) {
                    var res = generarNominaProveedoresXlsx(elegidos, { periodoNombre: app.nombrePeriodo(period) }, XLSX);
                    ex.descargarBytes('nomina-proveedores-' + period + '.xlsx', res.bytes);
                    caja.hidden = false;
                    caja.innerHTML = '<p><strong>Nómina descargada en Excel (.xlsx) con ' + nom.incluidos + (nom.incluidos === 1 ? ' factura' : ' facturas') + ' por ' + pesos(nom.total) + '.</strong> Revísala antes de cargarla en el portal empresa de tu banco.</p>' + listaOmit;
                }).catch(function () {
                    app.avisoGlobal('error', 'No pudimos generar la nómina en Excel (.xlsx).');
                });
            });
            document.addEventListener('click', function (e) {
                var pf = e.target.closest('[data-pag-filtro]');
                if (pf) { ui.filtroPagos = pf.getAttribute('data-pag-filtro'); dibujarPagos(); return; }
                var pa = e.target.closest('[data-pag-accion]');
                if (pa) {
                    var id = pa.getAttribute('data-id'), acc = pa.getAttribute('data-pag-accion');
                    if (acc === 'banco') abrirModalBancoProveedor(id);
                    else if (acc === 'pagada' && !estaCerrado()) {
                        mutarPeriodoActual(function (per) {
                            var d = per.pagos.filter(function (x) { return x.id === id; })[0];
                            if (d) { d.pagada = true; d.fechaPago = app.hoyIso(); delete ui.seleccionPagos[id]; }
                        });
                        dibujarPagos();
                    } else if (acc === 'desmarcar' && !estaCerrado()) {
                        mutarPeriodoActual(function (per) {
                            var d = per.pagos.filter(function (x) { return x.id === id; })[0];
                            if (d) { d.pagada = false; d.fechaPago = ''; }
                        });
                        dibujarPagos();
                    }
                }
            });
            $('pm-prov-form').addEventListener('submit', function (e) {
                e.preventDefault();
                if (!ui.provDocActivo) return;
                var b = $('pm-prov-banco').value, t = $('pm-prov-tipo').value, n = $('pm-prov-num').value.trim(), c = $('pm-prov-correo').value.trim();
                mutarPeriodoActual(function (per, emp) {
                    var doc = per.pagos.filter(function (x) { return x.id === ui.provDocActivo.id; })[0];
                    if (!doc) return;
                    doc.banco = b; doc.tipoCuenta = t; doc.numeroCuenta = n; doc.correo = c;
                    if (doc.rut) emp.proveedoresBanco[doc.rut] = { banco: b, tipoCuenta: t, numeroCuenta: n, correo: c };
                    per.pagos.forEach(function (otro) {
                        if (doc.rut && otro.rut === doc.rut && !otro.numeroCuenta) {
                            otro.banco = b; otro.tipoCuenta = t; otro.numeroCuenta = n; otro.correo = c;
                        }
                    });
                });
                $('pm-prov-banco-dlg').close();
                dibujarPagos();
            });
            $('pm-prov-cerrar').addEventListener('click', function () { $('pm-prov-banco-dlg').close(); });

            // Conciliacion
            $('conc-btn-cartola').addEventListener('click', function () { $('fc-cartola-file').click(); });
            if ($('conc-btn-masivo')) $('conc-btn-masivo').addEventListener('click', conciliarSugeridasMasivo);
            document.addEventListener('change', function (e) {
                if (e.target && e.target.id === 'conc-cr-exento') {
                    var box = $('conc-cr-desglose');
                    if (!box) return;
                    var total = entero(box.getAttribute('data-total'));
                    var exento = !!e.target.checked;
                    var neto = exento ? total : Math.round(total / 1.19);
                    var iva = exento ? 0 : Math.max(0, total - neto);
                    box.textContent = exento
                        ? 'Total: ' + pesos(total) + ' · Documento exento (IVA $0)'
                        : 'Total: ' + pesos(total) + ' · Neto: ' + pesos(neto) + ' + IVA: ' + pesos(iva);
                }
            });
            document.addEventListener('submit', function (e) {
                if (e.target && e.target.id === 'conc-crear-form') {
                    e.preventDefault();
                    var movId = e.target.getAttribute('data-mov-id');
                    var nombre = $('conc-cr-nombre') ? $('conc-cr-nombre').value.trim() : '';
                    var folio = $('conc-cr-folio') ? $('conc-cr-folio').value.trim() : '';
                    var exento = !!($('conc-cr-exento') && $('conc-cr-exento').checked);
                    if (!nombre) { if ($('conc-cr-nombre')) $('conc-cr-nombre').focus(); return; }
                    crearYConciliarMovimiento(movId, nombre, folio, exento);
                }
            });
            document.addEventListener('click', function (e) {
                var cf = e.target.closest('[data-conc-filtro]');
                if (cf) { ui.filtroConciliacion = cf.getAttribute('data-conc-filtro'); dibujarConciliacion(); return; }
                var rapido = e.target.closest('[data-conc-rapido]');
                if (rapido) {
                    e.stopPropagation();
                    aplicarConciliacion(rapido.getAttribute('data-conc-rapido'), rapido.getAttribute('data-tipo'), rapido.getAttribute('data-destino'));
                    return;
                }
                var aplicar = e.target.closest('[data-conc-aplicar]');
                if (aplicar) {
                    aplicarConciliacion(aplicar.getAttribute('data-conc-aplicar'), aplicar.getAttribute('data-tipo'), aplicar.getAttribute('data-destino'), aplicar.getAttribute('data-titulo'));
                    return;
                }
                var des = e.target.closest('[data-conc-deshacer]');
                if (des) {
                    e.stopPropagation();
                    deshacerConciliacion(des.getAttribute('data-conc-deshacer'));
                    return;
                }
                var card = e.target.closest('[data-conc-sel]');
                if (card) {
                    ui.movSeleccionadoId = card.getAttribute('data-conc-sel');
                    dibujarConciliacion();
                }
            });

            // Mi Contador y Cierre Tributario
            $('mc-estudio-form').addEventListener('submit', function (e) {
                e.preventDefault();
                mutarPeriodoActual(function (per, emp) {
                    emp.estudio = {
                        nombreEstudio: $('mc-est-nombre').value.trim(),
                        contadorNombre: $('mc-est-contador').value.trim(),
                        correo: $('mc-est-correo').value.trim(),
                        telefono: $('mc-est-telefono').value.trim()
                    };
                    emp.regimen = $('mc-regimen').value;
                    emp.cuentaCobro = {
                        banco: $('mc-cobro-banco').value,
                        tipoCuenta: $('mc-cobro-tipo').value,
                        numeroCuenta: $('mc-cobro-numero').value.trim(),
                        correo: $('mc-cobro-correo').value.trim(),
                        enlacePago: (emp.cuentaCobro && emp.cuentaCobro.enlacePago) || ''
                    };
                    per.puenteLocal.regimen = emp.regimen;
                    per.puenteLocal.estudio = emp.estudio;
                });
                $('mc-estudio-estado').textContent = 'Datos de estudio y cuenta de cobro guardados.';
                dibujarMiContador();
            });

            $('mc-cierre-panel').addEventListener('click', function (e) {
                if (e.target.closest('#mc-btn-solicitar-reapertura')) {
                    abrirModalReapertura();
                    return;
                }
                if (e.target.closest('#mc-btn-simular-toggle')) {
                    var p = app.getPeriodo();
                    var actualmenteCerrado = estaCerrado(p);
                    mutarPeriodoActual(function (per) {
                        per.puenteLocal.cerradoTributario = !actualmenteCerrado;
                        per.puenteLocal.fechaCierre = !actualmenteCerrado ? app.hoyIso() : '';
                    });
                    // Si existe el registro en cl-suite-contable en el mismo navegador, tambien lo sincroniza
                    try {
                        var suite = leerSuiteLocalStorage();
                        var est = app.getEstado();
                        var nombreNorm = normalizarTexto(est && est.empresa && est.empresa.razonSocial);
                        Object.keys(suite).forEach(function (k) {
                            var partes = k.split('::');
                            if (partes[1] === p && normalizarTexto(partes[0]) === nombreNorm) {
                                suite[k].cerradoTributario = !actualmenteCerrado;
                                suite[k].fechaCierre = !actualmenteCerrado ? app.hoyIso() : '';
                            }
                        });
                        window.localStorage.setItem(K_SUITE_CONTABLE, JSON.stringify(suite));
                    } catch (err) { /* local */ }
                    dibujarMiContador();
                }
            });

            $('mc-historial-filas').addEventListener('click', function (e) {
                var b = e.target.closest('[data-mc-ver-mes]');
                if (!b) return;
                app.cambiarPeriodo(b.getAttribute('data-mc-ver-mes'));
                dibujarMiContador();
                window.scrollTo(0, 0);
            });

            $('mc-btn-exportar-contador').addEventListener('click', function () {
                var p = app.getPeriodo();
                var est = app.getEstado();
                var ctx = datosPeriodoActual(p);
                var lab = app.resumenLaboralMes(p);
                var paquete = {
                    tipo: 'paquete-colaborativo-pyme-contador',
                    version: '1.0.0',
                    generadoEn: new Date().toISOString(),
                    periodo: p,
                    empresa: est && est.empresa,
                    regimen: ctx.emp.regimen,
                    resumenLaboral: lab,
                    cobranzas: ctx.per.cobranzas,
                    pagos: ctx.per.pagos,
                    movimientosBancarios: ctx.per.movimientos
                };
                bajarTexto('paquete-contador-' + p + '.json', JSON.stringify(paquete, null, 2), 'application/json');
                var dest = (ctx.emp && ctx.emp.estudio && ctx.emp.estudio.contadorNombre) || 'Tu contador';
                registrarCorreoSimulado('Contabilidad', dest, 'Paquete mensual ' + app.nombrePeriodo(p) + ' descargado para estudio', 'Incluye cobranzas, pagos a proveedores, cartola y resumen laboral.');
                app.avisoGlobal('ok', 'Descargamos el paquete del mes para tu contador.');
                dibujarMiContador();
            });

            $('pm-reap-form').addEventListener('submit', function (e) {
                e.preventDefault();
                var motivo = $('pm-reap-motivo').value.trim();
                if (motivo.length < 5) {
                    $('pm-reap-estado').textContent = 'Explica brevemente qué necesitas corregir para que tu contador lo evalúe.';
                    return;
                }
                var ctxReap = datosPeriodoActual();
                mutarPeriodoActual(function (per) {
                    per.puenteLocal.solicitudesReapertura = per.puenteLocal.solicitudesReapertura || [];
                    per.puenteLocal.solicitudesReapertura.unshift({
                        fecha: app.hoyIso(),
                        motivo: motivo
                    });
                });
                var destReap = (ctxReap.emp && ctxReap.emp.estudio && ctxReap.emp.estudio.contadorNombre) || 'Estudio contable';
                registrarCorreoSimulado('Reapertura', destReap, 'Solicitud de reapertura período ' + app.nombrePeriodo(app.getPeriodo()), motivo);
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    var est = app.getEstado();
                    var borrador = 'Solicitud de reapertura período ' + app.nombrePeriodo(app.getPeriodo()) +
                        ' · ' + ((est && est.empresa && est.empresa.razonSocial) || 'Empresa') +
                        ': ' + motivo;
                    navigator.clipboard.writeText(borrador).catch(function () {});
                }
                $('pm-reapertura-dlg').close();
                app.avisoGlobal('ok', 'Solicitud de reapertura registrada y copiada para enviar a tu contador.');
                dibujarMiContador();
            });
            $('pm-reap-cerrar').addEventListener('click', function () { $('pm-reapertura-dlg').close(); });
        }

        enlazarEventos();

        return {
            dibujarFlujoCaja: dibujarFlujoCaja,
            dibujarCobranzas: dibujarCobranzas,
            dibujarPagos: dibujarPagos,
            dibujarConciliacion: dibujarConciliacion,
            dibujarMiContador: dibujarMiContador,
            actualizarInsigniasYBanner: actualizarInsigniasYBanner,
            redibujarVistaActiva: redibujarVistaActiva,
            estaCerrado: estaCerrado,
            tieneDatos: tieneDatos,
            cargar: cargar,
            cierrePendiente: cierrePendiente,
            // Al eliminar la cuenta: se borra la copia de sus empresas en este navegador (no la de otras cuentas)
            olvidarCopiaLocal: function () {
                var est = app.getEstado();
                if (!est) return;
                var ids = (est.empresas || []).map(function (e) { return e.id; }).concat(est.empresaId ? [est.empresaId] : []).filter(Boolean);
                var claves = ids.slice();
                (est.empresas || []).concat(est.empresa ? [est.empresa] : []).forEach(function (e) { if (e && e.rut) claves.push(String(e.rut).replace(/\D/g, '')); });
                try {
                    var raiz = leerLocal();
                    claves.forEach(function (k) { if (k) delete raiz[k]; });
                    if (Object.keys(raiz).length) window.localStorage.setItem(K_FINANZAS, JSON.stringify(raiz));
                    else window.localStorage.removeItem(K_FINANZAS);
                    var m = leerMigradas();
                    Object.keys(m).forEach(function (k) { if (ids.indexOf(k.split(':')[0]) >= 0) delete m[k]; });
                    if (Object.keys(m).length) window.localStorage.setItem(K_FINANZAS_MIGRADAS, JSON.stringify(m));
                    else window.localStorage.removeItem(K_FINANZAS_MIGRADAS);
                } catch (e) { /* sin almacenamiento */ }
            },
            limpiarEjemplo: limpiarEjemplo
        };
    }

    var api = {
        BANCOS_CHILE: BANCOS_CHILE,
        TIPOS_CUENTA: TIPOS_CUENTA,
        REGIMENES: REGIMENES,
        parsearCartolaFilas: parsearCartolaFilas,
        parsearCartolaCsv: parsearCartolaCsv,
        estadoVencimiento: estadoVencimiento,
        importarRcvACobranzas: importarRcvACobranzas,
        importarRcvAPagos: importarRcvAPagos,
        mensajeCobranza: mensajeCobranza,
        generarNominaProveedores: generarNominaProveedores,
        generarNominaProveedoresXlsx: generarNominaProveedoresXlsx,
        sugerirConciliacion: sugerirConciliacion,
        explicarDiferenciaConciliacion: explicarDiferenciaConciliacion,
        resumenPorProyecto: resumenPorProyecto,
        calcularFlujoCaja: calcularFlujoCaja,
        resolverPuenteContable: resolverPuenteContable,
        semillaEjemploFinanzas: semillaEjemploFinanzas,
        jsonEstable: jsonEstable,
        baseConDatos: baseConDatos,
        periodoConDatos: periodoConDatos,
        decidirSubida: decidirSubida,
        crearColaGuardado: crearColaGuardado,
        montarUI: montarUI,
        version: '1.0.0'
    };

    if (esNode) module.exports = api;
    else root.CLPymeFinanzas = api;
})(typeof window !== 'undefined' ? window : this);
