/**
 * GET /api/download?p=&o=&e=&sig=
 * Entrega el zip del kit solo con un enlace firmado por el servidor tras un pago
 * confirmado por Flow (ver _flow.js). Caduca a los 30 dias.
 */
const { PRODUCTS, verifyDownload } = require('../_flow');

module.exports = (req, res) => {
    const q = req.query || {};
    let ok = false;
    try {
        ok = verifyDownload({ p: q.p, o: q.o, e: q.e, sig: q.sig });
    } catch (err) {
        console.error('download:', err.message);
    }
    if (q.verify === '1') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'private, no-store');
        if (!ok) return res.status(403).json({ ok: false, error: 'Enlace de descarga no válido o vencido.' });
        const p = PRODUCTS[q.p];
        return res.status(200).json({ ok: true, product: q.p, filename: p ? p.filename : null });
    }
    if (!ok) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.status(403).send('Enlace de descarga no válido o vencido. Escríbenos a contacto@calculolaboral.cl con tu número de orden.');
    }
    const p = PRODUCTS[q.p];
    if (!p.zip) return res.status(404).send('Este producto no tiene archivo descargable.');
    const file = Buffer.from(p.zip(), 'base64');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${p.filename}"`);
    res.setHeader('Content-Length', String(file.length));
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).send(file);
};
