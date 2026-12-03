/*
 * CalculoLaboral · «Primeros pasos SII»: contenido y reglas de la ruta guiada del Asistente Pyme (v1.4.1).
 *
 * Contenido aprobado por el dueño el 3-dic-2026 (docs/ruta-sii-contenido.md). Aquí va solo lo verificado: lo que en ese
 * documento está «por verificar» no se muestra hasta confirmarlo en la BCN o en sii.cl.
 * Cada fuente lleva la fecha en que se leyó. Revisar todo cada 6 meses (plazos, enlaces y normas).
 *
 * Sin dependencias. En el navegador expone window.CLRutaSii; en Node, module.exports (pruebas: tools/test_ruta_sii.js).
 * Los ids de PASOS deben coincidir con IDS_PASOS_RUTA_SII de api/_pyme/validar.js (la prueba lo revisa).
 */
(function (root) {
    'use strict';

    var REVISADO = '2026-12-03';

    var F = {
        ct: { texto: 'Código Tributario (DL 830)', url: 'https://www.bcn.cl/leychile/navegar?idNorma=6374' },
        iva: { texto: 'Ley del IVA (DL 825)', url: 'https://www.bcn.cl/leychile/navegar?idNorma=6369' },
        lir: { texto: 'Ley sobre Impuesto a la Renta (DL 824)', url: 'https://www.bcn.cl/leychile/navegar?idNorma=6368' },
        res74: { texto: 'Res. Ex. SII N° 74 de 2020 (boleta electrónica)', url: 'https://www.sii.cl/normativa_legislacion/resoluciones/2020/reso74.pdf' },
        res53: { texto: 'Res. Ex. SII N° 53 de 2025 (entrega impresa o virtual de la boleta)', url: 'https://www.sii.cl/normativa_legislacion/resoluciones/2025/reso53.pdf' },
        faqRes53: { texto: 'Preguntas frecuentes del SII: cambios de la Res. 53 de 2025 (001.380.8793)', url: 'https://www.sii.cl/preguntas_frecuentes/bol_electr_vtas_serv/001_380_8793.htm' },
        faqVoucher: { texto: 'Preguntas frecuentes del SII: boleta electrónica (001.003.7859.004)', url: 'https://www.sii.cl/preguntas_frecuentes/factura_electronica/001_003_7859.htm' },
        faqF29: { texto: 'Preguntas frecuentes del SII: plazo del F29 (001.130.1060.011)', url: 'https://www.sii.cl/preguntas_frecuentes/impuestos_mensuales/001_130_1060.htm' },
        guiaDatos: { texto: 'SII, guía «Actualizar datos persona natural» (junio 2025)', url: 'https://www.sii.cl/servicios_online/docs/guia_actualizar_datos_persona_natural.pdf' },
        faqCorreo: { texto: 'Preguntas frecuentes del SII: cambiar el correo electrónico (001.430.8728)', url: 'https://www.sii.cl/preguntas_frecuentes/preguntas_generales/001_430_8728.htm' },
        pasoCorreo: { texto: 'SII, «Paso a paso para registrar o actualizar y verificar tu correo único de contacto y teléfono»', url: 'https://www.sii.cl/destacados/ley_cumplimiento_obligaciones_tributarias/pasoapaso_correorevision_11042025.pdf' },
        guiaModif: { texto: 'SII, guía «Actualizar domicilio, actividad económica y sucursales» (junio 2025)', url: 'https://www.sii.cl/servicios_online/docs/guia_actualizar_domicilio_actividad_economica_sucursales.pdf' },
        faqGiro: { texto: 'Preguntas frecuentes del SII: modificación de actividad económica (001.110.3133)', url: 'https://www.sii.cl/preguntas_frecuentes/solic_actualiz_info/001_110_3133.htm' },
        faqInicio: { texto: 'Preguntas frecuentes del SII: inicio de actividades por internet (001.105.3793)', url: 'https://www.sii.cl/preguntas_frecuentes/rut_inicio_actividades/001_105_3793.htm' },
        reqInicio: { texto: 'SII, «Requisitos para el inicio de actividades» (Ley de Cumplimiento Tributario)', url: 'https://www.sii.cl/destacados/ley_cumplimiento_obligaciones_tributarias/requisitos_inicio_actividades.html' },
        fichaDomicilio: { texto: 'SII, ficha «Cómo acreditar domicilio» (Registro de Contribuyentes, 2010)', url: 'https://www.sii.cl/material_inf/acreditar_domicilio.pdf' },
        regimenes: { texto: 'SII, «Regímenes Operación Renta 2025»', url: 'https://www.sii.cl/destacados/renta/2025/regimenes_renta2025.html' },
        ayudaNuevos: { texto: 'SII, ayuda para nuevos contribuyentes: boleta de ventas y servicios y facturador', url: 'https://www.sii.cl/ayudas/nuevos_contribuyentes/boleta-vys-facturador.html' },
        res176: { texto: 'Res. Ex. SII N° 176 de 2020 (comprobante de pago electrónico como boleta)', url: 'https://www.sii.cl/normativa_legislacion/resoluciones/2020/reso176.pdf' },
        calendario: { texto: 'SII, Calendario Tributario', url: 'https://www.sii.cl/pagina/intermedia/calendario_tributario/intermedia01.htm' }
    };
    function fuente(clave, detalle) { return { texto: F[clave].texto + (detalle ? ', ' + detalle : ''), url: F[clave].url, revisada: REVISADO }; }

    // Preguntas al entrar. Las respuestas solo deciden qué pasos aplican; todas se pueden cambiar.
    var PREGUNTAS = [
        { id: 'tipo', texto: '¿Vendes como persona natural o con una empresa?', opciones: [['natural', 'Persona natural'], ['empresa', 'Empresa (SpA, EIRL, Ltda.)']] },
        { id: 'inicio', texto: '¿Ya hiciste inicio de actividades en el SII?', opciones: [['si', 'Sí, para lo que vendo'], ['honorarios', 'Solo para boletas de honorarios'], ['no', 'No'], ['nose', 'No sé']] },
        { id: 'vende', texto: '¿Qué vendes?', opciones: [['productos', 'Productos'], ['servicios', 'Servicios'], ['ambos', 'Productos y servicios']] },
        { id: 'canal', texto: '¿Dónde vendes?', opciones: [['internet', 'Por internet'], ['local', 'En un local'], ['terreno', 'A domicilio o en terreno']] },
        { id: 'factura', texto: '¿Tienes factura electrónica autorizada en el SII?', opciones: [['si', 'Sí'], ['no', 'No, solo boleta'], ['nose', 'No sé']] },
        { id: 'ventasSinBoleta', texto: '¿Ya vendiste algo sin entregar boleta o factura?', opciones: [['no', 'No'], ['si', 'Sí']] }
    ];

    // Cada paso: qué es, por qué (con fuente), qué necesitas, cómo se hace, ojo y cuánto demora.
    // aplica(r) recibe las respuestas y devuelve true si el paso le corresponde.
    var PASOS = [
        {
            id: 'acceso', titulo: 'Tu acceso a Mi SII y tus datos al día',
            aplica: function () { return true; },
            que: 'Entrar a Mi SII con tu RUT y tu clave, y revisar que tus datos estén correctos. Por ahí te llega todo lo del SII.',
            porque: 'Todos los trámites de esta ruta se hacen en Mi SII. Si tu correo está mal, no te llegan los certificados ni las respuestas a tus consultas.',
            necesitas: ['Tu clave tributaria o tu Clave Única.'],
            como: ['Entra a sii.cl y luego a «Mi SII» con tu RUT y tu clave.', 'Para cambiar tu correo o tu celular: «Servicios online» → «Actualización de información» → «Cambiar email y/o teléfono móvil». El SII te manda un código de validación al correo nuevo y otro por SMS al celular.', 'Si cambiaste un dato de identificación (nombre, apellidos), se corrige en «Trámites en línea» → «Actualización de Información» → «Actualizar datos de identificación».'],
            ojo: ['Algunas pantallas del SII abren una ventana de confirmación. Si no aparece, revisa que tu navegador no la esté bloqueando.'],
            demora: 'Minutos. Se puede cambiar cuantas veces quieras.',
            fuentes: [fuente('faqCorreo', 'actualizada el 20-01-2025'), fuente('pasoCorreo', 'abril 2025'), fuente('guiaDatos')]
        },
        {
            id: 'inicio', titulo: 'Inicio de actividades o ampliación de giro',
            aplica: function (r) { return r.inicio !== 'si'; },
            que: 'Avisarle al SII que empezaste un negocio y qué actividad haces (el «giro»). Si ya tenías inicio solo por honorarios, no se hace otro: se agrega la actividad nueva.',
            porque: 'La ley pide presentar la declaración de inicio dentro de los dos meses siguientes al mes en que empiezas tus actividades, y comunicar cualquier cambio (como un giro nuevo) dentro de dos meses. Se considera que inicias actividades con cualquier acto u operación necesaria para determinar los impuestos de tu actividad o que los genere, como la primera venta.',
            necesitas: ['Tu clave.', 'El código de la actividad que vas a agregar (por ejemplo, 479100: venta al por menor por internet).', 'Tu domicilio con su respaldo (paso siguiente).'],
            como: ['Si no tienes inicio: hazlo en línea en sii.cl, desde Mi SII.', 'Si ya tienes inicio por honorarios: en Mi SII, «Trámites en línea» → «Actualización de Información» → «Cambiar/ampliar giro o actividad económica». Agrega la actividad nueva y la fecha en que empezó.', 'Si vas a emitir facturas, en ese mismo trámite puedes pedir la verificación de actividades.', 'Revisa el resumen, acepta la cláusula de responsabilidad y envía. Según tu caso, el trámite termina en línea o lo revisa un funcionario, y el SII puede pedirte documentos por correo.', 'Al terminar te llega por correo el Certificado de Actualización de Información. Puedes anotar el número aquí al marcar el paso.'],
            ojo: ['Los medios de pago electrónico (como Flow o Webpay) y las plataformas de venta por internet deben exigirte que acredites tu inicio de actividades, salvo que declares que tu actividad no lo requiere. Además informan cada año al SII a quienes hicieron esa declaración (art. 68, letras b y c, texto de la Ley 21.713).', 'No informar a tiempo tiene multa de 1 UTM a 1 UTA (art. 97 N° 1 del Código Tributario).'],
            demora: 'El trámite en línea, unos minutos. La revisión del SII puede tardar días.',
            fuentes: [fuente('ct', 'art. 68 y art. 97 N° 1'), fuente('guiaModif'), fuente('faqGiro', 'actualizada el 11-09-2026')]
        },
        {
            id: 'domicilio', titulo: 'Tu domicilio (casa matriz)',
            aplica: function () { return true; },
            que: 'La dirección que el SII registra como sede de tu negocio. Aunque vendas solo por internet, igual necesitas una.',
            porque: 'Es parte de la información de inicio de actividades, y cambiarla es una modificación que se comunica dentro de dos meses (art. 68 del Código Tributario).',
            necesitas: ['Un respaldo de que puedes usar esa dirección. El SII pide «respaldos del uso del domicilio» y no publica hoy una lista cerrada.', 'Una ficha del SII de 2010 da estos ejemplos: si es propia, el certificado de dominio vigente, el certificado de avalúo o la escritura; si es arrendada, el contrato de arriendo a tu nombre; si te la prestan, una autorización del dueño o del arrendatario firmada ante notario, con copia de su cédula.', 'Para vender (primera categoría) el formulario pide además en qué calidad usas la dirección (propia, arrendada o cedida), el RUT del dueño y el rol de avalúo; si es arrendada, también el monto del arriendo.'],
            como: ['En Mi SII, «Trámites en línea» → «Actualización de Información» → «Actualizar domicilio».', 'Para cambiar la dirección, agrega la nueva y elimina la antigua.', 'Adjunta el documento y guarda el certificado que te llega por correo.'],
            ojo: ['El botón «Modificar» solo cambia el tipo de domicilio, no la dirección.', 'Según esa ficha de 2010, no sirve un contrato de arriendo que prohíba usar el inmueble para actividades comerciales, y si emites facturas el contrato debe estar firmado ante notario.', 'Si el contrato de la dirección vence, anota la fecha: el domicilio tiene que seguir siendo válido.'],
            demora: 'Minutos en línea. Puede quedar en revisión.',
            fuentes: [fuente('ct', 'art. 68'), fuente('guiaModif'), fuente('reqInicio'), fuente('faqInicio', 'actualizada el 08-05-2025'), fuente('fichaDomicilio')]
        },
        {
            id: 'regimen', titulo: 'Tu régimen tributario',
            aplica: function () { return true; },
            que: 'La forma en que tu negocio paga el impuesto a la renta. Para una pyme existen el Régimen Pro Pyme General y el Pro Pyme Transparente (en este, la empresa no paga impuesto de primera categoría y tú tributas directo en tu impuesto personal).',
            porque: 'Define cuánto pagas por adelantado cada mes en el F29 (el PPM). En el Régimen Pro Pyme el PPM es 0,25 % de tus ventas el año en que inicias, y sigue en 0,25 % si el año anterior vendiste hasta 50.000 UF. Si al iniciar no eliges otro régimen y cumples los requisitos (capital inicial de hasta 85.000 UF e ingresos promedio de hasta 75.000 UF), quedas en Pro Pyme por el solo ministerio de la ley y el SII lo informa en Mi SII. Para cambiarte de régimen, el aviso se da entre el 1 de enero y el 30 de abril.',
            necesitas: ['Tu clave.'],
            como: ['Para ver tu régimen: en Mi SII, «Datos personales y tributarios» → «Características del contribuyente». También está la «Consulta de Régimen Tributario» en sii.cl.', 'Para cambiarlo: «Servicios online» → «Peticiones Administrativas y Otras Solicitudes» → «Regímenes Tributarios», entre el 1 de enero y el 30 de abril. Anota esa ventana en tu calendario.'],
            ojo: ['Esta guía no te recomienda un régimen: depende de tus otros ingresos. Si dudas, pregúntale al SII por escrito.'],
            demora: 'Revisarlo, minutos. Cambiarlo, solo entre enero y abril.',
            fuentes: [fuente('lir', 'art. 14 letra D, números 1, 3, 5, 7 y 8'), fuente('regimenes'), fuente('ayudaNuevos')]
        },
        {
            id: 'documento', titulo: 'Un documento por cada venta: boleta o factura',
            aplica: function () { return true; },
            que: 'Cada venta necesita su documento: factura si le vendes a otra empresa o negocio, y boleta en los demás casos. Hoy son solo electrónicos.',
            porque: 'Quien vende debe emitir factura o boleta por cada operación, incluso si es exenta (arts. 52 y 53 de la Ley del IVA). Esos documentos «consistirán exclusivamente en documentos electrónicos» (art. 54). Para emitir boletas electrónicas hay que ser contribuyente de primera categoría: por eso va después del inicio de actividades.',
            necesitas: ['El inicio de actividades o la ampliación de giro hechos.', 'Tu clave.'],
            como: ['En sii.cl, inscríbete en el sistema gratuito de boleta electrónica del SII.', 'Si también le vendes a empresas, necesitas además la autorización de factura electrónica, que es otro trámite y cambia tu plazo del F29.'],
            ojo: ['En Mi SII puedes ver qué documentos tienes autorizados. Revísalo: de eso depende tu plazo del F29.'],
            demora: 'La inscripción, minutos.',
            fuentes: [fuente('iva', 'arts. 52, 53 y 54'), fuente('res74')]
        },
        {
            id: 'entrega', titulo: 'Cómo entregar la boleta de cada venta',
            aplica: function () { return true; },
            que: 'Emitir la boleta el mismo día de la venta y hacérsela llegar a tu cliente.',
            porque: 'En ventas presenciales (local o terreno) hay que entregarle a tu cliente la boleta impresa o virtual: si te paga en efectivo o por transferencia, la boleta; si te paga con tarjeta u otro medio electrónico, la boleta o el comprobante de pago, según tu sistema. Virtual es, por ejemplo, por correo, SMS, mensajería, foto o código QR, y debes poder mostrarla si el SII la pide en terreno. Esta regla rige para todos desde el 1 de marzo de 2026. Las boletas electrónicas se pueden entregar impresas o virtuales, también en ventas por internet. Cuando te pagan con tarjeta, el comprobante de pago (voucher) tiene valor de boleta, en las condiciones que fija el SII, y también hay que entregarlo.',
            necesitas: ['La boleta electrónica habilitada (paso anterior).'],
            como: ['Emite la boleta en el sistema gratuito del SII, en su sitio o en su app.', 'Pon el monto total con IVA incluido.', 'Si tu cliente no quiere dar su RUT, se usa el RUT genérico 66.666.666-6.'],
            ojo: ['Si vendes por internet y te pagan con tarjeta a través de una pasarela, su comprobante puede valer como boleta: la Res. 176 de 2020 incluye los sistemas del operador de pagos para ventas por internet. Para eso el comprobante debe traer, entre otros datos, tu RUT, tu nombre, tu domicilio, el IVA por separado y la leyenda «Válido como Boleta». Revisa el que manda tu pasarela; si no los trae, emite tú la boleta.', 'Las transferencias bancarias no cuentan como pago electrónico para esto: por ellas siempre se emite boleta. Si te pagan una parte con tarjeta y otra de otra forma, la boleta es por esa otra parte.', 'Si emitiste por error boleta y comprobante por la misma venta, se anula con una nota de crédito electrónica antes del F29.', 'No entregar la boleta o el comprobante tiene sanción (art. 97 N° 10 del Código Tributario, según la Res. 53 de 2025).'],
            demora: 'Un minuto por venta.',
            fuentes: [fuente('res53'), fuente('faqRes53', 'actualizada el 10-11-2026'), fuente('res74', 'letras F y G'), fuente('faqVoucher', 'actualizada el 27-04-2023'), fuente('res176', 'letras A, B y E, y resolutivo 2°'), fuente('iva', 'art. 54')]
        },
        {
            id: 'sin-boleta', titulo: 'Si ya vendiste sin boleta',
            aplica: function (r) { return r.ventasSinBoleta === 'si'; },
            que: 'No hay un procedimiento único publicado para regularizar ventas pasadas sin boleta: depende de los montos, las fechas y tu situación. Lo recomendable es preguntarle al SII por escrito.',
            porque: 'La respuesta escrita del SII te dice qué hacer en tu caso y te sirve de respaldo.',
            necesitas: ['La lista de tus ventas sin boleta, con fechas y montos.', 'Tu clave.'],
            como: ['En sii.cl, entra al formulario de consultas.', 'Explica tu caso en pocas líneas: qué vendes, desde cuándo, cuánto y qué documentos tienes autorizados. En «Tus consultas al SII», al final de esta página, puedes armar el borrador dentro de los 1.500 caracteres que admite el formulario.', 'Anota el código de seguimiento en «Tus consultas al SII», al final de esta página: te recordamos cuándo insistir si no te responden.'],
            ojo: ['Mientras esperas la respuesta, emite la boleta de todas las ventas nuevas desde hoy.'],
            demora: 'Escribir la consulta, media hora. La respuesta puede tardar semanas.',
            fuentes: []
        },
        {
            id: 'f29', titulo: 'El F29 de cada mes y tu plazo',
            aplica: function () { return true; },
            que: 'La declaración mensual del IVA y del PPM. Se presenta todos los meses, aunque no hayas vendido nada («sin movimiento»).',
            porque: 'El plazo general es el día 12 del mes siguiente. El día 20 es solo para quien declara y paga en sii.cl y además es de primera categoría «Facturador Electrónico», o de segunda categoría con boletas de honorarios electrónicas. Si no tienes movimiento o no te corresponde pagar, el plazo es el día 28. Si el último día cae en sábado, domingo o festivo, se corre al primer día hábil siguiente.',
            necesitas: ['Tus ventas del mes (boletas y facturas) y tus compras con factura.', 'Tu clave.'],
            como: ['En sii.cl, entra a la declaración mensual (F29).', 'Revisa la propuesta del SII con tus documentos del mes.', 'Declara y paga, o declara sin movimiento si no vendiste.'],
            ojo: ['Si no estás seguro de tener factura electrónica autorizada, usa el plazo más temprano: el día 12.', 'El plazo que calcula esta guía es para pagar en línea. Si pagas con mandato a tu banco (PEC), el Calendario Tributario del SII puede darte un día antes.'],
            demora: 'Con la propuesta del SII, unos minutos.',
            fuentes: [fuente('faqF29', 'actualizada el 17-06-2025'), fuente('ct', 'art. 10'), fuente('calendario', 'diciembre de 2026')]
        },
        {
            id: 'calendario', titulo: 'Tu calendario',
            aplica: function () { return true; },
            que: 'Una sola lista con tus fechas: el F29 de cada mes, la declaración de renta en abril, la ventana para cambiar de régimen (1 de enero al 30 de abril), el término de tus contratos (como el del domicilio) y las fechas para insistir en tus consultas al SII.',
            porque: 'Las declaraciones anuales de renta se presentan en abril de cada año (art. 69 de la Ley de la Renta). El día exacto lo fija el calendario del SII de cada año.',
            necesitas: ['Las fechas de tus contratos y consultas.'],
            como: ['Anota tu plazo del F29 (paso anterior) como recordatorio mensual.', 'Revisa el día exacto de cada mes y de la renta en el Calendario Tributario de sii.cl.', 'Anota abril para la renta y las fechas de tus contratos.'],
            ojo: [],
            demora: 'Diez minutos, una vez.',
            fuentes: [fuente('lir', 'art. 69 y art. 14 letra D'), fuente('calendario')]
        },
        {
            id: 'respaldos', titulo: 'Tus respaldos',
            aplica: function () { return true; },
            que: 'Guardar tus boletas, facturas, comprobantes de trámites, certificados, contratos y respuestas del SII.',
            porque: 'Las boletas y los duplicados de facturas se conservan seis años (art. 58 de la Ley del IVA); la Res. 74 de 2020 cuenta ese plazo desde el vencimiento del período en que se declaran. El SII puede revisar tus impuestos hasta 3 años después del plazo de pago, y hasta 6 años si no declaraste (art. 200 del Código Tributario).',
            necesitas: ['Una carpeta, en papel o digital.'],
            como: ['Guarda cada comprobante apenas termines un trámite.', 'Usa la nota de cada paso de esta ruta para anotar números de trámite y códigos de consulta.'],
            ojo: [],
            demora: 'Un momento por trámite.',
            fuentes: [fuente('iva', 'art. 58'), fuente('ct', 'arts. 17 y 200'), fuente('res74')]
        }
    ];

    var IDS = PASOS.map(function (p) { return p.id; });

    function respuestasLimpias(r) {
        var out = {};
        r = r && typeof r === 'object' ? r : {};
        PREGUNTAS.forEach(function (q) {
            var ok = q.opciones.some(function (o) { return o[0] === r[q.id]; });
            out[q.id] = ok ? r[q.id] : '';
        });
        return out;
    }

    function normalizar(ruta) {
        ruta = ruta && typeof ruta === 'object' ? ruta : {};
        var pasos = {};
        var p = ruta.pasos && typeof ruta.pasos === 'object' ? ruta.pasos : {};
        IDS.forEach(function (id) {
            var x = p[id];
            if (x && typeof x === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(x.fecha || '')) pasos[id] = { fecha: x.fecha, nota: typeof x.nota === 'string' ? x.nota : '' };
        });
        return { respuestas: respuestasLimpias(ruta.respuestas), pasos: pasos, ocultaEnInicio: !!ruta.ocultaEnInicio, consultas: consultasLimpias(ruta.consultas) };
    }

    var FECHA = /^\d{4}-\d{2}-\d{2}$/;
    function consultasLimpias(lista) {
        if (!Array.isArray(lista)) return [];
        return lista.filter(function (c) { return c && typeof c === 'object' && typeof c.id === 'string' && FECHA.test(c.fecha || ''); }).map(function (c) {
            return { id: c.id, codigo: String(c.codigo || ''), tema: String(c.tema || ''), fecha: c.fecha, insistirEl: FECHA.test(c.insistirEl || '') ? c.insistirEl : '', respondida: FECHA.test(c.respondida || '') ? c.respondida : '' };
        });
    }

    function respondida(ruta) {
        var r = normalizar(ruta).respuestas;
        return PREGUNTAS.every(function (q) { return !!r[q.id]; });
    }

    /** Estado de cada paso: 'hecho' (marcado), 'pendiente' o 'no_aplica' (según las respuestas). */
    function estados(ruta) {
        var n = normalizar(ruta), out = {};
        PASOS.forEach(function (p) {
            out[p.id] = n.pasos[p.id] ? 'hecho' : (p.aplica(n.respuestas) ? 'pendiente' : 'no_aplica');
        });
        return out;
    }

    /** Avance: pasos que aplican (o que se marcaron igual), cuántos hechos y el siguiente pendiente. */
    function resumen(ruta) {
        var e = estados(ruta), total = 0, hechos = 0, siguiente = null;
        PASOS.forEach(function (p) {
            if (e[p.id] === 'no_aplica') return;
            total++;
            if (e[p.id] === 'hecho') hechos++;
            else if (!siguiente) siguiente = p;
        });
        return { total: total, hechos: hechos, completa: total > 0 && hechos === total, siguiente: siguiente, respondida: respondida(ruta) };
    }

    function dos(n) { return n < 10 ? '0' + n : String(n); }

    /**
     * Plazo del F29 del período 'AAAA-MM' (se declara en el mes siguiente).
     * factura: 'si' | 'no' | 'nose' (solo 'si' da el día 20; ante la duda, el más temprano).
     * esHabil(iso) opcional: si no sabe el año (lanza), se corre solo por fin de semana y se avisa.
     */
    function plazoF29(periodo, factura, esHabil) {
        var m = /^(\d{4})-(\d{2})$/.exec(periodo || '');
        if (!m) return null;
        var anio = Number(m[1]), mes = Number(m[2]) + 1;
        if (mes > 12) { mes = 1; anio++; }
        var dia = factura === 'si' ? 20 : 12;
        var base = anio + '-' + dos(mes) + '-' + dos(dia);
        var conFeriados = true;
        var habil = function (iso) {
            var d = new Date(iso + 'T12:00:00Z').getUTCDay();
            if (d === 0 || d === 6) return false;
            if (!esHabil || !conFeriados) return true;
            try { return esHabil(iso); } catch (e) { conFeriados = false; return true; }
        };
        var f = new Date(base + 'T12:00:00Z');
        for (var i = 0; i < 15; i++) {
            var iso = f.getUTCFullYear() + '-' + dos(f.getUTCMonth() + 1) + '-' + dos(f.getUTCDate());
            if (habil(iso)) return { periodo: periodo, dia: dia, base: base, fecha: iso, corrida: iso !== base, feriadosRevisados: !!esHabil && conFeriados, sinMovimiento: anio + '-' + dos(mes) + '-28' };
            f = new Date(f.getTime() + 86400000);
        }
        return null;
    }

    function sumarDias(iso, n) {
        var d = new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400000);
        return d.getUTCFullYear() + '-' + dos(d.getUTCMonth() + 1) + '-' + dos(d.getUTCDate());
    }

    // Días sugeridos para insistir si el SII no responde. Es un recordatorio propio, no un plazo legal: se puede cambiar.
    var DIAS_INSISTIR = 14;
    function sugerirInsistir(fechaEnvio) { return FECHA.test(fechaEnvio || '') ? sumarDias(fechaEnvio, DIAS_INSISTIR) : ''; }

    /** Consultas sin respuesta cuya fecha para insistir ya llegó (la más atrasada primero). */
    function consultasPorInsistir(ruta, hoy) {
        return normalizar(ruta).consultas.filter(function (c) { return !c.respondida && c.insistirEl && c.insistirEl <= hoy; })
            .sort(function (a, b) { return a.insistirEl < b.insistirEl ? -1 : a.insistirEl > b.insistirEl ? 1 : 0; });
    }

    /**
     * Fechas de la ruta para el Calendario del mes 'AAAA-MM': [{ fecha, tipo: 'f29' | 'f29-sin' | 'regimen' | 'consulta', texto }].
     *  - F29 del mes anterior (solo si respondió si tiene factura electrónica) y el día 28 sin movimiento;
     *  - la ventana para cambiar de régimen (1 de enero y 30 de abril), solo con la ruta respondida;
     *  - el día para insistir en cada consulta sin respuesta.
     */
    function eventosMes(ruta, periodo, esHabil) {
        var n = normalizar(ruta), ev = [];
        var m = /^(\d{4})-(\d{2})$/.exec(periodo || '');
        if (!m) return ev;
        var anio = Number(m[1]), mes = Number(m[2]);
        var ini = periodo + '-01', fin = periodo + '-31';
        if (n.respuestas.factura) {
            var anterior = mes === 1 ? (anio - 1) + '-12' : anio + '-' + dos(mes - 1);
            var p = plazoF29(anterior, n.respuestas.factura, esHabil);
            var nombre = MESES[Number(anterior.slice(5, 7)) - 1];
            if (p) {
                ev.push({ fecha: p.fecha, tipo: 'f29', texto: 'F29 de ' + nombre + ' (pago en línea)' });
                if (p.sinMovimiento !== p.fecha) ev.push({ fecha: p.sinMovimiento, tipo: 'f29-sin', texto: 'F29 de ' + nombre + ' sin movimiento' });
            }
        }
        if (respondida(n)) {
            if (mes === 1) ev.push({ fecha: anio + '-01-01', tipo: 'regimen', texto: 'Abre el plazo para cambiar de régimen' });
            if (mes === 4) ev.push({ fecha: anio + '-04-30', tipo: 'regimen', texto: 'Último día para cambiar de régimen' });
        }
        n.consultas.forEach(function (c) {
            if (!c.respondida && c.insistirEl && c.insistirEl >= ini && c.insistirEl <= fin) ev.push({ fecha: c.insistirEl, tipo: 'consulta', texto: 'Insistir en la consulta al SII ' + c.codigo });
        });
        return ev.filter(function (e) { return e.fecha >= ini && e.fecha <= fin; });
    }
    var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

    // ---------- Borrador de consulta al SII (fase 3) ----------
    // Solo para los casos en que la guía dice «pregúntale al SII por escrito» (pasos «sin-boleta» y «regimen»), más uno libre.
    // El borrador afirma solo lo que la persona escribió o respondió con certeza («no sé» o sin responder se omite), hace
    // preguntas abiertas y no cita normas ni promete resultados. No pide RUT ni nombre: el formulario del SII ya sabe quién
    // es. El texto nunca se guarda: vive en la pantalla hasta que se copia.
    var LIMITE_CONSULTA = 1500; // lo que admitió el formulario de consultas del SII en el caso real (3-dic-2026)
    var CASOS_CONSULTA = [
        {
            id: 'ventas-sin-boleta', titulo: 'Ventas que hice sin boleta', paso: 'sin-boleta',
            campos: [
                { id: 'desde', etiqueta: 'Desde (mes)', tipo: 'mes' },
                { id: 'hasta', etiqueta: 'Hasta (mes)', tipo: 'mes' },
                { id: 'cantidad', etiqueta: 'Cuántas ventas, aproximadamente', tipo: 'numero', max: 6 },
                { id: 'monto', etiqueta: 'Monto total aproximado ($)', tipo: 'pesos', max: 12 },
                { id: 'medios', etiqueta: 'Cómo te pagaron', tipo: 'medios' },
                { id: 'detalle', etiqueta: 'Algo más que quieras contar (opcional)', tipo: 'texto', max: 300 }
            ]
        },
        {
            id: 'regimen', titulo: 'Qué régimen tributario me corresponde', paso: 'regimen',
            campos: [
                { id: 'otrosIngresos', etiqueta: 'Tus otros ingresos (opcional), por ejemplo «sueldo como trabajador dependiente»', tipo: 'texto', max: 200 },
                { id: 'detalle', etiqueta: 'Algo más que quieras contar (opcional)', tipo: 'texto', max: 300 }
            ]
        },
        { id: 'libre', titulo: 'Otra consulta (la escribo yo)', paso: null, campos: [] }
    ];
    var MEDIOS = [['transferencia', 'transferencia bancaria'], ['tarjeta', 'tarjeta o pasarela de pago'], ['efectivo', 'efectivo']];

    /** Largo como lo contaría un formulario que guarda los saltos de línea como dos caracteres. */
    function largoConsulta(texto) { texto = String(texto || ''); return texto.length + (texto.match(/\n/g) || []).length; }

    /**
     * Mes en 'AAAA-MM' desde lo que escriba la persona. Firefox y Safari de escritorio muestran <input type="month">
     * como texto, así que se acepta también «08/2026», «8-2026», «2026-8» y «agosto 2026». Si no se entiende, ''.
     */
    function mesIso(v) {
        var s = String(v || '').trim().toLowerCase(), a, m, x;
        if ((x = /^(\d{4})\s*[-/.]\s*(\d{1,2})$/.exec(s))) { a = +x[1]; m = +x[2]; }
        else if ((x = /^(\d{1,2})\s*[-/.]\s*(\d{4})$/.exec(s))) { a = +x[2]; m = +x[1]; }
        else if ((x = /^([a-záéíóú]+)\s*(?:de\s*|del\s*)?(\d{4})$/.exec(s))) {
            a = +x[2];
            m = MESES.findIndex ? MESES.findIndex(function (n) { return n === x[1] || (x[1].length >= 3 && n.indexOf(x[1]) === 0) || (x[1] === 'setiembre' && n === 'septiembre'); }) + 1 : 0;
        }
        if (!a || !m || m < 1 || m > 12 || a < 2000 || a > 2100) return '';
        return a + '-' + (m < 10 ? '0' + m : m);
    }
    function nombreMesLargo(p) {
        var m = /^(\d{4})-(\d{2})$/.exec(p || '');
        return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? MESES[Number(m[2]) - 1] + ' de ' + m[1] : '';
    }
    function miles(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
    function corto(s, max) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, max); }
    function entero(v, maxDig) { var s = String(v || '').replace(/\D/g, '').slice(0, maxDig); return s && Number(s) > 0 ? Number(s) : 0; }
    function listaY(items) { return items.length <= 1 ? items.join('') : items.slice(0, -1).join(', ') + ' y ' + items[items.length - 1]; }

    // Contexto que sale de las respuestas y de los pasos marcados, solo con lo afirmado
    function contexto(n) {
        var r = n.respuestas, frases = [];
        var actividad = { productos: 'vendo productos', servicios: 'presto servicios', ambos: 'vendo productos y presto servicios' }[r.vende];
        var canal = { internet: 'por internet', local: 'en un local', terreno: 'a domicilio o en terreno' }[r.canal];
        var quien = r.tipo === 'natural' ? 'Soy persona natural' : r.tipo === 'empresa' ? 'Consulto por mi empresa' : '';
        if (quien && actividad) frases.push(quien + (r.tipo === 'natural' ? ' y ' : ': ') + actividad + (canal ? ' ' + canal : '') + '.');
        else if (quien) frases.push(quien + '.');
        else if (actividad) frases.push(actividad.charAt(0).toUpperCase() + actividad.slice(1) + (canal ? ' ' + canal : '') + '.');
        if (n.pasos.inicio) frases.push(r.inicio === 'honorarios' ? 'Ya hice la ampliación de giro para estas ventas.' : 'Ya hice el inicio de actividades para estas ventas.');
        else if (r.inicio === 'si') frases.push('Tengo inicio de actividades para lo que vendo.');
        else if (r.inicio === 'honorarios') frases.push('Tengo inicio de actividades solo para boletas de honorarios.');
        else if (r.inicio === 'no') frases.push('Todavía no hago el inicio de actividades para estas ventas.');
        if (r.factura === 'si') frases.push('Tengo autorizada la factura electrónica.');
        if (n.pasos.documento) frases.push('Ya puedo emitir boleta electrónica.');
        return frases.join(' ');
    }

    /** Borrador del caso con los datos del formulario. Devuelve '' si el caso no existe. */
    function borradorConsulta(caso, datos, ruta) {
        var n = normalizar(ruta), d = datos && typeof datos === 'object' ? datos : {};
        var partes = [], ctx = contexto(n);
        if (caso === 'ventas-sin-boleta') {
            if (ctx) partes.push(ctx);
            var isoD = mesIso(d.desde), isoH = mesIso(d.hasta);
            if (isoD && isoH && isoH < isoD) { var t = isoD; isoD = isoH; isoH = t; }
            var desde = nombreMesLargo(isoD), hasta = nombreMesLargo(isoH);
            var periodo = desde && hasta && desde !== hasta ? 'entre ' + desde + ' y ' + hasta : desde ? 'desde ' + desde : hasta ? 'hasta ' + hasta : '';
            var cant = entero(d.cantidad, 6), monto = entero(d.monto, 12);
            var medios = MEDIOS.filter(function (m) { return d.medios && d.medios.indexOf(m[0]) >= 0; }).map(function (m) { return m[1]; });
            var hecho = 'Hice ventas sin emitir boleta' + (periodo ? ' ' + periodo : '') +
                (cant ? ': ' + (cant === 1 ? '1 venta' : 'unas ' + miles(cant) + ' ventas') : '') +
                (monto ? ', por un total aproximado de $' + miles(monto) : '') +
                (medios.length ? ', pagadas por ' + listaY(medios) : '') + '.';
            partes.push(hecho + ' Quiero regularizarlas.');
            var det = corto(d.detalle, 300);
            if (det) partes.push(det);
            partes.push('Consulto:\n1) ¿Qué documento debo emitir ahora por esas ventas y con qué fecha?\n2) ¿Cómo las declaro en el F29 de cada uno de esos meses?\n3) ¿Debo hacer algún otro trámite o pago?');
        } else if (caso === 'regimen') {
            if (ctx) partes.push(ctx);
            var otros = corto(d.otrosIngresos, 200);
            if (otros) partes.push('Además tengo estos ingresos: ' + otros.replace(/\.$/, '') + '.');
            var det2 = corto(d.detalle, 300);
            if (det2) partes.push(det2);
            partes.push('Consulto:\n1) ¿En qué régimen tributario quedé registrado?\n2) Con estos antecedentes, ¿qué diferencias tienen para mí el Régimen Pro Pyme General y el Pro Pyme Transparente?\n3) Si quiero cambiarme, ¿cómo y en qué plazo lo hago?');
        } else if (caso === 'libre') {
            return '';
        } else {
            return '';
        }
        return partes.join('\n\n');
    }

    // ---------- Diagnóstico con la situación tributaria de Mi SII (fase 4) ----------
    // Recibe lo que devuelve el Gateway (GET /accounting/{id}/situacion) y propone pasos para marcar. Solo propone lo
    // que el dato demuestra; la persona confirma cada uno. Nada se marca solo.
    var CODIGOS_BOLETA_FACTURA = { '39': 'boleta electrónica', '41': 'boleta exenta electrónica', '33': 'factura electrónica', '34': 'factura exenta electrónica' };
    function isoValida(f) { return typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : ''; }
    function dmyDe(iso) { var a = iso.split('-'); return a[2] + '-' + a[1] + '-' + a[0]; }
    function minuscula(s) { s = String(s || '').trim().toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); }

    /**
     * diagnostico(situacion, ruta) → { propuestas: [{ paso, fecha, prueba }], respuestas: { tipo?, inicio?, factura? }, dia20: bool|null }
     * Las propuestas omiten los pasos ya marcados. «fecha» es la del SII cuando existe; si no, ''.
     */
    function diagnostico(situacion, ruta) {
        var s = situacion && typeof situacion === 'object' ? situacion : null;
        var out = { propuestas: [], respuestas: {}, dia20: null };
        if (!s) return out;
        var n = normalizar(ruta);
        var lista = function (k) { return Array.isArray(s[k]) ? s[k].filter(function (x) { return x && typeof x === 'object'; }) : []; };
        function proponer(paso, fecha, prueba) { if (!n.pasos[paso]) out.propuestas.push({ paso: paso, fecha: isoValida(fecha), prueba: prueba }); }

        // Acceso: el Gateway entró a Mi SII con la clave guardada; el atributo NOTI dice que recibe notificaciones por correo
        var noti = lista('atributos').filter(function (a) { return a.codigo === 'NOTI' && !a.fechaTermino; })[0];
        if (noti) proponer('acceso', noti.fechaInicio, 'El SII te notifica por correo electrónico' + (isoValida(noti.fechaInicio) ? ' desde el ' + dmyDe(noti.fechaInicio) : '') + '.');

        // Inicio de actividades: una actividad de primera categoría (las de honorarios son de segunda)
        var primera = lista('actividades').filter(function (a) { return a.categoria === 1 && isoValida(a.fechaInicio); })
            .sort(function (a, b) { return a.fechaInicio < b.fechaInicio ? -1 : 1; });
        var segunda = lista('actividades').some(function (a) { return a.categoria === 2; });
        if (primera.length) {
            proponer('inicio', primera[0].fechaInicio, 'El SII muestra la actividad «' + minuscula(primera[0].descripcion) + '» desde el ' + dmyDe(primera[0].fechaInicio) + '.');
            out.respuestas.inicio = 'si';
        } else if (segunda) {
            out.respuestas.inicio = 'honorarios';
        }

        // Domicilio registrado
        var dom = lista('domicilios').filter(function (d) { return /^DOMICILIO/i.test(String(d.tipo || '')); })[0];
        if (dom) proponer('domicilio', '', 'El SII tiene registrado tu domicilio' + (dom.propiedad ? ' (' + String(dom.propiedad).toLowerCase() + ')' : '') + '.');

        // Régimen: solo si el SII muestra un régimen vigente
        var reg = s.regimen && typeof s.regimen === 'object' ? s.regimen : null;
        if (reg && reg.codigo) proponer('regimen', reg.fechaInicio, 'El SII muestra «' + minuscula(reg.descripcion || reg.codigo) + '»' + (isoValida(reg.fechaInicio) ? ' desde el ' + dmyDe(reg.fechaInicio) : '') + '.');

        // Documentos autorizados: boleta o factura electrónica
        var docs = lista('documentos').filter(function (d) { return CODIGOS_BOLETA_FACTURA[String(d.codigo)]; })
            .sort(function (a, b) { return (a.fechaAutorizacion || '9') < (b.fechaAutorizacion || '9') ? -1 : 1; });
        if (docs.length) {
            var nombres = [];
            docs.forEach(function (d) { var nm = CODIGOS_BOLETA_FACTURA[String(d.codigo)]; if (nombres.indexOf(nm) < 0) nombres.push(nm); });
            proponer('documento', docs[0].fechaAutorizacion, 'El SII te autorizó ' + (nombres.length > 1 ? nombres.slice(0, -1).join(', ') + ' y ' + nombres[nombres.length - 1] : nombres[0]) + (isoValida(docs[0].fechaAutorizacion) ? ' el ' + dmyDe(docs[0].fechaAutorizacion) : '') + '.');
        }
        if (Array.isArray(s.documentos)) out.respuestas.factura = lista('documentos').some(function (d) { return d.codigo === '33' || d.codigo === '34'; }) ? 'si' : 'no';

        if (typeof s.esPersona === 'boolean') out.respuestas.tipo = s.esPersona ? 'natural' : 'empresa';
        if (typeof s.autorizadoDia20 === 'boolean') out.dia20 = s.autorizadoDia20;
        return out;
    }

    var api = { REVISADO: REVISADO, diagnostico: diagnostico, PREGUNTAS: PREGUNTAS, PASOS: PASOS, IDS: IDS, DIAS_INSISTIR: DIAS_INSISTIR, normalizar: normalizar, estados: estados, resumen: resumen, respondida: respondida, plazoF29: plazoF29, sugerirInsistir: sugerirInsistir, consultasPorInsistir: consultasPorInsistir, eventosMes: eventosMes, LIMITE_CONSULTA: LIMITE_CONSULTA, CASOS_CONSULTA: CASOS_CONSULTA, MEDIOS: MEDIOS, largoConsulta: largoConsulta, borradorConsulta: borradorConsulta, mesIso: mesIso };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.CLRutaSii = api;
})(typeof window !== 'undefined' ? window : this);
