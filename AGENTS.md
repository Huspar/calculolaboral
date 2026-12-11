# Directrices Estrictas de Desarrollo: Cálculo Laboral Chile

Este archivo define las reglas obligatorias e innegociables para el desarrollo de cualquier página, herramienta, calculadora, simulador o artículo dentro de `calculolaboral.cl`. Todo agente, desarrollador o script debe cumplir estas directrices sin excepción.

---

## 1. REGLA DE ORO: Consistencia Invariable de Encabezado (Header) y Pie de Página (Footer)

> **Única excepción:** el software del Asistente Laboral Pyme en `/app` (`app.html`, `assets/css/app.css`, `js/app_pyme.js`) tiene su propio marco de aplicación (menú lateral verde bosque con el logo oficial en su versión de pie de página, barra superior) y no lleva el encabezado, la franja de indicadores ni el pie del sitio, por decisión del dueño (13-oct-2026). Es `noindex` y no va en el sitemap. Plan y contrato de diseño: `docs/plan-app.md` y `.impeccable/surfaces/app-html.md`.
>
> **Mismo caso, de hecho (sin decisión escrita del dueño):** la Suite Contadores v2 en `demo-contadores.html` (`assets/css/suite_v2.css`, `js/suite_v2.js`) y el portal de marca blanca `portal-estudio.html` también tienen marco de aplicación propio, sin encabezado, franja ni pie del sitio. Ambos son `noindex` y no van en el sitemap. Los personalizadores de kits (`personalizar-kit-*.html`, `noindex`) sí llevan encabezado y pie, pero no la franja.

> **ESTRICTO:** Ninguna página del sitio puede tener un encabezado o un pie de página con colores, tipografías, logotipos o estructuras distintas a la plantilla oficial de `index.html`. Está terminantemente prohibido utilizar fondos oscuros genéricos (`bg-slate-900` o similares) en el pie de página, inventar logotipos de texto plano (`CL`) o usar un color de marca distinto del verde bosque `#00382E` y el ámbar `#FFB703`.

---

### A. Logotipo Oficial de la Marca (Innegociable - Paleta Oficial Opción 1)
El logotipo oficial está compuesto por un emblema de alto contraste con el **isotipo SVG de la balanza con monograma C y L**:
- **En Encabezado (Header/Navbar):** Contenedor verde bosque profundo (`#00382E`) de `w-9 h-9 rounded-xl`, isotipo SVG en ámbar dorado cálido (`#FFB703`), con tipografía corporativa "Cálculo" en gris oscuro (`text-slate-900`) y "Laboral" en verde bosque (`color: #00382E`).
- **En Pie de Página (Footer Curvado TealHQ):** Contenedor en ámbar dorado cálido (`#FFB703`) de `w-9 h-9 rounded-xl`, isotipo SVG en verde bosque profundo (`#00382E`), con tipografía corporativa "Cálculo" en blanco (`text-white`) y "Laboral" en ámbar dorado (`color: #FFB703`).

#### Versión Header (Navbar Oficial):
```html
<a href="./" class="flex-shrink-0 flex items-center gap-2.5 cursor-pointer hover:opacity-90 transition-opacity">
    <div class="w-9 h-9 rounded-xl flex items-center justify-center shadow-sm active:scale-95 transition-transform shrink-0" style="background-color: #00382E;">
        <svg class="w-5 h-5" style="color: #FFB703;" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round">
            <!-- Pedestal Base -->
            <path d="M30 84h40M38 79h24"></path>
            <!-- Vertical Pillar -->
            <path d="M50 22v57"></path>
            <!-- Center pointer tip -->
            <path d="M50 14l-2 4h4l-2-4v8"></path>
            <!-- Balance Beam -->
            <path d="M18 36c10-9 22-12 32-12s22 3 32 12"></path>
            <!-- Left Pan strings and dish -->
            <path d="M18 36l-8 18h16Z"></path>
            <path d="M10 54c0 3 3.5 5 8 5s8-2 8-5"></path>
            <!-- Right Pan strings and dish -->
            <path d="M82 36l-8 18h16Z"></path>
            <path d="M74 54c0 3 3.5 5 8 5s8-2 8-5"></path>
            <!-- Monogram C wrapping left side -->
            <path d="M41 43.5a10 10 0 1 0 0 20h6"></path>
            <!-- Monogram L wrapping right side -->
            <path d="M58 43.5v20h10"></path>
        </svg>
    </div>
    <span class="font-bold text-xl tracking-tight text-slate-900">Cálculo<span style="color: #00382E;">Laboral</span></span>
</a>
```

