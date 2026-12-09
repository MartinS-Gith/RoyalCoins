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

/* ---------- Task 6: arma por vocación, munición, spells e imbuement de daño ---------- */

const P = cargarMotor('js/herramientas/proficiency-motor.js', 'RTProficiency');
P.usar(leerDatos('proficiency'));
const armas = (voc, o) => P.armasPara(voc, o);
const ARMA = (n) => P.arma(n);

test('knight 600 Claustrophobic Inferno no recibe arma de muerte', () => {
    const an = B.analizar(H.get('claustrophobic-inferno'), CRI);
    const [g] = B.elegirArma(an, { vocacion: 'knight', level: 600, tipo: 'sword' }, armas('knight', { level: 600, tipo: 'sword', manos: 1 }));
    assert.notEqual(g.a.dano, 'death');
    assert.ok(g.ef >= 100);
});

test('Library Fire no recomienda fuego', () => {
    const an = B.analizar(H.get('secret-library-fire'), CRI);
    const [g] = B.elegirArma(an, { vocacion: 'knight', level: 400, tipo: 'sword' }, armas('knight', { level: 400, tipo: 'sword', manos: 1 }));
    assert.notEqual(g.a.dano, 'fire');
});

test('mages a 600 no bajan a armas de nivel 220', () => {
    const an = B.analizar(H.get('claustrophobic-inferno'), CRI);
    assert.equal(B.elementoSpells(an, 'sorcerer').el, 'energy');
    assert.equal(B.elementoSpells(an, 'druid').el, 'ice');
    assert.equal(B.elementoSpells(an, 'knight'), null);
    for (const v of ['sorcerer', 'druid']) {
        const [g] = B.elegirArma(an, { vocacion: v, level: 600 }, armas(v, { level: 600 }));
        assert.ok(g.a.lvl >= 400, `${v}: ${g.a.n} es de nivel ${g.a.lvl}`);
        assert.ok(B.bonusMagicos(g.a.atr).ml >= 4);
    }
});

test('bonusMagicos', () => {
    assert.deepEqual(plano(B.bonusMagicos('magic level +4, ice magic level +1, earth magic level +1')), { ml: 4, ice: 1, earth: 1 });
    assert.deepEqual(plano(B.bonusMagicos('healing magic level +2')), { ml: 0, healing: 2 });
    assert.deepEqual(plano(B.bonusMagicos(undefined)), { ml: 0 });
});

test('munición', () => {
    assert.equal(B.municionPara({ sub: 'bow' }, 8), 'Arrow');
    assert.equal(B.municionPara({ sub: 'crossbow' }, 160), 'Spectral Bolt');
    assert.equal(B.municionPara({ sub: 'bow' }, 149), 'Crystalline Arrow');
    assert.equal(B.municionPara({ sub: 'throw' }, 300), null);
    assert.equal(B.municionPara(null, 300), null);
});

test('tramo 8 no revienta en ninguna vocación', () => {
    const an = B.analizar(H.get('carlin-graveyard'), CRI);
    for (const v of ['knight', 'paladin', 'sorcerer', 'druid', 'monk'])
        assert.ok(Array.isArray(B.elegirArma(an, { vocacion: v, level: 8, tipo: 'sword' }, armas(v, { level: 8 }))));
    assert.equal(B.elegirArma(an, { vocacion: 'knight', level: 8 }, []).length, 0);
});

test('paladin: sin arrojadizas y prioriza nivel', () => {
    const an = B.analizar(H.get('claustrophobic-inferno'), CRI);
    const lista = B.elegirArma(an, { vocacion: 'paladin', level: 600 }, armas('paladin', { level: 600 }));
    assert.ok(lista.every(x => x.a.sub !== 'throw'));
    assert.ok(lista[0].a.lvl >= 500, lista[0].a.n);
});

test('monk puntúa por el elemento del bond', () => {
    const an = B.analizar(H.get('claustrophobic-inferno'), CRI);
    const [g] = B.elegirArma(an, { vocacion: 'monk', level: 600 }, armas('monk', { level: 600 }));
    assert.equal(g.ef, B.efectividad(an, g.a.bond || 'physical'));
    assert.ok(Math.abs(g.pts - g.a.atk * g.ef / 100) < 1e-9);
});

