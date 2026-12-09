// Pruebas de la sugerencia de dominio mal escrito en los correos (js/origen.js): node tools/test_correo_sugerencia.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const codigo = fs.readFileSync(path.join(__dirname, '..', 'js', 'origen.js'), 'utf8');
const modulo = { exports: {} };
vm.runInNewContext(codigo, {
    module: modulo, window: {}, URL, URLSearchParams,
    location: { search: '', pathname: '/', hostname: 'calculolaboral.cl' },
    document: { referrer: '' },
    sessionStorage: { getItem: () => null, setItem: () => {} }
});
const { sugerir } = modulo.exports;

const casos = [
    ['ana@gmial.com', 'ana@gmail.com'],
    ['Ana.Perez@GMAIL.CON ', 'ana.perez@gmail.com'],
    ['pedro@hotmial.com', 'pedro@hotmail.com'],
    ['x@yahooo.com', 'x@yahoo.com'],
    ['x@outlok.com', 'x@outlook.com'],
    ['contacto@empresa.con', 'contacto@empresa.com'],
    ['ana@gmail.com', null],
    ['ana@hotmail.cl', null],      // existe en Chile
    ['ana@empresa.cl', null],
    ['ana@empresa.co', null],      // dominio de Colombia: no se toca
    ['sin-arroba', null],
    ['@gmial.com', null],
    ['', null]
];
casos.forEach(([entrada, esperado]) => assert.strictEqual(sugerir(entrada), esperado, entrada));
console.log(casos.length + ' casos correctos');