#### Versión Footer (.teal-footer-curve Oficial):
```html
<a href="./" class="flex items-center gap-2.5 cursor-pointer hover:opacity-90 transition-opacity">
    <div class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-sm" style="background-color: #FFB703;">
        <svg class="w-5 h-5" style="color: #00382E;" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round">
            <!-- Pedestal Base -->
            <path d="M30 84h40M38 79h24"></path>
            <!-- Vertical Pillar -->
            <path d="M50 22v57"></path>
            <!-- Center pointer tip -->
            <path d="M50 14l-2 4h4l-2-4v8"></path>
            <!-- Balance Beam -->
            <path d="M18 36c10-9 22-12 32-12s22 3 32 12"></path>
            <!-- Left Pan strings and dish -->
            <path d="M18 36l-8 18h16Z"></path>
            <path d="M10 54c0 3 3.5 5 8 5s8-2 8-5"></path>
            <!-- Right Pan strings and dish -->
            <path d="M82 36l-8 18h16Z"></path>
            <path d="M74 54c0 3 3.5 5 8 5s8-2 8-5"></path>
            <!-- Monogram C wrapping left side -->
            <path d="M41 43.5a10 10 0 1 0 0 20h6"></path>
            <!-- Monogram L wrapping right side -->
            <path d="M58 43.5v20h10"></path>
        </svg>
    </div>
    <span class="font-bold text-xl tracking-tight text-white leading-none">Cálculo<span style="color: #FFB703;">Laboral</span></span>
</a>
```

---

### B. Encabezado Oficial (Header / Navbar)
> **Fuente de verdad: el `<header>` de `index.html`.** Para una página nueva se copia ese bloque completo (incluido el cajón móvil); no se arma a mano.

* **Fondo y borde:** `sticky top-0 w-full z-50 bg-white border-b border-slate-200/90 no-print shadow-xs`
* **Contenedor:** `site-container max-w-[1240px] mx-auto px-4 sm:px-6`, fila `flex justify-between items-center h-14 sm:h-20`.
* **Menú Desktop** (`<nav class="hidden lg:flex ...">`):
  * Enlace *Simulador Finiquito* (`finiquito_calculator`).
  * Desplegable *Herramientas* (`.nav-dropdown-group`, panel de 2 columnas): Finiquito, Sueldo Líquido, Gratificación Legal, Impuesto Único, Despido Injustificado, Horas Extras 42h, Calculadora F29, Vacaciones Proporcionales, Seguro Cesantía AFC, Despido Art. 160, Sueldo Part-Time, Costo Empresa, Generador de Contrato y, al pie, *Para Contadores* (`suite-contadores`).
  * Desplegable *Guías*: reclamar despido, carta de renuncia, carta de despido, finiquito por renuncia, Art. 161, checklist DT, Ley 40 Horas, cierre de diciembre (aguinaldo) y enlace al `blog`.
  * Botones en contorno (`btn-outline-pill`): *Portal Empleadores* (`para-empleadores`, desde `md`) y *Contacto* (desde `lg`).
* **Menú Mobile:** botón hamburguesa `lg:hidden` que abre `#mobile-drawer` (cajón bajo el header, no `<details>`), con los mismos destinos.
* **Menús cerrados por defecto:** los paneles `.nav-dropdown-menu` se ocultan con las reglas "TealHQ Mega Menu Dropdowns" del `<style>` de `index.html` (`opacity: 0; visibility: hidden` y se abren con `:hover` del `.nav-dropdown-group`). Al copiar el header hay que copiar también esas reglas: sin ellas los menús quedan abiertos (pasó en la DJ 1887, nov-2026).

---

### C. Barra de Indicadores Económicos (franja superior)
Toda página lleva, sobre el header, la franja de indicadores de `index.html` (la antigua cuadrícula de micro-tarjetas `.indicators-carousel` ya no existe en el sitio):
* **Contenedor:** `div` con `style="background-color: var(--teal-forest-deep);"` y clases `text-white text-xs py-2 border-b border-white/10 no-print`. La variable sale de `tokens.css` (vía `polish.css`), así que la franja necesita `polish.css` para tener color.
* **Contenido:** a la izquierda el eslogan (`hidden sm:flex`, oculto en móvil para que la franja quede en una sola fila) y a la derecha `UF`, `UTM` e `IMM` con las clases `uf-value` y `utm-value`.
* **Datos en vivo:** la página carga `/js/constants.js` y `/js/indicators.js`, que reemplazan los valores estáticos por los del día. Los valores estáticos deben quedar al día al publicar (UF del SII, UTM e IMM vigentes).
* **Móvil:** `polish.css` impide el salto de línea (`white-space: nowrap`) y baja el tamaño a 11px.

