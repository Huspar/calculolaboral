# Plan: «Primeros pasos con el SII», ruta guiada en el Asistente Pyme

Borrador del 3-dic-2026, propuesto por Claude a pedido del dueño. Sale de los trámites reales que hizo el dueño ese día como persona natural que vende por internet:
- ampliación de giro;
- cambio de casa matriz con el contrato de la oficina;
- inscripción en la boleta electrónica;
- consultas al SII por las ventas sin boleta y por la boleta con sistema propio;
- descubrir que el F29 vencía antes de lo que se creía.

Nada de esto está construido.

---

## 1. Para quién y para qué

- **Quién:** la persona que parte o que ya vende sin haber ordenado su situación en el SII. Sin contador, sin formación tributaria, y con miedo a equivocarse en un trámite que no se puede deshacer.
- **Qué resuelve:** saber qué falta, en qué orden, por qué y cómo hacerlo, con el enlace a la pantalla exacta del SII. No hace los trámites: guía.
- **Éxito:** al terminar la ruta, la persona:
  - tiene el giro correcto para lo que vende;
  - sabe qué documento debe entregar por cada venta y lo entrega;
  - conoce su plazo del F29 y lo tiene en el calendario;
  - tiene guardados los comprobantes de cada trámite.

## 2. Dónde vive

- **Asistente Pyme (`/app`)**, sección nueva **«Primeros pasos SII»** en el menú, junto a Calendario.
- **En Inicio**, mientras la ruta no esté completa, aparece una franja: «Te faltan 3 pasos con el SII · Siguiente: inscribirte en boleta electrónica». Se puede ocultar.
- **Suite Contadores (después, fase 4):** el mismo contenido como lista de «cliente nuevo» por empresa, para que el contador sepa qué le falta a cada cliente.
- **Idea aparte, no incluida:** una versión pública y estática de la guía en calculolaboral.cl, para SEO, que lleve al Asistente. Si se hace, tiene que cumplir la regla 1 de `AGENTS.md` (encabezado, franja y pie del sitio).

## 3. Cómo funciona

### 3.1 Seis preguntas al entrar (se pueden cambiar después)

*Construido (fase 1): las cinco de abajo más «¿Tienes factura electrónica autorizada?», que decide el plazo del F29.*
1. ¿Eres persona natural o tienes una empresa (SpA, EIRL, Ltda.)?
2. ¿Ya hiciste inicio de actividades en el SII? (sí / no / no sé)
3. ¿Qué vendes? (productos / servicios / ambos)
4. ¿Dónde vendes? (por internet / en un local / a domicilio o en terreno)
5. ¿Ya vendiste algo sin entregar boleta o factura? (sí / no)

Además, la pregunta de si tiene trabajadores lleva a la parte laboral que ya existe: contratos y cotizaciones.

Con las respuestas, cada paso queda como **pendiente**, **no aplica** o **hecho**.

### 3.2 Cada paso tiene siempre las mismas partes
- **Qué es**, en una o dos frases simples.
- **Por qué**, con la norma o la instrucción del SII que lo exige (con enlace) y la fecha en que se revisó.
- **Qué necesitas antes de empezar.** Por ejemplo: clave tributaria, contrato de arriendo en PDF, código de actividad.
- **Cómo se hace:** pasos numerados con el enlace a la pantalla exacta del SII y lo que hay que elegir en cada una.
- **Ojo**, con las trampas que vimos de verdad:
  - «el botón Modificar solo cambia el tipo; para cambiar la dirección hay que agregar la nueva y eliminar la antigua»;
  - «algunas pantallas piden confirmar en una ventana: hazlo en tu navegador»;
  - «el formulario de consultas admite 1.500 caracteres».
- **Cuánto demora** y si se puede deshacer.
- **Marcar como hecho**, con fecha y una nota opcional (por ejemplo, «trámite 5084»). También se puede adjuntar el comprobante en Documentos.

### 3.3 La ruta (persona natural que vende; la de empresa cambia los pasos 2 y 3)

