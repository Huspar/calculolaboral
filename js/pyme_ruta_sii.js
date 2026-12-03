/*
 * CalculoLaboral · Asistente Pyme: pantalla «Primeros pasos SII» (/app/primeros-pasos) y su franja en Inicio (v1.2.0).
 *
 * Fase 3: «Armar el borrador de una consulta» arma el texto para el formulario de consultas del SII según el caso. El
 * borrador vive solo en memoria (variable bor): no va al servidor, ni al almacenamiento del navegador, ni a la analítica.
 *
 * El contenido y las reglas están en js/ruta_sii_pasos.js (window.CLRutaSii). Aquí solo se dibuja y se guarda:
 * PUT /api/pyme/ruta-sii { rutaSii } con las respuestas, los pasos marcados (fecha y nota), si la franja está oculta y las
 * consultas al SII (código, tema, envío, cuándo insistir y si ya respondieron). El F29 y las consultas por insistir salen
 * también en el Calendario y en los pendientes de Inicio (js/pyme_pendientes.js), que son los que van por correo.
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
        var borrarConsulta = '';
        // Borrador de consulta (fase 3): vive solo en memoria, nunca se guarda ni se manda al servidor.
        // dibujar() rehace toda la pantalla, así que todo lo escrito se lee de aquí y no del DOM.
        var bor = { abierto: false, caso: '', datos: {}, texto: '', editado: false, copiado: false };
        var formCons = { codigo: '', tema: '', fecha: '', insistir: '' };
        var claveEmpresa = null; // si cambia la empresa (o la cuenta), el borrador y el registro a medio escribir se descartan
        function vaciarBorrador() {
            bor = { abierto: false, caso: '', datos: {}, texto: '', editado: false, copiado: false };
            formCons = { codigo: '', tema: '', fecha: '', insistir: '' };
        }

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
                        var errs = r.datos && r.datos.errores;
                        estadoMsg((errs && (errs.consultas || errs.pasos)) || (r.datos && r.datos.error) || 'No pudimos guardar. Revisa tu conexión e inténtalo de nuevo.', true);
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
                ' Sin movimiento o sin pago, hasta el día 28. Este plazo sale también en tu Calendario y, si activas los avisos por correo en «Mi cuenta», te avisamos unos días antes.</p></div>';
        }

        function idNuevo() {
            var s = '';
            var a = new Uint8Array(8);
            (root.crypto || root.msCrypto).getRandomValues(a);
            for (var i = 0; i < a.length; i++) s += (a[i] % 36).toString(36);
            return 'c' + s;
        }

        function casoDef(id) { return R.CASOS_CONSULTA.filter(function (c) { return c.id === id; })[0] || null; }
        function regenerar(r) { if (!bor.editado) bor.texto = R.borradorConsulta(bor.caso, bor.datos, r || ruta()); }
        function textoContador() {
            var n = R.largoConsulta(bor.texto), pasa = n > R.LIMITE_CONSULTA;
            function pts(x) { return String(x).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
            return { html: '<span class="mono">' + pts(n) + '</span> de <span class="mono">' + pts(R.LIMITE_CONSULTA) + '</span> caracteres' + (pasa ? ' · acórtalo antes de copiarlo' : ''), pasa: pasa };
        }
        function refrescarContador() {
            var c = textoContador(), el = $('rs-bor-cuenta'), btn = document.querySelector('[data-rs-bor-copiar]');
            if (el) { el.innerHTML = c.html; el.classList.toggle('pm-error', c.pasa); }
            if (btn) btn.disabled = c.pasa || !bor.texto.trim();
            var rh = document.querySelector('[data-rs-bor-rehacer]');
            if (rh) rh.hidden = !bor.editado || bor.caso === 'libre';
        }

        function mesesMalos() { return ['desde', 'hasta'].some(function (k) { return bor.datos[k] && !R.mesIso(bor.datos[k]); }); }

        function campoBorrador(f) {
            var v = bor.datos[f.id], id = 'rs-bor-' + f.id;
            if (f.tipo === 'medios') {
                return '<fieldset class="rs-bor-medios"><legend>' + esc(f.etiqueta) + '</legend>' + R.MEDIOS.map(function (m) {
                    var on = Array.isArray(v) && v.indexOf(m[0]) >= 0;
                    return '<label class="rs-bor-check"><input type="checkbox" data-rs-bor-medio="' + m[0] + '"' + (on ? ' checked' : '') + '>' + esc(m[1]) + '</label>';
                }).join('') + '</fieldset>';
            }
            var val = esc(v || '');
            if (f.tipo === 'mes') {
                var malo = v && !R.mesIso(v);
                return '<label class="campo-mini">' + esc(f.etiqueta) + '<input type="month" id="' + id + '" data-rs-bor-campo="' + f.id + '" data-rs-bor-mes="1" value="' + val + '" max="' + esc(ctx.hoyIso().slice(0, 7)) + '" placeholder="MM/AAAA"' + (malo ? ' aria-invalid="true"' : '') + '></label>';
            }
            if (f.tipo === 'numero' || f.tipo === 'pesos') return '<label class="campo-mini">' + esc(f.etiqueta) + '<input type="text" id="' + id + '" data-rs-bor-campo="' + f.id + '" value="' + val + '" maxlength="' + (f.max + 4) + '" inputmode="numeric" autocomplete="off"></label>';
            return '<label class="campo-mini rs-bor-largo">' + esc(f.etiqueta) + '<input type="text" id="' + id + '" data-rs-bor-campo="' + f.id + '" value="' + val + '" maxlength="' + f.max + '" autocomplete="off"></label>';
        }

        // Arma el texto de la consulta según el caso, para copiarlo y pegarlo en el formulario del SII
        function bloqueBorrador(r) {
            if (!bor.abierto) {
                return '<div class="rs-borrador rs-borrador-cerrado"><button type="button" class="btn btn-chico" data-rs-bor-abrir="1"><span class="material-icons" aria-hidden="true">edit_note</span>Armar el borrador de una consulta</button>' +
                    '<span class="texto-ayuda">Te ayudamos a escribirla dentro de los 1.500 caracteres que admite el formulario del SII.</span></div>';
            }
            if (!bor.editado) regenerar(r); // así el texto sigue a las respuestas y pasos marcados de este momento
            var c = casoDef(bor.caso), cont = textoContador();
            var h = '<div class="rs-borrador" id="rs-borrador"><div class="rs-borrador-head"><p class="h-seccion">Borrador de consulta</p><button type="button" class="btn-texto" data-rs-bor-cerrar="1">Cerrar</button></div>' +
                '<label class="campo-mini rs-bor-caso">Sobre qué es tu consulta<select id="rs-bor-caso" data-rs-bor-caso="1"><option value=""' + (c ? '' : ' selected') + '>Elige una opción</option>' +
                R.CASOS_CONSULTA.map(function (k) { return '<option value="' + k.id + '"' + (bor.caso === k.id ? ' selected' : '') + '>' + esc(k.titulo) + '</option>'; }).join('') + '</select></label>';
            if (c) {
                if (c.campos.length) h += '<div class="rs-bor-campos">' + c.campos.map(campoBorrador).join('') + '</div>' +
                    '<p class="texto-ayuda pm-error rs-bor-mes-aviso" id="rs-bor-mes-aviso"' + (mesesMalos() ? '' : ' hidden') + '>No entendimos uno de los meses. Escríbelo como 08/2026; mientras tanto no aparece en el borrador.</p>';
                if (c.id !== 'libre') h += '<p class="texto-ayuda rs-bor-nota">El borrador usa tus respuestas de «Tu situación» y los pasos que marcaste. Lo que respondiste «No sé» o dejaste en blanco no aparece. No pongas tu RUT ni tu clave: el formulario del SII ya sabe quién eres.</p>';
                h += '<label class="rs-bor-texto-label" for="rs-bor-texto">Texto para pegar en el SII' + (c.id === 'libre' ? '' : ' (puedes corregirlo)') + '</label>' +
                    '<textarea id="rs-bor-texto" rows="10" spellcheck="true"' + (c.id === 'libre' ? ' placeholder="Cuenta tu caso en pocas líneas: qué vendes, desde cuándo, cuánto y qué documentos tienes autorizados. Termina con tus preguntas, numeradas."' : '') + '>' + esc(bor.texto) + '</textarea>' +
                    '<p class="texto-ayuda rs-bor-cuenta' + (cont.pasa ? ' pm-error' : '') + '" id="rs-bor-cuenta" aria-live="polite">' + cont.html + '</p>' +
                    '<div class="rs-bor-acciones"><button type="button" class="btn btn-primario btn-chico" data-rs-bor-copiar="1"' + (cont.pasa || !bor.texto.trim() ? ' disabled' : '') + '><span class="material-icons" aria-hidden="true">content_copy</span>Copiar texto</button>' +
                    '<button type="button" class="btn-texto" data-rs-bor-rehacer="1"' + (bor.editado && c.id !== 'libre' ? '' : ' hidden') + '>Volver a armarlo con los datos</button>' +
                    '<button type="button" class="btn-texto" data-rs-bor-anotar="1">Ya la envié: anotar el código</button></div>' +
                    '<p class="texto-ayuda rs-bor-nota">Pégalo en el formulario de consultas de sii.cl. Revisa que todo sea cierto antes de enviarla. El texto no se guarda en tu cuenta: si cierras esta pantalla, se pierde.</p>';
            }
            return h + '</div>';
        }

        // Consultas escritas al SII: el código de seguimiento, el tema y cuándo insistir. Nunca el texto ni la clave.
        function panelConsultas(r) {
            var hoy = ctx.hoyIso(), activo = hayEmpresa();
            var lista = r.consultas.slice().sort(function (a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0; });
            var h = '<div class="panel" id="rs-consultas"><div class="panel-head"><h2>Tus consultas al SII</h2><span class="texto-ayuda">Anota el código de cada consulta para insistir a tiempo</span></div><div class="panel-cuerpo">';
            if (lista.length) {
                h += '<ul class="rs-consultas">' + lista.map(function (c) {
                    var insistir = !c.respondida && c.insistirEl && c.insistirEl <= hoy;
                    var estadoTxt = c.respondida ? '<span class="sello sello-emitida">Respondida el <span class="mono">' + esc(dmy(c.respondida)) + '</span></span>'
                        : insistir ? '<span class="sello sello-preparada">Insistir desde el <span class="mono">' + esc(dmy(c.insistirEl)) + '</span></span>'
                        : c.insistirEl ? '<span class="texto-ayuda">Insistir el <span class="mono">' + esc(dmy(c.insistirEl)) + '</span></span>' : '<span class="texto-ayuda">Sin fecha para insistir</span>';
                    var acciones = borrarConsulta === c.id
                        ? '<span class="texto-ayuda">¿Eliminarla?</span><button type="button" class="btn-texto rs-peligro" data-rs-cons-borrar-si="' + esc(c.id) + '">Eliminar</button><button type="button" class="btn-texto" data-rs-cons-borrar-no="1">Cancelar</button>'
                        : (c.respondida ? '<button type="button" class="btn-texto" data-rs-cons-reabrir="' + esc(c.id) + '"' + (activo ? '' : ' disabled') + '>Sin respuesta aún</button>'
                            : '<button type="button" class="btn-texto" data-rs-cons-respondida="' + esc(c.id) + '"' + (activo ? '' : ' disabled') + '>Ya me respondieron</button>') +
                          '<button type="button" class="btn-texto" data-rs-cons-borrar="' + esc(c.id) + '"' + (activo ? '' : ' disabled') + '>Eliminar</button>';
                    return '<li class="rs-consulta' + (insistir ? ' rs-insistir' : '') + '">' +
                        '<div class="rs-consulta-datos"><p><span class="mono rs-codigo">' + esc(c.codigo) + '</span> · ' + esc(c.tema) + '</p>' +
                        '<p class="texto-ayuda">Enviada el <span class="mono">' + esc(dmy(c.fecha)) + '</span> · ' + estadoTxt + '</p></div>' +
                        '<div class="rs-consulta-acciones">' + acciones + '</div></li>';
                }).join('') + '</ul>';
            } else {
                h += '<p class="texto-ayuda rs-consultas-vacio">Cuando envíes una consulta en sii.cl, el SII te da un código de seguimiento. Anótalo aquí con la fecha y te recordamos cuándo insistir.</p>';
            }
            h += bloqueBorrador(r);
            var fEnvio = formCons.fecha || hoy;
            h += '<div class="rs-consulta-form">' +
                '<label class="campo-mini">Código de seguimiento<input type="text" id="rs-c-codigo" maxlength="30" autocomplete="off" inputmode="text" value="' + esc(formCons.codigo) + '"></label>' +
                '<label class="campo-mini rs-c-tema">Tema<input type="text" id="rs-c-tema" maxlength="120" placeholder="Por ejemplo: ventas sin boleta de octubre" value="' + esc(formCons.tema) + '"></label>' +
                '<label class="campo-mini">Enviada el<input type="date" id="rs-c-fecha" value="' + esc(fEnvio) + '" max="' + esc(hoy) + '"></label>' +
                '<label class="campo-mini">Insistir el<input type="date" id="rs-c-insistir" value="' + esc(formCons.insistir || R.sugerirInsistir(fEnvio)) + '" min="' + esc(fEnvio) + '"></label>' +
                '<button type="button" class="btn btn-chico" data-rs-cons-agregar="1"' + (activo ? '' : ' disabled') + '>Agregar consulta</button></div>' +
                '<p class="texto-ayuda rs-consulta-nota">La fecha para insistir es un recordatorio tuyo (sugerimos ' + R.DIAS_INSISTIR + ' días), no un plazo del SII. Aparece en el Calendario y en los pendientes de Inicio.</p>' +
                '</div></div>';
            return h;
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
            var casoPaso = R.CASOS_CONSULTA.filter(function (k) { return k.paso === p.id; })[0];
            if (casoPaso && estado !== 'no_aplica') h += '<p class="rs-bor-desde-paso"><button type="button" class="btn btn-chico" data-rs-bor-desde-paso="' + casoPaso.id + '"><span class="material-icons" aria-hidden="true">edit_note</span>Armar el borrador de la consulta</button></p>';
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
            var est = ctx.getEstado() || {};
            var clave = String(est.empresaId || '');
            if (claveEmpresa !== null && clave !== claveEmpresa) vaciarBorrador();
            claveEmpresa = clave;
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
            h += panelConsultas(r);
            caja.innerHTML = h;
        }

        function abrirBorrador(caso) {
            bor.abierto = true;
            if (caso && caso !== bor.caso) { bor.caso = caso; bor.datos = {}; bor.editado = caso === 'libre'; bor.texto = ''; regenerar(); }
            dibujar();
            var caja = $('rs-borrador');
            if (caja && caja.scrollIntoView) caja.scrollIntoView({ block: 'start', behavior: 'smooth' });
            var foco = $('rs-bor-caso');
            if (foco) foco.focus({ preventScroll: true });
        }

        // Lo escrito se copia al estado en cada tecla; el texto del borrador se actualiza sin redibujar (no se pierde el cursor)
        document.addEventListener('input', function (ev) {
            var t = ev.target;
            if (!t || !t.id) return;
            if (t.id === 'rs-c-codigo') { formCons.codigo = t.value; return; }
            if (t.id === 'rs-c-tema') { formCons.tema = t.value; return; }
            if (t.id === 'rs-c-insistir') { formCons.insistir = t.value; return; }
            if (t.id === 'rs-bor-texto') { bor.texto = t.value; bor.editado = true; bor.copiado = false; refrescarContador(); return; }
            var campo = t.getAttribute('data-rs-bor-campo');
            if (campo) {
                bor.datos[campo] = t.value;
                if (t.hasAttribute('data-rs-bor-mes')) {
                    if (t.value && !R.mesIso(t.value)) t.setAttribute('aria-invalid', 'true'); else t.removeAttribute('aria-invalid');
                    var av = $('rs-bor-mes-aviso');
                    if (av) av.hidden = !mesesMalos();
                }
                regenerar();
                var ta = $('rs-bor-texto');
                if (ta && !bor.editado) ta.value = bor.texto;
                refrescarContador();
            }
        });

        // Un solo listener para toda la pantalla (el contenido se redibuja entero)
        document.addEventListener('change', function (ev) {
            // Al cambiar la fecha de envío se propone de nuevo la fecha para insistir
            if (ev.target && ev.target.id === 'rs-c-fecha') {
                var ins = $('rs-c-insistir'), f = ev.target.value;
                formCons.fecha = f;
                if (ins && /^\d{4}-\d{2}-\d{2}$/.test(f)) { ins.min = f; ins.value = R.sugerirInsistir(f); formCons.insistir = ins.value; }
                return;
            }
            if (ev.target && ev.target.hasAttribute && ev.target.hasAttribute('data-rs-bor-caso')) {
                bor.caso = ev.target.value; bor.datos = {}; bor.texto = ''; bor.editado = bor.caso === 'libre';
                regenerar();
                dibujar();
                var sc = $('rs-bor-caso');
                if (sc) sc.focus();
                return;
            }
            var med = ev.target && ev.target.getAttribute && ev.target.getAttribute('data-rs-bor-medio');
            if (med) {
                var lista = Array.isArray(bor.datos.medios) ? bor.datos.medios.slice() : [];
                lista = lista.filter(function (m) { return m !== med; });
                if (ev.target.checked) lista.push(med);
                bor.datos.medios = lista;
                regenerar();
                var ta = $('rs-bor-texto');
                if (ta && !bor.editado) ta.value = bor.texto;
                refrescarContador();
                return;
            }
            var sel = ev.target.closest && ev.target.closest('[data-rs-pregunta]');
            if (!sel) return;
            var r = ruta();
            r.respuestas[sel.getAttribute('data-rs-pregunta')] = sel.value;
            if (!sel.value) delete r.respuestas[sel.getAttribute('data-rs-pregunta')];
            var idSel = sel.id;
            if (bor.caso) regenerar(r); // las respuestas cambian el contexto del borrador (si no lo corregiste a mano)
            guardar(soloValidas(r), 'Respuesta guardada.');
            var nuevoSel = $(idSel);
            if (nuevoSel) nuevoSel.focus();
        });
        document.addEventListener('click', function (ev) {
            var t = ev.target.closest && ev.target.closest('[data-rs-abrir], [data-rs-marcar], [data-rs-desmarcar], [data-rs-franja], [data-rs-cons-agregar], [data-rs-cons-respondida], [data-rs-cons-reabrir], [data-rs-cons-borrar], [data-rs-cons-borrar-si], [data-rs-cons-borrar-no], [data-rs-bor-abrir], [data-rs-bor-cerrar], [data-rs-bor-desde-paso], [data-rs-bor-copiar], [data-rs-bor-rehacer], [data-rs-bor-anotar]');
            if (!t) return;
            var id;
            if (t.hasAttribute('data-rs-bor-abrir')) { abrirBorrador(''); return; }
            if ((id = t.getAttribute('data-rs-bor-desde-paso'))) { abrirBorrador(id); return; }
            if (t.hasAttribute('data-rs-bor-cerrar')) {
                bor = { abierto: false, caso: '', datos: {}, texto: '', editado: false, copiado: false }; // el registro de consultas no se toca
                dibujar();
                var ab = document.querySelector('[data-rs-bor-abrir]');
                if (ab) ab.focus();
                return;
            }
            if (t.hasAttribute('data-rs-bor-rehacer')) {
                bor.editado = false; regenerar();
                var ta = $('rs-bor-texto');
                if (ta) { ta.value = bor.texto; ta.focus(); }
                refrescarContador();
                return;
            }
            if (t.hasAttribute('data-rs-bor-copiar')) { copiarBorrador(); return; }
            if (t.hasAttribute('data-rs-bor-anotar')) {
                var cd = casoDef(bor.caso);
                if (!formCons.tema && cd && cd.id !== 'libre') formCons.tema = cd.titulo;
                dibujar();
                var cod = $('rs-c-codigo');
                if (cod) { if (cod.scrollIntoView) cod.scrollIntoView({ block: 'center', behavior: 'smooth' }); cod.focus({ preventScroll: true }); }
                estadoMsg('Escribe el código de seguimiento que te dio el SII y presiona «Agregar consulta».');
                return;
            }
            if (t.hasAttribute('data-rs-cons-agregar')) { agregarConsulta(); return; }
            if ((id = t.getAttribute('data-rs-cons-respondida')) || (id = t.getAttribute('data-rs-cons-reabrir'))) {
                var rr = ruta(), resp = t.hasAttribute('data-rs-cons-respondida');
                rr.consultas.forEach(function (c) { if (c.id === id) c.respondida = resp ? ctx.hoyIso() : ''; });
                guardar(soloValidas(rr), resp ? 'Consulta marcada como respondida.' : 'Consulta marcada sin respuesta.');
                return;
            }
            if ((id = t.getAttribute('data-rs-cons-borrar'))) { borrarConsulta = id; dibujar(); var bs = document.querySelector('[data-rs-cons-borrar-si]'); if (bs) bs.focus(); return; }
            if (t.hasAttribute('data-rs-cons-borrar-no')) { borrarConsulta = ''; dibujar(); return; }
            if ((id = t.getAttribute('data-rs-cons-borrar-si'))) {
                var rb = ruta();
                rb.consultas = rb.consultas.filter(function (c) { return c.id !== id; });
                borrarConsulta = '';
                guardar(soloValidas(rb), 'Consulta eliminada.');
                return;
            }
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

        function agregarConsulta() {
            var codigo = (($('rs-c-codigo') || {}).value || '').trim(), tema = (($('rs-c-tema') || {}).value || '').trim();
            var fecha = ($('rs-c-fecha') || {}).value || '', insistir = ($('rs-c-insistir') || {}).value || '';
            var hoy = ctx.hoyIso(), r = ruta();
            if (!codigo) { estadoMsg('Escribe el código de seguimiento que te dio el SII.', true); ($('rs-c-codigo') || {}).focus && $('rs-c-codigo').focus(); return; }
            if (!tema) { estadoMsg('Escribe de qué trata la consulta.', true); $('rs-c-tema').focus(); return; }
            if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha > hoy) { estadoMsg('Revisa la fecha de envío: no puede ser posterior a hoy.', true); return; }
            if (insistir && (!/^\d{4}-\d{2}-\d{2}$/.test(insistir) || insistir < fecha)) { estadoMsg('La fecha para insistir no puede ser anterior al envío.', true); return; }
            if (r.consultas.length >= 20) { estadoMsg('Puedes registrar hasta 20 consultas. Elimina las que ya no necesites.', true); return; }
            r.consultas.push({ id: idNuevo(), codigo: codigo.slice(0, 30), tema: tema.slice(0, 120), fecha: fecha, insistirEl: insistir, respondida: '' });
            var antes = formCons;
            formCons = { codigo: '', tema: '', fecha: '', insistir: '' };
            guardar(soloValidas(r), 'Consulta agregada.').then(function (ok) { if (ok === false && hayEmpresa()) { formCons = antes; dibujar(); } });
        }

        function copiarBorrador() {
            var ta = $('rs-bor-texto');
            if (!ta || !bor.texto.trim() || R.largoConsulta(bor.texto) > R.LIMITE_CONSULTA) return;
            function manual() { ta.focus(); ta.select(); estadoMsg('No pudimos copiarlo solos. El texto quedó seleccionado: cópialo con Ctrl+C (o mantén presionado en el celular).', true); }
            var p;
            try { p = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(bor.texto) : Promise.reject(); } catch (e) { p = Promise.reject(e); }
            p.then(function () {
                bor.copiado = true;
                estadoMsg('Texto copiado. Pégalo en el formulario de consultas del SII.');
                var btn = document.querySelector('[data-rs-bor-copiar]');
                if (btn) {
                    btn.innerHTML = '<span class="material-icons" aria-hidden="true">check</span>Copiado';
                    setTimeout(function () { var b2 = document.querySelector('[data-rs-bor-copiar]'); if (b2) b2.innerHTML = '<span class="material-icons" aria-hidden="true">content_copy</span>Copiar texto'; }, 2500);
                }
            }, manual);
        }

        // El servidor exige respuestas válidas o vacías: se mandan solo las respondidas
        function soloValidas(r) {
            var resp = {};
            Object.keys(r.respuestas).forEach(function (k) { if (r.respuestas[k]) resp[k] = r.respuestas[k]; });
            return { respuestas: resp, pasos: r.pasos, ocultaEnInicio: !!r.ocultaEnInicio, consultas: r.consultas || [] };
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