---

### D. Pie de Página Oficial (Footer Curvado Verde Bosque, Invariable)
> **Fuente de verdad: `index.html` (producción).** Este bloque reemplaza la versión anterior de footer blanco con logo `bg-sky-500`, que ya no se usa en el sitio.

* **Contenedor:** `<footer class="no-print mt-16">` con un `div.teal-footer-curve` interno. La clase `.teal-footer-curve` (definida en el CSS de cada página) aplica `background-color: #00382E`, texto blanco y `border-top-left-radius` y `border-top-right-radius` de 40px (96px desde 1024px de ancho, como en `index.html`).
* **Logo del footer:** contenedor ámbar `#FFB703`, isotipo `#00382E`, "Cálculo" en blanco y "Laboral" en `#FFB703` (ver sección 1.A).
* **Estructura:** cuadrícula de 4 columnas (`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4`): Marca (con la línea "Versión 2.6 · Actualizada <mes> 2026"), Calculadoras (6 enlaces), Guías Legales (6 enlaces + "Ver todas las guías") y Para Empresas (8 enlaces, incluida Suite Contadores y la guía Previred/LRE/F29). Títulos de columna en `text-xs font-bold text-white/70`, sin mayúsculas forzadas.
* **Enlaces:** `text-white/80` con `hover:text-[#FFB703]`; enlaces destacados en `text-white` o `text-[#FFB703]`.
* **Barra inferior:** `border-t border-white/10`, con leyenda legal, Términos, Privacidad, Disclaimer y el sello `Basado en el Código del Trabajo` en `text-emerald-400`.
* **Prohibido:** fondos `bg-slate-900` u otros oscuros distintos a `#00382E`, y el footer blanco antiguo. Copiar siempre el bloque de `index.html`.

