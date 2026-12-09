import test from 'node:test';
import assert from 'node:assert/strict';
import { leerDatos } from './cargar.mjs';

const H = new Map(leerDatos('hunts').hunts.map(h => [h.id, h]));

test('Secret Library separada en 4', () => {
    assert.deepEqual(H.get('secret-library').partes, ['secret-library-fire', 'secret-library-energy', 'secret-library-ice', 'secret-library-earth']);
    const f = H.get('secret-library-fire');
    assert.equal(f.n, 'Secret Library (Fire)');
    assert.equal(f.madre, 'secret-library');
    assert.ok(f.criaturas.includes('Burning Book'));
    assert.ok(!f.criaturas.includes('Cursed Book'));
});

test('las partes copian nivel y mapa de la madre', () => {
    const m = H.get('secret-library'), f = H.get('secret-library-fire');
    assert.deepEqual(f.lvl, m.lvl);
    assert.equal(f.mapa, m.mapa);
    assert.equal(f.ciudad, m.ciudad);
});

test('bosses de sección no entran', () => assert.ok(!H.get('secret-library-fire').criaturas.includes('Mazzinor')));

test('Ingol existe con nivel 300', () => {
    const i = H.get('ingol');
    assert.equal(i.lvl.knight, 300);
    assert.equal(i.lvl.mage, 300);
    assert.ok(i.criaturas.includes('Carnivostrich'));
});

test('zonas', () => {
    assert.equal(H.get('claustrophobic-inferno').zona, 'Soul War');
    assert.equal(H.get('jaded-roots').zona, 'Rotten Blood');
    assert.equal(H.get('crystal-enigma').zona, 'Gnomprona');
    assert.equal(H.get('great-pearl-fan-reef').zona, 'Marapur');
});

test('hunts sin separar quedan igual', () => assert.equal(H.get('cobra-bastion').partes, undefined));

test('secciones de bosses/raras/"And sometimes" quedan como ocasionales', () => {
    assert.ok(H.get('muggy-plains').ocasionales.includes('Draptor'));
    assert.ok(H.get('cobra-bastion').ocasionales.includes('Clutter'));
    assert.ok(H.get('muggy-plains').criaturas.includes('Draptor')); // las otras herramientas la siguen viendo
});

test('"Bog Raider Area" no es una sección de raid', () =>
    assert.ok(!(H.get('alchemist-quarter').ocasionales || []).includes('Spit Nettle')));