test('ajustes: arma fijada primero y filtro de elemento', () => {
    const an = B.analizar(H.get('claustrophobic-inferno'), CRI);
    const lista = armas('knight', { level: 600, tipo: 'sword', manos: 1 });
    const [fijada] = B.elegirArma(an, { vocacion: 'knight', level: 600, tipo: 'sword' }, lista, { arma: 'Soulcutter' });
    assert.equal(fijada.a.n, 'Soulcutter');
    const [fuego] = B.elegirArma(an, { vocacion: 'knight', level: 600, tipo: 'sword' }, lista, { elementoArma: 'fire' });
    assert.equal(fuego.a.dano, 'fire');
});

test('imbuement de daño', () => {
    const an = B.analizar(H.get('claustrophobic-inferno'), CRI);
    // Los imbuements de daño convierten solo la parte física: en un arma casi toda elemental, Strike
    assert.equal(B.imbuementDano(an, ARMA('Naga Sword'), 'knight'), 'strike');
    // Arma física: el elemento que más le duele a la hunt si supera a Physical (hielo 122% > físico 93%)
    assert.equal(B.imbuementDano(an, ARMA('Falcon Longsword'), 'knight'), 'frost');
    assert.equal(B.imbuementDano(an, ARMA('Grand Sanguine Crossbow'), 'paladin', 600), 'frost'); // Spectral Bolt
    // Con arco a 150+ va Diamond Arrow, que es de área: los imbuements de daño elemental no funcionan con ella
    assert.equal(B.imbuementDano(an, ARMA('Grand Sanguine Bow'), 'paladin', 600), 'strike');
    assert.equal(B.imbuementDano(an, ARMA('Grand Sanguine Bow'), 'paladin', 100), 'frost'); // Crystalline Arrow
    // Monk: los fists solo aceptan Venom (daño) o Punch; con bond elemental no hay parte física que convertir
    assert.equal(B.imbuementDano(an, ARMA('Soulkamas'), 'monk'), 'punch');
    assert.equal(B.imbuementDano(an, { tipo: 'fist', atk: 40, bond: 'physical' }, 'monk'), 'venom'); // earth 103% > físico 93%
    assert.equal(B.imbuementDano(an, ARMA('Grand Sanguine Coil'), 'sorcerer'), null);
    assert.equal(B.imbuementDano(an, null, 'knight'), null);
});

/* ---------- Task 9: reglas compartidas por la Guía y el reporte de revisión ---------- */

test('nivelHunt por vocación', () => {
    const h = { lvl: { knight: 100, paladin: 90, mage: 80 } };
    assert.equal(B.nivelHunt(h, 'knight'), 100);
    assert.equal(B.nivelHunt(h, 'druid'), 80);
    assert.equal(B.nivelHunt(h, 'monk'), 100); // sin dato de monk: el de knight
    assert.equal(B.nivelHunt({ lvl: { knight: 100, monk: 120 } }, 'monk'), 120);
    assert.equal(B.nivelHunt({}, 'knight'), null);
});

test('opciones de equipo según vocación y modo', () => {
    const an = { recibido: [{ el: 'fire', pct: 1 }, { el: 'death', pct: 0.6 }, { el: 'physical', pct: 0.5 }, { el: 'ice', pct: 0.3 }, { el: 'earth', pct: 0.1 }] };
    assert.deepEqual(plano(B.opcionesEquipo(an, { vocacion: 'knight', level: 600, modo: 'party', tipo: 'axe' }, null)),
        { vocacion: 'knight', level: 600, elementos: ['fire', 'death', 'physical'], prioridad: 'proteccion', arma: 'axe', mano: null });
    assert.equal(B.opcionesEquipo(an, { vocacion: 'druid', level: 600, modo: 'party' }).prioridad, 'ofensiva');
    assert.equal(B.opcionesEquipo(an, { vocacion: 'druid', level: 600, modo: 'solo' }).prioridad, 'equilibrio');
    assert.equal(B.opcionesEquipo(an, { vocacion: 'paladin', level: 600, modo: 'solo' }, { manos: 2 }).mano, 'quiver');
    assert.equal(B.opcionesEquipo(an, { vocacion: 'paladin', level: 600, modo: 'solo' }, { manos: 1 }).mano, 'shield');
    assert.deepEqual(plano(B.opcionesEquipo({ recibido: [] }, { vocacion: 'monk', level: 8, modo: 'solo' }).elementos), ['physical']);
});

test('protecciones: lo que pega aparte de Physical, en orden', () => {
    const an = { recibido: [{ el: 'physical', pct: 1 }, { el: 'fire', pct: 0.8 }, { el: 'death', pct: 0.4 }] };
    assert.deepEqual(plano(B.protecciones(an)), ['fire', 'death']);
});

