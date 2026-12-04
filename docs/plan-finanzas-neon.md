# Plan: finanzas del Asistente Pyme en Neon

Estado: propuesta, sin construir (4-dic-2026). Necesita el visto bueno del dueño y una migración que el dueño aplica en Neon.

## 1. El problema

Flujo de caja, Cobranzas, Cuentas por pagar, Conciliación bancaria y Mi Contador guardan todo en el navegador, no en Neon. Lo hace `js/pyme_finanzas.js`, en `localStorage`, con la clave `cl_pyme_finanzas_v1` (un objeto por empresa). Eso implica:

- **Otro computador o celular:** la persona no ve sus facturas, pagos, cartolas ni conciliaciones.
- **Borrar los datos del navegador:** se pierde todo, sin respaldo.
- **«Descargar mis datos»:** no los incluye.
- **«Eliminar mi cuenta»:** no los borra; quedan en ese navegador.
- **Sin cifrar:** el resto del asistente se cifra antes de guardarse; esto queda en claro en el disco del usuario.
- **Política de Privacidad, sección 10 (Asistente Laboral Pyme):** dice que se guarda en la base de datos «la información que ingreses» y lista qué se cifra. Las finanzas no están en esa lista y no van a la base. La sección 7 (sitio general) dice además que `localStorage` se usa solo para preferencias de visualización.
- **No se puede medir:** desde Neon no hay forma de saber cuántas cuentas usan estas secciones ni cuántas perderían datos.

Lo que hoy se guarda por empresa:
- `estudio` (nombre del estudio, contador, correo, teléfono) y `cuentaCobro` (banco, tipo y número de cuenta, correo, enlace de pago).
- `regimen` tributario y `proveedoresBanco` (cómo se llama cada proveedor en la cartola).
- `periodos[AAAA-MM]`: `cobranzas`, `pagos`, `movimientos` de la cartola, saldo inicial y último saldo de la cartola, `obligacionesConciliadas` y `puenteLocal` (resumen F29, cierre tributario y pedidos de reapertura).

Además, el puente con la Suite (`cl-suite-contable`) lo lee solo este archivo. La Suite v2 ya guarda su estudio en Neon (`/api/pyme/estudio`), así que ese puente solo funciona en el mismo navegador y con datos de la Suite antigua.

## 2. Propuesta

### Base (migración `016_finanzas.sql`, la aplica el dueño)
Una tabla nueva, con una fila por empresa y mes, cifrada como `meses`:

```sql
CREATE TABLE IF NOT EXISTS finanzas (
    empresa_id      uuid NOT NULL REFERENCES empresas (id) ON DELETE CASCADE,
    periodo         text NOT NULL,            -- 'AAAA-MM', o 'base' para estudio, cuentaCobro, régimen y proveedores
    datos_cifrados  bytea NOT NULL,
    version_clave   smallint NOT NULL,
    actualizado     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT finanzas_periodo CHECK (periodo = 'base' OR periodo ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    PRIMARY KEY (empresa_id, periodo)
);
```

- **Por qué una tabla propia y no dentro de la empresa:** las cartolas traen cientos de movimientos por mes. Si todo va en la fila de la empresa, cada guardado reescribe años de datos y cualquier edición de la empresa los arrastra.
- **Borrado:** con `ON DELETE CASCADE` se borra al borrar la empresa o la cuenta, sin código extra.
- **Tope por fila:** 512 KB cifrados por mes, con un mensaje claro si una cartola lo supera.

