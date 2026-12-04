#!/usr/bin/env node
/*
 * Servidor local para probar el Asistente Pyme de punta a punta SIN base de datos ni correo (solo desarrollo).
 *
 *   node tools/dev_pyme.js [puerto]        (por defecto 3000)  →  http://localhost:3000/app
 *
 * - Sirve los archivos del sitio (con URLs limpias) y el software en /app y sus subrutas (todas sirven app.html).
 * - /api/pyme/* usa el mismo enrutador de produccion con una base EN MEMORIA (se borra al apagarlo) y claves aleatorias.
 * - No envia correos: el enlace de acceso se imprime en la terminal y queda en http://localhost:3000/__dev/ultimo-enlace
 * - http://localhost:3000/__dev/pase?email=ana@ejemplo.cl[&producto=pyme12]  da un pase de 30 dias a esa cuenta (para probar el limite de 5).
 * - http://localhost:3000/__dev/avisos  corre la tarea diaria de avisos por correo (los correos se imprimen y quedan en /__dev/ultimos-avisos).
 * - Suite Contadores: http://localhost:3000/demo-contadores usa /api/studio-proxy (el de produccion) con la misma sesion de memoria
 *   y un SII Gateway SIMULADO en memoria (empresas por cuenta). /__dev/gateway muestra lo guardado; las claves no se guardan.
 *   El estudio de la Suite se guarda cifrado en memoria (GET|PUT /api/pyme/estudio); /__dev/estudios dice cuantos hay y su tamaño.
 * - El piloto gratuito (hasta el 31-dic-2026) esta activo: toda cuenta tiene el cupo y los beneficios del Pase de 12 meses. Para probar
 *   el limite de 1 trabajador sin pase: PYME_PILOTO_FIN=1 node tools/dev_pyme.js
 * - Las opiniones del piloto (boton «Tu opinion») se guardan en memoria; el aviso por correo se imprime y queda en /__dev/ultimas-opiniones.
 * - La compra del Pase usa un Flow SIMULADO: /__dev/flow?token=...&resultado=ok|rechazado|pendiente confirma o rechaza el pago y vuelve
 *   al panel. La venta esta abierta aqui (en produccion se abre con PYME_PASE_VENTA=1). No se llama a Flow ni a Resend.
 *
 * MODO SANDBOX DE FLOW: con FLOW_API_URL=https://sandbox.flow.cl/api, FLOW_API_KEY y FLOW_SECRET_KEY del sandbox, la compra del Pase usa
 * el Flow de pruebas de verdad y los mismos manejadores de produccion (flow-return y flow-confirm). Flow no puede llamar a localhost,
 * asi que al volver el comprador (/api/flow-return) este servidor hace antes la llamada de confirmacion que haria Flow. Los correos
 * (Resend) no se envian: se imprimen en la terminal. La base sigue en memoria.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { crearRutas } = require('../api/_pyme/rutas');
const { crear: crearAuth } = require('../api/_pyme/auth');
const { crear: crearDatos } = require('../api/_pyme/datos');
const Piloto = require('../api/_pyme/piloto');
const Cifrado = require('../api/_pyme/cifrado');
const T = require('../api/_pyme/tokens');
const { crearAlmacenMemoria } = require('./pyme_almacen_memoria');
const SANDBOX = /^https:\/\/sandbox\.flow\.cl\//.test(process.env.FLOW_API_URL || '');
if (SANDBOX) {
    if (!process.env.FLOW_API_KEY || !process.env.FLOW_SECRET_KEY) { console.error('Modo sandbox: faltan FLOW_API_KEY / FLOW_SECRET_KEY del sandbox.'); process.exit(1); }
    process.env.SITE_URL = 'http://localhost:' + (Number(process.argv[2]) || 3000);
    process.env.RESEND_API_KEY = process.env.RESEND_API_KEY || 'dev';
    // Solo Resend se simula; Flow (sandbox) se llama de verdad
    const fetchReal = global.fetch;
    global.fetch = async (url, opts) => {
        if (String(url).indexOf('api.resend.com') >= 0) {
            const m = JSON.parse((opts && opts.body) || '{}');
            console.log('\n[correo simulado] para ' + (m.to || []).join(', ') + ' | ' + m.subject + '\n');
            return { ok: true, status: 200, json: async () => ({ id: 'simulado' }), text: async () => '' };
        }
        return fetchReal(url, opts);
    };
}
process.env.FLOW_API_KEY = process.env.FLOW_API_KEY || 'dev';
process.env.FLOW_SECRET_KEY = process.env.FLOW_SECRET_KEY || 'dev-secreto';
const Flow = require('../api/_flow');
const { crear: crearPase } = require('../api/_pyme/pase');

const PUERTO = Number(process.argv[2]) || 3000;
const RAIZ = path.join(__dirname, '..');
const SITIO = 'http://localhost:' + PUERTO;
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };

const almacen = crearAlmacenMemoria();
const secreto = T.secretoDesdeEntorno({ PYME_SESSION_SECRET: crypto.randomBytes(32).toString('base64') });
const cifrado = Cifrado.crear(Cifrado.clavesDesdeEntorno({ PYME_DATA_KEY: crypto.randomBytes(32).toString('base64') }));
let ultimoEnlace = null;
const auth = crearAuth({
    almacen, secreto, siteUrl: SITIO,
    enviarCorreo: async ({ to, enlace }) => { ultimoEnlace = enlace; console.log('\n[correo simulado] para ' + to + ':\n  ' + enlace + '\n'); }
});
const piloto = Piloto.crear(process.env);
const datos = crearDatos({ almacen, cifrado, piloto });
// Flow simulado: el pago queda pendiente hasta abrir /__dev/flow
const pagosDev = {};
let nPago = 0;
const pase = crearPase({
    almacen, productos: Flow.PRODUCTS,
    flow: SANDBOX ? Flow : {
        createPayment: async ({ product, email, optional }) => { const token = 'DEVTOKEN' + (++nPago); pagosDev[token] = { product, email, optional, order: 'DEV-' + nPago }; return { url: SITIO + '/__dev/flow', token }; },
        signUnlock: Flow.signUnlock
    },
    venta: () => true,
    piloto
});
const avisosEnviados = [];
const avisos = require('../api/_pyme/avisos').crear({
    almacen, datos, secreto, siteUrl: SITIO, P: require('../js/liquidacion_parametros.js'), F: require('../js/feriados_cl.js'),
    enviar: async (m) => { avisosEnviados.push(m); console.log('\n[correo simulado] avisos para ' + m.to + ' | ' + m.asunto + '\n'); }
});
const enlaces = require('../api/_pyme/enlaces').crear({ almacen, datos, secreto, siteUrl: SITIO });
const opiniones = [];
const comentarios = require('../api/_pyme/comentarios').crear({
    almacen, destino: ['contacto@calculolaboral.cl'],
    enviar: async (m) => { opiniones.push(m); console.log('\n[correo simulado] opinion para ' + m.to + ' | ' + m.asunto + (m.reply_to ? ' | responder a ' + m.reply_to : '') + '\n'); }
});
// Estudio de la Suite: el mismo servicio de produccion (api/_estudio/datos.js) con el cifrado real y filas en memoria
const filasEstudio = new Map();
const estudio = require('../api/_estudio/datos').crear({
    cifrado,
    consulta: async (texto, params) => {
        if (/^\s*SELECT/i.test(texto)) {
            const f = filasEstudio.get(params[0]);
            return f ? [{ datos_cifrados: f.datos, version_clave: f.version, actualizado: f.actualizado }] : [];
        }
        filasEstudio.set(params[0], { datos: params[1], version: params[2], actualizado: new Date().toISOString() });
        return [];
    }
});
// Las rutas /api/pyme/sii-* (Primeros pasos SII y la Suite) usan el mismo Gateway simulado de abajo; nunca el real
const siiGatewayDev = require('../api/_estudio/sii_gateway').crear({
    env: { SII_GATEWAY_API_KEY: 'dev', SII_GATEWAY_URL: 'http://gateway-simulado.localhost' },
    fetchFn: async (url, o) => { const r = await fetchGatewayDev(url, o); r.ok = r.status >= 200 && r.status < 300; return r; }
});
const rutas = crearRutas({ auth, datos, env: { VERCEL_ENV: 'development' }, siteUrl: SITIO, pase, avisos, enlaces, comentarios, estudio, siiGateway: siiGatewayDev });
// Los manejadores de produccion (flow-confirm) piden el servicio del Pase a servicios.js: se les entrega el de memoria
if (SANDBOX) { const rs = require.resolve('../api/_pyme/servicios'); require.cache[rs] = { id: rs, filename: rs, loaded: true, exports: { pase: () => pase, almacen: () => almacen } }; }

// Adaptador minimo de Vercel (res.status / res.json) para correr los manejadores de api/ tal cual
function adaptar(res) {
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); return res; };
    return res;
}

function leerCuerpo(req) {
    return new Promise((resolver) => {
        const partes = [];
        req.on('data', c => partes.push(c));
        req.on('end', () => {
            const texto = Buffer.concat(partes).toString('utf8');
            if (!texto) return resolver(undefined);
            const tipo = String(req.headers['content-type'] || '');
            try {
                resolver(tipo.indexOf('application/json') === 0 ? JSON.parse(texto) : tipo.indexOf('application/x-www-form-urlencoded') === 0 ? Object.fromEntries(new URLSearchParams(texto)) : texto);
            } catch (e) { resolver(undefined); }
        });
    });
}

function estatico(url, res) {
    let ruta = decodeURIComponent(url.pathname);
    if (ruta === '/') ruta = '/index.html';
    // Como la regla de vercel.json: /app y sus subrutas sirven el software
    if (ruta === '/app' || ruta.indexOf('/app/') === 0) ruta = '/app.html';
    if (ruta === '/asistente-pyme') { res.statusCode = 301; res.setHeader('Location', '/app'); return res.end(); }
    let archivo = path.join(RAIZ, ruta);
    if (!archivo.startsWith(RAIZ)) { res.statusCode = 403; return res.end('Prohibido'); }
    if (!fs.existsSync(archivo) || fs.statSync(archivo).isDirectory()) {
        if (fs.existsSync(archivo + '.html')) archivo += '.html';
        else { res.statusCode = 404; return res.end('No encontrado'); }
    }
    res.setHeader('Content-Type', TIPOS[path.extname(archivo)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    fs.createReadStream(archivo).pipe(res);
}

// SII Gateway simulado para la Suite: mismas rutas que connect.calculolaboral.cl, aislado por x-account-id
const gatewayDev = {};
async function fetchGatewayDev(urlTexto, o) {
    const u = new URL(urlTexto);
    const cuenta = o.headers['x-account-id'];
    const lista = gatewayDev[cuenta] = gatewayDev[cuenta] || [];
    const cuerpo = o.body ? JSON.parse(o.body) : {};
    const responder = (status, data) => ({ status, headers: { get: () => null }, text: async () => JSON.stringify(data) });
    let m;
    if (u.pathname === '/api/v1/me') return responder(200, { accountId: cuenta });
    if (u.pathname === '/api/v1/companies' && o.method === 'GET') {
        const rutQ = String(u.searchParams.get('rut') || '').toUpperCase().replace(/[^0-9K]/g, '').replace(/^0+/, '');
        return responder(200, { items: rutQ ? lista.filter((x) => String(x.rut || '').toUpperCase().replace(/[^0-9K]/g, '').replace(/^0+/, '') === rutQ) : lista });
    }
    if (u.pathname === '/api/v1/companies' && o.method === 'POST') {
        if (!cuerpo.rut || !cuerpo.razonSocial) return responder(400, { error: 'rut y razonSocial son obligatorios' });
        const c = { id: 'emp' + (lista.length + 1), rut: cuerpo.rut, razonSocial: cuerpo.razonSocial, name: cuerpo.razonSocial, siiEnv: cuerpo.siiEnv || 'PRODUCTION', syncEnabled: cuerpo.syncEnabled !== false };
        lista.push(c); console.log('[gateway simulado] ' + cuenta + ' crea empresa ' + c.rut);
        return responder(201, c);
    }
    if ((m = /^\/api\/v1\/companies\/([^/]+)\/credentials$/.exec(u.pathname))) {
        const c = lista.find((x) => x.id === m[1]);
        if (!c) return responder(404, { error: 'empresa no encontrada' });
        if (o.method === 'DELETE') { const n = c.credencial ? 1 : 0; delete c.credencial; console.log('[gateway simulado] ' + cuenta + ' borra la clave de ' + c.rut); return responder(200, { deletedCount: n }); }
        const tieneClave = cuerpo.kind === 'CLAVE_TRIBUTARIA' ? !!cuerpo.claveTributaria : !!cuerpo.password;
        if (!cuerpo.kind || !tieneClave) return responder(400, { error: 'kind y la clave son obligatorios' });
        c.credencial = cuerpo.kind; // la clave no se guarda ni se imprime
        return responder(201, { id: 'cred-' + c.id, companyId: c.id, kind: cuerpo.kind, isActive: true });
    }
    if (/\/sync-range$/.test(u.pathname)) return responder(202, { enqueuedCount: 1 });
    // RCV: empresa por id o por RUT; el espejo se llena cuando terminan los jobs de compras y ventas.
    // RUT que empieza con 99 = el SII falla; RUT 22.222.222-2 = mes sin movimientos.
    const limpio = (x) => String(x || '').toUpperCase().replace(/[^0-9K]/g, '').replace(/^0+/, '');
    const buscar = (idORut) => lista.find((x) => x.id === idORut || limpio(x.rut) === limpio(idORut));
    if ((m = /^\/api\/v1\/companies\/([^/]+)\/status$/.exec(u.pathname))) {
        const c = buscar(decodeURIComponent(m[1]));
        return c ? responder(200, { hasCredentials: !!c.credencial, lastSyncAt: c.lastSyncAt || null }) : responder(404, { error: 'COMPANY_NOT_FOUND' });
    }
    if ((m = /^\/api\/v1\/accounting\/([^/]+)\/sync$/.exec(u.pathname)) && o.method === 'POST') {
        const c = buscar(decodeURIComponent(m[1]));
        if (!c) return responder(404, { error: 'COMPANY_NOT_FOUND' });
        if (!c.credencial) return responder(422, { error: 'CREDENTIAL_NOT_FOUND' });
        c.jobs = c.jobs || {};
        const jobId = 'job-' + Date.now() + '-' + Object.keys(c.jobs).length;
        c.jobs[jobId] = { tipo: cuerpo.jobType, period: cuerpo.period, consultas: 0 };
        console.log('[gateway simulado] sync ' + cuerpo.jobType + ' ' + cuerpo.period + ' de ' + c.rut);
        return responder(202, { jobId, status: 'QUEUED' });
    }
    if ((m = /^\/api\/v1\/accounting\/([^/]+)\/sync\/([^/]+)$/.exec(u.pathname))) {
        const c = buscar(decodeURIComponent(m[1]));
        const j = c && c.jobs && c.jobs[m[2]];
        if (!j) return responder(404, { error: 'SYNC_JOB_NOT_FOUND' });
        j.consultas++;
        if (j.consultas < 2) return responder(200, { status: 'RUNNING' });
        if (limpio(c.rut).indexOf('99') === 0) return responder(200, { status: 'FAILED', errorCode: 'SII_LOGIN_FAILED' });
        if (j.tipo === 'SITUACION_TRIBUTARIA') {
            // Misma forma que devuelve el Gateway real (docs/situacion-tributaria-mi-sii.md en sii-gateway), datos inventados
            c.situacion = {
                tipoContribuyente: 'PERSONA NATURAL', esPersona: true, inicioActividades: '2019-03-04', terminoGiro: null, autorizadoDia20: true,
                actividades: [
                    { codigo: '477399', descripcion: 'VENTA AL POR MENOR DE OTROS PRODUCTOS EN COMERCIOS ESPECIALIZADOS', categoria: 1, afectaIva: true, fechaInicio: '2026-09-15' },
                    { codigo: '749009', descripcion: 'OTRAS ACTIVIDADES PROFESIONALES N.C.P.', categoria: 2, afectaIva: false, fechaInicio: '2019-03-04' }
                ],
                documentos: [
                    { codigo: '39', descripcion: 'BOLETA ELECTRONICA', fechaAutorizacion: '2026-11-20' },
                    { codigo: '66', descripcion: 'BOLETAS DE HONORARIOS ELECTRONICAS', fechaAutorizacion: '2019-03-05' }
                ],
                domicilios: [{ tipo: 'DOMICILIO', propiedad: 'ARRENDADO SIMPLE' }],
                atributos: [{ codigo: 'BSII', descripcion: 'USUARIO BOLETA ELECTRONICA SII', fechaInicio: '2026-11-20', fechaTermino: null }, { codigo: 'NOTI', descripcion: 'CONTRIBUYENTE ES NOTIFICADO POR CORREO ELECTRONICO', fechaInicio: '2026-10-01', fechaTermino: null }],
                regimen: null
            };
            c.situacionAt = new Date().toISOString();
            return responder(200, { status: 'COMPLETED', recordsProcessed: 1 });
        }
        c.espejo = c.espejo || {};
        const per = String(j.period);
        const hace = (d) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
        if (!c.espejo[per]) c.espejo[per] = [];
        if (limpio(c.rut) !== '222222222' && !c.espejo[per].some((x) => x.jobTipo === j.tipo)) {
            const docs = j.tipo === 'RCV_VENTAS'
                ? [{ tipoDoc: 33, folio: 1201, rutContraparte: '76.111.222-3', razonSocialContraparte: 'Cliente Uno SpA', fechaEmision: hace(10), montoNeto: 2500000, montoIvaRecuperable: 475000, montoTotal: 2975000, operacion: 'VENTA', estadoContab: 'REGISTRO' },
                   { tipoDoc: 39, folio: 85, rutContraparte: '', razonSocialContraparte: 'Resumen boletas', fechaEmision: hace(2), montoNeto: 840000, montoIvaRecuperable: 159600, montoTotal: 999600, operacion: 'VENTA', estadoContab: 'REGISTRO' }]
                : [{ tipoDoc: 33, folio: 5501, rutContraparte: '96.510.220-4', razonSocialContraparte: 'Proveedor Giro SA', fechaEmision: hace(15), montoNeto: 900000, montoIvaRecuperable: 171000, montoTotal: 1071000, operacion: 'COMPRA', estadoContab: 'REGISTRO', tipoTransaccion: '1' },
                   { tipoDoc: 33, folio: 778, rutContraparte: '76.999.888-1', razonSocialContraparte: 'Proveedor Pendiente Ltda.', fechaEmision: hace(3), fechaRecepcion: hace(3), montoNeto: 150000, montoIvaRecuperable: 28500, montoTotal: 178500, operacion: 'COMPRA', estadoContab: 'PENDIENTE', tipoTransaccion: '1' }];
            docs.forEach((d, i) => c.espejo[per].push(Object.assign({ id: j.tipo + '-' + i, jobTipo: j.tipo }, d)));
        }
        c.lastSyncAt = new Date().toISOString();
        return responder(200, { status: 'COMPLETED', recordsProcessed: c.espejo[per].length });
    }
    if ((m = /^\/api\/v1\/accounting\/([^/]+)\/situacion$/.exec(u.pathname))) {
        const c = buscar(decodeURIComponent(m[1]));
        if (!c) return responder(404, { error: 'COMPANY_NOT_FOUND' });
        if (!c.situacion) return responder(404, { error: 'SITUACION_NOT_SYNCED' });
        return responder(200, { companyId: c.id, rut: c.rut, source: 'postgresql_mirror', syncedAt: c.situacionAt, situacion: c.situacion });
    }
    if ((m = /^\/api\/v1\/accounting\/([^/]+)\/rcv$/.exec(u.pathname))) {
        const c = buscar(decodeURIComponent(m[1]));
        if (!c) return responder(404, { error: 'COMPANY_NOT_FOUND' });
        const per = String(u.searchParams.get('period') || '').replace('-', '');
        const per2 = String(u.searchParams.get('period') || '');
        const docs = ((c.espejo || {})[per2] || (c.espejo || {})[per] || []);
        const off = Number(u.searchParams.get('offset')) || 0, lim = Number(u.searchParams.get('limit')) || 2000;
        return responder(200, { companyId: c.id, period: per, totalCount: docs.length, documents: docs.slice(off, off + lim) });
    }
    return responder(200, { ok: true, items: [] });
}
const studioProxy = require('../api/studio-proxy').createHandler({ env: { SII_GATEWAY_API_KEY: 'dev' }, fetchFn: fetchGatewayDev, pymeAuth: auth });

http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, SITIO);
        if (url.pathname === '/__dev/ultimo-enlace') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ enlace: ultimoEnlace })); }
        if (url.pathname === '/__dev/avisos') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(await avisos.correr())); }
        if (url.pathname === '/__dev/ultimas-opiniones') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ guardadas: almacen._estado.comentarios, correos: opiniones.slice(-5) })); }
        if (url.pathname === '/__dev/ultimos-avisos') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(avisosEnviados.slice(-5))); }
        if (url.pathname === '/__dev/pase') {
            const correo = (url.searchParams.get('email') || '').toLowerCase();
            const cuenta = await almacen.buscarCuentaPorEmail(correo);
            if (!cuenta) { res.statusCode = 404; return res.end('No hay cuenta con ese correo'); }
            almacen._estado.pases.push({ cuentaId: cuenta.id, producto: url.searchParams.get('producto') === 'pyme12' ? 'pyme12' : 'pyme3', ordenFlow: 'DEV-PASE-' + Date.now(), desde: new Date(Date.now() - 86400000).toISOString(), vence: new Date(Date.now() + 30 * 86400000).toISOString() });
            return res.end('Pase de 30 dias agregado a ' + correo);
        }
        if (url.pathname === '/__dev/estudios') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify([...filasEstudio].map(([cuenta, f]) => ({ cuenta, bytesCifrados: f.datos.length, actualizado: f.actualizado })))); }
        if (url.pathname === '/__dev/gateway') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(gatewayDev, null, 2)); }
        if (url.pathname === '/api/studio-proxy') {
            req.query = Object.fromEntries(url.searchParams);
            req.body = await leerCuerpo(req);
            adaptar(res); return await studioProxy(req, res);
        }
        if (url.pathname === '/api/unlock') {
            // El mismo enrutador de produccion (vercel.json reescribe /api/unlock a /api/tienda?tienda=unlock), con el pequeño adaptador de Vercel
            req.body = await leerCuerpo(req);
            req.query = Object.assign(Object.fromEntries(url.searchParams), { tienda: 'unlock' });
            adaptar(res); return require('../api/tienda')(req, res);
        }
        if (SANDBOX && url.pathname === '/api/flow-return') {
            // Flow vuelve al comprador aqui con el token. Antes se hace la llamada de confirmacion que en produccion hace Flow (servidor a servidor).
            req.body = await leerCuerpo(req);
            req.query = Object.fromEntries(url.searchParams);
            const falso = { statusCode: 200, headers: {}, setHeader() {}, status(c) { this.statusCode = c; return this; }, end() { return this; } };
            await require('../api/flow-confirm')({ method: 'POST', body: req.body, query: req.query, headers: {} }, falso);
            console.log('[flow sandbox] flow-confirm respondio ' + falso.statusCode + ' (200 = pase registrado en la cuenta de memoria)');
            req.query.tienda = 'flow-return';
            return require('../api/tienda')(req, adaptar(res));
        }
        if (url.pathname === '/__dev/flow') {
            const p = pagosDev[url.searchParams.get('token')];
            if (!p) { res.statusCode = 404; return res.end('Pago simulado desconocido'); }
            const resultado = url.searchParams.get('resultado') || 'ok';
            const destino = '/app/cuenta?pase=' + (resultado === 'ok' ? 'ok&o=' + p.order : resultado);
            if (resultado === 'ok') {
                const r = await pase.confirmar({ paid: true, product: p.product, order: p.order, optional: p.optional });
                console.log('[flow simulado] ' + p.product + ' -> ' + JSON.stringify(r));
            }
            res.statusCode = 303; res.setHeader('Location', SITIO + destino); return res.end();
        }
        const m = /^\/api\/pyme\/([a-z-]+)$/.exec(url.pathname);
        if (m) {
            req.query = Object.assign(Object.fromEntries(url.searchParams), { ruta: m[1] });
            req.body = await leerCuerpo(req);
            return await rutas(req, res);
        }
        return estatico(url, res);
    } catch (e) {
        console.error(e);
        res.statusCode = 500;
        res.end('Error');
    }
}).listen(PUERTO, () => console.log('Asistente Pyme (desarrollo, base en memoria): ' + SITIO + '/app'));
