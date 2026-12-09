import test from 'node:test';
import assert from 'node:assert/strict';
import { contexto, construir, chequear, tramosDe } from '../scripts/builds/revisar.mjs';

const ctx = contexto();
const CI = ctx.hunts.get('claustrophobic-inferno');

test('la build calculada de Claustrophobic Inferno a 600 no tiene avisos', () => {
    for (const [voc, tipo] of [['knight', 'sword'], ['knight', 'axe'], ['knight', 'club'], ['paladin'], ['sorcerer'], ['druid'], ['monk']])
        for (const modo of ['solo', 'party']) {
            const b = construir(ctx, { hunt: CI, voc, tramo: 600, tipo, modo });
            assert.deepEqual(chequear(b), [], `${voc} ${tipo || ''} ${modo}`);
        }
});

test('Soulcutter en Claustrophobic Inferno genera aviso', () => {
    const b = construir(ctx, { hunt: CI, voc: 'knight', tramo: 600, tipo: 'sword', modo: 'solo' });
    const soul = ctx.P.arma('Soulcutter');
    const mala = { ...b, armas: [{ a: soul, ef: ctx.B.efectividad(b.an, 'death'), pts: 0 }, ...b.armas], arma: soul };
    const avisos = chequear(mala);
    assert.equal(avisos.length, 1);
    assert.match(avisos[0], /Soulcutter/);
});

test('aviso si lo que más pega no tiene protección en el set', () => {
    const b = construir(ctx, { hunt: CI, voc: 'knight', tramo: 600, tipo: 'sword', modo: 'solo' });
    const sinRes = { ...b, eq: { ...b.eq, totales: { ...b.eq.totales, res: {} } } };
    assert.ok(chequear(sinRes).some(a => /Fire|Death/.test(a)));
});

test('aviso si una pieza queda vacía habiendo candidatas', () => {
    const b = construir(ctx, { hunt: CI, voc: 'knight', tramo: 600, tipo: 'sword', modo: 'solo' });
    const vacia = { ...b, eq: { ...b.eq, set: { ...b.eq.set, helmet: null } } };
    assert.ok(chequear(vacia).some(a => /Helmet/.test(a)));
});

test('tramos desde el nivel de la hunt hasta 2000', () => {
    const t = tramosDe(CI, 'knight');
    assert.equal(t[0], 600);
    assert.equal(t[t.length - 1], 2000);
    assert.equal(tramosDe({ criaturas: [] }, 'knight')[0], 8); // sin nivel: desde el primero
});
