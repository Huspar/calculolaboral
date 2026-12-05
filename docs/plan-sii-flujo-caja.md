# Plan: ventas y compras del SII en el flujo de caja del Asistente Pyme

Estado: fase 1 hecha en la rama `claude/sii-rcv-asistente` (4-dic-2026), sin publicar. Se tomaron las recomendaciones de «Decisiones del dueño»: el botón y la lectura del RCV van con el Pase Pyme (piloto incluido), con control en el servidor (`sii-datos?tipo=rcv` y `sii-sync` con jobs RCV_* o FULL_SYNC dan 403 `sin_pase`); las compras pendientes de acuse solo se cuentan; las notas de crédito se informan en el mensaje (no se enlazan aún a su factura, porque el espejo no trae a qué factura apuntan). Fase 1 publicada en main el 4-dic-2026 (`18fee7e`). Fase 2 publicada en main el 5-dic-2026 (`5af51ed`). Fase 3 hecha en la rama `claude/sii-acuses` (5-dic-2026), sin publicar.

## Qué se quiere

Que el Asistente (`/app`) traiga desde el SII las facturas de venta y de compra del mes, sin que el usuario baje ni suba archivos, y que el Flujo de caja muestre un resumen del negocio: cuánto vendió, cuánto compró, el IVA que se viene y quién le debe.

## Lo que ya existe (revisado en el código)

| Pieza | Dónde | Qué hace hoy |
|---|---|---|
| Importación manual del RCV | `js/pyme_finanzas.js`, `importarRcvACobranzas` e `importarRcvAPagos` | Lee el CSV del RCV que el usuario baja de sii.cl y crea cuentas por cobrar y por pagar (`origen: 'RCV SII'`). Salta boletas (39/41), notas de crédito y débito (60/61) y totales ≤ 0. |
| Lector del RCV | `js/contadores_f29.js`, `parsearRcv(entrada, modo)` | Acepta texto CSV **o** un arreglo de filas; ya se carga en `app.html`. |
| Lectura desde el Gateway | `js/suite_v2_sii.js`, `traerRcv` | Busca la empresa por RUT, lee el espejo, encola solo los lados que faltan (`RCV_COMPRAS`, `RCV_VENTAS`), espera los jobs y vuelve a leer. Nunca da un lado por vacío si su job no terminó `COMPLETED`. Habla con rutas `/api/v1/...` del proxy de la Suite. |
| Normalizador del Gateway | `js/contadores_sii.js`, `normalizarRcvDesdeGateway` y `normalizarPendientesDesdeGateway` | Pasa los documentos del Gateway al formato de `parsearRcv`. Deja fuera los PENDIENTE (sin acuse), RECLAMADO y NO_INCLUIR, y cuenta cuántos hay. **No se carga en `app.html`.** |
| Rutas del servidor | `api/_pyme/rutas.js`: `sii-empresas`, `sii-estado`, `sii-sync`, `sii-datos?tipo=rcv` | Ya existen, con sesión del Asistente y la cuenta de la sesión como `x-account-id`. `obtenerRcv` ya pide `amountFormat=number` y puede traer todas las páginas (`all`, hasta 2.000 por página). |
| Clave del SII | `js/pyme_ruta_sii.js` (Primeros pasos) | Registra la empresa en el Gateway (`syncEnabled: false`) y guarda la clave. Hoy solo lee la situación tributaria y **solo con un clic**. |
| Simulador local | `tools/dev_pyme.js` | Ya simula empresas, jobs de sync y el espejo RCV (ventas y compras), así que todo se puede probar sin SII real. |
| Guardado de finanzas | tabla `finanzas` (Neon) | Una fila cifrada por mes, máximo 512 KB por mes y 121 filas por empresa. |

Conclusión: **no hace falta una función nueva en Vercel ni tocar el Gateway**. `validarFinanzas` solo revisa la forma de los campos que conoce y el tamaño, así que la marca de la última lectura y los totales del mes caben en las filas de finanzas sin cambiar el servidor. El trabajo es del navegador más el texto de privacidad (y, si el dueño lo decide, un control del Pase en las rutas `sii-*`).

## Fase 1: botón «Traer del SII» en Cobranzas y Pagos

### Qué ve el usuario
- En Cobranzas y en Cuentas por pagar, junto a «Importar RCV», un botón **«Traer del SII»**.
- Si la empresa no tiene la clave guardada, el botón lleva a Primeros pasos («Revisar con el SII») en vez de fallar.
- Mientras corre: «Pidiendo ventas y compras al SII…» (puede tardar hasta ~90 s).
- Al terminar: «Agregamos 12 facturas de venta y 8 de compra de noviembre. 3 ya estaban.» Si quedó parcial: «El SII no terminó de responder las compras; inténtalo en unos minutos». Nunca «0 facturas» si no se confirmó.

