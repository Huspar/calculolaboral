/**
 * Vercel Serverless Function: send-lead
 * Intermediates between Cálculo Laboral client forms and Resend (transactional email).
 * Sends the lead notification to JHON (CC) and the requested guide/resource to the USER.
 *
 * Hardened (2026-06):
 *  - Strict CORS allowlist (no wildcard)
 *  - In-memory IP rate limit (10 req / 10 min per IP)
 *  - Honeypot field to catch bots
 *  - Input validation: name (1-80), email RFC-lite, phone digits-only (<=20), tipo enum, monto numeric (<=20 chars)
 *  - Body size limit (4KB)
 *  - No hardcoded credential fallbacks: RESEND_API_KEY must be set in Vercel env or the request fails fast.
 *  - Generic error responses (no internal details leaked)
 *  - HTML-escaped email content
 *  - LeadMagnet tipo: also sends a welcome email with the guide link to the user
 */

const ALLOWED_ORIGINS = new Set([
    'https://calculolaboral.cl',
    'https://www.calculolaboral.cl',
    'http://localhost:3000',
    'http://localhost:5500'
]);

const TIPO_ALLOWED = new Set(['Finiquito', 'Sueldo Liquido', 'Sueldo Líquido', 'Contacto', 'LeadMagnet', 'AnexoChecklist', 'Despido', 'CartaDespido', 'ProtocoloKarin', 'InformePDF', 'Consulta Legal', 'Pyme', 'Multa DT', 'Kit Laboral', 'Demanda Despido Injustificado', 'Despido Art. 160', 'Otro']);

// Leads para abogados: basta un teléfono/WhatsApp válido, el correo es opcional
const TIPO_ABOGADO = new Set(['Consulta Legal', 'Despido', 'Demanda Despido Injustificado', 'Despido Art. 160']);

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const RATE_LIMIT_MAX = 10; // max requests per IP per window
const ipBuckets = new Map(); // ip -> { count, resetAt }

const MAX_BODY_BYTES = 4096;
// Segmento de Resend «Descargas de informes» (contactos que descargaron un informe PDF)
const SEGMENTO_DESCARGAS = '0f564729-e489-4774-8d8d-272cf528258e';
// Segmento «Novedades (con permiso)»: solo quienes marcaron la casilla que incluye guías y novedades
// (desde el 10-dic-2026). Las descargas anteriores aceptaron solo la copia: no están aquí.
const SEGMENTO_NOVEDADES = '38921587-b0ad-4374-8121-608b99adcfd4';

const FROM_ADDRESS = 'contacto@calculolaboral.cl'; // Verified in Resend on 2026-07-01 (Cloudflare DNS)
const FROM_NAME = 'Cálculo Laboral';
const NOTIFY_JHON = 'jhonfcj@gmail.com';
const GUIDE_URL = 'https://calculolaboral.cl/Articulos/lead-magnet-finiquito.pdf';
const DESPIDO_PACK_URL = 'https://calculolaboral.cl/descargas/Pack_Modelos_Cartas_Despido_Chile_2026.zip';
const DESPIDO_DOCX_ART161_URL = 'https://calculolaboral.cl/descargas/01_Modelo_Carta_Despido_Art161_Necesidades_Empresa_2026.docx';
const DESPIDO_DOCX_ART160_URL = 'https://calculolaboral.cl/descargas/02_Modelo_Carta_Despido_Art160_N3_Inasistencia_Injustificada_2026.docx';
const DESPIDO_DOCX_CHECKLIST_URL = 'https://calculolaboral.cl/descargas/03_Checklist_Legal_Envio_Carta_Despido_y_Plazos_DT_2026.docx';
const KARIN_BASE = 'https://calculolaboral.cl/descargas/';
const KARIN_PACK_URL = KARIN_BASE + 'Pack_Ley_Karin_Basico_2026.zip';
const KARIN_DOCS = [
    ['01_Estructura_Protocolo_Ley_Karin_2026.docx', 'Estructura del protocolo de prevención (para completar)'],
    ['02_Formulario_Recepcion_Denuncia_Ley_Karin_2026.docx', 'Formulario de recepción de denuncia'],
    ['03_Comprobante_Entrega_Protocolo_Ley_Karin_2026.docx', 'Comprobante de entrega del protocolo al trabajador'],
];

function getClientIp(req) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.length > 0) {
        return xff.split(',')[0].trim();
    }
    return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function rateLimit(ip) {
    const now = Date.now();
    const bucket = ipBuckets.get(ip);
    if (!bucket || now > bucket.resetAt) {
        ipBuckets.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
        return { allowed: true, remaining: RATE_LIMIT_MAX - 1 };
    }
    if (bucket.count >= RATE_LIMIT_MAX) {
        return { allowed: false, remaining: 0, retryAfter: Math.ceil((bucket.resetAt - now) / 1000) };
    }
    bucket.count += 1;
    return { allowed: true, remaining: RATE_LIMIT_MAX - bucket.count };
}

function escapeHtml(value) {
    if (typeof value !== 'string') return '';
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function isValidEmail(email) {
    // RFC 5322 lite — good enough to reject obvious garbage, server still does the real validation.
    return typeof email === 'string'
        && email.length <= 254
        && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email);
}

const DISPOSABLE_EMAIL_DOMAINS = new Set([
    'mailinator.com', '10minutemail.com', 'tempmail.com', 'temp-mail.org',
    'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org', 'sharklasers.com',
    'yopmail.com', 'yopmail.fr', 'yopmail.net', 'trashmail.com', 'trashmail.net',
    'getnada.com', 'dispostable.com', 'fakeinbox.com', 'generator.email',
    'throwawaymail.com', 'maildrop.cc', 'inboxkitten.com', 'mytemp.email',
    'mohmal.com', 'fakemailgenerator.com', 'crazymailing.com', 'tempail.com',
    'emailondeck.com', 'burnermail.io', 'minuteinbox.com', 'tempmailo.com',
    'guerrillamailblock.com', 'pokemail.net', 'spam4.me', 'grr.la', 'discard.email',
    'harakirimail.com', 'mailcatch.com', 'tempr.email', 'dropmail.me'
]);