```html
    <footer class="no-print mt-16">
        <div class="teal-footer-curve">
            <div class="footer-inner-container site-container max-w-[1240px] mx-auto px-6 sm:px-8 py-12 md:py-16">

                <!-- Main Grid 4 Columns -->
                <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 md:gap-10 lg:gap-8 text-left">

                    <!-- Col 1: Brand & Description -->
                    <div class="space-y-4">
                        <a href="./" class="flex items-center gap-2.5 cursor-pointer hover:opacity-90 transition-opacity">
                            <div class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-sm" style="background-color: #FFB703;">
                                <svg class="w-5 h-5" style="color: #00382E;" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round">
                                    <!-- Pedestal Base -->
                                    <path d="M30 84h40M38 79h24"></path>
                                    <!-- Vertical Pillar -->
                                    <path d="M50 22v57"></path>
                                    <!-- Center pointer tip -->
                                    <path d="M50 14l-2 4h4l-2-4v8"></path>
                                    <!-- Balance Beam -->
                                    <path d="M18 36c10-9 22-12 32-12s22 3 32 12"></path>
                                    <!-- Left Pan strings and dish -->
                                    <path d="M18 36l-8 18h16Z"></path>
                                    <path d="M10 54c0 3 3.5 5 8 5s8-2 8-5"></path>
                                    <!-- Right Pan strings and dish -->
                                    <path d="M82 36l-8 18h16Z"></path>
                                    <path d="M74 54c0 3 3.5 5 8 5s8-2 8-5"></path>
                                    <!-- Monogram C wrapping left side -->
                                    <path d="M41 43.5a10 10 0 1 0 0 20h6"></path>
                                    <!-- Monogram L wrapping right side -->
                                    <path d="M58 43.5v20h10"></path>
                                </svg>
                            </div>
                            <span class="font-bold text-xl tracking-tight text-white leading-none">Cálculo<span style="color: #FFB703;">Laboral</span></span>
                        </a>
                        <p class="text-sm text-white/75 leading-relaxed max-w-xs">
                            Plataforma independiente con herramientas laborales y simuladores legales actualizados para trabajadores y pymes en Chile (2026).
                        </p>
                        <div class="pt-1 text-xs font-mono-num text-white/50">
                            Versión 2.6 · Actualizada Noviembre 2026
                        </div>
                    </div>

                    <!-- Col 2: Calculadoras -->
                    <div class="space-y-3">
                        <p class="text-xs font-bold text-white/70 mb-0">Calculadoras</p>
                        <ul class="space-y-2 text-xs">
                            <li><a href="finiquito_calculator" class="text-white hover:text-[#FFB703] font-bold transition-colors">Finiquito Legal</a></li>
                            <li><a href="simulador-despido-injustificado-chile" class="text-white/80 hover:text-[#FFB703] transition-colors">Despido Injustificado</a></li>
                            <li><a href="sueldo_liquido" class="text-white/80 hover:text-[#FFB703] transition-colors">Sueldo Líquido</a></li>
                            <li><a href="calculadora-horas-extras" class="text-white/80 hover:text-[#FFB703] transition-colors">Horas Extras 42h</a></li>
                            <li><a href="calculadora-vacaciones" class="text-white/80 hover:text-[#FFB703] transition-colors">Vacaciones Proporcionales</a></li>
                            <li><a href="liquidacion-de-sueldo" class="text-white/80 hover:text-[#FFB703] transition-colors">Liquidación de Sueldo</a></li>
                        </ul>
                    </div>

                    <!-- Col 3: Guías Legales -->
                    <div class="space-y-3">
                        <p class="text-xs font-bold text-white/70 mb-0">Guías Legales</p>
                        <ul class="space-y-2 text-xs">
                            <li><a href="reclamar-despido-injustificado-chile" class="text-white/80 hover:text-[#FFB703] transition-colors">Cómo Reclamar Despido</a></li>
                            <li><a href="carta-de-renuncia-chile" class="text-white/80 hover:text-[#FFB703] transition-colors">Carta de Renuncia</a></li>
                            <li><a href="despido-necesidades-empresa-articulo-161" class="text-white/80 hover:text-[#FFB703] transition-colors">Art. 161 Necesidades</a></li>
                            <li><a href="checklist-fiscalizacion-dt-pymes-chile" class="text-white/80 hover:text-[#FFB703] transition-colors">Checklist Fiscalización DT</a></li>
                            <li><a href="ley-40-horas-chile-2026" class="text-white/80 hover:text-[#FFB703] transition-colors">Ley 40 Horas</a></li>
                            <li><a href="aguinaldo-navidad-cierre-laboral-diciembre-2026" class="text-white/80 hover:text-[#FFB703] transition-colors">Cierre de Diciembre (Aguinaldo)</a></li>
                            <li><a href="blog" class="text-[#FFB703] hover:underline font-semibold block pt-1">Ver todas las guías</a></li>
                        </ul>
                    </div>

                    <!-- Col 4: Para Empresas -->
                    <div class="space-y-3">
                        <p class="text-xs font-bold text-white/70 mb-0">Para Empresas</p>
                        <ul class="space-y-2 text-xs">
                            <li><a href="para-empleadores" class="text-white/80 hover:text-[#FFB703] transition-colors">Portal Empleadores</a></li>
                            <li><a href="suite-contadores" class="text-white/80 hover:text-[#FFB703] transition-colors">Suite Contadores</a></li>
                            <li><a href="como-generar-archivo-previred-lre-f29-chile" class="text-white/80 hover:text-[#FFB703] transition-colors">Guía Previred, LRE y F29</a></li>
                            <li><a href="kit-cumplimiento-ley-datos-personales-chile" class="text-white/80 hover:text-[#FFB703] transition-colors">Kit Ley 21.719 Datos</a></li>
                            <li><a href="kit-cumplimiento-laboral-pymes" class="text-white/80 hover:text-[#FFB703] transition-colors">Kit Blindaje Laboral</a></li>
                            <li><a href="generador-finiquito-chile" class="text-white/80 hover:text-[#FFB703] transition-colors">Generador Finiquito</a></li>
                            <li><a href="sobre-nosotros" class="text-white/80 hover:text-[#FFB703] transition-colors">Sobre Nosotros</a></li>
                            <li><a href="contacto" class="text-white/80 hover:text-[#FFB703] transition-colors">Contacto Directo</a></li>
                        </ul>
                    </div>

                </div>

                <!-- Bottom Bar -->
                <div class="pt-8 mt-8 border-t border-white/10 flex flex-col md:flex-row justify-between items-center gap-4 text-xs text-white/50 text-center md:text-left">
                    <div>
                        &copy; 2026 Cálculo Laboral Chile. Fórmulas basadas en el Código del Trabajo y los dictámenes de la Dirección del Trabajo.
                    </div>
                    <div class="flex flex-wrap items-center justify-center gap-4">
                        <a href="terminos" class="hover:text-white transition-colors">Términos</a>
                        <a href="privacidad" class="hover:text-white transition-colors">Privacidad</a>
                        <a href="disclaimer" class="hover:text-white transition-colors">Disclaimer</a>
                        <span>·</span>
                        <span class="inline-flex items-center gap-1 text-emerald-400 font-medium">
                            <span class="material-icons text-xs" aria-hidden="true">menu_book</span>
                            Basado en el Código del Trabajo
                        </span>
                    </div>
                </div>

            </div>
        </div>
    </footer>
```

