# Análisis del Asistente Pyme: qué entiende un usuario nuevo y qué hace la competencia (4-dic-2026)

Pedido del dueño: hay cuentas registrándose y el Asistente tiene que entenderse solo. Este informe revisa cómo se usa hoy `/app`, qué confunde y qué se puede tomar de la competencia. Continúa las revisiones del 13-oct (`revision-producto-asistente.md` y `plan-funciones-competencia.md`): casi todo lo que allí se proponía ya está construido. Lo que falta ahora no son funciones, sino que el producto **se explique solo**.

Cada hallazgo dice si fue **observado** (lo vi y lo medí) o **inferido** (deducción mía, sin medir).

---

## Resumen

1. **Lo urgente: el piloto gratis termina en 27 días (31-dic).** El 1-ene-2027, una cuenta sin Pase ya no puede agregar trabajadores sobre 1 activo ni tener más de 1 empresa, y los documentos salen con marca de agua. Quien tenga más de 5 trabajadores o varias empresas no tiene nada que comprar: el Pase llega a 5 y los planes de estudio están en el código, pero no se venden. Buk Starter es gratis hasta 20 trabajadores. Hay que decidir y avisar a las cuentas antes del 16-dic, que es cuando la app empieza a avisar sola.
2. **El Asistente creció más allá de su público.** El plan era cerrar el mes laboral de una pyme de 1 a 5 trabajadores. Hoy el menú tiene 17 secciones apenas se agrega el primer trabajador, entre ellas Conciliación bancaria, Cobranzas, Mi Contador y Equipo del estudio. La pantalla de entrada y el ejemplo venden más «caja y cobros» que «sueldos».
3. **El camino principal tiene dos tramos escondidos.** El editor de la primera liquidación queda 1.494 px más abajo de donde aterriza el usuario, y «Marcar emitida» no aparece donde termina el trabajo.
4. **La ayuda que hay es solo texto bajo los títulos, y a menudo en jerga.** No hay página de ayuda, glosario ni canal de contacto. Buk tiene centro de ayuda y un chat en su página. Nubox ofrece además WhatsApp y capacitación.
5. **Frente a Buk Starter (gratis) tenemos más de lo que mostramos.** Su tabla marca como no incluidos la DDJJ 1887, la semana corrida, los importadores masivos, la firma respaldada por la DT y la carga a Mi DT. El Asistente tiene el resumen para la DDJJ 1887, la semana corrida, la importación desde planilla y la hoja guía para Mi DT.
6. **Novedad de la competencia:** Talana anunció **Smart Talana** (24-nov, lanzamiento anunciado para el 1-dic), un asistente con IA que responde en lenguaje natural sobre los datos de la cuenta. Choca con la lista «lo que no se construye» y lo decide el dueño (sección 5).

---

## 1. Cómo se revisó

- **Recorrido:** cuenta nueva en el servidor local (`pyme-dev`, base en memoria): entrada, aceptación, empresa, primer trabajador, preparar, guardar y marcar emitida la liquidación. Después, Inicio, Liquidaciones, Cumplimiento y DT y Mi Contador en escritorio. En celular (390 px) solo se revisó Inicio, por captura: la medición de ancho del navegador integrado dio un valor inconsistente, así que no se afirma nada sobre desbordes. El ejemplo (`/app/ejemplo`) no se recorrió; lo que se dice de él sale de los textos de sus botones.
- **Código:** `app.html`, `js/app_pyme.js`, `api/_pyme/datos.js`, `api/_pyme/piloto.js` y `api/_pyme/almacen.js`.
- **Uso real:** GA4 (vía OpenRush), visitas que empiezan en el Asistente, últimos 28 días:

  | Página de entrada | Visitas | Personas |
  |---|---|---|
  | `/app` | 11 | 8 |
  | `/asistente-laboral-pyme` | 3 | 3 |
  | `/app/ejemplo` | 2 | 2 |
  | `/app/primeros-pasos` | 1 | 1 |
  | **Total** | **16** | **13** |

  En los 28 días anteriores fueron 3. No incluye a quien llega desde otra página del sitio. Probablemente incluye visitas del dueño y del equipo: hubo 128 páginas vistas en 11 visitas a `/app`, justo después de las publicaciones del 3-dic.
