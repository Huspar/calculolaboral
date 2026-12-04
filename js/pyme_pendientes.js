/*
 * CalculoLaboral · pendientes del mes del Asistente Pyme (v1.6.0). Funciona en el navegador (window.CLPymePendientes) y en Node.
 *
 *   pendientes(estado, { hoy: 'AAAA-MM-DD', P: parametros, F: feriados, ultimoRespaldo: 'ISO' | null, liquidaciones: { periodo, registros: [{ trabajadorId, emitida }] } })
 *   periodoLiquidacion(hoy) → { periodo, cuando: 'anterior' | 'actual' } | null   (el mes cuyas liquidaciones se cargan para el aviso)
 *     → [{ id, nivel: 'urgente' | 'aviso' | 'info', titulo, texto, accion? }]   (ordenados: urgente, aviso, info)
 *
 * Solo avisos que se pueden calcular con certeza a partir de la ficha: nada de montos de Previred ni de decisiones legales.
 * Ingreso mínimo (art. 44): proporcional solo en jornada parcial de hasta 30 horas (art. 40 bis), como el motor de
 * liquidaciones. Se avisa también cuando el mínimo de uno de los dos meses siguientes ya está cargado y sube.
 * Licencias médicas de la ficha (js/pyme_ausencias.js): plazo de 3 días hábiles para tramitarlas (art. 13 DS 3/1984) mientras corre.
 * Ley Karin (art. 211-A, Ley 21.643): un aviso agrupado con quienes no tienen anotada la entrega del protocolo de prevención.
 * Reajuste por IPC pactado en el contrato (ficha: reajusteIPC 'semestral' | 'anual' y reajusteMes 1-12): aviso en el mes que
 * corresponde, sin calcular el IPC (lo publica el INE).
 * «Primeros pasos SII» (estado.rutaSii, js/ruta_sii_pasos.js): plazo del F29 del mes anterior desde 7 días antes, si la persona
 * respondió si tiene factura electrónica, y las consultas al SII cuya fecha para insistir ya llegó.
 * Cada aviso dice en qué norma se apoya. Los plazos de cotizaciones se muestran con la advertencia de confirmarlos en Previred
 * (fuentes secundarias; ver docs/asistente-pyme.md, sección 8).
 */
