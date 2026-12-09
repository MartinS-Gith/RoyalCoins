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

/* Confirmado por Martin en la Task 4 (2026-12-09) */
test('Razachai en 3 partes', () => {
    assert.deepEqual(H.get('razachai').partes, ['razachai-main-area', 'razachai-sewers', 'razachai-palace']);
    const s = H.get('razachai-sewers');
    assert.equal(s.n, 'Razachai (Sewers)');
    assert.ok(s.criaturas.includes('Lancer Beetle'));
    assert.ok(!s.criaturas.includes('Lizard Legionnaire'));
});

test('Oramond Dungeon en 3 set-ups', () => {
    assert.deepEqual(H.get('oramond-dungeon').partes, ['oramond-dungeon-set-up-a', 'oramond-dungeon-set-up-b', 'oramond-dungeon-set-up-c']);
    const a = H.get('oramond-dungeon-set-up-a');
    assert.equal(a.n, 'Oramond Dungeon (Set-up A: Golems)');
    assert.ok(a.criaturas.includes('Glooth Golem'));
    assert.ok(!a.criaturas.includes('Demon'));
});

test('Radiant Regular y Devoted con su nivel', () => {
    for (const id of ['radiant-skyhold', 'radiant-ascendancy']) {
        assert.deepEqual(H.get(id).partes, [id + '-regular', id + '-devoted']);
        assert.equal(H.get(id).lvl.knight, 800);
        const r = H.get(id + '-regular'), d = H.get(id + '-devoted');
        assert.equal(r.lvl.knight, 800);
        assert.equal(d.lvl.knight, 1000);
        assert.equal(d.lvl.mage, 1000);
        assert.ok(d.criaturas.every(n => n.startsWith('Devoted ')));
        assert.ok(r.criaturas.every(n => !n.startsWith('Devoted ')));
    }
});

test('Asura Palace no se separa', () => assert.equal(H.get('asura-palace').partes, undefined));

test('Demon Forge: solo la zona de caza cuenta', () => {
    const d = H.get('demon-forge');
    assert.ok(d.ocasionales.includes('Plaguesmith'));
    for (const n of ['Fire Devil', 'Fire Elemental', 'Hellfire Fighter']) assert.ok(!d.ocasionales.includes(n), n);
});

test('niveles puestos a mano', () => {
    for (const [id, lvl] of [['jaded-roots', 650], ['putrefactory', 650], ['azzilon-castle', 350], ['asura-citadel', 350],
        ['crimson-court', 20], ['warzone-1', 200], ['warzone-3', 300], ['warzone-6', 100]]) {
        assert.equal(H.get(id).lvl.knight, lvl, id);
        assert.equal(H.get(id).aprox, 1, id);
    }
});

test('las partes no heredan "partes" de la madre', () => {
    const conPartes = [...H.values()].filter(h => h.madre && h.partes).map(h => h.id);
    assert.deepEqual(conPartes, []);
});
