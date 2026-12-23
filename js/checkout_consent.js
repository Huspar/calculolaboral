/*
 * CalculoLaboral · aviso antes de pagar
 * Antes de salir a Flow, el comprador confirma que entiende que el producto
 * es digital, de entrega inmediata y sin derecho a retracto (art. 3 bis letra b,
 * Ley 19.496). Cubre los enlaces a flow.cl/btn.php, las redirecciones hechas
 * desde JS con window.CLCheckout.go(url, opciones) y los kits, que crean el
 * pago en el servidor tras window.CLCheckout.confirm(alAceptar, opciones).
 * El Pase Pyme (servicio con duracion, no descarga) usa opciones.variante = 'servicio':
 * el aviso describe el servicio y el reembolso voluntario de 14 dias corridos; no usa el texto de retracto de los productos descargables.
 * En los descargables (dic-2026) el titulo es el producto con su precio y la casilla lleva la declaracion que exige
 * /terminos#retracto: digital, de entrega inmediata y sin derecho a retracto. Si se toca, se toca tambien ahi.
 */
(function () {
    'use strict';

    if (window.CLCheckout) return;

    var FLOW_LINK = /^https:\/\/www\.flow\.cl\/btn\.php\?token=/;
    var TERMS_URL = '/terminos#retracto';

    var CSS = '' +
        '.clc-dialog{border:0;padding:0;border-radius:18px;width:min(440px,calc(100vw - 32px));max-height:calc(100dvh - 32px);' +
        'color:#0f172a;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.06),0 24px 48px -12px rgba(0,40,32,.28);font-family:inherit}' +
        '.clc-dialog::backdrop{background:rgba(0,38,31,.45)}' +
        '.clc-dialog[open]{animation:clc-in .18s cubic-bezier(.2,0,0,1)}' +
        '@keyframes clc-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}' +
        '@media (prefers-reduced-motion:reduce){.clc-dialog[open]{animation:none}}' +
        '.clc-body{padding:22px 22px 4px}' +
        '.clc-kicker{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:#00382E;background:#EEF6F3;' +
        'border:1px solid #D6EBE4;border-radius:999px;padding:3px 10px}' +
        '.clc-title{margin:0 0 6px;font-size:19px;line-height:1.2;font-weight:700;letter-spacing:-.01em;text-wrap:balance}' +
        '.clc-lead{margin:0 0 14px;font-size:14px;line-height:1.5;color:#475569}' +
        '.clc-list{margin:0 0 16px;padding:0;list-style:none;display:grid;gap:8px}' +
        '.clc-list li{position:relative;padding-left:18px;font-size:13.5px;line-height:1.45;color:#334155}' +
        '.clc-list li:before{content:"";position:absolute;left:3px;top:.55em;width:6px;height:6px;border-radius:2px;background:#00382E}' +
        '.clc-check{display:flex;gap:10px;align-items:flex-start;padding:12px;border:1px solid #e2e8f0;border-radius:12px;cursor:pointer;' +
        'font-size:13.5px;line-height:1.45;color:#0f172a;transition:border-color .15s,background-color .15s}' +
        '.clc-check:hover{border-color:#ADD6C9}' +
        '.clc-check.clc-nudge{border-color:#FFB703;background:#FFF8E6}' +
        '.clc-check input{flex:none;width:18px;height:18px;margin:1px 0 0;accent-color:#00382E;cursor:pointer}' +
        '.clc-check a{color:#0F5E4F;font-weight:600;text-decoration:underline;text-underline-offset:2px}' +
        '.clc-actions{display:flex;gap:10px;justify-content:flex-end;padding:14px 22px 20px;flex-wrap:wrap-reverse}' +
        '.clc-btn{appearance:none;border:0;border-radius:12px;padding:11px 18px;font:inherit;font-size:14px;font-weight:600;cursor:pointer;' +
        'transition:background-color .15s,opacity .15s,scale .15s}' +
        '.clc-btn:active{scale:.96}' +
        '.clc-btn:focus-visible{outline:2px solid #FFB703;outline-offset:2px}' +
        '.clc-ghost{background:#f1f5f9;color:#334155}' +
        '.clc-ghost:hover{background:#e2e8f0}' +
        '.clc-primary{background:#00382E;color:#fff!important}' +
        '.clc-primary:hover{background:#002820}' +
        '.clc-email{display:grid;gap:6px;margin:0 0 12px}' +
        '.clc-email[hidden]{display:none}' +
        '.clc-email label{font-size:13px;font-weight:600;color:#0f172a}' +
        '.clc-email input{font:inherit;font-size:16px;padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;color:#0f172a;background:#fff}' +
        '.clc-email input:focus{outline:2px solid #00382E;outline-offset:1px;border-color:#00382E}' +
        '.clc-email input[aria-invalid="true"]{border-color:#e11d48}' +
        '.clc-email small{font-size:12px;color:#64748b}' +
        '.clc-title:focus{outline:none}' +
        '.clc-price{font-variant-numeric:tabular-nums;white-space:nowrap;color:#00382E}' +
        '.clc-note{margin:10px 0 0;font-size:12px;line-height:1.45;color:#64748b}' +
        '.clc-error{margin:10px 0 0;font-size:13px;font-weight:600;color:#be123c}' +
        '.clc-error:empty{display:none}' +
        '@media (max-width:420px){.clc-actions .clc-btn{flex:1 1 100%}}';

    var dialog, checkbox, label, confirmBtn, emailWrap, emailInput, listEl, leadEl, titleEl, noteEl, errorEl, labelText, pending = null;

    // Aviso del Pase Pyme: hechos del servicio y reembolso voluntario de 14 dias corridos (mas generoso que el retracto legal)
    var LISTA_SERVICIO = '' +
        '<li>Tu acceso al Asistente Laboral Pyme parte cuando se confirma el pago. No se renueva solo.</li>' +
        '<li>Si ya tienes un pase vigente, este empieza cuando termina el actual.</li>' +
        '<li>Si no quedas conforme, te devolvemos todo: escribe a contacto@calculolaboral.cl dentro de 14 días corridos desde la compra.</li>';
    var LEAD_SERVICIO = 'Pagas una sola vez en Flow y vuelves a tu cuenta.';
    var NOTA_SERVICIO = 'Los documentos son modelos de referencia; no han sido revisados por un abogado y no reemplazan su asesoría.';

    // Productos descargables: que recibe la persona y cuando (coincide con api/_flow.js: desbloqueo 48 h, kits por correo)
    var LEAD_PRODUCTO = 'Pago único en Flow, sin suscripción.';
    var NOTA_PRODUCTO = 'Es un modelo de referencia: no reemplaza la asesoría de un abogado.';
    var ENTREGA_KIT = 'Te llega por correo y lo descargas al volver del pago.';
    var ENTREGA_GENERADOR = 'Lo descargas al volver del pago. Tienes 48 horas para corregirlo y bajarlo de nuevo.';
    var ENTREGA = {
        blindaje: ENTREGA_KIT,
        datos: ENTREGA_KIT,
        despido: ENTREGA_KIT,
        liquidacion5: 'Las usas al volver del pago, dentro de 48 horas: una por trabajador y mes.'
    };
    function listaProducto(product) {
        var entrega = ENTREGA[product] || (GA_ITEMS[product] ? ENTREGA_GENERADOR : 'Es un producto digital que recibes de inmediato.');
        return '<li>' + entrega + '</li>' +
            '<li>Si algo falla, te lo reenviamos en 24 horas hábiles como máximo.</li>';
    }
    var CASILLA_PRODUCTO = 'Sé que es un producto digital de entrega inmediata, sin derecho a retracto (art. 3 bis b, Ley 19.496), y acepto los ';
    var CASILLA_SERVICIO = 'Leí estas condiciones y acepto los ';
    // Monitor Tributario y Previsional: servicio con activacion coordinada (mientras corre la validacion)
    var LISTA_MONITOR = '' +
        '<li>Compras el Monitor Tributario y Previsional para una empresa: la revisión automática de acuse RCV, cotizaciones Previred, F29 y deudas TGR, con las alertas del día 1, 13 y 20 incluidas.</li>' +
        '<li>La conexión automática está en validación con empresas reales: tu pago reserva el cupo y el precio de lanzamiento, y el período que compraste corre desde que activamos tu empresa (te escribimos a este correo para coordinarla).</li>' +
        '<li>Sin cargos automáticos: el plan mensual se paga mes a mes solo cuando tú lo decidas.</li>' +
        '<li>Puedes pedir el reembolso total dentro de 14 días corridos desde el pago o, si tu empresa aún no está conectada, en cualquier momento antes de la activación, escribiendo a contacto@calculolaboral.cl.</li>' +
        '<li>El Monitor es referencial: no reemplaza a tu contador ni a los organismos (SII, TGR, PreviRed).</li>';
    var LEAD_MONITOR = 'Estás comprando el Monitor Tributario y Previsional (conexión automática en validación).';
    // Add-on Conector MCP: solo lectura para consultar empresas sincronizadas desde Claude o ChatGPT
    var LISTA_MCP = '' +
        '<li>Compras el Add-on Conector MCP (Claude web, ChatGPT y Claude Desktop) en modo de solo lectura. El total a pagar en Flow con IVA incluido es $35.581 (anual: $29.900 + IVA) o $4.153 (mensual: $3.490 + IVA), según el plan seleccionado.</li>' +
        '<li>Tu Clave Tributaria no se envía a la IA ni permite modificar registros o presentar declaraciones en SII, TGR o PreviRed. Los datos devueltos por tus consultas de lectura sí son procesados por el proveedor de IA que conectes bajo sus propios términos de privacidad (Ley N° 19.628).</li>' +
        '<li>Sin renovación automática ni cobros sorpresa en el plan mensual: pagas solo cuando decides renovar.</li>' +
        '<li>Puedes pedir el reembolso total dentro de 14 días corridos desde el pago o en cualquier momento antes de la habilitación escribiendo a contacto@calculolaboral.cl (se gestiona en Flow dentro de 5 días hábiles).</li>';
    var LEAD_MCP = 'Estás comprando el Add-on Conector MCP (Claude y ChatGPT, solo lectura).';
    var EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

    function build() {
        var style = document.createElement('style');
        style.textContent = CSS;
        document.head.appendChild(style);

        dialog = document.createElement('dialog');
        dialog.className = 'clc-dialog';
        dialog.setAttribute('aria-labelledby', 'clc-title');
        dialog.setAttribute('aria-describedby', 'clc-lead');
        dialog.innerHTML =
            '<div class="clc-body">' +
                '<h2 class="clc-title" id="clc-title" tabindex="-1"></h2>' +
                '<p class="clc-lead" id="clc-lead"></p>' +
                '<ul class="clc-list" id="clc-list"></ul>' +
                '<div class="clc-email" hidden><label for="clc-email">Tu correo, para el comprobante</label>' +
                    '<input type="email" id="clc-email" autocomplete="email" inputmode="email" placeholder="tu@correo.cl" aria-describedby="clc-error"></div>' +
                '<label class="clc-check"><input type="checkbox" id="clc-accept" aria-describedby="clc-error">' +
                    '<span><span id="clc-accept-text"></span><a href="' + TERMS_URL + '" target="_blank" rel="noopener">Términos y condiciones</a>.</span>' +
                '</label>' +
                '<p class="clc-error" id="clc-error" role="alert"></p>' +
                '<p class="clc-note" id="clc-note"></p>' +
            '</div>' +
            '<div class="clc-actions">' +
                '<button type="button" class="clc-btn clc-ghost" data-clc="cancel">Volver</button>' +
                '<button type="button" class="clc-btn clc-primary" data-clc="ok">Ir a pagar</button>' +
            '</div>';
        document.body.appendChild(dialog);

        checkbox = dialog.querySelector('#clc-accept');
        label = dialog.querySelector('.clc-check');
        confirmBtn = dialog.querySelector('[data-clc="ok"]');
        emailWrap = dialog.querySelector('.clc-email');
        emailInput = dialog.querySelector('#clc-email');
        listEl = dialog.querySelector('#clc-list');
        leadEl = dialog.querySelector('#clc-lead');
        titleEl = dialog.querySelector('#clc-title');
        noteEl = dialog.querySelector('#clc-note');
        errorEl = dialog.querySelector('#clc-error');
        labelText = dialog.querySelector('#clc-accept-text');
        emailInput.addEventListener('input', function () {
            emailInput.removeAttribute('aria-invalid');
            errorEl.textContent = '';
        });
        emailInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); confirmBtn.click(); }
        });

        checkbox.addEventListener('change', function () {
            if (!checkbox.checked) return;
            label.classList.remove('clc-nudge');
            errorEl.textContent = '';
        });
        confirmBtn.addEventListener('click', function () {
            // Se revisa en el orden en que se ve: primero el correo, despues la casilla. Siempre se dice que falta.
            var email = emailInput.value.trim();
            if (pending && pending.askEmail && !EMAIL_RE.test(email)) {
                emailInput.setAttribute('aria-invalid', 'true');
                errorEl.textContent = email ? 'Revisa tu correo: parece incompleto.' : 'Escribe tu correo para enviarte el comprobante.';
                emailInput.focus();
                return;
            }
            if (!checkbox.checked) {
                label.classList.add('clc-nudge');
                errorEl.textContent = 'Marca la casilla para continuar.';
                checkbox.focus();
                return;
            }
            var job = pending;
            pending = null;
            dialog.close();
            if (job) job.onAccept(email);
        });
        dialog.querySelector('[data-clc="cancel"]').addEventListener('click', function () { dialog.close(); });
        dialog.addEventListener('click', function (e) { if (e.target === dialog) dialog.close(); });
        dialog.addEventListener('close', function () {
            if (pending && typeof pending.onCancel === 'function') pending.onCancel();
            pending = null;
        });
    }

    /**
     * Muestra el aviso; si el comprador acepta, ejecuta onAccept(correo).
     * opciones: { onCancel: function, askEmail: boolean (pide el correo en el aviso) }
     */
    function textoLista(variante, product) {
        if (variante === 'mcp') return LISTA_MCP;
        if (variante === 'monitor') return LISTA_MONITOR;
        if (variante === 'servicio') return LISTA_SERVICIO;
        return listaProducto(product);
    }

    function textoLead(variante) {
        if (variante === 'mcp') return LEAD_MCP;
        if (variante === 'monitor') return LEAD_MONITOR;
        if (variante === 'servicio') return LEAD_SERVICIO;
        return LEAD_PRODUCTO;
    }

    function enlaceTerminos(variante) {
        if (variante === 'mcp') return '/terminos#mcp';
        if (variante === 'monitor') return '/terminos#monitor';
        if (variante === 'servicio') return '/terminos#asistente-pyme';
        return TERMS_URL;
    }

    function confirm(onAccept, options) {
        options = options || {};
        if (!dialog) build();
        if (typeof dialog.showModal !== 'function') {
            // Navegadores sin <dialog>: confirmacion nativa con el mismo contenido
            var ok = window.confirm(options.variante === 'servicio'
                ? 'Estás comprando un pase de acceso al Asistente Laboral Pyme por los días del producto, desde que se confirma el pago. No se renueva solo. Puedes pedir el reembolso total dentro de 14 días corridos desde la compra. ¿Aceptas los Términos y condiciones y continúas al pago?'
                : options.variante === 'mcp'
                ? 'Estás comprando el Add-on Conector MCP (Claude y ChatGPT, solo lectura sobre empresas sincronizadas). Reembolso total dentro de 14 días corridos o antes de la habilitación. ¿Aceptas los Términos y condiciones y continúas al pago?'
                : options.variante === 'monitor'
                ? 'Estás comprando el Monitor Tributario y Previsional (conexión automática en validación; tu período corre desde que activamos tu empresa). Reembolso total dentro de 14 días corridos o antes de la activación. ¿Aceptas los Términos y condiciones y continúas al pago?'
                : 'Producto digital de entrega inmediata: no aplica el derecho a retracto ' +
                '(art. 3 bis letra b, Ley 19.496). ¿Aceptas los Términos y condiciones y continúas al pago?');
            var mail = options.askEmail ? (window.prompt('Correo para el comprobante:') || '').trim() : '';
            if (ok && (!options.askEmail || EMAIL_RE.test(mail))) onAccept(mail);
            else if (typeof options.onCancel === 'function') options.onCancel();
            return;
        }
        pending = { onAccept: onAccept, onCancel: options.onCancel, askEmail: !!options.askEmail };
        var item = GA_ITEMS[options.product];
        if (item) {
            titleEl.textContent = (item.titulo || item.item_name) + ' · ';
            var precio = document.createElement('span');
            precio.className = 'clc-price';
            precio.textContent = '$' + String(item.price).replace(/\B(?=(\d{3})+$)/g, '.');
            titleEl.appendChild(precio);
        } else {
            titleEl.textContent = 'Antes de ir a pagar';
        }
        listEl.innerHTML = textoLista(options.variante, options.product);
        noteEl.textContent = options.variante === 'servicio' ? NOTA_SERVICIO : options.variante ? '' : NOTA_PRODUCTO;
        noteEl.hidden = !noteEl.textContent;
        labelText.textContent = options.variante ? CASILLA_SERVICIO : CASILLA_PRODUCTO;
        errorEl.textContent = '';
        dialog.querySelector('.clc-check a').setAttribute('href', enlaceTerminos(options.variante));
        leadEl.textContent = textoLead(options.variante);
        emailWrap.hidden = !options.askEmail;
        if (options.defaultEmail && !emailInput.value) emailInput.value = options.defaultEmail;
        emailInput.removeAttribute('aria-invalid');
        checkbox.checked = false;
        label.classList.remove('clc-nudge');
        if (!dialog.open) dialog.showModal();
        // En pantallas tactiles no se enfoca el correo: el teclado taparia que se compra y el boton de pago
        var tactil = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
        if (options.askEmail && !tactil) emailInput.focus(); else titleEl.focus({ preventScroll: true });
    }

    /** Muestra el aviso y, si el comprador acepta, abre el pago. opciones: { newTab, onCancel } */
    function go(url, options) {
        options = options || {};
        confirm(function () {
            if (options.newTab) window.open(url, '_blank', 'noopener');
            else window.location.href = url;
        }, options);
    }

    function onLinkClick(e) {
        if (e.defaultPrevented || (e.type === 'auxclick' && e.button !== 1)) return;
        // Botones de compra declarativos: <button data-clc-buy="informe">
        var buy = e.target.closest && e.target.closest('[data-clc-buy]');
        if (buy && e.type === 'click') {
            e.preventDefault();
            buyKit(buy.getAttribute('data-clc-buy'), {}, { askEmail: true });
            return;
        }
        var a = e.target.closest && e.target.closest('a[href]');
        if (!a || !FLOW_LINK.test(a.href)) return;
        e.preventDefault();
        var newTab = a.target === '_blank' || e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1;
        go(a.href, { newTab: newTab });
    }

    document.addEventListener('click', onLinkClick, true);
    document.addEventListener('auxclick', onLinkClick, true);

    /*
     * Medicion del embudo en GA4 para los nueve productos de pago. Una sola tabla, para que
     * view_item, begin_checkout y purchase lleguen con el mismo item_id e item_name.
     * Precios y nombres deben coincidir con api/_flow.js.
     */
    var GA_ITEMS = {
        blindaje: { item_id: 'blindaje', item_name: 'Kit Blindaje Laboral Pyme 2026', price: 19990 },
        datos: { item_id: 'datos', item_name: 'Kit Ley 21.719 Protección de Datos 2026', price: 29990 },
        despido: { item_id: 'despido', item_name: 'Pack Cartas de Despido por Causal 2026', price: 9990 },
        finiquito: { item_id: 'finiquito', item_name: 'Finiquito para Notaría (Word + PDF)', price: 9990 },
        contrato: { item_id: 'contrato', item_name: 'Contrato de Trabajo a la Medida (Word + PDF)', price: 12990 },
        informe: { item_id: 'informe', item_name: 'Informe Ejecutivo de Costo Empresa (PDF)', price: 4990 },
        finiquito_reserva: { item_id: 'finiquito_reserva', item_name: 'Informe Finiquito + Carta de Reserva de Derechos (PDF)', price: 2490 },
        carta_cobro: { item_id: 'carta_cobro', item_name: 'Carta de cobro de finiquito + solicitud de documentos (PDF)', price: 1990 },
        liquidacion: { item_id: 'liquidacion', item_name: 'Liquidación de Sueldo en PDF', price: 2990 },
        liquidacion5: { item_id: 'liquidacion5', item_name: 'Pack 5 Liquidaciones de Sueldo en PDF', price: 9990 },
        anexo: { item_id: 'anexo', item_name: 'Anexo de Contrato de Trabajo (Word + PDF)', price: 7990 },
        casahogar: { item_id: 'casahogar', item_name: 'Pack Asesora del Hogar al dia (Contrato + 1a Liquidacion)', titulo: 'Pack Asesora del Hogar al día (Contrato + 1.ª Liquidación)', price: 14990 },
        pyme3: { item_id: 'pyme3', item_name: 'Pase Pyme 3 meses', price: 19990 },
        pyme12: { item_id: 'pyme12', item_name: 'Pase Pyme 12 meses', price: 59990 },
        monitor12: { item_id: 'monitor12', item_name: 'Monitor Tributario y Previsional 12 meses', price: 79900 },
        monitor1: { item_id: 'monitor1', item_name: 'Monitor Tributario y Previsional 1 mes', price: 9990 },
        mcp12: { item_id: 'mcp12', item_name: 'Add-on Conector MCP (Claude y ChatGPT) 12 meses', price: 35581 },
        mcp1: { item_id: 'mcp1', item_name: 'Add-on Conector MCP (Claude y ChatGPT) 1 mes', price: 4153 }
    };

    function track(eventName, product, extra) {
        var item = GA_ITEMS[product];
        if (!item || typeof window.gtag !== 'function') return;
        var data = { currency: 'CLP', value: item.price, items: [{ item_id: item.item_id, item_name: item.item_name, price: item.price, quantity: 1 }] };
        for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) data[k] = extra[k];
        try { window.gtag('event', eventName, data); } catch (e) {}
    }

    /*
     * Clic en un llamado a la accion de una calculadora o guia: <a data-cta="producto" data-cta-slot="lugar">.
     * "producto" es el item_id de GA_ITEMS (blindaje, finiquito...) o un identificador libre (anexo-40h,
     * costo-empresa, portal-empleadores) con data-cta-name. Se envia select_promotion de GA4.
     */
    function onCtaClick(e) {
        if (e.defaultPrevented || (e.type === 'auxclick' && e.button !== 1)) return;
        var a = e.target.closest && e.target.closest('a[data-cta]');
        if (!a || typeof window.gtag !== 'function') return;
        var slug = a.getAttribute('data-cta');
        var item = GA_ITEMS[slug];
        var data = {
            promotion_id: slug,
            promotion_name: item ? item.item_name : (a.getAttribute('data-cta-name') || slug),
            creative_slot: a.getAttribute('data-cta-slot') || '',
            location_id: window.location.pathname,
            transport_type: 'beacon'
        };
        if (item) data.items = [{ item_id: item.item_id, item_name: item.item_name, price: item.price, quantity: 1 }];
        try { window.gtag('event', 'select_promotion', data); } catch (err) {}
    }

    document.addEventListener('click', onCtaClick, true);
    document.addEventListener('auxclick', onCtaClick, true);

    /**
     * Compra (kit o generador): aviso, pago creado en el servidor (/api/checkout) y salida a Flow.
     * buyer: { email, nombre, empresa, telefono, rubro }
     * opciones: { onAccept, onCancel, onError(mensaje), askEmail (si buyer no trae correo), defaultEmail,
     *             endpoint (por defecto /api/checkout; el Pase usa /api/pyme/comprar), headers (extra), variante ('servicio' para el Pase) }
     */
    function buyKit(product, buyer, options) {
        options = options || {};
        track('add_to_cart', product);
        function fail(message) {
            message = message || 'No pudimos conectar con Flow. Intenta de nuevo en unos minutos.';
            if (typeof options.onError === 'function') options.onError(message);
            else window.alert(message);
        }
        confirm(function (email) {
            if (typeof options.onAccept === 'function') options.onAccept();
            track('begin_checkout', product);
            var payload = { product: product };
            for (var k in buyer) if (Object.prototype.hasOwnProperty.call(buyer, k)) payload[k] = buyer[k];
            if (options.askEmail) payload.email = email;
            var headers = { 'Content-Type': 'application/json' };
            for (var h in options.headers) if (Object.prototype.hasOwnProperty.call(options.headers, h)) headers[h] = options.headers[h];
            fetch(options.endpoint || '/api/checkout', {
                method: 'POST',
                credentials: 'same-origin',
                headers: headers,
                body: JSON.stringify(payload)
            }).then(function (r) {
                return r.json().then(function (data) { return { ok: r.ok, data: data }; });
            }).then(function (res) {
                if (res.ok && res.data.url) window.location.href = res.data.url;
                else fail(res.data && res.data.error);
            }).catch(function () { fail(); });
        }, { onCancel: options.onCancel, askEmail: options.askEmail, defaultEmail: options.defaultEmail, variante: options.variante, product: product });
    }

    /*
     * Desbloqueo de generadores. Al volver de Flow la URL trae ?p=&o=&e=&sig= firmados por
     * el servidor; /api/unlock los valida y se guardan hasta que vencen (48 h).
     * El documento se arma en el navegador, asi que esto cierra el desbloqueo por URL
     * (?pago=exito), no protege contra quien edite el codigo de la pagina.
     */
    function storedUnlock(product) {
        try {
            var u = JSON.parse(localStorage.getItem('cl_unlock_' + product) || 'null');
            if (u && u.p === product && u.expiresAt > Date.now()) return u;
            localStorage.removeItem('cl_unlock_' + product);
        } catch (e) {}
        return null;
    }

    // Venta de un generador en GA4, una vez por orden (los kits la cuentan en /compra-exitosa)
    function trackPurchase(u) {
        try {
            if (localStorage.getItem('cl_purchase_' + u.o) === '1') return;
            localStorage.setItem('cl_purchase_' + u.o, '1');
        } catch (e) {}
        track('purchase', u.p, { transaction_id: u.o });
    }

    function showCortesiaBanner() {
        try {
            if (sessionStorage.getItem('cl_cortesia_cerrado') === '1') return;
        } catch (e) {}
        if (document.getElementById('cl-cortesia-banner')) return;
        var box = document.createElement('aside');
        box.id = 'cl-cortesia-banner';
        box.className = 'no-print';
        box.setAttribute('aria-label', 'Pase incluido del Asistente Laboral Pyme');
        box.style.cssText = 'position:fixed;bottom:16px;right:16px;left:16px;max-width:460px;margin-left:auto;z-index:9990;background:#00382E;color:#ffffff;border-radius:16px;padding:14px 16px;box-shadow:0 14px 36px rgba(0,20,16,.28);border:1px solid rgba(255,183,3,.45);display:flex;align-items:center;justify-content:space-between;gap:12px;font-family:inherit;';
        box.innerHTML =
            '<div style="min-width:0;flex:1">' +
            '<p style="margin:0 0 3px;font-size:12px;font-weight:800;color:#FFB703;text-transform:uppercase;letter-spacing:.04em">Incluido en tu compra</p>' +
            '<p style="margin:0;font-size:13px;line-height:1.4;color:#ffffff">Tienes <strong>60 días gratis</strong> del Asistente Laboral Pyme con tu correo, sin renovación automática.</p>' +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0">' +
            '<a href="app" data-cta="asistente-pyme" data-cta-name="Asistente Laboral Pyme" data-cta-slot="generador-postcompra" style="background:#FFB703;color:#111827 !important;text-decoration:none;font-weight:800;font-size:12px;padding:9px 12px;border-radius:999px;white-space:nowrap">Entrar con mi correo</a>' +
            '<button type="button" id="cl-cortesia-cerrar" aria-label="Cerrar aviso" style="background:transparent;border:0;color:#ffffff;font-size:18px;line-height:1;cursor:pointer;padding:6px 8px">×</button>' +
            '</div>';
        document.body.appendChild(box);
        document.getElementById('cl-cortesia-cerrar').addEventListener('click', function () {
            try { sessionStorage.setItem('cl_cortesia_cerrado', '1'); } catch (e) {}
            box.remove();
        });
    }

    function unlockFromUrl(product) {
        var q = new URLSearchParams(window.location.search);
        if (q.get('p') !== product || !q.get('sig')) return Promise.resolve(storedUnlock(product));
        var u = { p: product, o: q.get('o'), e: q.get('e'), sig: q.get('sig') };
        ['p', 'o', 'e', 'sig'].forEach(function (k) { q.delete(k); });
        try {
            var rest = q.toString();
            window.history.replaceState({}, document.title, window.location.pathname + (rest ? '?' + rest : '') + window.location.hash);
        } catch (e) {}
        return fetch('/api/unlock', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(u)
        }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
            if (!d || !d.ok) return storedUnlock(product);
            u.expiresAt = d.expiresAt;
            try { localStorage.setItem('cl_unlock_' + product, JSON.stringify(u)); } catch (e) {}
            // Un desbloqueo que viene del Pase Pyme (orden PYME-...) no es una venta del generador: no se cuenta en GA4
            if (String(u.o || '').indexOf('PYME-') !== 0) {
                trackPurchase(u);
                showCortesiaBanner();
            }
            return u;
        }).catch(function () { return storedUnlock(product); });
    }

    window.CLCheckout = { go: go, confirm: confirm, buyKit: buyKit, track: track, unlockFromUrl: unlockFromUrl, storedUnlock: storedUnlock };
})();
