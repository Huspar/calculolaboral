-- Asistente Laboral Pyme · 016: finanzas de la empresa (flujo de caja, cobranzas, cuentas por pagar,
-- conciliación bancaria y Mi Contador), que hasta ahora vivían solo en el navegador (dic-2026).
--
-- Una fila por empresa y mes con todo lo del mes cifrado por la aplicación (facturas, pagos, movimientos de la
-- cartola, cierre), y una fila 'base' con lo que no depende del mes (estudio contable, cuenta de cobro, régimen y
-- nombres de proveedores en el banco). `revision` sube en cada guardado: el servidor solo acepta un cambio hecho
-- sobre la última revisión, para que dos dispositivos no se pisen.
--
-- Es aditiva: no toca ninguna tabla existente. El código que la usa funciona igual si todavía no se aplicó
-- (las finanzas siguen en el navegador hasta que exista). Borrar la empresa o la cuenta borra estas filas.

CREATE TABLE IF NOT EXISTS finanzas (
    empresa_id      uuid NOT NULL REFERENCES empresas (id) ON DELETE CASCADE,
    periodo         text NOT NULL,
    datos_cifrados  bytea NOT NULL,
    version_clave   smallint NOT NULL,
    revision        integer NOT NULL DEFAULT 1,
    actualizado     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT finanzas_periodo_formato CHECK (periodo = 'base' OR periodo ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    PRIMARY KEY (empresa_id, periodo)
);

COMMENT ON TABLE finanzas IS 'Finanzas del Asistente Pyme por empresa y mes (y fila base), cifradas por la aplicacion';
