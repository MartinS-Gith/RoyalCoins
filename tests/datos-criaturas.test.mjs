import test from 'node:test';
import assert from 'node:assert/strict';
import { leerDatos } from './cargar.mjs';

const C = new Map(leerDatos('criaturas').criaturas.map(c => [c.n, c]));

test('acepta modificadores dudosos', () => assert.equal(C.get('Corrupt Naga').mod.physical, 100));

test('sin ataques conocidos asume physical', () => {
    assert.deepEqual(C.get('Liodile').ataca, ['physical']);
    assert.equal(C.get('Liodile').atacaSupuesto, 1);
});

test('no toca ataques conocidos', () => assert.equal(C.get('Brachiodemon').atacaSupuesto, undefined));

test('holy 0% de Crystal Enigma se mantiene', () => assert.equal(C.get('Headpecker').mod.holy, 0));