- **Competencia:** páginas oficiales de Buk Starter y de Nubox Remuneraciones, la nota de Emol sobre Smart Talana y búsquedas.
- **Sin medir:** cuántas cuentas hay y hasta dónde llega cada una (sección 6). Los registros de Vercel duran 1 hora en el plan Hobby, y la base de producción se lee solo con el procedimiento del portapapeles.

---

## 2. Lo que funciona bien (observado)

- **Entrada sin contraseña y aceptación clara:** enlace de un solo uso y una casilla de aceptación.
- **Primeros pasos guiados:** la primera pantalla muestra «Para empezar» con tres pasos (empresa, trabajadores, liquidación). Guardar la empresa lleva solo al alta del primer trabajador, con un formulario corto de 8 campos y «Agregar más datos» plegado.
- **Avisos con la norma citada y acción directa** («Ver ficha», «Ver el mes»).
- **«Preparar»** lleva al editor y la vista previa de la liquidación queda al lado de los datos. Junto a «Guardar el mes» ya están «Imprimir esta» y «Crear enlace».
- **Al marcar emitida**, la fila muestra «Emitida · 4 dic» y aparece «Marcamos 1 liquidación como emitida».
- **Rótulos honestos:** «Estimación» en F29 y Previred, «Proyección» en la Ley 21.735.

---

## 3. Lo que confunde a un usuario nuevo

### Prioridad alta

**A1. Demasiadas secciones para quien tiene 1 a 5 trabajadores** (observado)
- **Cómo crece el menú:** la cuenta nueva ve 11 secciones. Al guardar el primer trabajador aparece el grupo «Negocio y contador» y el menú sube a 17 entradas, más 2 enlaces al pie: Flujo de caja, Cobranzas, Cuentas por pagar, Conciliación bancaria, Mi Contador y Equipo del estudio. Equipo del estudio es para contadores.
- **Lo que se promete:** la pantalla de entrada promete «Ordena cobros, pagos a proveedores y la caja real del mes». La tarjeta «Entrar como Dueño Pyme» del ejemplo abre **Flujo de caja**, no el cierre de sueldos. En el celular, la barra inferior le da un lugar fijo a «Caja» y no a Calendario.
- **Por qué importa:** quien llega desde una calculadora laboral busca sueldos y finiquitos. Con 17 opciones no sabe por dónde empezar ni qué es lo central (inferido).
- **Propuesta:** un modo «Pyme» por defecto con 7 secciones: Cierre del mes, Liquidaciones, Trabajadores, Vacaciones, Documentos (con contratos y finiquitos), Calendario y Empresa/Cuenta. El resto queda en «Más herramientas», que se activa en Mi cuenta. Equipo del estudio y Portal solo se muestran a quien tiene más de una empresa o es contador. La entrada y el ejemplo del dueño abren el cierre de sueldos.

**A2. El camino a la primera liquidación emitida tiene dos tramos escondidos** (observado)
- **Primer tramo:** al guardar el primer trabajador sale «Esta es su liquidación del mes: revísala y guárdala». Pero la página se queda arriba y el editor está a 1.494 px, en una página de 3.123 px. Encima quedan los paneles «Resumen anual para el certificado de rentas y la DDJJ 1887», «Para el Formulario 29» y «Todas tus empresas». Con «Preparar» sí baja al editor: el problema es solo justo después del alta.
- **Segundo tramo:** después de «Guardar el mes», el mensaje es «Guardado.» y no indica el paso siguiente. «Marcar emitida» está solo en la lista del mes, unos 3.600 px más arriba (medido en el ancho de escritorio del navegador integrado). Tampoco se explica qué significa «emitida» (que ya se entregó o pagó).
- **Tercer detalle:** al marcarla emitida aparecen de golpe 7 enlaces de descarga: libro, LRE, Previred, nómina, asiento, enlaces y uno más. No se dice cuál es el paso siguiente, por ejemplo «paga las cotizaciones en Previred antes del 13-dic».
- **Propuesta:**
  - Orden de Liquidaciones: lista del mes, luego editor, luego los paneles para el contador (F29, DDJJ 1887, Previred, proyección) plegados bajo «Para tu contador».
  - Junto a «Guardar el mes», que ya tiene «Imprimir esta» y «Crear enlace»: agregar «Marcar emitida» y un mensaje con el paso siguiente.
  - Una línea que explique «emitida = ya se la entregaste al trabajador».

