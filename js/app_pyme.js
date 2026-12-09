/*
 * CalculoLaboral · software del Asistente Laboral Pyme en /app (v1.1.0)
 * Marco con menú lateral y rutas propias (/app, /app/trabajadores, /app/trabajadores/<id>/<pestaña>, /app/liquidaciones[/<id>],
 * /app/documentos?t=&d=, /app/vacaciones?t=, /app/calendario, /app/contratos, /app/empresa, /app/cuenta). Inicio es el cierre del mes: una fila por trabajador con el
 * estado de su liquidación, la franja de cifras, el panel de detalle y los avisos del mes.
 * Hereda del panel anterior (js/pyme_app.js) la entrada por correo, la ficha de empresa y trabajadores, las liquidaciones por mes,
 * los documentos (contrato, anexos y finiquito incluidos, sin salir del asistente), el Pase Pyme y los datos de la cuenta.
 * Requiere: rut_cl.js, liquidacion_parametros.js, liquidacion_valores.js, liquidacion_engine.js, liquidacion_documento.js, feriados_cl.js,
 * pyme_pendientes.js, pyme_liquidaciones.js, pyme_docs.js y pyme_vacaciones.js (antes que este archivo). La API es /api/pyme/*.
 * Todo texto de usuario se escapa antes de mostrarse.
 */
(function () {
    'use strict';

    var Rut = window.CLRut, P = window.CLLiquidacionParametros, F = window.CLFeriados, PEND = window.CLPymePendientes;
    var L = window.CLPymeLiquidaciones, E = window.CLLiquidacionEngine, VL = window.CLLiquidacionValores, DOC = window.CLLiquidacionDocumento, PD = window.CLPymeDocs;
    var VAC = window.CLPymeVacaciones;
    if (!Rut || !P || !F || !PEND || !L || !E || !VL || !DOC || !PD || !VAC || !document.getElementById('pm-panel')) return;

    var KEY_RESPALDO = 'cl_pyme_respaldo';
    var KEY_GENERADOR = 'cl_liq_v1';
    var KEY_IMPORTADO = 'cl_pyme_importado';
    var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    var MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
    var AFPS = Object.keys(P.VIGENCIAS[P.VIGENCIAS.length - 1].afp).sort();

    var estado = null;        // lo último que dijo el servidor
    var volvioDePago = false; // el aviso de ?pase= se atiende una sola vez
    var editandoId = null;    // id del trabajador cuya ficha está abierta (null = nuevo)
    var logoActual = '';      // data URL del logo en el formulario de la empresa
    var inicioSel = null;     // trabajador elegido en la grilla del cierre
    var vacSel = null;        // trabajador elegido en Vacaciones
    var vacCache = [];        // registros de vacaciones de la empresa (descifrados por el servidor)
    var docsCache = [];       // historial de documentos emitidos (tipo y fecha)
    var docPrefill = null;    // valores que trae la dirección para el comprobante de feriado
    var ejemplo = null;       // modo de ejemplo (js/pyme_demo.js): empresa ficticia en la memoria de la pestaña, sin servidor
    var KEY_EJEMPLO = 'cl_pyme_ejemplo';

    var $ = function (id) { return document.getElementById(id); };
    function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
    function pesos(n) { return '$' + Math.round(n || 0).toLocaleString('es-CL'); }
    function dos(n) { return n < 10 ? '0' + n : String(n); }
    function hoyIso() { var d = new Date(); return d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()); }
    function fechaLarga(iso) { var a = String(iso).slice(0, 10).split('-'); return +a[2] + ' de ' + MESES[+a[1] - 1] + ' de ' + a[0]; }
    function fechaCorta(iso) { var a = String(iso).slice(0, 10).split('-'); return +a[2] + ' ' + MESES_CORTOS[+a[1] - 1]; }
    function fechaCortaAnio(iso) { var a = String(iso).slice(0, 10).split('-'); return +a[2] + ' ' + MESES_CORTOS[+a[1] - 1] + ' ' + a[0]; }
    // Fecha de un instante (vencimiento del pase) en hora de Chile, para que de noche no se corra un día
    function isoChile(iso) {
        try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)); } catch (e) { return String(iso).slice(0, 10); }
    }
    function fechaVence(iso) { return fechaLarga(isoChile(iso)); }
    function guardado(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
    function guardar(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } }
    function plural(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }

    // Empresa con la que se trabaja (cuentas de estudios con varias empresas); se recuerda en este navegador
    var KEY_EMPRESA = 'cl_pyme_empresa', empresaSel = null, empresaNueva = false;
    var KEY_ESTUDIO = 'cl_pyme_estudio', estudioSel = null, listaEstudios = [], listaPortales = [], portalEmpresaSel = null, portalPeriodoSel = null;
    try { estudioSel = window.localStorage.getItem(KEY_ESTUDIO) || null; } catch (e) { /* sin almacenamiento */ }
    function recordarEstudio(id) {
        estudioSel = id || null;
        try { if (id) window.localStorage.setItem(KEY_ESTUDIO, id); else window.localStorage.removeItem(KEY_ESTUDIO); } catch (e) {}
    }
    try { empresaSel = window.localStorage.getItem(KEY_EMPRESA) || null; } catch (e) { /* sin almacenamiento */ }
    function recordarEmpresa(id) {
        empresaSel = id || null;
        try { if (id) window.localStorage.setItem(KEY_EMPRESA, id); else window.localStorage.removeItem(KEY_EMPRESA); } catch (e) { /* sin almacenamiento */ }
    }

    // ---------- API ----------
    function api(ruta, o) {
        o = o || {};
        if (ejemplo) return ejemplo.api(ruta, o);
        var url = '/api/pyme/' + ruta + (o.query ? '?' + new URLSearchParams(o.query).toString() : '');
        var init = { method: o.metodo || 'GET', credentials: 'same-origin', headers: {} };
        // Con varias empresas o estudios: con cuál se trabaja. Quien pasa empresaId o estudioId (aunque sea null) fija la petición a ese contexto
        var empH = o.empresaId !== undefined ? o.empresaId : empresaSel, estH = o.estudioId !== undefined ? o.estudioId : estudioSel;
        if (empH) init.headers['X-CL-Empresa'] = empH;
        if (estH) init.headers['X-CL-Estudio'] = estH;
        if (init.method !== 'GET') {
            init.headers['Content-Type'] = 'application/json';
            init.headers['X-CL-Pyme'] = '1';
            init.body = JSON.stringify(o.cuerpo || {});
        }
        return fetch(url, init).then(function (r) {
            return r.json().catch(function () { return null; }).then(function (d) { return { ok: r.ok, estado: r.status, datos: d || {} }; });
        }, function () {
            return { ok: false, estado: 0, datos: { error: 'No pudimos conectar. Revisa tu conexión e intenta de nuevo.' } };
        });
    }

    // Confirmación o error visible arriba del contenido
    function avisoGlobal(tipo, texto) {
        var icono = { ok: 'check_circle', info: 'info', error: 'error' }[tipo];
        $('pm-aviso-global').innerHTML = texto ? '<div class="lq-aviso lq-aviso-' + (tipo === 'error' ? 'error' : 'info') + '"><span class="material-icons" aria-hidden="true">' + icono + '</span><p>' + esc(texto) + '</p></div>' : '';
    }

    // Sesión vencida en cualquier llamada: vuelve a la entrada con un aviso
    function sinSesion(r) {
        if (r.estado === 401) { mostrar('entrada', 'Tu sesión venció. Entra de nuevo con tu correo.'); return true; }
        return false;
    }

    // ---------- pantallas generales ----------
    function mostrar(vista, nota) {
        $('pm-cargando').hidden = vista !== 'cargando';
        $('pm-fallo').hidden = vista !== 'fallo';
        $('pm-entrada').hidden = vista !== 'entrada';
        $('pm-panel').hidden = vista !== 'panel';
        if (vista === 'entrada') {
            document.title = 'Entrar · Asistente Laboral Pyme';
            $('pm-entrar-form').hidden = false;
            $('pm-entrar-listo').hidden = true;
            $('pm-entrar-error').hidden = true;
            var n = $('pm-entrada-nota');
            n.hidden = !nota;
            if (nota) n.querySelector('p').textContent = nota;
            var emailEl = $('pm-email');
            if (emailEl && !emailEl.value) {
                try {
                    var qc = new URLSearchParams(window.location.search).get('correo');
                    if (qc && /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(qc.trim())) emailEl.value = qc.trim();
                } catch (e) {}
            }
        }
    }

    function mensaje(el, tipo, texto) {
        el.className = 'lq-estado' + (tipo === 'ok' ? ' lq-estado-ok' : tipo === 'error' ? ' lq-estado-error' : '');
        el.textContent = texto || '';
    }

    // Confirmación propia (en vez de window.confirm): nombra la consecuencia en el botón y devuelve el foco
    function confirmar(titulo, texto, etiqueta) {
        var dlg = $('app-confirmar'), previo = document.activeElement;
        if (!dlg || typeof dlg.showModal !== 'function') return Promise.resolve(window.confirm(titulo + ' ' + texto));
        $('app-confirmar-titulo').textContent = titulo;
        $('app-confirmar-texto').textContent = texto;
        $('app-confirmar-ok').textContent = etiqueta;
        return new Promise(function (resolver) {
            dlg.addEventListener('close', function alCerrar() {
                dlg.removeEventListener('close', alCerrar);
                if (previo && previo.focus && document.contains(previo)) previo.focus();
                resolver(dlg.returnValue === 'ok');
            });
            dlg.returnValue = '';
            dlg.showModal();
            $('app-confirmar-cancelar').focus();
        });
    }

    // ---------- rutas ----------
    var VISTAS = { '': 'inicio', trabajadores: 'trabajadores', vacaciones: 'vacaciones', liquidaciones: 'liquidaciones', documentos: 'documentos', calendario: 'calendario', 'primeros-pasos': 'primeros-pasos', 'flujo-caja': 'flujo-caja', cobranzas: 'cobranzas', pagos: 'pagos', conciliacion: 'conciliacion', 'mi-contador': 'mi-contador', 'mi-portal': 'mi-portal', contratos: 'contratos', cumplimiento: 'datos-personales', 'datos-personales': 'datos-personales', empresa: 'empresa', equipo: 'equipo', portal: 'portal', cuenta: 'cuenta' };
    var TITULOS = { inicio: 'Cierre del mes', trabajadores: 'Trabajadores', trabajador: 'Trabajador', vacaciones: 'Vacaciones y permisos', liquidaciones: 'Liquidaciones', documentos: 'Documentos laborales', calendario: 'Calendario', 'primeros-pasos': 'Primeros pasos SII', 'flujo-caja': 'Flujo de caja', cobranzas: 'Cobranzas', pagos: 'Cuentas por pagar', conciliacion: 'Conciliación bancaria', 'mi-contador': 'Mi Contador y Cierre', 'mi-portal': 'Mi Portal del Colaborador', contratos: 'Contratos y finiquitos', 'datos-personales': 'Cumplimiento laboral, Ley Karin y Datos', empresa: 'Empresa', equipo: 'Equipo', portal: 'Portal del cliente', cuenta: 'Mi cuenta' };
    var vistaActual = null;
    var finanzasUI = null;
    var datosLeyUI = null;
    var rutaSiiUI = null;
    var equipoUI = null;

    function rutaActual() { return window.location.pathname.replace(/^\/app\/?/, '').replace(/\/+$/, ''); }
    function navegar(ruta, opciones) {
        opciones = opciones || {};
        var url = '/app' + (ruta ? '/' + ruta : '') + (opciones.query ? '?' + opciones.query : '');
        try {
            if (opciones.reemplazar) window.history.replaceState({}, '', url); else window.history.pushState({}, '', url);
        } catch (e) { window.location.href = url; return; }
        cerrarMenu(true);
        dibujarRuta();
        if (!opciones.sinScroll) window.scrollTo(0, 0);
        if (!opciones.reemplazar) enfocarTitulo();
    }
    // Al cambiar de sección el foco pasa al título: el lector de pantalla anuncia dónde está y el teclado parte de ahí
    function enfocarTitulo() {
        var h = document.querySelector('.vista:not([hidden]) .v-titulo');
        if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
    }
    window.addEventListener('popstate', function () { if (estado) dibujarRuta(); });

    document.addEventListener('click', function (e) {
        var a = e.target.closest('a[data-ruta]');
        if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        navegar(a.getAttribute('data-ruta'), { query: a.getAttribute('data-query') || '' });
    });

    // Menú en modo Pyme: por defecto se ve lo laboral; «Negocio y contador» y «Equipo del estudio» se activan en Mi cuenta.
    // La elección ('on' u 'off') se guarda cifrada con la empresa (PUT /api/pyme/preferencias). Sin elección, se activan solas si la cuenta ya las usa.
    // KEY_HERRAMIENTAS es donde la versión 1.54 la guardaba en el navegador: solo se lee si la empresa todavía no tiene una guardada.
    var KEY_HERRAMIENTAS = 'cl_pyme_herramientas';
    var RUTAS_HERRAMIENTAS = ['flujo-caja', 'cobranzas', 'pagos', 'conciliacion', 'mi-contador', 'equipo'];
    function preferenciaHerramientas() {
        var srv = estado && estado.preferencias && estado.preferencias.herramientas;
        if (srv === 'on' || srv === 'off') return srv;
        try { var v = window.localStorage.getItem(KEY_HERRAMIENTAS); return v === 'on' || v === 'off' ? v : ''; } catch (e) { return ''; }
    }
    function herramientasVisibles() {
        if (!estado) return false;
        if (estado.ejemplo) return true;
        var pref = preferenciaHerramientas();
        if (pref) return pref === 'on';
        if ((estado.empresas || []).length > 1 || listaEstudios.length > 1) return true;
        return !!(finanzasUI && finanzasUI.tieneDatos && finanzasUI.tieneDatos());
    }
    function dibujarHerramientas() {
        var chk = $('pm-herramientas'), visibles = herramientasVisibles();
        if (chk && !chk.dataset.guardando) { chk.checked = visibles; chk.disabled = !!estado.ejemplo || !estado.empresa; }
        var nota = $('pm-herramientas-ejemplo');
        if (nota) nota.hidden = !estado.ejemplo;
    }
    function cambiarHerramientas(chk) {
        var si = chk.checked, msg = $('pm-herramientas-estado');
        chk.dataset.guardando = '1';
        chk.disabled = true;
        mensaje(msg, '', 'Guardando…');
        api('preferencias', { metodo: 'PUT', cuerpo: { preferencias: { herramientas: si ? 'on' : 'off' } } }).then(function (r) {
            delete chk.dataset.guardando;
            chk.disabled = false;
            if (sinSesion(r)) return;
            if (!r.ok) {
                chk.checked = !si;
                mensaje(msg, 'error', (r.datos && r.datos.codigo === 'sin_permiso') ? 'Tu rol en este estudio no permite cambiar el menú de esta empresa.' : ((r.datos && r.datos.error) || 'No pudimos guardar el cambio. Intenta de nuevo.'));
                return;
            }
            estado.preferencias = r.datos.preferencias;
            try { window.localStorage.removeItem(KEY_HERRAMIENTAS); } catch (e) { /* sin almacenamiento */ }
            dibujarRuta();
            mensaje(msg, 'ok', si ? 'Listo: el menú muestra Negocio y contador y Equipo del estudio.' : 'Listo: el menú queda con lo laboral. Puedes volver a activarlas aquí cuando quieras.');
        });
    }

    function dibujarRuta() {
        if (!estado) return;
        var partes = rutaActual().split('/'), base = partes[0] || '';
        var vista = VISTAS.hasOwnProperty(base) ? VISTAS[base] : null;
        if (vista === null) { navegar('', { reemplazar: true }); return; }
        if (base === 'trabajadores' && partes[1]) vista = 'trabajador';
        if (vista !== vistaActual) avisoGlobal('', '');
        if (vista !== 'empresa') empresaNueva = false;
        vistaActual = vista;
        Array.prototype.forEach.call(document.querySelectorAll('.vista'), function (s) { s.hidden = s.getAttribute('data-vista') !== vista; });
        var navActivo = base === 'datos-personales' ? 'cumplimiento' : base;
        Array.prototype.forEach.call(document.querySelectorAll('[data-nav]'), function (a) {
            if (a.getAttribute('data-nav') === navActivo) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
        });
        document.title = TITULOS[vista] + ' · Asistente Laboral Pyme';
        // Sin empresa o sin trabajadores el menú se queda con lo del primer cierre; lo demás aparece al tener datos
        var arranque = !estado.empresa || !(estado.trabajadores || []).length;
        $('pm-panel').classList.toggle('app-arranque', arranque);
        // Modo Pyme: sin las herramientas de negocio y contador, salvo que se esté en una de ellas
        var modoPyme = !arranque && !herramientasVisibles() && RUTAS_HERRAMIENTAS.indexOf(base) < 0;
        $('pm-panel').classList.toggle('app-modo-pyme', modoPyme);
        var enBarra = arranque ? ['', 'trabajadores', 'liquidaciones'] : modoPyme ? ['', 'trabajadores', 'liquidaciones', 'calendario'] : ['', 'trabajadores', 'flujo-caja', 'liquidaciones'];
        if (enBarra.indexOf(base) < 0) $('app-mas').setAttribute('aria-current', 'page'); else $('app-mas').removeAttribute('aria-current');
        dibujarHerramientas();
        if (finanzasUI) finanzasUI.actualizarInsigniasYBanner();
        if (datosLeyUI) datosLeyUI.actualizarInsignia();
        if (vista === 'inicio') dibujarInicio();
        else if (vista === 'trabajadores') dibujarTrabajadores();
        else if (vista === 'trabajador') abrirCarpeta(partes[1], partes[2] || 'ficha');
        else if (vista === 'liquidaciones') rutaLiquidaciones(partes[1]);
        else if (vista === 'documentos') rutaDocumentos();
        else if (vista === 'vacaciones') rutaVacaciones();
        else if (vista === 'calendario') dibujarCalendario();
        else if (vista === 'primeros-pasos' && rutaSiiUI) rutaSiiUI.dibujar();
        else if (vista === 'flujo-caja' && finanzasUI) finanzasUI.dibujarFlujoCaja();
        else if (vista === 'cobranzas' && finanzasUI) finanzasUI.dibujarCobranzas();
        else if (vista === 'pagos' && finanzasUI) finanzasUI.dibujarPagos();
        else if (vista === 'conciliacion' && finanzasUI) finanzasUI.dibujarConciliacion();
        else if (vista === 'mi-contador' && finanzasUI) finanzasUI.dibujarMiContador();
        else if (vista === 'mi-portal' && equipoUI) equipoUI.dibujarMiPortal();
        else if (vista === 'contratos') dibujarContratos();
        else if (vista === 'datos-personales' && datosLeyUI) {
            var dpTab = new URLSearchParams(window.location.search).get('tab');
            datosLeyUI.dibujar(dpTab || undefined);
        }
        else if (vista === 'empresa') { dibujarEmpresa(); dibujarPortalEmpresa(); }
        else if (vista === 'equipo') dibujarEquipo();
        else if (vista === 'portal') dibujarPortal();
        else if (vista === 'cuenta') { dibujarCuenta(); dibujarActividad(); }
        contarVista(vista === 'trabajador' ? 'trabajadores/' + (partes[1] === 'nuevo' ? 'nuevo' : 'carpeta/' + (partes[2] || 'ficha')) : base);
    }

    var ejemploDesdeUrl = false;
    function medirEvento(nombre, params) {
        try { if (window.gtag) window.gtag('event', nombre, params || {}); } catch (e) { /* sin analítica */ }
    }
    // Visitas en GA4 con rutas genéricas: nunca se envían ids de trabajadores
    function contarVista(ruta) {
        var r = ejemploDesdeUrl && !ruta ? 'ejemplo' : ruta;
        if (ejemploDesdeUrl && !ruta) ejemploDesdeUrl = false;
        var path = '/app' + (r ? '/' + r : '');
        medirEvento('page_view', { page_title: document.title, page_path: path, page_location: window.location.origin + path });
    }

    // Menú en pantallas chicas
    var disparadorMenu = null;
    function inertar(si) { ['app-principal', 'app-barra'].forEach(function (id) { var el = $(id); if (el) { if (si) el.setAttribute('inert', ''); else el.removeAttribute('inert'); } }); }
    function cerrarMenu(sinFoco) {
        var estabaAbierto = $('pm-panel').classList.contains('menu-abierto');
        $('pm-panel').classList.remove('menu-abierto'); $('app-menu').setAttribute('aria-expanded', 'false'); $('app-mas').setAttribute('aria-expanded', 'false');
        inertar(false);
        if (estabaAbierto && sinFoco !== true && disparadorMenu && disparadorMenu.focus) disparadorMenu.focus();
    }
    function abrirMenu(disparador) {
        disparadorMenu = disparador;
        $('pm-panel').classList.add('menu-abierto');
        $('app-mas').setAttribute('aria-expanded', 'true');
        inertar(true);
        var primero = $('app-cerrar'); if (primero) primero.focus();
    }
    $('app-menu').addEventListener('click', function () { if ($('pm-panel').classList.contains('menu-abierto')) cerrarMenu(); else abrirMenu($('app-menu')); });
    $('app-mas').addEventListener('click', function () { abrirMenu($('app-mas')); });
    $('pm-herramientas').addEventListener('change', function () { cambiarHerramientas(this); });
    $('app-mas-herramientas').addEventListener('click', function () {
        navegar('cuenta');
        var sec = $('pm-sec-menu');
        if (sec) { sec.scrollIntoView({ block: 'center' }); $('pm-herramientas').focus({ preventScroll: true }); }
    });
    $('app-cerrar').addEventListener('click', function () { cerrarMenu(); });
    $('app-velo').addEventListener('click', function () { cerrarMenu(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('pm-panel').classList.contains('menu-abierto')) cerrarMenu(); });

    // ---------- campos de formulario ----------
    function valorDe(el) {
        if (el.type === 'checkbox') return el.checked;
        var tipo = el.getAttribute('data-tipo'), v = el.value.trim();
        if (tipo === 'pesos' || tipo === 'num') return v === '' ? '' : parseInt(v.replace(/\D/g, ''), 10) || 0;
        return v;
    }
    function ponerValor(el, v) {
        if (el.type === 'checkbox') { el.checked = !!v; return; }
        var tipo = el.getAttribute('data-tipo');
        if (v === undefined || v === null || v === '') { el.value = ''; return; }
        if (tipo === 'pesos') el.value = v > 0 ? pesos(v) : '';
        else if (tipo === 'uf' || tipo === 'dec') el.value = v ? String(v).replace('.', ',') : '';
        else el.value = String(v);
    }
    function recoger(form) {
        var o = {};
        Array.prototype.forEach.call(form.querySelectorAll('[data-k]'), function (el) { o[el.getAttribute('data-k')] = valorDe(el); });
        return o;
    }
    function llenar(form, datos) {
        Array.prototype.forEach.call(form.querySelectorAll('[data-k]'), function (el) { ponerValor(el, datos[el.getAttribute('data-k')]); });
    }
    function limpiarErrores(form) {
        Array.prototype.forEach.call(form.querySelectorAll('[data-error]'), function (p) { p.hidden = true; p.textContent = ''; });
        Array.prototype.forEach.call(form.querySelectorAll('[aria-invalid]'), function (el) { el.removeAttribute('aria-invalid'); });
    }
    function mostrarErrores(form, errores) {
        var primero = null;
        Object.keys(errores || {}).forEach(function (k) {
            var p = form.querySelector('[data-error="' + k + '"]'), campo = form.querySelector('[data-k="' + k + '"]');
            if (p) { p.textContent = errores[k]; p.hidden = false; }
            if (campo) { campo.setAttribute('aria-invalid', 'true'); if (!primero) primero = campo; }
        });
        if (primero) primero.focus();
    }
    function aplicarMascaras(form) {
        form.addEventListener('blur', function (e) {
            var el = e.target, tipo = el.getAttribute && el.getAttribute('data-tipo');
            if (!tipo) return;
            if (tipo === 'rut') el.value = Rut.formatear(el.value);
            else if (tipo === 'pesos') { var n = parseInt(el.value.replace(/\D/g, ''), 10); el.value = n > 0 ? pesos(n) : ''; }
        }, true);
        form.addEventListener('input', function (e) {
            var el = e.target, tipo = el.getAttribute && el.getAttribute('data-tipo');
            if (tipo === 'num') el.value = el.value.replace(/\D/g, '');
            else if (tipo === 'uf' || tipo === 'dec') el.value = el.value.replace(/[^\d,.]/g, '');
        });
    }
    function condicionales() {
        var f = $('pm-trab-form');
        var contrato = f.querySelector('[data-k="contrato"]').value, salud = f.querySelector('[data-k="salud"]').value;
        Array.prototype.forEach.call(f.querySelectorAll('[data-si-contrato]'), function (el) { el.hidden = el.getAttribute('data-si-contrato') !== contrato; });
        Array.prototype.forEach.call(f.querySelectorAll('[data-si-salud]'), function (el) { el.hidden = el.getAttribute('data-si-salud') !== salud; });
        var reaj = f.querySelector('[data-k="reajusteIPC"]').value;
        Array.prototype.forEach.call(f.querySelectorAll('[data-si-reaj]'), function (el) { el.hidden = reaj === 'no'; });
    }

    // ---------- entrar y salir ----------
    $('pm-entrar-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var correo = $('pm-email').value.trim(), err = $('pm-entrar-error'), btn = $('pm-entrar-btn');
        err.hidden = true;
        if (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(correo)) { err.textContent = 'Escribe un correo válido.'; err.hidden = false; $('pm-email').focus(); return; }
        btn.disabled = true;
        api('entrar', { metodo: 'POST', cuerpo: { email: correo } }).then(function (r) {
            btn.disabled = false;
            if (r.ok) {
                var qOrigen = '';
                try { qOrigen = new URLSearchParams(window.location.search).get('correo') ? 'postcompra' : 'directo'; } catch (ex) { qOrigen = 'directo'; }
                medirEvento('app_signup', { origen: qOrigen });
                $('pm-entrar-form').hidden = true; $('pm-entrar-listo').hidden = false; return;
            }
            err.textContent = r.datos.error || 'No pudimos enviar el enlace. Intenta de nuevo.';
            err.hidden = false;
        });
    });
    $('pm-otro-correo').addEventListener('click', function () {
        $('pm-entrar-form').hidden = false; $('pm-entrar-listo').hidden = true; $('pm-email').value = ''; $('pm-email').focus();
    });
    $('pm-reintentar').addEventListener('click', function () { mostrar('cargando'); arrancar(); });
    $('pm-salir').addEventListener('click', function () {
        if (ejemplo) { salirEjemplo(); return; }
        api('salir', { metodo: 'POST' }).then(function () { reiniciar(); mostrar('entrada'); });
    });

    // ---------- opiniones del piloto ----------
    var KEY_OPINION = 'cl_pyme_opinion', KEY_GESTION = 'cl_pyme_gestion', KEY_FB_CIERRE = 'cl_pyme_fb_cierre', usoRapido = '';
    function estadoOpinion() { try { return JSON.parse(guardado(KEY_OPINION) || '{}') || {}; } catch (e) { return {}; } }
    function marcarOpinion(clave) { var o = estadoOpinion(); o[clave] = new Date().toISOString(); guardar(KEY_OPINION, JSON.stringify(o)); }
    // La invitación del cierre del mes aparece durante el piloto, salvo si ya opinó (30 días) o dijo «ahora no» (7 días)
    function dibujarInvitacionOpinion() {
        var caja = $('ini-opinion'), o = estadoOpinion(), ahora = Date.now(), dia = 86400000;
        // Solo se pide la opinión a quien ya preparó una liquidación: antes no hay nada que opinar
        var sinUso = !estado || !estado.empresa || !(estado.trabajadores || []).length || !filasDelMes().some(function (f) { return f.est === 'guardada' || f.est === 'emitida'; });
        var oculta = sinUso || !enPiloto() || (o.enviada && ahora - Date.parse(o.enviada) < 30 * dia) || (o.cerrada && ahora - Date.parse(o.cerrada) < 7 * dia);
        caja.hidden = !!oculta;
    }
    var stripGestion = $('ini-gestion-strip');
    if (stripGestion) {
        stripGestion.addEventListener('click', function (e) {
            var btn = e.target.closest && e.target.closest('[data-gestion]');
            if (!btn) return;
            var val = btn.getAttribute('data-gestion');
            guardar(KEY_GESTION, val);
            Array.prototype.forEach.call(stripGestion.querySelectorAll('[data-gestion]'), function (b) { b.classList.toggle('seleccionado', b === btn); });
            var fb = $('ini-gestion-feedback');
            if (fb) fb.hidden = false;
            medirEvento('app_gestion_inicial', { metodo: val });
            window.setTimeout(function () { if (stripGestion) stripGestion.hidden = true; }, 2500);
        });
    }
    var opOpciones = $('ini-opinion-opciones');
    if (opOpciones) {
        opOpciones.addEventListener('click', function (e) {
            var b = e.target.closest && e.target.closest('[data-uso]');
            if (!b) return;
            usoRapido = b.getAttribute('data-uso');
            Array.prototype.forEach.call(opOpciones.querySelectorAll('[data-uso]'), function (x) { x.classList.toggle('btn-primario', x === b); });
            if ($('ini-opinion-extendida')) $('ini-opinion-extendida').hidden = false;
            if ($('ini-opinion-cambio-txt')) $('ini-opinion-cambio-txt').focus();
        });
    }
    if ($('btn-enviar-opinion-rapida')) {
        $('btn-enviar-opinion-rapida').addEventListener('click', function () {
            if (!usoRapido) return;
            var est = $('ini-opinion-estado'), btn = $('btn-enviar-opinion-rapida');
            var extra = ($('ini-opinion-cambio-txt') && $('ini-opinion-cambio-txt').value || '').trim();
            var contacto = !!($('ini-opinion-escribir') && $('ini-opinion-escribir').checked);
            var TIPO = { si: 'funciona', cambios: 'sugerencia', no: 'no_funciona' };
            var ETIQUETA = { si: 'Sí, me sirvió', cambios: 'Con cambios', no: 'No' };
            var texto = 'Próximo mes: ' + (ETIQUETA[usoRapido] || usoRapido) + (extra ? '. ' + extra : '.');
            if (ejemplo) {
                marcarOpinion('enviada');
                if ($('ini-opinion-opciones')) $('ini-opinion-opciones').hidden = true;
                if ($('ini-opinion-extendida')) $('ini-opinion-extendida').hidden = true;
                if ($('ini-opinion-gracias')) $('ini-opinion-gracias').hidden = false;
                return;
            }
            btn.disabled = true;
            mensaje(est, '', 'Enviando…');
            api('comentario', { metodo: 'POST', cuerpo: { comentario: { tipo: TIPO[usoRapido] || 'otro', texto: texto, pantalla: 'cierre_rapido', contacto: contacto } } }).then(function (r) {
                btn.disabled = false;
                if (sinSesion(r)) return;
                if (!r.ok) { mensaje(est, 'error', r.datos.error || 'No pudimos enviarla. Intenta de nuevo.'); return; }
                marcarOpinion('enviada');
                medirEvento('app_opinion', { uso: usoRapido, canal: 'cierre_rapido' });
                if ($('ini-opinion-opciones')) $('ini-opinion-opciones').hidden = true;
                if ($('ini-opinion-extendida')) $('ini-opinion-extendida').hidden = true;
                if ($('ini-opinion-gracias')) $('ini-opinion-gracias').hidden = false;
            });
        });
    }
    function abrirOpinion(origen) {
        var dlg = $('pm-opinion');
        if (!dlg || typeof dlg.showModal !== 'function' || !estado) return;
        $('pm-opinion-form').hidden = false;
        $('pm-opinion-gracias').hidden = true;
        $('pm-opinion-texto').value = '';
        $('pm-opinion-contacto').checked = false;
        $('pm-opinion-correo').textContent = estado.cuenta.email;
        Array.prototype.forEach.call(document.querySelectorAll('input[name="pm-opinion-tipo"]'), function (r) { r.checked = false; });
        mensaje($('pm-opinion-estado'), '', '');
        dlg.setAttribute('data-origen', origen || '');
        dlg.showModal();
        $('pm-opinion-texto').focus();
    }
    document.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('[data-abrir-opinion], #pm-opinion-abrir');
        if (b) { e.preventDefault(); abrirOpinion(b.getAttribute('data-abrir-opinion') || 'menu'); }
    });
    $('pm-opinion-cerrar').addEventListener('click', function () { $('pm-opinion').close(); });
    $('pm-opinion-listo').addEventListener('click', function () { $('pm-opinion').close(); });
    $('pm-opinion-cancelar').addEventListener('click', function () { $('pm-opinion').close(); });
    $('ini-opinion-ahora-no').addEventListener('click', function () { marcarOpinion('cerrada'); dibujarInvitacionOpinion(); });
    $('pm-opinion-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var est = $('pm-opinion-estado'), marcada = document.querySelector('input[name="pm-opinion-tipo"]:checked'), texto = $('pm-opinion-texto').value.trim();
        if (!marcada) { mensaje(est, 'error', 'Elige qué quieres contarnos.'); return; }
        if (texto.length < 5) { mensaje(est, 'error', 'Cuéntanos un poco más (al menos 5 caracteres).'); $('pm-opinion-texto').focus(); return; }
        var btn = $('pm-opinion-enviar');
        btn.disabled = true;
        mensaje(est, '', 'Enviando…');
        api('comentario', { metodo: 'POST', cuerpo: { comentario: { tipo: marcada.value, texto: texto, pantalla: vistaActual || '', contacto: $('pm-opinion-contacto').checked } } }).then(function (r) {
            btn.disabled = false;
            if (sinSesion(r)) { $('pm-opinion').close(); return; }
            if (!r.ok) { mensaje(est, 'error', r.datos.error || 'No pudimos enviarla. Intenta de nuevo.'); return; }
            marcarOpinion('enviada');
            medirEvento('app_opinion', { uso: marcada.value, canal: 'modal' });
            dibujarInvitacionOpinion();
            $('pm-opinion-form').hidden = true;
            $('pm-opinion-gracias').hidden = false;
            $('pm-opinion-listo').focus();
        });
    });

    // ---------- modo de ejemplo ----------
    var SCRIPTS_EJEMPLO = ['/js/pyme_demo_servidor.js?v=1.0.11', '/js/pyme_demo.js?v=1.0.9'];
    var KEY_PERFIL_DEMO = 'cl_pyme_demo_perfil';
    var perfilDemo = 'dueno';
    function recordarEjemplo(si) { try { if (si) window.sessionStorage.setItem(KEY_EJEMPLO, '1'); else window.sessionStorage.removeItem(KEY_EJEMPLO); } catch (e) { /* sin almacenamiento */ } }
    function ejemploRecordado() { try { return window.sessionStorage.getItem(KEY_EJEMPLO) === '1'; } catch (e) { return false; } }
    function recordarPerfilDemo(p) { try { if (p) window.sessionStorage.setItem(KEY_PERFIL_DEMO, p); else window.sessionStorage.removeItem(KEY_PERFIL_DEMO); } catch (e) { /* sin almacenamiento */ } }
    function normalizarPerfilDemo(p) { return (p === 'contador' || p === 'trabajador') ? p : 'dueno'; }
    function perfilDemoRecordado() { try { return normalizarPerfilDemo(window.sessionStorage.getItem(KEY_PERFIL_DEMO)); } catch (e) { return 'dueno'; } }
    function actualizarBarraPerfilDemo() {
        var bDueno = $('pm-ver-dueno');
        var bCont = $('pm-ver-contador');
        var bTrab = $('pm-ver-trabajador');
        var txt = $('pm-demo-empresa-txt');
        var esCont = perfilDemo === 'contador';
        var esTrab = perfilDemo === 'trabajador';
        if (bDueno) bDueno.setAttribute('aria-pressed', perfilDemo === 'dueno' ? 'true' : 'false');
        if (bCont) bCont.setAttribute('aria-pressed', esCont ? 'true' : 'false');
        if (bTrab) bTrab.setAttribute('aria-pressed', esTrab ? 'true' : 'false');
        if (txt) {
            var desc = esTrab ? 'Vista Trabajador (Mi Portal personal)' : esCont ? 'Vista Contador (ProPyme 14 D3 · F29 y cierre)' : 'Vista Dueño Pyme (caja, cobros y pagos)';
            txt.innerHTML = '<strong>Panadería Los Aromos SpA</strong> · ' + desc;
        }
        if ($('pm-panel')) {
            $('pm-panel').classList.toggle('demo-vista-contador', esCont);
            $('pm-panel').classList.toggle('demo-vista-trabajador', esTrab);
        }
    }
    function cambiarPerfilDemo(nuevo) {
        perfilDemo = normalizarPerfilDemo(nuevo);
        recordarPerfilDemo(perfilDemo);
        actualizarBarraPerfilDemo();
        if (perfilDemo === 'trabajador') {
            navegar('mi-portal', { reemplazar: true });
            return;
        }
        if (vistaActual === 'mi-portal') {
            navegar(perfilDemo === 'contador' ? 'mi-contador' : '', { reemplazar: true });
            return;
        }
        if (finanzasUI) finanzasUI.redibujarVistaActiva();
    }
    function cargarScript(src) {
        return new Promise(function (resolver, rechazar) {
            var s = document.createElement('script');
            s.src = src;
            s.onload = resolver;
            s.onerror = function () { rechazar(new Error(src)); };
            document.head.appendChild(s);
        });
    }
    function mesAnteriorDe(p) { var a = p.split('-').map(Number); return a[1] === 1 ? (a[0] - 1) + '-12' : a[0] + '-' + dos(a[1] - 1); }
    function entrarEjemplo(perfilOpcional, rutaDestino) {
        mostrar('cargando');
        if (perfilOpcional === 'contador' || perfilOpcional === 'dueno' || perfilOpcional === 'trabajador') {
            perfilDemo = perfilOpcional;
        } else {
            perfilDemo = perfilDemoRecordado();
        }
        recordarPerfilDemo(perfilDemo);
        var periodo = periodoPorDefecto();
        var listos = window.CLPymeDemo && window.CLPymeDemoServidor ? Promise.resolve() : SCRIPTS_EJEMPLO.reduce(function (p, src) { return p.then(function () { return cargarScript(src); }); }, Promise.resolve());
        return listos.then(function () {
            return window.CLPymeDemo.crear({ hoy: hoyIso(), periodo: periodo });
        }).then(function (demo) {
            reiniciar();
            ejemplo = demo;
            recordarEjemplo(true);
            return sembrarMesesEjemplo(periodo);
        }).then(function () {
            if (rutaActual() === 'ejemplo') {
                ejemploDesdeUrl = true;
                try { window.history.replaceState({}, '', '/app'); } catch (e) { /* sigue igual */ }
            }
            return cargar();
        }).then(function () {
            actualizarBarraPerfilDemo();
            if (typeof rutaDestino === 'string') navegar(rutaDestino, { reemplazar: true });
        }).catch(function () {
            ejemplo = null;
            recordarEjemplo(false);
            reiniciar();
            $('pm-fallo-texto').textContent = 'No pudimos abrir el ejemplo. Revisa tu conexión e intenta de nuevo.';
            mostrar('fallo');
        });
    }
    // Las liquidaciones del ejemplo se guardan con el mismo camino que las del usuario (cuotas, licencias, semana corrida y cálculo)
    function sembrarMesesEjemplo(P) {
        var Pa = mesAnteriorDe(P);
        return api('estado').then(function (r) {
            if (!r.ok) throw new Error('estado');
            estado = r.datos;
            return Promise.all([asegurarValores(Pa), asegurarValores(P)]);
        }).then(function () {
            return ejemplo.meses(Pa, P).reduce(function (p, x) {
                return p.then(function () {
                    var t = (estado.trabajadores || []).filter(function (w) { return Rut.formatear(w.rut) === Rut.formatear(x.rut); })[0];
                    if (!t) return;
                    return guardarRegistro(t.id, Object.assign(L.mesBase(t, x.periodo), x.cambios), x.periodo);
                });
            }, Promise.resolve());
        }).then(function () { estado = null; mesesCache = {}; });
    }
    // Al salir del ejemplo se vuelve a la cuenta (si hay sesión) o a la entrada
    function salirEjemplo() {
        ejemplo = null;
        perfilDemo = 'dueno';
        recordarEjemplo(false);
        recordarPerfilDemo('');
        reiniciar();
        $('pm-ejemplo-franja').hidden = true;
        try { window.history.replaceState({}, '', '/app'); } catch (e) { /* sigue igual */ }
        mostrar('cargando');
        arrancar();
    }
    if ($('pm-ejemplo')) $('pm-ejemplo').addEventListener('click', function () { entrarEjemplo('dueno', ''); });
    if ($('pm-demo-dueno')) $('pm-demo-dueno').addEventListener('click', function () { entrarEjemplo('dueno', ''); });
    if ($('pm-demo-contador')) $('pm-demo-contador').addEventListener('click', function () { entrarEjemplo('contador', 'mi-contador'); });
    if ($('pm-demo-trabajador')) $('pm-demo-trabajador').addEventListener('click', function () { entrarEjemplo('trabajador', 'mi-portal'); });
    if ($('pm-ver-dueno')) $('pm-ver-dueno').addEventListener('click', function () { cambiarPerfilDemo('dueno'); });
    if ($('pm-ver-contador')) $('pm-ver-contador').addEventListener('click', function () { cambiarPerfilDemo('contador'); });
    if ($('pm-ver-trabajador')) $('pm-ver-trabajador').addEventListener('click', function () { cambiarPerfilDemo('trabajador'); });
    $('pm-ejemplo-salir').addEventListener('click', salirEjemplo);
    $('pm-ejemplo-entrar').addEventListener('click', salirEjemplo);

    // Olvida todo lo que se cargó de la cuenta (al salir o al eliminarla)
    function reiniciar() {
        estado = null; mesesCache = {}; honCache = {}; honEdit = null; enlacesCache = {}; enlaceNuevo = null; editando = null; periodoSel = null; ultimasImpresas = []; inicioSel = null; vistaActual = null;
        vacSel = null; vacCache = []; docsCache = []; docPrefill = null;
        docSel = { trabajadorId: null, tipo: null, datos: {}, intento: false, listo: false };
        if (finanzasUI) finanzasUI.limpiarEjemplo();
        if (equipoUI) equipoUI.limpiarEjemplo();
        $('print-section').innerHTML = '';
        $('pm-liq-editor').hidden = true;
    }

    // ---------- carga del estado ----------
    function cargar() {
        return api('estado').then(function (r) {
            if (sinSesion(r)) return;
            if (!r.ok && r.estado === 404 && r.datos.codigo === 'no_existe' && empresaSel) {
                // La empresa recordada ya no existe (o es de otra cuenta): se vuelve a la primera
                recordarEmpresa(null);
                return cargar();
            }
            if (!r.ok) {
                // Sin conexión o falla del servidor: la sesión puede seguir vigente, así que se ofrece reintentar en vez de pedir el correo
                if (r.estado === 0 || r.estado >= 500) { $('pm-fallo-texto').textContent = r.estado === 0 ? 'Revisa tu conexión a internet e intenta de nuevo. Tus datos siguen guardados.' : 'Tuvimos un problema en nuestro servidor. Intenta de nuevo en unos minutos; tus datos siguen guardados.'; mostrar('fallo'); return; }
                mostrar('entrada', r.datos.error || 'No pudimos cargar tus datos.'); return;
            }
            estado = r.datos;
            if (!ejemplo && estado.empresaId) recordarEmpresa(estado.empresaId);
            if (!periodoSel) periodoSel = periodoPorDefecto();
            dibujarMarco();
            mostrar('panel');
            if (!volvioDePago) { volvioDePago = true; volverDePago(); }
            dibujarRuta();
            return Promise.all([cargarLiquidaciones(), cargarExtras()]);
        });
    }

    // Vacaciones e historial de documentos: se cargan aparte y redibujan solo lo que los muestra
    function cargarExtras() {
        if (finanzasUI && finanzasUI.cargar) finanzasUI.cargar();   // redibuja por su cuenta al llegar
        return Promise.all([api('vacaciones'), api('documentos')]).then(function (rs) {
            if (rs.some(sinSesion)) return;
            if (rs[0].ok) vacCache = rs[0].datos.vacaciones || [];
            if (rs[1].ok) docsCache = rs[1].datos.documentos || [];
            redibujarExtras();
        });
    }
    function redibujarExtras() {
        if (!estado) return;
        if (vistaActual === 'inicio') dibujarInicio();
        else if (vistaActual === 'vacaciones') dibujarVacaciones();
        else if (vistaActual === 'calendario') dibujarCalendario();
        else if (vistaActual === 'documentos') dibujarHistorialDocs();
        else if (vistaActual === 'contratos') dibujarContratos();
        else if (vistaActual === 'trabajador') {
            var p = rutaActual().split('/');
            if (p[2] === 'vacaciones' || p[2] === 'documentos') abrirCarpeta(p[1], p[2]);
        }
    }
    function vacDe(id) { return vacCache.filter(function (v) { return v.trabajadorId === id; }); }
    function resumenVac(t) { return VAC.resumen(t, vacDe(t.id), hoyIso()); }
    function textoDias(n) { return plural(n, 'día', 'días'); }
    function rangoCorto(desde, hasta) {
        if (desde === hasta) return fechaCorta(desde);
        return desde.slice(0, 7) === hasta.slice(0, 7) ? (+desde.slice(8)) + ' al ' + fechaCorta(hasta) : fechaCorta(desde) + ' al ' + fechaCorta(hasta);
    }

    // Lo que se ve en todas las pantallas: empresa en el menú, cuenta y pase en la barra
    function dibujarMarco() {
        var e = estado.empresa;
        $('app-empresa-nombre').textContent = e ? e.razonSocial : 'Tu empresa';
        $('app-empresa-rut').textContent = e ? 'RUT ' + Rut.formatear(e.rut) : 'Faltan los datos de la empresa';
        $('pm-correo').textContent = estado.cuenta.email;
        $('cuenta-correo').textContent = estado.cuenta.email;
        dibujarEmpresas();
        // Selector de estudio cuando la persona pertenece a más de uno
        var wrapEst = $('app-estudio-wrap'), selEst = $('app-estudio-sel');
        if (wrapEst && selEst) {
            if (listaEstudios.length > 1) {
                wrapEst.hidden = false;
                selEst.innerHTML = listaEstudios.map(function (s) {
                    var texto = s.propio ? 'Mi estudio (titular)' : (s.titular + ' (' + (s.rol === 'admin' ? 'administrador' : s.rol) + ')');
                    var val = s.propio ? '' : s.estudioId;
                    return '<option value="' + esc(val) + '"' + (val === (estudioSel || '') ? ' selected' : '') + '>' + esc(texto) + '</option>';
                }).join('');
                if (!selEst._bound) {
                    selEst._bound = true;
                    selEst.addEventListener('change', function () {
                        recordarEstudio(this.value);
                        recordarEmpresa(null);
                        window.location.href = '/app';
                    });
                }
            } else {
                wrapEst.hidden = true;
            }
        }
        var navEq = $('app-nav-equipo');
        if (navEq) navEq.hidden = !!ejemplo;
        var navPortal = $('app-nav-portal');
        if (navPortal) navPortal.hidden = !listaPortales || listaPortales.length === 0;
        var lim = estado.limites, caja = $('app-pase'), txt = $('app-pase-texto');
        caja.classList.remove('vigente', 'porvencer', 'ejemplo');
        $('pm-ejemplo-franja').hidden = !estado.ejemplo;
        $('pm-opinion-abrir').hidden = !!estado.ejemplo;
        if (estado.ejemplo) {
            actualizarBarraPerfilDemo();
            caja.classList.add('ejemplo');
            txt.textContent = 'Modo de ejemplo';
        } else if (lim.paseVence && Date.parse(lim.paseVence) > Date.now()) {
            var dias = PEND.dias(hoyIso(), isoChile(lim.paseVence));
            caja.classList.add(dias <= 15 ? 'porvencer' : 'vigente');
            txt.textContent = (lim.piloto ? 'Piloto gratuito hasta el ' : 'Pase vigente hasta el ') + fechaCortaAnio(isoChile(lim.paseVence));
        } else {
            txt.textContent = 'Sin Pase Pyme';
        }
        dibujarImportar();
        dibujarPase();
    }

    // ---------- equipo del estudio ----------
    var ETIQUETAS_ROL = {
        admin: 'Administrador',
        contador: 'Contador',
        asistente: 'Asistente',
        lectura: 'Solo lectura'
    };
    var DESCRIP_ROL = {
        admin: 'Administrador (acceso a todas las empresas y gestión del equipo)',
        contador: 'Contador (liquidar, Previred, LRE, nómina y asiento de sus empresas)',
        asistente: 'Asistente (ver y editar fichas y novedades; no emite liquidaciones ni baja pagos)',
        lectura: 'Solo lectura (ver resúmenes y liquidaciones sin datos bancarios)'
    };

    
    // ---------- Portal del cliente (fase 3) ----------
    function dibujarPortalEmpresa() {
        var panel = $('pm-portal-panel');
        if (!panel) return;
        var puedeGestionar = !estado.cuenta || !estado.cuenta.rol || ['titular', 'admin'].indexOf(estado.cuenta.rol) >= 0;
        if (!puedeGestionar) {
            panel.hidden = true;
            return;
        }
        panel.hidden = false;
        var pill = $('pm-portal-estado-pill'), info = $('pm-portal-cliente-info'), inv = $('pm-portal-invitar');
        var tbody = $('pm-portal-cliente-fila'), msg = $('pm-portal-inv-msg');
        if (msg) mensaje(msg, '', '');

        if (ejemplo) {
            if (pill) { pill.textContent = 'Sin acceso activo'; pill.className = 'pill'; }
            if (info) info.hidden = true;
            if (inv) inv.hidden = false;
            return;
        }

        api('portal-gestion', { query: { empresaId: estado.empresaId } }).then(function (r) {
            if (!r.ok) {
                if (pill) { pill.textContent = 'Error'; pill.className = 'pill'; }
                if (inv) inv.hidden = true;
                if (info) {
                    info.hidden = false;
                    tbody.innerHTML = '<tr><td colspan="4" class="vacio">' + esc(r.datos.error || 'No se pudo cargar el portal del cliente.') + '</td></tr>';
                }
                return;
            }
            var clientes = r.datos.clientes || [];
            if (clientes.length > 0) {
                var c = clientes[0];
                if (pill) { pill.textContent = '1 cliente activo'; pill.className = 'pill pill-ok'; }
                if (inv) inv.hidden = true;
                if (info) info.hidden = false;

                var secLiqChecked = (c.secciones && c.secciones.liquidaciones) ? ' checked' : '';
                var secDocChecked = (c.secciones && c.secciones.documentos) ? ' checked' : '';
                var ultimoAcc = c.ultimoAcceso ? esc(new Date(c.ultimoAcceso).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' })) : '<span class="texto-ayuda">Nunca ha ingresado</span>';

                tbody.innerHTML = '<tr>' +
                    '<td class="sin-salto font-semibold">' + esc(c.email) + '</td>' +
                    '<td>' +
                        '<div style="display:flex;flex-direction:column;gap:4px">' +
                        '<label class="pm-check" style="margin:0"><input type="checkbox" checked disabled> Resumen y avisos</label>' +
                        '<label class="pm-check" style="margin:0"><input type="checkbox" id="pm-portal-row-liq"' + secLiqChecked + '> Liquidaciones emitidas</label>' +
                        '<label class="pm-check" style="margin:0"><input type="checkbox" id="pm-portal-row-doc"' + secDocChecked + '> Documentos</label>' +
                        '</div>' +
                    '</td>' +
                    '<td class="sin-salto">' + ultimoAcc + '</td>' +
                    '<td class="sin-salto">' +
                        '<button type="button" class="btn btn-chico" id="pm-portal-guardar-btn"><span class="material-icons" aria-hidden="true">save</span>Guardar</button> ' +
                        '<button type="button" class="btn-texto btn-peligro" id="pm-portal-quitar-btn"><span class="material-icons" aria-hidden="true">delete</span>Quitar acceso</button>' +
                    '</td>' +
                '</tr>';

                var btnGuardar = $('pm-portal-guardar-btn');
                if (btnGuardar) {
                    btnGuardar.addEventListener('click', function () {
                        var liq = $('pm-portal-row-liq').checked;
                        var doc = $('pm-portal-row-doc').checked;
                        btnGuardar.disabled = true;
                        api('portal-gestion', {
                            metodo: 'PUT',
                            query: { id: c.id, empresaId: estado.empresaId },
                            body: { secciones: { resumen: true, liquidaciones: liq, documentos: doc } }
                        }).then(function (res) {
                            btnGuardar.disabled = false;
                            if (!res.ok) {
                                alert(res.datos.error || 'No se pudieron guardar los cambios.');
                                return;
                            }
                            dibujarPortalEmpresa();
                        });
                    });
                }

                var btnQuitar = $('pm-portal-quitar-btn');
                if (btnQuitar) {
                    btnQuitar.addEventListener('click', function () {
                        confirmarModal('¿Quitar acceso al portal?', 'El cliente (' + c.email + ') ya no podrá ver el resumen ni las liquidaciones de esta empresa.', 'Quitar acceso').then(function (conf) {
                            if (!conf) return;
                            api('portal-gestion', {
                                metodo: 'DELETE',
                                query: { id: c.id, empresaId: estado.empresaId }
                            }).then(function (res) {
                                if (!res.ok) {
                                    alert(res.datos.error || 'No se pudo quitar el acceso.');
                                    return;
                                }
                                dibujarPortalEmpresa();
                            });
                        });
                    });
                }
            } else {
                if (pill) { pill.textContent = 'Sin acceso activo'; pill.className = 'pill'; }
                if (info) info.hidden = true;
                if (inv) inv.hidden = false;
            }
        });
    }

    var fInvPortal = $('pm-portal-inv-form');
    if (fInvPortal) {
        fInvPortal.addEventListener('submit', function (ev) {
            ev.preventDefault();
            var correoInput = $('pm-portal-email'), correoErr = $('pm-portal-email-err'), msg = $('pm-portal-inv-msg');
            var btn = $('pm-portal-inv-btn');
            if (correoErr) correoErr.hidden = true;
            mensaje(msg, '', '');
            var correo = (correoInput.value || '').trim();
            if (!correo || correo.indexOf('@') < 0) {
                if (correoErr) { correoErr.textContent = 'Ingresa un correo electrónico válido.'; correoErr.hidden = false; }
                correoInput.focus();
                return;
            }
            btn.disabled = true;
            mensaje(msg, 'cargando', 'Dando acceso al cliente...');
            var liq = $('pm-portal-sec-liq').checked;
            var doc = $('pm-portal-sec-doc').checked;
            api('portal-gestion', {
                metodo: 'POST',
                query: { empresaId: estado.empresaId },
                body: { empresaId: estado.empresaId, email: correo, secciones: { resumen: true, liquidaciones: liq, documentos: doc } }
            }).then(function (res) {
                btn.disabled = false;
                if (!res.ok) {
                    mensaje(msg, 'error', res.datos.error || 'No pudimos dar acceso al portal.');
                    return;
                }
                correoInput.value = '';
                mensaje(msg, 'ok', 'Acceso otorgado al cliente.');
                setTimeout(function () { dibujarPortalEmpresa(); }, 600);
            });
        });
    }

    function dibujarPortal() {
        var boxCargando = $('portal-cargando'), boxError = $('portal-error'), boxContenido = $('portal-contenido');
        var errTxt = $('portal-error-txt');

        if (!listaPortales || listaPortales.length === 0) {
            if (ejemplo) {
                if (boxCargando) boxCargando.hidden = true;
                if (boxError) boxError.hidden = true;
                if (boxContenido) boxContenido.hidden = false;
                $('portal-titulo').textContent = 'Portal de Comercial Ejemplo SpA';
                $('portal-sub').textContent = 'Estudio Contable Silva & Asociados · RUT 76.543.210-K';
                $('portal-cifras').innerHTML =
                    '<div><dt>Trabajadores activos</dt><dd>3</dd></div>' +
                    '<div><dt>Liquidaciones emitidas</dt><dd>3</dd></div>' +
                    '<div><dt>Líquido a pagar</dt><dd>$1.850.000</dd></div>' +
                    '<div><dt>Costo total empresa</dt><dd>$2.410.000</dd></div>' +
                    '<div><dt>Previred</dt><dd>Estimadas</dd></div>';
                return;
            }
            if (boxCargando) boxCargando.hidden = true;
            if (boxContenido) boxContenido.hidden = true;
            if (boxError) {
                boxError.hidden = false;
                errTxt.textContent = 'No tienes acceso al portal de ninguna empresa con esta cuenta.';
            }
            return;
        }

        if (!portalEmpresaSel || !listaPortales.some(function (p) { return p.empresaId === portalEmpresaSel; })) {
            portalEmpresaSel = listaPortales[0].empresaId;
        }
        if (!portalPeriodoSel) {
            portalPeriodoSel = periodoSel || periodoPorDefecto();
        }

        var wrapEmp = $('portal-empresa-selector-wrap'), selEmp = $('portal-empresa-sel');
        if (wrapEmp && selEmp) {
            if (listaPortales.length > 1) {
                wrapEmp.hidden = false;
                selEmp.innerHTML = listaPortales.map(function (p) {
                    return '<option value="' + esc(p.empresaId) + '"' + (p.empresaId === portalEmpresaSel ? ' selected' : '') + '>' + esc(p.razonSocial) + '</option>';
                }).join('');
                if (!selEmp._bound) {
                    selEmp._bound = true;
                    selEmp.addEventListener('change', function () {
                        portalEmpresaSel = this.value;
                        dibujarPortal();
                    });
                }
            } else {
                wrapEmp.hidden = true;
            }
        }

        var selPer = $('portal-periodo');
        if (selPer) {
            var mesesOpc = [];
            var hoy = new Date();
            for (var i = 0; i < 12; i++) {
                var d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
                var pIso = d.getFullYear() + '-' + dos(d.getMonth() + 1);
                var pNom = MESES[d.getMonth()] + ' ' + d.getFullYear();
                mesesOpc.push('<option value="' + pIso + '"' + (pIso === portalPeriodoSel ? ' selected' : '') + '>' + esc(pNom) + '</option>');
            }
            selPer.innerHTML = mesesOpc.join('');
            selPer.value = portalPeriodoSel;
            if (!selPer._bound) {
                selPer._bound = true;
                selPer.addEventListener('change', function () {
                    portalPeriodoSel = this.value;
                    dibujarPortal();
                });
            }
        }

        if (boxCargando) boxCargando.hidden = false;
        if (boxError) boxError.hidden = true;
        if (boxContenido) boxContenido.hidden = true;

        api('portal-datos', { query: { empresaId: portalEmpresaSel, periodo: portalPeriodoSel } }).then(function (r) {
            if (boxCargando) boxCargando.hidden = true;
            if (!r.ok) {
                if (boxError) {
                    boxError.hidden = false;
                    errTxt.textContent = r.datos.error || 'No pudimos cargar los datos del portal.';
                }
                return;
            }
            if (boxContenido) boxContenido.hidden = false;
            var d = r.datos;
            $('portal-titulo').textContent = d.empresa.razonSocial ? 'Portal de ' + d.empresa.razonSocial : 'Portal de la empresa';
            $('portal-sub').textContent = 'Estudio: ' + (d.estudio.titular || 'Estudio contable') + ' · RUT ' + Rut.formatear(d.empresa.rut);

            var res = d.resumen || {};
            var prevText = res.cotizacionesPrevired === 'estimadas' ? 'Estimadas' : 'Pendientes';
            $('portal-cifras').innerHTML =
                '<div><dt>Trabajadores activos</dt><dd>' + (res.trabajadoresActivos || 0) + '</dd></div>' +
                '<div><dt>Liquidaciones emitidas</dt><dd>' + (res.liquidacionesEmitidas || 0) + '</dd></div>' +
                '<div><dt>Líquido a pagar</dt><dd>' + pesos(res.liquidoTotal) + '</dd></div>' +
                '<div><dt>Costo total empresa</dt><dd>' + pesos(res.costoTotal) + '</dd></div>' +
                '<div><dt>Previred</dt><dd>' + esc(prevText) + '</dd></div>';

            var panelAvisos = $('portal-panel-avisos'), listaAvisos = $('portal-avisos-lista');
            if (panelAvisos && listaAvisos) {
                if (d.avisos && d.avisos.length > 0) {
                    panelAvisos.hidden = false;
                    listaAvisos.innerHTML = d.avisos.map(function (av) {
                        return '<div class="pm-aviso' + (av.tipo === 'urgente' ? ' pm-aviso-urgente' : '') + '">' +
                            '<strong>' + esc(av.titulo) + '</strong>: ' + esc(av.texto) +
                        '</div>';
                    }).join('');
                } else {
                    panelAvisos.hidden = true;
                }
            }

            var panelLiq = $('portal-panel-liquidaciones'), tbodyLiq = $('portal-liq-filas');
            if (panelLiq && tbodyLiq) {
                if (d.secciones && d.secciones.liquidaciones) {
                    panelLiq.hidden = false;
                    var liqs = d.liquidaciones || [];
                    if (liqs.length > 0) {
                        tbodyLiq.innerHTML = liqs.map(function (lq) {
                            var fechaEm = lq.fechaEmision ? fechaCorta(lq.fechaEmision) : 'Emitida';
                            return '<tr>' +
                                '<td class="sin-salto font-semibold">' + esc(lq.nombre + ' ' + lq.apellido) + '</td>' +
                                '<td class="sin-salto mono">' + esc(Rut.formatear(lq.rut)) + '</td>' +
                                '<td>' + esc(lq.cargo || '—') + '</td>' +
                                '<td class="sin-salto num font-semibold">' + pesos(lq.liquido) + '</td>' +
                                '<td class="sin-salto">' + esc(fechaEm) + '</td>' +
                                '<td class="sin-salto">' +
                                    '<button type="button" class="btn btn-chico" data-portal-descargar="' + esc(lq.trabajadorId) + '">' +
                                        '<span class="material-icons" aria-hidden="true">visibility</span>Ver' +
                                    '</button>' +
                                '</td>' +
                            '</tr>';
                        }).join('');

                        tbodyLiq.querySelectorAll('[data-portal-descargar]').forEach(function (btn) {
                            btn.addEventListener('click', function () {
                                var trabId = this.getAttribute('data-portal-descargar');
                                btn.disabled = true;
                                api('portal-datos', { query: { empresaId: portalEmpresaSel, trabajadorId: trabId, periodo: portalPeriodoSel } }).then(function (lqResp) {
                                    btn.disabled = false;
                                    if (!lqResp.ok) {
                                        alert(lqResp.datos.error || 'No se pudo descargar la liquidación.');
                                        return;
                                    }
                                    var data = lqResp.datos;
                                    var valMes = { uf: (data.mes.calculo && data.mes.calculo.uf) || 39000, utm: (data.mes.calculo && data.mes.calculo.utm) || 69000 };
                                    var resCalc = E.calcular({ trabajador: data.trabajador, mes: data.mes, periodo: portalPeriodoSel, tasaMutual: data.empresa.tasaMutual || 0 }, valMes);
                                    var docHtml = DOC.documento(data.empresa, data.trabajador, data.mes, resCalc, { periodo: portalPeriodoSel, pagada: true });
                                    imprimirHojas([docHtml], 'Liquidacion-' + (data.trabajador.rut || 'empleado') + '-' + portalPeriodoSel);
                                }).catch(function () {
                                    btn.disabled = false;
                                    alert('Error al obtener la liquidación.');
                                });
                            });
                        });
                    } else {
                        tbodyLiq.innerHTML = '<tr><td colspan="6" class="vacio">No hay liquidaciones emitidas para este periodo.</td></tr>';
                    }
                } else {
                    panelLiq.hidden = true;
                }
            }

            var panelDoc = $('portal-panel-documentos'), tbodyDoc = $('portal-doc-filas');
            if (panelDoc && tbodyDoc) {
                if (d.secciones && d.secciones.documentos) {
                    panelDoc.hidden = false;
                    var docs = d.documentos || [];
                    if (docs.length > 0) {
                        tbodyDoc.innerHTML = docs.map(function (dc) {
                            return '<tr>' +
                                '<td class="sin-salto font-semibold">' + esc(dc.nombre || dc.tipo || 'Documento') + '</td>' +
                                '<td>' + esc(dc.tipo || 'General') + '</td>' +
                                '<td class="sin-salto">' + (dc.emitido ? fechaCorta(dc.emitido) : '—') + '</td>' +
                            '</tr>';
                        }).join('');
                    } else {
                        tbodyDoc.innerHTML = '<tr><td colspan="3" class="vacio">No hay documentos registrados para esta empresa.</td></tr>';
                    }
                } else {
                    panelDoc.hidden = true;
                }
            }
        });
    }

function dibujarEquipo() {
        var cajaCupo = $('eq-cupo'), tablaFilas = $('eq-filas'), agregarWrap = $('eq-agregar-wrap');
        if (!tablaFilas) return;
        if (ejemplo) {
            if (cajaCupo) cajaCupo.textContent = '1 de 5 personas';
            tablaFilas.innerHTML = '<tr><td class="sin-salto font-semibold">ejemplo@estudio.cl</td><td><span class="lq-tag">Titular</span></td><td>Todas las empresas</td><td class="sin-salto">—</td><td>—</td></tr>';
            if (agregarWrap) agregarWrap.hidden = true;
            return;
        }
        api('equipo').then(function (r) {
            if (sinSesion(r)) return;
            if (!r.ok) {
                tablaFilas.innerHTML = '<tr><td colspan="5" class="vacio">' + esc(r.datos.error || 'Tu rol no permite gestionar el equipo del estudio.') + '</td></tr>';
                if (agregarWrap) agregarWrap.hidden = true;
                return;
            }
            var miembros = r.datos.miembros || [], maximo = r.datos.maximo || 5, roles = r.datos.rolesQueSePuedenDar || [];
            if (cajaCupo) cajaCupo.textContent = (miembros.length + 1) + ' de ' + maximo + ' personas (contándote a ti)';

            var mapaEmpresas = {};
            ((estado && estado.empresas) || []).forEach(function (e) { mapaEmpresas[e.id] = e.razonSocial || 'Sin nombre'; });

            // Fila titular
            var html = '<tr><td class="sin-salto font-semibold">' + esc(estado.cuenta.email) + '</td><td><span class="lq-tag">Titular</span></td><td>Todas las empresas</td><td class="sin-salto">—</td><td>—</td></tr>';

            // Filas colaboradores
            miembros.forEach(function (m) {
                var nomEmpresas = m.rol === 'admin' ? 'Todas las empresas' : (m.empresas.map(function (id) { return mapaEmpresas[id] || id; }).join(', ') || 'Ninguna');
                var uAcceso = m.ultimoAcceso ? esc(new Date(m.ultimoAcceso).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' })) : '<span class="texto-ayuda">Aún no entra</span>';
                var puedeEditar = roles.indexOf(m.rol) >= 0 || (m.rol !== 'admin' && roles.length > 0);
                var acciones = puedeEditar ? ('<button type="button" class="btn btn-chico eq-btn-edit" data-id="' + esc(m.id) + '">Editar</button> <button type="button" class="btn-texto eq-btn-del" data-id="' + esc(m.id) + '" data-email="' + esc(m.email) + '" style="color:var(--rojo,#b91c1c)">Quitar</button>') : '—';
                html += '<tr><td class="sin-salto">' + esc(m.email) + '</td><td><span class="lq-tag">' + esc(ETIQUETAS_ROL[m.rol] || m.rol) + '</span></td><td>' + esc(nomEmpresas) + '</td><td class="sin-salto">' + uAcceso + '</td><td>' + acciones + '</td></tr>';
            });
            tablaFilas.innerHTML = html;

            // Delegación de eventos en tabla
            tablaFilas.onclick = function (e) {
                var btnEdit = e.target.closest('.eq-btn-edit');
                if (btnEdit) {
                    var idEdit = btnEdit.getAttribute('data-id');
                    var target = miembros.find(function (x) { return x.id === idEdit; });
                    if (target) abrirEditarMiembro(target, roles, mapaEmpresas);
                    return;
                }
                var btnDel = e.target.closest('.eq-btn-del');
                if (btnDel) {
                    var idDel = btnDel.getAttribute('data-id'), emailDel = btnDel.getAttribute('data-email');
                    confirmar('¿Quitar a ' + emailDel + ' del equipo?', 'Perderá el acceso de inmediato a las empresas del estudio.', 'Quitar del equipo').then(function (si) {
                        if (!si) return;
                        api('equipo', { metodo: 'DELETE', query: { id: idDel } }).then(function (res) {
                            if (res.ok) { avisoGlobal('ok', 'Se quitó a ' + emailDel + ' del equipo.'); dibujarEquipo(); }
                            else { avisoGlobal('error', res.datos.error || 'No pudimos quitar a esa persona.'); }
                        });
                    });
                }
            };

            // Formulario para sumar persona
            if (agregarWrap) {
                if (miembros.length + 1 >= maximo) {
                    agregarWrap.hidden = true;
                } else {
                    agregarWrap.hidden = false;
                    var selRol = $('eq-rol'), checkWrap = $('eq-empresas-checks'), fEmp = $('eq-empresas-field');
                    if (selRol) {
                        selRol.innerHTML = roles.map(function (r) {
                            return '<option value="' + esc(r) + '">' + esc(DESCRIP_ROL[r] || r) + '</option>';
                        }).join('');
                        var toggleEmp = function () {
                            if (fEmp) fEmp.hidden = selRol.value === 'admin';
                        };
                        selRol.onchange = toggleEmp;
                        toggleEmp();
                    }
                    if (checkWrap) {
                        checkWrap.innerHTML = ((estado && estado.empresas) || []).map(function (e) {
                            return '<label class="lq-field pm-check" style="margin:0"><input type="checkbox" name="eq-add-emp" value="' + esc(e.id) + '"> ' + esc(e.razonSocial || 'Sin nombre') + '</label>';
                        }).join('');
                    }
                }
            }
        });
    }

    // Submit del formulario para sumar al equipo
    var formAddEq = $('eq-form');
    if (formAddEq) {
        formAddEq.addEventListener('submit', function (e) {
            e.preventDefault();
            var email = ($('eq-email').value || '').trim().toLowerCase();
            var rol = $('eq-rol').value;
            var checks = document.querySelectorAll('input[name="eq-add-emp"]:checked');
            var empresas = Array.prototype.map.call(checks, function (c) { return c.value; });
            var estadoMsg = $('eq-estado'), btn = $('eq-btn-sumar');

            if (!email) { estadoMsg.textContent = 'Escribe el correo de la persona.'; return; }
            if (rol !== 'admin' && !empresas.length) { estadoMsg.textContent = 'Elige al menos una empresa para esa persona.'; return; }

            estadoMsg.textContent = 'Sumando al equipo...';
            btn.disabled = true;
            api('equipo', { metodo: 'POST', cuerpo: { email: email, rol: rol, empresas: empresas } }).then(function (r) {
                btn.disabled = false;
                if (!r.ok) {
                    estadoMsg.textContent = r.datos.error || 'No pudimos sumar a esa persona.';
                    return;
                }
                estadoMsg.textContent = '';
                $('eq-email').value = '';
                avisoGlobal('ok', 'Se sumó a ' + email + ' al equipo.');
                dibujarEquipo();
            }, function () {
                btn.disabled = false;
                estadoMsg.textContent = 'Error de conexión. Intenta de nuevo.';
            });
        });
    }

    // Diálogo editar miembro
    function abrirEditarMiembro(m, roles, mapaEmpresas) {
        var dlg = $('eq-editar-dlg');
        if (!dlg || typeof dlg.showModal !== 'function') return;
        $('eq-editar-id').value = m.id;
        $('eq-editar-sub').textContent = 'Permisos de ' + m.email;
        $('eq-editar-estado').textContent = '';
        var selRol = $('eq-editar-rol'), checkWrap = $('eq-editar-checks'), fEmp = $('eq-editar-empresas-field');
        if (selRol) {
            selRol.innerHTML = roles.map(function (r) {
                return '<option value="' + esc(r) + '"' + (r === m.rol ? ' selected' : '') + '>' + esc(DESCRIP_ROL[r] || r) + '</option>';
            }).join('');
            var toggleEmp = function () { if (fEmp) fEmp.hidden = selRol.value === 'admin'; };
            selRol.onchange = toggleEmp;
            toggleEmp();
        }
        if (checkWrap) {
            checkWrap.innerHTML = ((estado && estado.empresas) || []).map(function (e) {
                var checked = m.empresas && m.empresas.indexOf(e.id) >= 0 ? ' checked' : '';
                return '<label class="lq-field pm-check" style="margin:0"><input type="checkbox" name="eq-edit-emp" value="' + esc(e.id) + '"' + checked + '> ' + esc(e.razonSocial || 'Sin nombre') + '</label>';
            }).join('');
        }
        dlg.showModal();
    }
    var dlgEditEq = $('eq-editar-dlg');
    if (dlgEditEq) {
        $('eq-editar-cerrar').onclick = function () { dlgEditEq.close(); };
        $('eq-editar-cancelar').onclick = function () { dlgEditEq.close(); };
        $('eq-editar-form').onsubmit = function (e) {
            e.preventDefault();
            var id = $('eq-editar-id').value;
            var rol = $('eq-editar-rol').value;
            var checks = document.querySelectorAll('input[name="eq-edit-emp"]:checked');
            var empresas = Array.prototype.map.call(checks, function (c) { return c.value; });
            var msg = $('eq-editar-estado'), btn = $('eq-editar-guardar');
            if (rol !== 'admin' && !empresas.length) { msg.textContent = 'Elige al menos una empresa.'; return; }
            msg.textContent = 'Guardando cambios...';
            btn.disabled = true;
            api('equipo', { metodo: 'PUT', query: { id: id }, cuerpo: { rol: rol, empresas: empresas } }).then(function (r) {
                btn.disabled = false;
                if (!r.ok) { msg.textContent = r.datos.error || 'No pudimos guardar los cambios.'; return; }
                dlgEditEq.close();
                avisoGlobal('ok', 'Permisos actualizados.');
                dibujarEquipo();
            }, function () {
                btn.disabled = false;
                msg.textContent = 'Error de conexión. Intenta de nuevo.';
            });
        };
    }

    // ---------- actividad reciente (Mi cuenta) ----------
    var actividadCache = null;
    var ETIQUETA_ACTIVIDAD = {
        empresa_creada: 'Empresa creada', empresa_editada: 'Datos de la empresa editados', empresa_borrada: 'Empresa borrada',
        datos_ley_actualizados: 'Controles Ley 21.719 actualizados',
        ruta_sii_actualizada: 'Primeros pasos SII actualizados',
        ficha_creada: 'Ficha de trabajador creada', ficha_editada: 'Ficha de trabajador editada', ficha_borrada: 'Ficha de trabajador borrada',
        liquidacion_guardada: 'Liquidación guardada', liquidacion_emitida: 'Liquidación emitida', liquidacion_borrada: 'Liquidación borrada',
        enlace_creado: 'Enlace de liquidación creado', enlace_anulado: 'Enlace de liquidación anulado', honorarios_guardados: 'Boletas de honorarios guardadas',
        datos_importados: 'Datos importados', respaldo_descargado: 'Respaldo descargado', descarga_previred: 'Archivo de Previred descargado',
        descarga_lre: 'Archivo del LRE descargado', descarga_nomina: 'Nómina de pagos descargada', descarga_asiento: 'Asiento contable descargado',
        descarga_enlaces: 'Enlaces de liquidación descargados', descarga_libro: 'Libro de remuneraciones descargado'
    };
    function dibujarActividad() {
        var caja = $('cuenta-actividad');
        if (!caja || ejemplo) { if (caja) caja.hidden = true; return; }
        caja.hidden = false;
        var pintar = function (lista) {
            var nombres = {};
            ((estado && estado.empresas) || []).forEach(function (e) { nombres[e.id] = e.razonSocial; });
            $('cuenta-actividad-filas').innerHTML = lista.length ? lista.slice(0, 50).map(function (x) {
                return '<tr><td class="sin-salto">' + esc(new Date(x.cuando).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' })) + '</td><td>' + esc(ETIQUETA_ACTIVIDAD[x.accion] || x.accion) + '</td><td>' + esc(x.empresaId ? (nombres[x.empresaId] || '') : '') + '</td></tr>';
            }).join('') : '<tr><td colspan="3" class="vacio">Todavía no hay actividad registrada.</td></tr>';
        };
        if (actividadCache) { pintar(actividadCache); return; }
        api('actividad').then(function (r) {
            if (sinSesion(r)) return;
            if (!r.ok) { $('cuenta-actividad-filas').innerHTML = '<tr><td colspan="3" class="vacio">No tienes permiso para ver la actividad.</td></tr>'; return; }
            actividadCache = r.datos.actividad || [];
            pintar(actividadCache);
        });
    }

    // ---------- resumen del mes de todas las empresas (Liquidaciones) ----------
    var estudioCache = {};   // 'periodo|empresaId' → { fila } o { error: true }
    var estudioCargando = false;
    function datosEstudio(id, periodo) {
        return Promise.all([api('estado', { empresaId: id }), api('meses', { query: { periodo: periodo }, empresaId: id }), api('honorarios', { query: { periodo: periodo }, empresaId: id })]).then(function (rs) {
            if (!rs[0].ok || !rs[1].ok) return { error: true };
            var meses = {};
            (rs[1].datos.meses || []).forEach(function (x) { meses[x.trabajadorId] = x.mes; });
            return { fila: Object.assign({ empresa: (rs[0].datos.empresa && rs[0].datos.empresa.razonSocial) || 'Sin nombre', rut: (rs[0].datos.empresa && rs[0].datos.empresa.rut) ? Rut.formatear(rs[0].datos.empresa.rut) : '' },
                window.CLPymeEstudio.resumenEmpresa({ trabajadores: rs[0].datos.trabajadores || [], meses: meses, boletas: rs[2].ok ? (rs[2].datos.boletas || []) : [] })) };
        });
    }
    function cargarEstudio(forzar) {
        if (estudioCargando || !variasEmpresas()) return;
        var p = periodoSel, cola = estado.empresas.map(function (e) { return e.id; }).filter(function (id) { return forzar || !estudioCache[p + '|' + id]; });
        if (!cola.length) return;
        estudioCargando = true;
        Promise.all([0, 1, 2].map(function () {
            return (function paso() {
                var id = cola.shift();
                if (!id) return Promise.resolve();
                return datosEstudio(id, p).then(function (r) { estudioCache[p + '|' + id] = r; if (periodoSel === p) dibujarEstudio(true); }, function () { estudioCache[p + '|' + id] = { error: true }; }).then(paso);
            })();
        })).then(function () { estudioCargando = false; if (periodoSel === p) dibujarEstudio(true); });
    }
    function filasEstudio() {
        return estado.empresas.map(function (e) { var r = estudioCache[periodoSel + '|' + e.id]; return r && r.fila ? r.fila : null; });
    }
    function dibujarEstudio(sinCargar) {
        var caja = $('liq-estudio'), multi = variasEmpresas();
        caja.hidden = !multi;
        if (!multi) return;
        $('liq-estudio-titulo').textContent = 'Todas tus empresas en ' + nombrePeriodo(periodoSel);
        var filas = filasEstudio(), listas = filas.filter(Boolean), tot = window.CLPymeEstudio.totales(listas);
        $('liq-estudio-filas').innerHTML = estado.empresas.map(function (e, i) {
            var r = estudioCache[periodoSel + '|' + e.id], f = filas[i], nombre = '<strong>' + esc(e.razonSocial || 'Sin nombre') + '</strong>' + (e.rut ? '<span>' + esc(Rut.formatear(e.rut)) + '</span>' : '');
            if (!r) return '<tr><td class="celda-nombre">' + nombre + '</td><td colspan="5"><span class="vacio">Revisando…</span></td></tr>';
            if (!f) return '<tr><td class="celda-nombre">' + nombre + '</td><td colspan="5"><span class="vacio">No pudimos revisarla</span></td></tr>';
            return '<tr' + (e.id === estado.empresaId ? ' aria-current="true"' : '') + '><td class="celda-nombre">' + nombre + (f.sinDesglose ? '<small class="bloque-chico">' + plural(f.sinDesglose, 'liquidación', 'liquidaciones') + ' sin desglose: ábrela y guárdala de nuevo</small>' : '') + '</td>' +
                '<td class="num">' + f.emitidas + ' / ' + f.guardadas + (f.activos ? ' de ' + f.activos : '') + '</td><td class="num mono">' + pesos(f.previred) + '</td><td class="num mono">' + pesos(f.impuesto) + '</td><td class="num mono">' + pesos(f.retencion) + '</td><td class="num mono">' + pesos(f.costo) + '</td></tr>';
        }).join('');
        $('liq-estudio-total').innerHTML = listas.length ? '<th scope="row">Total (' + plural(listas.length, 'empresa', 'empresas') + ')</th><td class="num">' + tot.emitidas + ' / ' + tot.guardadas + '</td><td class="num mono">' + pesos(tot.previred) + '</td><td class="num mono">' + pesos(tot.impuesto) + '</td><td class="num mono">' + pesos(tot.retencion) + '</td><td class="num mono">' + pesos(tot.costo) + '</td>' : '';
        $('liq-estudio-csv').disabled = !listas.length;
        if (!sinCargar) cargarEstudio(false);
    }
    $('liq-estudio-actualizar').addEventListener('click', function () { estudioCache = {}; dibujarEstudio(); });
    $('liq-estudio-csv').addEventListener('click', function () {
        var listas = filasEstudio().filter(Boolean);
        if (!listas.length) return;
        bajarArchivoExcel('resumen-empresas-' + periodoSel + '.xlsx', function (XLSX) {
            return window.CLPymeEstudio.xlsx({ periodoNombre: nombrePeriodo(periodoSel) }, listas, XLSX);
        }).then(function () {
            mensaje($('liq-estudio-estado'), 'ok', 'Descargado en Excel (.xlsx).');
        });
    });

    // ---------- resumen de todas las empresas (Cierre del mes) ----------
    var resumenEmpresasCache = {};   // empresaId → { trabajadores, urgentes, avisos, titulos } (o { error: true })
    var resumenCargando = false;
    function resumenDeEmpresa(id) {
        var toca = PEND.periodoLiquidacion(hoyIso());
        return Promise.all([api('estado', { empresaId: id }), api('documentos', { empresaId: id }), toca ? api('meses', { query: { periodo: toca.periodo }, empresaId: id }) : Promise.resolve(null)]).then(function (rs) {
            if (!rs[0].ok) return { error: true };
            var est = rs[0].datos, liq = null;
            if (toca && rs[2] && rs[2].ok) liq = { periodo: toca.periodo, registros: (rs[2].datos.meses || []).map(function (x) { return { trabajadorId: x.trabajadorId, emitida: (x.mes && x.mes.emitida) || '' }; }) };
            var lista = PEND.pendientes(est, { hoy: hoyIso(), P: P, F: F, ultimoRespaldo: new Date().toISOString(), liquidaciones: liq, documentos: rs[1].ok ? (rs[1].datos.documentos || []) : [] })
                .filter(function (a) { return a.nivel === 'urgente' || a.nivel === 'aviso'; });
            return { trabajadores: (est.trabajadores || []).filter(function (t) { return t.activo; }).length, urgentes: lista.filter(function (a) { return a.nivel === 'urgente'; }).length, avisos: lista.length, titulos: lista.slice(0, 3).map(function (a) { return a.titulo; }) };
        });
    }
    function cargarResumenEmpresas(forzar) {
        if (resumenCargando || !variasEmpresas()) return;
        var ids = estado.empresas.map(function (e) { return e.id; }).filter(function (id) { return forzar || !resumenEmpresasCache[id]; });
        if (!ids.length) return;
        resumenCargando = true;
        var cola = ids.slice(), trabajadores = [0, 1, 2].map(function () {
            return (function paso() {
                var id = cola.shift();
                if (!id) return Promise.resolve();
                return resumenDeEmpresa(id).then(function (r) { resumenEmpresasCache[id] = r; dibujarResumenEmpresas(); }, function () { resumenEmpresasCache[id] = { error: true }; }).then(paso);
            })();
        });
        Promise.all(trabajadores).then(function () { resumenCargando = false; dibujarResumenEmpresas(); });
    }
    function dibujarResumenEmpresas() {
        var caja = $('ini-empresas'), multi = variasEmpresas();
        caja.hidden = !multi;
        if (!multi) return;
        $('ini-empresas-filas').innerHTML = estado.empresas.map(function (e) {
            var r = resumenEmpresasCache[e.id], actual = e.id === estado.empresaId, nombre = '<strong>' + esc(e.razonSocial || 'Sin nombre') + '</strong>' + (e.rut ? '<span>' + esc(Rut.formatear(e.rut)) + '</span>' : '');
            var detalle = !r ? '<span class="vacio">Revisando…</span>' : r.error ? '<span class="vacio">No pudimos revisarla</span>'
                : !r.avisos ? '<span class="sello sello-emitida">Al día</span>'
                : '<strong class="' + (r.urgentes ? 'vencido' : '') + '">' + plural(r.avisos, 'aviso', 'avisos') + (r.urgentes ? ' · ' + plural(r.urgentes, 'urgente', 'urgentes') : '') + '</strong><small>' + esc(r.titulos.join(' · ')) + '</small>';
            return '<tr' + (actual ? ' aria-current="true"' : '') + '><td class="celda-nombre">' + nombre + '</td>' +
                '<td class="num">' + (r && !r.error ? r.trabajadores : '—') + '</td><td class="celda-contrato">' + detalle + '</td>' +
                '<td class="celda-acciones">' + (actual ? '<span class="vacio">Viendo esta</span>' : '<button type="button" class="btn btn-chico" data-abrir-empresa="' + esc(e.id) + '">Abrir</button>') + '</td></tr>';
        }).join('');
        cargarResumenEmpresas(false);
    }
    $('ini-empresas-filas').addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-abrir-empresa]');
        if (b) cambiarEmpresa(b.getAttribute('data-abrir-empresa'));
    });
    $('ini-empresas-actualizar').addEventListener('click', function () { resumenEmpresasCache = {}; dibujarResumenEmpresas(); });

    // ---------- varias empresas por cuenta ----------
    // El selector aparece si la cuenta puede tener más de una empresa (piloto) o ya tiene varias
    function variasEmpresas() {
        var lista = (estado && estado.empresas) || [];
        return !!estado && !estado.ejemplo && lista.length > 0 && (((estado.limites && estado.limites.maxEmpresas) || 1) > 1 || lista.length > 1);
    }
    function dibujarEmpresas() {
        var caja = $('app-empresas'), multi = variasEmpresas();
        caja.hidden = !multi;
        if (!multi) return;
        var lista = estado.empresas;
        $('app-empresa-sel').innerHTML = lista.map(function (e) {
            return '<option value="' + esc(e.id) + '"' + (e.id === estado.empresaId ? ' selected' : '') + '>' + esc(e.razonSocial || 'Sin nombre') + (e.rut ? ' · ' + esc(Rut.formatear(e.rut)) : '') + '</option>';
        }).join('');
        var tope = (estado.limites && estado.limites.maxEmpresas) || 1;
        $('app-empresa-nueva').disabled = lista.length >= tope;
        $('app-empresa-nueva').title = lista.length >= tope ? 'Tu cuenta llegó al máximo de ' + tope + ' empresas.' : '';
    }
    function cambiarEmpresa(id) {
        recordarEmpresa(id);
        resumenEmpresasCache = {}; estudioCache = {};
        empresaNueva = false;
        reiniciar();
        mostrar('cargando');
        try { window.history.replaceState({}, '', '/app'); } catch (e) { /* sigue igual */ }
        cerrarMenu(true);
        return cargar();
    }
    $('app-empresa-sel').addEventListener('change', function () { if (this.value && this.value !== (estado && estado.empresaId)) cambiarEmpresa(this.value); });
    $('app-empresa-nueva').addEventListener('click', function () { empresaNueva = true; navegar('empresa'); });
    $('pm-emp-borrar').addEventListener('click', function () {
        if (!estado || !estado.empresaId) return;
        var nombre = (estado.empresa && estado.empresa.razonSocial) || 'esta empresa', id = estado.empresaId, est = $('pm-emp-estado');
        confirmar('¿Borrar ' + nombre + '?', 'Se borran sus trabajadores, liquidaciones, documentos, vacaciones, honorarios y enlaces. No se puede deshacer: antes puedes bajar un respaldo desde Mi cuenta.', 'Borrar empresa').then(function (si) {
            if (!si) return;
            mensaje(est, '', 'Borrando…');
            api('empresas', { metodo: 'DELETE', cuerpo: { id: id, confirmar: true } }).then(function (r) {
                if (sinSesion(r)) return;
                if (!r.ok) { mensaje(est, 'error', r.datos.error || 'No pudimos borrar la empresa.'); return; }
                recordarEmpresa(null);
                reiniciar();
                mostrar('cargando');
                try { window.history.replaceState({}, '', '/app'); } catch (e) { /* sigue igual */ }
                cargar().then(function () { avisoGlobal('ok', 'Empresa borrada.'); });
            });
        });
    });

    // ---------- empresa ----------
    function dibujarEmpresa() {
        var f = $('pm-emp-form');
        limpiarErrores(f);
        var nueva = empresaNueva && variasEmpresas();
        if (!nueva) empresaNueva = false;
        llenar(f, nueva ? {} : (estado.empresa || {}));
        if (!$('pm-e-mutual').value) $('pm-e-mutual').value = '0,93';
        $('emp-titulo').textContent = nueva ? 'Nueva empresa' : 'Empresa';
        $('pm-emp-guardar-txt').textContent = nueva ? 'Agregar empresa' : 'Guardar empresa';
        $('pm-emp-borrar').hidden = nueva || !variasEmpresas();
        logoActual = nueva ? '' : ((estado.empresa && estado.empresa.logo) || '');
        dibujarLogo();
        mensaje($('pm-emp-estado'), '', '');
    }
    function dibujarLogo() {
        var caja = $('pm-logo-prev');
        caja.hidden = !logoActual;
        caja.innerHTML = logoActual ? '<img class="pm-logo-prev" src="' + esc(logoActual) + '" alt="Logo de la empresa">' : '';
        $('pm-logo-quitar').hidden = !logoActual;
    }
    $('pm-logo').addEventListener('change', function (e) {
        var archivo = e.target.files && e.target.files[0], f = $('pm-emp-form');
        limpiarErrores(f);
        if (!archivo) return;
        if (['image/png', 'image/jpeg', 'image/webp'].indexOf(archivo.type) < 0 || archivo.size > 100 * 1024) {
            mostrarErrores(f, { logo: 'El logo debe ser una imagen PNG, JPG o WebP de hasta 100 KB.' });
            e.target.value = '';
            return;
        }
        var lector = new FileReader();
        lector.onload = function () { logoActual = String(lector.result); dibujarLogo(); };
        lector.readAsDataURL(archivo);
    });
    $('pm-logo-quitar').addEventListener('click', function () { logoActual = ''; $('pm-logo').value = ''; dibujarLogo(); });

    $('pm-emp-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var f = $('pm-emp-form'), datos = recoger(f), est = $('pm-emp-estado');
        datos.logo = logoActual;
        limpiarErrores(f);
        mensaje(est, '', 'Guardando…');
        var crear = empresaNueva && variasEmpresas();
        (crear ? api('empresas', { metodo: 'POST', cuerpo: { empresa: datos } }) : api('empresa', { metodo: 'PUT', cuerpo: { empresa: datos } })).then(function (r) {
            if (sinSesion(r)) return;
            if (r.ok && crear) {
                // La empresa nueva queda como la que se está viendo
                cambiarEmpresa(r.datos.empresaId).then(function () { avisoGlobal('ok', 'Empresa agregada. Ahora puedes cargar sus trabajadores.'); });
                return;
            }
            if (r.ok) {
                cargar().then(function () {
                    if (!(estado.trabajadores || []).length) { navegar('trabajadores/nuevo'); avisoGlobal('ok', 'Guardamos la empresa. Ahora agrega a tu primer trabajador.'); return; }
                    mensaje($('pm-emp-estado'), 'ok', 'Guardado.');
                });
                return;
            }
            mostrarErrores(f, r.datos.errores);
            mensaje(est, 'error', r.datos.error || 'No pudimos guardar.');
        });
    });

    // ---------- trabajadores: lista ----------
    function textoContrato(t) { return t.contrato === 'plazo_fijo' ? 'Plazo fijo' : t.contrato === 'obra' ? 'Por obra o faena' : 'Indefinido'; }
    // Vencimiento del plazo fijo con su tono: ámbar a 30 días o menos, rose si ya venció
    function vencePlazo(t) {
        if (t.contrato !== 'plazo_fijo' || !t.fechaTerminoPlazo) return null;
        var faltan = PEND.dias(hoyIso(), t.fechaTerminoPlazo);
        return { texto: (faltan < 0 ? 'venció el ' : faltan === 0 ? 'vence hoy' : 'vence el ') + (faltan === 0 ? '' : fechaCorta(t.fechaTerminoPlazo)), clase: faltan < 0 ? 'vencido' : faltan <= 30 ? 'vence-pronto' : '' };
    }
    function celdaContrato(t) {
        var v = vencePlazo(t);
        return '<td class="celda-contrato ocultar-movil">' + esc(textoContrato(t)) + (v ? '<small class="' + v.clase + '">' + esc(v.texto) + '</small>' : '') + '</td>';
    }

    function dibujarTrabajadores() {
        var lista = estado.trabajadores || [], activosN = lista.filter(function (t) { return t.activo; }).length, lim = estado.limites;
        $('trab-panel').hidden = !lista.length;
        $('trab-vacio').hidden = !!lista.length;
        $('trab-vacio-txt').textContent = estado.empresa ? 'Con sus datos guardados, cada liquidación y documento se arma solo.' : 'Primero guarda los datos de la empresa: van en el membrete de cada documento.';
        $('pm-trab-lista').innerHTML = lista.map(function (t) {
            var v = vencePlazo(t);
            return '<tr class="fila" tabindex="0" data-id="' + esc(t.id) + '">' +
                '<td class="celda-nombre"><strong>' + esc(t.nombre) + '</strong><span>' + esc(t.cargo || 'Sin cargo registrado') + '</span></td>' +
                '<td class="fecha ocultar-movil">' + esc(Rut.formatear(t.rut)) + '</td>' +
                '<td class="celda-contrato">' + esc(textoContrato(t)) + (v ? '<small class="' + v.clase + '">' + esc(v.texto) + '</small>' : '') + '</td>' +
                '<td class="num ocultar-movil">' + (t.sueldoBase ? pesos(t.sueldoBase) : '<span class="vacio">Falta</span>') + '</td>' +
                '<td>' + (t.activo ? '<span class="sello sello-guardada">Activo</span>' : '<span class="sello sello-inactivo">Inactivo</span>') + '</td>' +
                '<td class="chev"><span class="material-icons" aria-hidden="true">chevron_right</span></td></tr>';
        }).join('');
        var txt = activosN + ' de ' + lim.maxActivos + ' trabajadores activos. ';
        txt += estado.ejemplo ? 'En el ejemplo puedes agregar hasta 5, como con el Pase Pyme.' : lim.piloto ? 'El piloto gratuito permite hasta ' + lim.maxActivos + ' y dura hasta el ' + fechaVence(lim.paseVence) + '.' : lim.paseVence ? 'Tu pase vence el ' + fechaVence(lim.paseVence) + '.' : 'Sin pase puedes tener 1 trabajador activo; con el Pase Pyme, hasta 5.';
        $('pm-trab-limite').textContent = txt;
        $('pm-trab-nuevo').disabled = !estado.empresa;
        $('pm-trab-nuevo').title = estado.empresa ? '' : 'Primero guarda los datos de la empresa';
        if (equipoUI) equipoUI.dibujarKpisYOrganigrama();
    }
    $('pm-trab-nuevo').addEventListener('click', function () { navegar('trabajadores/nuevo'); });

    // --- importar trabajadores desde Previred, LRE, Excel o CSV ---
    var IMP = window.CLPymeImportar, EX = window.CLPymeExcel, planillaFilas = null, planillaMeta = null;
    function bajarArchivoExcel(nombreArchivo, generarBytes) {
        return EX.asegurarXlsx().then(function (XLSX) {
            var bytes = generarBytes(XLSX);
            EX.descargarBytes(nombreArchivo, bytes);
            return bytes;
        }).catch(function () {
            avisoGlobal('error', 'No pudimos generar el archivo Excel (.xlsx).');
            throw new Error('xlsx');
        });
    }
    function leerArchivoPlanilla(archivo, alTerminar, alError) {
        if (/\.xlsx?$/i.test(archivo.name || '')) {
            EX.asegurarXlsx().then(function (XLSX) {
                var fr = new FileReader();
                fr.onload = function () {
                    try {
                        alTerminar(EX.filasDesdeBuffer(fr.result, XLSX));
                    } catch (e) {
                        alError('No pudimos leer el archivo Excel (.xlsx).');
                    }
                };
                fr.onerror = function () { alError('No pudimos leer el archivo.'); };
                fr.readAsArrayBuffer(archivo);
            }).catch(function () { alError('No pudimos cargar el lector de Excel (.xlsx).'); });
            return;
        }
        var lector = new FileReader();
        lector.onload = function () {
            var texto = String(lector.result || '');
            // Excel antiguo y Previred/LRE guardan en Windows-1252: si hay caracteres inválidos, reintenta
            if (texto.indexOf('\uFFFD') >= 0 && !lector.reintento) { lector.reintento = true; lector.readAsText(archivo, 'windows-1252'); return; }
            alTerminar(IMP.leerCsv(texto));
        };
        lector.onerror = function () { alError('No pudimos leer el archivo.'); };
        lector.readAsText(archivo, 'utf-8');
    }
    function cerrarPlanilla() {
        $('pm-planilla').hidden = true;
        $('pm-planilla-archivo').value = '';
        $('pm-planilla-deteccion').innerHTML = '';
        $('pm-planilla-revision').innerHTML = '';
        $('pm-planilla-importar').hidden = true;
        $('pm-planilla-cambiar-archivo').hidden = true;
        $('pm-planilla-dropzone').hidden = false;
        planillaFilas = null;
        planillaMeta = null;
        mensaje($('pm-planilla-estado'), '', '');
    }
    $('pm-planilla-abrir').addEventListener('click', function () {
        if (!estado.empresa) { avisoGlobal('error', 'Primero guarda los datos de la empresa.'); return; }
        $('pm-planilla').hidden = false;
        $('pm-planilla').scrollIntoView({ behavior: 'smooth', block: 'start' });
        medirEvento('import_previred_start');
    });
    $('pm-planilla-cerrar').addEventListener('click', cerrarPlanilla);
    $('pm-planilla-plantilla').addEventListener('click', function () {
        bajarArchivoExcel('plantilla-trabajadores.xlsx', function (XLSX) {
            return IMP.plantillaXlsx(XLSX);
        });
    });

    function procesarArchivoPlanilla(archivo) {
        var est = $('pm-planilla-estado');
        planillaFilas = null;
        planillaMeta = null;
        $('pm-planilla-importar').hidden = true;
        $('pm-planilla-cambiar-archivo').hidden = true;
        $('pm-planilla-deteccion').innerHTML = '';
        $('pm-planilla-revision').innerHTML = '';
        mensaje(est, '', '');
        if (!archivo) return;
        if (archivo.size > 2097152) { mensaje(est, 'error', 'La planilla es demasiado grande (máximo 2 MB).'); return; }
        leerArchivoPlanilla(archivo, function (filas) {
            if (!filas.length) { mensaje(est, 'error', 'El archivo está vacío o no tiene filas legibles.'); return; }
            var analisis = IMP.analizar(filas, { rut: Rut, afps: Object.keys(P.VIGENCIAS[P.VIGENCIAS.length - 1].afp) });
            if (analisis.formato !== 'previred' && filas.length < 2) {
                mensaje(est, 'error', 'La planilla no tiene filas con trabajadores debajo de los encabezados.');
                return;
            }
            if (!analisis.filas.length) {
                mensaje(est, 'error', 'No encontramos filas con trabajadores en este archivo.');
                return;
            }
            // Si el LRE de la DT viene sin nombres, autocompletar si el RUT ya está en la empresa
            var existentesPorRut = {};
            (estado.trabajadores || []).forEach(function (t) { existentesPorRut[Rut.formatear(t.rut)] = t; });
            analisis.filas.forEach(function (r) {
                if (r.faltaNombre && r.datos.rut && existentesPorRut[r.datos.rut]) {
                    r.datos.nombre = existentesPorRut[r.datos.rut].nombre;
                    r.faltaNombre = false;
                    r.errores = r.errores.filter(function (er) { return er.indexOf('falta el nombre') !== 0; });
                }
            });
            planillaMeta = analisis;
            planillaFilas = analisis.filas;
            $('pm-planilla-dropzone').hidden = true;
            $('pm-planilla-cambiar-archivo').hidden = false;
            dibujarDeteccionPlanilla(analisis);
            dibujarRevisionPlanilla(analisis.totalFilas);
        }, function (err) { mensaje(est, 'error', err); });
    }

    var dropzonePlanilla = $('pm-planilla-dropzone');
    dropzonePlanilla.addEventListener('click', function () { $('pm-planilla-archivo').click(); });
    dropzonePlanilla.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('pm-planilla-archivo').click(); }
    });
    dropzonePlanilla.addEventListener('dragover', function (e) { e.preventDefault(); dropzonePlanilla.classList.add('arrastrando'); });
    dropzonePlanilla.addEventListener('dragleave', function () { dropzonePlanilla.classList.remove('arrastrando'); });
    dropzonePlanilla.addEventListener('drop', function (e) {
        e.preventDefault();
        dropzonePlanilla.classList.remove('arrastrando');
        var archivo = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (archivo) procesarArchivoPlanilla(archivo);
    });
    $('pm-planilla-cambiar-archivo').addEventListener('click', function () {
        $('pm-planilla-archivo').value = '';
        $('pm-planilla-archivo').click();
    });
    $('pm-planilla-archivo').addEventListener('change', function () {
        var archivo = this.files && this.files[0];
        if (archivo) procesarArchivoPlanilla(archivo);
    });

    function dibujarDeteccionPlanilla(analisis) {
        var n = analisis.filas.length;
        var cantTxt = plural(n, 'trabajador encontrado', 'trabajadores encontrados');
        var titulo = '', detalle = '', avisoExtra = '';
        if (analisis.formato === 'previred') {
            titulo = 'Detectamos nómina de Previred (105 campos) · ' + cantTxt;
            detalle = 'Leímos RUT, nombres, previsión (AFP y Fonasa/Isapre), plan pactado y remuneración imponible.';
            avisoExtra = 'Previred no desglosa el tipo de contrato ni el sueldo base pactado. Importaremos a las personas con contrato indefinido y usaremos la remuneración informada como base inicial. Podrás ajustar el contrato o el sueldo base desde la ficha de cada trabajador.';
        } else if (analisis.formato === 'lre') {
            titulo = 'Detectamos archivo LRE de la Dirección del Trabajo · ' + cantTxt;
            detalle = 'Leímos RUT, fecha de inicio, previsión, colación, movilización y sueldo informado a la DT.';
            if (analisis.filas.some(function (r) { return r.faltaNombre; })) {
                avisoExtra = 'El archivo oficial del LRE no incluye nombres de trabajadores nuevos: escríbelos abajo para habilitar su importación.';
            }
        } else if (analisis.formato === 'generica') {
            titulo = 'Planilla reconocida · ' + cantTxt;
            detalle = analisis.columnasDetectadas && analisis.columnasDetectadas.length
                ? 'Reconocimos automáticamente estas columnas: ' + analisis.columnasDetectadas.join(', ') + '.'
                : 'Reconocimos automáticamente las columnas principales de tu planilla.';
        } else {
            titulo = 'Plantilla CálculoLaboral · ' + cantTxt;
            detalle = 'Columnas validadas correctamente.';
        }
        var html = '<div class="lq-aviso lq-aviso-info"><span class="material-icons" aria-hidden="true">check_circle</span><div><p><strong>' + esc(titulo) + '</strong></p><p>' + esc(detalle) + '</p></div></div>';
        if (avisoExtra) {
            html += '<div class="lq-aviso lq-aviso-aviso"><span class="material-icons" aria-hidden="true">info</span><p>' + esc(avisoExtra) + '</p></div>';
        }
        $('pm-planilla-deteccion').innerHTML = html;
    }

    function previsionTexto(d) {
        var partes = [];
        if (d.afp) partes.push('AFP ' + d.afp);
        if (d.salud === 'fonasa') partes.push('Fonasa');
        else if (d.salud === 'isapre') partes.push((d.isapreNombre || 'Isapre') + (d.isaprePlanUF ? ' (' + String(d.isaprePlanUF).replace('.', ',') + ' UF)' : ''));
        return partes.length ? partes : ['—'];
    }

    function estadoFilaPlanilla(r, existentes) {
        var mal = r.errores.length > 0;
        var repetido = !mal && r.datos.rut && existentes[r.datos.rut];
        if (mal) return { tipo: 'error', sello: 'sello-riesgo', texto: 'Corregir' };
        if (repetido) return { tipo: 'repetido', sello: 'sello-guardada', texto: 'Ya registrado' };
        if (r.necesitaRevisar) return { tipo: 'revisar', sello: 'sello-preparada', texto: 'Revisar contrato' };
        return { tipo: 'listo', sello: 'sello-emitida', texto: 'Listo' };
    }

    function actualizarResumenYBotonPlanilla() {
        var existentes = {};
        (estado.trabajadores || []).forEach(function (t) { existentes[Rut.formatear(t.rut)] = true; });
        var cListos = 0, cRevisar = 0, cRepetidos = 0, cErrores = 0, nuevas = [];
        planillaFilas.forEach(function (r) {
            var st = estadoFilaPlanilla(r, existentes);
            if (st.tipo === 'error') cErrores++;
            else if (st.tipo === 'repetido') cRepetidos++;
            else {
                nuevas.push(r);
                if (st.tipo === 'revisar') cRevisar++;
                else cListos++;
            }
        });
        var badges = [];
        if (cListos) badges.push('<span><span class="sello sello-emitida">Listos</span><strong>' + cListos + '</strong></span>');
        if (cRevisar) badges.push('<span><span class="sello sello-preparada">Por confirmar ficha</span><strong>' + cRevisar + '</strong></span>');
        if (cRepetidos) badges.push('<span><span class="sello sello-guardada">Ya registrados</span><strong>' + cRepetidos + '</strong></span>');
        if (cErrores) badges.push('<span><span class="sello sello-riesgo">Con error</span><strong>' + cErrores + '</strong></span>');
        var resEl = $('pm-planilla-resumen');
        if (resEl) resEl.innerHTML = badges.join('');

        $('pm-planilla-importar').hidden = !nuevas.length;
        $('pm-planilla-importar').querySelector('span:last-child').textContent = 'Importar ' + plural(nuevas.length, 'trabajador', 'trabajadores');
        var lim = estado.limites || {}, activos = (estado.trabajadores || []).filter(function (t) { return t.activo; }).length, cupo = Math.max(0, (lim.maxActivos || 1) - activos);
        var txt = cErrores ? 'Completa o corrige las filas marcadas, o importa ahora las que están listas. ' : '';
        if (nuevas.length > cupo) txt += 'Tu cuenta admite ' + plural(cupo, 'trabajador activo más', 'trabajadores activos más') + ': los demás no se importarán.';
        mensaje($('pm-planilla-estado'), '', txt);
    }

    function dibujarRevisionPlanilla(totalFilas) {
        var existentes = {};
        (estado.trabajadores || []).forEach(function (t) { existentes[Rut.formatear(t.rut)] = true; });
        var filasHtml = planillaFilas.map(function (r, idx) {
            var d = r.datos, st = estadoFilaPlanilla(r, existentes), mal = st.tipo === 'error';
            var prev = previsionTexto(d);
            var sueldoHtml = d.sueldoBase
                ? (pesos(d.sueldoBase) + (r.meta && r.meta.sueldoEsImponible ? '<small class="bloque-chico">Imponible Previred</small>' : '<small class="bloque-chico">Sueldo base</small>'))
                : '—';
            var nombreHtml = r.faltaNombre
                ? '<input type="text" class="planilla-nombre-input" data-planilla-idx="' + idx + '" value="' + esc(d.nombre || '') + '" placeholder="Escribe el nombre completo" aria-label="Nombre para RUT ' + esc(d.rut || '') + '">'
                : '<strong>' + esc(d.nombre || '—') + '</strong>';
            var errHtml = mal ? '<span class="planilla-errores" data-planilla-err="' + idx + '">' + esc(mayuscula(r.errores.join('; ')) + '.') + '</span>' : '<span class="planilla-errores" data-planilla-err="' + idx + '" hidden></span>';
            return '<tr' + (mal ? ' class="planilla-fila-error"' : '') + ' data-planilla-row="' + idx + '">' +
                '<td class="mono">' + r.fila + '</td>' +
                '<td>' + nombreHtml + '<small class="bloque-chico mono">' + esc(d.rut || '—') + '</small>' + errHtml + '</td>' +
                '<td>' + prev.map(esc).join('<br>') + '</td>' +
                '<td class="num">' + sueldoHtml + '</td>' +
                '<td><span class="sello ' + st.sello + '" data-planilla-badge="' + idx + '">' + esc(st.texto) + '</span></td>' +
                '</tr>';
        }).join('');

        var cardsHtml = planillaFilas.map(function (r, idx) {
            var d = r.datos, st = estadoFilaPlanilla(r, existentes), mal = st.tipo === 'error';
            var prev = previsionTexto(d).join(' / ');
            var sueldo = d.sueldoBase ? pesos(d.sueldoBase) + (r.meta && r.meta.sueldoEsImponible ? ' (Previred)' : '') : 'Sin sueldo';
            var nombreHtml = r.faltaNombre
                ? '<input type="text" class="planilla-nombre-input" data-planilla-idx="' + idx + '" value="' + esc(d.nombre || '') + '" placeholder="Escribe el nombre completo" aria-label="Nombre para RUT ' + esc(d.rut || '') + '">'
                : '<strong>' + esc(d.nombre || '—') + '</strong>';
            var errHtml = mal ? '<span class="planilla-errores" data-planilla-merr="' + idx + '">' + esc(mayuscula(r.errores.join('; ')) + '.') + '</span>' : '<span class="planilla-errores" data-planilla-merr="' + idx + '" hidden></span>';
            return '<div class="planilla-card-item' + (mal ? ' con-error' : '') + '" data-planilla-card="' + idx + '">' +
                '<div class="planilla-card-head">' + nombreHtml + '<span class="sello ' + st.sello + '" data-planilla-mbadge="' + idx + '">' + esc(st.texto) + '</span></div>' +
                '<div class="planilla-card-meta"><span>' + esc(d.rut || 'Sin RUT') + '</span><span>·</span><span>' + esc(prev) + '</span><span>·</span><span>' + esc(sueldo) + '</span></div>' +
                errHtml + '</div>';
        }).join('');

        $('pm-planilla-revision').innerHTML =
            '<div class="planilla-resumen-badges" id="pm-planilla-resumen"></div>' +
            '<div class="tabla-wrap planilla-tabla-desktop"><table class="tabla"><caption class="sr-only">Trabajadores leídos de la planilla</caption>' +
            '<thead><tr><th scope="col">Fila</th><th scope="col">Trabajador</th><th scope="col">Previsión</th><th scope="col" class="num">Sueldo informado</th><th scope="col">Estado</th></tr></thead><tbody>' +
            filasHtml + '</tbody></table></div>' +
            '<div class="planilla-cards-mobile">' + cardsHtml + '</div>' +
            (totalFilas > IMP.MAX_FILAS ? '<p class="texto-ayuda">Solo se leen las primeras ' + IMP.MAX_FILAS + ' filas.</p>' : '');

        actualizarResumenYBotonPlanilla();
    }

    $('pm-planilla-revision').addEventListener('input', function (e) {
        var inp = e.target.closest('input[data-planilla-idx]');
        if (!inp || !planillaFilas) return;
        var idx = +inp.getAttribute('data-planilla-idx');
        var r = planillaFilas[idx];
        if (!r) return;
        var val = inp.value.replace(/\s+/g, ' ').trim();
        r.datos.nombre = val.slice(0, 80);
        r.errores = r.errores.filter(function (er) { return er.indexOf('falta el nombre') !== 0 && er.indexOf('más de 80') < 0; });
        if (!r.datos.nombre) r.errores.push('falta el nombre');
        // Sincronizar el input espejo (desktop/móvil) sin mover el foco del input activo
        $('pm-planilla-revision').querySelectorAll('input[data-planilla-idx="' + idx + '"]').forEach(function (otro) {
            if (otro !== inp) otro.value = inp.value;
        });
        var existentes = {};
        (estado.trabajadores || []).forEach(function (t) { existentes[Rut.formatear(t.rut)] = true; });
        var st = estadoFilaPlanilla(r, existentes), mal = st.tipo === 'error';
        var row = $('pm-planilla-revision').querySelector('[data-planilla-row="' + idx + '"]');
        var card = $('pm-planilla-revision').querySelector('[data-planilla-card="' + idx + '"]');
        if (row) row.classList.toggle('planilla-fila-error', mal);
        if (card) card.classList.toggle('con-error', mal);
        ['data-planilla-badge', 'data-planilla-mbadge'].forEach(function (attr) {
            var b = $('pm-planilla-revision').querySelector('[' + attr + '="' + idx + '"]');
            if (b) { b.className = 'sello ' + st.sello; b.textContent = st.texto; }
        });
        ['data-planilla-err', 'data-planilla-merr'].forEach(function (attr) {
            var el = $('pm-planilla-revision').querySelector('[' + attr + '="' + idx + '"]');
            if (el) { el.hidden = !mal; el.textContent = mal ? mayuscula(r.errores.join('; ')) + '.' : ''; }
        });
        actualizarResumenYBotonPlanilla();
    });

    $('pm-planilla-importar').addEventListener('click', function () {
        if (!planillaFilas) return;
        var boton = this, est = $('pm-planilla-estado');
        var existentes = {};
        (estado.trabajadores || []).forEach(function (t) { existentes[Rut.formatear(t.rut)] = true; });
        var lista = planillaFilas.filter(function (r) { return !r.errores.length && !existentes[r.datos.rut]; }).map(function (r) { return r.datos; });
        boton.disabled = true;
        mensaje(est, '', 'Importando…');
        api('importar', { metodo: 'POST', cuerpo: { trabajadores: lista } }).then(function (r) {
            boton.disabled = false;
            if (sinSesion(r)) return;
            if (!r.ok) { mensaje(est, 'error', r.datos.error || 'No pudimos importar la planilla.'); return; }
            var d = r.datos, omit = d.omitidos || [];
            var fmtPlanilla = (planillaMeta && planillaMeta.formato) || 'planilla';
            var txt = plural(d.importados, 'trabajador importado', 'trabajadores importados') + '.';
            if (omit.length) txt += ' No se importaron ' + omit.length + ': ' + omit.map(function (o) { return o.nombre + ' (' + { limite: 'supera el límite de tu cuenta', repetido: 'ya estaba', invalido: 'datos inválidos' }[o.motivo] + ')'; }).join('; ') + '.';
            medirEvento('app_import', { formato: fmtPlanilla, importados: d.importados });
            if (fmtPlanilla === 'previred') medirEvento('import_previred_done', { importados: d.importados });
            cerrarPlanilla();
            cargar().then(function () {
                if (d.importados > 0) {
                    navegar('liquidaciones');
                    mostrarFeedbackCierre();
                }
                avisoGlobal(omit.length ? 'info' : 'ok', txt);
            });
        });
    });

    var fbCierreMotivo = '';
    function mostrarFeedbackCierre() {
        var p = $('liq-activacion-feedback');
        if (!p || guardado(KEY_FB_CIERRE)) return;
        fbCierreMotivo = '';
        p.hidden = false;
        if ($('liq-feedback-detalle')) $('liq-feedback-detalle').hidden = true;
        if ($('liq-feedback-ok')) $('liq-feedback-ok').hidden = true;
        if ($('liq-feedback-txt')) $('liq-feedback-txt').value = '';
        Array.prototype.forEach.call(p.querySelectorAll('[data-fb]'), function (c) { c.classList.remove('seleccionado'); });
    }
    var panelFbCierre = $('liq-activacion-feedback');
    if (panelFbCierre) {
        panelFbCierre.addEventListener('click', function (e) {
            var chip = e.target.closest && e.target.closest('[data-fb]');
            if (!chip) return;
            fbCierreMotivo = chip.getAttribute('data-fb');
            Array.prototype.forEach.call(panelFbCierre.querySelectorAll('[data-fb]'), function (c) { c.classList.toggle('seleccionado', c === chip); });
            if ($('liq-feedback-detalle')) $('liq-feedback-detalle').hidden = false;
            if ($('liq-feedback-txt')) $('liq-feedback-txt').focus();
        });
    }
    if ($('btn-cerrar-feedback-cierre')) {
        $('btn-cerrar-feedback-cierre').addEventListener('click', function () {
            guardar(KEY_FB_CIERRE, '1');
            if (panelFbCierre) panelFbCierre.hidden = true;
        });
    }
    if ($('btn-enviar-feedback-cierre')) {
        $('btn-enviar-feedback-cierre').addEventListener('click', function () {
            if (!fbCierreMotivo) return;
            var btn = $('btn-enviar-feedback-cierre'), det = ($('liq-feedback-txt') && $('liq-feedback-txt').value || '').trim();
            var texto = 'Feedback cierre post-importación (' + fbCierreMotivo + ')' + (det ? ': ' + det : '.');
            guardar(KEY_FB_CIERRE, '1');
            medirEvento('app_feedback_cierre', { motivo: fbCierreMotivo });
            if (ejemplo) {
                if ($('liq-feedback-detalle')) $('liq-feedback-detalle').hidden = true;
                if ($('liq-feedback-ok')) $('liq-feedback-ok').hidden = false;
                return;
            }
            btn.disabled = true;
            api('comentario', { metodo: 'POST', cuerpo: { comentario: { tipo: fbCierreMotivo === 'listo' ? 'funciona' : 'sugerencia', texto: texto, pantalla: 'liquidaciones', contacto: false } } }).then(function () {
                btn.disabled = false;
                if ($('liq-feedback-detalle')) $('liq-feedback-detalle').hidden = true;
                if ($('liq-feedback-ok')) $('liq-feedback-ok').hidden = false;
            });
        });
    }
    function abrirFilaTrabajador(e) {
        var fila = e.target.closest('tr[data-id]');
        if (fila) navegar('trabajadores/' + fila.getAttribute('data-id'));
    }
    $('pm-trab-lista').addEventListener('click', abrirFilaTrabajador);
    $('pm-trab-lista').addEventListener('keydown', function (e) { if (e.key === 'Enter') abrirFilaTrabajador(e); });

    // ---------- carpeta del trabajador ----------
    function abrirCarpeta(id, tab) {
        var nuevo = id === 'nuevo', t = nuevo ? null : trabajadorPorId(id);
        if (!nuevo && !t) { navegar('trabajadores', { reemplazar: true }); return; }
        if (nuevo && !estado.empresa) { navegar('empresa', { reemplazar: true }); avisoGlobal('info', 'Primero guarda los datos de la empresa.'); return; }
        if (['ficha', 'liquidaciones', 'vacaciones', 'ausencias', 'prestamos', 'documentos'].indexOf(tab) < 0) tab = 'ficha';
        if (nuevo) tab = 'ficha';
        $('carp-miga').textContent = nuevo ? 'Nuevo trabajador' : t.nombre;
        document.title = (nuevo ? 'Nuevo trabajador' : t.nombre) + ' · Asistente Laboral Pyme';
        $('carp-nombre').textContent = nuevo ? 'Nuevo trabajador' : t.nombre;
        $('carp-tabs').hidden = nuevo;
        $('carp-acciones').hidden = nuevo;
        $('carp-resumen').innerHTML = nuevo ? '<span>Con estos datos ya puedes ver su primera liquidación. El resto lo completas cuando quieras.</span>' : resumenCarpeta(t);
        if (!nuevo) {
            Array.prototype.forEach.call($('carp-tabs').querySelectorAll('a'), function (a) {
                var k = a.getAttribute('data-tab');
                a.href = '/app/trabajadores/' + t.id + (k === 'ficha' ? '' : '/' + k);
                a.setAttribute('data-ruta', 'trabajadores/' + t.id + (k === 'ficha' ? '' : '/' + k));
                if (k === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
            });
            $('carp-ir-liq-txt').textContent = 'Liquidación de ' + nombrePeriodo(periodoSel || periodoPorDefecto());
            $('carp-ir-liq').setAttribute('data-ruta', 'liquidaciones/' + t.id);
            $('carp-ir-liq').href = '/app/liquidaciones/' + t.id;
            $('carp-ir-doc').setAttribute('data-ruta', 'documentos');
            $('carp-ir-doc').setAttribute('data-query', 't=' + encodeURIComponent(t.id));
            $('carp-midt').setAttribute('data-id', t.id);
            $('carp-ir-doc').href = '/app/documentos?t=' + encodeURIComponent(t.id);
        }
        $('carp-ficha').hidden = tab !== 'ficha';
        $('carp-liq').hidden = tab !== 'liquidaciones';
        $('carp-vac').hidden = tab !== 'vacaciones';
        $('carp-prest').hidden = tab !== 'prestamos';
        $('carp-aus').hidden = tab !== 'ausencias';
        $('carp-docs').hidden = tab !== 'documentos';
        if (tab === 'ficha') abrirTrabajador(t);
        else if (tab === 'liquidaciones') dibujarCarpetaLiq(t);
        else if (tab === 'vacaciones') dibujarCarpetaVac(t);
        else if (tab === 'prestamos') dibujarCarpetaPrest(t);
        else if (tab === 'ausencias') dibujarCarpetaAus(t);
        else dibujarCarpetaDocs(t);
    }

    function resumenCarpeta(t) {
        var partes = [];
        if (t.cargo) partes.push('<span>' + esc(t.cargo) + '</span>');
        partes.push('<span class="mono">' + esc(Rut.formatear(t.rut)) + '</span>');
        if (t.fechaIngreso) partes.push('<span>Ingresó el <span class="mono">' + esc(fechaCortaAnio(t.fechaIngreso)) + '</span></span>');
        var v = vencePlazo(t);
        partes.push('<span' + (v && v.clase ? ' class="' + v.clase + '"' : '') + '>' + esc(textoContrato(t)) + (v ? ', ' + esc(v.texto) : '') + '</span>');
        if (t.sueldoBase) partes.push('<span>Sueldo base <span class="mono">' + pesos(t.sueldoBase) + '</span></span>');
        if (!t.activo) partes.push('<span class="sello sello-inactivo">Inactivo</span>');
        return partes.join('');
    }

    function abrirTrabajador(t) {
        var f = $('pm-trab-form');
        editandoId = t ? t.id : null;
        limpiarErrores(f);
        $('pm-trab-error').hidden = true;
        mensaje($('pm-trab-estado'), '', '');
        var base = { contrato: 'indefinido', jornadaHoras: 42, distribucion: '5', gratificacion: 'legal', afp: 'Modelo', salud: 'fonasa', renovaciones: 0, aniosOtrosEmpleadores: 0, activo: true };
        llenar(f, t || base);
        bonosFicha = JSON.parse(JSON.stringify((t && t.bonosFijos) || []));
        pintarBonosFicha();
        $('pm-t-activo-campo').hidden = !t;
        $('carp-borrar').hidden = !t;
        $('pm-trab-cancelar').textContent = t ? 'Descartar cambios' : 'Cancelar';
        $('pm-trab-guardar').lastChild.textContent = t ? 'Guardar cambios' : 'Guardar trabajador';
        condicionales();
        // Al agregar a alguien solo se piden los datos de su primera liquidación; el resto queda tras «Agregar más datos»
        marcarAvanzados();
        f.classList.toggle('ficha-rapida', !t);
        $('pm-trab-mas').hidden = !!t;
        if (!t) $('pm-t-nombre').focus();
    }

    // --- ficha rápida: solo lo necesario para la primera liquidación ---
    var FICHA_RAPIDA = ['pm-t-nombre', 'pm-t-rut', 'pm-t-ingreso', 'pm-t-contrato', 'pm-t-termino', 'pm-t-reno', 'pm-t-sueldo', 'pm-t-grat', 'pm-t-afp', 'pm-t-salud', 'pm-t-isapre', 'pm-t-plan'];
    function marcarAvanzados() {
        var f = $('pm-trab-form');
        Array.prototype.forEach.call(f.querySelectorAll('.lq-field'), function (c) {
            var campo = c.querySelector('input,select,textarea');
            if (campo && FICHA_RAPIDA.indexOf(campo.id) < 0) c.setAttribute('data-avanzado', '');
        });
        Array.prototype.forEach.call(f.querySelectorAll('.lq-sub, .form-bloque'), function (b) {
            if (b.id === 'pm-t-activo-campo') return;
            if (!FICHA_RAPIDA.some(function (id) { return b.querySelector('#' + id); })) b.setAttribute('data-avanzado', '');
        });
    }
    function mostrarTodosLosDatos() { $('pm-trab-form').classList.remove('ficha-rapida'); $('pm-trab-mas').hidden = true; }
    $('pm-trab-mas-btn').addEventListener('click', function () {
        mostrarTodosLosDatos();
        if ($('pm-bloque-contrato')) $('pm-bloque-contrato').open = true;
        $('pm-t-cargo').focus();
    });

    // --- bonos y asignaciones fijas de la ficha ---
    var bonosFicha = [];
    var NOMBRES_NO_IMPONIBLES = { perdida_caja: 'Asignación de pérdida de caja', desgaste_herramientas: 'Desgaste de herramientas' };
    function pintarBonosFicha() {
        $('pm-t-bonos').innerHTML = bonosFicha.map(function (b) {
            var imp = (b.tipo || 'imponible') === 'imponible';
            return '<div class="lq-row lq-row-bono"><select aria-label="Tipo" data-bono="tipo">' +
                '<option value="imponible"' + (imp ? ' selected' : '') + '>Bono imponible</option>' +
                '<option value="perdida_caja"' + (b.tipo === 'perdida_caja' ? ' selected' : '') + '>Pérdida de caja (no imponible)</option>' +
                '<option value="desgaste_herramientas"' + (b.tipo === 'desgaste_herramientas' ? ' selected' : '') + '>Desgaste de herramientas (no imponible)</option></select>' +
                '<input type="text" maxlength="60" aria-label="Nombre del bono" data-bono="nombre" placeholder="Bono de responsabilidad" value="' + esc(imp ? (b.nombre || '') : NOMBRES_NO_IMPONIBLES[b.tipo]) + '"' + (imp ? '' : ' disabled') + '>' +
                '<input type="text" inputmode="numeric" aria-label="Monto mensual" data-bono="monto" placeholder="$0" value="' + (b.monto ? pesos(b.monto) : '') + '">' +
                '<button type="button" class="lq-x" aria-label="Quitar" data-bono-quitar><span class="material-icons" aria-hidden="true">close</span></button></div>';
        }).join('');
        $('pm-t-bonos-agregar').hidden = bonosFicha.length >= 8;
    }
    function leerBonosFicha() {
        bonosFicha = Array.prototype.map.call($('pm-t-bonos').querySelectorAll('.lq-row-bono'), function (f) {
            var tipo = f.querySelector('[data-bono="tipo"]').value;
            return { tipo: tipo, nombre: tipo === 'imponible' ? f.querySelector('[data-bono="nombre"]').value : NOMBRES_NO_IMPONIBLES[tipo], monto: Math.min(MONTO_MAX, parseInt(f.querySelector('[data-bono="monto"]').value.replace(/\D/g, ''), 10) || 0) };
        });
    }
    $('pm-t-bonos').addEventListener('change', function (e) {
        if (e.target.getAttribute('data-bono') === 'tipo') { leerBonosFicha(); pintarBonosFicha(); }
        if (e.target.getAttribute('data-bono') === 'monto') { var v = parseInt(e.target.value.replace(/\D/g, ''), 10) || 0; e.target.value = v ? pesos(v) : ''; }
    });
    $('pm-t-bonos').addEventListener('click', function (e) {
        var b = e.target.closest('[data-bono-quitar]');
        if (!b) return;
        leerBonosFicha();
        bonosFicha.splice(Array.prototype.indexOf.call($('pm-t-bonos').children, b.closest('.lq-row-bono')), 1);
        pintarBonosFicha();
    });
    $('pm-t-bonos-agregar').addEventListener('click', function () {
        leerBonosFicha();
        bonosFicha.push({ tipo: 'imponible', nombre: '', monto: 0 });
        pintarBonosFicha();
        var ult = $('pm-t-bonos').querySelector('.lq-row-bono:last-child input[data-bono="nombre"]');
        if (ult) ult.focus();
    });

    $('pm-trab-cancelar').addEventListener('click', function () {
        if (!editandoId) { navegar('trabajadores'); return; }
        abrirTrabajador(trabajadorPorId(editandoId));
        mensaje($('pm-trab-estado'), '', 'Volvimos a los datos guardados.');
    });
    $('pm-trab-form').addEventListener('change', function (e) { if (e.target.matches('[data-k="contrato"],[data-k="salud"],[data-k="reajusteIPC"]')) condicionales(); });

    $('pm-trab-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var f = $('pm-trab-form'), datos = recoger(f), err = $('pm-trab-error'), id = editandoId;
        var primero = !id && !(estado.trabajadores || []).length; // su primera liquidación es lo que viene a ver
        leerBonosFicha();
        datos.bonosFijos = bonosFicha.filter(function (b) { return b.monto > 0 || (b.nombre || '').trim(); });
        limpiarErrores(f);
        err.hidden = true;
        if (!id && !(datos.sueldoBase > 0)) {
            mensaje($('pm-trab-estado'), '', '');
            mostrarErrores(f, { sueldoBase: 'Escribe el sueldo base mensual: con él se calcula la liquidación.' });
            err.textContent = 'Falta el sueldo base.';
            err.hidden = false;
            return;
        }
        mensaje($('pm-trab-estado'), '', 'Guardando…');
        var llamada = id ? api('trabajador', { metodo: 'PUT', query: { id: id }, cuerpo: { trabajador: datos } }) : api('trabajador', { metodo: 'POST', cuerpo: { trabajador: datos } });
        llamada.then(function (r) {
            if (sinSesion(r)) return;
            if (r.ok) {
                var tr = r.datos.trabajador || {};
                cargar().then(function () {
                    // Con el primer trabajador se abre su liquidación y la pantalla baja al editor (sin volver arriba)
                    if (!id && tr.id && primero) bienvenidaMes = { id: tr.id, nombre: tr.nombre || 'la persona' };
                    if (!id && tr.id) navegar((primero ? 'liquidaciones/' : 'trabajadores/') + tr.id, { reemplazar: true, sinScroll: !!primero });
                    avisoGlobal('ok', (id ? 'Guardamos los cambios de ' : 'Agregamos a ') + (tr.nombre || 'la persona') + '.' + (primero ? ' Más abajo está su liquidación del mes.' : ''));
                });
                return;
            }
            mensaje($('pm-trab-estado'), '', '');
            // Si el error está en un dato que la ficha rápida oculta, se muestran todos para que se vea
            if (f.classList.contains('ficha-rapida') && Object.keys(r.datos.errores || {}).some(function (k) { var c = f.querySelector('[data-k="' + k + '"]'); return c && c.closest('[data-avanzado]'); })) mostrarTodosLosDatos();
            mostrarErrores(f, r.datos.errores);
            Array.prototype.forEach.call(f.querySelectorAll('details.fr-acordeon'), function (det) {
                if (det.querySelector('.pm-error:not([hidden])')) det.open = true;
            });
            err.textContent = r.datos.error || 'No pudimos guardar.';
            err.hidden = false;
        });
    });

    $('carp-borrar').addEventListener('click', function () {
        var t = trabajadorPorId(editandoId);
        if (!t) return;
        confirmar('¿Eliminar a ' + t.nombre + '?', 'Sus datos, liquidaciones y documentos registrados se borran de forma definitiva. No se puede deshacer.', 'Eliminar trabajador').then(function (si) {
            if (!si) return;
            api('trabajador', { metodo: 'DELETE', query: { id: t.id } }).then(function (r) {
                if (sinSesion(r)) return;
                if (!r.ok) { avisoGlobal('error', r.datos.error || 'No pudimos eliminar.'); return; }
                mesesCache = {};
                cargar().then(function () { navegar('trabajadores', { reemplazar: true }); avisoGlobal('ok', 'Eliminamos a ' + t.nombre + '.'); });
            });
        });
    });

    // Últimos 12 meses del trabajador (desde su ingreso), con el estado de cada liquidación
    function periodosDe(t) {
        var limite = periodoPorDefecto();
        return PERIODOS.filter(function (p) { return p <= limite && (!t.fechaIngreso || p >= t.fechaIngreso.slice(0, 7)); }).slice(0, 12);
    }
    function dibujarCarpetaLiq(t) {
        var periodos = periodosDe(t), cuerpo = $('carp-liq-filas');
        if (!periodos.length) { cuerpo.innerHTML = '<tr><td colspan="4" class="vacio">Todavía no hay meses de remuneración desde su ingreso.</td></tr>'; return; }
        var faltan = periodos.filter(function (p) { return !mesesCache[p]; });
        if (faltan.length) cuerpo.innerHTML = '<tr><td colspan="4" class="vacio">Cargando sus liquidaciones…</td></tr>';
        Promise.all(faltan.map(cargarMeses)).then(function () {
            if (vistaActual !== 'trabajador' || $('carp-liq').hidden || rutaActual().split('/')[1] !== t.id) return;
            cuerpo.innerHTML = periodos.map(function (p) {
                var reg = mesesDe(p)[t.id], est = L.estadoDe(reg);
                return '<tr class="fila" tabindex="0" data-periodo="' + p + '">' +
                    '<td><strong style="font-weight:600">' + esc(mayuscula(nombrePeriodo(p))) + '</strong></td>' +
                    '<td>' + selloLiq(reg, est, L.diasBase(t, p)) + '</td>' +
                    '<td class="num">' + (reg && reg.calculo ? pesos(reg.calculo.liquido) : '<span class="vacio">—</span>') + '</td>' +
                    '<td class="chev"><span class="material-icons" aria-hidden="true">chevron_right</span></td></tr>';
            }).join('');
            cuerpo.setAttribute('data-trabajador', t.id);
        });
    }
    function abrirMesDeCarpeta(e) {
        var fila = e.target.closest('tr[data-periodo]'), id = $('carp-liq-filas').getAttribute('data-trabajador');
        if (!fila || !id) return;
        cambiarPeriodo(fila.getAttribute('data-periodo'), true);
        navegar('liquidaciones/' + id);
    }
    $('carp-liq-filas').addEventListener('click', abrirMesDeCarpeta);
    $('carp-liq-filas').addEventListener('keydown', function (e) { if (e.key === 'Enter') abrirMesDeCarpeta(e); });

    function dibujarCarpetaVac(t) {
        var r = resumenVac(t);
        $('carp-vac-resumen').innerHTML = resumenVacHtml(t, r);
        $('carp-vac-registrar').href = '/app/vacaciones?t=' + encodeURIComponent(t.id);
        $('carp-vac-registrar').setAttribute('data-ruta', 'vacaciones');
        $('carp-vac-registrar').setAttribute('data-query', 't=' + encodeURIComponent(t.id));
        var regs = ordenarVac(vacDe(t.id));
        $('carp-vac-filas').innerHTML = regs.length ? regs.map(function (v) {
            return '<tr><td>' + esc(v.tipo === 'periodo' ? rangoCorto(v.desde, v.hasta) + ' ' + v.hasta.slice(0, 4) : 'Antes de usar el asistente') + '</td><td class="num">' + v.dias + '</td><td class="ocultar-movil">' + esc(v.nota || '—') + '</td></tr>';
        }).join('') : '<tr><td colspan="3" class="vacio">Aún no registras vacaciones de esta persona.</td></tr>';
    }

    // ---------- préstamos con cuotas (van en la ficha; las cuotas se descuentan solas en cada liquidación) ----------
    var prestSel = null; // trabajador cuya pestaña de préstamos está abierta
    function datosPrest() {
        return {
            concepto: $('pm-p-concepto').value.replace(/\s+/g, ' ').trim() || 'Préstamo', fecha: $('pm-p-fecha').value,
            monto: parseInt($('pm-p-monto').value.replace(/\D/g, ''), 10) || 0, cuotas: parseInt($('pm-p-cuotas').value.replace(/\D/g, ''), 10) || 0,
            desde: $('pm-p-desde').value, pausas: []
        };
    }
    // Remuneración mensual aproximada (sueldo, gratificación legal, colación y movilización) para el tope del 15% del art. 58
    function remuneracionEstimada(t) {
        var vig = P.vigenciaDe(hoyIso().slice(0, 7)) || P.VIGENCIAS[P.VIGENCIAS.length - 1], base = t.sueldoBase || 0;
        var grat = t.gratificacion === 'legal' ? Math.min(Math.round(base * 0.25), Math.round(4.75 * vig.imm / 12)) : 0;
        return base + grat + (t.colacion || 0) + (t.movilizacion || 0);
    }
    function sumaCuotas(lista) { return lista.reduce(function (s, c) { return s + c.monto; }, 0); }
    function calcPrest() {
        var t = trabajadorPorId(prestSel), p = datosPrest(), caja = $('pm-prest-calc'), html = '';
        function aviso(nivel, icono, texto) { html += '<div class="lq-aviso lq-aviso-' + nivel + '"><span class="material-icons" aria-hidden="true">' + icono + '</span><p>' + esc(texto) + '</p></div>'; }
        if (t && p.monto > 0 && p.cuotas >= 1 && p.cuotas <= 48 && p.desde) {
            var c = L.cuotasDe(p), ult = c[c.length - 1];
            aviso('info', 'event_repeat', (p.cuotas === 1 ? 'Una cuota de ' + pesos(c[0].monto) + ' en la liquidación de ' + nombrePeriodo(p.desde) + '.'
                : plural(p.cuotas, 'cuota', 'cuotas') + ' de ' + pesos(c[0].monto) + (ult.monto !== c[0].monto ? ' (la última de ' + pesos(ult.monto) + ')' : '') + ', de ' + nombrePeriodo(c[0].periodo) + ' a ' + nombrePeriodo(ult.periodo) + '.'));
            var rem = remuneracionEstimada(t), tope = Math.floor(rem * E.TOPE_DESCUENTOS_PACTADOS), otras = sumaCuotas(L.cuotasDelMes(t, p.desde));
            if (rem > 0 && c[0].monto + otras > tope) {
                var libre = tope - otras, minimo = libre > 0 ? Math.ceil(p.monto / libre) : 0;
                aviso('aviso', 'warning', 'La cuota' + (otras ? ', sumada a las de otros préstamos (' + pesos(otras) + '),' : '') + ' pasa del 15% de su remuneración aproximada (' + pesos(tope) + ' de ' + pesos(rem) + ', art. 58). ' +
                    (minimo && minimo <= 48 ? 'Con ' + minimo + ' cuotas o más queda dentro del límite.' : 'Reduce el monto o reparte el préstamo en más cuotas.'));
            }
        }
        caja.innerHTML = html;
    }
    function opcionesDesde() {
        var hoy = hoyIso().slice(0, 7), sel = $('pm-p-desde'), lista = [];
        for (var i = -2; i <= 12; i++) lista.push(L.sumarMes(hoy, i));
        sel.innerHTML = lista.map(function (p) { return '<option value="' + p + '">' + esc(mayuscula(nombrePeriodo(p))) + '</option>'; }).join('');
        sel.value = periodoSel && lista.indexOf(periodoSel) >= 0 ? periodoSel : hoy;
    }
    function limpiarFormPrest() {
        ['pm-p-concepto', 'pm-p-monto', 'pm-p-cuotas'].forEach(function (id) { $(id).value = ''; });
        $('pm-p-fecha').value = hoyIso();
        opcionesDesde();
        $('pm-prest-error').hidden = true;
        $('pm-prest-calc').innerHTML = '';
    }
    // --- licencias y permisos de la ficha ---
    var AUS = window.CLPymeAusencias, ausSel = null;
    function rangoAus(a) { return a.desde === a.hasta ? fechaCortaAnio(a.desde) : fechaCorta(a.desde) + ' al ' + fechaCortaAnio(a.hasta); }
    function notasLicencia(a) {
        var n = [];
        if (a.tipo !== 'licencia') return n;
        var plazo = AUS.plazoTramite(a, F), hoy = hoyIso();
        if (plazo && hoy <= plazo) n.push('Tramítala en el portal de licencias médicas a más tardar el ' + fechaLarga(plazo) + ' si la recibiste el ' + fechaLarga(a.desde) + ' (3 días hábiles, art. 13 del DS 3 de 1984). Fuera de plazo, el subsidio lo pagas tú (art. 56).');
        if (AUS.carencia(a)) n.push('Dura 10 días o menos: el subsidio corre desde el cuarto día (art. 14 del DFL 44). No estás obligado a pagar los tres primeros, salvo que lo hayas pactado. Si continúa otra licencia por la misma causa, se suman.');
        return n;
    }
    function dibujarCarpetaAus(t) {
        if (ausSel !== t.id) { ausSel = t.id; $('pm-a-desde').value = $('pm-a-hasta').value = ''; $('pm-a-tipo').value = 'licencia'; $('pm-aus-error').hidden = true; $('pm-aus-info').innerHTML = ''; mensaje($('pm-aus-estado'), '', ''); }
        var lista = (t.ausencias || []).slice().reverse();
        $('carp-aus-filas').innerHTML = lista.length ? lista.map(function (a) {
            var notas = notasLicencia(a);
            return '<tr><td class="celda-nombre"><strong>' + esc(AUS.TIPOS[a.tipo]) + '</strong>' + (notas.length ? '<span class="aus-nota">' + esc(notas.join(' ')) + '</span>' : '') + '</td>' +
                '<td class="sin-salto">' + esc(rangoAus(a)) + '</td><td class="num">' + AUS.dias(a) + '</td>' +
                '<td><button type="button" class="btn-texto" data-aus-borrar="' + esc(a.id) + '">Eliminar</button></td></tr>';
        }).join('') : '<tr><td colspan="4" class="vacio">Sin licencias ni permisos registrados.</td></tr>';
        $('carp-aus-pie').innerHTML = '<p class="texto-ayuda">La licencia médica y el permiso sin goce de sueldo rebajan los días a pagar de la liquidación de cada mes (mes de 30 días); el permiso con goce no. Los días de licencia los cubre el subsidio de la Compin, la Isapre o la caja de compensación.</p>';
    }
    function guardarAusenciasFicha(t, lista, est) {
        mensaje(est, '', 'Guardando…');
        return api('ausencias', { metodo: 'PUT', query: { trabajador: t.id }, cuerpo: { ausencias: lista } }).then(function (r) {
            if (sinSesion(r)) return false;
            if (!r.ok) { mensaje(est, 'error', r.datos.error || 'No pudimos guardar.'); return false; }
            var tr = r.datos.trabajador;
            estado.trabajadores = estado.trabajadores.map(function (x) { return x.id === tr.id ? tr : x; });
            if (editando && editando.id === tr.id) editando.t = tr;
            dibujarPendientes();
            mensaje(est, '', '');
            return true;
        });
    }
    $('pm-aus-form').addEventListener('change', function () {
        var a = { tipo: $('pm-a-tipo').value, desde: $('pm-a-desde').value, hasta: $('pm-a-hasta').value };
        if ($('pm-a-desde').value && !$('pm-a-hasta').value) $('pm-a-hasta').min = $('pm-a-desde').value;
        $('pm-aus-info').innerHTML = a.desde && a.hasta && a.desde <= a.hasta ? notasLicencia(a).map(function (n) { return '<div class="lq-aviso lq-aviso-info"><span class="material-icons" aria-hidden="true">info</span><p>' + esc(n) + '</p></div>'; }).join('') : '';
    });
    $('pm-aus-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var t = trabajadorPorId(ausSel), err = $('pm-aus-error');
        if (!t) return;
        var a = { tipo: $('pm-a-tipo').value, desde: $('pm-a-desde').value, hasta: $('pm-a-hasta').value };
        var falta = !a.desde || !a.hasta ? 'Indica las fechas de inicio y término.' : a.hasta < a.desde ? 'La fecha de término no puede ser anterior a la de inicio.' : '';
        err.hidden = !falta;
        err.textContent = falta;
        if (falta) return;
        guardarAusenciasFicha(t, (t.ausencias || []).concat([a]), $('pm-aus-estado')).then(function (ok) {
            if (!ok) return;
            ausSel = null;
            dibujarCarpetaAus(trabajadorPorId(t.id));
            mensaje($('pm-aus-estado'), 'ok', 'Registramos ' + (a.tipo === 'licencia' ? 'la licencia' : 'el permiso') + '. Las liquidaciones que aún no emites toman sus días.');
        });
    });
    $('carp-aus-filas').addEventListener('click', function (e) {
        var b = e.target.closest('[data-aus-borrar]'), t = trabajadorPorId(ausSel);
        if (!b || !t) return;
        var id = b.getAttribute('data-aus-borrar');
        confirmar('¿Eliminar este registro?', 'Las liquidaciones que aún no emites dejan de tomarlo. Las emitidas no cambian.', 'Eliminar').then(function (si) {
            if (!si) return;
            guardarAusenciasFicha(t, t.ausencias.filter(function (x) { return x.id !== id; }), $('pm-aus-estado')).then(function (ok) {
                if (!ok) return;
                dibujarCarpetaAus(trabajadorPorId(t.id));
                mensaje($('pm-aus-estado'), 'ok', 'Eliminamos el registro.');
            });
        });
    });

    function dibujarCarpetaPrest(t) {
        if (prestSel !== t.id) { prestSel = t.id; limpiarFormPrest(); mensaje($('pm-prest-estado'), '', ''); }
        var ref = periodoSel || periodoPorDefecto(), lista = (t.prestamos || []).slice().sort(function (a, b) { return a.desde < b.desde ? 1 : a.desde > b.desde ? -1 : 0; });
        $('carp-prest-filas').innerHTML = lista.length ? lista.map(function (p) {
            var e = L.estadoPrestamo(p, ref), primera = L.cuotasDe(p)[0];
            var detalle = (p.cuotas > 1 ? nombrePeriodo(p.desde) + ' a ' + nombrePeriodo(e.ultima) : nombrePeriodo(p.desde)) + ((p.pausas || []).length ? ' · ' + plural(p.pausas.length, 'cuota postergada', 'cuotas postergadas') : '');
            return '<tr><td class="celda-nombre"><strong>' + esc(p.concepto) + '</strong><span>' + esc(detalle) + '</span></td>' +
                '<td class="num ocultar-movil">' + pesos(p.monto) + '</td>' +
                '<td class="celda-cuotas">' + (e.saldo === 0 ? 'Pagado' : e.pagadas + ' de ' + p.cuotas) + (p.cuotas > 1 && primera ? '<small class="mono">' + pesos(primera.monto) + ' c/u</small>' : '') + '</td>' +
                '<td class="num">' + pesos(e.saldo) + '</td>' +
                '<td><button type="button" class="btn-texto" data-prest-borrar="' + esc(p.id) + '">Eliminar</button></td></tr>';
        }).join('') : '<tr><td colspan="5" class="vacio">Sin préstamos registrados. Cuando registres uno, cada cuota se descuenta sola en su liquidación.</td></tr>';
        var pie = '';
        if (lista.length) pie += '<p class="texto-ayuda">Avance y saldo al cierre de ' + esc(nombrePeriodo(ref)) + ' (el mes elegido arriba). Si en una liquidación postergas una cuota, pasa al final del préstamo.</p>';
        pie += '<p class="texto-ayuda">' + (t.anticipoMensual ? 'Anticipo fijo de cada mes: <span class="mono">' + pesos(t.anticipoMensual) + '</span>. Se cambia en la ficha.' : 'Si le pagas un anticipo fijo cada mes, indícalo en la ficha: se descuenta solo.') + '</p>';
        $('carp-prest-pie').innerHTML = pie;
    }
    // Reemplaza la lista de préstamos en el servidor y en la memoria local; devuelve true si se guardó
    function guardarPrestamos(t, lista, est) {
        mensaje(est, '', 'Guardando…');
        return api('prestamos', { metodo: 'PUT', query: { trabajador: t.id }, cuerpo: { prestamos: lista } }).then(function (r) {
            if (sinSesion(r)) return false;
            if (!r.ok) { mensaje(est, 'error', r.datos.error || 'No pudimos guardar.'); return false; }
            var tr = r.datos.trabajador;
            estado.trabajadores = estado.trabajadores.map(function (x) { return x.id === tr.id ? tr : x; });
            if (editando && editando.id === tr.id) editando.t = tr;
            mensaje(est, '', '');
            return true;
        });
    }
    $('pm-prest-form').addEventListener('input', calcPrest);
    $('pm-prest-form').addEventListener('change', calcPrest);
    $('pm-prest-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var t = trabajadorPorId(prestSel), p = datosPrest(), err = $('pm-prest-error');
        if (!t) return;
        err.hidden = true;
        var falta = p.concepto.length > 60 ? 'El concepto puede tener hasta 60 caracteres.'
            : !p.fecha ? 'Indica la fecha en que entregaste el préstamo.'
            : !(p.monto >= 1000) ? 'Indica el monto prestado (desde $1.000).'
            : !(p.cuotas >= 1 && p.cuotas <= 48) ? 'Indica entre 1 y 48 cuotas.'
            : p.desde < p.fecha.slice(0, 7) ? 'La primera cuota no puede ser antes del mes en que entregaste el préstamo.' : '';
        if (falta) { err.textContent = falta; err.hidden = false; return; }
        guardarPrestamos(t, (t.prestamos || []).concat([p]), $('pm-prest-estado')).then(function (ok) {
            if (!ok) return;
            var nuevo = trabajadorPorId(t.id);
            limpiarFormPrest();
            dibujarCarpetaPrest(nuevo);
            mensaje($('pm-prest-estado'), 'ok', 'Registramos el préstamo. La primera cuota se descuenta en la liquidación de ' + nombrePeriodo(p.desde) + '.');
        });
    });
    $('carp-prest-filas').addEventListener('click', function (e) {
        var b = e.target.closest('[data-prest-borrar]'), t = trabajadorPorId(prestSel);
        if (!b || !t) return;
        var id = b.getAttribute('data-prest-borrar'), p = (t.prestamos || []).filter(function (x) { return x.id === id; })[0];
        if (!p) return;
        confirmar('¿Eliminar «' + p.concepto + '»?', 'Deja de descontarse en las liquidaciones que aún no emites. Las ya emitidas no cambian.', 'Eliminar préstamo').then(function (si) {
            if (!si) return;
            guardarPrestamos(t, t.prestamos.filter(function (x) { return x.id !== id; }), $('pm-prest-estado')).then(function (ok) {
                if (!ok) return;
                dibujarCarpetaPrest(trabajadorPorId(t.id));
                mensaje($('pm-prest-estado'), 'ok', 'Eliminamos el préstamo.');
            });
        });
    });

    function dibujarCarpetaDocs(t) {
        var hist = docsCache.filter(function (d) { return d.trabajadorId === t.id; }).slice().reverse();
        $('carp-docs-hist').innerHTML = hist.length ? hist.slice(0, 50).map(function (d) { return filaHistorial(d, false); }).join('') : '<tr><td colspan="3" class="vacio">Todavía no emites documentos para esta persona desde el asistente.</td></tr>';
        $('carp-docs-lista').innerHTML = PD.TIPOS.map(function (d) {
            var q = 't=' + encodeURIComponent(t.id) + '&d=' + encodeURIComponent(d.id);
            return '<a class="gen-item" href="/app/documentos?' + q + '" data-ruta="documentos" data-query="' + esc(q) + '"><strong>' + esc(d.titulo) + '<span class="material-icons" aria-hidden="true">chevron_right</span></strong><span>' + esc(d.descripcion) + '</span></a>';
        }).join('');
    }

    // ---------- avisos del mes ----------
    var ICONO = { urgente: 'error', aviso: 'warning', info: 'info' };
    var pendientesActuales = [];
    function calcularPendientes() {
        var toca = PEND.periodoLiquidacion(hoyIso()), liq = null;
        if (toca && mesesCache[toca.periodo]) {
            var mapa = mesesCache[toca.periodo];
            liq = { periodo: toca.periodo, registros: Object.keys(mapa).map(function (id) { return { trabajadorId: id, emitida: mapa[id].emitida || '' }; }) };
        }
        pendientesActuales = PEND.pendientes(estado, { hoy: hoyIso(), P: P, F: F, ultimoRespaldo: ejemplo ? new Date().toISOString() : guardado(KEY_RESPALDO), liquidaciones: liq, documentos: docsCache });
        return pendientesActuales;
    }
    function dibujarPendientes() {
        if (!estado) return;
        var lista = calcularPendientes();
        var contAv = $('ini-avisos-contador');
        if (contAv) {
            var urg = lista.filter(function (x) { return x.nivel === 'urgente'; }).length;
            contAv.textContent = lista.length
                ? (urg ? urg + (urg === 1 ? ' urgente · ' : ' urgentes · ') : '') + lista.length + (lista.length === 1 ? ' pendiente' : ' pendientes')
                : 'Todo al día';
        }
        $('pm-pend').innerHTML = lista.length ? lista.map(function (p, i) {
            var accion = '';
            if (p.accion) {
                var etiqueta = { empresa: 'Completar empresa', 'trabajador-nuevo': 'Agregar trabajador', trabajador: 'Ver ficha', respaldo: 'Descargar respaldo', liquidaciones: 'Ver el mes', documento: p.accion.doc === 'anexo_contrato' ? 'Preparar anexo' : 'Emitir contrato', midt: 'Datos para Mi DT', 'datos-personales': 'Ver en Datos Personales', 'primeros-pasos': 'Ver Primeros pasos SII' }[p.accion.tipo];
                accion = '<button type="button" class="btn-texto" data-pend="' + i + '">' + esc(etiqueta) + '</button>';
            }
            return '<li class="n-' + p.nivel + '"><span class="material-icons" aria-hidden="true">' + ICONO[p.nivel] + '</span><div><strong>' + esc(p.titulo) + '</strong><p>' + esc(p.texto) + '</p></div>' + accion + '</li>';
        }).join('') : '<li class="n-info"><span class="material-icons" aria-hidden="true">check_circle</span><div><strong>No tienes avisos este mes.</strong></div></li>';
        if (vistaActual === 'inicio' && inicioSel) dibujarDetalle(inicioSel, false);
    }
    $('pm-pend').addEventListener('click', function (e) {
        var b = e.target.closest('[data-pend]');
        if (!b) return;
        var p = pendientesActuales[+b.getAttribute('data-pend')], a = p && p.accion;
        if (!a) return;
        if (a.tipo === 'empresa') navegar('empresa');
        else if (a.tipo === 'trabajador-nuevo') navegar('trabajadores/nuevo');
        else if (a.tipo === 'trabajador') navegar('trabajadores/' + a.id);
        else if (a.tipo === 'documento') navegar('documentos', { query: 't=' + encodeURIComponent(a.id) + '&d=' + encodeURIComponent(a.doc) });
        else if (a.tipo === 'midt') abrirMiDT(a.id);
        else if (a.tipo === 'respaldo') exportar();
        else if (a.tipo === 'liquidaciones') { cambiarPeriodo(a.periodo); window.scrollTo({ top: 0, behavior: 'smooth' }); }
        else if (a.tipo === 'datos-personales') navegar('datos-personales', { query: a.tab ? 'tab=' + encodeURIComponent(a.tab) : '' });
        else if (a.tipo === 'primeros-pasos') navegar('primeros-pasos');
    });

    // ---------- Inicio: cierre del mes ----------
    function filasDelMes() {
        var guardados = mesesDe(periodoSel);
        return activos().map(function (t) {
            var reg = guardados[t.id], dias = L.diasBase(t, periodoSel), est = L.estadoDe(reg);
            return { t: t, reg: reg, est: est, corresponde: !!reg || dias > 0 };
        });
    }
    function selloLiq(reg, est, dias) {
        if (!reg && dias === 0) return '<span class="sello sello-no">No corresponde</span>';
        if (est === 'emitida') return '<span class="sello sello-emitida">Emitida' + (reg && reg.emitida ? ' · ' + esc(fechaCorta(reg.emitida)) : '') + '</span>';
        if (est === 'guardada') return '<span class="sello sello-preparada">Preparada</span>';
        return '<span class="sello sello-sin">Sin preparar</span>';
    }

    // Próximo vencimiento a la vista: cotizaciones (día 10 o el hábil siguiente), plazos fijos y el pase
    function proximoVencimiento() {
        var hoy = hoyIso(), lista = [], a = hoy.split('-').map(Number);
        if (activos().length) {
            var y = a[0], m = a[1];
            if (a[2] > 13) { m++; if (m > 12) { m = 1; y++; } }
            var dia10 = y + '-' + dos(m) + '-10', plazo = dia10;
            try { plazo = F.siguienteDiaHabil(dia10); } catch (e) { /* año sin feriados verificados */ }
            var mesCot = m === 1 ? 12 : m - 1;
            if (plazo >= hoy) lista.push({ fecha: plazo, texto: 'Cotizaciones de ' + MESES[mesCot - 1] });
        }
        activos().forEach(function (t) {
            if (t.contrato === 'plazo_fijo' && t.fechaTerminoPlazo && t.fechaTerminoPlazo >= hoy) lista.push({ fecha: t.fechaTerminoPlazo, texto: 'Plazo fijo de ' + t.nombre.split(' ')[0] });
        });
        if (estado.limites.paseVence) { var pv = isoChile(estado.limites.paseVence); if (pv >= hoy) lista.push({ fecha: pv, texto: estado.limites.piloto ? 'Termina el piloto gratuito' : 'Vence tu Pase Pyme' }); }
        lista.sort(function (x, z) { return x.fecha < z.fecha ? -1 : x.fecha > z.fecha ? 1 : 0; });
        return lista[0] || null;
    }

    function dibujarInicio() {
        if (!estado) return;
        dibujarResumenEmpresas();
        dibujarInvitacionOpinion();
        if (rutaSiiUI) rutaSiiUI.dibujarFranja($('ini-ruta-sii'));
        var nombreMes = nombrePeriodo(periodoSel);
        $('ini-titulo').textContent = 'Cierre de ' + nombreMes;
        $('ini-caption').textContent = 'Trabajadores y estado de su liquidación de ' + nombreMes;
        var sinEmpresa = !estado.empresa, sinTrabajadores = !(estado.trabajadores || []).length;
        var arranque = sinEmpresa || sinTrabajadores;
        if ($('ini-gestion-strip')) $('ini-gestion-strip').hidden = !(arranque && !guardado(KEY_GESTION));
        $('ini-primeros').hidden = !arranque;
        $('ini-avisos').hidden = arranque; // en el primer uso los pasos de arriba ya dicen qué falta
        $('ini-tabla-panel').hidden = arranque;
        $('ini-detalle').hidden = arranque;
        $('ini-cierre').classList.toggle('sin-detalle', arranque);
        $('ini-acciones').hidden = arranque;
        $('ini-avance').hidden = arranque;
        if (arranque) {
            $('ini-sub').textContent = 'Tres pasos y tu primer cierre de mes queda listo.';
            $('ini-cifras').innerHTML = '';
            $('ini-cifras').hidden = true;
            var pasos = [
                { hecho: !sinEmpresa, bloqueado: false, titulo: 'Datos de la empresa', texto: 'Razón social y RUT para el membrete de cada documento.', ruta: 'empresa', boton: sinEmpresa ? 'Completar' : 'Revisar' },
                { hecho: !sinTrabajadores, bloqueado: sinEmpresa, titulo: 'Tus trabajadores o planilla', texto: 'Sube tu archivo Previred (105 campos), LRE de la DT o Excel, o ingresa a mano en 1 minuto.', ruta: 'trabajadores', boton: 'Cargar o agregar' },
                { hecho: false, bloqueado: true, titulo: 'Liquidaciones del mes', texto: 'Con la empresa y tu personal guardados, preparas el mes en un clic.', ruta: '', boton: '' }
            ];
            $('ini-primeros-lista').innerHTML = pasos.map(function (p) {
                return '<li class="' + (p.hecho ? 'hecho' : p.bloqueado ? 'bloqueado' : '') + '"><div><strong>' + esc(p.titulo) + '</strong><p>' + esc(p.texto) + '</p></div>' +
                    (p.boton && !p.bloqueado ? '<a class="btn btn-chico' + (p.hecho ? '' : ' btn-primario') + '" href="/app/' + p.ruta + '" data-ruta="' + p.ruta + '">' + esc(p.boton) + '</a>' : '<span></span>') + '</li>';
            }).join('');
            return;
        }
        $('ini-cifras').hidden = false;

        var filas = filasDelMes(), cuentan = filas.filter(function (f) { return f.corresponde; });
        var emitidas = cuentan.filter(function (f) { return f.est === 'emitida'; }).length;
        var preparadas = cuentan.filter(function (f) { return f.est === 'guardada'; }).length;
        var sin = cuentan.length - emitidas - preparadas;
        var sub = cuentan.length ? emitidas + ' de ' + plural(cuentan.length, 'liquidación emitida', 'liquidaciones emitidas') : 'Ningún trabajador activo tiene liquidación en este mes.';
        if (cuentan.length && preparadas) sub += ' · ' + plural(preparadas, 'preparada', 'preparadas') + ' sin emitir';
        if (cuentan.length && sin) sub += ' · ' + sin + ' sin preparar';
        $('ini-sub').textContent = sub;
        // Avance ordenado: emitidas, preparadas y sin preparar
        var ORDEN_AVANCE = { emitida: 0, guardada: 1 };
        $('ini-avance').innerHTML = cuentan.map(function (f) { return f.est; }).sort(function (a, b) { return (a in ORDEN_AVANCE ? ORDEN_AVANCE[a] : 2) - (b in ORDEN_AVANCE ? ORDEN_AVANCE[b] : 2); }).map(function (e) { return '<i class="' + (e === 'emitida' ? 'ok' : e === 'guardada' ? 'guardada' : '') + '"></i>'; }).join('');

        var paraPreparar = filas.filter(function (f) { return f.corresponde && f.est === 'sin_datos'; }).length;
        $('ini-preparar').hidden = paraPreparar === 0;
        $('ini-preparar-txt').textContent = 'Preparar las que faltan (' + paraPreparar + ')';
        $('ini-imprimir').disabled = (emitidas + preparadas) === 0;
        $('ini-marcar-fila').hidden = !ultimasImpresas.length;
        $('ini-marcar').textContent = textoMarcar();

        // Franja de cifras
        var conCalculo = cuentan.filter(function (f) { return f.reg && f.reg.calculo; });
        var total = conCalculo.reduce(function (s, f) { return s + (f.reg.calculo.liquido || 0); }, 0);
        var conCosto = cuentan.filter(function (f) { return f.reg && f.reg.calculo && f.reg.calculo.conDesglose; });
        var costo = conCosto.reduce(function (s, f) { return s + (f.reg.calculo.costoEmpleador || 0); }, 0);
        var prox = proximoVencimiento();
        var proxDias = prox ? PEND.dias(hoyIso(), prox.fecha) : null, proxClase = prox && proxDias <= 3 ? ' vence-pronto' : '';
        var proxFecha = proxDias === 0 ? 'Hoy' : proxDias === 1 ? 'Mañana' : prox ? fechaCorta(prox.fecha) : '';
        $('ini-cifras').innerHTML =
            '<div><dt>Líquido a pagar en ' + esc(MESES[+periodoSel.slice(5) - 1]) + '</dt><dd>' + pesos(total) + '<small>' + esc(conCalculo.length + ' de ' + cuentan.length + ' liquidaciones listas') + '</small></dd></div>' +
            (conCosto.length ? '<div><dt>Costo para la empresa</dt><dd>' + pesos(costo) + '<small>' + esc(conCosto.length + ' de ' + cuentan.length + ' liquidaciones listas') + '</small></dd></div>'
                : '<div><dt>Costo para la empresa</dt><dd class="texto">Se calcula al guardar las liquidaciones</dd></div>') +
            '<div><dt>Próximo vencimiento</dt><dd class="texto' + proxClase + '">' + (prox ? '<span' + (proxDias > 1 ? ' class="mono"' : '') + '>' + esc(proxFecha) + '</span> · ' + esc(prox.texto) : 'Nada en los próximos días') + '</dd></div>';

        // Grilla
        if (!inicioSel || !filas.some(function (f) { return f.t.id === inicioSel; })) {
            var pendiente = filas.filter(function (f) { return f.corresponde && f.est !== 'emitida'; })[0];
            inicioSel = (pendiente || filas[0] || {}).t ? (pendiente || filas[0]).t.id : null;
        }
        $('ini-filas').innerHTML = filas.length ? filas.map(function (f) {
            var sel = f.t.id === inicioSel, reg = f.reg;
            return '<tr class="fila" data-id="' + esc(f.t.id) + '" aria-current="' + sel + '" tabindex="' + (sel ? '0' : '-1') + '">' +
                '<td class="celda-nombre"><strong>' + esc(f.t.nombre) + '</strong><span>' + esc(f.t.cargo || textoContrato(f.t)) + '</span></td>' +
                celdaContrato(f.t) +
                celdaVac(f.t) +
                '<td class="ocultar-movil">' + selloLiq(reg, f.est, f.corresponde ? 1 : 0) + '</td>' +
                '<td class="num"><span>' + (reg && reg.calculo ? pesos(reg.calculo.liquido) : '<span class="vacio">—</span>') + '</span><span class="solo-movil">' + selloLiq(reg, f.est, f.corresponde ? 1 : 0) + '</span></td>' +
                '<td class="chev"><span class="material-icons" aria-hidden="true">chevron_right</span></td></tr>';
        }).join('') : '<tr><td colspan="6" class="vacio">No tienes trabajadores activos. Actívalos desde su ficha.</td></tr>';
        if (inicioSel) dibujarDetalle(inicioSel, false); else $('ini-detalle-cuerpo').innerHTML = '<p class="detalle-vacio">Elige a un trabajador para ver el detalle.</p>';
        if (equipoUI) equipoUI.dibujarNovedadesCierre();
    }

    // Vacaciones en la grilla: el período que cae en el mes o, si no hay, el saldo
    function celdaVac(t) {
        var ini = periodoSel + '-01', fin = periodoSel + '-31';
        var p = vacDe(t.id).filter(function (v) { return v.tipo === 'periodo' && v.desde <= fin && v.hasta >= ini; })[0];
        if (!t.fechaIngreso) return '<td class="ocultar-movil col-vac vacio">—</td>';
        var r = resumenVac(t);
        return '<td class="celda-contrato ocultar-movil col-vac"><span class="mono' + (r.saldo < 0 ? ' vencido' : '') + '">' + r.saldo + '</span> de saldo<small>' + (p ? esc(rangoCorto(p.desde, p.hasta)) + ', ' + textoDias(p.dias) : 'sin vacaciones este mes') + '</small></td>';
    }

    function elegirFila(id, enfocar) {
        if (!id) return;
        inicioSel = id;
        Array.prototype.forEach.call($('ini-filas').querySelectorAll('tr[data-id]'), function (tr) {
            var sel = tr.getAttribute('data-id') === id;
            tr.setAttribute('aria-current', sel ? 'true' : 'false');
            tr.tabIndex = sel ? 0 : -1;
            if (sel && enfocar) tr.focus();
        });
        dibujarDetalle(id, !enfocar);
    }
    $('ini-filas').addEventListener('click', function (e) {
        var tr = e.target.closest('tr[data-id]');
        if (tr) elegirFila(tr.getAttribute('data-id'), false);
    });
    $('ini-filas').addEventListener('keydown', function (e) {
        var filas = Array.prototype.slice.call($('ini-filas').querySelectorAll('tr[data-id]'));
        var i = filas.findIndex(function (tr) { return tr.getAttribute('data-id') === inicioSel; });
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            var j = Math.max(0, Math.min(filas.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
            if (filas[j]) elegirFila(filas[j].getAttribute('data-id'), true);
        } else if (e.key === 'Enter' && inicioSel) {
            navegar('liquidaciones/' + inicioSel);
        }
    });

    function dibujarDetalle(id, animar) {
        var cuerpo = $('ini-detalle-cuerpo'), t = trabajadorPorId(id);
        if (!t) { cuerpo.innerHTML = '<p class="detalle-vacio">Elige a un trabajador para ver el detalle.</p>'; return; }
        var reg = mesesDe(periodoSel)[id], est = L.estadoDe(reg), dias = L.diasBase(t, periodoSel), nombreMes = nombrePeriodo(periodoSel);
        var corresponde = !!reg || dias > 0, v = vencePlazo(t);
        var html = '<h2>' + esc(t.nombre) + '</h2><p class="detalle-meta">' + esc(t.cargo || 'Sin cargo registrado') + ' · <span class="mono">' + esc(Rut.formatear(t.rut)) + '</span></p>';
        html += '<dl class="detalle-dl">' +
            '<div><dt>Liquidación de ' + esc(nombreMes) + '</dt><dd>' + selloLiq(reg, est, corresponde ? 1 : 0) + '</dd></div>' +
            '<div><dt>Líquido a pagar</dt><dd class="mono">' + (reg && reg.calculo ? pesos(reg.calculo.liquido) : '—') + '</dd></div>' +
            (reg && reg.calculo && reg.calculo.conDesglose ? '<div><dt>Costo para la empresa</dt><dd class="mono">' + pesos(reg.calculo.costoEmpleador) + '</dd></div>' : '') +
            '<div><dt>Emitida</dt><dd class="mono">' + (reg && reg.emitida ? esc(fechaCortaAnio(reg.emitida)) : '—') + '</dd></div>' +
            '<div><dt>Contrato</dt><dd' + (v && v.clase ? ' class="' + v.clase + '"' : '') + '>' + esc(textoContrato(t)) + (v ? ', ' + esc(v.texto) : '') + '</dd></div>' +
            '<div><dt>Sueldo base</dt><dd class="mono">' + (t.sueldoBase ? pesos(t.sueldoBase) : '—') + '</dd></div>' +
            '<div><dt>Vacaciones</dt><dd>' + textoVacDetalle(t) + '</dd></div></dl>';
        var suyos = pendientesActuales.filter(function (p) { return p.accion && p.accion.tipo === 'trabajador' && p.accion.id === id; });
        if (suyos.length) {
            html += '<div class="detalle-avisos">' + suyos.map(function (p) {
                var clase = p.nivel === 'urgente' ? 'error' : p.nivel === 'aviso' ? 'aviso' : 'info';
                return '<div class="lq-aviso lq-aviso-' + clase + '"><span class="material-icons" aria-hidden="true">' + ICONO[p.nivel] + '</span><p>' + esc(mayuscula(p.titulo.replace(t.nombre + ': ', ''))) + '</p></div>';
            }).join('') + '</div>';
        }
        html += '<div class="detalle-acciones">';
        if (!corresponde) {
            html += '<p class="texto-ayuda">' + esc(t.fechaIngreso && t.fechaIngreso > periodoSel + '-31' ? 'No corresponde liquidación: ingresa el ' + fechaLarga(t.fechaIngreso) + '.' : 'No corresponde liquidación: su contrato terminó antes de este mes.') + '</p>';
        } else if (est === 'sin_datos') {
            html += '<a class="btn btn-primario" href="/app/liquidaciones/' + esc(id) + '" data-ruta="liquidaciones/' + esc(id) + '"><span class="material-icons" aria-hidden="true">playlist_add</span>Preparar su liquidación</a>';
        } else if (est === 'guardada') {
            html += '<a class="btn btn-primario" href="/app/liquidaciones/' + esc(id) + '" data-ruta="liquidaciones/' + esc(id) + '"><span class="material-icons" aria-hidden="true">edit_note</span>Revisar la liquidación</a>' +
                '<button type="button" class="btn" data-det="imprimir" data-id="' + esc(id) + '"><span class="material-icons" aria-hidden="true">print</span>Imprimir</button>' +
                '<button type="button" class="btn" data-det="marcar" data-id="' + esc(id) + '"><span class="material-icons" aria-hidden="true">task_alt</span>Marcar como emitida</button>';
        } else {
            html += '<button type="button" class="btn btn-primario" data-det="imprimir" data-id="' + esc(id) + '"><span class="material-icons" aria-hidden="true">print</span>Imprimir de nuevo</button>' +
                '<a class="btn" href="/app/liquidaciones/' + esc(id) + '" data-ruta="liquidaciones/' + esc(id) + '"><span class="material-icons" aria-hidden="true">visibility</span>Ver la liquidación</a>';
        }
        html += '</div><div class="detalle-enlaces">' +
            '<a class="btn-texto" href="/app/trabajadores/' + esc(id) + '" data-ruta="trabajadores/' + esc(id) + '">Ver su carpeta</a>' +
            '<a class="btn-texto" href="/app/documentos?t=' + encodeURIComponent(id) + '" data-ruta="documentos" data-query="t=' + esc(encodeURIComponent(id)) + '">Emitir un documento</a>' +
            (est === 'emitida' ? '<button type="button" class="btn-texto" data-det="desmarcar" data-id="' + esc(id) + '">Quitar la marca de emitida</button>' : '') + '</div>';
        if (!animar) { cuerpo.innerHTML = html; return; }
        cuerpo.classList.add('cambiando');
        window.setTimeout(function () { cuerpo.innerHTML = html; cuerpo.classList.remove('cambiando'); }, 90);
    }
    function textoVacDetalle(t) {
        if (!t.fechaIngreso) return '—';
        var r = resumenVac(t);
        if (r.actual) return 'De vacaciones hasta el ' + esc(fechaCorta(r.actual.hasta));
        return '<span class="mono' + (r.saldo < 0 ? ' vencido' : '') + '">' + r.saldo + '</span> de saldo' + (r.proximo ? ' · desde el ' + esc(fechaCorta(r.proximo.desde)) : '');
    }

    $('ini-detalle').addEventListener('click', function (e) {
        var b = e.target.closest('[data-det]');
        if (!b) return;
        var id = b.getAttribute('data-id'), accion = b.getAttribute('data-det');
        if (accion === 'imprimir') imprimirMeses([id], $('ini-estado'));
        else if (accion === 'marcar') marcarEmitidas([id], hoyIso(), $('ini-estado'));
        else if (accion === 'desmarcar') marcarEmitidas([id], '', $('ini-estado'));
    });
    $('ini-preparar').addEventListener('click', function () { prepararMes($('ini-estado')); });
    $('ini-imprimir').addEventListener('click', function () { imprimirMeses(activos().map(function (t) { return t.id; }), $('ini-estado')); });
    $('ini-marcar').addEventListener('click', function () { marcarEmitidas(ultimasImpresas.slice(), hoyIso(), $('ini-estado')); });

    // ---------- documentos ----------
    var docSel = { trabajadorId: null, tipo: null, datos: {}, intento: false, listo: false };
    var docModo = 'individual';

    function ufHoy() { try { return typeof CONSTANTS !== 'undefined' && CONSTANTS.UF > 30000 ? CONSTANTS.UF : 0; } catch (e) { return 0; } }

    function ctxDoc() {
        var t = trabajadorPorId(docSel.trabajadorId);
        if (!t || !estado || !estado.empresa) return null;
        var meses = {};
        PD.periodosPromedio(hoyIso()).forEach(function (p) { var m = mesesCache[p] && mesesCache[p][t.id]; if (m) meses[p] = m; });
        return { empresa: estado.empresa, t: t, hoy: hoyIso(), meses: meses, uf: ufHoy(), F: F, vac: vacDe(t.id), correoPrivacidad: (estado.datosLey21719 && estado.datosLey21719.correoPrivacidad) || '', saldoPrestamos: function (p) { return L.saldoPrestamos(t, p); } };
    }

    // /app/documentos?t=<trabajador>&d=<tipo>&modo=matriz: deja elegidos persona, documento o modo
    function rutaDocumentos() {
        var q = new URLSearchParams(window.location.search), t = q.get('t'), d = q.get('d'), modo = q.get('modo'), forzar = false;
        if (modo === 'matriz' || modo === 'individual') docModo = modo;
        if (d === 'comprobante_feriado' && t && q.get('inicio')) {
            docPrefill = { t: t, tipo: d, valores: { fechaInicio: q.get('inicio'), diasHabiles: String(+q.get('dias') || ''), saldoAntes: String(+q.get('saldo') || 0) } };
            forzar = true;
        }
        if (t && trabajadorPorId(t) && t !== docSel.trabajadorId) { docSel.trabajadorId = t; forzar = true; }
        if (d && PD.TIPOS.some(function (x) { return x.id === d; }) && d !== docSel.tipo) { docSel.tipo = d; forzar = true; }
        dibujarDocumentos(forzar);
    }

    function dibujarDocumentos(forzar) {
        if (!estado) return;
        Array.prototype.forEach.call(document.querySelectorAll('[data-doc-modo]'), function (b) {
            var act = b.getAttribute('data-doc-modo') === docModo;
            b.classList.toggle('activo', act);
            b.setAttribute('aria-selected', act ? 'true' : 'false');
        });
        var indWrap = $('doc-modo-individual'), matWrap = $('doc-modo-matriz');
        if (indWrap) indWrap.hidden = docModo !== 'individual';
        if (matWrap) matWrap.hidden = docModo !== 'matriz';

        dibujarMatrizDocs();

        if (docModo === 'matriz') return;
        var lista = estado.trabajadores || [], hay = lista.length > 0 && !!estado.empresa;
        $('pm-doc-vacio-panel').hidden = hay;
        $('pm-doc-vacio').textContent = !estado.empresa ? 'Primero guarda los datos de la empresa y agrega a un trabajador.' : 'Agrega primero a un trabajador para preparar sus documentos.';
        $('doc-editor').hidden = !hay;
        if (!hay) return;
        var selT = $('pm-doc-trab'), selD = $('pm-doc-tipo');
        selT.innerHTML = lista.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.nombre) + (t.activo ? '' : ' (inactivo)') + '</option>'; }).join('');
        if (!selD.options.length) selD.innerHTML = PD.GRUPOS.map(function (g) {
            return '<optgroup label="' + esc(g[1]) + '">' + PD.TIPOS.filter(function (t) { return t.grupo === g[0]; }).map(function (t) { return '<option value="' + t.id + '">' + esc(t.titulo) + '</option>'; }).join('') + '</optgroup>';
        }).join('');
        var cambio = forzar || !trabajadorPorId(docSel.trabajadorId) || !docSel.tipo;
        if (!trabajadorPorId(docSel.trabajadorId)) docSel.trabajadorId = lista[0].id;
        if (!docSel.tipo) docSel.tipo = PD.TIPOS[0].id;
        selT.value = docSel.trabajadorId;
        selD.value = docSel.tipo;
        notaMarcaDoc();
        if (cambio) abrirDoc(); else vistaDoc();
        dibujarHistorialDocs();
        // Si se cargaron los documentos emitidos después, los avisos del contrato se actualizan
        dibujarPendientes();
    }

    function dibujarMatrizDocs() {
        var cont = $('doc-matriz-panel');
        var chip = $('doc-chip-matriz');
        if (!cont || !window.CLPymeCumplimiento) return;
        if (!estado || !estado.empresa) {
            cont.innerHTML = '<div class="panel"><div class="panel-cuerpo"><p class="vacio">Primero guarda los datos de la empresa y agrega trabajadores.</p></div></div>';
            if (chip) chip.hidden = true;
            return;
        }
        var res = window.CLPymeCumplimiento.resumenMatrizDocumentos(estado, estado.datosLey21719 || {});
        if (chip) {
            if (res.pendientesFirmaTotal > 0) { chip.textContent = String(res.pendientesFirmaTotal); chip.className = 'app-nav-chip'; chip.hidden = false; }
            else chip.hidden = true;
        }
        function badgeCell(ok, lblOk, lblNo, tId, tipoDoc) {
            var q = 't=' + encodeURIComponent(tId) + '&d=' + encodeURIComponent(tipoDoc);
            return ok
                ? '<span class="sello sello-emitida">' + esc(lblOk) + '</span>'
                : '<a class="sello sello-preparada" style="text-decoration:none" href="/app/documentos?' + esc(q) + '" data-ruta="documentos" data-query="' + esc(q) + '">' + esc(lblNo) + '</a>';
        }
        var filasHtml = res.filas.map(function (f) {
            var t = f.trabajador;
            var estadoFirma = f.pendientesFirma.length
                ? '<span class="sello sello-preparada">' + f.pendientesFirma.length + ' por firmar</span>'
                : (f.firmados.length ? '<span class="sello sello-emitida">' + f.firmados.length + ' firmado(s)</span>' : '<span class="sello sello-guardada">Sin envíos</span>');
            var acc = '<button type="button" class="btn btn-chico" data-matriz-enviar="' + esc(t.id) + '">Enviar a Portal</button>' +
                (f.docsFirma.length ? ' <button type="button" class="btn-texto" data-matriz-traza="' + esc(t.id) + '">Traza SHA-256</button>' : '');
            return {
                html: '<tr><td><strong>' + esc(t.nombre) + '</strong><br><span class="mono" style="font-size:12px;color:var(--muted)">' + esc(t.rut) + (t.correoPersonal ? ' · ' + esc(t.correoPersonal) : ' · sin email personal') + '</span></td>' +
                    '<td>' + badgeCell(f.okContrato, 'Mi DT OK', 'Pendiente', t.id, 'contrato') + '</td>' +
                    '<td>' + badgeCell(f.okKarin, 'Entregado', 'Falta', t.id, 'constancia_rihs_irl') + '</td>' +
                    '<td>' + badgeCell(f.okIrl, 'IRL OK', 'Falta IRL', t.id, 'constancia_rihs_irl') + '</td>' +
                    '<td>' + badgeCell(f.okDatos, 'Anexo OK', 'Falta Anexo', t.id, 'anexo_datos') + '</td>' +
                    '<td>' + badgeCell(f.okFirma, 'Consintió', 'Sin consent.', t.id, 'consentimiento_firma') + '<br><span style="display:inline-block;margin-top:4px">' + estadoFirma + '</span></td>' +
                    '<td class="mono"><strong>' + f.pct + '%</strong></td>' +
                    '<td class="celda-acciones"><div class="acciones-pila">' + acc + '</div></td></tr>',
                card: '<div class="fin-card-item"><div class="fin-card-top"><strong>' + esc(t.nombre) + '</strong><span class="mono"><strong>' + f.pct + '%</strong></span></div>' +
                    '<p class="texto-ayuda" style="margin:4px 0">' + esc(t.rut) + (t.correoPersonal ? ' · ' + esc(t.correoPersonal) : ' · sin correo personal') + '</p>' +
                    '<div style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0">' +
                    badgeCell(f.okContrato, 'Contrato/Mi DT', 'Mi DT pend.', t.id, 'contrato') +
                    badgeCell(f.okKarin, 'Karin OK', 'Falta Karin', t.id, 'constancia_rihs_irl') +
                    badgeCell(f.okIrl, 'IRL OK', 'Falta IRL', t.id, 'constancia_rihs_irl') +
                    badgeCell(f.okDatos, 'Datos OK', 'Falta Datos', t.id, 'anexo_datos') +
                    estadoFirma +
                    '</div><div class="acciones-pila">' + acc + '</div></div>'
            };
        });

        cont.innerHTML = '<dl class="cifras cifras-4" style="margin-bottom:16px">' +
            '<div><dt>Nómina activa</dt><dd class="mono">' + res.totalTrabajadores + '</dd><span class="texto-ayuda">Cruce documental automático</span></div>' +
            '<div><dt>Con correo y consentimiento</dt><dd class="mono">' + res.conConsentimiento + ' / ' + res.totalTrabajadores + '</dd><span class="texto-ayuda">Requisito Dictamen 789/15 DT</span></div>' +
            '<div><dt>Pendientes en Mi Portal</dt><dd class="mono">' + res.pendientesFirmaTotal + '</dd><span class="texto-ayuda">Listos para firma simple en 1 paso</span></div>' +
            '<div><dt>Firmados con SHA-256</dt><dd class="mono">' + res.firmadosTotal + '</dd><span class="texto-ayuda">Respaldos electrónicos trazables</span></div>' +
            '</dl>' +
            '<div class="panel"><div class="panel-head"><div><h2>Matriz documental por trabajador</h2><p class="texto-ayuda">Haz clic en cualquier estado pendiente para preparar el documento o envíalos en lote a Mi Portal.</p></div>' +
            '<div class="v-acciones"><button type="button" class="btn btn-chico btn-primario" id="doc-lote-enviar"><span class="material-icons" aria-hidden="true">send</span>Enviar faltantes a Mi Portal</button>' +
            '<button type="button" class="btn btn-chico" id="doc-lote-imprimir"><span class="material-icons" aria-hidden="true">print</span>Imprimir lote IRL/Karin</button>' +
            '<button type="button" class="btn btn-chico" id="doc-lote-csv"><span class="material-icons" aria-hidden="true">download</span>CSV matriz</button></div></div>' +
            '<p id="doc-matriz-estado" class="lq-estado" role="status" style="padding:0 18px"></p>' +
            (filasHtml.length
                ? '<div class="tabla-wrap tabla-financiera-escritorio"><table class="tabla"><caption class="sr-only">Matriz de documentos por trabajador</caption><thead><tr><th scope="col">Trabajador</th><th scope="col">Contrato / Mi DT</th><th scope="col">Ley Karin</th><th scope="col">IRL (ex ODI)</th><th scope="col">Datos 21.719</th><th scope="col">Firma simple</th><th scope="col">%</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead><tbody>' + filasHtml.map(function (x) { return x.html; }).join('') + '</tbody></table></div><div class="panel-cuerpo fin-cards-lista">' + filasHtml.map(function (x) { return x.card; }).join('') + '</div>'
                : '<div class="panel-cuerpo"><p class="vacio">Agrega trabajadores activos para armar la matriz documental por lote.</p></div>') +
            '</div>';
    }

    function enviarDocumentosPortalPara(trabIds) {
        if (!estado || !estado.empresa || !window.CLPymeCumplimiento) return;
        var Comp = window.CLPymeCumplimiento;
        var dl = Object.assign({ correoPrivacidad: '', responsableDatos: '', checklist: { protocoloBrechas: false, ratRevisado: false }, encargados: [], solicitudesArcop: [], brechas: [], rat: [], documentosFirma: [] }, estado.datosLey21719 || {});
        var lista = Array.isArray(dl.documentosFirma) ? dl.documentosFirma.slice() : [];
        var hoy = hoyIso(), ahoraIso = new Date().toISOString();
        var promesas = [];

        trabIds.forEach(function (tid) {
            var t = trabajadorPorId(tid);
            if (!t || t.activo === false) return;
            var yaPend = function (tipo) {
                return lista.some(function (x) { return x.trabajadorId === tid && x.tipo === tipo && x.estado !== 'anulado'; });
            };
            var candidatos = [];
            if (!t.consentimientoElectronico && !yaPend('consentimiento_firma')) {
                candidatos.push({
                    tipo: 'consentimiento_firma',
                    titulo: 'Consentimiento de documentación electrónica (Dictamen 789/15 DT)',
                    resumenContenido: 'Autorización de recepción y firma electrónica simple al correo personal ' + (t.correoPersonal || '(completar correo personal al firmar)') + '. Excluye finiquitos y cartas de despido.'
                });
            }
            if ((!t.irlEntrega || !t.karinEntrega) && !yaPend('constancia_rihs_irl')) {
                candidatos.push({
                    tipo: 'constancia_rihs_irl',
                    titulo: 'Constancia de entrega RIHS (DS 44), IRL y Protocolo Ley Karin',
                    resumenContenido: 'Recepción íntegra del Reglamento Interno DS 44/2024, Información de Riesgos Laborales (IRL) y Protocolo de Prevención Ley Karin (art. 211-A CT).'
                });
            }
            if (!t.anexoDatosEntrega && !yaPend('anexo_datos')) {
                candidatos.push({
                    tipo: 'anexo_datos',
                    titulo: 'Anexo de protección de datos personales (Ley N° 21.719)',
                    resumenContenido: 'Deber de información y resguardo de datos laborales y sensibles (art. 154 ter CT y Ley 21.719). Canal de privacidad: ' + (dl.correoPrivacidad || 'definido por la empresa') + '.'
                });
            }
            candidatos.forEach(function (cand) {
                var baseHash = [estado.empresa.rut || '', t.rut || '', cand.tipo, hoy, cand.resumenContenido].join('|');
                promesas.push(Comp.hashTextoSha256(baseHash).then(function (h) {
                    lista.push({
                        trabajadorId: tid,
                        tipo: cand.tipo,
                        titulo: cand.titulo,
                        fechaEmision: hoy,
                        correoEnvio: t.correoPersonal || '',
                        estado: 'pendiente_firma',
                        enviadoAt: ahoraIso,
                        firmadoAt: '',
                        rutUlt4: '',
                        hashSha256: h,
                        consentido: false,
                        resumenContenido: cand.resumenContenido
                    });
                }));
            });
        });

        if (!promesas.length) {
            mensaje($('doc-matriz-estado'), '', 'Todos los documentos elegibles de estos trabajadores ya están firmados o pendientes en Mi Portal.');
            return;
        }
        Promise.all(promesas).then(function () {
            dl.documentosFirma = lista.slice(-300);
            return api('datos-personales', { metodo: 'PUT', cuerpo: { datosLey21719: dl } });
        }).then(function (r) {
            if (!r.ok) {
                mensaje($('doc-matriz-estado'), 'error', (r.datos && r.datos.error) || 'No pudimos enviar documentos a Mi Portal.');
                return;
            }
            estado.datosLey21719 = r.datos.datosLey21719;
            dibujarMatrizDocs();
            if (equipoUI) equipoUI.dibujarMiPortal();
            mensaje($('doc-matriz-estado'), 'ok', 'Enviados ' + promesas.length + ' documento(s) a Mi Portal del Colaborador para firma simple en 1 paso.');
        });
    }

    function imprimirConstanciasFaltantes() {
        if (!estado || !estado.empresa) return;
        var activos = (estado.trabajadores || []).filter(function (t) { return t.activo !== false && (!t.irlEntrega || !t.karinEntrega); });
        if (!activos.length) {
            mensaje($('doc-matriz-estado'), '', 'Todos tus trabajadores activos ya tienen registrada su constancia IRL y Ley Karin.');
            return;
        }
        var hojas = [];
        var hoy = hoyIso(), pagada = docPagado('constancia_rihs_irl');
        activos.forEach(function (t) {
            var c = { empresa: estado.empresa, t: t, hoy: hoy, meses: {}, uf: ufHoy(), F: F, vac: vacDe(t.id), correoPrivacidad: (estado.datosLey21719 && estado.datosLey21719.correoPrivacidad) || '', saldoPrestamos: function () { return 0; } };
            var d = PD.valoresIniciales('constancia_rihs_irl', c);
            hojas.push(PD.generar('constancia_rihs_irl', c, d, { pagada: pagada }).html);
        });
        imprimirHojas(hojas, 'Constancias RIHS IRL Ley Karin (' + activos.length + ')');
    }

    function exportarMatrizCsv() {
        if (!estado || !estado.empresa || !window.CLPymeCumplimiento) return;
        var res = window.CLPymeCumplimiento.resumenMatrizDocumentos(estado, estado.datosLey21719 || {});
        var q = function (s) { return '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"'; };
        var lineas = [['Trabajador', 'RUT', 'Correo Personal', 'Mi DT', 'Ley Karin', 'IRL (ex ODI)', 'Anexo Datos 21.719', 'Consentimiento Firma', 'Pendientes Portal', 'Firmados SHA-256', 'Avance %'].map(q).join(';')];
        res.filas.forEach(function (f) {
            var t = f.trabajador;
            lineas.push([
                t.nombre, t.rut, t.correoPersonal || '', f.okContrato ? 'OK' : 'Pendiente',
                t.karinEntrega || 'Pendiente', t.irlEntrega || 'Pendiente', t.anexoDatosEntrega || 'Pendiente',
                f.okFirma ? 'Si' : 'No', f.pendientesFirma.length, f.firmados.length, f.pct + '%'
            ].map(q).join(';'));
        });
        var blob = new Blob(['\ufeff' + lineas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'matriz-documental-' + (estado.empresa.rut || 'empresa') + '.csv';
        document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    }

    function abrirTrazaModal(trabId) {
        var t = trabajadorPorId(trabId), dlg = $('doc-dialogo-traza'), body = $('doc-traza-cuerpo');
        if (!t || !dlg || !body) return;
        var docs = ((estado.datosLey21719 && estado.datosLey21719.documentosFirma) || []).filter(function (x) { return x.trabajadorId === trabId; });
        body.innerHTML = '<p style="margin-bottom:10px"><strong>' + esc(t.nombre) + '</strong> · <span class="mono">' + esc(t.rut) + '</span></p>' +
            (docs.length ? docs.map(function (d) {
                var estCls = d.estado === 'firmado' ? 'sello-emitida' : 'sello-preparada';
                var estTxt = d.estado === 'firmado' ? 'Firmado (Ley 19.799)' : 'Pendiente de firma en Portal';
                return '<div class="panel" style="margin-bottom:10px"><div class="panel-cuerpo" style="font-size:13px">' +
                    '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px"><strong>' + esc(d.titulo) + '</strong><span class="sello ' + estCls + '">' + estTxt + '</span></div>' +
                    '<p class="texto-ayuda" style="margin:2px 0">Emisión: <span class="mono">' + esc(d.fechaEmision) + '</span> · Correo destino: <span class="mono">' + esc(d.correoEnvio || 'Por confirmar') + '</span></p>' +
                    (d.firmadoAt ? '<p class="texto-ayuda" style="margin:2px 0">Firmado: <span class="mono">' + esc(d.firmadoAt) + '</span> · RUT últ.4: <span class="mono">' + esc(d.rutUlt4) + '</span> · Consentimiento: ' + (d.consentido ? 'Sí' : 'No') + '</p>' : '') +
                    '<p class="texto-ayuda" style="margin:4px 0 0;word-break:break-all">SHA-256: <span class="mono">' + esc(d.hashSha256 || '-') + '</span></p>' +
                    '</div></div>';
            }).join('') : '<p class="vacio">Sin registros de firma electrónica simple aún.</p>');
        if (typeof dlg.showModal === 'function' && !dlg.open) dlg.showModal();
        else dlg.setAttribute('open', '');
    }

    document.addEventListener('click', function (e) {
        var btnModo = e.target.closest('[data-doc-modo]');
        if (btnModo) {
            docModo = btnModo.getAttribute('data-doc-modo');
            dibujarDocumentos(false);
            return;
        }
        if (e.target.closest('#doc-lote-enviar')) {
            enviarDocumentosPortalPara((estado && estado.trabajadores || []).filter(function (x) { return x.activo !== false; }).map(function (x) { return x.id; }));
            return;
        }
        var btnInd = e.target.closest('[data-matriz-enviar]');
        if (btnInd) { enviarDocumentosPortalPara([btnInd.getAttribute('data-matriz-enviar')]); return; }
        var btnTr = e.target.closest('[data-matriz-traza]');
        if (btnTr) { abrirTrazaModal(btnTr.getAttribute('data-matriz-traza')); return; }
        if (e.target.closest('#doc-lote-imprimir')) { imprimirConstanciasFaltantes(); return; }
        if (e.target.closest('#doc-lote-csv')) { exportarMatrizCsv(); return; }
        if (e.target.closest('#doc-traza-cerrar') || e.target.closest('#doc-traza-ok')) {
            var dlg = $('doc-dialogo-traza');
            if (dlg) { if (typeof dlg.close === 'function' && dlg.open) dlg.close(); else dlg.removeAttribute('open'); }
        }
    });

    // El finiquito sale sin marca solo con el Pase de 12 meses (igual que el generador de finiquitos); el contrato según la cobertura del pase; los demás, con cualquier pase
    function docPagado(tipo) { return tipo === 'finiquito' || tipo === 'contrato' ? cubiertoPorPase(tipo) : tienePase(); }
    function notaMarcaDoc() {
        var tipo = docSel.tipo, texto;
        var w = $('pm-doc-word');
        if (w) { w.disabled = !docPagado(tipo); w.title = docPagado(tipo) ? '' : 'Disponible con el Pase Pyme' + (tipo === 'finiquito' ? ' de 12 meses' : ''); }
        if (docPagado(tipo)) texto = (enPiloto() ? 'Con el piloto gratuito ' : 'Con tu pase vigente ') + (tipo === 'finiquito' ? 'el finiquito sale' : 'los documentos salen') + ' sin marca de agua y puedes descargarlos en Word para editarlos. Revisa cada documento antes de entregarlo.';
        else if (tipo === 'finiquito') texto = 'El finiquito lleva la marca «Vista previa» salvo con el Pase Pyme de 12 meses. ' + textoPaseVenta() + ' Revisa el documento antes de firmarlo.';
        else texto = 'Sin Pase Pyme los documentos llevan la marca «Vista previa». ' + textoPaseVenta() + ' Revisa cada documento antes de entregarlo.';
        $('pm-doc-nota-marca').textContent = texto;
    }

    var NOMBRES_DOC = { anexo_42h: 'Anexo de 42 horas', liquidacion: 'Liquidación de sueldo' };
    function nombreDoc(tipo) { var x = PD.TIPOS.filter(function (d) { return d.id === tipo; })[0]; return x ? x.titulo : (NOMBRES_DOC[tipo] || tipo); }
    function filaHistorial(d, conNombre) {
        var t = trabajadorPorId(d.trabajadorId), puede = t && PD.TIPOS.some(function (x) { return x.id === d.tipo; });
        var q = 't=' + encodeURIComponent(d.trabajadorId) + '&d=' + encodeURIComponent(d.tipo);
        return '<tr><td class="fecha">' + esc(fechaCortaAnio(isoChile(d.emitido))) + '</td>' + (conNombre ? '<td>' + esc(t ? t.nombre : 'Trabajador eliminado') + '</td>' : '') + '<td>' + esc(nombreDoc(d.tipo)) + '</td>' +
            '<td style="text-align:right">' + (puede ? '<a class="btn-texto" href="/app/documentos?' + esc(q) + '" data-ruta="documentos" data-query="' + esc(q) + '">Preparar de nuevo</a>' : '') + '</td></tr>';
    }
    function dibujarHistorialDocs() {
        var lista = docsCache.slice().reverse().slice(0, 60);
        $('doc-hist-filas').innerHTML = lista.length ? lista.map(function (d) { return filaHistorial(d, true); }).join('') : '<tr><td colspan="4" class="vacio">Todavía no emites documentos desde el asistente.</td></tr>';
    }

    function datosEjemploDoc(tipo, c, d) {
        if (!c || !c.t) return;
        var t = c.t, hoy = hoyIso();
        if (tipo === 'contrato' && !d.funciones) {
            var porCargo = {
                'Panadera': 'Elaborar pan, masas y productos de pastelería según las recetas y estándares de la empresa.\nControlar tiempos de horneado, temperaturas y merma diaria de insumos.\nMantener la limpieza e higiene de mesones, hornos y área de producción.',
                'Vendedor': 'Atender al público en mesón y orientar sobre productos y precios.\nOperar caja, emitir boletas y mantener la reposición ordenada de vitrinas.\nApoyar en el inventario diario y orden del local.',
                'Encargada de local': 'Coordinar los turnos de apertura y cierre del local y supervisar la atención a clientes.\nRealizar el arqueo diario de caja, control de stock y pedidos a proveedores.\nVelar por el cumplimiento de normas sanitarias y de seguridad en tienda.'
            };
            d.funciones = porCargo[t.cargo] || ('Cumplir las labores propias del cargo de ' + (t.cargo || 'trabajador') + '.\nResguardar las herramientas y materiales asignados por la empresa.');
        } else if (tipo === 'anexo_contrato') {
            if (d.materia === 'sueldo' && !d.nuevoSueldo && t.sueldoBase > 0) d.nuevoSueldo = Math.round(t.sueldoBase * 1.1 / 1000) * 1000;
            else if (d.materia === 'prorroga' && !d.nuevoTermino) d.nuevoTermino = sumarDiasIso(t.fechaTerminoPlazo || hoy, 90);
        } else if (tipo === 'pacto_horas_extra' && !d.motivo) {
            d.motivo = 'Aumento temporal de pedidos y producción por temporada alta en la panadería.';
        } else if (tipo === 'comprobante_feriado' && !d.fechaInicio) {
            var inicioF = sumarDiasIso(hoy, 7);
            try { if (F && F.siguienteDiaHabil) inicioF = F.siguienteDiaHabil(inicioF); } catch (e) {}
            var saldoNum = Math.floor(Number(d.saldoAntes || 0));
            if (saldoNum >= 1) {
                d.fechaInicio = inicioF;
                d.diasHabiles = String(Math.min(5, saldoNum));
            }
        } else if (tipo === 'amonestacion' && !d.hechos) {
            d.fechaHechos = sumarDiasIso(hoy, -2);
            d.obligacion = 'cumplir el horario de ingreso pactado en el contrato';
            d.hechos = 'El trabajador ingresó con 45 minutos de atraso respecto del inicio de su turno sin dar aviso previo a su jefatura.';
        } else if (tipo === 'carta_159_4' && t.contrato === 'plazo_fijo') {
            d.cotizaciones = true;
        } else if (tipo === 'carta_161' && !d.fechaTermino) {
            d.fechaTermino = hoy;
            d.hechos = 'Reestructuración operativa del local de Temuco ante una baja sostenida de las ventas de mostrador en los últimos tres meses.';
            d.sinFuero = true;
            d.cotizaciones = true;
            var enLic = (t.ausencias || []).some(function (a) { return a.tipo === 'licencia' && a.desde <= hoy && a.hasta >= hoy; });
            d.sinLicencia = !enLic;
        } else if (tipo === 'finiquito' && !d.fechaTermino) {
            d.fechaTermino = t.fechaTerminoPlazo || hoy;
            d.cotizaciones = true;
        }
    }

    // Cambia de persona o de documento: carga lo que haga falta y propone los valores iniciales
    function abrirDoc() {
        var tipo = docSel.tipo, id = docSel.trabajadorId;
        docSel.intento = false;
        $('pm-doc-post').hidden = true;
        $('pm-doc-post').innerHTML = '';
        var info = PD.TIPOS.filter(function (x) { return x.id === tipo; })[0];
        $('pm-doc-descripcion').textContent = info ? info.descripcion : '';
        notaMarcaDoc();
        var faltan = (tipo === 'cert_remuneraciones' || tipo === 'carta_161' || tipo === 'finiquito') ? PD.periodosPromedio(hoyIso()).filter(function (p) { return !mesesCache[p]; }) : [];
        Promise.all(faltan.map(cargarMeses)).then(function () {
            if (!estado || docSel.tipo !== tipo || docSel.trabajadorId !== id) return;
            var c = ctxDoc();
            if (!c) return;
            docSel.datos = PD.valoresIniciales(tipo, c);
            if (docPrefill && docPrefill.tipo === tipo && docPrefill.t === id) Object.assign(docSel.datos, docPrefill.valores);
            else if (tipo === 'comprobante_feriado' && c.t.fechaIngreso && !docSel.datos.saldoAntes) docSel.datos.saldoAntes = String(Math.max(0, resumenVac(c.t).saldo));
            if (ejemplo && (!docPrefill || docPrefill.t !== id)) datosEjemploDoc(tipo, c, docSel.datos);
            docPrefill = null;
            dibujarFormDoc();
            vistaDoc();
        });
    }

    function dibujarFormDoc() {
        var form = $('pm-doc-form'), campos = PD.campos(docSel.tipo);
        form.hidden = false;
        form.innerHTML = campos.map(function (c) {
            return campoDocHtml(c);
        }).join('');
        visibilidadDoc();
    }
    // Muestra solo los campos que corresponden a la ficha y a lo elegido (por ejemplo, el nuevo sueldo en un anexo de sueldo)
    function visibilidadDoc() {
        var c = ctxDoc();
        if (!c) return;
        PD.campos(docSel.tipo).forEach(function (campo) {
            var el = $('pm-doc-form').querySelector('[data-campo-doc="' + campo.k + '"]');
            if (el) el.hidden = !PD.campoVisible(campo, c, docSel.datos);
        });
    }
    function campoDocHtml(c) {
        {
            var id = 'pm-d-' + c.k, v = docSel.datos[c.k], ayuda = c.ayuda ? '<p class="lq-help">' + esc(c.ayuda) + '</p>' : '', err = '<p class="pm-error" data-derror="' + c.k + '" hidden></p>';
            var opc = c.req || c.tipo === 'check' ? '' : ' <span class="lq-opt">(opcional)</span>';
            if (c.tipo === 'check') return '<div class="lq-field pm-check lq-span2" data-campo-doc="' + c.k + '"><label><input type="checkbox" id="' + id + '" data-dk="' + c.k + '"' + (v === true ? ' checked' : '') + '> <span>' + esc(c.etiqueta) + '</span></label>' + ayuda + err + '</div>';
            var ctrl;
            if (c.tipo === 'select') ctrl = '<select id="' + id + '" data-dk="' + c.k + '">' + c.opciones.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (v === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
            else if (c.tipo === 'textarea') ctrl = '<textarea id="' + id + '" data-dk="' + c.k + '" rows="5" maxlength="' + c.max + '">' + esc(v) + '</textarea>';
            else if (c.tipo === 'fecha') ctrl = '<input id="' + id + '" data-dk="' + c.k + '" type="date" value="' + esc(v) + '">';
            else if (c.tipo === 'pesos') ctrl = '<input id="' + id + '" data-dk="' + c.k + '" data-tipo="pesos" type="text" inputmode="numeric" value="' + (v > 0 ? esc(pesos(v)) : '') + '" placeholder="$0">';
            else if (c.tipo === 'numero') ctrl = '<input id="' + id + '" data-dk="' + c.k + '" data-tipo="num" type="text" inputmode="numeric" maxlength="3" value="' + esc(v) + '">';
            else if (c.tipo === 'decimal') ctrl = '<input id="' + id + '" data-dk="' + c.k + '" type="text" inputmode="decimal" maxlength="6" value="' + esc(v) + '" placeholder="Cálculo del asistente">';
            else ctrl = '<input id="' + id + '" data-dk="' + c.k + '" type="text" maxlength="' + (c.max || 100) + '" value="' + esc(v) + '">';
            var ancho = c.tipo === 'textarea' ? ' lq-span2' : '';
            return '<div class="lq-field' + ancho + '" data-campo-doc="' + c.k + '"><label for="' + id + '">' + esc(c.etiqueta) + opc + '</label>' + ctrl + ayuda + err + '</div>';
        }
    }

    function valorCampoDoc(el) {
        if (el.type === 'checkbox') return el.checked;
        var tipo = el.getAttribute('data-tipo'), v = el.value;
        if (tipo === 'pesos') return parseInt(v.replace(/\D/g, ''), 10) || 0;
        if (tipo === 'num') return v.replace(/\D/g, '');
        return v;
    }
    var horarioAnexo = '';   // última distribución propuesta en el anexo de jornada (se reemplaza mientras nadie la edite)
    $('pm-doc-form').addEventListener('input', function (e) {
        if (!e.target.hasAttribute('data-dk')) return;
        var k = e.target.getAttribute('data-dk');
        docSel.datos[k] = valorCampoDoc(e.target);
        if (docSel.tipo === 'anexo_contrato' && k === 'nuevaJornada' && +docSel.datos.nuevaJornada > 0) {
            var t = trabajadorPorId(docSel.trabajadorId), h = $('pm-d-nuevoHorario');
            if (t && h && (!docSel.datos.nuevoHorario || docSel.datos.nuevoHorario === horarioAnexo)) {
                horarioAnexo = PD.horarioPropuesto({ jornadaHoras: +docSel.datos.nuevaJornada, distribucion: t.distribucion });
                docSel.datos.nuevoHorario = horarioAnexo;
                h.value = horarioAnexo;
            }
        }
        vistaDoc();
    });
    $('pm-doc-form').addEventListener('change', function (e) {
        var el = e.target;
        if (!el.hasAttribute('data-dk')) return;
        docSel.datos[el.getAttribute('data-dk')] = valorCampoDoc(el);
        if (el.getAttribute('data-tipo') === 'pesos') el.value = docSel.datos[el.getAttribute('data-dk')] > 0 ? pesos(docSel.datos[el.getAttribute('data-dk')]) : '';
        if (el.tagName === 'SELECT') visibilidadDoc();
        vistaDoc();
    });
    $('pm-doc-form').addEventListener('submit', function (e) { e.preventDefault(); });

    function vistaDoc() {
        var c = ctxDoc();
        if (!c || !docSel.tipo) return;
        var v = PD.validar(docSel.tipo, c, docSel.datos);
        docSel.listo = v.puedeEmitir;
        // Los errores de campos vacíos solo se muestran después de intentar imprimir; los demás, apenas hay un valor
        Array.prototype.forEach.call($('pm-doc-form').querySelectorAll('[data-derror]'), function (p) {
            var k = p.getAttribute('data-derror'), msg = v.errores[k], valor = docSel.datos[k];
            var ver = !!msg && (docSel.intento || (valor !== '' && valor !== undefined && valor !== false && valor !== 0));
            p.textContent = ver ? msg : '';
            p.hidden = !ver;
            var campo = $('pm-d-' + k);
            if (campo) { if (ver) campo.setAttribute('aria-invalid', 'true'); else campo.removeAttribute('aria-invalid'); }
        });
        var html = '';
        function aviso(nivel, icono, texto, extra) { html += '<div class="lq-aviso lq-aviso-' + nivel + '"><span class="material-icons" aria-hidden="true">' + icono + '</span><p>' + esc(texto) + (extra || '') + '</p></div>'; }
        if (v.faltaFicha.length) {
            var conT = v.faltaFicha.filter(function (x) { return x.de === 't'; }), conE = v.faltaFicha.filter(function (x) { return x.de === 'e'; });
            var texto = 'Falta en la ficha: ' + v.faltaFicha.map(function (x) { return x.etiqueta; }).join(', ') + '. ';
            var botones = (conT.length ? ' <button type="button" class="lq-link" data-doc-ficha="t">Completar la ficha del trabajador</button>' : '') + (conE.length ? ' <button type="button" class="lq-link" data-doc-ficha="e">Completar la empresa</button>' : '');
            aviso('aviso', 'edit_note', texto, botones);
        }
        v.bloqueos.forEach(function (t) { aviso('error', 'error', t); });
        v.avisos.forEach(function (a) { aviso(a.nivel, a.nivel === 'aviso' ? 'warning' : 'info', a.texto); });
        $('pm-doc-avisos').innerHTML = html;

        var marco = $('pm-doc-marco'), doc = $('pm-doc-doc'), pend = $('pm-doc-pendiente'), pendCuerpo = $('pm-doc-pendiente-cuerpo');
        $('pm-doc-acciones').hidden = false;
        if (v.puedeEmitir) {
            if (pend) pend.hidden = true;
            var pagada = docPagado(docSel.tipo);
            try {
                doc.innerHTML = PD.generar(docSel.tipo, c, docSel.datos, { pagada: pagada }).html;
                doc.classList.toggle('lqd-pagada', pagada);
                marco.hidden = false;
            } catch (err) { marco.hidden = true; mensaje($('pm-doc-estado'), 'error', 'No pudimos armar el documento: ' + err.message); return; }
            mensaje($('pm-doc-estado'), '', '');
        } else {
            marco.hidden = true;
            doc.innerHTML = '';
            if (pend && pendCuerpo) {
                var items = [];
                v.faltaFicha.forEach(function (x) {
                    var ruta = x.de === 'e' ? 'empresa' : 'trabajadores/' + docSel.trabajadorId;
                    items.push('<li>Falta en ' + (x.de === 'e' ? 'la empresa' : 'la ficha') + ': <strong>' + esc(x.etiqueta) + '</strong> <button type="button" class="lq-link" data-doc-ir="' + esc(ruta) + '">Completar</button></li>');
                });
                v.bloqueos.forEach(function (t) { items.push('<li>' + esc(t) + '</li>'); });
                Object.keys(v.errores).forEach(function (k) {
                    var elCampo = $('pm-d-' + k);
                    var lbl = elCampo && $('pm-doc-form').querySelector('label[for="pm-d-' + k + '"]');
                    var nombreCampo = lbl ? lbl.textContent.replace(/\s*\(opcional\)\s*/g, '').trim() : k;
                    if (!lbl && elCampo) {
                        var spanTxt = elCampo.closest('.lq-field') && elCampo.closest('.lq-field').querySelector('span');
                        if (spanTxt) nombreCampo = spanTxt.textContent.trim();
                    }
                    items.push('<li><strong>' + esc(nombreCampo) + ':</strong> ' + esc(v.errores[k]) + (elCampo ? ' <button type="button" class="lq-link" data-doc-foco="pm-d-' + esc(k) + '">Ir al campo</button>' : '') + '</li>');
                });
                pendCuerpo.innerHTML = '<h2>Vista previa en espera de datos</h2><p class="doc-pendiente-sub">Completa estos puntos para ver y emitir el documento:</p><ul class="doc-pendiente-lista">' + items.join('') + '</ul>';
                pend.hidden = false;
            }
            mensaje($('pm-doc-estado'), '', 'Completa los datos pendientes para ver el documento.');
        }
    }

    if ($('pm-doc-pendiente')) {
        $('pm-doc-pendiente').addEventListener('click', function (e) {
            var foco = e.target.closest('[data-doc-foco]');
            if (foco) {
                var inp = $(foco.getAttribute('data-doc-foco'));
                if (inp) { inp.scrollIntoView({ behavior: 'smooth', block: 'center' }); inp.focus(); }
                return;
            }
            var ir = e.target.closest('[data-doc-ir]');
            if (ir) navegar(ir.getAttribute('data-doc-ir'));
        });
    }

    $('pm-doc-avisos').addEventListener('click', function (e) {
        var b = e.target.closest('[data-doc-ficha]');
        if (!b) return;
        if (b.getAttribute('data-doc-ficha') === 'e') navegar('empresa');
        else navegar('trabajadores/' + docSel.trabajadorId);
    });
    $('pm-doc-trab').addEventListener('change', function (e) { docSel.trabajadorId = e.target.value; abrirDoc(); });
    $('pm-doc-tipo').addEventListener('change', function (e) { docSel.tipo = e.target.value; abrirDoc(); });

    $('pm-doc-imprimir').addEventListener('click', function () {
        var c = ctxDoc();
        if (!c) return;
        if (!docSel.listo) {
            docSel.intento = true;
            vistaDoc();
            var primero = $('pm-doc-form').querySelector('[aria-invalid="true"]');
            if (primero) primero.focus(); else $('pm-doc-avisos').scrollIntoView({ behavior: 'smooth', block: 'center' });
            mensaje($('pm-doc-estado'), 'error', 'Faltan datos para emitir el documento.');
            return;
        }
        var d;
        try { d = PD.generar(docSel.tipo, c, docSel.datos, { pagada: docPagado(docSel.tipo) }); } catch (err) { mensaje($('pm-doc-estado'), 'error', err.message); return; }
        imprimirHojas([d.html], d.titulo + ' ' + c.t.nombre);
        anotarEmision(c, 'Enviado a imprimir.');
    });

    // Anota la emisión (solo tipo y fecha) y, tras un anexo, ofrece pasar el cambio a la ficha
    function anotarEmision(c, inicio) {
        var id = docSel.trabajadorId, tipo = docSel.tipo, datos = Object.assign({}, docSel.datos);
        api('documento', { metodo: 'POST', query: { trabajador: id }, cuerpo: { tipo: tipo } }).then(function (r) {
            if (sinSesion(r)) return;
            if (r.ok) { docsCache.push({ trabajadorId: id, tipo: tipo, emitido: new Date().toISOString() }); dibujarHistorialDocs(); dibujarPendientes(); }
            mensaje($('pm-doc-estado'), r.ok ? 'ok' : 'error', r.ok ? inicio + ' Anotamos que lo emitiste (solo el tipo de documento y la fecha, nunca su texto).' : inicio + ' No pudimos anotar la emisión: ' + (r.datos.error || 'intenta de nuevo.'));
        });
        if (tipo === 'anexo_contrato') ofrecerActualizarFicha(c.t, datos);
    }

    // Cambios del anexo que se pueden pasar a la ficha
    function cambiosDeAnexo(t, d) {
        switch (d.materia) {
            case 'sueldo': return { campos: { sueldoBase: Number(d.nuevoSueldo) }, texto: 'el sueldo base a ' + pesos(Number(d.nuevoSueldo)) };
            case 'jornada': return { campos: { jornadaHoras: Number(d.nuevaJornada) }, texto: 'la jornada a ' + Number(d.nuevaJornada) + ' horas semanales' };
            case 'cargo': return { campos: { cargo: String(d.nuevoCargo || '').trim().slice(0, 60) }, texto: 'el cargo a «' + String(d.nuevoCargo || '').trim() + '»' };
            case 'prorroga': return { campos: { fechaTerminoPlazo: d.nuevoTermino, renovaciones: Math.min(5, (t.renovaciones || 0) + 1) }, texto: 'el vencimiento al ' + fechaLarga(d.nuevoTermino) + ' y sumar la renovación' };
            case 'indefinido': return { campos: { contrato: 'indefinido' }, texto: 'el contrato a indefinido' };
            default: return null;
        }
    }
    function ofrecerActualizarFicha(t, d) {
        var cambio = cambiosDeAnexo(t, d), caja = $('pm-doc-post');
        if (!cambio) { caja.hidden = true; return; }
        var cuando = d.materia !== 'prorroga' && d.vigencia > hoyIso() ? ' Como rige desde el ' + fechaLarga(d.vigencia) + ', puedes hacerlo ahora o volver cuando empiece.' : '';
        caja.innerHTML = '<div class="lq-aviso lq-aviso-info"><span class="material-icons" aria-hidden="true">sync</span><p>Cuando el anexo esté firmado, actualiza la ficha de ' + esc(t.nombre) + ': cambia ' + esc(cambio.texto) + ' para las próximas liquidaciones y documentos.' + esc(cuando) +
            ' <button type="button" class="lq-link" id="pm-doc-actualizar">Actualizar la ficha</button></p></div>';
        caja.hidden = false;
        $('pm-doc-actualizar').addEventListener('click', function () {
            var actual = trabajadorPorId(t.id);
            if (!actual) return;
            var datos = Object.assign({}, actual, cambio.campos);
            delete datos.id; delete datos.prestamos;
            this.disabled = true;
            api('trabajador', { metodo: 'PUT', query: { id: t.id }, cuerpo: { trabajador: datos } }).then(function (r) {
                if (sinSesion(r)) return;
                if (!r.ok) { caja.innerHTML = '<div class="lq-aviso lq-aviso-error"><span class="material-icons" aria-hidden="true">error</span><p>' + esc(r.datos.error || 'No pudimos actualizar la ficha.') + ' Revísala en la carpeta del trabajador.</p></div>'; return; }
                cargar().then(function () { caja.innerHTML = '<div class="lq-aviso lq-aviso-info"><span class="material-icons" aria-hidden="true">check_circle</span><p>Actualizamos la ficha de ' + esc(t.nombre) + '.</p></div>'; });
            });
        });
    }

    // Word: el mismo documento en formato .docx editable (solo sin marca de agua, es decir, con el pase que lo cubre)
    var ESTILO_WORD = 'body{font-family:Calibri,Arial,sans-serif;font-size:11pt;line-height:1.4;color:#111}' +
        '.dc-head{border-bottom:2px solid #00382E;padding-bottom:6pt;margin-bottom:12pt}.dc-head strong{font-size:12pt}.dc-head span{color:#475569;font-size:9pt}' +
        '.dc-titulo{text-align:center;font-size:13pt;text-transform:uppercase;color:#00382E;margin:6pt 0 12pt}.dc-lugar{text-align:right;margin:0 0 10pt}' +
        '.dc-p{text-align:justify;margin:0 0 8pt}.dc-lista{margin:0 0 8pt 18pt}.dc-tabla{width:100%;border-collapse:collapse;margin:0 0 10pt}' +
        '.dc-tabla th,.dc-tabla td{border-bottom:1px solid #ddd;padding:3pt;text-align:left;font-weight:normal}.dc-tabla td{text-align:right}' +
        '.dc-firma{text-align:center;margin-top:30pt;font-weight:bold}.dc-firma small{color:#475569;font-weight:normal}.dc-recibi,.dc-copia{font-size:9.5pt;margin-top:14pt}' +
        '.dc-pie{font-size:8pt;color:#64748b;border-top:1px solid #ddd;margin-top:18pt;padding-top:4pt}';
    function htmlParaWord(html) {
        return html.replace(/<img[^>]*>/g, '')
            .replace(/<div class="dc-firma"><span><\/span>/g, '<div class="dc-firma"><p>_______________________________</p>')
            .replace(/<small>/g, '<br><small>')
            .replace(/<\/strong><span>/g, '</strong><br><span>')
            .replace(/<\/span><span>/g, '</span><br><span>');
    }
    $('pm-doc-word').addEventListener('click', function () {
        var c = ctxDoc();
        if (!c || !docPagado(docSel.tipo)) return;
        if (!docSel.listo) { docSel.intento = true; vistaDoc(); mensaje($('pm-doc-estado'), 'error', 'Faltan datos para emitir el documento.'); return; }
        var d;
        try { d = PD.generar(docSel.tipo, c, docSel.datos, { pagada: true }); } catch (err) { mensaje($('pm-doc-estado'), 'error', err.message); return; }
        var nombreBase = (d.titulo + ' ' + c.t.nombre).replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim();
        var blob, ext;
        if (window.FiniquitoDocx && typeof window.FiniquitoDocx.toBlob === 'function') {
            blob = window.FiniquitoDocx.toBlob(d.html, d.titulo, {
                pieTexto: ((c && c.empresa && c.empresa.razonSocial) || 'CálculoLaboral') + ' · ' + d.titulo
            });
            ext = '.docx';
        } else {
            var archivo = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>' + esc(d.titulo) + '</title><style>' + ESTILO_WORD + '</style></head><body>' + htmlParaWord(d.html) + '</body></html>';
            blob = new Blob(['\ufeff', archivo], { type: 'application/msword' });
            ext = '.doc';
        }
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = nombreBase + ext;
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
        anotarEmision(c, 'Descargamos el documento en Word (' + ext + ').');
    });

    // ---------- hoja guía para registrar el contrato en Mi DT ----------
    var MIDT = window.CLPymeMiDT, midtId = null;
    function hojaMiDT(t) {
        var h = MIDT.hoja(estado.empresa, t);
        var lista = function (xs) { return '<ul>' + xs.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'; };
        return '<div class="midt-doc"><h2 class="solo-impresion">Datos para registrar el contrato de ' + esc(t.nombre) + ' en Mi DT</h2>' +
            '<h3>Plazos</h3>' + lista(h.plazos) + '<h3>Antes de empezar</h3>' + lista(h.antes) +
            h.etapas.map(function (e) {
                return '<h3>' + esc(e.titulo) + '</h3><table><tbody>' + e.filas.map(function (f) {
                    var valor = f.valor === 'Falta en la ficha' ? '<span class="midt-falta">Falta en la ficha</span>' : esc(f.valor);
                    return '<tr><th scope="row">' + esc(f.campo) + '</th><td>' + valor + (f.nota ? '<small>' + esc(f.nota) + '</small>' : '') + '</td></tr>';
                }).join('') + '</tbody></table>';
            }).join('') +
            '<p class="texto-ayuda">Ordenado como el formulario «Registro de Contrato de Trabajo» de la Dirección del Trabajo (guía rápida de enero de 2024). Es una guía armada con la información pública de la DT: no la hemos probado dentro del portal. El registro lo haces tú en mi.dt.gob.cl; si el formulario es distinto, sigue lo que pide la DT.</p></div>';
    }
    function abrirMiDT(id) {
        var t = trabajadorPorId(id);
        if (!t || !estado.empresa) return;
        midtId = id;
        $('pm-midt-titulo').textContent = 'Datos para registrar el contrato de ' + t.nombre.split(' ')[0] + ' en Mi DT';
        $('pm-midt-cuerpo').innerHTML = hojaMiDT(t);
        $('pm-midt').showModal();
        $('pm-midt-cuerpo').scrollTop = 0;
    }
    $('pm-midt-cerrar').addEventListener('click', function () { $('pm-midt').close(); });
    $('pm-midt-listo').addEventListener('click', function () { $('pm-midt').close(); });
    $('pm-midt-imprimir').addEventListener('click', function () {
        var t = trabajadorPorId(midtId);
        if (!t) return;
        $('pm-midt').close();
        var cont = $('print-section'), anterior = document.title;
        cont.classList.remove('es-libro');
        cont.innerHTML = '<section class="pm-hoja">' + hojaMiDT(t) + '</section>';
        document.title = 'Datos Mi DT ' + t.nombre;
        var restaurar = function () { document.title = anterior; window.removeEventListener('afterprint', restaurar); };
        window.addEventListener('afterprint', restaurar);
        window.print();
        setTimeout(restaurar, 2000);
    });
    $('carp-midt').addEventListener('click', function () { var id = this.getAttribute('data-id'); if (id) abrirMiDT(id); });

    // ---------- vacaciones ----------
    function ordenarVac(regs) {
        return regs.slice().sort(function (a, b) { var x = a.tipo === 'periodo' ? a.desde : a.fecha, y = b.tipo === 'periodo' ? b.desde : b.fecha; return x < y ? 1 : x > y ? -1 : 0; });
    }
    function resumenVacHtml(t, r) {
        var d = r.derecho, html = '<p class="texto-ayuda">Saldo estimado</p><p class="saldo-grande' + (r.saldo < 0 ? ' negativo' : '') + '">' + r.saldo + '<small>días hábiles</small></p>';
        html += '<dl class="detalle-dl">' +
            '<div><dt>Corresponden por ' + plural(d.anios, 'año completo', 'años completos') + '</dt><dd class="mono">' + d.total + '</dd></div>' +
            '<div><dt>Registrados como tomados</dt><dd class="mono">' + r.tomados + '</dd></div>' +
            (d.proximo ? '<div><dt>El ' + esc(fechaCortaAnio(d.proximo)) + ' suma</dt><dd class="mono">' + d.anual + '</dd></div>' : '') +
            (r.actual ? '<div><dt>De vacaciones</dt><dd>' + esc(rangoCorto(r.actual.desde, r.actual.hasta)) + '</dd></div>' : r.proximo ? '<div><dt>Próximas</dt><dd>' + esc(rangoCorto(r.proximo.desde, r.proximo.hasta)) + '</dd></div>' : '') +
            '</dl>';
        if (r.avisos.length) html += '<div class="detalle-avisos">' + r.avisos.map(function (a) { return '<div class="lq-aviso lq-aviso-' + a.nivel + '"><span class="material-icons" aria-hidden="true">' + (a.nivel === 'aviso' ? 'warning' : 'info') + '</span><p>' + esc(a.texto) + '</p></div>'; }).join('') + '</div>';
        if (d.porAnio.length) {
            html += '<details class="det-anios"><summary><span class="material-icons" aria-hidden="true">chevron_right</span>Días por año de servicio</summary><table class="tabla"><thead><tr><th scope="col">Año</th><th scope="col">Desde</th><th scope="col" class="num">Días</th></tr></thead><tbody>' +
                d.porAnio.map(function (x) { return '<tr><td>' + x.anio + '</td><td class="fecha">' + esc(fechaCortaAnio(x.desde)) + '</td><td class="num">' + x.dias + (x.progresivo ? ' <small class="vacio">(' + x.progresivo + ' progresivo)</small>' : '') + '</td></tr>'; }).join('') + '</tbody></table></details>';
        }
        return html;
    }

    function rutaVacaciones() {
        var t = new URLSearchParams(window.location.search).get('t');
        if (t && trabajadorPorId(t)) vacSel = t;
        dibujarVacaciones();
    }
    function dibujarVacaciones() {
        var lista = estado.trabajadores || [];
        $('vac-vacio').hidden = lista.length > 0;
        $('vac-contenido').hidden = !lista.length;
        if (!lista.length) return;
        if (!trabajadorPorId(vacSel)) vacSel = (lista.filter(function (t) { return t.activo; })[0] || lista[0]).id;
        $('vac-filas').innerHTML = lista.map(function (t) {
            var r = resumenVac(t), sel = t.id === vacSel, ahora = r.actual ? 'De vacaciones hasta el ' + fechaCorta(r.actual.hasta) : r.proximo ? rangoCorto(r.proximo.desde, r.proximo.hasta) : '—';
            return '<tr class="fila" tabindex="0" data-id="' + esc(t.id) + '" aria-current="' + sel + '">' +
                '<td class="celda-nombre"><strong>' + esc(t.nombre) + '</strong><span>' + esc(t.fechaIngreso ? 'Ingresó el ' + fechaCortaAnio(t.fechaIngreso) : 'Falta la fecha de ingreso') + (t.activo ? '' : ' · inactivo') + '</span></td>' +
                '<td class="num ocultar-movil">' + (t.fechaIngreso ? r.derecho.total : '—') + '</td>' +
                '<td class="num ocultar-movil">' + r.tomados + '</td>' +
                '<td class="num"><strong' + (r.saldo < 0 ? ' class="vencido"' : '') + '>' + (t.fechaIngreso ? r.saldo : '—') + '</strong></td>' +
                '<td class="ocultar-movil">' + esc(ahora) + '</td>' +
                '<td class="chev"><span class="material-icons" aria-hidden="true">chevron_right</span></td></tr>';
        }).join('');
        var sel = $('vac-trab');
        sel.innerHTML = lista.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.nombre) + '</option>'; }).join('');
        sel.value = vacSel;
        dibujarDetalleVac();
        calcularVac();
        if (equipoUI) equipoUI.dibujarAprobaciones();
    }
    function dibujarDetalleVac() {
        var t = trabajadorPorId(vacSel);
        if (!t) { $('vac-detalle').innerHTML = ''; return; }
        var r = resumenVac(t), regs = ordenarVac(vacDe(t.id));
        var filas = regs.length ? regs.map(function (v) {
            var acciones = '';
            if (v.tipo === 'periodo') {
                var saldoAntes = Math.max(0, r.saldo + v.dias);
                var q = 't=' + encodeURIComponent(t.id) + '&d=comprobante_feriado&inicio=' + v.desde + '&dias=' + v.dias + '&saldo=' + saldoAntes;
                acciones += '<a class="btn-texto" href="/app/documentos?' + esc(q) + '" data-ruta="documentos" data-query="' + esc(q) + '">Comprobante</a> ';
            }
            acciones += '<button type="button" class="btn-texto lq-danger" data-vborrar="' + esc(v.id) + '">Eliminar</button>';
            return '<tr><td class="celda-periodo"><span>' + esc(v.tipo === 'periodo' ? rangoCorto(v.desde, v.hasta) + ' ' + v.hasta.slice(0, 4) : 'Antes de usar el asistente') + '</span><small class="solo-movil">' + textoDias(v.dias) + ' hábiles</small>' + (v.nota ? '<small class="vacio">' + esc(v.nota) + '</small>' : '') + '</td>' +
                '<td class="num ocultar-movil">' + v.dias + '</td><td class="celda-acciones"><div class="acciones-pila">' + acciones + '</div></td></tr>';
        }).join('') : '<tr><td colspan="3" class="vacio">Aún no registras vacaciones de esta persona. Si tomó días antes de usar el asistente, regístralos para que el saldo cuadre.</td></tr>';
        $('vac-detalle').innerHTML = '<div class="panel"><div class="panel-head"><h2>' + esc(t.nombre) + '</h2></div><div class="panel-cuerpo">' + resumenVacHtml(t, r) + '</div>' +
            '<div class="tabla-wrap"><table class="tabla"><caption class="sr-only">Vacaciones registradas</caption><thead><tr><th scope="col">Período</th><th scope="col" class="num ocultar-movil">Días hábiles</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead><tbody>' + filas + '</tbody></table></div></div>';
    }
    function elegirVac(id) {
        vacSel = id;
        Array.prototype.forEach.call($('vac-filas').querySelectorAll('tr[data-id]'), function (tr) { tr.setAttribute('aria-current', tr.getAttribute('data-id') === id ? 'true' : 'false'); });
        $('vac-trab').value = id;
        dibujarDetalleVac();
        calcularVac();
    }
    $('vac-filas').addEventListener('click', function (e) { var tr = e.target.closest('tr[data-id]'); if (tr) elegirVac(tr.getAttribute('data-id')); });
    $('vac-filas').addEventListener('keydown', function (e) { var tr = e.target.closest('tr[data-id]'); if (tr && e.key === 'Enter') elegirVac(tr.getAttribute('data-id')); });
    $('vac-trab').addEventListener('change', function (e) { elegirVac(e.target.value); });

    function tipoVac() { var r = document.querySelector('input[name="vac-tipo"]:checked'); return r ? r.value : 'periodo'; }
    function limpiarErroresVac() { Array.prototype.forEach.call($('vac-form').querySelectorAll('[data-verror]'), function (p) { p.hidden = true; p.textContent = ''; }); }
    // Cuenta los días hábiles del período mientras se escribe (el servidor vuelve a contarlos al guardar)
    function calcularVac() {
        var tipo = tipoVac(), caja = $('vac-calculo'), t = trabajadorPorId(vacSel);
        Array.prototype.forEach.call($('vac-form').querySelectorAll('[data-vac]'), function (el) { el.hidden = el.getAttribute('data-vac') !== tipo; });
        caja.innerHTML = '';
        if (!t) return;
        var saldo = resumenVac(t).saldo, dias = 0, detalle = '';
        if (tipo === 'periodo') {
            var desde = $('vac-desde').value, hasta = $('vac-hasta').value;
            if (!desde || !hasta) return;
            try {
                var r = VAC.diasHabiles(desde, hasta, F);
                dias = r.dias;
                var fuera = [];
                if (r.sabados) fuera.push(plural(r.sabados, 'sábado', 'sábados'));
                if (r.feriados.length) fuera.push('feriado' + (r.feriados.length > 1 ? 's' : '') + ' (' + r.feriados.map(function (f) { return f.nombre; }).join(', ') + ')');
                detalle = fuera.length ? ' No cuentan: ' + fuera.join(' ni ') + ', además de los domingos.' : '';
            } catch (err) {
                caja.innerHTML = '<div class="lq-aviso lq-aviso-error"><span class="material-icons" aria-hidden="true">error</span><p>' + esc(err instanceof F.ErrorFeriados ? 'Por ahora solo podemos contar días hábiles de los años con feriados verificados.' : err.message) + '</p></div>';
                return;
            }
        } else {
            dias = parseInt($('vac-dias').value, 10) || 0;
            if (!dias) return;
        }
        var queda = saldo - dias;
        caja.innerHTML = '<div class="lq-aviso lq-aviso-' + (queda < 0 ? 'aviso' : 'info') + '"><span class="material-icons" aria-hidden="true">' + (queda < 0 ? 'warning' : 'info') + '</span><p><strong>' + textoDias(dias) + ' hábiles.</strong>' + esc(detalle) + ' Saldo después de registrarlos: ' + queda + '.' + (queda < 0 ? ' Supera los días que corresponden por años completos.' : '') + '</p></div>';
    }
    $('vac-form').addEventListener('input', calcularVac);
    $('vac-form').addEventListener('change', calcularVac);
    $('vac-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var tipo = tipoVac(), id = vacSel, est = $('vac-estado');
        limpiarErroresVac();
        var cuerpo = tipo === 'periodo' ? { tipo: 'periodo', desde: $('vac-desde').value, hasta: $('vac-hasta').value, nota: $('vac-nota').value } : { tipo: 'ajuste', dias: parseInt($('vac-dias').value, 10) || 0, nota: $('vac-nota').value };
        mensaje(est, '', 'Guardando…');
        api('vacacion', { metodo: 'POST', query: { trabajador: id }, cuerpo: { vacacion: cuerpo } }).then(function (r) {
            if (sinSesion(r)) return;
            if (!r.ok) {
                Object.keys(r.datos.errores || {}).forEach(function (k) { var p = $('vac-form').querySelector('[data-verror="' + k + '"]'); if (p) { p.textContent = r.datos.errores[k]; p.hidden = false; } });
                mensaje(est, 'error', r.datos.error || 'No pudimos guardar.');
                return;
            }
            vacCache.push(r.datos.vacacion);
            $('vac-desde').value = ''; $('vac-hasta').value = ''; $('vac-dias').value = ''; $('vac-nota').value = '';
            dibujarVacaciones();
            mensaje($('vac-estado'), 'ok', 'Guardamos ' + textoDias(r.datos.vacacion.dias) + ' hábiles para ' + trabajadorPorId(id).nombre + '.');
        });
    });
    $('vac-detalle').addEventListener('click', function (e) {
        var b = e.target.closest('[data-vborrar]');
        if (!b) return;
        var id = b.getAttribute('data-vborrar');
        confirmar('¿Eliminar este registro de vacaciones?', 'El saldo del trabajador se vuelve a calcular.', 'Eliminar registro').then(function (si) {
            if (!si) return;
            api('vacacion', { metodo: 'DELETE', query: { id: id } }).then(function (r) {
                if (sinSesion(r)) return;
                if (!r.ok) { mensaje($('vac-estado'), 'error', r.datos.error || 'No pudimos eliminarlo.'); return; }
                vacCache = vacCache.filter(function (v) { return v.id !== id; });
                dibujarVacaciones();
                mensaje($('vac-estado'), 'ok', 'Eliminamos el registro.');
            });
        });
    });

    // ---------- calendario ----------
    function sumarDiasIso(iso, n) { var d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) + n * 86400000); return d.getUTCFullYear() + '-' + dos(d.getUTCMonth() + 1) + '-' + dos(d.getUTCDate()); }
    // Eventos del mes: { fecha, tipo, texto, ruta?, query? } ordenados por fecha
    function eventosDelMes(periodo) {
        var y = +periodo.slice(0, 4), m = +periodo.slice(5, 7), ini = periodo + '-01', ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate(), fin = periodo + '-' + dos(ultimo);
        var ev = [], sinFeriados = false;
        try { F.feriadosEntre(ini, fin).forEach(function (f) { ev.push({ fecha: f.fecha, tipo: 'feriado', texto: f.nombre }); }); } catch (e) { sinFeriados = true; }
        if (activos().length) {
            var mesAnt = m === 1 ? 12 : m - 1, dia10 = periodo + '-10', plazo = dia10;
            try { plazo = F.siguienteDiaHabil(dia10); } catch (e) { /* sin feriados verificados */ }
            ev.push({ fecha: plazo, tipo: 'cotiz', texto: 'Cotizaciones de ' + MESES[mesAnt - 1] });
            if (periodo + '-13' !== plazo) ev.push({ fecha: periodo + '-13', tipo: 'previred', texto: 'Último día por internet en Previred' });
        }
        (estado.trabajadores || []).forEach(function (t) {
            var nombre = t.nombre.split(' ')[0];
            if (t.activo && t.contrato === 'plazo_fijo' && t.fechaTerminoPlazo && t.fechaTerminoPlazo >= ini && t.fechaTerminoPlazo <= fin) ev.push({ fecha: t.fechaTerminoPlazo, tipo: 'plazo', texto: 'Vence el plazo fijo de ' + nombre, ruta: 'trabajadores/' + t.id });
            if (t.activo && t.fechaIngreso) { var reg = PEND.plazoRegistroDT(t.fechaIngreso); if (reg >= ini && reg <= fin) ev.push({ fecha: reg, tipo: 'dt', texto: 'Registrar en Mi DT el contrato de ' + nombre, ruta: 'trabajadores/' + t.id }); }
            if (t.activo && t.fechaIngreso && t.fechaIngreso < ini) {
                var k = y - +t.fechaIngreso.slice(0, 4), aniv = k >= 1 ? VAC.aniversario(t.fechaIngreso, k) : null;
                if (aniv && aniv >= ini && aniv <= fin) ev.push({ fecha: aniv, tipo: 'aniv', texto: nombre + ' cumple ' + plural(k, 'año', 'años'), ruta: 'vacaciones', query: 't=' + encodeURIComponent(t.id) });
            }
            vacDe(t.id).forEach(function (v) {
                if (v.tipo !== 'periodo' || v.hasta < ini || v.desde > fin) return;
                for (var d = v.desde < ini ? ini : v.desde; d <= v.hasta && d <= fin; d = sumarDiasIso(d, 1)) ev.push({ fecha: d, tipo: 'vac', texto: nombre + ' de vacaciones', ruta: 'vacaciones', query: 't=' + encodeURIComponent(t.id), vac: v, primero: d === v.desde || d === ini });
            });
            // Licencias y permisos de la ficha; el plazo para tramitar la licencia, el día que vence
            AUS.delMes(t.ausencias, periodo).forEach(function (a) {
                var txt = nombre + (a.tipo === 'licencia' ? ' con licencia' : ' con permiso'), ruta = 'trabajadores/' + t.id + '/ausencias';
                for (var d = a.desde; d <= a.hasta; d = sumarDiasIso(d, 1)) ev.push({ fecha: d, tipo: 'aus', texto: txt, ruta: ruta, aus: a, primero: d === a.desde });
            });
            (t.ausencias || []).forEach(function (a) {
                if (a.tipo !== 'licencia') return;
                var p = AUS.plazoTramite(a, F);
                if (p && p >= ini && p <= fin) ev.push({ fecha: p, tipo: 'dt', texto: 'Tramitar la licencia de ' + nombre + ' (si se recibió el ' + fechaCorta(a.desde) + ')', ruta: 'trabajadores/' + t.id + '/ausencias' });
            });
        });
        if (estado.limites.paseVence) { var pv = isoChile(estado.limites.paseVence); if (pv >= ini && pv <= fin) ev.push({ fecha: pv, tipo: 'pase', texto: estado.limites.piloto ? 'Termina el piloto gratuito' : 'Vence tu Pase Pyme', ruta: 'cuenta' }); }
        // «Primeros pasos SII»: F29 según lo respondido, ventana para cambiar de régimen y consultas por insistir
        if (window.CLRutaSii && estado.rutaSii) {
            var esHabilSii = F && F.esDiaHabil ? function (iso) { return F.esDiaHabil(iso); } : null;
            window.CLRutaSii.eventosMes(estado.rutaSii, periodo, esHabilSii).forEach(function (e) { ev.push({ fecha: e.fecha, tipo: e.tipo === 'f29-sin' ? 'f29sin' : e.tipo === 'consulta' ? 'consultasii' : e.tipo, texto: e.texto, ruta: 'primeros-pasos' }); });
        }
        var orden = { feriado: 0, cotiz: 1, f29: 1, previred: 2, f29sin: 2, plazo: 3, dt: 3, consultasii: 3, regimen: 4, pase: 4, vac: 5, aus: 5, aniv: 6 };
        ev.sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : orden[a.tipo] - orden[b.tipo]; });
        return { eventos: ev, sinFeriados: sinFeriados, ini: ini, fin: fin, ultimo: ultimo };
    }
    function chipEvento(e) {
        var cls = 'cal-ev ev-' + e.tipo, txt = esc(e.texto);
        if (e.ruta) return '<a class="' + cls + '" href="/app/' + e.ruta + (e.query ? '?' + esc(e.query) : '') + '" data-ruta="' + e.ruta + '"' + (e.query ? ' data-query="' + esc(e.query) + '"' : '') + ' title="' + txt + '">' + txt + '</a>';
        return '<span class="' + cls + '" title="' + txt + '">' + txt + '</span>';
    }
    function dibujarCalendario() {
        var nombreMes = nombrePeriodo(periodoSel), r = eventosDelMes(periodoSel), hoy = hoyIso();
        $('cal-titulo').textContent = 'Calendario de ' + nombreMes;
        var porDia = {};
        r.eventos.forEach(function (e) { (porDia[e.fecha] = porDia[e.fecha] || []).push(e); });
        var primero = new Date(Date.UTC(+periodoSel.slice(0, 4), +periodoSel.slice(5, 7) - 1, 1)).getUTCDay(), antes = (primero + 6) % 7, celdas = [];
        for (var i = antes; i > 0; i--) celdas.push({ iso: sumarDiasIso(r.ini, -i), fuera: true });
        for (var d = 1; d <= r.ultimo; d++) celdas.push({ iso: periodoSel + '-' + dos(d), fuera: false });
        while (celdas.length % 7) celdas.push({ iso: sumarDiasIso(celdas[celdas.length - 1].iso, 1), fuera: true });
        $('cal-grilla').innerHTML = celdas.map(function (c, idx) {
            var evs = c.fuera ? [] : (porDia[c.iso] || []), dow = idx % 7;
            var clases = 'cal-dia' + (c.fuera ? ' fuera' : '') + (c.iso === hoy ? ' hoy' : '') + (dow >= 5 ? ' finde' : '') + (evs.some(function (e) { return e.tipo === 'feriado'; }) ? ' feriado' : '') + (evs.length ? ' tiene-ev' : '');
            var visibles = evs.slice(0, 3), resto = evs.length - visibles.length;
            return '<div class="' + clases + '" role="listitem" aria-label="' + esc(fechaLarga(c.iso) + (evs.length ? ': ' + evs.map(function (e) { return e.texto; }).join(', ') : '')) + '">' +
                '<span class="cal-num">' + (+c.iso.slice(8)) + '</span>' + visibles.map(chipEvento).join('') + (resto > 0 ? '<span class="cal-mas">y ' + resto + ' más</span>' : '') + '</div>';
        }).join('');
        // Lista del mes: los días de un mismo período de vacaciones se muestran una sola vez
        var lista = r.eventos.filter(function (e) { return (e.tipo !== 'vac' && e.tipo !== 'aus') || e.primero; });
        $('cal-lista-titulo').textContent = mayuscula(nombreMes);
        $('cal-lista').innerHTML = lista.length ? lista.map(function (e) {
            var texto = e.tipo === 'vac' ? e.texto.replace(' de vacaciones', '') + ': vacaciones del ' + rangoCorto(e.vac.desde, e.vac.hasta)
                : e.tipo === 'aus' ? e.texto + ' del ' + rangoCorto(e.aus.desde, e.aus.hasta) : e.texto;
            var accion = e.ruta ? '<a class="btn-texto" href="/app/' + e.ruta + (e.query ? '?' + esc(e.query) : '') + '" data-ruta="' + e.ruta + '"' + (e.query ? ' data-query="' + esc(e.query) + '"' : '') + '>Ver</a>' : '';
            return '<li><span class="fecha-ev">' + esc(fechaCorta(e.fecha)) + '</span><div><strong>' + esc(texto) + '</strong></div>' + accion + '</li>';
        }).join('') : '<li><span></span><div><strong>Nada registrado este mes.</strong></div></li>';
        $('cal-nota').textContent = r.sinFeriados ? 'Este año aún no tiene los feriados verificados: no aparecen en el calendario.' : 'Los feriados son los nacionales; no incluye feriados regionales ni locales.';
    }

    // ---------- contratos y finiquitos: contrato, anexos y término de cada persona (documentos del asistente) ----------
    function cubiertoPorPase(producto) {
        var cob = estado && estado.pase && estado.pase.cobertura, lim = estado && estado.limites;
        return !!(cob && lim && lim.paseVence && cob[producto] && cob[producto].indexOf(lim.paseProducto) >= 0);
    }
    var ANEXOS_DOC = ['anexo_contrato', 'pacto_horas_extra', 'anexo_datos', 'anexo_42h'];
    function docsDe(id, tipos) { return docsCache.filter(function (d) { return d.trabajadorId === id && tipos.indexOf(d.tipo) >= 0; }); }
    function dibujarContratos() {
        var lista = (estado.trabajadores || []).slice().sort(function (a, b) { return (b.activo ? 1 : 0) - (a.activo ? 1 : 0); });
        var hay = lista.length > 0 && !!estado.empresa;
        $('gen-vacio').hidden = hay;
        $('pm-gen').hidden = !hay;
        if (!hay) return;
        $('gen-filas').innerHTML = lista.map(function (t) {
            var contratos = docsDe(t.id, ['contrato']), anexos = docsDe(t.id, ANEXOS_DOC), c = contratos[contratos.length - 1], v = vencePlazo(t);
            function enlace(tipo, texto, primario) {
                var q = 't=' + encodeURIComponent(t.id) + '&d=' + tipo;
                return '<a class="' + (primario ? 'btn btn-chico' : 'btn-texto') + '" href="/app/documentos?' + esc(q) + '" data-ruta="documentos" data-query="' + esc(q) + '">' + esc(texto) + '</a>';
            }
            var meta = textoContrato(t) + (v ? ', ' + v.texto : '') + (t.activo ? '' : ' · inactivo');
            return '<tr><td class="celda-nombre"><strong>' + esc(t.nombre) + '</strong><span>' + esc(meta) + '</span></td>' +
                '<td>' + (c ? '<span class="sello sello-emitida">Emitido · ' + esc(fechaCortaAnio(isoChile(c.emitido))) + '</span>' : '<span class="sello sello-sin">Sin emitir aquí</span>') + '</td>' +
                '<td class="ocultar-movil celda-cuotas">' + (anexos.length ? plural(anexos.length, 'documento', 'documentos') + '<small>último el ' + esc(fechaCortaAnio(isoChile(anexos[anexos.length - 1].emitido))) + '</small>' : '<span class="vacio">—</span>') + '</td>' +
                '<td class="celda-acciones"><div class="gen-acciones">' +
                enlace('contrato', c ? 'Contrato' : 'Emitir contrato', !c) + enlace('anexo_contrato', 'Anexo') + enlace('pacto_horas_extra', 'Horas extra') + enlace('finiquito', 'Finiquito') +
                '</div></td></tr>';
        }).join('');
        var nota = cubiertoPorPase('contrato') ? 'Con ' + tuPase() + ' el contrato, los anexos y el pacto de horas extra salen sin marca de agua y en Word.' : 'Sin Pase Pyme los documentos llevan la marca «Vista previa». ' + textoPaseVenta();
        nota += cubiertoPorPase('finiquito') ? ' El finiquito también está incluido.' : ' El finiquito sin marca viene con el Pase de 12 meses.';
        $('pm-gen-nota').textContent = nota + ' «Sin emitir aquí» solo significa que no se emitió desde el asistente.';
    }

    // ---------- Pase Pyme y cuenta ----------
    var KEY_COMPRA_GA = 'cl_pyme_compra_ga';
    var NOMBRE_PASE = { pyme3: '3 meses', pyme12: '12 meses' };

    function ventaPase() { return !!(estado && estado.pase && estado.pase.venta); }
    function textoPaseVenta() { return estado && estado.ejemplo ? 'El ejemplo no tiene Pase.' : ventaPase() ? 'Puedes comprarlo en «Mi cuenta».' : 'El Pase Pyme aún no está a la venta.'; }

    function dibujarCuenta() { dibujarPase(); dibujarImportar(); dibujarAvisosCorreo(); }
    // Preferencia de avisos por correo (apagada por defecto)
    function dibujarAvisosCorreo() {
        var cb = $('pm-avisos-correo');
        $('pm-avisos-correo-a').textContent = estado.cuenta.email;
        cb.disabled = true;
        api('avisos-correo').then(function (r) {
            if (sinSesion(r)) return;
            cb.disabled = !r.ok;
            if (r.ok) cb.checked = !!r.datos.activo;
            else mensaje($('pm-avisos-estado'), 'error', r.datos.error || 'No pudimos leer tu preferencia.');
        });
    }
    $('pm-avisos-correo').addEventListener('change', function () {
        var cb = this, activo = cb.checked, est = $('pm-avisos-estado');
        cb.disabled = true;
        mensaje(est, '', 'Guardando…');
        api('avisos-correo', { metodo: 'PUT', cuerpo: { activo: activo } }).then(function (r) {
            cb.disabled = false;
            if (sinSesion(r)) return;
            if (!r.ok) { cb.checked = !activo; mensaje(est, 'error', r.datos.error || 'No pudimos guardar.'); return; }
            mensaje(est, 'ok', activo ? 'Listo: te enviaremos los avisos por correo.' : 'Listo: ya no te enviaremos avisos por correo.');
        });
    });
    function dibujarPase() {
        if (!estado) return;
        var lim = estado.limites, cat = (estado.pase && estado.pase.productos) || [];
        var vigente = !!lim.paseVence;
        if (estado.ejemplo) {
            $('pm-pase-estado').textContent = 'Estás viendo un ejemplo: no tiene Pase y los documentos salen con la marca «Vista previa». Para usar el asistente con tu empresa, sal del ejemplo y entra con tu correo.';
            $('pm-pase-opciones').innerHTML = '';
            return;
        }
        $('pm-pase-incluye').hidden = !!lim.piloto && !ventaPase();
        if (lim.piloto) {
            $('pm-pase-estado').textContent = 'Estás en el piloto gratuito: hasta el ' + fechaVence(lim.paseVence) + ' tienes lo mismo que el Pase de 12 meses, sin pagar.';
            var bloquePiloto = '<p class="texto-ayuda">Hasta ' + lim.maxActivos + ' trabajadores activos, liquidaciones y documentos sin marca de agua, y los documentos en Word. Al terminar, la cuenta vuelve a las funciones gratuitas y tus datos se conservan. Nos ayudas mucho si nos cuentas qué funciona, qué no y qué te falta.</p><div style="margin-top:12px"><button type="button" class="btn" data-abrir-opinion="cuenta"><span class="material-icons" aria-hidden="true">chat</span>Contar mi opinión</button></div>';
            if (!ventaPase()) {
                $('pm-pase-opciones').innerHTML = bloquePiloto;
                return;
            }
            $('pm-pase-opciones').innerHTML = bloquePiloto +
                '<p class="texto-ayuda" style="margin-top:16px">El piloto gratuito termina el 31 de diciembre de 2026. Si quieres asegurar tu Pase Pyme desde ahora, la vigencia pagada corre desde el 1 de enero de 2027 (con reembolso total dentro de 14 días corridos).</p>' +
                cat.map(function (p) {
                    return '<div class="pm-pase-op"><div><strong>Pase de ' + esc(NOMBRE_PASE[p.id] || p.titulo) + '</strong>' +
                        '<span class="pm-pase-precio">' + pesos(p.monto) + '</span>' +
                        '<span class="pm-pase-mes">Equivale a ' + pesos(p.porMes) + ' al mes</span></div>' +
                        '<button type="button" class="btn" data-comprar="' + esc(p.id) + '"><span class="material-icons" aria-hidden="true">shopping_cart</span>Asegurar ' + esc(NOMBRE_PASE[p.id] || p.titulo) + '</button></div>';
                }).join('');
            return;
        }
        $('pm-pase-estado').textContent = vigente
            ? 'Tu Pase Pyme (' + (NOMBRE_PASE[lim.paseProducto] || '') + ') está vigente hasta el ' + fechaVence(lim.paseVence) + '. Si compras otro, empieza cuando termina este.'
            : 'Tu cuenta no tiene un pase vigente: puedes tener 1 trabajador activo y los documentos salen con marca de agua.';
        var caja = $('pm-pase-opciones');
        if (!ventaPase()) { caja.innerHTML = '<p class="texto-ayuda">El Pase Pyme aún no está a la venta.</p>'; return; }
        caja.innerHTML = cat.map(function (p) {
            return '<div class="pm-pase-op"><div><strong>Pase de ' + esc(NOMBRE_PASE[p.id] || p.titulo) + '</strong>' +
                '<span class="pm-pase-precio">' + pesos(p.monto) + '</span>' +
                '<span class="pm-pase-mes">Equivale a ' + pesos(p.porMes) + ' al mes</span></div>' +
                '<button type="button" class="btn" data-comprar="' + esc(p.id) + '"><span class="material-icons" aria-hidden="true">shopping_cart</span>' + (vigente ? 'Agregar ' : 'Comprar ') + esc(NOMBRE_PASE[p.id] || p.titulo) + '</button></div>';
        }).join('');
    }

    function registrarPrimeraLiquidacion(origen) {
        if (ejemplo || guardado('cl_pyme_primera_liq')) return;
        guardar('cl_pyme_primera_liq', '1');
        medirEvento('app_first_liquidation', { origen: origen });
    }

    $('pm-pase-opciones').addEventListener('click', function (e) {
        var b = e.target.closest('[data-comprar]');
        if (!b || !window.CLCheckout) return;
        var producto = b.getAttribute('data-comprar'), est = $('pm-pase-msg');
        medirEvento('app_pase_click', { producto: producto });
        mensaje(est, '', '');
        window.CLCheckout.buyKit(producto, {}, {
            endpoint: '/api/pyme/comprar',
            headers: { 'X-CL-Pyme': '1' },
            variante: 'servicio',
            onAccept: function () { b.disabled = true; mensaje(est, '', 'Conectando con Flow…'); },
            onCancel: function () { mensaje(est, '', ''); },
            onError: function (msg) { b.disabled = false; mensaje(est, 'error', msg); }
        });
    });

    // Al volver de Flow (?pase=ok|pendiente|rechazado): la confirmación del pago llega al servidor aparte, por eso se consulta unos segundos
    function volverDePago() {
        var q = new URLSearchParams(window.location.search), res = q.get('pase'), orden = q.get('o') || '';
        if (!res) return;
        navegar('cuenta', { reemplazar: true });
        var est = $('pm-pase-msg');
        if (res === 'rechazado') { mensaje(est, 'error', 'El pago no se completó y no se hizo ningún cargo.'); return; }
        if (res === 'pendiente') { mensaje(est, '', 'Tu pago está pendiente en Flow. Cuando se confirme, tu pase aparecerá aquí.'); return; }
        if (res !== 'ok') return;
        mensaje(est, '', 'Recibimos tu pago. Estamos activando tu pase…');
        var intentos = 0;
        (function consultar() {
            api('estado').then(function (r) {
                if (sinSesion(r)) return;
                var vence = r.ok && r.datos.limites && r.datos.limites.paseVence;
                var antes = estado && estado.limites && estado.limites.paseVence;
                if (vence && (!antes || vence !== antes || intentos > 0)) {
                    estado = r.datos;
                    dibujarMarco();
                    dibujarRuta();
                    mensaje($('pm-pase-msg'), 'ok', 'Tu pase está activo hasta el ' + fechaVence(vence) + '. Te enviamos el comprobante por correo.');
                    registrarCompraGA(r.datos.limites && r.datos.limites.paseProducto, orden);
                    return;
                }
                if (++intentos < 8) { window.setTimeout(consultar, 2500); return; }
                mensaje($('pm-pase-msg'), '', 'Tu pago está en proceso. Si en unos minutos no ves tu pase, escríbenos a contacto@calculolaboral.cl con el número de orden ' + orden + '.');
            });
        })();
    }
    // La venta se cuenta una vez por orden en GA4
    function registrarCompraGA(producto, orden) {
        if (!producto || !orden || !window.CLCheckout) return;
        try {
            if (window.localStorage.getItem(KEY_COMPRA_GA + orden) === '1') return;
            window.localStorage.setItem(KEY_COMPRA_GA + orden, '1');
        } catch (e) { /* sin almacenamiento */ }
        window.CLCheckout.track('purchase', producto, { transaction_id: orden });
    }

    // ---------- traer datos del generador de liquidaciones ----------
    function leerGenerador() {
        var crudo = guardado(KEY_GENERADOR);
        if (!crudo) return null;
        try {
            var g = JSON.parse(crudo);
            if (!g || g.v !== 1 || !Array.isArray(g.trabajadores)) return null;
            var emp = g.empresa || {};
            var empresaOk = !!(emp.razonSocial && Rut.valido(emp.rut));
            var trabajadores = g.trabajadores.filter(function (t) { return t && t.nombre && t.rut; }).map(function (t) {
                return {
                    nombre: t.nombre, rut: t.rut, cargo: t.cargo || '', fechaIngreso: t.fechaIngreso || '', contrato: t.contrato || 'indefinido',
                    jornadaHoras: t.jornadaHoras || 42, sueldoBase: t.sueldoBase || 0, colacion: t.colacion || 0, movilizacion: t.movilizacion || 0,
                    afp: t.afp || 'Modelo', salud: t.salud || 'fonasa', isapreNombre: t.isapreNombre || '', isaprePlanUF: t.isaprePlanUF || 0
                };
            });
            if (!empresaOk && !trabajadores.length) return null;
            return { empresa: empresaOk ? { razonSocial: emp.razonSocial, rut: emp.rut, direccion: emp.direccion || '', logo: emp.logo || '' } : null, trabajadores: trabajadores };
        } catch (e) { return null; }
    }
    function dibujarImportar() {
        var g = guardado(KEY_IMPORTADO) || (estado && estado.ejemplo) ? null : leerGenerador();
        $('pm-sec-importar').hidden = !g;
        if (!g) return;
        var partes = [];
        if (g.empresa && !estado.empresa) partes.push('la empresa «' + g.empresa.razonSocial + '»'); // si la cuenta ya tiene empresa, no se reemplaza
        if (g.trabajadores.length) partes.push(g.trabajadores.length + (g.trabajadores.length === 1 ? ' trabajador' : ' trabajadores'));
        $('pm-sec-importar').hidden = !partes.length;
        $('pm-imp-resumen').textContent = partes.join(' y ');
    }
    $('pm-imp-btn').addEventListener('click', function () {
        var g = leerGenerador(), est = $('pm-imp-estado');
        if (!g) return;
        var empresaNueva = estado.empresa ? null : g.empresa; // la empresa que ya está guardada no se reemplaza
        if (!estado.empresa && !g.empresa) { mensaje(est, 'error', 'Primero completa los datos de tu empresa: en el generador faltan la razón social o el RUT.'); return; }
        mensaje(est, '', 'Copiando…');
        api('importar', { metodo: 'POST', cuerpo: { empresa: empresaNueva || undefined, trabajadores: g.trabajadores } }).then(function (r) {
            if (sinSesion(r)) return;
            if (!r.ok) { mensaje(est, 'error', r.datos.error || 'No pudimos copiar los datos.'); return; }
            var d = r.datos, omit = d.omitidos || [];
            var txt = 'Listo: ' + (d.empresa ? 'empresa y ' : '') + d.importados + (d.importados === 1 ? ' trabajador copiado.' : ' trabajadores copiados.');
            if (omit.length) txt += ' No se copiaron ' + omit.length + ': ' + omit.map(function (o) { return o.nombre + ' (' + { limite: 'supera el límite de tu cuenta', repetido: 'ya estaba', invalido: 'datos incompletos o inválidos' }[o.motivo] + ')'; }).join('; ') + '.';
            guardar(KEY_IMPORTADO, '1');
            cargar().then(function () { avisoGlobal('info', txt); });
        });
    });

    // ---------- liquidaciones de sueldo ----------
    // Del más nuevo al más antiguo, hasta el mes en curso aunque pase del último mes con valores cargados (esos van con valores estimados y aviso)
    var PERIODOS = P.periodos(hoyIso().slice(0, 7)).slice().reverse();
    var ALMACEN_LOCAL = null;
    try { ALMACEN_LOCAL = window.localStorage; } catch (e) { ALMACEN_LOCAL = null; }
    var VALORES = VL.crear({ parametros: P, fetch: function (u, o) { return window.fetch(u, o); }, storage: ALMACEN_LOCAL, extender: true });
    var VAL = {};            // valores por mes: { estado: 'cargando' | 'ok' | 'error', ok, mes, fuentes, avisos, notas, mensaje }
    var mesesCache = {};     // periodo → { trabajadorId: mes guardado }
    var periodoSel = null;   // mes que se está viendo (el de la barra superior)
    var editando = null;     // { id, t, mes, nota, guardado } mientras el editor está abierto
    var bienvenidaMes = null; // { id, nombre } del primer trabajador recién agregado: el editor de su liquidación dice qué hacer
    var ultimasImpresas = [];
    var MONTO_MAX = 50000000;

    function periodoPorDefecto() {
        var a = hoyIso().split('-').map(Number), y = a[0], m = a[1];
        if (a[2] <= 10) { m--; if (m < 1) { m = 12; y--; } }
        var p = y + '-' + dos(m);
        if (p < P.PRIMER_MES) p = P.PRIMER_MES;
        if (p > PERIODOS[0]) p = PERIODOS[0];
        return p;
    }
    function nombrePeriodo(p) { var a = p.split('-'); return MESES[+a[1] - 1] + ' ' + a[0]; }
    function mayuscula(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
    function tienePase() { return !!(estado && estado.limites && estado.limites.paseVence && Date.parse(estado.limites.paseVence) > Date.now()); }
    // Piloto gratuito (hasta el 31-dic-2026): lo mismo que el Pase de 12 meses, sin pagar
    function enPiloto() { return !!(estado && estado.limites && estado.limites.piloto); }
    function tuPase() { return enPiloto() ? 'el piloto gratuito' : 'tu pase vigente'; }
    // Quienes entran al mes: los activos y quienes terminaron su contrato ese mes (salen en Previred y en el LRE como retiro); después de ese mes ya no
    function delMes(periodo) {
        return ((estado && estado.trabajadores) || []).filter(function (t) {
            var f = t.fechaTermino || '';
            if (f && f.slice(0, 7) < periodo) return false;
            return t.activo || !!f;
        });
    }
    function activos() { return ((estado && estado.trabajadores) || []).filter(function (t) { return t.activo; }); }
    function trabajadorPorId(id) { return ((estado && estado.trabajadores) || []).filter(function (t) { return t.id === id; })[0]; }
    function mesesDe(periodo) { return mesesCache[periodo] || {}; }
    function numero(v) { return v === '' || v == null ? 0 : v; }
    function decimal(v) { var x = parseFloat(String(v == null ? '' : v).replace(/\./g, '').replace(',', '.')); return isFinite(x) && x > 0 ? x : 0; }
    function textoMarcar() { return 'Marcar ' + (ultimasImpresas.length === 1 ? 'la liquidación impresa como emitida' : 'las ' + ultimasImpresas.length + ' impresas como emitidas'); }

    function cargarMeses(periodo) {
        return api('meses', { query: { periodo: periodo } }).then(function (r) {
            if (sinSesion(r)) return false;
            if (r.ok) {
                var mapa = {};
                (r.datos.meses || []).forEach(function (x) { mapa[x.trabajadorId] = x.mes; });
                mesesCache[periodo] = mapa;
            }
            return r.ok;
        });
    }

    function cargarValores(periodo, forzar) {
        var actual = VAL[periodo];
        if (actual && (actual.estado === 'cargando' || (actual.estado === 'ok' && !forzar))) return;
        VAL[periodo] = { estado: 'cargando', ok: false };
        VALORES.obtener(periodo, !!forzar).then(function (r) {
            VAL[periodo] = Object.assign({ estado: r.ok ? 'ok' : 'error' }, r);
        }, function () {
            VAL[periodo] = { estado: 'error', ok: false, mensaje: 'No pudimos consultar la UF y la UTM de ese mes. Intenta de nuevo en unos minutos.' };
        }).then(function () {
            if (!estado) return;
            if (periodo === periodoSel) { dibujarLiquidaciones(); if (editando) vistaPrevia(); }
        });
    }

    // Carga los meses guardados que hacen falta (el que se ve y el de los avisos) y vuelve a dibujar
    function cargarLiquidaciones() {
        if (!periodoSel) periodoSel = periodoPorDefecto();
        var toca = PEND.periodoLiquidacion(hoyIso());
        var periodos = [periodoSel];
        if (toca && toca.periodo !== periodoSel && PERIODOS.indexOf(toca.periodo) >= 0) periodos.push(toca.periodo);
        dibujarLiquidaciones();
        cargarValores(periodoSel);
        return Promise.all(periodos.map(function (p) { return mesesCache[p] ? true : cargarMeses(p); })).then(function () {
            if (!estado) return;
            dibujarLiquidaciones();
            dibujarPendientes();
            if (finanzasUI) finanzasUI.redibujarVistaActiva();
        });
    }

    // Selector de mes de la barra superior
    function dibujarSelectorMes() {
        var sel = $('app-mes');
        if (!sel.options.length) sel.innerHTML = PERIODOS.map(function (p) { return '<option value="' + p + '">' + esc(mayuscula(nombrePeriodo(p))) + '</option>'; }).join('');
        sel.value = periodoSel;
        var i = PERIODOS.indexOf(periodoSel);
        $('app-mes-ant').disabled = i < 0 || i >= PERIODOS.length - 1;
        $('app-mes-sig').disabled = i <= 0;
    }
    function cambiarPeriodo(p, sinCargar) {
        if (!p || p === periodoSel || PERIODOS.indexOf(p) < 0) return;
        periodoSel = p;
        ultimasImpresas = [];
        cerrarMes();
        mensaje($('pm-liq-estado'), '', '');
        mensaje($('ini-estado'), '', '');
        if (vistaActual === 'liquidaciones' && rutaActual() !== 'liquidaciones') navegar('liquidaciones', { reemplazar: true, sinScroll: true });
        if (!sinCargar) cargarLiquidaciones(); else dibujarSelectorMes();
        if (vistaActual === 'trabajador' || vistaActual === 'calendario' || vistaActual === 'flujo-caja' || vistaActual === 'cobranzas' || vistaActual === 'pagos' || vistaActual === 'conciliacion' || vistaActual === 'mi-contador') dibujarRuta();
    }
    $('app-mes').addEventListener('change', function (e) { cambiarPeriodo(e.target.value); });
    $('app-mes-ant').addEventListener('click', function () { cambiarPeriodo(PERIODOS[PERIODOS.indexOf(periodoSel) + 1]); });
    $('app-mes-sig').addEventListener('click', function () { cambiarPeriodo(PERIODOS[PERIODOS.indexOf(periodoSel) - 1]); });

    function valoresAviso() {
        var caja = $('pm-liq-valores'), v = VAL[periodoSel], html = '';
        function aviso(nivel, icono, texto) { html += '<div class="lq-aviso lq-aviso-' + nivel + '"><span class="material-icons" aria-hidden="true">' + icono + '</span><p>' + esc(texto) + '</p></div>'; }
        if (!v || v.estado === 'cargando') aviso('info', 'hourglass_empty', 'Consultando la UF y la UTM de ' + nombrePeriodo(periodoSel) + '…');
        else if (!v.ok) aviso('error', 'error', v.mensaje || 'No se pudieron obtener los valores del mes.');
        else {
            (v.avisos || []).forEach(function (t) { aviso('aviso', 'warning', t); });
            (v.notas || []).forEach(function (t) { aviso('info', 'info', t); });
            if (v.vigencia && !v.estimado && v.vigencia.verificado.slice(0, 7) < periodoSel) {
                aviso('info', 'info', 'El ingreso mínimo, los topes y las comisiones AFP son los vigentes al ' + v.vigencia.verificado.split('-').reverse().join('-') + '. Confirma que no cambiaron antes de emitir las liquidaciones.');
            }
        }
        caja.innerHTML = html;
    }

    function dibujarLiquidaciones() {
        if (!estado) return;
        dibujarSelectorMes();
        $('liq-titulo').textContent = 'Liquidaciones de ' + nombrePeriodo(periodoSel);
        valoresAviso();

        var lista = delMes(periodoSel), guardados = mesesDe(periodoSel);
        $('pm-liq-vacio').hidden = lista.length > 0;
        $('liq-panel').hidden = !lista.length;
        $('pm-liq-acciones').hidden = !lista.length;
        $('pm-liq-nota-marca').textContent = tienePase()
            ? 'Con ' + tuPase() + ' las liquidaciones salen sin marca de agua. Revisa cada una antes de entregarla.'
            : 'Sin Pase Pyme las liquidaciones llevan la marca «Vista previa». ' + textoPaseVenta() + ' Revisa cada liquidación antes de entregarla.';

        var porPreparar = 0, guardadas = 0, porEmitir = 0;
        $('pm-liq-lista').innerHTML = lista.map(function (t) {
            var reg = guardados[t.id], dias = L.diasBase(t, periodoSel), est = L.estadoDe(reg), meta = '', acciones = '';
            if (!reg && dias === 0) {
                meta = t.fechaIngreso && t.fechaIngreso > periodoSel + '-31' ? 'Ingresa el ' + fechaLarga(t.fechaIngreso) + '.' : 'Su contrato a plazo fijo terminó antes de este mes.';
            } else {
                if (est === 'sin_datos') { porPreparar++; porEmitir++; }
                else {
                    guardadas++;
                    if (est !== 'emitida') porEmitir++;
                    if (est !== 'emitida' && !reg.calculo) meta = 'Guardada sin cálculo: ábrela para calcularla.';
                }
                acciones = '<button type="button" class="btn btn-chico" data-liq="editar" data-id="' + esc(t.id) + '"><span class="material-icons" aria-hidden="true">' + (reg ? 'edit' : 'playlist_add') + '</span>' + (reg ? 'Abrir' : 'Preparar') + '</button>';
                if (reg) {
                    acciones += '<button type="button" class="btn-texto" data-liq="imprimir" data-id="' + esc(t.id) + '">Imprimir</button>' +
                        '<button type="button" class="btn-texto" data-liq="' + (est === 'emitida' ? 'desmarcar' : 'marcar') + '" data-id="' + esc(t.id) + '">' + (est === 'emitida' ? 'Quitar marca' : 'Marcar emitida') + '</button>';
                }
                acciones = '<div class="acciones-pila acciones-fila">' + acciones + '</div>';
            }
            var abierta = editando && editando.id === t.id;
            return '<tr' + (abierta ? ' aria-current="true" class="fila"' : '') + '><td class="celda-nombre"><strong>' + esc(t.nombre) + '</strong><span>' + esc(meta || t.cargo || textoContrato(t)) + '</span></td>' +
                '<td>' + selloLiq(reg, est, dias) + '</td>' +
                '<td class="num">' + (reg && reg.calculo ? pesos(reg.calculo.liquido) : '<span class="vacio">—</span>') + '</td>' +
                '<td class="celda-acciones">' + acciones + '</td></tr>';
        }).join('');
        $('pm-liq-preparar').hidden = porPreparar === 0;
        $('pm-liq-imprimir-todas').disabled = guardadas === 0;
        $('pm-liq-marcar').hidden = !ultimasImpresas.length;
        $('pm-liq-libro-excel').hidden = $('pm-liq-libro-imprimir').hidden = $('pm-liq-lre').hidden = $('pm-liq-nomina').hidden = $('pm-liq-asiento').hidden = $('pm-liq-enlaces').hidden = guardadas === 0;
        $('pm-liq-marcar').textContent = textoMarcar();
        $('nav-liq-n').textContent = porEmitir ? String(porEmitir) : '';
        $('nav-liq-n').title = porEmitir ? plural(porEmitir, 'liquidación por emitir', 'liquidaciones por emitir') + ' en ' + nombrePeriodo(periodoSel) : '';
        dibujarPrevired();
        dibujarProyeccion();
        dibujarAnualPanel();
        dibujarF29();
        dibujarEstudio();
        if (vistaActual === 'inicio') dibujarInicio();
    }

    // Lo que se paga en Previred en el mes, agrupado por institución, con las liquidaciones guardadas que traen el desglose
    function dibujarPrevired() {
        var guardados = mesesDe(periodoSel), ids = Object.keys(guardados);
        var regs = ids.map(function (id) { return guardados[id] && guardados[id].calculo; });
        var r = L.previred(regs), caja = $('liq-previred');
        caja.hidden = !ids.length;
        if (!ids.length) return;
        $('liq-previred-titulo').textContent = 'Para pagar en Previred por ' + nombrePeriodo(periodoSel);
        $('liq-previred-filas').innerHTML = r.filas.length ? r.filas.map(function (f) {
            return '<tr><td>' + esc(f.institucion) + '</td><td class="num">' + pesos(f.monto) + '</td></tr>';
        }).join('') : '<tr><td colspan="2" class="vacio">Guarda las liquidaciones del mes para ver el resumen.</td></tr>';
        $('liq-previred-total').textContent = pesos(r.total);
        var faltan = ids.filter(function (id) { var c = guardados[id] && guardados[id].calculo; return !c || !c.conDesglose; })
            .map(function (id) { var t = trabajadorPorId(id); return t ? t.nombre : null; }).filter(Boolean);
        var pie = '';
        if (r.incluidos) pie += '<p>Costo total para la empresa en ' + esc(MESES[+periodoSel.slice(5) - 1]) + ': <strong class="mono">' + pesos(r.costo) + '</strong> (sueldos y cotizaciones del empleador).</p>';
        if (r.impuesto) pie += '<p>Impuesto único retenido: <strong class="mono">' + pesos(r.impuesto) + '</strong>. No se paga en Previred: se declara y paga en el Formulario 29 del SII.</p>';
        if (faltan.length) pie += '<p>No incluye a ' + esc(faltan.join(', ')) + ': abre su liquidación y guárdala de nuevo para sumarla.</p>';
        pie += '<p>Es una estimación con las tasas de Previred de ' + esc(nombrePeriodo(periodoSel)) + '. El monto exacto lo calcula Previred al declarar. Si tu empresa está afiliada a una caja de compensación, parte del 7% de Fonasa se paga a la caja.</p>';
        $('liq-previred-pie').innerHTML = pie;
        $('liq-previred-detalle').innerHTML = '';
        $('pm-liq-lre-detalle').innerHTML = '';
        $('pm-liq-pagos-detalle').innerHTML = '';
    }

    // ---------- proyección del costo: aumentos del aporte de la Ley 21.735 y jornada de 40 horas ----------
    var PROY = window.CLPymeProyeccion;
    function dibujarProyeccion() {
        var caja = $('liq-proy'), p = periodoSel, guardados = mesesDe(p);
        var con = delMes(periodoSel).map(function (t) { var g = guardados[t.id]; return { t: t, c: g && g.calculo && g.calculo.conDesglose ? g.calculo : null }; });
        var base = con.filter(function (x) { return x.c; }), hitos = PROY.hitos(p);
        caja.hidden = !PROY.tasaLey(p) || !base.length || !hitos.length;
        if (caja.hidden) return;
        var hoy = base.reduce(function (s, x) { return s + (x.c.costoEmpleador || 0); }, 0);
        var filas = '<tr><td><strong>' + esc(mayuscula(nombrePeriodo(p))) + '</strong><small class="bloque-chico">Hoy</small></td><td class="num">' + pct(PROY.tasaLey(p)) + '</td><td class="num">' + pesos(hoy) + '</td><td class="num ocultar-movil">—</td></tr>';
        hitos.forEach(function (h) {
            var costo = base.reduce(function (s, x) { return s + PROY.proyectar(x.c, p, h).costo; }, 0);
            filas += '<tr><td>' + esc(mayuscula(nombrePeriodo(h.periodo))) + '</td><td class="num">' + pct(h.tasa) + '</td><td class="num">' + pesos(costo) + '</td><td class="num ocultar-movil">+' + pesos(costo - hoy) + '</td></tr>';
        });
        $('liq-proy-filas').innerHTML = filas;
        var faltan = con.filter(function (x) { return !x.c; }).map(function (x) { return x.t.nombre; });
        var pie = '<p>Aporte del empleador de la reforma de pensiones (Ley 21.735), con el seguro de invalidez y sobrevivencia incluido, según el calendario oficial. Se calcula con las liquidaciones guardadas de ' + esc(nombrePeriodo(p)) + ' sin cambios de sueldo; el seguro de cesantía y la mutual siguen igual. Desde 2029 el calendario puede extenderse hasta 11 años.</p>';
        if (faltan.length) pie += '<p>No incluye a ' + esc(faltan.join(', ')) + ': guarda su liquidación de este mes para sumarla.</p>';
        // Jornada de 40 horas: solo mientras falte para el 26-abr-2028
        if (p < PROY.JORNADA_40.slice(0, 7)) {
            var mas40 = delMes(periodoSel).filter(function (t) { return (Number(t.jornadaHoras) || 42) > 40 && t.sueldoBase; });
            if (mas40.length) pie += '<p>Desde el 26 de abril de 2028 la jornada máxima baja a 40 horas, sin rebajar el sueldo (Ley 21.561). Con eso sube el valor de la hora extra: ' +
                mas40.map(function (t) { return esc(t.nombre.split(' ')[0]) + ' de <span class="mono">' + pesos(PROY.horaExtra(t.sueldoBase, Math.min(42, Number(t.jornadaHoras) || 42))) + '</span> a <span class="mono">' + pesos(PROY.horaExtra(t.sueldoBase, 40)) + '</span>'; }).join(', ') + '.</p>';
        }
        $('liq-proy-pie').innerHTML = pie;
    }

    // ---------- resumen anual por trabajador (Certificado N°6 y DDJJ 1887) ----------
    var ANUAL = window.CLPymeAnual, anualDatos = null;
    function dibujarAnualPanel() {
        var caja = $('liq-anual');
        caja.hidden = !(estado && estado.empresa && (estado.trabajadores || []).length);
        if (caja.hidden) return;
        var sel = $('liq-anual-anio'), anios = [];
        PERIODOS.forEach(function (p) { var a = +p.slice(0, 4); if (anios.indexOf(a) < 0) anios.push(a); });
        if (sel.options.length !== anios.length) sel.innerHTML = anios.map(function (a) { return '<option value="' + a + '">' + a + '</option>'; }).join('');
    }
    // Valores del mes (UF, UTM, topes) como promesa, para recalcular meses guardados antes de que el resumen trajera la base del impuesto
    function asegurarValores(p) {
        if (VAL[p] && VAL[p].estado === 'ok') return Promise.resolve(true);
        return VALORES.obtener(p, false).then(function (r) { VAL[p] = Object.assign({ estado: r.ok ? 'ok' : 'error' }, r); return r.ok; }, function () { return false; });
    }
    $('liq-anual-preparar').addEventListener('click', function () {
        var anio = +$('liq-anual-anio').value, est = $('liq-anual-estado'), boton = this, hoyP = hoyIso().slice(0, 7);
        var periodos = PERIODOS.filter(function (p) { return +p.slice(0, 4) === anio && p <= hoyP; }).sort();
        boton.disabled = true;
        mensaje(est, '', 'Juntando las liquidaciones de ' + anio + '…');
        Promise.all(periodos.map(function (p) { return mesesCache[p] ? true : cargarMeses(p); })).then(function () {
            var faltanValores = periodos.filter(function (p) {
                var g = mesesDe(p);
                return Object.keys(g).some(function (id) { return !ANUAL.filaDesdeCalculo(p, g[id] && g[id].calculo); });
            });
            return Promise.all(faltanValores.map(asegurarValores));
        }).then(function () {
            var lista = [], sinCalculo = [];
            (estado.trabajadores || []).forEach(function (t) {
                var filas = [];
                periodos.forEach(function (p) {
                    var reg = mesesDe(p)[t.id];
                    if (!reg) return;
                    var f = ANUAL.filaDesdeCalculo(p, reg.calculo);
                    if (!f) { var r = calcularMes(t, conCuotas(t, reg, p), p); if (r && r.res && r.res.listo) f = ANUAL.filaDesdeResultado(p, r.res); }
                    if (f) filas.push(f); else sinCalculo.push(t.nombre.split(' ')[0] + ' (' + nombrePeriodo(p) + ')');
                });
                if (filas.length) lista.push({ t: t, resumen: ANUAL.resumen(anio, filas) });
            });
            anualDatos = { anio: anio, lista: lista };
            boton.disabled = false;
            dibujarAnualTabla(sinCalculo);
            mensaje(est, sinCalculo.length ? 'error' : '', sinCalculo.length ? 'No se pudieron incluir: ' + sinCalculo.join(', ') + '. Abre esas liquidaciones y guárdalas.' : '');
        });
    });
    function dibujarAnualTabla(sinCalculo) {
        var d = anualDatos, act = d.lista.some(function (x) { return x.resumen.actualizado; });
        $('liq-anual-tabla').innerHTML = d.lista.length ? '<div class="tabla-wrap"><table class="tabla"><caption class="sr-only">Resumen anual por trabajador</caption>' +
            '<thead><tr><th scope="col">Trabajador</th><th scope="col" class="num">Renta afecta</th><th scope="col" class="num">Impuesto retenido</th><th scope="col" class="num ocultar-movil">No gravada</th><th scope="col"><span class="sr-only">Acción</span></th></tr></thead><tbody>' +
            d.lista.map(function (x, i) {
                var t = x.resumen.totales;
                return '<tr><td class="celda-nombre"><strong>' + esc(x.t.nombre) + '</strong><span>' + plural(x.resumen.filas.length, 'mes', 'meses') + '</span></td><td class="num">' + pesos(act ? t.afectaAct : t.rentaAfecta) + '</td><td class="num">' + pesos(act ? t.impuestoAct : t.impuesto) + '</td><td class="num ocultar-movil">' + pesos(act ? t.noGravadaAct : t.noGravada) + '</td>' +
                    '<td><button type="button" class="btn-texto" data-anual="' + i + '">Imprimir</button></td></tr>';
            }).join('') + '</tbody></table></div><div class="anual-acciones"><button type="button" class="btn-texto" id="liq-anual-excel"><span class="material-icons" aria-hidden="true">table_view</span>Planilla para el contador (Excel)</button></div>'
            : '<p class="texto-ayuda">No hay liquidaciones guardadas en ' + d.anio + '.</p>';
        var pie = $('liq-anual-pie');
        pie.hidden = !d.lista.length;
        pie.innerHTML = act ? '<p>Montos actualizados con los factores del SII para ' + d.anio + '. Los totales deben coincidir con lo que declares en la DDJJ 1887.</p>'
            : '<p><strong>Montos sin actualizar.</strong> El SII publica los factores de actualización de ' + d.anio + ' al cerrar el año; con ellos se completa el Certificado N°6 y se declara la DDJJ 1887. Cuando estén cargados en el asistente, este resumen mostrará los montos actualizados. El SII fija cada año el plazo de la DDJJ 1887 (suele vencer en marzo): revísalo en sii.cl.</p>';
    }
    $('liq-anual-tabla').addEventListener('click', function (e) {
        if (e.target.closest('#liq-anual-excel')) {
            bajarArchivoExcel('resumen-anual-' + anualDatos.anio + '.xlsx', function (XLSX) {
                return ANUAL.xlsx({ empresa: estado.empresa, anio: anualDatos.anio }, anualDatos.lista, XLSX);
            });
            return;
        }
        var b = e.target.closest('[data-anual]');
        if (!b) return;
        var x = anualDatos.lista[+b.getAttribute('data-anual')], r = x.resumen, act = r.actualizado;
        var cols = [['mes', 'Mes'], ['rentaBruta', 'Renta bruta (2)'], ['cotizaciones', 'Cotizaciones del trabajador (3)'], ['rentaAfecta', 'Renta afecta (4)'], ['impuesto', 'Impuesto único retenido (5)'], ['noGravada', 'Renta no gravada (8)']]
            .concat(act ? [['factor', 'Factor (10)'], ['afectaAct', 'Renta afecta actualizada (11)'], ['impuestoAct', 'Impuesto actualizado (12)'], ['noGravadaAct', 'No gravada actualizada (15)']] : []);
        var celda = function (v) { return typeof v === 'number' ? (v % 1 ? v.toLocaleString('es-CL') : Math.round(v).toLocaleString('es-CL')) : esc(v || ''); };
        var html = '<section class="pm-hoja libro-hoja"><div class="libro-doc"><h2>' + (act ? 'Certificado de sueldos y otras rentas similares (Modelo N°6)' : 'Resumen anual de remuneraciones') + ' · año ' + r.anio + '</h2>' +
            '<p>' + esc(estado.empresa.razonSocial) + ' · RUT ' + esc(Rut.formatear(estado.empresa.rut)) + ' certifica que pagó a <strong>' + esc(x.t.nombre) + '</strong>, RUT ' + esc(Rut.formatear(x.t.rut)) + ', las siguientes rentas (montos en pesos):</p>' +
            '<table><thead><tr>' + cols.map(function (c) { return '<th scope="col">' + esc(c[1]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            r.filas.map(function (f) { return '<tr>' + cols.map(function (c) { return '<td>' + celda(f[c[0]]) + '</td>'; }).join('') + '</tr>'; }).join('') +
            '</tbody><tfoot><tr>' + cols.map(function (c, i) { return '<td>' + (i === 0 ? 'Totales' : c[0] === 'factor' ? '' : celda(r.totales[c[0]])) + '</td>'; }).join('') + '</tr></tfoot></table>' +
            '<p class="libro-nota">' + (act ? 'Montos actualizados con los factores publicados por el SII. Los totales coinciden con lo informado en la DDJJ 1887.' : 'Montos sin actualizar: el SII publica los factores de actualización del año al cerrarlo; con ellos se completa el Certificado N°6 (columnas 10 a 16). Este resumen no reemplaza ese certificado.') +
            ' Columnas según las instrucciones del SII para el Certificado N°6; las columnas (6) mayor retención, (7) renta exenta y (9) zonas extremas no se usan en el asistente.</p>' +
            '<div class="dc-firmas" style="margin-top:28px">' + esc(estado.empresa.representante || estado.empresa.razonSocial) + '<br>Firma del empleador</div></div></section>';
        var cont = $('print-section'), anterior = document.title;
        cont.classList.add('es-libro');
        cont.innerHTML = html;
        document.title = 'Resumen anual ' + r.anio + ' ' + x.t.nombre;
        var restaurar = function () { cont.classList.remove('es-libro'); document.title = anterior; window.removeEventListener('afterprint', restaurar); };
        window.addEventListener('afterprint', restaurar);
        window.print();
        setTimeout(restaurar, 2000);
    });

    // ---------- Formulario 29: impuesto único retenido (código 48) y boletas de honorarios (código 151) ----------
    var HON = window.CLPymeHonorarios;
    var honCache = {};       // boletas guardadas por periodo
    var honEdit = null;      // { periodo, boletas, cambios } lo que se está editando
    function cargarHonorarios(periodo) {
        return api('honorarios', { query: { periodo: periodo } }).then(function (r) {
            if (sinSesion(r)) return false;
            if (r.ok) honCache[periodo] = r.datos.boletas || [];
            return r.ok;
        });
    }
    function dibujarF29() {
        var caja = $('liq-f29');
        caja.hidden = !(estado && estado.empresa);
        if (caja.hidden) return;
        var p = periodoSel;
        if (!honCache[p]) { cargarHonorarios(p).then(function (ok) { if (ok && periodoSel === p && honCache[p]) dibujarF29(); }); }
        if (!honEdit || honEdit.periodo !== p || !honEdit.cambios) honEdit = { periodo: p, boletas: JSON.parse(JSON.stringify(honCache[p] || [])), cambios: false };
        $('liq-f29-titulo').textContent = 'Para el Formulario 29 de ' + nombrePeriodo(p);
        var guardados = mesesDe(p), regs = Object.keys(guardados).map(function (id) { return guardados[id] && guardados[id].calculo; });
        var imp = L.previred(regs), hon = HON.resumen(honCache[p] || []);
        $('liq-f29-filas').innerHTML =
            '<tr><td>Código 48 · Impuesto único retenido a los trabajadores<small class="bloque-chico">' + (imp.incluidos ? 'De ' + plural(imp.incluidos, 'liquidación guardada', 'liquidaciones guardadas') : 'Guarda las liquidaciones del mes para sumarlo') + '</small></td><td class="num">' + pesos(imp.impuesto) + '</td></tr>' +
            '<tr><td>Código 151 · Retención de boletas de honorarios<small class="bloque-chico">' + (hon.cantidad ? plural(hon.cantidad, 'boleta guardada', 'boletas guardadas') + ', ' + pesos(hon.bruto) + ' brutos' : 'Sin boletas guardadas este mes') + '</small></td><td class="num">' + pesos(hon.retenidoEmpresa) + '</td></tr>';
        $('liq-f29-pie').innerHTML = '<p>Es una ayuda para revisar tu F29, no lo reemplaza: confirma los montos en sii.cl antes de declarar. El F29 se declara y paga hasta el día 12 del mes siguiente, o hasta el 20 si lo haces por internet y emites facturas electrónicas.</p>' +
            (hon.sinTasa ? '<p>Hay boletas de años sin tasa de retención cargada: no se sumaron.</p>' : '');
        pintarBoletas();
    }
    function pintarBoletas() {
        var p = honEdit.periodo, ini = p + '-01', fin = p + '-' + dos(new Date(Date.UTC(+p.slice(0, 4), +p.slice(5, 7), 0)).getUTCDate());
        $('liq-hon-lista').innerHTML = honEdit.boletas.map(function (b, i) {
            return '<div class="lq-row lq-row-hon" data-i="' + i + '">' +
                '<label class="campo-mini hon-nombre">Emitida por<input type="text" maxlength="80" data-hon="nombre" value="' + esc(b.nombre || '') + '" placeholder="Nombre de quien emitió la boleta"></label>' +
                '<label class="campo-mini hon-rut">RUT<input type="text" maxlength="12" data-hon="rut" value="' + esc(b.rut || '') + '" placeholder="12.345.678-9"></label>' +
                '<button type="button" class="lq-x" aria-label="Quitar boleta" data-hon-quitar><span class="material-icons" aria-hidden="true">close</span></button>' +
                '<label class="campo-mini hon-fecha">Fecha<input type="date" data-hon="fecha" min="' + ini + '" max="' + fin + '" value="' + esc(b.fecha || '') + '"></label>' +
                '<label class="campo-mini hon-numero">N° de boleta<input type="text" inputmode="numeric" maxlength="10" data-hon="numero" value="' + (b.numero || '') + '"></label>' +
                '<label class="campo-mini hon-bruto">Monto bruto<input type="text" inputmode="numeric" data-hon="bruto" value="' + (b.bruto ? pesos(b.bruto) : '') + '" placeholder="$0"></label>' +
                '<label class="campo-mini hon-retiene">¿Quién paga la retención?<select data-hon="retiene"><option value="empresa"' + (b.retiene === 'prestador' ? '' : ' selected') + '>Mi empresa (la retengo)</option><option value="prestador"' + (b.retiene === 'prestador' ? ' selected' : '') + '>Quien emitió la boleta</option></select></label>' +
                '<p class="hon-calculo">' + textoBoleta(b) + '</p></div>';
        }).join('');
        $('liq-hon-guardar').hidden = !honEdit.cambios;
        $('liq-hon-agregar').hidden = honEdit.boletas.length >= 60;
    }
    function textoBoleta(b) {
        if (!b.bruto) return '';
        var c = HON.boleta(b);
        if (c.tasa === null) return 'Sin tasa de retención cargada para ese año.';
        if (b.retiene === 'prestador') return 'Pagas <strong>' + pesos(c.liquido) + '</strong>; la retención la paga quien emitió la boleta.';
        return 'Retención ' + pct(c.tasa) + ': <strong>' + pesos(c.retencion) + '</strong> · pagas <strong>' + pesos(c.liquido) + '</strong>';
    }
    function pct(x) { return (Math.round(x * 10000) / 100).toLocaleString('es-CL') + '%'; }
    function leerBoleta(fila) {
        var v = function (k) { return fila.querySelector('[data-hon="' + k + '"]').value; };
        return { fecha: v('fecha'), nombre: v('nombre'), rut: v('rut'), numero: parseInt(v('numero').replace(/\D/g, ''), 10) || 0, bruto: Math.min(MONTO_MAX, parseInt(v('bruto').replace(/\D/g, ''), 10) || 0), retiene: v('retiene') };
    }
    $('liq-hon-lista').addEventListener('input', function (e) {
        var fila = e.target.closest('.lq-row-hon');
        if (!fila || !honEdit) return;
        var i = +fila.getAttribute('data-i');
        honEdit.boletas[i] = leerBoleta(fila);
        honEdit.cambios = true;
        fila.querySelector('.hon-calculo').innerHTML = textoBoleta(honEdit.boletas[i]);
        $('liq-hon-guardar').hidden = false;
    });
    $('liq-hon-lista').addEventListener('change', function (e) {
        var k = e.target.getAttribute('data-hon');
        if (k === 'bruto') { var n = parseInt(e.target.value.replace(/\D/g, ''), 10) || 0; e.target.value = n ? pesos(n) : ''; }
        if (k === 'rut' && Rut && Rut.valido(e.target.value)) e.target.value = Rut.formatear(e.target.value);
        if (k === 'retiene') { var fila = e.target.closest('.lq-row-hon'); fila.querySelector('.hon-calculo').innerHTML = textoBoleta(honEdit.boletas[+fila.getAttribute('data-i')]); }
    });
    $('liq-hon-lista').addEventListener('click', function (e) {
        var b = e.target.closest('[data-hon-quitar]');
        if (!b || !honEdit) return;
        honEdit.boletas.splice(+b.closest('.lq-row-hon').getAttribute('data-i'), 1);
        honEdit.cambios = true;
        pintarBoletas();
    });
    $('liq-hon-agregar').addEventListener('click', function () {
        if (!honEdit) return;
        var hoy = hoyIso(), fecha = hoy.slice(0, 7) === honEdit.periodo ? hoy : honEdit.periodo + '-01';
        honEdit.boletas.push({ fecha: fecha, nombre: '', rut: '', numero: 0, bruto: 0, retiene: 'empresa' });
        honEdit.cambios = true;
        pintarBoletas();
        var ult = $('liq-hon-lista').querySelector('.lq-row-hon:last-child input[data-hon="nombre"]');
        if (ult) ult.focus();
    });
    $('liq-hon-guardar').addEventListener('click', function () {
        if (!honEdit) return;
        var p = honEdit.periodo, est = $('liq-hon-estado'), boton = this;
        mensaje(est, '', 'Guardando…');
        boton.disabled = true;
        api('honorarios', { metodo: 'PUT', query: { periodo: p }, cuerpo: { boletas: honEdit.boletas } }).then(function (r) {
            boton.disabled = false;
            if (sinSesion(r)) return;
            if (!r.ok) { mensaje(est, 'error', r.datos.error || 'No pudimos guardar las boletas.'); return; }
            honCache[p] = r.datos.boletas || [];
            honEdit = null;
            dibujarF29();
            mensaje(est, 'ok', 'Guardamos las boletas de ' + nombrePeriodo(p) + '.');
        });
    });

    // /app/liquidaciones/<id>: abre el editor de esa persona en el mes de la barra
    function rutaLiquidaciones(id) {
        dibujarLiquidaciones();
        if (!id) { if (editando) cerrarMes(); return; }
        if (!trabajadorPorId(id)) { navegar('liquidaciones', { reemplazar: true }); return; }
        var abrir = function () { if (vistaActual === 'liquidaciones' && rutaActual() === 'liquidaciones/' + id) abrirMes(id); };
        if (mesesCache[periodoSel]) abrir(); else cargarMeses(periodoSel).then(function () { dibujarLiquidaciones(); abrir(); });
    }

    // --- editor de un mes ---
    function listaFilas(path) {
        var ph = document.querySelector('[data-lista="' + path + '"]').getAttribute('data-ph');
        return (editando.mes[path] || []).map(function (it) {
            return '<div class="lq-row"><input type="text" maxlength="60" aria-label="Concepto" placeholder="' + esc(ph) + '" data-campo="nombre" value="' + esc(it.nombre) + '">' +
                '<input type="text" inputmode="numeric" aria-label="Monto" placeholder="$0" data-campo="monto" value="' + (it.monto ? pesos(it.monto) : '') + '">' +
                '<button type="button" class="lq-x" aria-label="Quitar" data-quitar><span class="material-icons" aria-hidden="true">close</span></button></div>';
        }).join('');
    }
    function pintarListas() {
        Array.prototype.forEach.call($('pm-liq-form').querySelectorAll('[data-lista]'), function (c) { c.innerHTML = listaFilas(c.getAttribute('data-lista')); });
    }
    function leerLista(cont) {
        return Array.prototype.map.call(cont.querySelectorAll('.lq-row'), function (f) {
            return { nombre: f.querySelector('[data-campo="nombre"]').value, monto: Math.min(MONTO_MAX, parseInt(f.querySelector('[data-campo="monto"]').value.replace(/\D/g, ''), 10) || 0) };
        });
    }
    function leerMesForm() {
        var o = recoger($('pm-liq-form')), m = editando.mes;
        // Los topes son los que acepta el servidor: así un error de tipeo no impide guardar
        ['diasTrabajados', 'diasLicencia'].forEach(function (k) { m[k] = Math.min(30, numero(o[k])); });
        ['gratificacionMonto', 'comisiones', 'tratos', 'viaticos', 'asignacionFamiliar', 'apvMonto', 'anticipo', 'creditoCCAF', 'cuotaSindical'].forEach(function (k) { m[k] = Math.min(MONTO_MAX, numero(o[k])); });
        m.horasExtra = Math.min(300, decimal(o.horasExtra));
        m.gratificacion = o.gratificacion;
        m.apvRegimen = o.apvRegimen;
        m.scModo = o.scModo === 'no' ? 'no' : 'calcular';
    }
    function visibilidadMes() {
        var m = editando.mes;
        Array.prototype.forEach.call($('pm-liq-form').querySelectorAll('[data-si]'), function (el) {
            var c = el.getAttribute('data-si');
            var variable = (m.comisiones || 0) + (m.tratos || 0) > 0;
            el.hidden = !((c === 'grat-manual' && m.gratificacion === 'manual') || (c === 'apv' && m.apvMonto > 0) ||
                (c === 'sc' && variable) || (c === 'sc-calcular' && variable && m.scModo !== 'no'));
        });
    }

    function abrirMes(id) {
        var t = trabajadorPorId(id);
        if (!t) return;
        var reg = mesesDe(periodoSel)[id], nota = '';
        var mes = reg ? JSON.parse(JSON.stringify(reg)) : L.mesBase(t, periodoSel);
        mes.cuotasPrestamo = cuotasVigentes(t, reg, periodoSel);
        if (!reg && mes.diasTrabajados < 30) nota = 'Pusimos ' + mes.diasTrabajados + ' días trabajados según su fecha de ingreso o de término de contrato y sus licencias o permisos sin goce (mes de 30 días). Confírmalo.';
        if (reg && !reg.emitida) {
            // Las licencias y permisos vienen de la ficha: si cambiaron desde que se guardó el mes, se vuelven a proponer los días
            var ausFicha = AUS.delMes(t.ausencias, periodoSel).slice(0, 10);
            if (JSON.stringify(ausFicha) !== JSON.stringify(mes.ausencias || [])) {
                mes.ausencias = ausFicha;
                mes.diasTrabajados = L.diasPropuestos(t, periodoSel);
                mes.diasLicencia = AUS.diasLicencia(t.ausencias, periodoSel);
                nota = 'Cambiaron las licencias o permisos de la ficha: pusimos ' + mes.diasTrabajados + ' días trabajados y ' + mes.diasLicencia + ' de licencia. Confírmalo y guarda el mes.';
            }
        }
        editando = { id: id, t: t, mes: mes, nota: nota, guardado: !!reg };
        llenar($('pm-liq-form'), mes);
        pintarListas();
        dibujarAusenciasMes();
        dibujarCuotasMes();
        dibujarEnlaceMes();
        visibilidadMes();
        $('pm-liq-editor-titulo').textContent = t.nombre + ' · ' + mayuscula(nombrePeriodo(periodoSel));
        $('pm-liq-quitar').hidden = !reg;
        dibujarEmitirMes();
        mensaje($('pm-liq-editor-estado'), '', '');
        // Primer trabajador recién agregado: arriba del formulario, el líquido ya calculado, «Guardar el mes» y la casilla de avisos
        var primera = !!(bienvenidaMes && bienvenidaMes.id === id && !reg);
        $('pm-liq-bienvenida').hidden = !primera;
        if (primera) {
            $('pm-liq-bienvenida-liquido').textContent = '…';
            $('pm-liq-bienvenida-guardar').hidden = false;
            $('pm-liq-bienvenida-avisos').checked = false;
            $('pm-liq-bienvenida-avisos').disabled = !!ejemplo;
            $('pm-liq-bienvenida-avisos').parentNode.hidden = !!ejemplo;
            mensaje($('pm-liq-bienvenida-estado'), '', '');
        }
        bienvenidaMes = null;
        $('pm-liq-editor').hidden = false;
        dibujarLiquidaciones();
        vistaPrevia();
        $('pm-liq-editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    function cerrarMes() { editando = null; $('pm-liq-editor').hidden = true; $('pm-liq-bienvenida').hidden = true; }
    $('pm-liq-bienvenida-guardar').addEventListener('click', function () { $('pm-liq-guardar').click(); });
    $('pm-liq-bienvenida-ver').addEventListener('click', function (ev) { ev.preventDefault(); $('pm-liq-doc').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    // Casilla opcional de avisos por correo (la misma preferencia de «Mi cuenta», apagada por defecto)
    $('pm-liq-bienvenida-avisos').addEventListener('change', function () {
        var cb = this, activo = cb.checked, est = $('pm-liq-bienvenida-estado');
        if (ejemplo) { cb.checked = false; return; }
        cb.disabled = true;
        mensaje(est, '', 'Guardando…');
        api('avisos-correo', { metodo: 'PUT', cuerpo: { activo: activo } }).then(function (r) {
            cb.disabled = false;
            if (sinSesion(r)) return;
            if (!r.ok) { cb.checked = !activo; mensaje(est, 'error', r.datos.error || 'No pudimos guardar tu preferencia.'); return; }
            mensaje(est, 'ok', activo ? 'Listo: te avisaremos a ' + estado.cuenta.email + '.' : 'Listo: no te enviaremos avisos por correo.');
        });
    });

    // «Marcar emitida» junto a «Guardar el mes»: aparece cuando el mes ya está guardado y explica qué significa
    function dibujarEmitirMes() {
        var b = $('pm-liq-emitir'), ay = $('pm-liq-emitir-ayuda'), ver = !!(editando && editando.guardado);
        b.hidden = !ver;
        ay.hidden = !ver;
        if (!ver) return;
        var em = editando.mes.emitida;
        b.innerHTML = '<span class="material-icons" aria-hidden="true">' + (em ? 'undo' : 'task_alt') + '</span>' + (em ? 'Quitar marca de emitida' : 'Marcar emitida');
        ay.textContent = em
            ? 'Emitida el ' + fechaCortaAnio(em) + ': ya se la entregaste o enviaste a ' + editando.t.nombre + '.'
            : 'Emitida quiere decir que ya se la entregaste o enviaste a ' + editando.t.nombre + '. Puedes quitar la marca después.';
    }

    // Cuotas del mes: las de la ficha mientras la liquidación no esté emitida; una vez emitida, las que se guardaron con ella
    function cuotasVigentes(t, reg, periodo) { return reg && reg.emitida ? (reg.cuotasPrestamo || []) : L.cuotasDelMes(t, periodo); }
    function conCuotas(t, reg, periodo) { return Object.assign({}, reg, { cuotasPrestamo: cuotasVigentes(t, reg, periodo) }); }

    function dibujarCuotasMes() {
        var caja = $('pm-liq-cuotas'), t = editando.t, m = editando.mes, emitida = !!m.emitida, p = periodoSel;
        var cuotas = m.cuotasPrestamo || [];
        var pausados = emitida ? [] : (t.prestamos || []).filter(function (x) { return (x.pausas || []).indexOf(p) >= 0; });
        if (!cuotas.length && !pausados.length) { caja.hidden = true; caja.innerHTML = ''; return; }
        var ruta = 'trabajadores/' + t.id + '/prestamos';
        var html = '<p class="lq-help">Cuotas de préstamos de este mes (<a href="/app/' + esc(ruta) + '" data-ruta="' + esc(ruta) + '">ver préstamos</a>):</p><div class="cuotas-lista">';
        cuotas.forEach(function (c) {
            html += '<div class="cuota-fila"><span><strong>' + esc(c.nombre) + '</strong><small>Cuota ' + c.numero + ' de ' + c.de + '</small></span><span class="mono">' + pesos(c.monto) + '</span>' +
                (emitida ? '' : '<button type="button" class="btn-texto" data-cuota="pausar" data-id="' + esc(c.id) + '">Postergar</button>') + '</div>';
        });
        pausados.forEach(function (x) {
            html += '<div class="cuota-fila cuota-pausada"><span><strong>' + esc(x.concepto) + '</strong><small>Postergada: pasa al final del préstamo</small></span><span class="mono">$0</span>' +
                '<button type="button" class="btn-texto" data-cuota="reanudar" data-id="' + esc(x.id) + '">Descontar</button></div>';
        });
        html += '</div>';
        if (emitida) html += '<p class="lq-help">La liquidación está emitida: las cuotas quedan como se emitieron.</p>';
        caja.innerHTML = html;
        caja.hidden = false;
    }
    $('pm-liq-cuotas').addEventListener('click', function (e) {
        var b = e.target.closest('[data-cuota]');
        if (!b || !editando) return;
        var t = editando.t, id = b.getAttribute('data-id'), p = periodoSel, pausar = b.getAttribute('data-cuota') === 'pausar', est = $('pm-liq-editor-estado');
        var lista = (t.prestamos || []).map(function (x) {
            if (x.id !== id) return x;
            var pz = (x.pausas || []).filter(function (y) { return y !== p; });
            if (pausar) pz.push(p);
            return Object.assign({}, x, { pausas: pz });
        });
        b.disabled = true;
        guardarPrestamos(t, lista, est).then(function (ok) {
            if (!editando || periodoSel !== p) return;
            if (!ok) { b.disabled = false; return; }
            editando.mes.cuotasPrestamo = L.cuotasDelMes(editando.t, p);
            dibujarCuotasMes();
            vistaPrevia();
            mensaje(est, '', (pausar ? 'Postergamos la cuota al final del préstamo.' : 'La cuota vuelve a descontarse este mes.') + (editando.guardado ? ' Guarda el mes para que la liquidación quede con el cambio.' : ''));
        });
    });

    // Vacaciones registradas que tocan el mes (para la semana corrida no cuentan como días que debió trabajar)
    function vacacionesDelMes(id, periodo) {
        var ini = periodo + '-01', fin = periodo + '-31';
        return vacDe(id).filter(function (v) { return v.tipo === 'periodo' && v.desde && v.hasta && v.desde <= fin && v.hasta >= ini; });
    }
    // El mes con la semana corrida calculada (art. 45). Una liquidación emitida queda con el monto con que se emitió.
    function conSemanaCorrida(t, mes, periodo) {
        if (mes.emitida) return { mes: mes, sc: null };
        var sc = L.semanaCorridaMes(t, mes, periodo, { esFeriado: F.esFeriado, vacaciones: vacacionesDelMes(t.id, periodo) });
        return { mes: Object.assign({}, mes, { semanaCorrida: sc.monto, semanaCorridaDetalle: sc.detalle }), sc: sc };
    }

    // Calcula con el motor del generador de liquidaciones; devuelve { res, val, sc } o null si faltan los valores del mes
    function calcularMes(t, mes, periodo) {
        var val = VAL[periodo];
        if (!val) { cargarValores(periodo); return null; }
        if (val.estado !== 'ok') return null;
        var tasaMutual = estado && estado.empresa ? estado.empresa.tasaMutual : 0;
        var c = conSemanaCorrida(t, mes, periodo);
        try {
            var res = E.calcular({ trabajador: t, mes: c.mes, periodo: periodo, tasaMutual: tasaMutual }, val.mes);
            if (c.sc && c.sc.error) {
                res.avisos.push({ nivel: 'error', texto: 'No pudimos calcular la semana corrida: ' + c.sc.error });
                res.listo = false;
            }
            return { res: res, val: val, sc: c.sc };
        } catch (err) { return { error: err.message }; }
    }

    // --- liquidación compartida por enlace ---
    var enlacesCache = {};   // periodo → { trabajadorId: { creado, vence, primeraVista, ultimaVista, vistas } }
    var enlaceNuevo = null;  // { id, periodo, enlace } recién creado (el enlace completo solo se conoce al crearlo)
    function cargarEnlaces(periodo) {
        return api('enlaces-liquidacion', { query: { periodo: periodo } }).then(function (r) {
            if (sinSesion(r) || !r.ok) return false;
            var mapa = {};
            (r.datos.enlaces || []).forEach(function (e) { mapa[e.trabajadorId] = e; });
            enlacesCache[periodo] = mapa;
            return true;
        });
    }
    function dibujarEnlaceMes() {
        var caja = $('pm-liq-enlace'), cuerpo = $('pm-liq-enlace-cuerpo');
        if (!editando) return;
        caja.hidden = false;
        var id = editando.id, p = periodoSel;
        if (!editando.guardado) { cuerpo.innerHTML = '<p class="lq-help">Guarda el mes para poder compartir la liquidación con un enlace.</p>'; return; }
        if (!enlacesCache[p]) { cuerpo.innerHTML = '<p class="lq-help">Revisando…</p>'; cargarEnlaces(p).then(function () { if (editando && editando.id === id && periodoSel === p) dibujarEnlaceMes(); }); return; }
        var e = enlacesCache[p][id], nuevo = enlaceNuevo && enlaceNuevo.id === id && enlaceNuevo.periodo === p ? enlaceNuevo.enlace : '';
        var html = '<div class="enlace-caja"><p class="lq-help">Crea un enlace para que ' + esc(editando.t.nombre.split(' ')[0]) + ' vea su liquidación desde el celular y envíaselo tú (WhatsApp, correo). Muestra la liquidación guardada de este mes; si la cambias, el enlace muestra la versión nueva. Vence a los 60 días y puedes anularlo. Si la persona la pide en papel, imprímela.</p>';
        if (e) {
            var vence = e.vence.slice(0, 10) < hoyIso() ? 'venció' : 'vence el ' + fechaLarga(e.vence.slice(0, 10));
            html += (nuevo ? '<div class="enlace-fila"><input type="text" readonly id="pm-enlace-url" value="' + esc(nuevo) + '" aria-label="Enlace para el trabajador"><button type="button" class="btn btn-chico" data-enlace="copiar">Copiar</button></div>' : '') +
                '<p class="lq-help">Enlace creado el ' + esc(fechaLarga(e.creado.slice(0, 10))) + ', ' + esc(vence) + '. ' +
                (e.vistas ? 'Abierto por primera vez el ' + esc(fechaLarga(e.primeraVista.slice(0, 10))) + (e.vistas > 1 ? ' (' + plural(e.vistas, 'vez', 'veces') + ', la última el ' + esc(fechaLarga(e.ultimaVista.slice(0, 10))) + ')' : '') + '.' : 'Todavía no se abre.') +
                ' Un revisor automático de enlaces del correo o de la mensajería también cuenta como apertura: no es firma ni aceptación.</p>' +
                '<div class="acciones-pila acciones-fila"><button type="button" class="btn-texto" data-enlace="crear">' + (nuevo ? 'Crear otro' : 'Crear un enlace nuevo') + '</button><button type="button" class="btn-texto lq-danger" data-enlace="anular">Anular el enlace</button></div>';
            if (!nuevo) html += '<p class="lq-help">Por seguridad, el enlace completo solo se muestra al crearlo. Si lo perdiste, crea uno nuevo (el anterior deja de servir).</p>';
        } else {
            html += '<div><button type="button" class="btn btn-chico" data-enlace="crear"><span class="material-icons" aria-hidden="true">link</span>Crear enlace</button></div>';
        }
        cuerpo.innerHTML = html + '<p class="lq-estado" id="pm-enlace-estado" role="status"></p></div>';
    }
    $('pm-liq-enlace-cuerpo').addEventListener('click', function (e) {
        var b = e.target.closest('[data-enlace]');
        if (!b || !editando) return;
        var accion = b.getAttribute('data-enlace'), id = editando.id, p = periodoSel, est = $('pm-enlace-estado');
        if (accion === 'copiar') {
            var inp = $('pm-enlace-url');
            (navigator.clipboard ? navigator.clipboard.writeText(inp.value) : Promise.reject()).then(function () { mensaje(est, 'ok', 'Copiado.'); }, function () { inp.select(); mensaje(est, '', 'Selecciónalo y cópialo.'); });
            return;
        }
        var ir = function () {
            b.disabled = true;
            api('enlace-liquidacion', { metodo: accion === 'crear' ? 'POST' : 'DELETE', query: { trabajador: id, periodo: p } }).then(function (r) {
                b.disabled = false;
                if (sinSesion(r)) return;
                if (!r.ok) { mensaje(est, 'error', r.datos.error || 'No pudimos hacerlo.'); return; }
                enlaceNuevo = accion === 'crear' ? { id: id, periodo: p, enlace: r.datos.enlace } : null;
                cargarEnlaces(p).then(function () { if (editando && editando.id === id) { dibujarEnlaceMes(); mensaje($('pm-enlace-estado'), 'ok', accion === 'crear' ? 'Enlace creado. Cópialo y envíaselo.' : 'Anulamos el enlace: ya no sirve.'); } });
            });
        };
        if (accion === 'anular') confirmar('¿Anular el enlace?', 'Quien lo tenga ya no podrá ver la liquidación.', 'Anular').then(function (si) { if (si) ir(); });
        else if (accion === 'crear' && enlacesCache[p] && enlacesCache[p][id]) confirmar('¿Crear un enlace nuevo?', 'El anterior deja de servir.', 'Crear').then(function (si) { if (si) ir(); });
        else ir();
    });

    // --- licencias y permisos del mes: vienen de la ficha ---
    function dibujarAusenciasMes() {
        var lista = editando.mes.ausencias || [], ruta = 'trabajadores/' + editando.t.id + '/ausencias';
        $('pm-liq-aus-resumen').innerHTML = (lista.length
            ? 'Licencias y permisos del mes: ' + lista.map(function (a) { return esc(AUS.TIPOS[a.tipo].toLowerCase()) + ' del ' + esc(rangoAus(a)); }).join('; ') + '. '
            : 'Sin licencias ni permisos registrados este mes. ') +
            (editando.mes.emitida ? '' : '<a href="/app/' + esc(ruta) + '" data-ruta="' + esc(ruta) + '">' + (lista.length ? 'Ver o cambiar' : 'Registrar una licencia o un permiso') + '</a>');
    }

    // Resumen de la semana corrida bajo sus campos: de dónde sale el monto
    function dibujarSemanaCorrida(sc, m) {
        var caja = $('pm-liq-sc');
        if (m && m.emitida) {
            caja.innerHTML = '<p>La liquidación está emitida: la semana corrida queda como se emitió' + (m.semanaCorrida ? ', <strong>' + pesos(m.semanaCorrida) + '</strong>' + (m.semanaCorridaDetalle ? ' (' + esc(m.semanaCorridaDetalle) + ')' : '') : ' (sin semana corrida)') + '. Quita la marca de emitida para recalcularla.</p>';
            return;
        }
        if (!sc || !sc.aplica) { caja.innerHTML = ''; return; }
        if (sc.error) { caja.innerHTML = '<p>' + esc('No pudimos calcularla: ' + sc.error) + '</p>'; return; }
        var r = sc.calculo, html = '';
        if (r.divisor > 0) {
            html += '<p>Semana corrida: <strong>' + pesos(r.monto) + '</strong></p>' +
                '<p class="sc-nota">' + pesos(r.variable) + ' de comisiones y tratos ÷ ' + plural(r.divisor, 'día', 'días') + ' que debió trabajar = <span class="mono">' + pesos(r.promedioDiario) + '</span> por día, × ' + plural(r.multiplicador, 'domingo o festivo', 'domingos y festivos') + '.</p>';
        } else {
            html += '<p>No corresponde semana corrida este mes: no hubo días que debiera trabajar (licencia, permiso o vacaciones todo el período).</p>';
        }
        var fuera = [];
        if (r.habilesAusencia) fuera.push(plural(r.habilesAusencia, 'día hábil', 'días hábiles'));
        if (r.descansoAusencia) fuera.push(plural(r.descansoAusencia, 'domingo o festivo', 'domingos o festivos'));
        if (fuera.length) html += '<p class="sc-nota">No se contaron ' + fuera.join(' ni ') + ' de licencias, permisos o vacaciones.</p>';
        if (r.festivosSabado.length) html += '<p class="sc-nota">El festivo del ' + r.festivosSabado.map(fechaCorta).join(' y del ') + ' cae en sábado, fuera de una jornada de lunes a viernes: no se paga como semana corrida.</p>';
        html += '<p class="sc-nota">Se usa el promedio del mes, como lo hacen los software de remuneraciones. La Dirección del Trabajo la calcula semana a semana (Ord. 833 de 2024): si las comisiones cambian mucho entre semanas, revisa el cálculo semanal con tu contador.</p>';
        caja.innerHTML = html;
    }

    function vistaPrevia() {
        if (!editando || !estado || !estado.empresa) return;
        var doc = $('pm-liq-doc'), avisos = $('pm-liq-avisos'), m = editando.mes, val = VAL[periodoSel];
        var r = calcularMes(editando.t, m, periodoSel);
        // La semana corrida no depende de la UF ni la UTM: se muestra aunque esos valores aún se estén consultando
        dibujarSemanaCorrida(r && !r.error ? r.sc : conSemanaCorrida(editando.t, m, periodoSel).sc, m);
        if (!r || r.error) {
            doc.innerHTML = '<p class="' + (r && r.error ? 'lqd-error' : 'lqd-cargando') + '">' + esc(r && r.error ? r.error : val && val.estado === 'error' ? (val.mensaje || 'No se pudieron obtener los valores del mes.') : 'Consultando la UF y la UTM de ' + nombrePeriodo(periodoSel) + '…') + '</p>';
            doc.classList.remove('lqd-pagada');
            avisos.innerHTML = '';
            $('pm-liq-imprimir').disabled = true;
            return;
        }
        var pagada = tienePase();
        doc.innerHTML = DOC.documento(estado.empresa, editando.t, m, r.res, { periodo: periodoSel, pagada: pagada, fuentes: r.val.fuentes });
        doc.classList.toggle('lqd-pagada', pagada);
        var lista = [];
        if (editando.nota) lista.push({ nivel: 'aviso', texto: editando.nota });
        var propuestos = L.diasPropuestos(editando.t, periodoSel);
        if ((m.ausencias || []).length && !m.emitida && m.diasTrabajados !== propuestos) lista.push({ nivel: 'aviso', texto: 'Con las licencias y permisos sin goce registrados, los días a pagar serían ' + propuestos + ' (mes de 30 días) y «Días trabajados» dice ' + m.diasTrabajados + '. Los días de licencia los cubre el subsidio, no el empleador. Revísalo.' });
        if (m.gratificacion === 'manual' && !m.gratificacionMonto) lista.push({ nivel: 'aviso', texto: 'La gratificación es de monto fijo pactado: indica el monto, o cambia a «Legal mensual» o «No se paga este mes».' });
        r.res.avisos.forEach(function (a) { lista.push(a); });
        if (r.res.empleador) r.res.empleador.avisos.forEach(function (a) { lista.push(a); });
        dibujarCosto(r.res);
        avisos.innerHTML = lista.map(function (a) {
            var icono = a.nivel === 'error' ? 'error' : a.nivel === 'aviso' ? 'warning' : 'info';
            return '<div class="lq-aviso lq-aviso-' + a.nivel + '"><span class="material-icons" aria-hidden="true">' + icono + '</span><p>' + esc(a.texto) + '</p></div>';
        }).join('');
        $('pm-liq-imprimir').disabled = !r.res.listo;
        if (!$('pm-liq-bienvenida').hidden) $('pm-liq-bienvenida-liquido').textContent = pesos(r.res.liquido);
    }

    // Costo del trabajador para la empresa: lo bruto más las cotizaciones de cargo del empleador
    function dibujarCosto(res) {
        var caja = $('pm-liq-costo'), e = res && res.empleador;
        caja.hidden = !e;
        if (!e) return;
        $('pm-liq-costo-cuerpo').innerHTML = '<dl class="detalle-dl costo-dl">' +
            '<div><dt>Total de haberes<small>Lo que gana el trabajador antes de descuentos</small></dt><dd class="mono">' + pesos(res.totalHaberes) + '</dd></div>' +
            e.lineas.map(function (l) { return '<div><dt>' + esc(l.concepto) + '<small>' + esc(l.detalle) + '</small></dt><dd class="mono">' + pesos(l.monto) + '</dd></div>'; }).join('') +
            '<div class="costo-total"><dt>Costo total del mes</dt><dd class="mono">' + pesos(e.costoTotal) + '</dd></div></dl>' +
            '<p class="texto-ayuda">Las cotizaciones del empleador no se descuentan al trabajador ni aparecen en su liquidación. Es una estimación con las tasas de Previred del mes: el monto exacto lo calcula Previred al declarar.</p>';
    }

    $('pm-liq-form').addEventListener('input', function (e) {
        if (!editando) return;
        var el = e.target;
        if (el.hasAttribute('data-campo')) { var c = el.closest('[data-lista]'); editando.mes[c.getAttribute('data-lista')] = leerLista(c); }
        else if (el.hasAttribute('data-k')) leerMesForm();
        else return;
        visibilidadMes();
        vistaPrevia();
    });
    $('pm-liq-form').addEventListener('change', function (e) {
        var el = e.target;
        if (el.getAttribute('data-campo') === 'monto') { var v = parseInt(el.value.replace(/\D/g, ''), 10) || 0; el.value = v ? pesos(v) : ''; }
    });
    $('pm-liq-form').addEventListener('click', function (e) {
        if (!editando) return;
        var add = e.target.closest('[data-agregar]');
        if (add) {
            var path = add.getAttribute('data-agregar');
            editando.mes[path] = (editando.mes[path] || []).concat([{ nombre: '', monto: 0 }]).slice(0, 8);
            pintarListas();
            var ult = $('pm-liq-form').querySelector('[data-lista="' + path + '"] .lq-row:last-child input');
            if (ult) ult.focus();
            return;
        }
        var quitar = e.target.closest('[data-quitar]');
        if (quitar) {
            var fila = quitar.closest('.lq-row'), cont = fila.parentNode, p = cont.getAttribute('data-lista');
            editando.mes[p].splice(Array.prototype.indexOf.call(cont.children, fila), 1);
            pintarListas();
            vistaPrevia();
        }
    });
    $('pm-liq-form').addEventListener('submit', function (e) { e.preventDefault(); });
    $('pm-liq-cerrar').addEventListener('click', function () { cerrarMes(); navegar('liquidaciones', { reemplazar: true, sinScroll: true }); });

    // Guarda un mes (con el resultado calculado si hay valores del mes) y actualiza la memoria local
    function guardarRegistro(id, mes, periodoForzado) {
        var t = trabajadorPorId(id), periodo = periodoForzado || periodoSel, previo = mesesDe(periodo)[id];
        // Las cuotas se toman de la ficha, salvo al editar una liquidación que ya estaba emitida (quedan las emitidas)
        if (t && !(previo && previo.emitida && mes.emitida)) mes = Object.assign({}, mes, { cuotasPrestamo: L.cuotasDelMes(t, periodo) });
        if (t && !(previo && previo.emitida && mes.emitida)) mes = Object.assign({}, mes, { ausencias: AUS.delMes(t.ausencias, periodo).slice(0, 10) });
        if (t) mes = conSemanaCorrida(t, mes, periodo).mes;
        var c = t ? calcularMes(t, mes, periodo) : null;
        var cuerpo = Object.assign({}, mes, { calculo: c && c.res ? (c.res.listo ? L.resumen(c.res, c.val.mes, t) : null) : (mes.calculo || null) });
        return api('mes', { metodo: 'PUT', query: { trabajador: id, periodo: periodo }, cuerpo: { mes: cuerpo } }).then(function (r) {
            if (r.ok) { mesesCache[periodo] = mesesCache[periodo] || {}; mesesCache[periodo][id] = r.datos.mes; estudioCache = {}; resumenEmpresasCache = {}; actividadCache = null; }
            return r;
        });
    }

    $('pm-liq-guardar').addEventListener('click', function () {
        if (!editando) return;
        var id = editando.id, est = $('pm-liq-editor-estado');
        if (finanzasUI && finanzasUI.cierrePendiente()) { mensaje(est, 'error', 'Estamos cargando el cierre del mes desde tu cuenta. Intenta de nuevo en un momento.'); return; }
        if (finanzasUI && finanzasUI.estaCerrado(periodoSel)) {
            mensaje(est, 'error', 'Este período está cerrado tributariamente por tu contador. Solicita su reapertura en «Mi Contador» antes de modificar liquidaciones.');
            return;
        }
        // Con el recuadro de la primera liquidación a la vista, el resultado se muestra también ahí (es donde se pulsó)
        var bienv = $('pm-liq-bienvenida').hidden ? null : $('pm-liq-bienvenida-estado');
        mensaje(est, '', 'Guardando…');
        guardarRegistro(id, editando.mes).then(function (r) {
            if (sinSesion(r)) return;
            if (!r.ok) {
                var error = (r.datos.errores ? Object.keys(r.datos.errores).map(function (k) { return r.datos.errores[k]; }).join(' ') : r.datos.error) || 'No pudimos guardar.';
                mensaje(est, 'error', error);
                if (bienv) mensaje(bienv, 'error', error);
                return;
            }
            if (bienv) {
                $('pm-liq-bienvenida-guardar').hidden = true;
                mensaje(bienv, 'ok', 'Guardada. Lo que sigue: imprímela o crea un enlace (botones bajo el formulario), entrégasela a ' + editando.t.nombre + ' y márcala como emitida.');
            }
            editando.mes = JSON.parse(JSON.stringify(r.datos.mes));
            editando.guardado = true;
            dibujarCuotasMes();
            dibujarEnlaceMes();
            $('pm-liq-quitar').hidden = false;
            dibujarEmitirMes();
            mensaje(est, 'ok', editando.mes.emitida ? 'Guardado.' : 'Guardado. Lo que sigue: imprímela o crea un enlace, entrégasela a ' + editando.t.nombre + ' y márcala como emitida.');
            registrarPrimeraLiquidacion('editor');
            dibujarLiquidaciones();
            dibujarPendientes();
            if (finanzasUI) finanzasUI.redibujarVistaActiva();
        });
    });
    $('pm-liq-emitir').addEventListener('click', function () {
        if (!editando || !editando.guardado) return;
        var id = editando.id, nombre = editando.t.nombre, est = $('pm-liq-editor-estado'), fecha = editando.mes.emitida ? '' : hoyIso();
        if (finanzasUI && finanzasUI.cierrePendiente()) { mensaje(est, 'error', 'Estamos cargando el cierre del mes desde tu cuenta. Intenta de nuevo en un momento.'); return; }
        if (finanzasUI && finanzasUI.estaCerrado(periodoSel)) {
            mensaje(est, 'error', 'Este período está cerrado tributariamente por tu contador. Solicita su reapertura en «Mi Contador» antes de modificar liquidaciones.');
            return;
        }
        mensaje(est, '', 'Guardando…');
        // Guarda lo que está en el editor junto con la marca, igual que «Guardar el mes»
        guardarRegistro(id, Object.assign({}, editando.mes, { emitida: fecha })).then(function (r) {
            if (sinSesion(r)) return;
            if (!r.ok) { mensaje(est, 'error', (r.datos.errores ? Object.keys(r.datos.errores).map(function (k) { return r.datos.errores[k]; }).join(' ') : r.datos.error) || 'No pudimos guardar.'); return; }
            if (!editando || editando.id !== id) return;
            editando.mes = JSON.parse(JSON.stringify(r.datos.mes));
            if (fecha) ultimasImpresas = ultimasImpresas.filter(function (x) { return x !== id; });
            dibujarEmitirMes();
            dibujarCuotasMes();
            dibujarEnlaceMes();
            vistaPrevia();
            registrarPrimeraLiquidacion('editor');
            dibujarLiquidaciones();
            dibujarPendientes();
            if (finanzasUI) finanzasUI.redibujarVistaActiva();
            mensaje(est, 'ok', fecha
                ? 'Guardamos la liquidación de ' + nombre + ' y la marcamos como emitida. Lo que sigue: pagar las cotizaciones del mes en Previred; el monto estimado está en «Para pagar en Previred», en esta misma página.'
                : 'Quitamos la marca de emitida.');
        });
    });
    $('pm-liq-quitar').addEventListener('click', function () {
        if (!editando) return;
        if (finanzasUI && finanzasUI.cierrePendiente()) { mensaje($('pm-liq-editor-estado'), 'error', 'Estamos cargando el cierre del mes desde tu cuenta. Intenta de nuevo en un momento.'); return; }
        if (finanzasUI && finanzasUI.estaCerrado(periodoSel)) {
            mensaje($('pm-liq-editor-estado'), 'error', 'Este período está cerrado tributariamente por tu contador. No se pueden eliminar liquidaciones cerradas.');
            return;
        }
        var id = editando.id, periodo = periodoSel;
        confirmar('¿Quitar la liquidación de ' + nombrePeriodo(periodo) + ' de ' + editando.t.nombre + '?', 'Se borran los datos guardados de ese mes. No se puede deshacer.', 'Quitar liquidación').then(function (si) {
            if (!si) return;
            api('mes', { metodo: 'DELETE', query: { trabajador: id, periodo: periodo } }).then(function (r) {
                if (sinSesion(r)) return;
                if (!r.ok) { mensaje($('pm-liq-editor-estado'), 'error', r.datos.error || 'No pudimos quitarla.'); return; }
                if (mesesCache[periodo]) delete mesesCache[periodo][id];
                cerrarMes();
                navegar('liquidaciones', { reemplazar: true, sinScroll: true });
                dibujarPendientes();
                if (finanzasUI) finanzasUI.redibujarVistaActiva();
                mensaje($('pm-liq-estado'), 'ok', 'Quitamos esa liquidación.');
            });
        });
    });

    // --- lista del mes ---
    $('pm-liq-lista').addEventListener('click', function (e) {
        var b = e.target.closest('[data-liq]');
        if (!b) return;
        var id = b.getAttribute('data-id'), accion = b.getAttribute('data-liq');
        if (accion === 'editar') return navegar('liquidaciones/' + id, { sinScroll: true });
        if (accion === 'imprimir') return imprimirMeses([id], $('pm-liq-estado'));
        if (!mesesDe(periodoSel)[id]) return;
        marcarEmitidas([id], accion === 'marcar' ? hoyIso() : '', $('pm-liq-estado'));
    });

    function prepararMes(est) {
        var pendientes = delMes(periodoSel).filter(function (t) { return !mesesDe(periodoSel)[t.id] && L.diasBase(t, periodoSel) > 0; });
        if (!pendientes.length) return;
        if (!VAL[periodoSel] || VAL[periodoSel].estado === 'cargando') { mensaje(est, 'error', 'Espera a que terminemos de consultar la UF y la UTM del mes.'); return; }
        mensaje(est, '', 'Preparando ' + plural(pendientes.length, 'liquidación', 'liquidaciones') + '…');
        var hechas = 0, fallo = null;
        pendientes.reduce(function (p, t) {
            return p.then(function () {
                if (fallo) return;
                return guardarRegistro(t.id, L.mesBase(t, periodoSel)).then(function (r) { if (r.ok) hechas++; else fallo = r; });
            });
        }, Promise.resolve()).then(function () {
            if (fallo && sinSesion(fallo)) return;
            dibujarLiquidaciones();
            dibujarPendientes();
            if (fallo) mensaje(est, 'error', 'Preparamos ' + hechas + ' y paramos: ' + (fallo.datos.error || 'no pudimos guardar.'));
            else {
                if (hechas > 0) registrarPrimeraLiquidacion('preparar_mes');
                mensaje(est, 'ok', 'Preparamos ' + plural(hechas, 'liquidación', 'liquidaciones') + ' con los valores base (días según el ingreso, gratificación según la ficha, sin horas extra ni descuentos). Ábrelas para agregar lo del mes antes de imprimir.');
            }
        });
    }
    $('pm-liq-preparar').addEventListener('click', function () { prepararMes($('pm-liq-estado')); });

    // Novedades del mes por planilla CSV: días, horas extra, comisiones, bono, anticipo, etc. de todos a la vez
    var NOV = window.CLPymeNovedades;
    function bajarPlantillaNovedades() {
        bajarArchivoExcel('novedades-' + periodoSel + '.xlsx', function (XLSX) {
            return NOV.plantillaXlsx(delMes(periodoSel), XLSX);
        });
    }
    function listaNov(titulo, items) { return items.length ? '<p><strong>' + titulo + '</strong></p><ul>' + items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : ''; }
    $('pm-liq-nov').addEventListener('click', function () {
        var det = $('pm-liq-nov-detalle');
        if (!delMes(periodoSel).length) { det.innerHTML = '<p>No hay trabajadores para ' + esc(nombrePeriodo(periodoSel)) + '.</p>'; return; }
        det.innerHTML = '<p>Sube un archivo Excel (.xlsx) o CSV con una fila por trabajador (RUT y lo que cambió este mes). <button type="button" class="btn-texto" id="pm-liq-nov-plantilla">Descargar plantilla Excel con tu equipo</button></p>' +
            '<p class="lq-help">Lo que dejes vacío queda como está: si el mes ya estaba guardado se conserva, y si no, se parte de los valores base. Las liquidaciones ya emitidas no se tocan.</p>';
        $('pm-liq-nov-archivo').click();
    });
    $('pm-liq-nov-detalle').addEventListener('click', function (e) { if (e.target && e.target.id === 'pm-liq-nov-plantilla') bajarPlantillaNovedades(); });
    $('pm-liq-nov-archivo').addEventListener('change', function () {
        var archivo = this.files && this.files[0], det = $('pm-liq-nov-detalle'), input = this;
        if (!archivo) return;
        if (archivo.size > 2097152) { det.innerHTML = '<p>La planilla es demasiado grande (máximo 2 MB).</p>'; input.value = ''; return; }
        if (!VAL[periodoSel] || VAL[periodoSel].estado !== 'ok') { det.innerHTML = '<p>Espera a que terminemos de consultar la UF y la UTM del mes.</p>'; input.value = ''; return; }
        leerArchivoPlanilla(archivo, function (filas) {
            input.value = '';
            var r = NOV.revisar(filas, delMes(periodoSel), Rut);
            if (r.errores.length) {
                det.innerHTML = '<p><strong>No se aplicó nada.</strong> Corrige estas filas y vuelve a subir la planilla.</p>' + listaNov('Para corregir', r.errores.map(function (x) { return 'Fila ' + x.fila + ': ' + x.motivo; }));
                return;
            }
            var emitidas = [], aplicar = r.cambios.filter(function (c) {
                var previo = mesesDe(periodoSel)[c.t.id];
                if (previo && previo.emitida) { emitidas.push(c.t.nombre + ': su liquidación ya está emitida.'); return false; }
                return true;
            });
            if (!aplicar.length) { det.innerHTML = '<p>No hay nada que aplicar.</p>' + listaNov('Sin cambios', emitidas); return; }
            det.innerHTML = '<p>Aplicando novedades a ' + plural(aplicar.length, 'trabajador', 'trabajadores') + '…</p>';
            var hechas = 0, fallo = null;
            aplicar.reduce(function (p, c) {
                return p.then(function () {
                    if (fallo) return;
                    var previo = mesesDe(periodoSel)[c.t.id];
                    var mes = NOV.aplicar(previo ? Object.assign({}, previo) : L.mesBase(c.t, periodoSel), c.nov);
                    return guardarRegistro(c.t.id, mes).then(function (res) { if (res.ok) hechas++; else fallo = res; });
                });
            }, Promise.resolve()).then(function () {
                if (fallo && sinSesion(fallo)) return;
                dibujarLiquidaciones();
                dibujarPendientes();
                det.innerHTML = '<p><strong>' + (fallo ? 'Aplicamos ' + hechas + ' y paramos: ' + esc(fallo.datos.error || 'no pudimos guardar.') : 'Listo: ' + plural(hechas, 'liquidación guardada', 'liquidaciones guardadas') + ' con las novedades.') + '</strong> Ábrelas para revisar el cálculo antes de emitirlas.</p>' +
                    listaNov('Sin fila en la planilla (siguen como estaban)', r.sinFila) + listaNov('No se tocaron', emitidas);
            });
        }, function (err) { input.value = ''; det.innerHTML = '<p>' + esc(err) + '</p>'; });
    });

    function marcarEmitidas(ids, fecha, est) {
        var hechas = 0, fallo = null;
        mensaje(est, '', 'Guardando…');
        ids.reduce(function (p, id) {
            return p.then(function () {
                var reg = mesesDe(periodoSel)[id];
                if (fallo || !reg) return;
                return guardarRegistro(id, Object.assign({}, reg, { emitida: fecha })).then(function (r) { if (r.ok) hechas++; else fallo = r; });
            });
        }, Promise.resolve()).then(function () {
            if (fallo && sinSesion(fallo)) return;
            if (!fecha) ultimasImpresas = []; else ultimasImpresas = ultimasImpresas.filter(function (x) { return ids.indexOf(x) < 0; });
            // Si el editor tiene abierta una de estas liquidaciones, toma la marca nueva (si no, «Guardar el mes» la borraría)
            var regAbierto = editando && ids.indexOf(editando.id) >= 0 && mesesDe(periodoSel)[editando.id];
            if (regAbierto) { editando.mes.emitida = regAbierto.emitida || ''; dibujarEmitirMes(); }
            dibujarLiquidaciones();
            dibujarPendientes();
            mensaje(est, fallo ? 'error' : 'ok', fallo ? (fallo.datos.error || 'No pudimos guardar.') : (fecha ? 'Marcamos ' + plural(hechas, 'liquidación', 'liquidaciones') + ' como emitida' + (hechas === 1 ? '.' : 's.') + ' Lo que sigue: pagar las cotizaciones del mes en Previred.' : 'Quitamos la marca de emitida.'));
        });
    }
    $('pm-liq-marcar').addEventListener('click', function () { marcarEmitidas(ultimasImpresas.slice(), hoyIso(), $('pm-liq-estado')); });

    // --- impresión ---
    function imprimirHojas(htmls, titulo) {
        var cont = $('print-section'), pagada = tienePase();
        cont.classList.remove('es-libro');
        cont.innerHTML = htmls.map(function (h) { return '<section class="pm-hoja"><article class="lq-doc' + (pagada ? ' lqd-pagada' : '') + '">' + h + '</article></section>'; }).join('');
        var anterior = document.title;
        document.title = titulo;
        var restaurar = function () { document.title = anterior; window.removeEventListener('afterprint', restaurar); };
        window.addEventListener('afterprint', restaurar);
        window.print();
        setTimeout(restaurar, 2000);
    }
    // Imprime los meses guardados de esos trabajadores (en el orden de la ficha); avisa los que no se pudieron calcular
    function imprimirMeses(ids, est) {
        var val = VAL[periodoSel];
        if (!val || val.estado !== 'ok') { mensaje(est, 'error', val && val.estado === 'error' ? (val.mensaje || 'No se pudieron obtener los valores del mes.') : 'Espera a que terminemos de consultar la UF y la UTM del mes.'); return; }
        var hojas = [], impresas = [], omitidas = [];
        delMes(periodoSel).forEach(function (t) {
            var reg = mesesDe(periodoSel)[t.id];
            if (ids.indexOf(t.id) < 0 || !reg) return;
            reg = conCuotas(t, reg, periodoSel);
            var r = calcularMes(t, reg, periodoSel);
            if (!r || r.error || !r.res.listo) { omitidas.push(t.nombre); return; }
            hojas.push(DOC.documento(estado.empresa, t, reg, r.res, { periodo: periodoSel, pagada: tienePase(), fuentes: r.val.fuentes }));
            impresas.push(t.id);
        });
        if (!hojas.length) { mensaje(est, 'error', omitidas.length ? 'Revisa los datos de ' + omitidas.join(', ') + ': la liquidación tiene errores y no se puede imprimir.' : 'No hay liquidaciones preparadas para imprimir.'); return; }
        ultimasImpresas = impresas.filter(function (id) { var reg = mesesDe(periodoSel)[id]; return reg && !reg.emitida; });
        dibujarLiquidaciones();
        mensaje(est, omitidas.length ? 'error' : '', omitidas.length ? 'No se imprimieron las de ' + omitidas.join(', ') + ' porque tienen errores: ábrelas y corrígelas.' : '');
        imprimirHojas(hojas, impresas.length === 1 ? 'Liquidacion ' + trabajadorPorId(impresas[0]).nombre + ' ' + periodoSel : 'Liquidaciones ' + periodoSel);
    }
    // Libro de remuneraciones del mes para el contador: las liquidaciones guardadas, recalculadas con el motor
    var LIBRO = window.CLPymeLibro;
    function filasLibro(est) {
        var val = VAL[periodoSel];
        if (!val || val.estado !== 'ok') { mensaje(est, 'error', 'Espera a que terminemos de consultar la UF y la UTM del mes.'); return null; }
        var filas = [], omitidas = [];
        delMes(periodoSel).forEach(function (t) {
            var reg = mesesDe(periodoSel)[t.id];
            if (!reg) return;
            var r = calcularMes(t, conCuotas(t, reg, periodoSel), periodoSel);
            if (!r || r.error || !r.res.listo) { omitidas.push(t.nombre); return; }
            filas.push(LIBRO.fila(t, r.res));
        });
        if (!filas.length) { mensaje(est, 'error', 'No hay liquidaciones guardadas sin errores en ' + nombrePeriodo(periodoSel) + '.'); return null; }
        mensaje(est, omitidas.length ? 'error' : '', omitidas.length ? 'El libro no incluye a ' + omitidas.join(', ') + ': su liquidación tiene errores.' : '');
        return filas;
    }
    $('pm-liq-libro-excel').addEventListener('click', function () {
        var filas = filasLibro($('pm-liq-estado'));
        if (!filas) return;
        bajarArchivoExcel('libro-remuneraciones-' + periodoSel + '.xlsx', function (XLSX) {
            return LIBRO.xlsx({ empresa: estado.empresa, periodoNombre: nombrePeriodo(periodoSel) }, filas, XLSX);
        }).then(function () {
            avisarDescarga('descarga_libro');
        });
    });
    // Archivo para Previred (105 campos) con las liquidaciones guardadas del mes: se descarga para revisarlo y cargarlo en Previred
    $('liq-previred-archivo').addEventListener('click', function () {
        var det = $('liq-previred-detalle'), val = VAL[periodoSel];
        function lista(titulo, items) { return items.length ? '<p><strong>' + titulo + '</strong></p><ul>' + items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : ''; }
        if (!val || val.estado !== 'ok') { det.innerHTML = '<p>Espera a que terminemos de consultar la UF y la UTM del mes.</p>'; return; }
        var items = [], omitidas = [];
        delMes(periodoSel).forEach(function (t) {
            var reg = mesesDe(periodoSel)[t.id];
            if (!reg) return;
            var r = calcularMes(t, conCuotas(t, reg, periodoSel), periodoSel);
            if (!r || r.error || !r.res.listo) { omitidas.push(t.nombre + ': su liquidación tiene errores.'); return; }
            items.push({ t: t, res: r.res });
        });
        if (!items.length) { det.innerHTML = '<p>No hay liquidaciones guardadas sin errores en ' + esc(nombrePeriodo(periodoSel)) + '.</p>' + lista('No se pudo incluir', omitidas); return; }
        var s = window.CLPymePrevired.armar({ periodo: periodoSel, empresa: estado.empresa, items: items });
        if (s.errores.length) {
            det.innerHTML = '<p><strong>No se generó el archivo.</strong> Completa lo que falta y vuelve a intentarlo.</p>' + lista('Falta corregir', s.errores.concat(omitidas));
            return;
        }
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([s.texto], { type: 'text/plain;charset=us-ascii' }));
        a.download = 'previred-' + periodoSel.replace('-', '') + '.txt';
        document.body.appendChild(a); a.click(); a.remove();
        avisarDescarga('descarga_previred');
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
        det.innerHTML = '<p><strong>Archivo descargado con ' + plural(s.incluidos, 'trabajador', 'trabajadores') + '.</strong> Es un archivo para revisar y cargar tú en Previred con tu clave: el asistente no se conecta con Previred ni declara por ti. Previred valida el archivo al cargarlo.</p>' +
            lista('Revisa antes de cargarlo', s.avisos.concat(omitidas));
    });
    // Nómina de pagos y asiento contable del mes (archivos para Excel; no transfieren ni contabilizan nada)
    function itemsDelMes(det) {
        var val = VAL[periodoSel];
        if (!val || val.estado !== 'ok') { det.innerHTML = '<p>Espera a que terminemos de consultar la UF y la UTM del mes.</p>'; return null; }
        var items = [], omitidas = [];
        delMes(periodoSel).forEach(function (t) {
            var reg = mesesDe(periodoSel)[t.id];
            if (!reg) return;
            var r = calcularMes(t, conCuotas(t, reg, periodoSel), periodoSel);
            if (!r || r.error || !r.res.listo) { omitidas.push(t.nombre + ': su liquidación tiene errores.'); return; }
            items.push({ t: t, res: r.res });
        });
        if (!items.length) { det.innerHTML = '<p>No hay liquidaciones guardadas sin errores en ' + esc(nombrePeriodo(periodoSel)) + '.</p>'; return null; }
        return { items: items, omitidas: omitidas };
    }
    function listaHtml(titulo, items) { return items.length ? '<p><strong>' + titulo + '</strong></p><ul>' + items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : ''; }
    // Avisa al servidor que se bajó un archivo (el archivo se arma en el navegador): queda en el registro de actividad, sin su contenido
    function avisarDescarga(accion) {
        if (ejemplo) return;
        api('actividad', { metodo: 'POST', cuerpo: { accion: accion } }).then(function () { actividadCache = null; }, function () { /* el aviso no impide nada */ });
    }
    $('pm-liq-nomina').addEventListener('click', function () {
        var det = $('pm-liq-pagos-detalle'), d = itemsDelMes(det);
        if (!d) return;
        var s = window.CLPymePagos.nomina({ periodoNombre: nombrePeriodo(periodoSel), items: d.items });
        var omit = s.omitidos.map(function (o) { return o.nombre + ': ' + o.motivo; }).concat(d.omitidas);
        if (!s.incluidos) { det.innerHTML = '<p><strong>No se generó la nómina:</strong> ningún trabajador tiene completa su cuenta. Agrégala en su ficha, en «Cuenta para el pago del sueldo».</p>' + listaHtml('Falta corregir', omit); return; }
        bajarArchivoExcel('nomina-pagos-' + periodoSel + '.xlsx', function (XLSX) {
            return window.CLPymePagos.nominaXlsx({ periodoNombre: nombrePeriodo(periodoSel), items: d.items }, XLSX).bytes;
        }).then(function () {
            avisarDescarga('descarga_nomina');
            det.innerHTML = '<p><strong>Nómina descargada en Excel (.xlsx) con ' + plural(s.incluidos, 'trabajador', 'trabajadores') + ' por ' + pesos(s.total) + '.</strong> Es una planilla genérica para revisar: no es el formato de ningún banco ni transfiere nada. Para pagar, cárgala o cópiala tú en el portal de tu banco con tu clave.</p>' +
                listaHtml('No están en la nómina', omit);
        });
    });
    // Enlaces de liquidación de todo el equipo: se crean los que faltan y se baja una planilla para enviarlos (el enlace completo solo se ve al crearlo)
    $('pm-liq-enlaces').addEventListener('click', function () {
        var det = $('pm-liq-pagos-detalle'), p = periodoSel, guardados = mesesDe(p);
        var lista = delMes(p).filter(function (t) { return guardados[t.id]; });
        if (!lista.length) { det.innerHTML = '<p>No hay liquidaciones guardadas en ' + esc(nombrePeriodo(p)) + '.</p>'; return; }
        det.innerHTML = '<p>Creando enlaces…</p>';
        cargarEnlaces(p).then(function () {
            var existentes = enlacesCache[p] || {}, nuevos = [], saltados = [], fallo = null;
            return lista.reduce(function (pr, t) {
                return pr.then(function () {
                    if (fallo) return;
                    if (existentes[t.id]) { saltados.push(t.nombre + ': ya tiene un enlace (por seguridad no se vuelve a mostrar; créale uno nuevo desde su liquidación si lo perdiste).'); return; }
                    return api('enlace-liquidacion', { metodo: 'POST', query: { trabajador: t.id, periodo: p } }).then(function (r) {
                        if (sinSesion(r)) { fallo = r; return; }
                        if (!r.ok) { saltados.push(t.nombre + ': ' + (r.datos.error || 'no pudimos crear el enlace.')); return; }
                        nuevos.push({ t: t, enlace: r.datos.enlace });
                    });
                });
            }, Promise.resolve()).then(function () {
                if (fallo) return;
                return cargarEnlaces(p).then(function () {
                    if (!nuevos.length) { det.innerHTML = '<p><strong>No se crearon enlaces nuevos.</strong></p>' + listaHtml('Sin enlace nuevo', saltados); return; }
                    var filas = [
                        ['Enlaces de liquidaciones · ' + nombrePeriodo(p)],
                        ['Cada enlace muestra solo la liquidación de esa persona, vence a los 60 días y puede anularse desde su liquidación.'],
                        [],
                        ['RUT', 'Nombre', 'Enlace de descarga', 'Vence']
                    ].concat(nuevos.map(function (n) {
                        var e = (enlacesCache[p] || {})[n.t.id];
                        return [n.t.rut, n.t.nombre, n.enlace, e && e.vence ? e.vence.slice(0, 10) : ''];
                    }));
                    return bajarArchivoExcel('enlaces-liquidacion-' + p + '.xlsx', function (XLSX) {
                        return EX.construirLibro([{
                            nombre: 'Enlaces',
                            filas: filas,
                            textos: { 0: true, 3: true },
                            alinear: { 0: 'center', 1: 'left', 2: 'left', 3: 'center' },
                            anchos: { 0: 15, 1: 28, 2: 58, 3: 14 },
                            estilo: {
                                tituloFilas: [0],
                                subtituloFilas: [1],
                                encabezadoFila: 3,
                                congelarFila: 4,
                                orientacion: 'landscape',
                                zebra: true
                            }
                        }], XLSX);
                    }).then(function () {
                        avisarDescarga('descarga_enlaces');
                        det.innerHTML = '<p><strong>' + plural(nuevos.length, 'enlace creado', 'enlaces creados') + ' y descargados en Excel (.xlsx).</strong> Cada enlace muestra solo la liquidación de esa persona, vence a los 60 días y se puede anular desde su liquidación. Envíaselo tú a cada trabajador (WhatsApp o correo): el asistente no guarda ni envía correos de trabajadores. Un revisor automático de enlaces también cuenta como apertura; no es firma ni aceptación.</p>' + listaHtml('Sin enlace nuevo', saltados);
                    });
                });
            });
        });
    });
    var KEY_CUENTAS = 'cl_pyme_cuentas_';
    function cuentasGuardadas() {
        try { return JSON.parse(window.localStorage.getItem(KEY_CUENTAS + (estado && estado.empresaId || 'unica')) || '{}') || {}; } catch (e) { return {}; }
    }
    function dibujarCuentasAsiento() {
        var caja = $('pm-liq-cuentas-campos'), g = cuentasGuardadas();
        caja.innerHTML = window.CLPymePagos.CUENTAS.map(function (c) {
            return '<div class="lq-field"><label for="pm-cta-' + c.k + '">' + esc(c.glosa) + '</label><input id="pm-cta-' + c.k + '" data-cuenta="' + c.k + '" type="text" maxlength="20" value="' + esc(g[c.k] || '') + '" autocomplete="off"></div>';
        }).join('');
    }
    $('pm-liq-cuentas').addEventListener('toggle', function () { if (this.open) dibujarCuentasAsiento(); });
    $('pm-liq-cuentas-campos').addEventListener('change', function () {
        var g = {};
        Array.prototype.forEach.call(this.querySelectorAll('[data-cuenta]'), function (el) { if (el.value.trim()) g[el.getAttribute('data-cuenta')] = el.value.trim(); });
        try { window.localStorage.setItem(KEY_CUENTAS + (estado && estado.empresaId || 'unica'), JSON.stringify(g)); } catch (e) { /* sin almacenamiento */ }
    });
    $('pm-liq-asiento').addEventListener('click', function () {
        var det = $('pm-liq-pagos-detalle'), d = itemsDelMes(det);
        if (!d) return;
        var s = window.CLPymePagos.asiento({ periodoNombre: nombrePeriodo(periodoSel), cuentas: cuentasGuardadas(), items: d.items });
        if (s.errores.length) { det.innerHTML = '<p><strong>No se generó el asiento.</strong></p>' + listaHtml('Falta corregir', s.errores); return; }
        if (!s.cuadra) { det.innerHTML = '<p><strong>No se generó el asiento:</strong> el debe (' + pesos(s.debe) + ') no cuadra con el haber (' + pesos(s.haber) + '). Avísanos con tu correo y el mes.</p>'; return; }
        bajarArchivoExcel('asiento-remuneraciones-' + periodoSel + '.xlsx', function (XLSX) {
            return window.CLPymePagos.asientoXlsx({ periodoNombre: nombrePeriodo(periodoSel), cuentas: cuentasGuardadas(), items: d.items }, XLSX).bytes;
        }).then(function () {
            avisarDescarga('descarga_asiento');
            det.innerHTML = '<p><strong>Asiento descargado en Excel (.xlsx): debe y haber por ' + pesos(s.debe) + '.</strong> Revísalo antes de contabilizarlo; el asistente no se conecta con tu software contable.</p>' +
                (s.sinCodigos ? '<p>' + plural(s.sinCodigos, 'línea', 'líneas') + ' sin código de cuenta: puedes ponerlos en «Códigos de cuenta del asiento contable» y volver a descargar.</p>' : '') +
                listaHtml('No están en el asiento', d.omitidas);
        });
    });
    var plantillaLre = '';
    // Archivo de carga masiva del Libro de Remuneraciones Electrónico (Mi DT): se descarga para revisarlo y cargarlo con tu clave
    $('pm-liq-lre').addEventListener('click', function () {
        var det = $('pm-liq-lre-detalle'), val = VAL[periodoSel];
        function lista(titulo, items) { return items.length ? '<p><strong>' + titulo + '</strong></p><ul>' + items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : ''; }
        if (!val || val.estado !== 'ok') { det.innerHTML = '<p>Espera a que terminemos de consultar la UF y la UTM del mes.</p>'; return; }
        var items = [], omitidas = [];
        delMes(periodoSel).forEach(function (t) {
            var reg = mesesDe(periodoSel)[t.id];
            if (!reg) return;
            var r = calcularMes(t, conCuotas(t, reg, periodoSel), periodoSel);
            if (!r || r.error || !r.res.listo) { omitidas.push(t.nombre + ': su liquidación tiene errores.'); return; }
            items.push({ t: t, res: r.res, diasLicencia: AUS.diasLicencia(t.ausencias, periodoSel) });
        });
        if (!items.length) { det.innerHTML = '<p>No hay liquidaciones guardadas sin errores en ' + esc(nombrePeriodo(periodoSel)) + '.</p>' + lista('No se pudo incluir', omitidas); return; }
        var armar = function (plantilla) {
            var s = window.CLPymeLre.armar({ periodo: periodoSel, empresa: estado.empresa, items: items, plantilla: plantilla || '' });
            if (s.errores.length) {
                det.innerHTML = '<p><strong>No se generó el archivo.</strong> Completa lo que falta y vuelve a intentarlo.</p>' + lista('Falta corregir', s.errores.concat(omitidas));
                return;
            }
            var a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([window.CLLre.bytesAnsi(s.texto)], { type: 'text/csv' }));
            a.download = s.nombreArchivo;
            document.body.appendChild(a); a.click(); a.remove();
            avisarDescarga('descarga_lre');
            setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
            det.innerHTML = '<p><strong>Archivo descargado con ' + plural(s.incluidos, 'trabajador', 'trabajadores') + '</strong> (' + esc(s.nombreArchivo) + ').</p>' +
                '<p>Es un archivo para revisar y cargar tú en Mi DT, en «Libro de Remuneraciones Electrónico», con tu clave: el asistente no se conecta con la Dirección del Trabajo ni declara por ti. La DT lo valida al recibirlo y avisa por correo. Si ya descargaste el archivo de base de Mi DT, súbelo en «Usar la plantilla de Mi DT» para que los encabezados queden idénticos.</p>' +
                '<p><button type="button" class="btn-texto" id="pm-liq-lre-usar">Usar la plantilla de Mi DT…</button></p>' +
                lista('Revisa antes de cargarlo', s.avisos.concat(omitidas));
        };
        armar(plantillaLre || '');
    });
    $('pm-liq-lre-detalle').addEventListener('click', function (e) {
        if (e.target && e.target.id === 'pm-liq-lre-usar') $('pm-liq-lre-plantilla').click();
    });
    $('pm-liq-lre-plantilla').addEventListener('change', function () {
        var f = this.files && this.files[0];
        if (!f) return;
        var fr = new FileReader();
        fr.onload = function () {
            plantillaLre = String(fr.result || '');
            $('pm-liq-lre').click();
        };
        fr.readAsText(f, 'windows-1252');
        this.value = '';
    });
    $('pm-liq-libro-imprimir').addEventListener('click', function () {
        var filas = filasLibro($('pm-liq-estado'));
        if (!filas) return;
        var tot = LIBRO.totales(filas), cols = LIBRO.COLUMNAS;
        var num = function (v) { return typeof v === 'number' ? Math.round(v).toLocaleString('es-CL') : esc(v); };
        var html = '<section class="pm-hoja libro-hoja"><div class="libro-doc"><h2>Libro de remuneraciones de ' + esc(nombrePeriodo(periodoSel)) + '</h2>' +
            '<p>' + esc(estado.empresa.razonSocial) + ' · RUT ' + esc(Rut.formatear(estado.empresa.rut)) + ' · montos en pesos</p><table><thead><tr>' +
            cols.map(function (c) { return '<th scope="col">' + esc(c.titulo) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            filas.map(function (f) { return '<tr>' + cols.map(function (c) { return '<td>' + num(f[c.k]) + '</td>'; }).join('') + '</tr>'; }).join('') +
            '</tbody><tfoot><tr>' + cols.map(function (c) { return '<td>' + num(tot[c.k]) + '</td>'; }).join('') + '</tr></tfoot></table>' +
            '<p class="libro-nota">Hecho con el Asistente Laboral Pyme a partir de las liquidaciones guardadas. Las cotizaciones del empleador son una estimación: el monto exacto lo calcula Previred. No reemplaza al Libro de Remuneraciones Electrónico de la Dirección del Trabajo, obligatorio para empleadores con 5 o más trabajadores (art. 62 del Código del Trabajo).</p></div></section>';
        var cont = $('print-section'), anterior = document.title;
        cont.classList.add('es-libro');
        cont.innerHTML = html;
        document.title = 'Libro de remuneraciones ' + periodoSel;
        var restaurar = function () { cont.classList.remove('es-libro'); document.title = anterior; window.removeEventListener('afterprint', restaurar); };
        window.addEventListener('afterprint', restaurar);
        window.print();
        setTimeout(restaurar, 2000);
    });

    $('pm-liq-imprimir-todas').addEventListener('click', function () { imprimirMeses(delMes(periodoSel).map(function (t) { return t.id; }), $('pm-liq-estado')); });
    $('pm-liq-imprimir').addEventListener('click', function () {
        if (!editando || $('pm-liq-imprimir').disabled) return;
        var r = calcularMes(editando.t, editando.mes, periodoSel);
        if (!r || r.error || !r.res.listo) return;
        imprimirHojas([DOC.documento(estado.empresa, editando.t, editando.mes, r.res, { periodo: periodoSel, pagada: tienePase(), fuentes: r.val.fuentes })], 'Liquidacion ' + editando.t.nombre + ' ' + periodoSel);
    });

    // ---------- mis datos ----------
    function exportar() {
        var est = $('pm-exportar-estado');
        mensaje(est, '', 'Preparando…');
        if (ejemplo) {
            return ejemplo.exportar().then(function (archivo) {
                var a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob([JSON.stringify(archivo, null, 2)], { type: 'application/json' }));
                a.download = 'calculolaboral-ejemplo-' + hoyIso() + '.json';
                document.body.appendChild(a); a.click(); a.remove();
                setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
                mensaje(est, 'ok', 'Descargamos los datos del ejemplo.');
            });
        }
        return fetch('/api/pyme/exportar', { credentials: 'same-origin' }).then(function (r) {
            if (r.status === 401) { mostrar('entrada', 'Tu sesión venció. Entra de nuevo con tu correo.'); return null; }
            if (!r.ok) throw new Error('http');
            return r.blob();
        }).then(function (blob) {
            if (!blob) return;
            var a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'calculolaboral-datos-' + hoyIso() + '.json';
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
            guardar(KEY_RESPALDO, new Date().toISOString());
            mensaje(est, 'ok', 'Archivo descargado.');
            avisoGlobal('ok', 'Descargamos el respaldo con todos tus datos.');
            dibujarPendientes();
        }).catch(function () { mensaje(est, 'error', 'No pudimos preparar el archivo. Intenta de nuevo.'); avisoGlobal('error', 'No pudimos preparar el respaldo. Intenta de nuevo.'); });
    }
    $('pm-exportar').addEventListener('click', exportar);

    $('pm-borrar-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var err = $('pm-borrar-error'), correo = $('pm-borrar-email').value.trim();
        err.hidden = true;
        if (correo.toLowerCase() !== estado.cuenta.email) { err.textContent = 'Escribe tu correo exactamente como aparece arriba.'; err.hidden = false; return; }
        api('borrar-cuenta', { metodo: 'POST', cuerpo: { confirmar: correo } }).then(function (r) {
            if (sinSesion(r)) return;
            if (!r.ok) { err.textContent = r.datos.error || 'No pudimos eliminar la cuenta.'; err.hidden = false; return; }
            if (finanzasUI && finanzasUI.olvidarCopiaLocal) finanzasUI.olvidarCopiaLocal();   // la copia de finanzas de este navegador también
            reiniciar();
            $('pm-borrar-email').value = '';
            mostrar('entrada', 'Tu cuenta y todos sus datos fueron eliminados.');
        });
    });

    // ---------- inicio ----------
    $('pm-t-afp').innerHTML = AFPS.map(function (a) { return '<option value="' + esc(a) + '">' + esc(a) + '</option>'; }).join('');
    aplicarMascaras($('pm-emp-form'));
    aplicarMascaras($('pm-trab-form'));
    aplicarMascaras($('pm-prest-form'));
    ['cob-form', 'pag-form', 'pm-saldo-form'].forEach(function (id) { if ($(id)) aplicarMascaras($(id)); });
    function resumenLaboralMes(p) {
        p = p || periodoSel || periodoPorDefecto();
        var guardados = mesesDe(p), ids = Object.keys(guardados);
        var regs = ids.map(function (id) { return guardados[id] && guardados[id].calculo; });
        var liquido = regs.reduce(function (s, c) { return s + ((c && c.liquido) || 0); }, 0);
        var prev = L.previred(regs);
        var hon = HON ? HON.resumen(honCache[p] || []) : { retenidoEmpresa: 0 };
        return { liquido: liquido, previred: prev.total || 0, impuesto: prev.impuesto || 0, retencion: hon.retenidoEmpresa || 0 };
    }
    if (window.CLPymeFinanzas && window.CLPymeFinanzas.montarUI) {
        finanzasUI = window.CLPymeFinanzas.montarUI({
            api: api,
            sinSesion: sinSesion,
            confirmar: confirmar,
            getEstudioId: function () { return estudioSel; },
            alCargarFinanzas: function () { if (estado) dibujarRuta(); },
            getEstado: function () { return estado; },
            getPeriodo: function () { return periodoSel || periodoPorDefecto(); },
            getVistaActual: function () { return vistaActual; },
            esEjemplo: function () { return !!ejemplo; },
            getPerfilDemo: function () { return perfilDemo; },
            hoyIso: hoyIso,
            mesAnteriorDe: mesAnteriorDe,
            nombrePeriodo: nombrePeriodo,
            cambiarPeriodo: cambiarPeriodo,
            navegar: navegar,
            avisoGlobal: avisoGlobal,
            tienePase: tienePase,
            resumenLaboralMes: resumenLaboralMes
        });
    }

    if (window.CLPymeEquipoUI && window.CLPymeEquipoUI.montarUI) {
        equipoUI = window.CLPymeEquipoUI.montarUI({
            api: api,
            getEstado: function () { return estado; },
            setDatosLey: function (d) { if (estado) estado.datosLey21719 = d; },
            actualizarTrabajadorLocal: function (t) {
                if (!estado || !estado.trabajadores) return;
                estado.trabajadores = estado.trabajadores.map(function (x) { return x.id === t.id ? t : x; });
            },
            alCambiarDatosLey: function () {
                dibujarPendientes();
                if (datosLeyUI) datosLeyUI.actualizarInsignia();
                dibujarMatrizDocs();
            },
            getPeriodo: function () { return periodoSel || periodoPorDefecto(); },
            esEjemplo: function () { return !!ejemplo; },
            hoyIso: hoyIso,
            mesAnteriorDe: mesAnteriorDe,
            nombrePeriodo: nombrePeriodo,
            getVacCache: function () { return vacCache || []; },
            getMesesPeriodo: function (p) { return mesesDe(p); },
            getMesTrabajador: function (p, id) { return mesesDe(p)[id] || null; },
            asegurarMesesPeriodo: function (p) { return !p || mesesCache[p] ? Promise.resolve(true) : cargarMeses(p); },
            confirmar: confirmar,
            navegar: navegar,
            avisoGlobal: avisoGlobal,
            imprimirLiquidacionTrabajador: function (t, p) {
                var mes = mesesDe(p)[t.id];
                if (!mes) { avisoGlobal('error', 'Ese período aún no tiene liquidación preparada.'); return; }
                var r = calcularMes(t, mes, p);
                if (!r || r.error || !r.res.listo) { avisoGlobal('error', 'Completa los datos del mes antes de imprimir.'); return; }
                imprimirHojas([DOC.documento(estado.empresa, t, mes, r.res, { periodo: p, pagada: tienePase(), fuentes: r.val.fuentes })], 'Liquidacion ' + t.nombre + ' ' + p);
            },
            imputarHorasExtraTrabajador: function (trabId, horas) {
                var p = periodoSel || periodoPorDefecto();
                var t = trabajadorPorId(trabId);
                if (!t) return false;
                if (finanzasUI && finanzasUI.cierrePendiente()) { avisoGlobal('error', 'Estamos cargando el cierre del mes desde tu cuenta. Intenta de nuevo en un momento.'); return false; }
                if (finanzasUI && finanzasUI.estaCerrado(p)) {
                    avisoGlobal('error', 'El período está cerrado por tu contador. Reábrelo en Mi Contador antes de imputar horas extra.');
                    return false;
                }
                var base = Object.assign({}, L.mesBase(t, p), mesesDe(p)[trabId] || {});
                base.horasExtra = Math.round(((Number(base.horasExtra) || 0) + (Number(horas) || 0)) * 100) / 100;
                return guardarRegistro(trabId, base, p).then(function (r) {
                    if (!r || !r.ok) {
                        avisoGlobal('error', (r && r.datos && r.datos.error) || 'No pudimos imputar las horas extra.');
                        return false;
                    }
                    dibujarPendientes();
                    if (finanzasUI) finanzasUI.redibujarVistaActiva();
                    avisoGlobal('ok', 'Aprobadas ' + horas + ' hrs extra e imputadas en la liquidación de ' + t.nombre + '.');
                    return true;
                });
            },
            registrarVacacionAprobada: function (trabId, sol) {
                var cuerpo = { tipo: 'periodo', desde: sol.desde, hasta: sol.hasta, nota: sol.nota || 'Aprobada desde bandeja' };
                return api('vacacion', { metodo: 'POST', query: { trabajador: trabId }, cuerpo: { vacacion: cuerpo } }).then(function (r) {
                    if (!r.ok) {
                        avisoGlobal('error', (r.datos && r.datos.error) || 'No pudimos registrar la vacación.');
                        return false;
                    }
                    vacCache.push(r.datos.vacacion);
                    vacSel = trabId;
                    dibujarVacaciones();
                    dibujarPendientes();
                    avisoGlobal('ok', 'Solicitud aprobada y registrada en Vacaciones (' + r.datos.vacacion.dias + ' días hábiles).');
                    return true;
                });
            }
        });
    }

    if (window.CLPymeDatosLey && window.CLPymeDatosLey.montarUI) {
        datosLeyUI = window.CLPymeDatosLey.montarUI({
            api: api,
            getEstado: function () { return estado; },
            setDatosLey: function (d) { if (estado) estado.datosLey21719 = d; },
            actualizarTrabajadorLocal: function (t) {
                if (!estado || !estado.trabajadores) return;
                estado.trabajadores = estado.trabajadores.map(function (x) { return x.id === t.id ? t : x; });
            },
            hoyIso: hoyIso,
            navegar: navegar,
            avisoGlobal: avisoGlobal,
            confirmar: confirmar,
            esc: esc,
            fechaCortaAnio: fechaCortaAnio,
            alCambiar: function () { dibujarPendientes(); }
        });
    }
    if (window.CLPymeRutaSii && window.CLPymeRutaSii.montarUI) {
        rutaSiiUI = window.CLPymeRutaSii.montarUI({
            api: api,
            getEstado: function () { return estado; },
            setRutaSii: function (r) { if (estado) estado.rutaSii = r; },
            hoyIso: hoyIso,
            navegar: navegar,
            avisoGlobal: avisoGlobal,
            confirmar: confirmar,
            esEjemplo: function () { return !!ejemplo; },
            formatearRut: function (r) { return Rut.formatear(r); },
            esc: esc
        });
    }
    function arrancar() {
        var qs = new URLSearchParams(window.location.search || '');
        var demoParam = qs.get('demo');
        if (demoParam) {
            var qPerf = qs.get('perfil');
            var pDemo = (demoParam === 'trabajador' || qPerf === 'trabajador') ? 'trabajador' : (demoParam === 'contador' || qPerf === 'contador') ? 'contador' : 'dueno';
            var rDemo = pDemo === 'trabajador' ? 'mi-portal' : pDemo === 'contador' ? 'mi-contador' : '';
            entrarEjemplo(pDemo, rDemo);
            return;
        }
        if (rutaActual() === 'ejemplo' || ejemploRecordado()) { entrarEjemplo(); return; }
        api('sesion').then(function (r) {
            if (r.estado === 0 || r.estado >= 500) { mostrar('fallo'); return; }
            if (r.datos && r.datos.autenticado) {
                listaEstudios = r.datos.estudios || [];
                listaPortales = r.datos.portales || [];
                if (listaPortales.length > 0 && rutaActual() === '' && (!listaEstudios.some(function (s) { return s.propio; }))) { rutaActual = function () { return 'portal'; }; }
                cargar();
            } else mostrar('entrada');
        });
    }
    mostrar('cargando');
    arrancar();
})();