(function (root) {
    'use strict';

    var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    var ORDEN = { urgente: 0, aviso: 1, info: 2 };
    var AUS = typeof module !== 'undefined' && module.exports ? require('./pyme_ausencias.js') : root.CLPymeAusencias;
    // «Primeros pasos SII» se carga después en el navegador: se busca al calcular
    var RS_NODE = typeof module !== 'undefined' && module.exports ? require('./ruta_sii_pasos.js') : null;
    function rutaSii() { return RS_NODE || root.CLRutaSii || null; }
    var DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

    function aMs(iso) { var a = iso.split('-'); return Date.UTC(+a[0], +a[1] - 1, +a[2]); }
    function dias(desde, hasta) { return Math.round((aMs(hasta) - aMs(desde)) / 86400000); }
    function sumarDias(iso, n) { var d = new Date(aMs(iso) + n * 86400000); return d.getUTCFullYear() + '-' + dos(d.getUTCMonth() + 1) + '-' + dos(d.getUTCDate()); }
    // Plazo para registrar el contrato en Mi DT si se firmó el día de ingreso (arts. 9 y 9 bis): 15 días desde la firma
    function plazoRegistroDT(fechaIngreso) { return sumarDias(fechaIngreso, 15); }
    function pesos(n) { return '$' + Math.round(n).toLocaleString('es-CL'); }
    function fechaLarga(iso) { var a = iso.split('-'); return +a[2] + ' de ' + MESES[+a[1] - 1]; }
    function plural(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }
    function dos(n) { return n < 10 ? '0' + n : String(n); }

    // Años completos entre dos fechas
    function anios(desde, hasta) {
        var d = desde.split('-').map(Number), h = hasta.split('-').map(Number);
        var n = h[0] - d[0];
        if (h[1] < d[1] || (h[1] === d[1] && h[2] < d[2])) n--;
        return Math.max(0, n);
    }

    // Mes de remuneración que toca preparar: hasta el día 10 el mes anterior; desde el 25 el mes en curso; entre medio, ninguno.
    function periodoLiquidacion(hoy) {
        var a = hoy.split('-').map(Number);
        if (a[2] <= 10) {
            var m = a[1] - 1, y = a[0];
            if (m < 1) { m = 12; y--; }
            return { periodo: y + '-' + dos(m), cuando: 'anterior' };
        }
        if (a[2] >= 25) return { periodo: hoy.slice(0, 7), cuando: 'actual' };
        return null;
    }
    function nombreMes(p) { var a = p.split('-'); return MESES[+a[1] - 1] + ' ' + a[0]; }
    var JORNADA_PARCIAL = 30; // art. 40 bis
    function minimoPara(t, vig) {
        var j = Number(t.jornadaHoras) || vig.jornadaMaxima;
        return j <= JORNADA_PARCIAL ? Math.round(vig.imm * j / vig.jornadaMaxima) : vig.imm;
    }
    function sumarMes(periodo, n) {
        var a = periodo.split('-').map(Number), x = a[0] * 12 + (a[1] - 1) + n;
        return Math.floor(x / 12) + '-' + dos(x % 12 + 1);
    }
    // Meses del año en que toca el reajuste pactado: semestral → el mes indicado y seis meses después
    function tocaReajuste(t, periodo) {
        var m = Number(t.reajusteMes), mes = +periodo.slice(5, 7);
        if (!(m >= 1 && m <= 12) || (t.reajusteIPC !== 'semestral' && t.reajusteIPC !== 'anual')) return false;
        if (t.fechaIngreso && t.fechaIngreso.slice(0, 7) >= periodo) return false; // recién ingresado: aún no hay período que reajustar
        return mes === m || (t.reajusteIPC === 'semestral' && mes === ((m + 5) % 12) + 1);
    }

    function pendientes(estado, opciones) {
        var hoy = opciones.hoy, P = opciones.P, F = opciones.F;
        var lista = [];
        function agregar(id, nivel, titulo, texto, accion) { lista.push({ id: id, nivel: nivel, titulo: titulo, texto: texto, accion: accion || null }); }

        if (!estado || !estado.empresa) {
            agregar('empresa', 'info', 'Completa los datos de tu empresa', 'Se usan en el membrete de las liquidaciones y de los documentos. Es el primer paso.', { tipo: 'empresa' });
            return ordenar(lista);
        }
        var activos = (estado.trabajadores || []).filter(function (t) { return t.activo; });
        if (!estado.trabajadores || !estado.trabajadores.length) {
            agregar('trabajador-nuevo', 'info', 'Agrega a tu primer trabajador', 'Con sus datos guardados puedes emitir su liquidación y sus documentos sin volver a escribirlos.', { tipo: 'trabajador-nuevo' });
        }

        var periodo = hoy.slice(0, 7);
        // Solo dentro de los meses verificados: fuera de ellos el ingreso mínimo ya puede haberse reajustado
        var vig = P && P.vigenciaDe && periodo >= P.PRIMER_MES && periodo <= P.ULTIMO_MES ? P.vigenciaDe(periodo) : null;

        activos.forEach(function (t) {
            var acc = { tipo: 'trabajador', id: t.id };
            if (!t.fechaIngreso) {
                agregar('ingreso-' + t.id, 'aviso', t.nombre + ': falta la fecha de ingreso', 'Se necesita para el certificado de antigüedad, las vacaciones y el finiquito.', acc);
            }
            if (!t.sueldoBase) {
                agregar('sueldo-' + t.id, 'aviso', t.nombre + ': falta el sueldo base', 'Sin el sueldo base no se puede calcular la liquidación.', acc);
            } else if (vig && vig.imm) {
                var minimo = minimoPara(t, vig), anexo = { tipo: 'documento', id: t.id, doc: 'anexo_contrato' };
                if (t.sueldoBase < minimo) {
                    agregar('minimo-' + t.id, 'aviso', t.nombre + ': sube su sueldo al ingreso mínimo',
                        'Sube su sueldo a ' + pesos(minimo) + ' con un anexo de contrato: el sueldo base actual (' + pesos(t.sueldoBase) + ') es menor que el ingreso mínimo de ' + pesos(vig.imm) + ' para jornada completa' +
                        (minimo !== vig.imm ? ' (' + pesos(minimo) + ' proporcional a sus ' + t.jornadaHoras + ' horas)' : '') +
                        ' (art. 44). Pagar bajo el mínimo expone a multa de la Dirección del Trabajo (1 a 10 UTM en micro y pequeña empresa, art. 506); hay excepciones para menores de 18 y mayores de 65 años.', anexo);
                } else {
                    // El mínimo de uno de los dos meses siguientes ya está cargado y sube: aviso anticipado
                    for (var k = 1; k <= 2; k++) {
                        var px = sumarMes(periodo, k);
                        if (px > P.ULTIMO_MES) break;
                        var vx = P.vigenciaDe(px);
                        if (vx && vx.imm > vig.imm) {
                            var minx = minimoPara(t, vx);
                            if (t.sueldoBase < minx) {
                                agregar('minimo-prox-' + t.id, 'aviso', t.nombre + ': el ingreso mínimo sube en ' + nombreMes(px),
                                    'Desde las remuneraciones de ' + nombreMes(px) + ' el ingreso mínimo es ' + pesos(vx.imm) + (minx !== vx.imm ? ' (' + pesos(minx) + ' para su jornada parcial)' : '') +
                                    ' y su sueldo base es ' + pesos(t.sueldoBase) + '. Prepara el anexo con el nuevo sueldo (art. 44).', anexo);
                            }
                            break;
                        }
                    }
                }
            }
            // Licencia recién registrada: plazo para tramitarla
            ((t.ausencias) || []).forEach(function (a) {
                if (a.tipo !== 'licencia' || !AUS || a.desde > hoy) return;
                var plazo = AUS.plazoTramite(a, F);
                if (!plazo || hoy > plazo) return;
                var resta = dias(hoy, plazo);
                agregar('licencia-' + t.id + '-' + a.desde, resta <= 1 ? 'urgente' : 'aviso', t.nombre + ': tramita su licencia médica',
                    'Completa y envía la licencia en el portal de licencias antes del ' + fechaLarga(plazo) + (resta === 0 ? ' (vence hoy)' : '') +
                    ' si la recibiste el ' + fechaLarga(a.desde) + ' (plazo: 3 días hábiles, art. 13 del DS 3 de 1984). Si la envías fuera de plazo, el subsidio lo paga la empresa y no la ISAPRE ni FONASA (art. 56).', { tipo: 'trabajador', id: t.id });
            });
            if (tocaReajuste(t, periodo)) {
                agregar('reajuste-' + t.id, 'aviso', t.nombre + ': reajuste por IPC pactado',
                    'Su contrato tiene un reajuste ' + (t.reajusteIPC === 'semestral' ? 'semestral' : 'anual') + ' según el IPC que corresponde este mes. Revisa la variación del IPC de los últimos ' +
                    (t.reajusteIPC === 'semestral' ? '6' : '12') + ' meses en el INE (ine.gob.cl), actualiza el sueldo base en la ficha y deja el cambio por escrito si tu contrato lo pide.', acc);
            }

            if (t.contrato === 'plazo_fijo' && t.fechaTerminoPlazo) {
                var faltan = dias(hoy, t.fechaTerminoPlazo);
                var apoyo = ' Si sigue trabajando después de esa fecha o se renueva por segunda vez, pasa a contrato indefinido (art. 159 N°4 del Código del Trabajo).' +
                    ' Si termina, entrega la carta de aviso y registra el término en Mi DT dentro de los 3 días hábiles siguientes (arts. 162 y 9 bis).';
                var reno = t.renovaciones >= 1 ? ' Ya tiene ' + plural(t.renovaciones, 'renovación', 'renovaciones') + '.' : '';
                if (faltan < 0) {
                    agregar('plazo-' + t.id, 'urgente', t.nombre + ': el plazo fijo ya venció', 'Venció el ' + fechaLarga(t.fechaTerminoPlazo) + ' (hace ' + plural(-faltan, 'día', 'días') + ').' + apoyo, acc);
                } else if (faltan <= 30) {
                    agregar('plazo-' + t.id, faltan <= 7 ? 'urgente' : 'aviso', t.nombre + ': el plazo fijo vence ' + (faltan === 0 ? 'hoy' : 'en ' + plural(faltan, 'día', 'días')),
                        'Vence el ' + fechaLarga(t.fechaTerminoPlazo) + '.' + reno + apoyo, acc);
                }
            }

            // Registro del contrato en Mi DT: se firma dentro de 15 días desde el ingreso (art. 9) y se registra dentro de 15 días desde la firma (art. 9 bis)
            if (t.fechaIngreso) {
                var desdeIngreso = dias(t.fechaIngreso, hoy);
                if (desdeIngreso >= -7 && desdeIngreso <= 30) {
                    var limite = plazoRegistroDT(t.fechaIngreso), restanReg = dias(hoy, limite);
                    // Si el panel pasó los documentos emitidos y aún no hay contrato, la acción lleva a emitirlo
                    var docs = opciones.documentos, sinContrato = Array.isArray(docs) && !docs.some(function (d) { return d.trabajadorId === t.id && d.tipo === 'contrato'; });
                    agregar('registro-' + t.id, restanReg <= 5 ? 'aviso' : 'info', t.nombre + ': ' + (sinContrato ? 'contrato y registro en Mi DT' : 'registra su contrato en Mi DT'),
                        'Registra el contrato firmado en Mi DT: ' +
                        (restanReg >= 0
                            ? 'si se firmó al ingresar (' + fechaLarga(t.fechaIngreso) + '), el plazo vence el ' + fechaLarga(limite) + (restanReg === 0 ? ' (hoy).' : '.')
                            : 'si se firmó al ingresar, el plazo venció el ' + fechaLarga(limite) + '.') +
                        ' La ley da 15 días desde el ingreso para firmarlo y 15 días desde la firma para subirlo (arts. 9 y 9 bis), o hay riesgo de multa en la DT (1 a 10 UTM en micro y pequeña empresa, art. 506).' +
                        (sinContrato ? ' Puedes emitir el contrato desde el asistente con su ficha.' : ' Si ya lo registraste, no necesitas hacer nada.'), sinContrato ? { tipo: 'documento', id: t.id, doc: 'contrato' } : { tipo: 'midt', id: t.id });
                }
            }

            if (t.fechaIngreso || t.aniosOtrosEmpleadores) {
                var total = (t.fechaIngreso ? anios(t.fechaIngreso, hoy) : 0) + (t.aniosOtrosEmpleadores || 0);
                var extra = total >= 10 ? Math.floor((total - 10) / 3) : 0;
                if (extra > 0) {
                    agregar('progresivo-' + t.id, 'info', t.nombre + ': tiene ' + plural(extra, 'día adicional', 'días adicionales') + ' de vacaciones',
                        'Con ' + total + ' años de trabajo (incluyendo años en otros empleadores, hasta 10) suma ' + plural(extra, 'día hábil adicional', 'días hábiles adicionales') + ' de vacaciones al año por feriado progresivo (art. 68).', acc);
                }
            }
        });

        // Ley Karin: protocolo de prevención dado a conocer a cada trabajador (art. 211-A). Rige hoy y su falta se multa (art. 506): va como aviso, no como información
        var sinKarin = activos.filter(function (t) { return !t.karinEntrega; });
        if (sinKarin.length) {
            agregar('karin', 'aviso', 'Ley Karin: registra la entrega del protocolo',
                'Anota en la ficha de ' + sinKarin.map(function (t) { return t.nombre; }).join(', ') +
                ' cuándo entregaste el protocolo contra el acoso y la violencia en el trabajo (art. 211-A del Código del Trabajo). No acreditar su entrega expone a multa de la Dirección del Trabajo (1 a 10 UTM en micro y pequeña empresa, art. 506).', { tipo: 'trabajador', id: sinKarin[0].id });
        }

        // Ley 21.719: solicitudes ARCOP próximas a vencer o vencidas, brechas abiertas y anexos de trabajadores
        var dp = estado.datosLey21719 || {};
        (dp.solicitudesArcop || []).forEach(function (s) {
            if (s.estado !== 'pendiente' || !s.fechaRecepcion) return;
            var vence = sumarDias(s.fechaRecepcion, s.prorroga ? 60 : 30);
            var restan = dias(hoy, vence);
            if (restan > 7) return;
            var titulo = restan < 0
                ? 'Solicitud ARCOP vencida (hace ' + plural(-restan, 'día', 'días') + ')'
                : restan === 0
                    ? 'Solicitud ARCOP vence hoy'
                    : 'Solicitud ARCOP por vencer (' + plural(restan, 'día restante', 'días restantes') + ')';
            agregar('arcop-' + s.id, 'urgente', titulo,
                s.nombre + ' pidió ' + s.derecho + ' sobre sus datos personales. Responde dentro de 30 días corridos (art. 11 de la Ley 21.719) para evitar reclamos o sanciones.',
                { tipo: 'datos-personales', tab: 'arcop' });
        });
        (dp.brechas || []).forEach(function (b) {
            if (b.estado !== 'abierta') return;
            agregar('brecha-' + b.id, 'urgente', 'Incidente de datos abierto (reportar sin dilaciones indebidas)',
                'Revisa las medidas adoptadas y evalúa si corresponde notificar a la Agencia de Protección de Datos (art. 14 sexies, Ley 21.719).',
                { tipo: 'datos-personales', tab: 'brechas' });
        });
        if (hoy >= '2026-11-01' && activos.length) {
            var sinAnexoDatos = activos.filter(function (t) { return !t.anexoDatosEntrega; });
            if (sinAnexoDatos.length) {
                // La Ley 21.719 rige desde el 15-oct-2027 (Ley 21.855): hasta 3 meses antes es información, después pasa a aviso
                agregar('anexo-datos', hoy >= '2027-07-15' ? 'aviso' : 'info', plural(sinAnexoDatos.length, 'trabajador', 'trabajadores') + ' sin anexo de datos personales (Ley 21.719)',
                    'Emite y firma el anexo de uso de datos laborales con ' + sinAnexoDatos.map(function (t) { return t.nombre; }).join(', ') + ' para anticipar la vigencia de la Ley 21.719 (vigente desde el 15 de octubre de 2027, Ley N° 21.855).',
                    { tipo: 'datos-personales', tab: 'trabajadores' });
            }
        }

        // Liquidaciones del mes sin emitir (solo si el panel cargó los meses de ese periodo)
        var liq = opciones.liquidaciones, toca = periodoLiquidacion(hoy);
        if (liq && toca && liq.periodo === toca.periodo && P && toca.periodo >= P.PRIMER_MES && toca.periodo <= (P.ULTIMO_MES_EXTENDIDO || P.ULTIMO_MES)) {
            var finMes = toca.periodo + '-31';
            var emitidas = {};
            (liq.registros || []).forEach(function (r) { if (r.emitida) emitidas[r.trabajadorId] = true; });
            var sin = activos.filter(function (t) { return (!t.fechaIngreso || t.fechaIngreso <= finMes) && !emitidas[t.id]; });
            if (sin.length) {
                agregar('liquidaciones', toca.cuando === 'anterior' ? 'aviso' : 'info', 'Liquidaciones de ' + nombreMes(toca.periodo) + ' sin emitir',
                    plural(sin.length, 'trabajador', 'trabajadores') + ' sin liquidación emitida: ' + sin.map(function (t) { return t.nombre; }).join(', ') + '.', { tipo: 'liquidaciones', periodo: toca.periodo });
            }
        }

        // Cotizaciones del mes anterior: del día 1 al 13 de cada mes
        var diaHoy = +hoy.slice(8, 10);
        if (diaHoy <= 13 && activos.length) {
            var a = hoy.split('-').map(Number), mesAnt = a[1] === 1 ? 12 : a[1] - 1, anioAnt = a[1] === 1 ? a[0] - 1 : a[0];
            var dia10 = hoy.slice(0, 8) + '10', plazo10 = dia10;
            try { plazo10 = F.siguienteDiaHabil(dia10); } catch (e) { /* año sin feriados verificados: se muestra el día 10 sin corrimiento */ }
            var dia13 = hoy.slice(0, 8) + '13';
            var restan = dias(hoy, plazo10);
            var nivel = restan <= 0 ? 'urgente' : restan <= 3 ? 'aviso' : 'info';
            var corre = plazo10 !== dia10 ? ' (el 10 cae en día inhábil)' : '';
            var plazoTxt = restan === 0 ? 'Vencen hoy' + corre + '.' : restan < 0 ? 'El plazo general venció el ' + fechaLarga(plazo10) + '.' : 'Declaración y pago hasta el ' + fechaLarga(plazo10) + corre + '.';
            agregar('cotizaciones', nivel, 'Cotizaciones de ' + MESES[mesAnt - 1] + ' ' + anioAnt,
                plazoTxt + (dia13 > plazo10 ? ' Si pagas por internet en Previred, hasta el ' + fechaLarga(dia13) + '.' : '') + ' Confirma el plazo exacto en Previred.');
        }

        // «Primeros pasos SII»: plazo del F29 según lo que respondió (día 12 o 20) y consultas al SII por insistir
        var RS = rutaSii();
        if (RS && estado.rutaSii) {
            var ruta = RS.normalizar(estado.rutaSii);
            if (ruta.respuestas.factura) {
                var h = hoy.split('-').map(Number), pAnt = h[1] === 1 ? (h[0] - 1) + '-12' : h[0] + '-' + dos(h[1] - 1);
                var esHabil = F && F.esDiaHabil ? function (iso) { return F.esDiaHabil(iso); } : null;
                var f29 = RS.plazoF29(pAnt, ruta.respuestas.factura, esHabil);
                var faltan = f29 ? dias(hoy, f29.fecha) : -1;
                if (f29 && faltan >= 0 && faltan <= 7) {
                    agregar('ruta-sii-f29-' + pAnt, faltan === 0 ? 'urgente' : faltan <= 3 ? 'aviso' : 'info', 'F29 de ' + nombreMes(pAnt),
                        (faltan === 0 ? 'Vence hoy' : 'Vence el ' + DIAS_SEMANA[new Date(f29.fecha + 'T12:00:00Z').getUTCDay()] + ' ' + fechaLarga(f29.fecha)) +
                        ' si declaras y pagas en línea (día ' + f29.dia + (f29.corrida ? ', corrido por día inhábil' : '') + ', según lo que respondiste en Primeros pasos SII). ' +
                        'Sin movimiento, hasta el ' + fechaLarga(f29.sinMovimiento) + '. Si ya lo presentaste, no tienes que hacer nada.', { tipo: 'primeros-pasos' });
                }
            }
            RS.consultasPorInsistir(ruta, hoy).forEach(function (c) {
                agregar('ruta-sii-consulta-' + c.id, 'aviso', 'Insiste en tu consulta al SII ' + c.codigo,
                    'La enviaste el ' + fechaLarga(c.fecha) + ' (' + c.tema + '). Si no te han respondido, insiste con ese código; si ya te respondieron, márcala como respondida en Primeros pasos SII.', { tipo: 'primeros-pasos' });
            });
        }

        // Pase o piloto gratuito por vencer (el piloto trae su fecha de fin en hora de Chile)
        if (estado.limites && estado.limites.paseVence) {
            var enPiloto = !!estado.limites.piloto && !!estado.limites.pilotoHasta;
            var faltaPase = dias(hoy, enPiloto ? estado.limites.pilotoHasta : estado.limites.paseVence.slice(0, 10));
            if (faltaPase >= 0 && faltaPase <= 15) {
                agregar('pase', faltaPase <= 3 ? 'urgente' : 'aviso', (enPiloto ? 'El piloto gratuito termina ' : 'Tu pase vence ') + (faltaPase === 0 ? 'hoy' : 'en ' + plural(faltaPase, 'día', 'días')),
                    (enPiloto ? 'Al terminar' : 'Al vencer') + ', tu cuenta vuelve a las funciones gratuitas (1 trabajador activo y documentos con marca de agua). Tus datos se conservan.' +
                    (enPiloto ? ' Respalda lo que necesites desde «Mi cuenta» y cuéntanos qué te pareció con «Tu opinión».' : ''));
            }
        }

        // Notas normativas del mes
        if (P && P.NOTAS_MES && P.NOTAS_MES[periodo]) agregar('nota-mes', 'info', 'Dato del mes', P.NOTAS_MES[periodo]);

        // Respaldo
        var ult = opciones.ultimoRespaldo ? String(opciones.ultimoRespaldo).slice(0, 10) : null;
        if (!ult) {
            agregar('respaldo', 'info', 'Descarga un respaldo de tus datos', 'Un archivo con todo lo que guardaste. Úsalo para tener una copia propia.', { tipo: 'respaldo' });
        } else if (dias(ult, hoy) > 30) {
            agregar('respaldo', 'info', 'Hace ' + dias(ult, hoy) + ' días que no descargas un respaldo', 'Descarga uno nuevo para tener una copia propia al día.', { tipo: 'respaldo' });
        }

        return ordenar(lista);
    }

    function ordenar(lista) {
        return lista.map(function (x, i) { return { x: x, i: i }; })
            .sort(function (a, b) { return ORDEN[a.x.nivel] - ORDEN[b.x.nivel] || a.i - b.i; })
            .map(function (e) { return e.x; });
    }

    var api = { pendientes: pendientes, periodoLiquidacion: periodoLiquidacion, plazoRegistroDT: plazoRegistroDT, anios: anios, dias: dias, tocaReajuste: tocaReajuste, version: '1.6.0' };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.CLPymePendientes = api;
})(typeof window !== 'undefined' ? window : this);