### Servidor (sin funciones nuevas en Vercel)
Dentro de `api/pyme/[ruta].js`, en `api/_pyme/datos.js`:
- `GET /api/pyme/finanzas?desde=AAAA-MM&hasta=AAAA-MM`: devuelve la fila `base`, los meses del rango (máximo 12) y `usaFinanzas`.
- `PUT /api/pyme/finanzas { periodo, datos, actualizado }`: reemplaza ese mes (o `base`), con validación de forma, tope de tamaño y el control de la fecha `actualizado` para no pisar cambios de otro dispositivo.
- **Permisos:** `ver` para leer y `ficha_editar` para escribir, declarados en `permisos.js` (la prueba de permisos lo exige).
- **Escrituras:** pasan por el límite por hora de la cuenta. El navegador junta los cambios y guarda unos segundos después de cada uno, como la Suite (2,5 s, máximo una vez cada 15 s).
- **Respaldo y actividad:** «Descargar mis datos» incluye todas las filas. La actividad registra subir una cartola o cerrar un mes, nunca montos.

### Navegador (`js/pyme_finanzas.js`)
- **Las lecturas hoy son instantáneas** y varias corren en cada cambio de pantalla (`actualizarInsigniasYBanner`, `tieneDatos` del menú). Por eso no basta con cambiar `leerAlmacenRaiz` y `guardarAlmacenRaiz`: se carga una copia en memoria antes de dibujar y todo lee de esa copia.
- **Qué se carga:** al entrar a la empresa, la fila `base` y los meses que mira el flujo de caja (el actual y los 5 anteriores), con un `GET /api/pyme/finanzas?desde=AAAA-MM&hasta=AAAA-MM`. Un mes más antiguo se pide al abrirlo. Para el menú, el servidor responde además si la empresa tiene alguna fila (`usaFinanzas`), sin leer todo.
- **Al guardar,** se cambia la copia en memoria al instante y se manda el mes al servidor. Si falla, se avisa y se reintenta.
- **Dos dispositivos con el mismo mes abierto:** cada fila lleva su fecha `actualizado`. El PUT la manda de vuelta; si en Neon hay una más nueva, responde 409 y la pantalla dice «Este mes cambió en otro dispositivo», con la opción de recargar. Así no se pisa una cartola subida en otro lado.
- El ejemplo sigue en memoria, como hoy.

### Traer lo que ya está en cada navegador (una sola vez)
Al entrar, si el navegador tiene `cl_pyme_finanzas_v1` para esa empresa:
1. **Si Neon no tiene nada para esa empresa:** se sube todo y se avisa «Copiamos a tu cuenta las finanzas que estaban en este navegador».
2. **Si Neon ya tiene datos** (porque se subió desde otro computador): no se mezcla solo. Se ofrece «Este navegador tiene otros datos de finanzas: usar los de tu cuenta / reemplazarlos con los de este navegador», con la cantidad de facturas y movimientos de cada lado.
3. **Después de subir con éxito:** se borra la copia local de esa empresa.

Se sube por mes, para no chocar con el tope de tamaño.

### Puente con la Suite
Mi Contador lee el cierre y el resumen F29 desde el estudio guardado en Neon (`GET /api/pyme/estudio`) cuando la cuenta tiene uno, en vez de `cl-suite-contable`. Si no hay estudio, queda como hoy, con el resumen local.

## 3. Orden y tamaño

1. Migración, servidor y pruebas (`tools/test_pyme_finanzas.js` y permisos), con la base en memoria de `tools/dev_pyme.js`.
2. Navegador: lectura y escritura por la API, con la carga y los errores a la vista.
3. Subida única desde el navegador y el aviso cuando hay dos versiones.
4. Puente con la Suite.
5. Textos: Política de Privacidad (qué se guarda y dónde) y la ayuda de cada sección.

Es bastante más grande que el modo Pyme (estimación gruesa: varios días de trabajo con pruebas). Los pasos 1 a 3 van juntos en una entrega, porque publicar el servidor sin la subida dejaría a cada usuario con dos copias distintas.

## 4. Decisiones del dueño

- **Aplicar la migración `016_finanzas.sql` en Neon,** antes de publicar el código (Claude no maneja la cadena de conexión de producción).
- **Qué hacer con las dos versiones:** preguntar, como propone el punto 2, o que gane siempre la de la cuenta.
- **Política de Privacidad:** si se ajusta el texto de la sección 7 ahora, mientras esto no está construido.
