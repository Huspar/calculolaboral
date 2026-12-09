/* CalculoLaboral · recuerda de dónde llegó la visita y lo agrega a cada lead (/api/send-lead) */
(function () {
    var KEY = 'cl_origen';
    var origen;
    try { origen = sessionStorage.getItem(KEY); } catch (e) { origen = null; }
    if (!origen) {
        var ref = '';
        try {
            var r = new URL(document.referrer);
            if (r.hostname && r.hostname !== location.hostname) ref = r.hostname;
        } catch (e) { /* sin referer */ }
        var q = new URLSearchParams(location.search);
        var utm = q.get('utm_source') || (q.get('gclid') ? 'google-ads' : '');
        origen = ((ref || 'directo/sin referer') + (utm ? ' (utm ' + utm + ')' : '') + ' → ' + location.pathname).slice(0, 160);
        try { sessionStorage.setItem(KEY, origen); } catch (e) { /* storage bloqueado */ }
    }
    var nativeFetch = window.fetch;
    if (!nativeFetch) return;
    window.fetch = function (url, opts) {
        try {
            if (typeof url === 'string' && url.indexOf('/api/send-lead') !== -1 && opts && typeof opts.body === 'string') {
                var b = JSON.parse(opts.body);
                if (b && typeof b === 'object' && !b.origen) {
                    b.origen = origen;
                    opts = Object.assign({}, opts, { body: JSON.stringify(b) });
                }
            }
        } catch (e) { /* nunca bloquear el envío */ }
        return nativeFetch.call(this, url, opts);
    };
})();

/* Correo con el dominio mal escrito (gmial.com, hotmail.con…): al salir del campo sugiere la corrección.
   Vale para todo input[type=email] de la página, también los que se crean después (modales, aviso de compra). */
(function () {
    var DOMINIOS = {
        'gmail.com': ['gmial.com', 'gmal.com', 'gmai.com', 'gamil.com', 'gmali.com', 'gnail.com', 'gmaill.com', 'gmail.co', 'gmail.cl', 'gmail.con', 'gmail.cm', 'gmail.om', 'gmail.comm', 'gmail.coom', 'gmeil.com', 'gimail.com', 'g.mail.com'],
        'hotmail.com': ['hotmial.com', 'hotmal.com', 'hotmai.com', 'hotamil.com', 'hotmaill.com', 'hotmail.co', 'hotmail.con', 'hotmail.cm', 'homail.com', 'hormail.com', 'hotnail.com', 'jotmail.com'],
        'yahoo.com': ['yaho.com', 'yahooo.com', 'yahoo.co', 'yahoo.con', 'yhoo.com', 'yahho.com'],
        'outlook.com': ['outlok.com', 'outloo.com', 'outlook.co', 'outlook.con', 'otlook.com', 'outllok.com'],
        'icloud.com': ['iclod.com', 'icloud.co', 'icloud.con', 'iclould.com']
    };
    var MAPA = {};
    Object.keys(DOMINIOS).forEach(function (bueno) { DOMINIOS[bueno].forEach(function (malo) { MAPA[malo] = bueno; }); });

    function sugerir(valor) {
        var v = String(valor || '').trim().toLowerCase(), i = v.lastIndexOf('@');
        if (i < 1 || i === v.length - 1) return null;
        var dom = v.slice(i + 1), bueno = MAPA[dom];
        if (!bueno && /\.(con|cmo|comm|vom|xom)$/.test(dom)) bueno = dom.replace(/\.[a-z]+$/, '.com');
        return bueno && bueno !== dom ? v.slice(0, i + 1) + bueno : null;
    }
    if (typeof module === 'object' && module.exports) { module.exports = { sugerir: sugerir }; return; }

    function quitar(input) {
        var n = input.nextElementSibling;
        if (n && n.getAttribute && n.getAttribute('data-cl-sugerencia') !== null) n.parentNode.removeChild(n);
    }
    function revisar(input) {
        quitar(input);
        var s = sugerir(input.value);
        if (!s) return;
        var p = document.createElement('p');
        p.setAttribute('data-cl-sugerencia', '');
        p.setAttribute('role', 'status');
        p.style.cssText = 'margin:4px 0 0;font-size:13px;line-height:1.4;color:#334155;text-align:left;';
        p.appendChild(document.createTextNode('¿Quisiste decir '));
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = s;
        b.style.cssText = 'padding:0;border:0;background:none;font:inherit;font-weight:700;color:#00382E;text-decoration:underline;cursor:pointer;';
        b.addEventListener('click', function () {
            input.value = s;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
            quitar(input);
            input.focus();
        });
        p.appendChild(b);
        p.appendChild(document.createTextNode('?'));
        input.parentNode.insertBefore(p, input.nextSibling);
    }
    function esCorreo(t) { return t && t.tagName === 'INPUT' && String(t.type).toLowerCase() === 'email'; }
    document.addEventListener('focusout', function (e) { if (esCorreo(e.target)) revisar(e.target); }, true);
    document.addEventListener('input', function (e) { if (esCorreo(e.target) && !sugerir(e.target.value)) quitar(e.target); }, true);
})();