function isDisposableEmail(email) {
    if (typeof email !== 'string') return false;
    const parts = email.toLowerCase().split('@');
    if (parts.length !== 2) return false;
    const domain = parts[1].trim();
    return DISPOSABLE_EMAIL_DOMAINS.has(domain);
}

async function verifyTurnstile(token, ip) {
    const secret = process.env.TURNSTILE_SECRET_KEY;
    if (!secret) {
        // Not configured in environment variables: allow pass-through without breaking
        return { success: true, bypassed: true };
    }
    if (!token || typeof token !== 'string') {
        return { success: false, reason: 'missing-token' };
    }
    try {
        const formData = new URLSearchParams();
        formData.append('secret', secret);
        formData.append('response', token);
        if (ip && ip !== 'unknown') formData.append('remoteip', ip);

        const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
            method: 'POST',
            body: formData,
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });
        const data = await res.json();
        return { success: !!data.success, data };
    } catch (e) {
        console.error('Turnstile verification request error');
        return { success: false, reason: 'network-error' };
    }
}

function maskEmail(email) {
    if (typeof email !== 'string') return '***';
    const parts = email.split('@');
    if (parts.length !== 2) return '***';
    const user = parts[0];
    const maskedUser = user.length <= 2 ? user[0] + '***' : user[0] + '***' + user.slice(-1);
    return `${maskedUser}@${parts[1]}`;
}

function sanitizeName(value) {
    if (typeof value !== 'string') return '';
    return value.trim().slice(0, 80);
}

function sanitizePhone(value) {
    if (typeof value !== 'string') return '';
    const digits = value.replace(/[^\d+\s\-]/g, '').trim();
    return digits.slice(0, 20);
}

function sanitizeMonto(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return String(Math.min(Math.max(value, 0), 1e12));
    if (typeof value !== 'string') return '0';
    const cleaned = value.replace(/[^\d.,\-]/g, '').slice(0, 20);
    return cleaned || '0';
}

function sanitizeTipo(value) {
    if (typeof value !== 'string') return 'Finiquito';
    const trimmed = value.trim().slice(0, 40);
    return TIPO_ALLOWED.has(trimmed) ? trimmed : 'Otro';
}

function setCors(req, res) {
    const origin = req.headers.origin;
    if (typeof origin === 'string' && ALLOWED_ORIGINS.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.setHeader('Access-Control-Max-Age', '600');
    }
}