**A3. Paneles de varias empresas con una sola empresa** (observado, por diseño durante el piloto)
- Durante el piloto `maxEmpresas` es 25, así que `variasEmpresas()` es verdadero para todos. Por eso un dueño con una sola empresa ve el selector de empresa, «Agregar empresa», «Tus empresas» en Inicio y «Todas tus empresas» en Liquidaciones.
- En el celular, «Tus empresas» es lo primero después del título y la tabla queda cortada. Los avisos y la lista del personal se van bajo el pliegue.
- **Propuesta:** mostrarlos solo con 2 o más empresas reales. «Agregar empresa» queda en Mi cuenta. Se arregla solo el 1-ene, cuando `maxEmpresas` vuelve a 1. Por eso conviene hacerlo antes solo si es un cambio de una línea.

**A4. La ayuda es solo texto bajo los títulos, y falta adónde ir con una duda** (observado)
- **Lo que hay:** cada sección tiene un subtítulo y `app.html` tiene 53 textos de ayuda. Pero muchos usan jerga (A5) y ninguno enlaza a una explicación más larga.
- **Lo que falta:** página de ayuda, glosario, recorrido guiado y canal de contacto. El único enlace, «Qué incluye el asistente», abre la página de venta en otra pestaña. Para contactar solo existe «Tu opinión».
- **La competencia:** Buk Starter enlaza un centro de ayuda («¿Cómo usar Buk Starter?») y su página pública muestra un chat («¿Tienes alguna pregunta? Estamos aquí para ayudarte»). En su tabla, el servicio al cliente de Starter es «Solo autogestión». Nubox tiene centro de ayuda, soporte por WhatsApp, y promete «capacitación y soporte humano local incluidos».
- **Propuesta, de menor a mayor esfuerzo:**
  1. **Reescribir los subtítulos que ya existen** en palabras simples (qué hace y cuándo se usa) y agregar un enlace a la guía del blog que ya existe (Previred, LRE, F29, Ley Karin, vacaciones).
  2. **Página `/app/ayuda`:** 15 preguntas de usuario nuevo («¿Qué es emitir?», «¿Esto paga Previred por mí?» (no), «¿Qué pasa el 1 de enero?»).
  3. **Un canal de contacto con plazo real** (correo, 2 días hábiles, por ejemplo). Lo decide el dueño, porque tiene que poder cumplirlo.

**A5. Jerga sin traducir** (observado)
- **Cumplimiento y DT:** «Carpeta DT 13%», «RIHS / RIOHS», «IRL (ex ODI)», «CPHS», «DS 44/2024».
- **Mi Contador:** «PPM», «ProPyme General (Art. 14 D N°3)», «Simular cierre tributario del contador».
- **Propuesta:** el nombre en palabras simples primero y la sigla después, por ejemplo «Reglamento interno (RIOHS)». Mi Contador queda oculto en el modo Pyme mientras no haya un contador vinculado.

**A6. Los avisos no van por urgencia real** (observado)
- En una cuenta recién creada, el **segundo** aviso es «1 trabajador sin anexo de datos personales (Ley 21.719)», con el mismo ícono de advertencia que «Liquidaciones sin emitir». Esa ley rige desde el 15-oct-2027.
- En cambio, la Ley Karin, cuya falta sí se multa hoy (art. 506, según el mismo aviso), va como información.
- **Propuesta:** primero lo que vence o se multa este mes, después lo que se prepara para más adelante. La Ley 21.719 queda como información hasta mediados de 2027.

### Prioridad media

