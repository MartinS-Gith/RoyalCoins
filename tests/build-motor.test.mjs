import test from 'node:test';
import assert from 'node:assert/strict';
import { cargarMotor, leerDatos, plano } from './cargar.mjs';

const B = cargarMotor('js/herramientas/build-motor.js', 'RTBuild');
const H = new Map(leerDatos('hunts').hunts.map(h => [h.id, h]));
const CRI = new Map(leerDatos('criaturas').criaturas.map(c => [c.n, c]));

/* ---------- Task 5: tramos, análisis ponderado y ajustes ---------- */

test('tramos', () => {
    assert.equal(B.tramoDe(623), 600);
    assert.equal(B.tramoDe(650), 650);
    assert.equal(B.tramoDe(49), 8);
    assert.equal(B.tramoDe(5), 8);
    assert.equal(B.tramoDe(99999), 2000);
    assert.equal(B.tramoDe('abc'), 150);
    assert.equal(B.tramoDe('623'), 600);
    assert.equal(B.TRAMOS.length, 41);
    assert.equal(B.etiquetaTramo(600), '600–649');
    assert.equal(B.etiquetaTramo(8), '8–49');
    assert.equal(B.etiquetaTramo(2000), '2000+');
});

test('Claustrophobic Inferno: muerte mala, hielo buena', () => {
    const an = B.analizar(H.get('claustrophobic-inferno'), CRI);
    assert.ok(B.efectividad(an, 'death') < 50);
    assert.ok(B.efectividad(an, 'ice') > 115);
    assert.equal(an.ranking[0], 'holy');
});

test('pondera por frecuencia', () => {
    const an = B.analizar({ criaturas: ['A', 'B'] }, new Map([
        ['A', { n: 'A', mod: { fire: 100 }, ocur: 'Common' }],
        ['B', { n: 'B', mod: { fire: 0 }, ocur: 'Very Rare' }]]));
    assert.ok(Math.abs(an.debil.fire.prom - 100 / 1.05) < 0.01);
});

test('criaturas sin datos no rompen', () => {
    const an = B.analizar({ criaturas: ['X', 'Nadie'] }, new Map([['X', { n: 'X', mod: {} }]]));
    assert.equal(B.efectividad(an, 'ice'), 100);
    const vacia = B.analizar({ criaturas: ['Nadie'] }, new Map());
    assert.equal(B.efectividad(vacia, 'fire'), 100);
    assert.deepEqual(plano(vacia.ranking), []);
});

test('inmune mezclado con normales da número válido', () => {
    const an = B.analizar({ criaturas: ['Librarian', 'Burning Book'] }, CRI);
    assert.ok(Number.isFinite(an.debil.ice.prom) && an.debil.ice.prom > 0);
});

test('bosses, ocasionales y excluidas no cuentan', () => {
    const cri = new Map([
        ['A', { n: 'A', mod: { fire: 100 }, ataca: ['physical'] }],
        ['Jefe', { n: 'Jefe', boss: 1, mod: { fire: 0 }, ataca: ['fire'] }],
        ['Rara', { n: 'Rara', mod: { fire: 0 }, ataca: ['fire'] }],
        ['Otra', { n: 'Otra', mod: { fire: 0 }, ataca: ['fire'] }]]);
    const an = B.analizar({ criaturas: ['A', 'Jefe', 'Rara', 'Otra'], ocasionales: ['Rara'] }, cri, ['Otra']);
    assert.deepEqual(plano(an.cs.map(c => c.n)), ['A']);
    assert.equal(an.debil.fire.prom, 100);
    assert.deepEqual(plano(an.recibido), [{ el: 'physical', pct: 1 }]);
});

test('ajustes por tramo y tipo', () => {
    const R = { hunts: { h: { revisadas: ['knight'], nota: 'general', ajustes: [
        { voc: 'knight', desde: 600, hasta: 2000, tipo: 'sword', arma: 'Naga Sword', piezas: { helmet: 'X' } },
        { voc: 'knight', desde: 300, hasta: 599, nota: 'n', excluir: ['Y'] }] } } };
    assert.equal(B.ajustesPara(R, 'h', 'knight', 650, 'sword').arma, 'Naga Sword');
    assert.deepEqual(plano(B.ajustesPara(R, 'h', 'knight', 650, 'sword').piezas), { helmet: 'X' });
    assert.equal(B.ajustesPara(R, 'h', 'knight', 650, 'axe').arma, undefined);
    assert.equal(B.ajustesPara(R, 'h', 'knight', 300).nota, 'n');
    assert.deepEqual(plano(B.ajustesPara(R, 'h', 'knight', 300).excluir), ['Y']);
    assert.deepEqual(plano(B.ajustesPara(R, 'otra', 'knight', 300)), { excluir: [], piezas: {} });
    assert.deepEqual(plano(B.revision(R, 'h', 'knight')), { revisada: true, nota: 'general' });
    assert.deepEqual(plano(B.revision(R, 'h', 'druid')), { revisada: false, nota: null });
    assert.deepEqual(plano(B.revision(null, 'h', 'druid')), { revisada: false, nota: null });
});
