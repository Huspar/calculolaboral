// Prueba del contenido de los correos de /api/send-lead tras los cambios del lead magnet (#11).
// No envia nada: stub de fetch que captura los POST a Resend.
process.env.RESEND_API_KEY = 'test-key';

const captured = [];
let contactosFallan = false;
global.fetch = async (url, opts) => {
    captured.push({ url: String(url), body: opts && opts.body ? String(opts.body) : '' });
    if (contactosFallan && String(url).indexOf('/contacts') !== -1) return { ok: false, status: 401, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ id: 'test' }) };
};
const avisosAlDueno = () => captured.filter(c => c.url.indexOf('/emails') !== -1 && c.body.indexOf('[Lead - ') !== -1);

const handler = require('../api/send-lead.js');

function makeRes() {
    return {
        statusCode: 200, ended: false, jsonBody: null,
        status(c) { this.statusCode = c; return this; },
        setHeader() { return this; },
        json(o) { this.jsonBody = o; this.ended = true; return this; },
        end() { this.ended = true; return this; }
    };
}

async function enviar(body) {
    const req = {
        method: 'POST',
        headers: { origin: 'https://calculolaboral.cl', 'content-length': String(JSON.stringify(body).length), 'x-forwarded-for': '190.' + Math.floor(Math.random() * 250) + '.1.1' },
        body: Object.assign({ website: '' }, body)
    };
    const res = makeRes();
    await handler(req, res);
    return res;
}

let fails = 0;
function check(name, cond) {
    console.log((cond ? 'PASS  ' : 'FAIL  ') + name);
    if (!cond) fails++;
}