### Cómo se hace
1. **Adaptador.** `traerRcv` espera `call(método, '/api/v1/...')`. Se agrega en `pyme_finanzas.js` (o en un módulo chico `js/pyme_sii_rcv.js`) un `call` que traduce esas rutas a las del Asistente:
   - `GET /companies?rut=` → `sii-empresas?rut=`
   - `GET /companies/{id}/status` → `sii-estado?companyId=`
   - `POST /accounting/{id}/sync` → `POST sii-sync?companyId=` con `{ period, jobType }`
   - `GET /accounting/{id}/sync/{job}` → `sii-sync?companyId=&jobId=`
   - `GET /accounting/{id}/rcv?...` → `sii-datos?tipo=rcv&companyId=&period=&all=1`
   El adaptador también **traduce las respuestas**: las rutas del Asistente devuelven `{ ok, items }`, `{ ok, status }`, `{ ok, job }` y `{ ok, rcv }`, y `traerRcv` espera `{ ok, status, data }` con `data.items`, `data.hasCredentials`, `data.jobId` y `status === 404` cuando la empresa no está. Cada traducción lleva su prueba.
   Se cargan `suite_v2_sii.js` y `contadores_sii.js` en `app.html` en vez de copiar la lógica: ambos solo definen funciones y las exponen (`CLSuiteSii`, `CLSii`); no hacen nada al cargar.
   **El botón fuerza la lectura** (`forzarSync: true`). Sin eso, `traerRcv` devuelve el espejo apenas tiene ventas y compras, y el día 20 se verían las facturas del día 5. Para no entrar al SII a cada clic: como máximo una lectura forzada cada 10 minutos por empresa y mes (el botón muestra «Actualizado hace 4 min»).
2. **Una sola llave para no duplicar**, igual para CSV y Gateway: `tipoDte + folio + RUT normalizado` (solo dígitos y DV, sin puntos ni guion). Hoy el CSV usa `rut::folio` con RUT formateado y el `id` es `cxp-rcv-<tipo>-<folio>` sin RUT: dos proveedores con el mismo folio chocan. Se corrige en el mismo cambio y el id pasa a `cxc-rcv-<tipo>-<rut>-<folio>`; los ya guardados se reconocen por la llave, no por el id. Las facturas ingresadas a mano o creadas desde la cartola no siempre tienen `tipoDte` (o tienen 33/34 supuesto): para ellas se compara solo `folio + RUT`, y si coinciden con una del SII se considera la misma (se completa el `tipoDte`, nada más).
3. **La fusión solo agrega.** Un documento que ya está no se toca: se conservan `pagada`, `fechaPago`, teléfono, datos bancarios del proveedor, proyecto y enlaces con la cartola. Lo nuevo entra con vencimiento = emisión + 30 días (como hoy).
4. **Empresa y mes fijos.** Al empezar se anotan `empresaId` y `periodo`. Si al volver el usuario cambió de empresa o de mes, el resultado se escribe en la empresa y mes de origen (mismo cuidado que con el guardado pendiente de finanzas), o se descarta con aviso si eso no es posible. No se escribe en «el mes que esté abierto ahora».
5. **Nunca un 0 falso.** Solo con estado `ok` o `sin_movimiento` se actualiza `puenteLocal.f29Resumen.ivaDebito` / `ivaCredito`. Con `parcial`, `enCurso` o error no se toca el IVA y no se muestran montos en cero.
6. **Documentos que no entran:**
   - **Boletas (39/41):** no se cobran una a una; en fase 1 no van a Cobranzas (igual que hoy). Su total sí suma en el resumen de la fase 2.
   - **Notas de crédito (61):** hoy se saltan, así que una factura anulada queda «por cobrar». Propuesta: si la nota de crédito referencia una factura que está en la lista, mostrar un aviso en esa factura («Tiene nota de crédito por $X»), sin marcarla pagada ni borrarla. Si no se puede saber a qué factura apunta, solo se descuenta en el resumen.
   - **Compras PENDIENTE de acuse:** no entran a Cuentas por pagar (el normalizador ya las deja fuera) hasta que estén en REGISTRO. Se informa cuántas hay. Ver fase 3.
   - **RECLAMADO / NO_INCLUIR:** no entran; se informa el número.