/* ---------- Task 10: protección contra lo que más pega (regla repetida en el bloque 1) ---------- */

const E = cargarMotor('js/herramientas/equipo-motor.js', 'RTEquipo');
const ITEMS = leerDatos('equipo').items;
const eqDe = (id, voc, level, modo, fijos) => {
    const an = B.analizar(H.get(id), CRI);
    return { an, eq: B.equipoBuild(E, an, { vocacion: voc, level, modo }, null, ITEMS, fijos) };
};

test('equipoBuild cambia una pieza casi empatada por una que protege contra lo que más pega', () => {
    const { eq } = eqDe('drefia-wyrm-lair', 'druid', 100, 'party');
    assert.ok(eq.totales.res.death > 0);
    const cambio = Object.values(eq.set).find(s => s && s.proteccion);
    assert.equal(cambio.proteccion, 'death');
    assert.equal(cambio.item.n, 'Elven Amulet');
    assert.equal(cambio.reemplaza, 'Enchanted Werewolf Amulet');
    assert.equal(eq.recomendado[Object.keys(eq.set).find(k => eq.set[k] === cambio)].item.n, cambio.item.n);
});

test('equipoBuild: el cambio también vale para botas (Deeper Banuta, monk 200, Earth)', () => {
    const { eq } = eqDe('deeper-banuta', 'monk', 200, 'solo');
    assert.equal(eq.set.boots.item.n, 'Gnomish Footwraps');
    assert.equal(eq.set.boots.proteccion, 'earth');
    assert.ok(eq.totales.res.earth > 0);
});

test('equipoBuild no cambia un spellbook con slot (cubre Death con su imbuement) por uno sin slots', () => {
    const { an, eq } = eqDe('drefia-grim-reaper-dungeons', 'druid', 150, 'party');
    assert.equal(eq.set.mano.item.n, 'Book of Lies');
    assert.equal(B.imbuementsProteccion(an, eq.set).mano, 'death');
    assert.ok(!Object.values(eq.set).some(s => s && s.proteccion));
});

test('equipoBuild no toca la build si ya hay protección', () => {
    const an = B.analizar(H.get('claustrophobic-inferno'), CRI);
    const o = { vocacion: 'knight', level: 600, modo: 'solo', tipo: 'sword' };
    const base = E.recomendar(Object.assign(B.opcionesEquipo(an, o, null), { items: ITEMS, top: 3 }));
    const eq = B.equipoBuild(E, an, o, null, ITEMS);
    assert.deepEqual(Object.values(eq.set).map(s => s && s.item.n), Object.values(base.set).map(s => s && s.item.n));
});

test('equipoBuild respeta las piezas fijadas a mano', () => {
    const { eq } = eqDe('drefia-grim-reaper-dungeons', 'druid', 150, 'party', { mano: 'Book of Lies', amulet: 'Collar of Green Plasma', ring: 'Ring of Green Plasma', helmet: 'Yalahari Mask', armor: 'Furious Frock', legs: 'Gill Legs', boots: 'Make-Do Boots' });
    assert.equal(eq.set.mano.item.n, 'Book of Lies');
    assert.ok(!Object.values(eq.set).some(s => s && s.proteccion));
});

test('asegurarProteccion no cambia si la pieza que protege pierde más de 3 puntos', () => {
    const an = { recibido: [{ el: 'death', pct: 0.7 }] };
    const pieza = (n, score, res) => ({ item: { n, res }, score });
    const eq = {
        set: { amulet: pieza('A', 10, {}) }, recomendado: { amulet: pieza('A', 10, {}) },
        todos: { amulet: [pieza('A', 10, {}), pieza('B', 6.5, { death: 5 })] }, porSlot: { amulet: [pieza('A', 10, {}), pieza('B', 6.5, { death: 5 })] },
        totales: { res: {} }
    };
    const totales = (set) => ({ res: Object.values(set).reduce((r, s) => { for (const k in (s.item.res || {})) r[k] = (r[k] || 0) + s.item.res[k]; return r; }, {}) });
    assert.equal(B.asegurarProteccion(an, eq, totales).set.amulet.item.n, 'A');
    const cerca = { ...eq, todos: { amulet: [pieza('A', 10, {}), pieza('B', 7, { death: 5 })] } };
    const r = B.asegurarProteccion(an, cerca, totales);
    assert.equal(r.set.amulet.item.n, 'B');
    assert.equal(r.totales.res.death, 5);
    assert.equal(plano(r.porSlot.amulet.map(c => c.item.n)).join(), 'B,A');
});