(async () => {
    // 1. LeadMagnet: la guia ahora trae los CTAs
    captured.length = 0;
    let r = await enviar({ nombre: 'Ana Prueba', correo: 'ana@test.cl', telefono: '', tipo: 'LeadMagnet', fuente: 'Test - Guia', monto_calculado: '0' });
    const userMagnet = captured.filter(c => c.body.indexOf('ana@test.cl') !== -1).map(c => c.body).join('\n');
    check('LM1 respuesta ok', r.statusCode === 200 && r.jsonBody && r.jsonBody.success === true);
    check('LM2 CTA generador con utm de guia', userMagnet.indexOf('generador-finiquito-chile?utm_source=guia-finiquito') !== -1);
    check('LM3 CTA calculadora', userMagnet.indexOf('finiquito_calculator') !== -1);
    check('LM4 CTA revision legal', userMagnet.indexOf('finiquito_calculator#revision-caso') !== -1);
    check('LM5 enlace de la guia presente', userMagnet.indexOf('lead-magnet-finiquito.pdf') !== -1);

    // 2. AnexoChecklist: el anexo ya no recibe la guia del finiquito
    captured.length = 0;
    r = await enviar({ nombre: 'Employer Prueba', correo: 'emp@test.cl', telefono: '', tipo: 'AnexoChecklist', fuente: 'Test - Anexo', monto_calculado: '0' });
    const userAnexo = captured.filter(c => c.body.indexOf('emp@test.cl') !== -1).map(c => c.body).join('\n');
    check('AX1 respuesta ok', r.statusCode === 200 && r.jsonBody && r.jsonBody.success === true);
    check('AX2 lleva al generador de anexo', userAnexo.indexOf('generador-anexo-40-horas') !== -1);
    check('AX3 lleva al checklist DT', userAnexo.indexOf('checklist-fiscalizacion-dt-pymes-chile') !== -1);
    check('AX4 ya no manda la guia del finiquito', userAnexo.indexOf('lead-magnet-finiquito.pdf') === -1 && userAnexo.indexOf('Qu\u00e9 hago con mi finiquito') === -1);

    // 3. InformePDF finiquito: el informe con monto ahora incluye la guia de regalo
    captured.length = 0;
    r = await enviar({ nombre: 'Wilber Prueba', correo: 'wil@test.cl', telefono: '', tipo: 'InformePDF', producto: 'finiquito', fuente: 'Test - Informe', monto_calculado: '4132000' });
    const userFini = captured.filter(c => c.body.indexOf('wil@test.cl') !== -1).map(c => c.body).join('\n');
    check('IF1 respuesta ok', r.statusCode === 200 && r.jsonBody && r.jsonBody.success === true);
    check('IF2 monto calculado en el correo', userFini.indexOf('4.132.000') !== -1 || userFini.indexOf('4132000') !== -1);
    check('IF3 guia de regalo incluida', userFini.indexOf('lead-magnet-finiquito.pdf') !== -1);
    check('IF4 generador 9.990 presente', userFini.indexOf('$9.990') !== -1);
    check('IF5 carta de reserva 2.490 para el trabajador', userFini.indexOf('Carta de Reserva de Derechos ($2.490)') !== -1 && userFini.indexOf('Si eres el trabajador') !== -1);

    // 4. InformePDF sueldo: sin la guia del finiquito
    captured.length = 0;
    r = await enviar({ nombre: 'Sueldo Prueba', correo: 'sue@test.cl', telefono: '', tipo: 'InformePDF', producto: 'sueldo_liquido', fuente: 'Test - Informe Sueldo', monto_calculado: '650000' });
    const userSueldo = captured.filter(c => c.body.indexOf('sue@test.cl') !== -1).map(c => c.body).join('\n');
    check('IS1 respuesta ok', r.statusCode === 200 && r.jsonBody && r.jsonBody.success === true);
    check('IS2 sin guia del finiquito', userSueldo.indexOf('lead-magnet-finiquito.pdf') === -1);
    check('IS3 guia de sueldo de regalo', userSueldo.indexOf('lead-magnet-sueldo.pdf') !== -1);
    check('IF6 finiquito sin guia de sueldo', userFini.indexOf('lead-magnet-sueldo.pdf') === -1);

    // 4b. Correo del informe de finiquito: plazos, abogado según causal y menos enlaces
    const correoInforme = async (extra) => {
        captured.length = 0;
        await enviar(Object.assign({ nombre: 'Causal Prueba', correo: 'cau@test.cl', telefono: '', tipo: 'InformePDF', producto: 'finiquito', fuente: 'Test - Informe', monto_calculado: '2000000' }, extra));
        return captured.filter(c => c.url.indexOf('/emails') !== -1 && c.body.indexOf('"to":["cau@test.cl"]') !== -1).map(c => c.body).join(' ');
    };
    let ci = await correoInforme({ causal: '161' });
    check('IC1 plazos de pago y de reclamo', ci.indexOf('10 días hábiles') !== -1 && ci.indexOf('60 días hábiles') !== -1);
    check('IC2 abogado en Art. 161 con recargo del 30%', ci.indexOf('#revision-caso') !== -1 && ci.indexOf('recargo del 30%') !== -1);
    check('IC3 sin pack de cartas en el correo del trabajador', ci.indexOf('pack-cartas-despido-chile') === -1);
    ci = await correoInforme({ causal: '160' });
    check('IC4 abogado en Art. 160 con recargo de al menos 80%', ci.indexOf('#revision-caso') !== -1 && ci.indexOf('al menos 80%') !== -1);
    ci = await correoInforme({ causal: '159_2' });
    check('IC5 sin abogado en renuncia, con plazos', ci.indexOf('#revision-caso') === -1 && ci.indexOf('10 días hábiles') !== -1);
    ci = await correoInforme({});
    check('IC6 sin causal: sin abogado', ci.indexOf('#revision-caso') === -1);
    captured.length = 0;
    await enviar({ nombre: 'Sueldo Dos', correo: 'su2@test.cl', telefono: '', tipo: 'InformePDF', producto: 'sueldo_liquido', fuente: 'Test', monto_calculado: '700000', causal: '161' });
    const cs = captured.filter(c => c.url.indexOf('/emails') !== -1 && c.body.indexOf('"to":["su2@test.cl"]') !== -1).map(c => c.body).join(' ');
    check('IC7 sueldo: sin plazos ni abogado', cs.indexOf('60 días hábiles') === -1 && cs.indexOf('#revision-caso') === -1);

    // 5. Descarga de informe: se registra como contacto en el segmento y no avisa al dueño
    captured.length = 0;
    r = await enviar({ nombre: 'Reg Prueba', correo: 'reg@test.cl', telefono: '', tipo: 'InformePDF', producto: 'finiquito', fuente: 'Test - Informe', monto_calculado: '1000000' });
    const alta = captured.find(c => c.url === 'https://api.resend.com/contacts');
    check('DR1 respuesta ok', r.statusCode === 200 && r.jsonBody && r.jsonBody.success === true);
    check('DR2 crea el contacto en el segmento de descargas', !!alta && alta.body.indexOf('reg@test.cl') !== -1 && alta.body.indexOf('0f564729-e489-4774-8d8d-272cf528258e') !== -1);
    check('DR3 sin aviso al dueño', avisosAlDueno().length === 0);
    check('DR4 el visitante recibe su copia', captured.some(c => c.url.indexOf('/emails') !== -1 && c.body.indexOf('"to":["reg@test.cl"]') !== -1));
    const SEG_NOV = '38921587-b0ad-4374-8121-608b99adcfd4';
    const copiaSin = captured.filter(c => c.url.indexOf('/emails') !== -1 && c.body.indexOf('"to":["reg@test.cl"]') !== -1).map(c => c.body).join(' ');
    check('NV1 sin la casilla nueva: no entra a novedades', alta.body.indexOf(SEG_NOV) === -1);
    check('NV2 sin la casilla nueva: el pie promete no escribir más', copiaSin.indexOf('No te enviaremos otros mensajes') !== -1);

    // 5b. Con la casilla nueva (novedades: true): entra a ambos segmentos y el pie explica la baja
    captured.length = 0;
    await enviar({ nombre: 'Nov Prueba', correo: 'nov@test.cl', telefono: '', tipo: 'InformePDF', producto: 'finiquito', fuente: 'Test - Informe', monto_calculado: '1000000', novedades: true });
    const altaNov = captured.find(c => c.url === 'https://api.resend.com/contacts');
    const copiaNov = captured.filter(c => c.url.indexOf('/emails') !== -1 && c.body.indexOf('"to":["nov@test.cl"]') !== -1).map(c => c.body).join(' ');
    check('NV3 con la casilla: segmento de descargas y de novedades', !!altaNov && altaNov.body.indexOf(SEG_NOV) !== -1 && altaNov.body.indexOf('0f564729-e489-4774-8d8d-272cf528258e') !== -1);
    check('NV4 con la casilla: el pie explica cómo darse de baja', copiaNov.indexOf('«baja»') !== -1 && copiaNov.indexOf('No te enviaremos otros mensajes') === -1);
    captured.length = 0;
    await enviar({ nombre: 'Nov Str', correo: 'nov2@test.cl', telefono: '', tipo: 'InformePDF', producto: 'finiquito', fuente: 'Test', monto_calculado: '1', novedades: 'true' });
    const altaStr = captured.find(c => c.url === 'https://api.resend.com/contacts');
    check('NV5 novedades como texto no cuenta', !!altaStr && altaStr.body.indexOf(SEG_NOV) === -1);

    // 6. Si Resend no deja registrar el contacto, vuelve el aviso de siempre
    captured.length = 0;
    contactosFallan = true;
    r = await enviar({ nombre: 'Falla Prueba', correo: 'falla@test.cl', telefono: '', tipo: 'InformePDF', producto: 'finiquito', fuente: 'Test - Informe', monto_calculado: '1000000' });
    contactosFallan = false;
    check('DR5 respuesta ok con registro fallido', r.statusCode === 200 && r.jsonBody && r.jsonBody.success === true);
    check('DR6 aviso al dueño como respaldo', avisosAlDueno().length === 1);

    // 7. Un lead de abogado sigue avisando al dueño y no crea contactos
    captured.length = 0;
    r = await enviar({ nombre: 'Abog Prueba', correo: '', telefono: '+56 9 1234 5678', tipo: 'Consulta Legal', fuente: 'Test - Abogado' });
    check('AB1 aviso al dueño', r.statusCode === 200 && avisosAlDueno().length === 1);
    check('AB2 sin contactos', !captured.some(c => c.url.indexOf('/contacts') !== -1));

    console.log(fails ? ('\nTOTAL FAILS: ' + fails) : '\nTODAS LAS PRUEBAS CORRECTAS');
    process.exit(fails ? 1 : 0);
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