---

## 2. Directrices de Estilo Visual (Taste & Design System)
1. **Tipografía:**
   * Textos generales, títulos y botones: `font-sans` (**Geist**; Inter solo como respaldo).
   * Valores monetarios, porcentajes, fechas y cifras matemáticas: `font-mono` (**Geist Mono**) para alineación y legibilidad financiera.
   * Escala de H1/H2: `--cl-text-h1` y `--cl-text-h2` de `tokens.css` (restyle "Hallmark", nov-2026). No inventar tamaños de título por página.
2. **Paleta de Colores:**
   * **Fuente única de tokens:** `/assets/css/tokens.css` (lo importa `polish.css`). Define `--cl-forest` `#00382E`, `--cl-forest-hover` `#002820`, `--cl-forest-deep` `#00261F`, `--cl-amber` `#FFB703`, `--cl-canvas` `#F8FAF9` y las tintas y bordes, más los alias antiguos (`--teal-forest`, `--teal-forest-deep`, etc.). Un color nuevo se agrega ahí, no en el `<style>` de una página.
   * **Base:** fondo del body canvas `#F8FAF9` en todas las páginas (con la clase `bg-canvas` o con el CSS de la página; lo que cuenta es el color resultante) y `bg-white` para las tarjetas y bandas.
   * **Bordes:** `border-slate-200/90` o `border-slate-200`.
   * **Texto principal:** `text-slate-900` para títulos principales y `text-slate-700` / `text-slate-600` para textos secundarios.
   * **Acentos:** el verde bosque es el color de marca, con su escala `forest-50` a `forest-950` en `tailwind.config.js`. Enlaces y acciones secundarias en `text-forest-600`. **Prohibido** usar `sky-*`, `blue-*`, `indigo-*`, `violet-*`, `purple-*` u `orange-*`, y los degradados de color (usar `.cl-forest-panel`).
   * **Capa compartida:** toda página enlaza `/assets/css/polish.css` al final del `<head>` y `/js/motion.js` con `defer` antes de `</body>` (ver `DESIGN.md`, sección "Capa compartida y movimiento").
   * **Alertas y Riesgo:** `bg-rose-50` / `border-rose-200` / `text-rose-700` (el 600 no llega al contraste AA sobre fondos con tinte) para advertencias laborales, nulidad de despido y demandas.
   * **Validación y Éxito:** `bg-emerald-50` / `text-emerald-700` para certificaciones DT y confirmaciones.
3. **Contraste Accesible:** Todo botón o enlace con fondo de color (`bg-forest-800`, `bg-rose-600`, `bg-slate-900`, `bg-emerald-600`) DEBE incluir explícitamente `!text-white` o `style="color: #ffffff !important;"` para evitar texto oscuro ilegible.

---