7. **Meses cerrados:** si el mes está cerrado, el botón no aparece (ya existe `puedeCambiar`).
8. **Tope de tamaño:** un mes guarda hasta 512 KB en total, con cartola y todo. Una fila que lo pasa recibe 400 y deja trabado el guardado de ese mes. Por eso, antes de encolar se mide el mes con lo nuevo agregado y se deja un margen (máximo ~400 KB): si no cabe, se agregan las facturas más recientes hasta llegar al margen y se avisa cuántas quedaron fuera. El resumen usa los totales completos, que no ocupan espacio.

### Quién puede usarlo

| Rol | Editar finanzas (`ficha_editar`) | Pedir sync al SII (`liquidar`) | En la práctica |
|---|---|---|---|
| titular, admin, contador | sí | sí | Botón completo. |
| asistente | sí | no | Solo lee lo que ya está en el espejo del Gateway (sin entrar al SII). Si falta, «Pídele a quien administra la cuenta que actualice desde el SII». |
| lectura | no | no | No ve el botón. |

La cuenta del Gateway es la de la sesión (`s.cuentaId`). Por lo visto en `auth.js` es la cuenta dueña y el miembro va aparte (`personaId`), así que el equipo vería la misma empresa en el Gateway. **Por confirmar** con un miembro invitado y con un contador de estudio antes de publicar.

### Privacidad (mismo commit, obligatorio)
`privacidad.html` (fila del Asistente, línea ~1360) hoy dice que con la clave solo leemos Mi SII. Hay que agregar, con exactitud:
- Si usas «Traer del SII», leemos tu Registro de Compras y Ventas del mes: tipo y número de documento, fecha, RUT y razón social de clientes y proveedores, y montos.
- **El servidor de conexión con el SII guarda una copia del registro completo de los meses leídos** (no solo lo que se agrega). En tu cuenta del Asistente quedan, cifradas, las facturas que se agregan a Cobranzas y Pagos y los totales del mes.
- Cada lectura entra al SII con tu clave.
- Plazos de borrado: al eliminar la cuenta se borran las empresas del servidor de conexión con su registro (`sii_gateway.js` lo hace al cerrar la cuenta). **Borrar solo la clave no borra el registro ya leído**: hay que decirlo, o hacer que «Borrar mi clave del SII» también borre la empresa del Gateway (cambio aparte; decisión del dueño).

### Pruebas
- `tools/test_pyme_sii_rcv.js` (nuevo): adaptador de rutas; llave de duplicados (mismo folio, dos RUT; RUT con y sin puntos); la fusión no pisa `pagada`; `parcial` no escribe IVA; empresa/mes fijos.
- Recorrido con `node tools/dev_pyme.js` (ya simula el RCV): traer, volver a traer (0 nuevas), cambiar de mes a mitad de la lectura, rol asistente.

## Fase 2: lectura automática y resumen del negocio

### Lectura automática (decisión del dueño)
Primeros pasos promete que al SII se entra **solo con un clic**. Leer solo al entrar cambia esa promesa, así que va como **opción que el usuario activa**: «Actualizar ventas y compras del SII al entrar (como máximo cada 6 horas)». No se activa sola para quienes ya guardaron su clave.

Con la opción activa:
- Solo el mes que se declara (el anterior) y el actual.
- **Mes anterior:** se fuerza el sync como máximo una vez cada 24 h (las compras siguen llegando mientras los proveedores emiten; leer solo el espejo dejaba compras viejas).
- **Mes actual:** el mes sigue creciendo, así que si la última lectura tiene más de 6 h se fuerza el sync (`forzarSync`).
- Se intenta una vez por mes y por carga de página (`autoIntentado`); sin clave, sin Pase o con el mes cerrado no se intenta. La lectura automática no abre diálogos: los mensajes quedan en la tarjeta.
- La opción vive en la fila `base` de finanzas (`siiAuto`), así que vale para todos los computadores de la cuenta. Las reglas están en `tocaLecturaAuto` (`js/pyme_sii_rcv.js`).
- La hora de la última lectura se guarda en la fila del mes en finanzas (en la cuenta, no en localStorage), para que dos computadores no dupliquen ingresos al SII. El espejo del RCV no trae una fecha de sincronización (el estado de la empresa sí trae `lastSyncAt`, pero es de cualquier job), por eso se guarda la propia.

