/*
 * CalculoLaboral · Asistente Pyme: pantalla «Primeros pasos SII» (/app/primeros-pasos) y su franja en Inicio (v1.0.0).
 *
 * El contenido y las reglas están en js/ruta_sii_pasos.js (window.CLRutaSii). Aquí solo se dibuja y se guarda:
 * PUT /api/pyme/ruta-sii { rutaSii } con las respuestas, los pasos marcados (fecha y nota) y si la franja está oculta.
 * Guía, no trámite: nunca pide la clave tributaria ni entra al SII.
 *
 * montarUI(ctx) recibe { api, getEstado, setRutaSii, hoyIso, navegar, avisoGlobal, esc, fechaLarga } y devuelve
 * { dibujar(), dibujarFranja(caja) }.
 */
(function (root) {
    'use strict';

    function montarUI(ctx) {
        var R = root.CLRutaSii;
        if (!R) return null;
        var esc = ctx.esc;
        var abiertos = {};
        var guardando = Promise.resolve();

        function $(id) { return document.getElementById(id); }
        function ruta() { var e = ctx.getEstado(); return R.normalizar(e && e.rutaSii); }
        function hayEmpresa() { var e = ctx.getEstado(); return !!(e && e.empresa); }
        function dmy(iso) { var a = String(iso).split('-'); return a[2] + '-' + a[1] + '-' + a[0]; }
        function mesAnterior(iso) {
            var a = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)) - 1;
            if (m < 1) { m = 12; a--; }
            return a + '-' + (m < 10 ? '0' + m : m);
        }
        var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
        var DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
        function diaSemana(iso) { return DIAS[new Date(iso + 'T12:00:00Z').getUTCDay()]; }

        function estadoMsg(texto, error) {
            var p = $('rs-estado');
            if (!p) return;
            p.textContent = texto || '';
            p.classList.toggle('pm-error', !!error);
        }

        // Guarda toda la ruta. Las escrituras van en fila para que una respuesta lenta no pise a la siguiente.
        function guardar(nueva, mensajeOk) {
            // Sin empresa la ruta funciona igual en pantalla (las respuestas encienden y apagan pasos), pero no se guarda
            if (!hayEmpresa()) {
                ctx.setRutaSii(nueva);
                dibujar();
                estadoMsg('Tus respuestas se ven aquí, pero no se guardan hasta que completes tus datos en Empresa.');
                return Promise.resolve(false);
            }
            var anterior = ctx.getEstado().rutaSii;
            ctx.setRutaSii(nueva);
            dibujar();
            guardando = guardando.then(function () {
                return ctx.api('ruta-sii', { metodo: 'PUT', cuerpo: { rutaSii: nueva } }).then(function (r) {
                    if (!r.ok) {
                        ctx.setRutaSii(anterior);
                        dibujar();
                        estadoMsg((r.datos && r.datos.error) || 'No pudimos guardar. Revisa tu conexión e inténtalo de nuevo.', true);
                        return false;
                    }
                    ctx.setRutaSii(r.datos.rutaSii);
                    estadoMsg(mensajeOk || 'Guardado.');
                    return true;
                });
            });
            return guardando;
        }

        function sello(estado) {
            if (estado === 'hecho') return '<span class="sello sello-emitida"><span class="material-icons" aria-hidden="true">check</span>Hecho</span>';
            if (estado === 'pendiente') return '<span class="sello sello-preparada">Pendiente</span>';
            return '<span class="sello sello-no">No aplica</span>';
        }

        function lista(items, ordenada) {
            if (!items || !items.length) return '';
            var tag = ordenada ? 'ol' : 'ul';
            return '<' + tag + ' class="rs-items">' + items.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</' + tag + '>';
        }

        function bloqueF29(r) {
            var hoy = ctx.hoyIso();
            var periodo = mesAnterior(hoy);
            var fer = root.CLFeriados && root.CLFeriados.esDiaHabil ? function (iso) { return root.CLFeriados.esDiaHabil(iso); } : null;
            var p = R.plazoF29(periodo, r.respuestas.factura, fer);
            if (!p) return '';
            var nombre = MESES[Number(periodo.slice(5, 7)) - 1] + ' ' + periodo.slice(0, 4);
            var regla = r.respuestas.factura === 'si'
                ? 'Usamos el día 20 porque dijiste que tienes factura electrónica autorizada. Vale solo si declaras y pagas en sii.cl.'
                : r.respuestas.factura === 'no' ? 'Usamos el día 12 porque emites solo boleta.' : 'Usamos el día 12, el más temprano, porque no sabemos si tienes factura electrónica autorizada.';
            return '<div class="rs-plazo">' +
                '<p class="rs-plazo-titulo">Tu plazo del F29 de ' + esc(nombre) + '</p>' +
                '<p class="rs-plazo-fecha"><span class="mono">' + esc(dmy(p.fecha)) + '</span> · ' + esc(diaSemana(p.fecha)) + '</p>' +
                '<p class="texto-ayuda">' + esc(regla) + (p.corrida ? ' El día ' + p.dia + ' cae en día inhábil, así que se corre al siguiente día hábil.' : '') +
                (p.feriadosRevisados ? '' : ' Revisamos solo fines de semana: confirma los feriados de ese año.') +
                ' Sin movimiento o sin pago, hasta el día 28.</p></div>';
        }

        function detalle(p, estado, r) {
            var marca = r.pasos[p.id];
            var h = '<div class="rs-detalle" id="rs-det-' + p.id + '">';
            if (estado === 'no_aplica') h += '<p class="texto-ayuda rs-noaplica">Según tus respuestas, este paso no te corresponde. Si cambia tu situación, cambia las respuestas de arriba.</p>';
            h += '<h3>Qué es</h3><p>' + esc(p.que) + '</p>';
            h += '<h3>Por qué</h3><p>' + esc(p.porque) + '</p>';
            if (p.id === 'f29') h += bloqueF29(r);
            if (p.necesitas.length) h += '<h3>Qué necesitas</h3>' + lista(p.necesitas);
            if (p.como.length) h += '<h3>Cómo se hace</h3>' + lista(p.como, true);
            if (p.ojo.length) h += '<h3>Ojo</h3>' + lista(p.ojo);
            if (p.demora) h += '<h3>Cuánto demora</h3><p>' + esc(p.demora) + '</p>';
            if (p.fuentes.length) {
                h += '<h3>Fuentes</h3><ul class="rs-fuentes">' + p.fuentes.map(function (f) {
                    return '<li><a href="' + esc(f.url) + '" target="_blank" rel="noopener">' + esc(f.texto) + '</a> <span class="rs-revisada">revisada el <span class="mono">' + esc(dmy(f.revisada)) + '</span></span></li>';
                }).join('') + '</ul>';
            } else if (p.id === 'sin-boleta') {
                h += '<h3>Fuentes</h3><p class="texto-ayuda">No hay una norma única para este caso; por eso la guía recomienda la consulta escrita.</p>';
            }
            h += '<div class="rs-marcar">';
            if (marca) {
                h += '<p><span class="material-icons" aria-hidden="true">check_circle</span>Hecho el <span class="mono">' + esc(dmy(marca.fecha)) + '</span>' + (marca.nota ? ' · ' + esc(marca.nota) : '') + '</p>' +
                    '<button type="button" class="btn-texto" data-rs-desmarcar="' + p.id + '">Desmarcar</button>';
            } else {
                h += '<div class="rs-marcar-form">' +
                    '<label class="campo-mini">Fecha<input type="date" id="rs-fecha-' + p.id + '" value="' + esc(ctx.hoyIso()) + '" max="' + esc(ctx.hoyIso()) + '"></label>' +
                    '<label class="campo-mini rs-nota">Nota (opcional, por ejemplo el número del trámite)<input type="text" id="rs-nota-' + p.id + '" maxlength="200"></label>' +
                    '<button type="button" class="btn btn-primario btn-chico" data-rs-marcar="' + p.id + '"' + (hayEmpresa() ? '' : ' disabled') + '>Marcar como hecho</button>' +
                    '</div>';
            }
            h += '</div></div>';
            return h;
        }

        function dibujar() {
            var caja = $('rs-cuerpo');
            if (!caja) return;
            var r = ruta(), e = R.estados(r), res = R.resumen(r);
            var av = $('rs-avance');
            if (av) {
                var segs = '';
                R.PASOS.forEach(function (p) { if (e[p.id] !== 'no_aplica') segs += '<i class="' + (e[p.id] === 'hecho' ? 'ok' : '') + '"></i>'; });
                av.innerHTML = segs;
            }
            var cuenta = $('rs-cuenta');
            if (cuenta) cuenta.innerHTML = '<span class="mono">' + res.hechos + '</span> de <span class="mono">' + res.total + '</span> pasos';

            var h = '';
            if (!hayEmpresa()) {
                h += '<div class="panel rs-aviso"><div class="panel-cuerpo"><p class="h-seccion">Para guardar tu avance, completa primero tus datos</p>' +
                    '<p class="texto-ayuda">Puedes leer toda la ruta ahora. Las respuestas y los pasos hechos se guardan junto a los datos de tu empresa (o tus datos como persona natural).</p>' +
                    '<div class="form-acciones"><a class="btn btn-primario" href="/app/empresa" data-ruta="empresa">Completar mis datos</a></div></div></div>';
            }
            h += '<div class="panel"><div class="panel-head"><h2>Tu situación</h2><span class="texto-ayuda">Las respuestas deciden qué pasos te aplican</span></div>' +
                '<div class="panel-cuerpo"><div class="lq-grid rs-preguntas">' +
                R.PREGUNTAS.map(function (q) {
                    var v = r.respuestas[q.id];
                    return '<div class="lq-field"><label for="rs-q-' + q.id + '">' + esc(q.texto) + '</label><select id="rs-q-' + q.id + '" data-rs-pregunta="' + q.id + '">' +
                        '<option value=""' + (v ? '' : ' selected') + '>Elige una opción</option>' +
                        q.opciones.map(function (o) { return '<option value="' + o[0] + '"' + (v === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') +
                        '</select></div>';
                }).join('') + '</div>' +
                (r.respuestas.tipo === 'empresa' ? '<p class="texto-ayuda rs-nota-empresa">Esta primera versión está pensada para persona natural. Con una empresa (SpA, EIRL, Ltda.), el inicio de actividades y el domicilio tienen requisitos distintos.</p>' : '') +
                '</div></div>';

            h += '<div class="panel"><div class="panel-head"><h2>Tu ruta</h2>' + (res.completa ? '<span class="sello sello-emitida">Ruta completa</span>' : (res.siguiente ? '<span class="texto-ayuda">Siguiente: ' + esc(res.siguiente.titulo) + '</span>' : '')) + '</div>' +
                '<ol class="rs-lista">' +
                R.PASOS.map(function (p, i) {
                    var abierto = !!abiertos[p.id];
                    return '<li class="rs-paso rs-' + e[p.id] + '">' +
                        '<button type="button" class="rs-fila" data-rs-abrir="' + p.id + '" aria-expanded="' + abierto + '" aria-controls="rs-det-' + p.id + '">' +
                        '<span class="rs-num mono">' + (i + 1) + '</span><span class="rs-titulo">' + esc(p.titulo) + '</span>' + sello(e[p.id]) +
                        '<span class="material-icons rs-chev" aria-hidden="true">' + (abierto ? 'expand_less' : 'expand_more') + '</span></button>' +
                        (abierto ? detalle(p, e[p.id], r) : '') + '</li>';
                }).join('') + '</ol></div>';
            caja.innerHTML = h;
        }

        // Un solo listener para toda la pantalla (el contenido se redibuja entero)
        document.addEventListener('change', function (ev) {
            var sel = ev.target.closest && ev.target.closest('[data-rs-pregunta]');
            if (!sel) return;
            var r = ruta();
            r.respuestas[sel.getAttribute('data-rs-pregunta')] = sel.value;
            if (!sel.value) delete r.respuestas[sel.getAttribute('data-rs-pregunta')];
            var idSel = sel.id;
            guardar(soloValidas(r), 'Respuesta guardada.');
            var nuevoSel = $(idSel);
            if (nuevoSel) nuevoSel.focus();
        });
        document.addEventListener('click', function (ev) {
            var t = ev.target.closest && ev.target.closest('[data-rs-abrir], [data-rs-marcar], [data-rs-desmarcar], [data-rs-franja]');
            if (!t) return;
            var id;
            if ((id = t.getAttribute('data-rs-abrir'))) {
                abiertos[id] = !abiertos[id];
                dibujar();
                var b = document.querySelector('[data-rs-abrir="' + id + '"]');
                if (b) b.focus();
                return;
            }
            var r = ruta();
            if ((id = t.getAttribute('data-rs-marcar'))) {
                var fecha = ($('rs-fecha-' + id) || {}).value || ctx.hoyIso();
                if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) { estadoMsg('Revisa la fecha.', true); return; }
                r.pasos[id] = { fecha: fecha, nota: (($('rs-nota-' + id) || {}).value || '').trim().slice(0, 200) };
                guardar(soloValidas(r), 'Paso marcado como hecho.');
                return;
            }
            if ((id = t.getAttribute('data-rs-desmarcar'))) {
                delete r.pasos[id];
                guardar(soloValidas(r), 'Paso desmarcado.');
                return;
            }
            var accion = t.getAttribute('data-rs-franja');
            if (accion === 'ocultar') {
                r.ocultaEnInicio = true;
                guardar(soloValidas(r)).then(function (ok) {
                    dibujarFranja($('ini-ruta-sii'));
                    if (ok) ctx.avisoGlobal('ok', 'Listo, la franja ya no aparece en Inicio. «Primeros pasos SII» sigue en el menú.');
                    else ctx.avisoGlobal('error', 'No pudimos ocultar la franja. Inténtalo de nuevo.');
                });
            } else if (accion === 'abrir') {
                ctx.navegar('primeros-pasos');
            }
        });

        // El servidor exige respuestas válidas o vacías: se mandan solo las respondidas
        function soloValidas(r) {
            var resp = {};
            Object.keys(r.respuestas).forEach(function (k) { if (r.respuestas[k]) resp[k] = r.respuestas[k]; });
            return { respuestas: resp, pasos: r.pasos, ocultaEnInicio: !!r.ocultaEnInicio };
        }

        /**
         * Franja de Inicio: aparece si la ruta está empezada y sin terminar, o si la cuenta recién parte (sin trabajadores).
         * Se oculta con «Ocultar» (queda guardado) y nunca aparece con la ruta completa.
         */
        function dibujarFranja(caja) {
            if (!caja) return;
            var e = ctx.getEstado(), r = ruta(), res = R.resumen(r);
            var empezada = res.respondida || Object.keys(r.pasos).length > 0;
            var recienParte = !e || !e.empresa || !(e.trabajadores || []).length;
            var ver = !r.ocultaEnInicio && !res.completa && (empezada || recienParte);
            caja.hidden = !ver;
            if (!ver) { caja.innerHTML = ''; return; }
            var texto = empezada && res.siguiente
                ? 'Te faltan <span class="mono">' + (res.total - res.hechos) + '</span> pasos con el SII · Siguiente: ' + esc(res.siguiente.titulo)
                : '¿Partes vendiendo? Revisa tus primeros pasos con el SII: giro, boleta, F29 y plazos.';
            caja.innerHTML = '<span class="material-icons" aria-hidden="true">route</span><p>' + texto + '</p>' +
                '<div class="rs-franja-acciones"><button type="button" class="btn btn-chico" data-rs-franja="abrir">' + (empezada ? 'Continuar' : 'Ver la ruta') + '</button>' +
                (hayEmpresa() ? '<button type="button" class="btn-texto" data-rs-franja="ocultar">Ocultar</button>' : '') + '</div>';
        }

        return { dibujar: dibujar, dibujarFranja: dibujarFranja };
    }

    root.CLPymeRutaSii = { montarUI: montarUI };
})(window);