/* ---------- Tasks 10–12: casos fijos de las builds revisadas a mano ---------- */

const REV = leerDatos('builds-revisadas');
const VOCS = ['knight', 'paladin', 'sorcerer', 'druid', 'monk'];

const BLOQUE_1 = ['cyclopolis', 'banuta', 'hero-cave', 'oramond-minotaur-camp', 'lich-hell', 'okolnir', 'drefia-wyrm-lair',
    'edron-lycanthropes-cave', 'hellgorge', 'warzone-4', 'northern-zao-plantations', 'deeper-banuta', 'razachai-main-area',
    'razachai-sewers', 'razachai-palace', 'ferumbras-citadel', 'glooth-bandit-hideouts', 'lower-roshamuul',
    'oramond-dungeon-set-up-a', 'oramond-dungeon-set-up-b', 'oramond-dungeon-set-up-c', 'drefia-grim-reaper-dungeons'];

test('bloque 1 (hasta 200): revisado para las 5 vocaciones, y Edron Lycanthropes da arma de fuego al knight 300', () => {
    for (const id of BLOQUE_1) {
        assert.ok(H.get(id), id);
        for (const v of VOCS) assert.ok(B.revision(REV, id, v).revisada, `${id} ${v}`);
    }
    const an = B.analizar(H.get('edron-lycanthropes-cave'), CRI);
    const [g] = B.elegirArma(an, { vocacion: 'knight', level: 300, tipo: 'sword' }, P.armasPara('knight', { level: 300, tipo: 'sword', manos: 1 }), B.ajustesPara(REV, 'edron-lycanthropes-cave', 'knight', 300, 'sword'));
    assert.equal(g.a.dano, 'fire');
});

const BLOQUE_2 = ['asura-palace', 'hyaena-lairs', 'roshamuul-prison', 'upper-roshamuul', 'guzzlemaw-valley', 'falcon-bastion',
    'asura-vaults', 'issavi-sewers', 'cobra-bastion', 'secret-library-fire', 'secret-library-energy', 'secret-library-ice',
    'secret-library-earth', 'grounds-of-fire', 'ingol', 'great-pearl-fan-reef', 'temple-of-the-moon-goddess', 'bulltaur-lair',
    'iksupan-waterways'];

test('bloque 2 (200–500): revisado para las 5 vocaciones, y el knight solo de Hyaena Lairs y Roshamuul Prison lleva protección de Death en el escudo', () => {
    for (const id of BLOQUE_2) {
        assert.ok(H.get(id), id);
        for (const v of VOCS) assert.ok(B.revision(REV, id, v).revisada, `${id} ${v}`);
    }
    for (const [id, tramo] of [['hyaena-lairs', 200], ['hyaena-lairs', 250], ['roshamuul-prison', 250]]) {
        // Sin ajuste a mano: la armadura (Earthheart) no tiene slots, así que el escudo lleva la protección de Death
        const ajuste = B.ajustesPara(REV, id, 'knight', tramo, 'sword');
        assert.deepEqual(plano(ajuste.piezas), {}, `${id} ${tramo} sin piezas fijas`);
        const an = B.analizar(H.get(id), CRI, ajuste.excluir);
        const eq = B.equipoBuild(E, an, { vocacion: 'knight', level: tramo, modo: 'solo', tipo: 'sword' }, null, ITEMS, ajuste.piezas);
        assert.equal(B.imbuementsProteccion(an, eq.set).mano, 'death', `${id} ${tramo}`);
    }
});

const BLOQUE_3 = ['claustrophobic-inferno', 'ebb-and-flow', 'furious-crater', 'rotten-wasteland', 'mirrored-nightmare',
    'monster-graveyard', 'crystal-enigma', 'sparkling-pools', 'podzilla', 'darklight-core', 'jaded-roots', 'gloom-pillars',
    'putrefactory', 'azzilon-castle', 'crimson-court', 'asura-citadel'];

test('bloque 3 (500+): revisado para las 5 vocaciones, y el knight 600 de Claustrophobic Inferno usa arma de hielo', () => {
    for (const id of BLOQUE_3) {
        assert.ok(H.get(id), id);
        for (const v of VOCS) assert.ok(B.revision(REV, id, v).revisada, `${id} ${v}`);
    }
    for (const tipo of ['sword', 'axe', 'club']) {
        const an = B.analizar(H.get('claustrophobic-inferno'), CRI);
        const [g] = B.elegirArma(an, { vocacion: 'knight', level: 600, tipo }, P.armasPara('knight', { level: 600, tipo, manos: 1 }), B.ajustesPara(REV, 'claustrophobic-inferno', 'knight', 600, tipo));
        assert.equal(g.a.dano, 'ice', tipo);
    }
});