## 2.1 Contenido Comercial y Legal (Ley 19.496)
Los kits y generadores son modelos de referencia; los textos de venta no pueden prometer más que eso.
* **Autoría:** nunca afirmar que un documento fue redactado, revisado o validado por abogados. Ningún documento del sitio lo ha sido.
* **"Oficial":** no usarlo para productos o herramientas propias (sugiere que los emite la DT o la Agencia). Sí para fuentes o valores de la autoridad ("Diario Oficial", "valor oficial de la UTM").
* **Promesas:** nada de "evita multas", "garantiza validez", "cumplimiento pleno/total" o "100% conforme". Usar "reduce el riesgo de multas", "basado en el Código del Trabajo".
* **Precios:** sin precios tachados, "precio normal" ni "ahorras X%": nunca se vendió a otro precio.
* **Contenido:** describir solo lo que trae el producto. Kit Blindaje: 21 Word + manual PDF (Ley Karin, anexos 42h, pactos y cláusulas por rubro, checklist y guía DT; no trae contratos, finiquitos ni anexo de sala cuna). Kit Ley 21.719: 7 instrumentos + manual; la ley rige desde el 15 de octubre de 2027 (Ley N° 21.855).
* **Pago:** todo enlace o redirección a Flow pasa por `js/checkout_consent.js` (aviso de retracto con casilla). Enlaces `<a href="https://www.flow.cl/btn.php?token=...">` se interceptan solos; las redirecciones por JS llaman a `window.CLCheckout.go(url)`.
* **Catálogo y precios:** la única fuente de verdad es `PRODUCTS` en `api/_flow.js` (Flow cobra ese monto y `flow-confirm` rechaza un pago cuyo monto no coincida). Si se cambia un precio, se cambia ahí y en todas las páginas que lo muestran, en el mismo commit. Estado al 29-nov-2026:

  | Clave | Producto | Precio | Entrega |
  |---|---|---|---|
  | `finiquito` | Finiquito para notaría (Word + PDF) | $9.990 (prueba de precio; antes $12.990) | desbloqueo 48 h |
  | `contrato` | Contrato de trabajo a la medida | $12.990 | desbloqueo 48 h |
  | `anexo` | Anexo de contrato (Word + PDF) | $7.990 | desbloqueo 48 h |
  | `informe` | Informe ejecutivo de costo empresa (PDF) | $4.990 | desbloqueo 48 h |
  | `finiquito_reserva` | Informe de finiquito + carta de reserva de derechos | $2.490 | desbloqueo 48 h |
  | `carta_cobro` | Carta de cobro de finiquito + solicitud de documentos (PDF) | $1.990 | desbloqueo 48 h |
  | `liquidacion` / `liquidacion5` | Liquidación de sueldo PDF / pack de 5 | $2.990 / $9.990 | desbloqueo 48 h |
  | `casahogar` | Pack Asesora del Hogar (contrato + 1.ª liquidación) | $14.990 | desbloqueo 48 h |
  | `blindaje` | Kit Blindaje Laboral Pyme | $19.990 | correo con ZIP |
  | `datos` | Kit Ley 21.719 | $29.990 | correo con ZIP |
  | `despido` | Pack Cartas de Despido por Causal | $9.990 | correo con ZIP |
  | `monitor12` / `monitor1` | Monitor Tributario y Previsional 12 meses / 1 mes | $79.900 / $9.990 | acceso con activación manual |
  | `mcp12` / `mcp1` | Add-on Conector MCP 12 meses / 1 mes | $35.581 / $4.153 (IVA incluido) | acceso con activación manual |
  | `pyme3` / `pyme12` | Pase Pyme 3 / 12 meses | $19.990 / $59.990 | vigencia en la tabla `pases` |

* **Servicios con activación manual (Monitor y Conector MCP):** el correo de confirmación dice que se coordina la conexión por correo y que el período pagado corre desde que queda activo. La página de venta tiene que decir lo mismo antes de pagar (conexión en validación, activación manual); no venderlos como automáticos mientras no lo sean. Los planes de la Suite Contadores publicados en `suite-contadores#planes` no tienen producto en `api/_flow.js`: no se cobran por Flow.
* **Generadores pagados:** se cobran por la API de Flow (`CLCheckout.buyKit('finiquito' | 'contrato' | 'anexo' | 'informe' | 'finiquito_reserva' | 'carta_cobro' | 'liquidacion' | 'liquidacion5' | 'casahogar', ...)`, con `askEmail` si la página no pide correo). Al volver, la página llama a `CLCheckout.unlockFromUrl(producto)`, que valida con `/api/unlock` el desbloqueo firmado (48 h). **Prohibido** desbloquear por parámetros como `?pago=exito`. `/api/send-finiquito` solo envía con ese desbloqueo.
* **Kits pagados (Blindaje, Ley 21.719 y Pack Cartas de Despido):** se cobran con la API de Flow, no con botones. La página llama a `window.CLCheckout.buyKit('blindaje' | 'datos' | 'despido', comprador)`; el servidor crea el pago (`/api/checkout`), Flow confirma (`/api/flow-confirm`, que envía el kit por correo) y el comprador vuelve a `/compra-exitosa` con un enlace firmado a `/api/download`. Otras páginas enlazan a `kit-cumplimiento-laboral-pymes#comprar-kit`, nunca a Flow directo. **Prohibido** dejar archivos de los kits en `/assets` u otra ruta pública: viven solo en `api/assets/` (ZIP) y `api/_assets/` (los mismos en base64 para las funciones). Requiere `FLOW_API_KEY` y `FLOW_SECRET_KEY` en Vercel (ver `api/_flow.js`).