| # | Paso | Cuándo aparece | Fuente para citar | Estado de la fuente |
|---|---|---|---|---|
| 1 | Clave tributaria y datos de contacto al día en Mi SII | Siempre | Ayuda del SII | Por verificar |
| 2 | Inicio de actividades, o **ampliación de giro** si ya tienes uno de honorarios (2ª categoría). Elegir el código de actividad (por ejemplo, 479100 «venta al por menor por internet»), primera categoría y afecto a IVA | No hizo inicio, o vende con giro de honorarios | Art. 68 del Código Tributario, plazo de aviso | Por verificar en BCN (hoy se citó de memoria) |
| 3 | **Domicilio (casa matriz):** cuál declarar, qué documento adjuntar (contrato de arriendo o de oficina virtual) y cómo cambiarlo | Siempre | Formulario de modificación del SII | Visto en el trámite real del 3-dic |
| 4 | **Régimen tributario** (Pro Pyme General, Pro Pyme Transparente…): dónde verlo y por qué importa (PPM) | Siempre | Art. 14 de la Ley de la Renta | Por verificar. En el caso real, Mi SII no muestra régimen |
| 5 | **Documento por cada venta:** boleta electrónica (sistema gratuito del SII) y factura si le vendes a empresas. Inscripción paso a paso | Siempre que venda | Res. Ex. SII N° 74/2020; Ley 21.210 | Res. 74 visible en sii.cl; Ley 21.210 por verificar |
| 6 | **Cómo emitir la boleta de cada venta:** en eboleta.sii.cl o en la app del SII, el mismo día. Qué pasa con los pagos con tarjeta o Flow (comprobante de pago electrónico, tipo 48) | Vende | Formato Boletas v4.2 (2025); RCV tipo 48 | Formato leído el 3-dic; tipo 48 por verificar |
| 7 | **Si ya vendiste sin boleta:** no inventar un procedimiento. Se explica la opción de preguntar al SII y se arma el borrador de la consulta (idea 5). Se registra el código de seguimiento | Respondió «sí» a la pregunta 5 | Ninguna fija: depende de la respuesta del SII | Caso real: consulta 4109833 |
| 8 | **F29 mensual:** qué es, que se declara aunque no haya ventas («sin movimiento») y **cuál es tu plazo** | Primera categoría | FAQ SII 001.130.1060.011 | **Verificado el 3-dic-2026** (ver 3.4) |
| 9 | **Calendario:** F29, Renta en abril, vencimiento del certificado digital, renovaciones de contratos (como la oficina) y fechas para insistir en las consultas al SII | Siempre | Calendario tributario del SII | Por verificar cada año |
| 10 | **Respaldos:** guardar boletas, comprobantes de trámites y contratos. Plazo de conservación | Siempre | Formato Boletas v4.2: «seis años» | Leído el 3-dic |

### 3.4 El ejemplo que muestra por qué hace falta esta ruta
Según la FAQ oficial del SII (001.130.1060.011, actualizada el 17-06-2025):
- **Plazo general:** el F29 vence **el día 12** del mes siguiente.
- **Día 20:** solo si se declara y paga en sii.cl **y** se es de primera categoría «Facturador Electrónico», o de segunda categoría con boletas de honorarios electrónicas.
- **Sin movimiento o sin pago:** hasta el día 28.

En el caso real, el dueño creía que tenía hasta el 20, pero solo tiene autorizadas boletas, no facturas. La ruta tiene que hacer esta pregunta y mostrar el plazo que corresponde. Cuando no esté claro, debe recomendar el plazo más temprano.

## 4. Datos y servidor

- **Dónde se guarda:** se guarda como un objeto más dentro de los datos cifrados de la empresa, igual que `datosLey21719`, en `api/_pyme/datos.js`. No necesita tabla nueva ni función nueva en Vercel (siguen 12/12). La ruta va dentro de `api/pyme/[ruta].js`.
  ```
  rutaSii: {
    respuestas: { tipo, inicio, vende, canal, factura, ventasSinBoleta },
    pasos: { [idPaso]: { fecha, nota } },   // solo los hechos; pendiente o no aplica se calcula
    ocultaEnInicio: false
    consultas: [ { id, codigo, tema, fecha, insistirEl, respondida } ]   // fase 2, máximo 20
  }
  ```
