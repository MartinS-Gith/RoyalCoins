import test from 'node:test';
import assert from 'node:assert/strict';
import { contexto, construir, chequear, tramosDe, leerArgs } from '../scripts/builds/revisar.mjs';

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

/* Set sin resistencias y con armadura/escudo sin slots: nada protege contra lo que pega */
const sinProteccion = (b) => {
    const sinSlots = (sel) => sel && { ...sel, item: { ...sel.item, imb: 0 } };
    return { ...b, eq: { ...b.eq, totales: { ...b.eq.totales, res: {} }, set: { ...b.eq.set, armor: sinSlots(b.eq.set.armor), mano: sinSlots(b.eq.set.mano) } } };
};

test('aviso si lo que más pega no tiene protección (ni piezas ni imbuement) y había una pieza que protegía', () => {
    const b = construir(ctx, { hunt: CI, voc: 'knight', tramo: 600, tipo: 'sword', modo: 'solo' });
    assert.ok(chequear(sinProteccion(b)).some(a => /Fire|Death/.test(a)));
});

test('el imbuement de protección de la armadura cuenta como protección', () => {
    const b = construir(ctx, { hunt: CI, voc: 'knight', tramo: 600, tipo: 'sword', modo: 'solo' });
    assert.ok(b.eq.set.armor.item.imb > 0);
    const soloImb = { ...b, eq: { ...b.eq, totales: { ...b.eq.totales, res: {} } } };
    assert.deepEqual(chequear(soloImb), []);
});

test('sin ninguna pieza candidata que proteja, no hay aviso', () => {
    const b = sinProteccion(construir(ctx, { hunt: CI, voc: 'knight', tramo: 600, tipo: 'sword', modo: 'solo' }));
    const sinCandidatas = { ...b, eq: { ...b.eq, todos: Object.fromEntries(Object.keys(b.eq.todos).map(k => [k, b.eq.todos[k].map(c => ({ ...c, item: { ...c.item, res: {} } }))])) } };
    assert.deepEqual(chequear(sinCandidatas).filter(a => /Pega/.test(a)), []);
});

test('un arma casi neutra (>= 95%) no avisa aunque otra rinda más', () => {
    const b = construir(ctx, { hunt: CI, voc: 'knight', tramo: 600, tipo: 'sword', modo: 'solo' });
    const casi = { ...b, armas: [{ ...b.armas[0], ef: 99 }, { ...b.armas[1], ef: 104 }] };
    assert.deepEqual(chequear(casi).filter(a => /Arma/.test(a)), []);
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

test('leerArgs: ids con y sin --salida (no se pierde el primero)', () => {
    assert.deepEqual(leerArgs(['cyclopolis']), { ids: ['cyclopolis'], salida: null });
    assert.deepEqual(leerArgs(['cyclopolis', 'banuta']), { ids: ['cyclopolis', 'banuta'], salida: null });
    assert.deepEqual(leerArgs(['cyclopolis', '--salida', 'r.md', 'banuta']), { ids: ['cyclopolis', 'banuta'], salida: 'r.md' });
    assert.deepEqual(leerArgs(['--salida', 'r.md', 'banuta']), { ids: ['banuta'], salida: 'r.md' });
});