* **Pase Pyme ($19.990 por 3 meses y $59.990 por 12 meses, pago único):** se compra desde el software `/app` (sección Mi cuenta) con `window.CLCheckout.buyKit('pyme3' | 'pyme12', {}, { endpoint: '/api/pyme/comprar', headers: { 'X-CL-Pyme': '1' }, variante: 'servicio' })`. No usa `/api/checkout` (lo rechaza): el pago se crea con la cuenta de la sesión y `flow-confirm` registra la vigencia en la tabla `pases`. El aviso previo es el de servicio: describe el acceso y ofrece reembolso total de 14 días corridos desde la compra (decisión del dueño del 12-oct-2026, más generosa que el retracto legal; tras reembolsar en Flow se da de baja con `tools/revocar_pase.js`); no usa el texto de retracto de los productos descargables. Textos de venta: "equivale a $X al mes", sin "ahorras X %" ni precios tachados, sin prometer validez de los documentos. **La venta está cerrada por defecto en el código** y se abre con `PYME_PASE_VENTA=1` en Vercel; esa variable existe en producción desde el 22-nov-2026 (commit `ce3b503`, "Pase Pyme a la venta"). Los textos legales del Asistente no tienen revisión de abogado por decisión del dueño (12-oct-2026); lo que necesitaría uno está en `docs/brief-abogado-laboral.html`.

---