/* ---------- Revisión final: arreglos ---------- */

test('imbuementsProteccion: con armadura sin slots, el escudo/spellbook protege contra lo que más pega', () => {
    const an = { recibido: [{ el: 'physical', pct: 1 }, { el: 'earth', pct: 0.33 }, { el: 'fire', pct: 0.05 }] };
    const pieza = (imb, slot) => ({ item: { n: 'x', imb, slot } });
    assert.deepEqual(plano(B.imbuementsProteccion(an, { armor: pieza(0, 'armor'), mano: pieza(1, 'shield') })), { armor: null, mano: 'earth' });
    assert.deepEqual(plano(B.imbuementsProteccion(an, { armor: pieza(2, 'armor'), mano: pieza(1, 'shield') })), { armor: 'earth', mano: 'fire' });
    assert.deepEqual(plano(B.imbuementsProteccion(an, { mano: pieza(1, 'spellbook') })), { armor: null, mano: 'earth' });
    assert.deepEqual(plano(B.imbuementsProteccion(an, { armor: pieza(0, 'armor'), mano: pieza(1, 'quiver') })), { armor: null, mano: null });
    assert.ok(B.cubiertoPorImbuement(an, { armor: pieza(0, 'armor'), mano: pieza(1, 'shield') }, 'earth'));
});

test('Banuta knight 200 solo: con Earthheart (sin slots) el escudo lleva protección de Earth, y Hyaena Lairs queda cubierta sin Ratguard', () => {
    const { an, eq } = eqDe('banuta', 'knight', 200, 'solo');
    assert.equal(B.imbuementsProteccion(an, eq.set).mano, 'earth');
    const h = eqDe('hyaena-lairs', 'druid', 150, 'party');
    assert.ok(B.cubiertoPorImbuement(h.an, h.eq.set, 'death') || h.eq.totales.res.death > 0);
});

test('asegurarProteccion no deja en negativo otro elemento protegido que estaba en 0 o más', () => {
    const an = { recibido: [{ el: 'physical', pct: 1 }, { el: 'earth', pct: 0.43 }, { el: 'fire', pct: 0.25 }] };
    const pieza = (n, score, res) => ({ item: { n, res, imb: 0, slot: 'armor' }, score });
    const fire = pieza('Fireheart', 10, { fire: 8 }), earthMala = pieza('Earthheart', 9, { earth: 8, fire: -8 }), earthBuena = pieza('Leaf', 7.5, { earth: 5 });
    const totales = (set) => ({ res: Object.values(set).reduce((r, s) => { for (const k in (s.item.res || {})) r[k] = (r[k] || 0) + s.item.res[k]; return r; }, {}) });
    const eq = (todos) => ({ ctx: { elementos: ['physical', 'earth', 'fire'] }, set: { armor: fire }, recomendado: { armor: fire }, todos: { armor: todos }, porSlot: { armor: todos }, totales: totales({ armor: fire }) });
    assert.equal(B.asegurarProteccion(an, eq([fire, earthMala]), totales).set.armor.item.n, 'Fireheart');
    assert.equal(B.asegurarProteccion(an, eq([fire, earthMala, earthBuena]), totales).set.armor.item.n, 'Leaf');
});

test('la marca "Revisada a mano" solo vale desde el tramo del nivel de la hunt', () => {
    const rev = { hunts: { 'claustrophobic-inferno': { revisadas: ['knight'] } } };
    const ci = H.get('claustrophobic-inferno');
    assert.equal(B.primerTramo(ci, 'knight'), 600);
    assert.equal(B.primerTramo({ criaturas: [] }, 'knight'), 8);
    assert.equal(B.revision(rev, ci.id, 'knight', 600, ci).revisada, true);
    assert.equal(B.revision(rev, ci.id, 'knight', 2000, ci).revisada, true);
    assert.equal(B.revision(rev, ci.id, 'knight', 8, ci).revisada, false);
    assert.equal(B.revision(rev, ci.id, 'knight', 550, ci).revisada, false);
    assert.equal(B.revision(rev, ci.id, 'knight').revisada, true); // sin tramo: la hunt + vocación
});