- **M1. Ejemplos que parecen datos ya cargados** (observado): los campos de Empresa traen ejemplos realistas («Comercial Los Aromos SpA», «76.123.456-7») en un gris muy oscuro (#596472) frente al texto real (#111827). Además, el campo de la mutual sí viene lleno (0,93). Propuesta: anteponer «Ej.:» y aclarar el gris.
- **M2. Tres preguntas compiten en la primera pantalla** (observado): la franja «¿Partes vendiendo? Primeros pasos SII», la encuesta «¿Cómo llevas hoy las liquidaciones?» y, después, «¿Usarías el asistente el próximo mes?». En el celular esa última va antes de las cifras del mes. La encuesta de gestión responde «Anotado. Adaptaremos las ayudas para ti», pero la respuesta solo se usa para ocultar la franja y se envía a GA4: **no adapta nada**. Propuesta: una pregunta a la vez y la de opinión después de emitir la primera liquidación. Hay que quitar la promesa o cumplirla.
- **M3. Nombres distintos para lo mismo** (observado): en el escritorio, «Trabajadores» y «Liquidaciones»; en la barra del celular, «Equipo» y «Sueldos». Propuesta: usar un solo nombre.
- **M4. Fecha de ingreso** (observado en código): el formulario corto deja guardar sin ella (`validar.js` no la exige) y después aparece un aviso «falta la fecha de ingreso». Propuesta: pedirla en el formulario corto, porque se necesita para vacaciones, antigüedad y finiquito.
- **M5. Foco del teclado** (observado): al abrir el editor con «Preparar», la pantalla baja, pero el foco queda en el título de la página, que ya no se ve. Quien usa lector de pantalla queda perdido. Propuesta: mover el foco al título del editor.

---

## 4. Lo urgente: fin del piloto el 31-dic-2026

Esto pasa el 1-ene-2027 según `api/_pyme/piloto.js`, `api/_pyme/datos.js`, `api/_pyme/almacen.js` y `api/_flow.js`:

- **Trabajadores:** sin Pase el máximo es **1 trabajador activo**. Los que ya estaban activos **siguen activos y se pueden editar**, porque el servidor no los desactiva. Lo que no se puede es agregar ni reactivar a nadie sobre el límite.
- **Empresas:** el máximo vuelve a 1.
- **Documentos:** salen con «Vista previa».
- **Lo que se puede comprar:** el Pase Pyme, $19.990 por 3 meses o $59.990 por 12 meses, con un máximo de 5 trabajadores. La venta está abierta desde el 22-nov.
- **Lo que no se puede comprar:** los planes de estudio (`estudio_independiente`, `estudio_estudio`, `estudio_ilimitado`: 10, 30 o ilimitadas empresas y 50 trabajadores) existen en `datos.js`, pero no tienen producto en `api/_flow.js`. Una cuenta con 6 o más trabajadores, o con varias empresas, no tiene cómo pagar para seguir igual.
- **No verificado:** si la app deja preparar e imprimir las liquidaciones de los 3 activos de una cuenta sin Pase. Hay que probarlo antes del 31.

**Cómo se avisa hoy:**
- La barra superior dice «Piloto gratuito hasta el 31 dic 2026», y la fecha aparece también en Mi cuenta y en el Calendario.
- Desde 15 días antes (el **16-dic**), el cierre del mes muestra «El piloto gratuito termina en N días». Pasa a urgente en los últimos 3 días.
- Por correo solo le llega a quien activó los avisos, que vienen apagados por defecto.
- El texto del aviso dice «tu cuenta vuelve a las funciones gratuitas (1 trabajador activo…)». Se puede entender como «pierdo a mis trabajadores», lo que no es así: conviene decir con exactitud qué se conserva.

**Frente a la competencia:** Buk Starter es gratis hasta 20 trabajadores e incluye liquidaciones, Previred, nómina de pago, portal de autoconsulta, documentos con plantillas y vacaciones. Nubox parte en 1,80 UF + IVA al mes hasta 50 trabajadores. Para una cuenta del piloto con 3 trabajadores, la comparación del 1-ene es «$19.990 por 3 meses» contra «gratis» (inferido).

**Decisiones del dueño, antes del 16-dic:**
1. Qué se ofrece a las cuentas del piloto: el Pase tal cual, una condición de entrada o una extensión. Y si se venden los planes de estudio o un Pase de más de 5 trabajadores.
2. El texto del aviso que sale el 16-dic y un correo a las cuentas del piloto. El correo lo envía el dueño o se envía con su «sí, envíalo».

---

## 5. Competencia: qué cambió desde octubre y qué tomar

| | Buk Starter | Nubox Remuneraciones | Talana | Asistente Pyme |
|---|---|---|---|---|
| **Precio** | Gratis hasta 20 trabajadores (Basic: 1,5 UF + IVA al mes) | Desde 1,80 UF + IVA al mes hasta 50 trabajadores (la página dice «desde 1,50 UF» sin decir para qué tramo) | Cotización según dotación | Piloto gratis hasta el 31-dic; después, Pase de $19.990 (3 meses) o $59.990 (12 meses), hasta 5 trabajadores |
| **Ayuda al usuario nuevo** | Centro de ayuda (Zendesk) y chat en su página; soporte de Starter «solo autogestión» | Centro de ayuda, WhatsApp, «capacitación y soporte humano local incluidos» | — | Subtítulos en cada sección; sin página de ayuda ni contacto |
| **Lo que destaca** | Liquidaciones, Previred, nómina, portal del trabajador, documentos, vacaciones | «Operativo en menos de 24 horas» | Smart Talana: IA que responde sobre licencias, vacaciones, contratos por vencer y estado de liquidaciones, arma reportes y edita fichas según el rol | Avisos con norma citada, Primeros pasos SII, 11+ documentos |
| **No incluye (según su tabla)** | DDJJ 1887, semana corrida, importadores masivos, firma respaldada por la DT, carga a Mi DT, áreas y centros de costo | — | — | Firma avanzada, carga a Mi DT y Previred (por decisión) |

La columna de Buk sale de la tabla de buk.cl/starter, versión celular: cada función trae un ícono de visto o de cruz, revisado el 4-dic. ContadorPro dice ofrecer soporte de contadores reales y prueba gratis, pero no se pudo verificar en su sitio.

**Qué tomar:**

1. **Ayuda y soporte** (Buk y Nubox): es lo que más falta y lo que menos cuesta (ver A4).
2. **Puesta en marcha con un plazo prometido** (Nubox: «operativo en menos de 24 horas»). Un mensaje así se puede cumplir: «Tu primera liquidación en 10 minutos», con un contador visible de los pasos.
3. **Decirlo frente a Buk Starter.** Lo que su plan gratis no trae y el Asistente sí: resumen para la DDJJ 1887 y el certificado N°6, semana corrida, importar trabajadores desde planilla, hoja guía para Mi DT y avisos de plazos con la norma citada. Hoy nada de eso está en la entrada ni en la primera pantalla. Es el mejor argumento para el 1-ene.
4. **Smart Talana, versión acotada (lo decide el dueño).** La lista «lo que no se construye» excluye una «IA que responda dudas legales sin revisión». Una versión que **solo consulte los datos de la propia cuenta** no da consejo legal, por ejemplo: «¿quién tiene vacaciones pendientes?», «¿qué contratos vencen este mes?», «¿cuánto pago en Previred?». Sería parecida a Smart Talana y no chocaría con esa regla. Tiene costo de IA y tiene que cumplir la privacidad (datos cifrados, proveedor externo). Recomendación: no hacerlo antes de arreglar A1 a A4. Un buscador simple de secciones y trabajadores cubre parte de esa necesidad sin IA.
5. **Firma respaldada por la DT y carga a Mi DT:** Buk las da solo en sus planes pagados. Siguen en «lo que no se construye», y la hoja guía para Mi DT cubre esa necesidad sin hacer el trámite por el dueño.

**Lo que ya tenemos y no se ve:** avisos con la norma citada, cálculos comparados con la DT, Primeros pasos SII, documentos sin salir de la app y datos cifrados. Nada de esto aparece en la primera pantalla ni en la entrada, que hoy destaca caja y cobros.

---

## 6. Lo que falta medir (y cómo)

Con 13 personas en 28 días, cada cuenta cuenta. Conviene saber dónde se detienen. Conteos que se sacan de Neon `production`, solo números y sin datos personales:

1. **Cuentas creadas** por semana desde el 14-oct (`cuentas`).
2. **Cuentas con empresa** (`empresas`), **con al menos un trabajador** (`trabajadores`), **con al menos un mes guardado** (`meses`) y **con un documento emitido** (`documentos`).
3. **Opiniones del piloto** (`comentarios_piloto`): cuántas hay y qué dicen.
4. **Acciones más usadas** (`actividad`, por tipo de acción).

GA4 ya recibe los eventos `app_signup`, `app_first_liquidation`, `app_gestion_inicial` (Excel, software, contador o a mano) y `app_feedback_cierre`. OpenRush no entrega eventos personalizados: se ven en GA4, en Informes, sección Eventos.

Para los conteos de Neon: el dueño copia la cadena de `production` al portapapeles y yo corro solo consultas de conteo (`SELECT count(*)`), como se hizo con `pruebas`.

---

## 7. Orden propuesto

| Cuándo | Qué | Esfuerzo |
|---|---|---|
| Esta semana | Decidir el fin del piloto (sección 4) y medir el embudo (sección 6) | Decisión del dueño |
| Antes del 16-dic | Texto exacto del aviso del fin del piloto, probar una cuenta con 3 trabajadores sin Pase, A2 (camino de la liquidación), A6 (orden de avisos) | Bajo |
| Antes del 31-dic | A1 (modo Pyme del menú y entrada centrada en sueldos, destacando lo que Buk Starter no trae), M1 a M5, reescribir los subtítulos de ayuda | Medio |
| Si cabe | A3 (se arregla solo el 1-ene) | Muy bajo |
| Enero | `/app/ayuda`, canal de contacto con plazo, jerga de Cumplimiento y Mi Contador (A5) | Medio |
| Después | Decidir si se hace la consulta en lenguaje natural sobre los datos propios | Alto, decisión del dueño |

Es una propuesta para que el dueño elija.

**Estado (4-dic-2026):** A2 y A6 están publicados en main (commit `ece374e`):
- Al agregar el primer trabajador, la pantalla baja a su liquidación con instrucciones.
- «Marcar emitida» está junto a «Guardar el mes» y explica qué significa «emitida».
- Al guardar y al emitir, la app dice cuál es el paso siguiente.
- Si se marca desde la lista con el editor abierto, guardar ya no borra la marca.
- El aviso de la Ley Karin pasa a advertencia y el del anexo de la Ley 21.719 queda como información hasta el 15-jul-2027.

A1 está publicado en main (commit `b9e05b0`):
- El menú abre en modo Pyme, con 11 secciones laborales. Quedan ocultos «Negocio y contador» (Flujo de caja, Cobranzas, Cuentas por pagar, Conciliación bancaria y Mi Contador) y «Equipo del estudio».
- Se activan en Mi cuenta → Menú, o con «Más herramientas» al pie del menú. La elección se guarda cifrada con la empresa en Neon (`PUT /api/pyme/preferencias`), así que vale en cualquier computador. La primera versión la guardaba en el navegador; esa copia solo se lee si la empresa no tiene una guardada.
- Sin preferencia elegida, se muestran solas si la cuenta ya tiene más de una empresa, pertenece a varios estudios o guardó datos de finanzas en ese navegador. El ejemplo las muestra todas.
- Entrar por un enlace a una de esas secciones las muestra mientras se está ahí.
- En el celular, la barra inferior muestra «Plazos» (Calendario) en vez de «Caja».
- El ejemplo del dueño abre el Cierre del mes, no el flujo de caja. La entrada y la tarjeta del dueño hablan de sueldos y documentos.

---

## Fuentes

- Buk Starter: https://www.buk.cl/starter · centro de ayuda: https://starter-cl.zendesk.com/hc/es-419
- Nubox Remuneraciones: https://www.nubox.com/software-remuneraciones
- Smart Talana (Emol, 24-nov-2026): https://www.emol.com/noticias/Tendencias/2026/11/24/1218063/talana-inteligencia-artificial-gestion-personas.html
- ContadorPro (sin verificar): https://contadorpro.cl
- Revisiones anteriores: `docs/revision-producto-asistente.md`, `docs/plan-funciones-competencia.md`, `docs/plan-app.md`