- **API:** `GET` con el estado y `PUT /api/pyme/ruta-sii` para guardar. Se valida en `api/_pyme/validar.js` y se registra la actividad (`ruta_sii_actualizada`).
- **Contenido de los pasos:** archivo `js/ruta_sii_pasos.js` con textos, enlaces, fuentes y la fecha de revisión de cada fuente. Así se puede revisar y corregir sin tocar la lógica.
- **Modo de ejemplo:** la ruta se puede recorrer sin cuenta, con el ejemplo que ya tiene el Asistente.
- **Pruebas:** `node tools/test_ruta_sii.js`, que cubre:
  - la validación;
  - qué pasos aparecen según cada combinación de respuestas;
  - el cálculo del plazo del F29 (día 12, 20 o 28, con el corrimiento por fin de semana y feriados).

## 5. Textos y límites legales

- **Encabezado de la sección:** «Guía basada en las instrucciones públicas del SII. No reemplaza la asesoría de un profesional ni garantiza el resultado de un trámite.»
- **Ley 19.496 y `AGENTS.md` 2.1:** nada de «evita multas», «cumplimiento total» ni «oficial» para lo nuestro. Sí: «te guía paso a paso», «según el SII».
- **Lo que hace el usuario:** los trámites se hacen en sii.cl, en el navegador del usuario. Desde la fase 4 la ruta puede pedir la clave tributaria, solo si la persona elige «Revisar con el SII» (decisión del dueño, 3-dic-2026); Claude nunca la escribe.
- **Fuentes:** cada fuente se revisa antes de publicar y lleva su fecha de revisión. Las que no se puedan confirmar no se citan.
- **Revisión cada 6 meses:** plazos, enlaces del SII y cambios de normas. El SII cambia direcciones a menudo; hoy varias daban 404.

## 6. Diseño

- **Marco:** se sigue el contrato de `.impeccable/surfaces/app-html.md`: marco propio de `/app`, Geist, verde bosque para lo activo y ámbar para lo pendiente, sin tarjetas decorativas.
- **Lista:** vertical con número, estado y título. Al abrir un paso se ve el detalle en el mismo lugar, no en una ventana aparte.
- **Avance arriba:** «4 de 9 pasos». La fecha del próximo plazo se escribe en Geist Mono.
- **Celular:** misma lista, ancho completo. Se verifica en 1280 y 390 px.

## 7. Fases

| Fase | Contenido | Duración estimada |
|---|---|---|
| 0. Contenido | Redactar los 10 pasos y verificar cada fuente en BCN y sii.cl, sin citar nada de memoria. El dueño revisa los textos | 1-2 días |
| 1. Ruta | Preguntas, lista, detalle, marcar hecho, guardar en la cuenta, franja en Inicio, modo de ejemplo, pruebas | 2-3 días |
| 2. Calendario y consultas | Plazo del F29 según el caso en el Calendario; registro de consultas al SII con fecha para insistir; aviso por correo (ya existe `avisosCorreo`) | Construida el 3-dic-2026 (ver abajo) |
| 3. Borrador de consulta | Arma el texto de la consulta al SII según el caso, dentro de los 1.500 caracteres, para copiar y pegar | Construida el 3-dic-2026 (ver abajo) |
| 4. Diagnóstico y Suite | Proponer qué pasos marcar leyendo el SII con el Gateway (giro, documentos autorizados), solo con permiso del usuario. La misma lista por cliente en la Suite | /app construido el 3-dic-2026 (ver abajo); la Suite, pendiente |

### Fase 2, cómo quedó (3-dic-2026)
- **Calendario:** con la pregunta de factura respondida, muestra el F29 del mes anterior (pago en línea) y el día 28 sin movimiento. Con la ruta completa de respuestas, el 1 de enero y el 30 de abril (ventana para cambiar de régimen). Además, el día para insistir en cada consulta sin respuesta. Sale de `CLRutaSii.eventosMes`.
- **Consultas al SII:** panel al final de Primeros pasos con el código de seguimiento, el tema, la fecha de envío y la fecha para insistir (se sugieren 14 días; es un recordatorio propio, no un plazo legal). Se marcan como respondidas o se eliminan con confirmación. Nunca se guarda el texto de la consulta.
- **Pendientes y correo:** `js/pyme_pendientes.js` agrega el F29 desde 7 días antes (aviso a 3 días, urgente el día) y las consultas por insistir (aviso). Los avisos por correo de `api/_pyme/avisos.js` usan esa misma lista, así que llegan solos a quien los activó en «Mi cuenta», sin repetir el mismo aviso antes de 7 días.
- **Pruebas:** `node tools/test_ruta_sii.js` (21).