### Tarjeta «Resumen del negocio» en Flujo de caja
| Dato | De dónde | Nota |
|---|---|---|
| Ventas del mes (facturas + boletas) y variación vs. mes anterior | RCV ventas | Boletas como total del día. Menos notas de crédito. |
| Compras del mes | RCV compras en REGISTRO | Aclarar «según lo que tus proveedores ya emitieron». |
| IVA estimado del mes (débito − crédito) | mismos totales | Rotulado «estimado»; el F29 lo confirma el contador. |
| Por cobrar / vencido | Cobranzas | Ya existe. |
| Principales 5 clientes y 5 proveedores del mes | RCV | Por monto. |
| «Vendiste» vs. «te pagaron» | RCV vs. cartola/conciliación | Separados siempre: lo facturado no es plata en el banco. |

Si un lado quedó sin confirmar, la tarjeta dice «Sin datos de compras todavía» en vez de mostrar $0.

En la fila de cada mes leído se guardan solo los **totales** (ventas, compras, IVA, notas de crédito, boletas, fecha de lectura) y los 5 principales clientes y proveedores (`siiRcv.resumen`), no el RCV completo.

## Fase 3 (opcional): compras por aceptar en el SII

Las facturas de proveedores en estado PENDIENTE tienen 8 días para aceptarse o reclamarse. Se mostraría en Cuentas por pagar: «3 facturas por revisar en el SII (vence el 12-dic)», con enlace a sii.cl. Igual que en la Suite (AGENTS.md 2.2): **nunca se marcan como aceptadas en el Asistente sin enviarlo de verdad** (`POST /rcv/acuse`). En esta fase solo se avisa; el acuse desde el Asistente sería otro plan.

Cómo quedó: cada lectura con las compras confirmadas guarda en la fila del mes `siiRcv.porAceptar` (tipo, folio, RUT, razón social, total y fecha de recepción; máximo 100) y `siiRcv.porAceptarLeido`. Cuentas por pagar junta las listas del mes que se mira y del anterior, sin repetidos, y el pie dice en qué mes usar «Traer del SII» para actualizar (`estadoPorAceptar` en `js/pyme_sii_rcv.js`), y muestra cuántas siguen en plazo, cuál vence primero y la lista, con enlace al Registro de Compras y Ventas en sii.cl. El plazo se recalcula cada día desde la fecha de recepción (el día 8 todavía se puede reclamar); las que pasaron el plazo no se muestran (no se sabe si se reclamaron en sii.cl después de la lectura). Solo cuentan los documentos con `operacion` COMPRA, `estadoContab` PENDIENTE y tipo factura (33, 34, 43, 46), todo explícito. «Para revisar hoy» en Flujo de caja muestra el mismo aviso. La lista es de la última lectura: el texto lo dice y pide «Traer del SII» si ya se aceptaron o reclamaron.

## Decisiones del dueño

1. **Lectura automática:** opción que el usuario activa (recomendado) o activada para todos los que guardaron su clave.
2. **Pase Pyme:** recomiendo que «Traer del SII» y el resumen vayan con el Pase (y en el piloto), y que la importación manual del CSV siga gratis. Es lo más valioso para cobrar. Ocultar el botón en el navegador no basta: el control real va en el servidor (`sii-sync` con `jobType` RCV_* y `sii-datos?tipo=rcv` responden 403 sin pase vigente). Primeros pasos usa `sii-sync` para la situación tributaria, que sigue gratis, por eso el control va por tipo de job. `js/contadores_sii.js` trae un cliente de estas rutas (`crearClienteApi`), pero hoy ninguna página lo usa (revisado en `js/` y en los `.html`, 4-dic-2026): la Suite lee el RCV por `api/studio-proxy.js`, así que el control no la afecta.
5. **Borrar la clave:** decir en privacidad que el registro leído queda hasta eliminar la cuenta, o que «Borrar mi clave del SII» borre también la empresa en el Gateway.
3. **Compras pendientes de acuse en Pagos:** recomiendo solo el aviso (fase 3), sin agregarlas a Pagos hasta que estén en REGISTRO.
4. **Notas de crédito:** aviso en la factura (recomendado) o descontar automáticamente el monto por cobrar.

## Orden de trabajo y tamaño

1. Fase 1: adaptador, llave de duplicados (incluye arreglar la del CSV), fusión, botón, roles, privacidad, pruebas. Un PR.
2. Fase 2: opción de lectura automática, marca en la fila `base`, tarjeta de resumen. Otro PR.
3. Fase 3: aviso de acuses. PR chico.

Cada fase se prueba con `tools/dev_pyme.js` y se publica solo con «Sí, súbelo». Antes de publicar la fase 1, el VPS del Gateway debe estar respondiendo jobs RCV (ver revisión del 2-dic).
