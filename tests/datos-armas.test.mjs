import test from 'node:test';
import assert from 'node:assert/strict';
import { leerDatos } from './cargar.mjs';

const A = new Map(leerDatos('proficiency').armas.map(a => [a.n, a]));

test('armas melee traen su daño elemental', () => {
    assert.deepEqual([A.get('Soulcutter').atk, A.get('Soulcutter').dano, A.get('Soulcutter').atkEl], [7, 'death', 45]);
    assert.deepEqual([A.get('Naga Sword').dano, A.get('Naga Sword').atkEl], ['ice', 44]);
    assert.deepEqual([A.get('Grand Sanguine Blade').dano, A.get('Grand Sanguine Blade').atkEl], ['fire', 46]);
    assert.equal(A.get('Falcon Longsword').dano, undefined); // física pura
});

test('wands mantienen damagetype', () => assert.equal(A.get('Soultainter').dano, 'death'));

test('fist trae bond', () => assert.ok(['physical', 'earth', 'energy'].includes(A.get('Soulkamas').bond)));