### Fase 3, cómo quedó (3-dic-2026)
- **Generador:** `CLRutaSii.borradorConsulta(caso, datos, ruta)` en `js/ruta_sii_pasos.js`, con tres casos (`CASOS_CONSULTA`): ventas sin boleta (paso 7), régimen (paso 4) y libre. Los textos están en `docs/ruta-sii-contenido.md`, sección «Borrador de consulta».
- **Pantalla:** bloque en «Tus consultas al SII» y botón en los pasos 4 y 7. Texto editable, contador (`largoConsulta`, salto de línea = 2), «Copiar texto» bloqueado sobre 1.500, «Volver a armarlo con los datos» y «Ya la envié: anotar el código», que lleva al registro con el tema puesto.
- **Privacidad:** el borrador vive solo en memoria (`bor` en `js/pyme_ruta_sii.js`); no va al servidor, al almacenamiento del navegador ni a la analítica. Lo escrito en el registro de consultas también sobrevive a los redibujos.
- **Pruebas:** `node tools/test_ruta_sii.js` (26): límite con entradas mínimas y máximas, sin `undefined` ni datos vacíos, solo lo afirmado, palabras prohibidas en los borradores y en la pantalla.

### Fase 4, cómo quedó en /app (3-dic-2026)
- **Decisión del dueño:** pedir la clave en /app («También pedir la clave en /app»). Cambia la promesa anterior «nunca te pide tu clave tributaria»: ahora la clave es opcional y solo se pide en «Revisar con el SII».
- **Gateway (repo sii-gateway, rama `situacion-tributaria`):** job `SITUACION_TRIBUTARIA` que lee Mi SII (`CViewCarta.cgi` opc=112 y opc=22) y guarda solo lo útil en `sii_situacion_tributaria`; `GET /api/v1/accounting/:id/situacion`. No entra en `FULL_SYNC` ni en el barrido nocturno. Detalle en `docs/situacion-tributaria-mi-sii.md` de ese repo.
- **CalculoLaboral:** `GET /api/pyme/sii-datos?tipo=situacion`; `CLRutaSii.diagnostico(situacion, ruta)` propone pasos (acceso, inicio, domicilio, régimen, documento) y respuestas (tipo, inicio, factura) solo con lo que el dato demuestra.
- **Pantalla:** bloque «Revisar con el SII» (`#rs-sii`, fuera de `#rs-cuerpo` para que los guardados no borren la clave a medio escribir). Registra el RUT de la empresa en el Gateway con `syncEnabled: false` (sin barrido nocturno) o reutiliza el que ya tenga la cuenta, guarda la clave con autorización expresa, pide una lectura por clic (espera mínima de 2 minutos, nunca reintenta sola si el SII rechaza la clave) y muestra las propuestas con casillas; nada se marca sin «Marcar lo elegido». «Borrar mi clave del SII» borra la clave y la sesión en caché. En la cuenta de ejemplo no se conecta.
- **Plazo del F29:** si Mi SII dice que puede declarar hasta el día 20 (`autorizadoDeclararDia20`), la pantalla lo muestra, pero la fecha de la ruta no cambia sola (sigue la pregunta de factura). Pendiente que el dueño decida si usar el dato del SII.
- **Textos legales:** Privacidad §10 (fila nueva, MegaCloud como proveedor, borrado y respaldos de hasta 60 días) y Términos §12 (punto «Revisar con el SII»).
- **Pruebas:** `node tools/test_ruta_sii.js` (31).

## 8. Decisiones del dueño (3-dic-2026)
Aprobó las 4 propuestas:
1. **Nombre:** «Primeros pasos SII».
2. **Precio:** gratis para cualquier cuenta del Asistente, no solo con el Pase Pyme.
3. **Versión pública para SEO:** se decide después.
4. **Empresas (SpA, EIRL):** después. La primera versión es para persona natural.

El contenido de la fase 0 está en `docs/ruta-sii-contenido.md`.