module.exports = async (req, res) => {
    setCors(req, res);

    if (req.method === 'OPTIONS') {
        return res.status(204).end();
    }

    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return res.status(405).json({ error: 'Method not allowed' });
    }

    // Block cross-origin POSTs that did not pass the allowlist (CSRF mitigation).
    const origin = req.headers.origin;
    if (typeof origin === 'string' && !ALLOWED_ORIGINS.has(origin)) {
        return res.status(403).json({ error: 'Origin not allowed' });
    }

    // Body size guard
    const contentLength = parseInt(req.headers['content-length'] || '0', 10);
    if (contentLength > MAX_BODY_BYTES) {
        return res.status(413).json({ error: 'Payload too large' });
    }

    const ip = getClientIp(req);
    const rl = rateLimit(ip);
    if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfter || 60));
        return res.status(429).json({ error: 'Too many requests' });
    }

    try {
        // Vercel parses JSON automatically when Content-Type is application/json.
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const {
            nombre,
            correo,
            telefono,
            monto_calculado,
            tipo,
            // Honeypot: must be empty for real users; bots fill it.
            website,
            // Minimum time the form has been on screen (ms). If too short, treat as bot.
            form_rendered_at
        } = body;

        // 1. Cloudflare Turnstile Verification (if configured in env)
        const turnstileToken = body['cf-turnstile-response'] || body.turnstile_token;
        if (process.env.TURNSTILE_SECRET_KEY) {
            const turnstileResult = await verifyTurnstile(turnstileToken, ip);
            if (!turnstileResult.success) {
                return res.status(403).json({ error: 'Verificación de seguridad fallida. Por favor recarga e intenta nuevamente.' });
            }
        }

        if (typeof website === 'string' && website.trim().length > 0) {
            // Silently accept to look like a success without sending anything.
            return res.status(200).json({ success: true });
        }

        if (typeof form_rendered_at === 'number' && Date.now() - form_rendered_at < 1500) {
            return res.status(200).json({ success: true });
        }

        const cleanName = sanitizeName(nombre);
        const cleanEmail = (typeof correo === 'string' ? correo.trim().toLowerCase() : '');

        if (!cleanName) {
            return res.status(400).json({ error: 'Nombre es obligatorio.' });
        }
        const cleanPhone = sanitizePhone(telefono);
        const cleanMonto = sanitizeMonto(monto_calculado);
        const cleanTipo = sanitizeTipo(tipo);
        // Casilla del informe PDF que incluye guías y novedades (solo cuenta si llega exactamente true)
        const aceptaNovedades = cleanTipo === 'InformePDF' && body.novedades === true;
        const phoneDigits = cleanPhone.replace(/\D/g, '');
        const emailOptional = TIPO_ABOGADO.has(cleanTipo) && phoneDigits.length >= 8;
        const hasEmail = cleanEmail.length > 0;

        if (TIPO_ABOGADO.has(cleanTipo) && !hasEmail && phoneDigits.length < 8) {
            return res.status(400).json({ error: 'Ingresa un WhatsApp o teléfono válido.' });
        }
        if (hasEmail || !emailOptional) {
            if (!isValidEmail(cleanEmail)) {
                return res.status(400).json({ error: 'Correo no válido.' });
            }
            if (isDisposableEmail(cleanEmail)) {
                return res.status(400).json({ error: 'Por favor ingresa un correo electrónico corporativo o personal válido.' });
            }
        }

        // Resend API key must come from Vercel env. No hardcoded fallbacks.
        const resendApiKey = process.env.RESEND_API_KEY;

        if (!resendApiKey) {
            console.error('send-lead: missing RESEND_API_KEY env var');
            return res.status(500).json({ error: 'Service not configured' });
        }

        const fechaLocal = new Date().toLocaleDateString('es-CL');

        // Nombre y correo los escribe el visitante: escapados para todo lo que va al HTML.
        // Los asuntos son texto plano y usan cleanName.
        const safeName = escapeHtml(cleanName);
        const safeEmail = escapeHtml(cleanEmail);

        // Email body builders: callers pass already-escaped HTML; the text version strips tags and decodes entities
        function buildEmailHtml({ title, intro, body }) {
            return `<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"></head>
<body style="font-family: -apple-system, system-ui, sans-serif; color: #0f172a; line-height: 1.5; max-width: 560px; margin: 0 auto; padding: 24px;">
<h1 style="color: #00382E; font-size: 22px; margin: 0 0 16px;">${title}</h1>
<p style="margin: 0 0 16px;">${intro}</p>
<div style="background: #e8f0ee; border-left: 4px solid #00382E; padding: 14px 18px; margin: 0 0 16px; font-size: 14px;">${body}</div>
<hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
<p style="font-size: 12px; color: #475569; margin: 0;">Cálculo Laboral · calculolaboral.cl</p>
</body>
</html>`;
        }

        function htmlToText(html) {
            return html
                .replace(/<[^>]+>/g, '')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'")
                .replace(/&amp;/g, '&');
        }

        function buildEmailText({ intro, body }) {
            return `${htmlToText(intro)}\n\n${htmlToText(body)}\n\n--\nCálculo Laboral · calculolaboral.cl`;
        }

        let userSubject, userHtml, userText;

        if (cleanTipo === 'LeadMagnet') {
            // LeadMagnet: send a welcome email to the user with the guide link
            userSubject = 'Tu guía "Qué hago con mi finiquito" está lista';
            const userIntro = `Hola ${safeName}, gracias por descargar la guía. Aquí tienes el enlace de descarga.`;
            const userBody = `
                <p style="margin: 0 0 12px;"><strong>📘 Guía: Qué hago con mi finiquito</strong></p>
                <p style="margin: 0 0 12px;">6 páginas · lectura de 6 minutos · 3 escenarios de inversión + plan de 90 días.</p>
                <p style="margin: 16px 0; text-align: center;">
                    <a href="${GUIDE_URL}" style="background: #00382E; color: #ffffff !important; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block;">Descargar la guía (PDF)</a>
                </p>
                <p style="margin: 16px 0 0; font-size: 13px; color: #475569;">El enlace de descarga funciona en cualquier dispositivo. Puedes compartir la guía con quien quieras. Es material informativo y no constituye asesoría financiera ni legal.</p>
                <p style="margin: 20px 0 6px; font-size: 13px;"><strong>Mientras decides qué hacer con tu plata:</strong></p>
                <ul style="margin: 0 0 14px; padding-left: 20px; font-size: 13px; color: #334155;">
                    <li style="margin-bottom: 6px;"><a href="https://calculolaboral.cl/finiquito_calculator" style="color: #00382E; font-weight: 600;">Recalcula tu finiquito con tus datos reales (gratis)</a>.</li>
                    <li style="margin-bottom: 6px;">¿Necesitas el documento para firmar ante ministro de fe? <a href="https://calculolaboral.cl/generador-finiquito-chile?utm_source=guia-finiquito&amp;utm_medium=email" style="color: #00382E; font-weight: 600;">Generador de Finiquito para Notaría ($9.990)</a>.</li>
                    <li style="margin-bottom: 6px;">¿Despido sin aviso, justificación dudosa o pago incompleto? <a href="https://calculolaboral.cl/finiquito_calculator#revision-caso" style="color: #00382E; font-weight: 600;">Envía tu caso para una revisión legal confidencial</a>.</li>
                </ul>
            `;
            userHtml = buildEmailHtml({ title: 'Tu guía está lista 📘', intro: userIntro, body: userBody });
            userText = buildEmailText({ intro: userIntro, body: userBody });
        } else if (cleanTipo === 'AnexoChecklist') {
            // AnexoChecklist: lo que promete el formulario del generador de Anexo 40 Horas
            // (antes enviaba por error la guia del finiquito, que es para trabajadores)
            userSubject = 'Tu Anexo de Jornada 42 horas y el Checklist Preventivo de la DT';
            const userIntro = `Hola ${safeName}, gracias por solicitar el material. Aquí tienes los enlaces para dejar tu pyme lista antes de una fiscalización.`;
            const userBody = `
                <ul style="margin: 0 0 14px; padding-left: 20px; font-size: 13px; color: #334155;">
                    <li style="margin-bottom: 6px;"><a href="https://calculolaboral.cl/generador-anexo-40-horas" style="color: #00382E; font-weight: 600;">Generar el Anexo de Jornada 42 horas en Word (gratis)</a>: complétalo con los datos de tu empresa y descárgalo listo para firmar (Ley 21.561).</li>
                    <li style="margin-bottom: 6px;"><a href="https://calculolaboral.cl/checklist-fiscalizacion-dt-pymes-chile" style="color: #00382E; font-weight: 600;">Checklist Preventivo de la Dirección del Trabajo (gratis)</a>: los 10 documentos que revisa una fiscalización y cómo tenerlos al día.</li>
                    <li style="margin-bottom: 6px;">Para el resto del cumplimiento: <a href="https://calculolaboral.cl/kit-cumplimiento-laboral-pymes" style="color: #00382E; font-weight: 600;">Kit Blindaje Laboral Pyme ($19.990)</a> con 21 modelos en Word y protocolo Ley Karin.</li>
                </ul>
                <p style="margin: 0 0 12px; font-size: 12px; color: #475569;">Si el anexo no descargó en la página, vuelve a generarlo desde el primer enlace: el archivo Word se arma en tu navegador con los datos que ya completaste.</p>
            `;
            userHtml = buildEmailHtml({ title: 'Tu material para la fiscalización', intro: userIntro, body: userBody });
            userText = buildEmailText({ intro: userIntro, body: userBody });
        } else if (cleanTipo === 'CartaDespido') {
            userSubject = 'Tus Modelos de Carta de Despido 2026 (Word .docx)';
            const userIntro = `Hola ${safeName}, gracias por solicitar los modelos de carta de despido en formato Word (.docx).`;
            const userBody = `
                <p style="margin: 0 0 12px;"><strong>📄 Pack de Cartas de Despido Chile 2026</strong></p>
                <p style="margin: 0 0 12px;">Incluye formatos Word (.docx totalmente editables para incorporar membrete y razón social):</p>
                <ul style="margin: 0 0 16px; padding-left: 20px; font-size: 13px; color: #334155;">
                    <li><strong>Modelo 1:</strong> Despido por Necesidades de la Empresa (Art. 161 inc. 1º) con fundamentación técnica y Ley Bustos.</li>
                    <li><strong>Modelo 2:</strong> Despido Disciplinario por Inasistencia Injustificada (Art. 160 Nº 3).</li>
                    <li><strong>Checklist Legal:</strong> Plazos fatales de envío a Correos de Chile y comunicación a la Dirección del Trabajo (DT).</li>
                </ul>
                <p style="margin: 20px 0; text-align: center;">
                    <a href="${DESPIDO_PACK_URL}" style="background: #00382E; color: #ffffff !important; padding: 13px 26px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block; font-size: 14px;">Descargar Pack Completo (.zip)</a>
                </p>
                <div style="background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 16px; margin: 18px 0;">
                    <p style="margin: 0 0 8px; font-size: 13px; font-weight: bold; color: #0f172a;">
                        📱 ¿En tu celular o prefieres descargar los archivos Word directamente?
                    </p>
                    <p style="margin: 0 0 10px; font-size: 12px; color: #475569;">
                        Haz clic en cualquiera de los enlaces directos para abrir o guardar cada documento Word (.docx) sin necesidad de descomprimir:
                    </p>
                    <ul style="margin: 0; padding-left: 18px; font-size: 12.5px; line-height: 1.7;">
                        <li style="margin-bottom: 4px;">
                            <a href="${DESPIDO_DOCX_ART161_URL}" style="color: #00382E; text-decoration: underline; font-weight: 600;">Descargar Modelo 1: Art. 161 Necesidades de la Empresa (.docx)</a>
                        </li>
                        <li style="margin-bottom: 4px;">
                            <a href="${DESPIDO_DOCX_ART160_URL}" style="color: #00382E; text-decoration: underline; font-weight: 600;">Descargar Modelo 2: Art. 160 Nº 3 Inasistencia Injustificada (.docx)</a>
                        </li>
                        <li style="margin-bottom: 0;">
                            <a href="${DESPIDO_DOCX_CHECKLIST_URL}" style="color: #00382E; text-decoration: underline; font-weight: 600;">Descargar Checklist: Plazos y Trámites DT (.docx)</a>
                        </li>
                    </ul>
                </div>
                <div style="background: #fffbeb; border: 1px solid #fef3c7; border-radius: 8px; padding: 12px; margin: 18px 0; font-size: 12.5px; color: #92400e;">
                    <strong>⚠️ Plazo legal (Art. 177):</strong><br>
                    Dentro de los <strong>10 días hábiles</strong> siguientes a la separación del trabajador debes otorgar el finiquito y poner el pago a su disposición, para firmarlo ante ministro de fe.
                </div>
                <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; margin: 14px 0; font-size: 12.5px;">
                    <strong>Soluciones complementarias para tu empresa:</strong><br>
                    • <a href="https://calculolaboral.cl/pack-cartas-despido-chile" style="color: #00382E; font-weight: bold;">Pack de Cartas de Despido por Causal ($9.990)</a>: 22 documentos Word con una carta para cada causal de los artículos 159, 160 y 161, amonestación, descargos y aviso a la Inspección.<br>
                    • <a href="https://calculolaboral.cl/kit-cumplimiento-ley-datos-personales-chile" style="color: #00382E; font-weight: bold;">Kit Ley 21.719 Protección de Datos ($29.990)</a>: 7 instrumentos en Word para adecuar tu pyme a la nueva ley de datos personales (entrada en vigencia postergada al 15 de octubre de 2027 por la Ley N° 21.855). Reduce el riesgo de multas de la Agencia de Protección de Datos.<br>
                    • <a href="https://calculolaboral.cl/kit-cumplimiento-laboral-pymes" style="color: #00382E; font-weight: bold;">Kit Blindaje Laboral ($19.990)</a>: 21 modelos en Word y un manual en PDF con protocolo Ley Karin, anexos de jornada 42 horas, pactos y cláusulas por rubro, y checklist y guía de fiscalización DT.<br>
                    • <a href="https://calculolaboral.cl/generador-finiquito-chile" style="color: #00382E; font-weight: bold;">Generador de Finiquito ($9.990)</a>: cálculo referencial de indemnizaciones y feriado proporcional, y un documento de finiquito para firmar ante ministro de fe.
                </div>
            `;
            userHtml = buildEmailHtml({ title: 'Tus Modelos de Carta de Despido (.docx) 📄', intro: userIntro, body: userBody });
            userText = buildEmailText({ intro: userIntro, body: userBody });
        } else if (cleanTipo === 'ProtocoloKarin') {
            userSubject = 'Tu pack Ley Karin para empresas (Word .docx)';
            const userIntro = `Hola ${safeName}, aquí tienes los documentos de Ley Karin en Word, editables con los datos de tu empresa.`;
            const userBody = `
                <p style="margin: 0 0 12px;"><strong>Pack Ley Karin básico 2026</strong></p>
                <ul style="margin: 0 0 16px; padding-left: 20px; font-size: 13px; color: #334155;">
                    ${KARIN_DOCS.map(([file, label]) => `<li style="margin-bottom: 4px;"><a href="${KARIN_BASE}${file}" style="color: #00382E; text-decoration: underline; font-weight: 600;">${label}</a></li>`).join('')}
                </ul>
                <p style="margin: 20px 0; text-align: center;">
                    <a href="${KARIN_PACK_URL}" style="background: #00382E; color: #ffffff !important; padding: 13px 26px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block; font-size: 14px;">Descargar los 3 documentos (.zip)</a>
                </p>
                <div style="background: #fffbeb; border: 1px solid #fef3c7; border-radius: 8px; padding: 12px; margin: 18px 0; font-size: 12.5px; color: #92400e;">
                    <strong>Si llega una denuncia:</strong> adopta de inmediato medidas de resguardo, decide en 3 días hábiles si investigas o derivas a la Inspección del Trabajo, y si investigas, termina en 30 días hábiles.
                </div>
                <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; margin: 14px 0; font-size: 12.5px;">
                    ¿Prefieres el protocolo ya redactado? El <a href="https://calculolaboral.cl/kit-cumplimiento-laboral-pymes" style="color: #00382E; font-weight: bold;">Kit Blindaje Laboral ($19.990)</a> incluye un modelo de protocolo para completar con los datos de tu empresa, la matriz de riesgos psicosociales, el registro de medidas de resguardo, el acta de entrega del protocolo y anexos de jornada 42 horas.
                </div>
                <p style="margin: 12px 0 0; font-size: 12px; color: #475569;">Son modelos de referencia basados en la Ley 21.643; adáptalos a tu empresa. Guía completa: <a href="https://calculolaboral.cl/protocolo-ley-karin-empresas" style="color: #00382E;">calculolaboral.cl/protocolo-ley-karin-empresas</a></p>
            `;
            userHtml = buildEmailHtml({ title: 'Tu pack Ley Karin (.docx)', intro: userIntro, body: userBody });
            userText = buildEmailText({ intro: userIntro, body: userBody });
        } else if (cleanTipo === 'InformePDF') {
            const esSueldo = body.producto === 'sueldo_liquido';
            const saludo = cleanName && cleanName !== 'Lector' ? `Hola ${safeName},` : 'Hola,';
            const montoTxt = cleanMonto && cleanMonto !== '0' ? '$' + cleanMonto : '';
            const montoNum = parseInt(String(cleanMonto || '').replace(/[^\d]/g, ''), 10) || 0;
            const mostrarSoloAbakos = montoNum > 0 && montoNum < 800000;
            userSubject = esSueldo ? 'Tu cálculo de sueldo líquido - Cálculo Laboral' : 'Tu cálculo de finiquito - Cálculo Laboral';
            const userIntro = `${saludo} aquí tienes una copia del resultado que calculaste en calculolaboral.cl. El informe en PDF lo descargaste desde la página.`;
            const resultado = montoTxt
                ? `<p style="margin: 0 0 12px;"><strong>${esSueldo ? 'Sueldo líquido estimado' : 'Total estimado del finiquito'}:</strong> <span style="font-size: 18px; font-weight: bold; color: #00382E;">${montoTxt} CLP</span></p>`
                : '';
            const siguiente = esSueldo
                ? `<li><a href="https://calculolaboral.cl/generador-liquidacion-sueldo" style="color: #00382E; font-weight: 600;">Generador de Liquidación de Sueldo ($2.990)</a>: arma el documento listo para imprimir con todos tus haberes y descuentos.</li>
                   <li><a href="https://calculolaboral.cl/liquidacion-de-sueldo" style="color: #00382E; font-weight: 600;">Tu liquidación de sueldo, rubro por rubro</a>, para comparar cada descuento con tu liquidación real.</li>
                   <li><a href="https://calculolaboral.cl/calculadora-horas-extras" style="color: #00382E; font-weight: 600;">Calculadora de horas extras</a>, si trabajas más de tu jornada.</li>`
                : `<li><strong>Si eres el trabajador:</strong> <a href="https://calculolaboral.cl/finiquito_calculator?utm_source=informe-finiquito&amp;utm_medium=email#pdf-section" style="color: #00382E; font-weight: 600;">Informe + Carta de Reserva de Derechos ($2.490)</a>: un PDF con tu cálculo y el texto para firmar el finiquito con reserva de derechos (art. 177 del Código del Trabajo), si no estás de acuerdo con la causal o con algún monto. Se arma en la calculadora con los mismos datos que usaste.</li>
                   <li><strong>Si eres el empleador:</strong> <a href="https://calculolaboral.cl/generador-finiquito-chile?utm_source=informe-finiquito&amp;utm_medium=email" style="color: #00382E; font-weight: 600;">Generador de Finiquito para Notaría ($9.990)</a>: borrador completo para revisar o llevar a firma ante ministro de fe.</li>`;
            // Plazos clave del finiquito y revisión con abogado según la causal que eligió en la calculadora
            const causalInforme = typeof body.causal === 'string' ? body.causal : '';
            const plazosHtml = esSueldo ? '' : `
                <div style="border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; margin: 0 0 16px; font-size: 13px; color: #334155;">
                    <p style="margin: 0 0 6px;"><strong>Dos plazos que conviene anotar</strong></p>
                    <p style="margin: 0 0 6px;"><strong>Pago:</strong> el empleador tiene hasta 10 días hábiles desde el término del contrato para pagar el finiquito. Si no paga, revisa <a href="https://calculolaboral.cl/que-hacer-si-no-te-pagan-el-finiquito?utm_source=informe-finiquito&amp;utm_medium=email" style="color: #00382E; font-weight: 600;">qué hacer si no te pagan el finiquito</a>.</p>
                    <p style="margin: 0;"><strong>Reclamo:</strong> si no estás de acuerdo con el despido, tienes 60 días hábiles desde la separación para demandar. Vencido ese plazo se pierde el derecho a reclamar.</p>
                </div>`;
            const textoAbogado = causalInforme === '161'
                ? 'Si la carta de despido no justifica con hechos concretos las necesidades de la empresa, el juez puede ordenar un recargo del 30% sobre los años de servicio.'
                : causalInforme === '160'
                    ? 'Si la falta grave no se acredita en juicio, el juez ordena pagar la indemnización por años de servicio con un recargo de al menos 80%.'
                    : '';
            const abogadoHtml = esSueldo || !textoAbogado ? '' : `
                <div style="background: #fff3cf; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; margin: 0 0 16px; font-size: 13px; color: #5b4300;">
                    <p style="margin: 0 0 8px;"><strong>¿Tu despido fue justificado?</strong> ${textoAbogado}</p>
                    <p style="margin: 0;"><a href="https://calculolaboral.cl/finiquito_calculator?utm_source=informe-finiquito&amp;utm_medium=email#revision-caso" style="background: #00382E; color: #ffffff !important; padding: 9px 16px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block; font-size: 13px;">Revisar mi caso con un abogado</a></p>
                </div>`;
            const anuncioHtml = mostrarSoloAbakos
                ? `<div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; margin: 14px 0; font-size: 12.5px; color: #334155;">
                    <span style="font-size: 11px; color: #475569; text-transform: uppercase; letter-spacing: 0.04em;">Publicidad · Abakos Chile</span><br>
                    ${esSueldo ? '¿Necesitas liquidez para cubrir un gasto imprevisto este mes?' : 'Tu empleador tiene hasta 10 días hábiles para pagar tu finiquito.'} Simula un préstamo 100% online, sin cobros previos ni pagos adelantados, con depósito directo en tu cuenta.<br>
                    <a href="https://calculolaboral.cl/${esSueldo ? 'abakos' : 'abakos-emergencias'}" style="color: #00382E; font-weight: bold;">Simular préstamo online en Abakos</a>
                </div>`
                : `<div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; margin: 14px 0; font-size: 12.5px; color: #334155;">
                    <span style="font-size: 11px; color: #475569; text-transform: uppercase; letter-spacing: 0.04em;">Publicidad · Banco Itaú</span><br>
                    ${esSueldo ? '¿Dónde recibirás tu sueldo?' : '¿Dónde recibirás tu pago?'} Abre una Cuenta Corriente Itaú 100% online, con mantención mensual $0. Requisitos de Itaú: mayor de 21 años, 6 meses de antigüedad laboral y renta líquida mensual desde $800.000. Sujeto a evaluación de antecedentes comerciales.<br>
                    <a href="https://calculolaboral.cl/itau-correo" style="color: #00382E; font-weight: bold;">Ver la cuenta corriente</a>${esSueldo ? '' : ' · ¿Necesitas liquidez mientras esperas el pago? <a href="https://calculolaboral.cl/abakos-emergencias" style="color: #00382E; font-weight: 600;">Simula con Abakos</a>'}
                </div>`;
            const regaloGuia = esSueldo ? `
                <div style="background: #e8f0ee; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 16px; margin: 0 0 16px;">
                    <p style="margin: 0 0 8px; font-size: 13px;"><strong>📘 De regalo: la guía «Cómo leer tu liquidación de sueldo» (gratis)</strong></p>
                    <p style="margin: 0 0 10px; font-size: 12.5px; color: #334155;">Qué es cada línea de tu liquidación, qué te pueden descontar y 7 errores que vale la pena revisar, con qué hacer si encuentras uno.</p>
                    <p style="margin: 0;"><a href="https://calculolaboral.cl/Articulos/lead-magnet-sueldo.pdf" style="background: #00382E; color: #ffffff !important; padding: 10px 20px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block; font-size: 13px;">Descargar la guía (PDF)</a></p>
                </div>` : `
                <div style="background: #e8f0ee; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 16px; margin: 0 0 16px;">
                    <p style="margin: 0 0 8px; font-size: 13px;"><strong>📘 De regalo: la guía «Qué hago con mi finiquito» (gratis)</strong></p>
                    <p style="margin: 0 0 10px; font-size: 12.5px; color: #334155;">Qué hacer con el dinero: 3 escenarios comparados y un plan de 90 días para que la plata no se evapore mientras encuentras tu próximo trabajo.</p>
                    <p style="margin: 0;"><a href="${GUIDE_URL}" style="background: #00382E; color: #ffffff !important; padding: 10px 20px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block; font-size: 13px;">Descargar la guía (PDF)</a></p>
                </div>`;
            const userBody = `
                ${resultado}
                <p style="margin: 0 0 12px; font-size: 13px; color: #475569;">Es una estimación referencial. El valor definitivo depende de tus antecedentes, de tu contrato y de lo que acuerdes con tu empleador.</p>
                ${esSueldo ? '' : '<p style="margin: 0 0 12px; font-size: 13px; color: #475569;">Recuerda que, para tener poder liberatorio, el finiquito debe firmarse ante un ministro de fe (notario, Inspección del Trabajo u otro que indica el Art. 177 del Código del Trabajo).</p>'}
                ${plazosHtml}
                ${abogadoHtml}
                <p style="margin: 14px 0 6px;"><strong>Siguientes pasos útiles:</strong></p>
                <ul style="margin: 0 0 16px; padding-left: 20px; font-size: 13px; color: #334155;">${siguiente}</ul>
                ${regaloGuia}
                ${anuncioHtml}
                <p style="margin: 12px 0 0; font-size: 12px; color: #475569;">${aceptaNovedades
                    ? 'Recibes este correo porque pediste una copia del cálculo en calculolaboral.cl y aceptaste recibir guías y novedades laborales de Cálculo Laboral. Para darte de baja, responde a este correo con la palabra «baja»; cada envío también traerá su enlace para hacerlo.'
                    : 'Recibes este correo porque pediste una copia del cálculo en calculolaboral.cl. No te enviaremos otros mensajes por este motivo.'}</p>
            `;
            userHtml = buildEmailHtml({ title: esSueldo ? 'Tu cálculo de sueldo líquido' : 'Tu cálculo de finiquito', intro: userIntro, body: userBody });
            userText = buildEmailText({ intro: userIntro, body: userBody });
        } else if (cleanTipo === 'Multa DT') {
            userSubject = 'Recibimos los antecedentes de tu multa DT - Cálculo Laboral';
            const userIntro = `Hola ${safeName}, recibimos los antecedentes de la multa de tu empresa.`;
            const userBody = `
                <p style="margin: 0 0 12px;"><strong>Reconsideración de multas DT (Art. 511 y 512)</strong></p>
                <p style="margin: 0 0 12px;">Los plazos corren desde la notificación y no se detienen mientras revisamos tu caso:</p>
                <ul style="margin: 0 0 12px; padding-left: 20px; font-size: 13px; color: #334155;">
                    <li style="margin-bottom: 4px;">Si corriges la infracción dentro de <strong>15 días hábiles</strong>, la multa se rebaja al menos en un 50% (al menos en un 80% en micro y pequeña empresa).</li>
                    <li style="margin-bottom: 4px;">La solicitud de reconsideración se presenta dentro de los <strong>30 días</strong> siguientes a la notificación (Art. 512).</li>
                    <li>También existe la sustitución de la multa por capacitación (Art. 506 ter).</li>
                </ul>
                <p style="margin: 0 0 12px; font-size: 13px; color: #475569;">Revisaremos lo que nos enviaste y te responderemos a este correo (${safeEmail}). No esperes nuestra respuesta para hacer el trámite: preséntalo ante la Inspección del Trabajo dentro del plazo. Cálculo Laboral entrega información referencial y no representa a empresas ante la Dirección del Trabajo.</p>
                <p style="margin: 0; font-size: 12px; color: #475569;">Guía completa: <a href="https://calculolaboral.cl/reconsideracion-multas-dt-art-511" style="color: #00382E;">calculolaboral.cl/reconsideracion-multas-dt-art-511</a></p>
            `;
            userHtml = buildEmailHtml({ title: 'Recibimos los antecedentes de tu multa', intro: userIntro, body: userBody });
            userText = buildEmailText({ intro: userIntro, body: userBody });
        } else if (cleanTipo === 'Kit Laboral') {
            // Se envía al aceptar el aviso de retracto, antes de pagar en Flow: el kit llega en otro correo (api/flow-confirm)
            userSubject = 'Tu compra del Kit Blindaje Laboral - Cálculo Laboral';
            const userIntro = `Hola ${safeName}, iniciaste la compra del Kit Blindaje Laboral ($19.990) en Flow.`;
            const userBody = `
                <p style="margin: 0 0 12px;">Cuando Flow confirma el pago, te enviamos el kit en un correo aparte con el enlace de descarga. Si no terminaste el pago, puedes retomarlo en <a href="https://calculolaboral.cl/kit-cumplimiento-laboral-pymes#comprar-kit" style="color: #00382E; font-weight: 600;">calculolaboral.cl/kit-cumplimiento-laboral-pymes</a>.</p>
                <p style="margin: 0 0 12px;"><strong>Qué trae el kit:</strong> 21 modelos en Word y un manual en PDF con protocolo Ley Karin, anexos de jornada 42 horas, pactos y cláusulas por rubro, y checklist y guía de fiscalización DT. Son modelos de referencia basados en el Código del Trabajo para completar con los datos de tu empresa.</p>
                <p style="margin: 0; font-size: 13px; color: #475569;">Si pagaste y el correo con el kit no llega en unos minutos, revisa la carpeta de spam o responde este mensaje.</p>
            `;
            userHtml = buildEmailHtml({ title: 'Tu compra del Kit Blindaje Laboral', intro: userIntro, body: userBody });
            userText = buildEmailText({ intro: userIntro, body: userBody });
        } else if (cleanTipo === 'Pyme') {
            userSubject = 'Recibimos tu consulta para empresas - Cálculo Laboral';
            const userIntro = `Hola ${safeName}, recibimos tu consulta sobre tu empresa.`;
            const userBody = `
                <p style="margin: 0 0 12px;">La revisaremos y te responderemos a este correo (${safeEmail}). Mientras tanto, estos son los modelos que puedes descargar hoy:</p>
                <ul style="margin: 0 0 12px; padding-left: 20px; font-size: 13px; color: #334155;">
                    <li style="margin-bottom: 4px;"><a href="https://calculolaboral.cl/kit-cumplimiento-laboral-pymes" style="color: #00382E; font-weight: 600;">Kit Blindaje Laboral ($19.990)</a>: 21 modelos en Word y un manual en PDF con protocolo Ley Karin, anexos de jornada 42 horas, pactos y cláusulas por rubro, y checklist y guía de fiscalización DT.</li>
                    <li><a href="https://calculolaboral.cl/kit-cumplimiento-ley-datos-personales-chile" style="color: #00382E; font-weight: 600;">Kit Ley 21.719 Protección de Datos ($29.990)</a>: 7 instrumentos en Word y un manual para preparar tu pyme para la ley de datos personales (entrada en vigencia postergada al 15 de octubre de 2027 por la Ley N° 21.855).</li>
                </ul>
                <p style="margin: 0; font-size: 12px; color: #475569;">Son modelos de referencia basados en la normativa vigente; adáptalos a tu empresa.</p>
            `;
            userHtml = buildEmailHtml({ title: 'Recibimos tu consulta', intro: userIntro, body: userBody });
            userText = buildEmailText({ intro: userIntro, body: userBody });
        } else {
            // Other tipos: only the user gets a confirmation, no resource attached
            userSubject = 'Recibimos tu consulta en Cálculo Laboral';
            const userIntro = `Hola ${safeName}, recibimos tu mensaje.`;
            const userBody = `<p style="margin: 0;">Lo revisaremos y te responderemos al correo ${safeEmail}.</p>`;
            userHtml = buildEmailHtml({ title: 'Recibimos tu consulta', intro: userIntro, body: userBody });
            userText = buildEmailText({ intro: userIntro, body: userBody });
        }

        const cleanFuente = escapeHtml(typeof body === 'object' && body && body.fuente ? body.fuente.trim() : 'Calculadora de Finiquito');
        const cleanDetalle = typeof body === 'object' && body && body.detalle ? escapeHtml(body.detalle.trim().slice(0, 300)) : '';
        const cleanOrigen = typeof body === 'object' && body && typeof body.origen === 'string' ? escapeHtml(body.origen.trim().slice(0, 160)) : '';
        // Relato libre y opcional del visitante (formularios de abogado), aparte del detalle técnico
        const cleanRelato = typeof body === 'object' && body && typeof body.relato === 'string' ? escapeHtml(body.relato.trim().slice(0, 1000)).replace(/\r?\n/g, '<br>') : '';

        // Notification email to JHON (with all lead details and origin source)
        const jhonSubject = `[Lead - ${htmlToText(cleanFuente)}] ${cleanName}`;
        const jhonIntro = `Nuevo lead capturado desde <strong>${cleanFuente}</strong> en calculolaboral.cl.`;
        const jhonBody = `
            <table style="width: 100%; font-size: 14px; border-collapse: collapse;">
                <tr><td style="padding: 6px 0; color: #475569; width: 140px;">Origen / Formulario:</td><td style="padding: 6px 0; font-weight: bold; color: #00382E;">${cleanFuente}</td></tr>
                <tr><td style="padding: 6px 0; color: #475569;">Nombre:</td><td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${safeName}</td></tr>
                <tr><td style="padding: 6px 0; color: #475569;">Correo:</td><td style="padding: 6px 0;">${hasEmail ? `<a href="mailto:${safeEmail}" style="color: #00382E; font-weight: 600;">${safeEmail}</a>` : '— (solo WhatsApp)'}</td></tr>
                <tr><td style="padding: 6px 0; color: #475569;">Teléfono:</td><td style="padding: 6px 0; font-weight: bold; color: #0f172a;"><a href="tel:${cleanPhone}" style="color: #0f172a; text-decoration: none;">${cleanPhone || '—'}</a></td></tr>
                <tr><td style="padding: 6px 0; color: #475569;">Monto / Estimación:</td><td style="padding: 6px 0; font-weight: bold; color: #047857;">${cleanMonto && cleanMonto !== '0' ? '$' + cleanMonto + ' CLP' : 'Consulta directa desde guía'}</td></tr>
                ${cleanDetalle ? `<tr><td style="padding: 6px 0; color: #475569;">Detalle / Caso:</td><td style="padding: 6px 0; color: #334155; font-style: italic;">${cleanDetalle}</td></tr>` : ''}
                ${cleanRelato ? `<tr><td style="padding: 6px 0; color: #475569; vertical-align: top;">Lo que cuenta:</td><td style="padding: 6px 0; color: #0f172a;">${cleanRelato}</td></tr>` : ''}
                ${cleanOrigen ? `<tr><td style="padding: 6px 0; color: #475569;">Llegó desde:</td><td style="padding: 6px 0; color: #334155;">${cleanOrigen}</td></tr>` : ''}
                <tr><td style="padding: 6px 0; color: #475569;">Tipo:</td><td style="padding: 6px 0; color: #475569;">${cleanTipo}</td></tr>
                <tr><td style="padding: 6px 0; color: #475569;">Fecha:</td><td style="padding: 6px 0; color: #475569;">${fechaLocal}</td></tr>
            </table>
        `;
        const jhonHtml = buildEmailHtml({ title: `Nuevo Lead: ${safeName}`, intro: jhonIntro, body: jhonBody });
        const jhonText = buildEmailText({ intro: jhonIntro, body: jhonBody });

        // Send BOTH emails via Resend (user first, then jhon)
        async function sendResendEmail(to, subject, html, text, replyTo) {
            const payload = {
                from: `${FROM_NAME} <${FROM_ADDRESS}>`,
                to: Array.isArray(to) ? to : [to],
                subject,
                html,
                text,
            };
            if (replyTo) {
                payload.reply_to = replyTo;
            }
            const resp = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${resendApiKey}`,
                    'Content-Type': 'application/json',
                    'User-Agent': 'calculolaboral-cl/1.0',
                },
                body: JSON.stringify(payload),
            });
            return resp;
        }

        // Descargas de informes PDF: no se avisan por correo (para no mezclarlas con leads de contacto);
        // se registran como contacto de Resend en el segmento SEGMENTO_DESCARGAS. Si el registro falla,
        // se manda el aviso de siempre para no perder el dato.
        async function registrarDescarga() {
            const headers = {
                'Authorization': `Bearer ${resendApiKey}`,
                'Content-Type': 'application/json',
                'User-Agent': 'calculolaboral-cl/1.0',
            };
            try {
                const nombre = cleanName && cleanName !== 'Lector' ? cleanName.slice(0, 100) : undefined;
                const segmentos = aceptaNovedades ? [SEGMENTO_DESCARGAS, SEGMENTO_NOVEDADES] : [SEGMENTO_DESCARGAS];
                const crear = await fetch('https://api.resend.com/contacts', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ email: cleanEmail, first_name: nombre, unsubscribed: false, segments: segmentos.map(id => ({ id })) }),
                });
                if (crear.ok) return true;
                // Contacto que ya existía: se agrega a cada segmento
                let agregados = 0;
                let ultimoStatus = 0;
                for (const id of segmentos) {
                    const agregar = await fetch(`https://api.resend.com/contacts/${encodeURIComponent(cleanEmail)}/segments/${id}`, {
                        method: 'POST',
                        headers,
                    });
                    ultimoStatus = agregar.status;
                    if (agregar.ok) agregados++;
                }
                if (agregados > 0) return true;
                console.error('Resend contacts: no se registró la descarga (status', crear.status, '/', ultimoStatus, ')');
                return false;
            } catch (e) {
                console.error('Resend contacts: excepción al registrar la descarga');
                return false;
            }
        }
        const esDescargaInforme = cleanTipo === 'InformePDF' && hasEmail;
        const descargaRegistrada = esDescargaInforme ? await registrarDescarga() : false;

        // 1. Send to JHON first (Essential: The lead is captured and must NEVER be lost)
        const jhonResp = descargaRegistrada ? { ok: true } : await sendResendEmail(
            NOTIFY_JHON,
            jhonSubject,
            jhonHtml,
            jhonText,
            hasEmail ? cleanEmail : undefined // Reply-To al correo del usuario cuando lo entregó
        );
        if (!jhonResp.ok) {
            console.error('Resend error (jhon email): status', jhonResp.status);
            return res.status(500).json({ error: 'No se pudo registrar la solicitud en el servidor.' });
        }

        // 2. Try sending confirmation/welcome to the user (non-blocking)
        if (hasEmail) try {
            const userResp = await sendResendEmail(
                cleanEmail,
                userSubject,
                userHtml,
                userText,
                NOTIFY_JHON
            );
            if (!userResp.ok) {
                console.warn(`Resend notice: user auto-responder email failed for ${maskEmail(cleanEmail)} (status ${userResp.status})`);
            }
        } catch (eUser) {
            console.warn(`Exception during user email for ${maskEmail(cleanEmail)} (ignored to preserve lead)`);
        }

        return res.status(200).json({ success: true });

    } catch (error) {
        console.error('Exception inside send-lead api route:', error);
        return res.status(500).json({ error: 'Internal Server Error' });
    }
};