## 2.2 Servidor (Vercel) y conexión con el SII
* **Límite de funciones:** el plan Hobby permite 12 funciones y `api/` tiene 9 (todo `.js` fuera de carpetas o archivos que empiezan con `_`; `api/pyme/[ruta].js` cuenta como una). Desde dic-2026, `checkout`, `download`, `flow-return` y `unlock` son una sola función, `api/tienda.js`: `vercel.json` reescribe cada URL de siempre (`/api/checkout`, etc.) a `/api/tienda?tienda=<ruta>` y los manejadores viven en `api/_tienda/`. `flow-confirm` (aviso de Flow) y `alertas-cron` siguen aparte a propósito. Antes de agregar una función, pensar si cabe en un enrutador existente (`api/pyme/[ruta].js` o `api/tienda.js`); los módulos auxiliares van en carpetas `_` (`api/_pyme/`, `api/_estudio/`, `api/_tienda/`, `api/_assets/`). `node tools/test_tienda_rutas.js` cuenta las funciones y revisa las reescrituras.
* **Proxy del SII Gateway (`api/studio-proxy.js`):** reenvía a `connect.calculolaboral.cl` con `SII_GATEWAY_API_KEY`, que nunca llega al navegador. Está **cerrado por defecto**: toda llamada reenviada exige la sesión del Asistente Pyme (cookie `cl_pyme`, la de `/app`) o una `cl_studio_session` firmada con `APP_SESSION_SECRET` que traiga `accountId`; sin sesión responde 401 y la Suite queda en modo demo local con su propio acceso por correo en Conexiones (`POST /api/pyme/entrar` con `destino: 'suite'`: el correo y la confirmación dicen «Suite Contadores» y al confirmar se vuelve a `/demo-contadores`; es la misma cuenta del Asistente). Los destinos de vuelta son una lista cerrada (`DESTINOS` en `api/_pyme/rutas.js`), nunca una URL del navegador. Para probar todo en local sin correos ni SII real: `node tools/dev_pyme.js` (imprime el enlace y simula el Gateway; `/__dev/gateway` muestra lo guardado). La cuenta del Gateway (`x-account-id`) es siempre la de la sesión, la misma que usan las rutas `/api/pyme/sii-*`: cada estudio ve solo sus empresas y no existe cuenta común. Las escrituras exigen `Origin` propio y pasan por el límite por hora de la cuenta. Pruebas: `node tools/test_studio_proxy.js`. **Prohibido** volver a abrirlo sin sesión o con una cuenta compartida, aunque sea "solo lectura" o para una demo: la clave del Gateway permite crear tokens MCP, borrar empresas y sincronizar.
* **Estudio de la Suite en la cuenta:** con sesión, la Suite guarda sola todo el estudio (empresas, trabajadores, bandeja y primeros pasos) en `GET|PUT /api/pyme/estudio` (`{ suite }`), dentro de la fila cifrada de `estudios` (migración 007, atada a la cuenta, máximo 2 MB, se borra con la cuenta). El PUT reemplaza solo `suite` y conserva el resto de la fila (configuración de webhooks del Gateway). Guarda 2,5 s después de cada cambio y como máximo una vez cada 15 s (límite de 300 escrituras por hora por cuenta); no deja actividad por guardado. Si dos pestañas editan a la vez, gana el último guardado. Pruebas: `node tools/test_suite_estudio.js`.
* **RCV desde el SII en la Suite:** `js/suite_v2_sii.js` (pruebas: `node tools/test_suite_sii.js`). Al entrar a una empresa propia sin RCV del mes, la Suite busca la empresa en el Gateway por RUT y lee el espejo (`GET /accounting/{id}/rcv`). Si le faltan compras, ventas o ambas, encola solo lo que falta (`RCV_COMPRAS`, `RCV_VENTAS`), espera los jobs y vuelve a leer, como máximo una vez por empresa y mes cada 6 h (`c.rcv.siiSyncAt`): cada sync entra al SII con la clave del cliente. El botón «Actualizar desde el SII» pide las dos aunque el espejo tenga datos, como máximo cada 2 min. Un lado vacío solo cuenta como «sin movimientos» si su job tuvo número y terminó `COMPLETED`; si no, el resultado es parcial y el F29 no se toca (nunca un 0 falso). La Suite guarda un solo F29 por empresa, así que la lectura automática solo corre en el mes que se declara (el anterior al de hoy) y traer otro mes a mano pide confirmación. Los meses del selector (`PERIODS` en `js/suite_v2.js`) van de septiembre 2026 a diciembre 2027 y la Suite abre en el mes que se declara; antes de enero de 2028 hay que subir el año final o la lectura automática deja de correr. El plazo de 8 días de cada acuse se recalcula al entrar a la empresa. En el estudio se guardan solo los totales y las compras por acusar (máximo 100), nunca el RCV completo (tope de 2 MB). Los acuses de documentos del SII se hacen en sii.cl: **prohibido** marcarlos como acusados en la Suite sin enviarlos de verdad (`POST /rcv/acuse`).
* **Publicación:** `main` se publica sola en Vercel. Antes de subir, `git fetch` y fusionar `main`: varias personas y agentes empujan directo.

---

## 3. Checklist Pre-Despliegue para Nuevas Páginas
Antes de dar por terminada la creación de cualquier página o herramienta:
- [ ] ¿El header tiene el logotipo oficial con el SVG de la balanza?
- [ ] ¿El header es el de `index.html` (fondo blanco, Simulador Finiquito, Herramientas, Guías, Portal Empleadores, Contacto y `#mobile-drawer`) con las reglas CSS que cierran los menús?
- [ ] ¿La franja superior de indicadores es la de `index.html` (eslogan `hidden sm:flex`, `uf-value`/`utm-value` y `indicators.js` cargado)?
- [ ] ¿El footer es el curvado verde `.teal-footer-curve` (`#00382E`) idéntico al de `index.html`, con las 4 columnas oficiales?
- [ ] ¿Todo cobro pasa por `CLCheckout.buyKit` (API de Flow, sin botones `flow.cl/btn.php`) y la página carga `js/checkout_consent.js`? ¿Ningún contenido pagado se desbloquea o descarga sin firma del servidor?
- [ ] ¿Los textos de venta cumplen la sección 2.1 (sin "oficial", sin abogados, sin precios tachados, contenido real del kit)? ¿El precio mostrado es el de `api/_flow.js`?
- [ ] ¿Enlaza `polish.css` (que trae `tokens.css`) y `motion.js`, el fondo del body es canvas `#F8FAF9` y no tiene clases `sky/blue/indigo/violet/purple/orange`?
- [ ] ¿Si toca `api/`, sigue habiendo 12 funciones o menos (sección 2.2, `node tools/test_tienda_rutas.js`)?
- [ ] ¿Se añadió la página a `sitemap.xml` con su respectiva prioridad?
- [ ] ¿Se verificó en vista desktop (1200px) y móvil (390px)?
