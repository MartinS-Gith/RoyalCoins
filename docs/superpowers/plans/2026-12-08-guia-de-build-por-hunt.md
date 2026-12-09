# Guía de Build por hunt, sección y tramo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la Guía de Build recomiende arma, equipo e imbuements correctos para cada hunt (separada por sección) y cada tramo de 50 niveles, con ~50 hunts revisadas a mano.

**Architecture:** Se corrigen los datos en los scripts de `scripts/datos/` (armas con elemento, criaturas con ataques supuestos, hunts por sección + Ingol + zonas). La lógica pura de la build sale de `guia-de-build.js` a un motor nuevo `js/herramientas/build-motor.js` (`window.RTBuild`), igual que los otros motores, y se prueba con `node --test` cargándolo en un `vm`. Las correcciones a mano viven en `data/herramientas/builds-revisadas.json` y se aplican encima de la calculadora.

**Tech Stack:** JS vanilla en el navegador (IIFE + `window.RTxxx`), Node 25 para scripts y tests (`node:test`, `node:vm`), sin dependencias npm. Datos de TibiaWiki vía `api.php` con cache en `%TEMP%/rt-datos-cache`.

**Spec:** `docs/superpowers/specs/2026-12-08-guia-de-build-por-hunt-design.md`

## Global Constraints

- Sitio estático; todo corre en el navegador. Sin backend, sin npm, sin `package.json`.
- Español chileno en la UI; nombres del juego (items, criaturas, hunts, spells) en inglés tal cual.
- Commits solo con la identidad git de Martin. **Nunca** `Co-Authored-By`, "Generated with Claude Code" ni mención a Claude/Anthropic.
- No romper `?hunt=<id>` ni `#c=` compartidos, ni las otras herramientas que leen `hunts.json` (Buscador de Hunts, Spots para Tasks, Optimizador de Charms, Tier List).
- Regenerar datos en orden: `criaturas.mjs` → `hunts.mjs` → `proficiency.mjs` → `sprites.mjs`.
- Tramos: 8, 50, 100, …, 2000. El estado guarda el inicio del tramo; cualquier otro número se redondea hacia abajo (623 → 600; < 50 → 8; > 2000 → 2000).
- Peso por frecuencia: Common 1, Uncommon 0,5, Rare 0,2, Very Rare 0,05; sin dato = 1. Bosses fuera del análisis.
- Ingol: nivel 300 (confirmado por Martin). Cada parte de Soul War, Gnomprona, Rotten Blood y Secret Library es su propia hunt; **nada se fusiona**.
- "Revisada a mano" solo si se revisaron todos los tramos, sword/axe/club y solo/party de esa hunt + vocación.
- Cache-busting: al cambiar un `.js`/`.css`, subir su `?v=` en el HTML que lo carga.

## Review Focus

1. Estado viejo en `localStorage` o link con `l=623`, `l=5`, `l=99999` o `l=abc` → la guía abre en el tramo redondeado (600 / 8 / 2000 / 150 por defecto), sin romperse. *(test en Task 5)*
2. `?hunt=secret-library` (hunt madre ya separada) o un id inexistente → la guía muestra el selector de secciones o ignora el id; nunca pantalla en blanco. *(verificación en Task 7)*
3. Hunt cuyas criaturas no tienen modificadores o no están en `criaturas.json` → `analizar` devuelve neutros (100%) y elige arma igual, sin `NaN`. *(test en Task 5)*
4. Tramo 8 para cualquier vocación → arma, munición (Arrow/Bolt) y equipo salen o se muestra "nada que calce", sin excepción. *(test en Task 6)*
5. Monstruos inmunes (0% en todo, como Librarian) mezclados con normales → los promedios ponderados siguen siendo números válidos y el inmune no hace caer todo a 0. *(test en Task 5)*

---

### Task 1: Arnés de tests y armas con elemento

**Files:**
- Create: `tests/cargar.mjs`, `tests/datos-armas.test.mjs`
- Modify: `scripts/datos/proficiency.mjs:320-335` (lectura del Infobox Object)
- Regenerate: `data/herramientas/proficiency.json`
- Modify: `docs/superpowers/specs/2026-12-08-guia-de-build-por-hunt-design.md` (resultado de la investigación del bond)

**Interfaces:**
- Produces: `cargarMotor(rutaRelativa: string, global: string, extras?: object) -> object` en `tests/cargar.mjs` (lee el `.js` del navegador, lo ejecuta en `vm.createContext({ window: {...extras}, console })` y devuelve `ctx.window[global]`). `leerDatos(nombre: string) -> object` (lee `data/herramientas/<nombre>.json`).
- Produces (datos): cada arma puede traer `dano` (elemento), `atkEl` (número) y, en fist, `bond` (`'physical'|'earth'|'energy'|…`).

- [ ] **Step 1: Investigar qué hace el `elementalbond` del monk.** Leer en TibiaWiki (`api.php?action=parse&page=Monk` y la página del arma `Soulkamas`, más cualquier página "Elemental Bond") qué convierte el bond. Escribir el hallazgo y la regla elegida en la sección 4 del spec (bullet Monk). Si no queda claro, la regla es la del spec: el bond es el elemento del daño del arma.

- [ ] **Step 2: Escribir el test que falla** `tests/datos-armas.test.mjs`:

```js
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
```

- [ ] **Step 3: Correr y ver que falla.** `node --test tests/` → FAIL en `Soulcutter` (`dano` undefined).

- [ ] **Step 4: Implementar** en `proficiency.mjs`: por cada `fire|ice|energy|earth|death|holy` leer `p[<el>_attack]`; si hay número, `a.dano = el; a.atkEl = n` (si `damagetype` existe, gana `damagetype`). Leer `p.elementalbond` → `a.bond` en minúsculas. Crear `tests/cargar.mjs`.

- [ ] **Step 5: Regenerar y pasar.** `node scripts/datos/proficiency.mjs` y luego `node --test tests/` → PASS. Revisar en el log que ≥ 150 armas melee tengan `dano`.

- [ ] **Step 6: Commit.** `git add tests scripts/datos/proficiency.mjs data/herramientas/proficiency.json docs/superpowers/specs && git commit -m "Datos: daño elemental de armas melee y bond de armas de monk"`

---

### Task 2: Criaturas con modificadores dudosos y ataque supuesto

**Files:**
- Modify: `scripts/datos/criaturas.mjs:48-53` (`modificador`) y `:157-158` (ataques)
- Regenerate: `data/herramientas/criaturas.json` (y lo que el script escriba junto, p. ej. `loot.json`)
- Create: `tests/datos-criaturas.test.mjs`

**Interfaces:**
- Produces (datos): criatura con `ataca: ['physical']` y `atacaSupuesto: 1` cuando la wiki no trae ataques y no es boss. Modificadores con `?` se guardan como número.

- [ ] **Step 1: Test que falla:**

```js
const C = new Map(leerDatos('criaturas').criaturas.map(c => [c.n, c]));
test('acepta modificadores dudosos', () => assert.equal(C.get('Corrupt Naga').mod.physical, 100));
test('sin ataques conocidos asume physical', () => {
  assert.deepEqual(C.get('Liodile').ataca, ['physical']); assert.equal(C.get('Liodile').atacaSupuesto, 1);
});
test('no toca ataques conocidos', () => assert.equal(C.get('Brachiodemon').atacaSupuesto, undefined));
test('holy 0% de Crystal Enigma se mantiene', () => assert.equal(C.get('Headpecker').mod.holy, 0));
```

- [ ] **Step 2: Correr** `node --test tests/datos-criaturas.test.mjs` → FAIL.
- [ ] **Step 3: Implementar.** `modificador`: aceptar sufijos `?`, `<?`, `+?` tras el número (`"100%?"` → 100); `"?"` solo sigue siendo `null`. Ataques: si `ataca` queda vacío y `c.boss === 0` → `c.ataca = ['physical']; c.atacaSupuesto = 1`.
- [ ] **Step 4: Regenerar** `node scripts/datos/criaturas.mjs` y `node --test tests/` → PASS.
- [ ] **Step 5: Commit** `"Datos: modificadores dudosos y ataque físico supuesto en criaturas"`.

---

### Task 3: Hunts por sección, Ingol, zonas y niveles manuales

**Files:**
- Modify: `scripts/datos/hunts.mjs`
- Create: `scripts/datos/secciones-candidatas.mjs`, `tests/datos-hunts.test.mjs`
- Regenerate: `data/herramientas/hunts.json`

**Interfaces:**
- Produces (datos `hunts.json`):
  - Hunt madre separada: conserva `id`, `criaturas` (unión) y agrega `partes: ['secret-library-fire', …]`.
  - Parte: `{ id: '<madre>-<slug sección>', n: '<Madre> (<Sección corta>)', madre: '<id madre>', criaturas, …mismos lvl/ciudad/mapa/loc que la madre }`. Sección corta: sin la palabra "Section" (`Fire Section` → `Fire`).
  - `zona: 'Soul War' | 'Rotten Blood' | 'Gnomprona' | …` cuando aplique.
  - Hunts con nivel manual: `lvl` puesto a mano + `aprox: 1`.
- Constantes en `hunts.mjs` (exportadas para el reporte): `SEPARAR: { '<título wiki>': ['<encabezado de sección>', …] }`, `EXCLUIR_SECCION = /boss|summon|rare|raid|special|and sometimes|event/i`, `EXTRA = [{ titulo: 'Ingol', lvl: 300 }]`, `ZONAS = { 'Soul War': ['Ebb and Flow','Furious Crater','Rotten Wasteland','Claustrophobic Inferno','Mirrored Nightmare'], 'Rotten Blood': ['Jaded Roots','Darklight Core','Gloom Pillars','Putrefactory'], 'Gnomprona': ['Monster Graveyard','Crystal Enigma','Sparkling Pools'] }`, `NIVEL_MANUAL = {}` (se llena en Task 4).

- [ ] **Step 1: Test que falla** `tests/datos-hunts.test.mjs`:

```js
const H = new Map(leerDatos('hunts').hunts.map(h => [h.id, h]));
test('Secret Library separada en 4', () => {
  assert.deepEqual(H.get('secret-library').partes, ['secret-library-fire', 'secret-library-energy', 'secret-library-ice', 'secret-library-earth']);
  const f = H.get('secret-library-fire');
  assert.equal(f.n, 'Secret Library (Fire)'); assert.equal(f.madre, 'secret-library');
  assert.ok(f.criaturas.includes('Burning Book')); assert.ok(!f.criaturas.includes('Cursed Book'));
});
test('bosses de sección no entran', () => assert.ok(!H.get('secret-library-fire').criaturas.includes('Mazzinor')));
test('Ingol existe con nivel 300', () => {
  const i = H.get('ingol'); assert.equal(i.lvl.knight, 300); assert.equal(i.lvl.mage, 300);
  assert.ok(i.criaturas.includes('Carnivostrich'));
});
test('zonas', () => {
  assert.equal(H.get('claustrophobic-inferno').zona, 'Soul War');
  assert.equal(H.get('jaded-roots').zona, 'Rotten Blood');
  assert.equal(H.get('crystal-enigma').zona, 'Gnomprona');
});
test('hunts sin separar quedan igual', () => assert.equal(H.get('cobra-bastion').partes, undefined));
```

- [ ] **Step 2: Correr** → FAIL.
- [ ] **Step 3: Implementar en `hunts.mjs`.** Partir el wikitexto por encabezados `==…==` y asociar cada `{{CreatureList}}` a su sección (guardar `seccion` junto a cada lista). Para hunts de `SEPARAR`, emitir la madre (con `partes`) + una hunt por sección listada, saltando secciones que calcen `EXCLUIR_SECCION`. Para `EXTRA`, pedir el wikitexto de la página (`contenidos([titulo])`), tomar sus `{{CreatureList}}` con el mismo filtrado de criaturas y armar la hunt con `lvl = { knight, paladin, mage, monk }` = el nivel dado y `aprox: 1`, `ciudad` desde el infobox Geography si existe. Aplicar `ZONAS` por título y `NIVEL_MANUAL`. Exportar las constantes y envolver `main()` para que no corra al importar (`if (import.meta.url === pathToFileURL(process.argv[1]).href) main()`).
- [ ] **Step 4: Crear `scripts/datos/secciones-candidatas.mjs`.** Lee la cache de wiki (vía `contenidos`) de las hunts con 2+ secciones con `CreatureList`, calcula por sección el mejor elemento de ataque (promedio ponderado de `mod`) y el elemento recibido dominante, y lista las hunts donde esos difieren entre secciones, con los monstruos por sección. Salida: markdown a stdout.
- [ ] **Step 5: Regenerar** `node scripts/datos/hunts.mjs`; `node --test tests/` → PASS.
- [ ] **Step 6: Commit** `"Datos: hunts por sección, Ingol, zonas"`.

---

### Task 4: Checkpoint con Martin — secciones y niveles

**Files:**
- Modify: `scripts/datos/hunts.mjs` (`SEPARAR`, `NIVEL_MANUAL`), `tests/datos-hunts.test.mjs`
- Regenerate: `data/herramientas/hunts.json`

- [ ] **Step 1: Generar la propuesta.** `node scripts/datos/secciones-candidatas.mjs > %TEMP%/candidatas.md`. Armar una lista corta: hunts a separar (con sus secciones y monstruos principales) y descartadas (pisos que piden la misma build). Sumar los niveles propuestos para las hunts sin nivel de la lista de revisión (Darklight Core, Jaded Roots, Gloom Pillars, Putrefactory, Azzilon Castle, Crimson Court, Asura Citadel, Radiant Skyhold, Warzone 1–3/5/6).
- [ ] **Step 2: Preguntarle a Martin** en un solo mensaje (lista de separación + niveles). **No seguir hasta que responda.**
- [ ] **Step 3: Aplicar** sus respuestas a `SEPARAR` y `NIVEL_MANUAL`; agregar al test un caso por cada hunt nueva separada (id de una parte y un monstruo que debe/no debe estar).
- [ ] **Step 4: Regenerar** `node scripts/datos/hunts.mjs && node scripts/datos/sprites.mjs`; verificar que existan `img/sprites/criaturas/Harpy.gif` y `Liodile.gif`; `node --test tests/` → PASS.
- [ ] **Step 5: Commit** `"Datos: secciones y niveles confirmados por Martin"`.

---

### Task 5: Motor de build — tramos, análisis ponderado y ajustes

**Files:**
- Create: `js/herramientas/build-motor.js`, `tests/build-motor.test.mjs`

**Interfaces:**
- Produces `window.RTBuild`:
  - `TRAMOS: number[]` = `[8, 50, 100, …, 2000]`; `tramoDe(n: any) -> number`; `etiquetaTramo(t: number) -> string` (`'600–649'`, `'8–49'`, `'2000+'`).
  - `PESO_OCUR: { Common: 1, Uncommon: 0.5, Rare: 0.2, 'Very Rare': 0.05 }`.
  - `analizar(hunt, criPorNombre: Map, excluir?: string[]) -> { cs, debil: { [el]: { prom: number, peso: number } | null }, recibido: [{ el, pct }], ranking: string[] }` — `prom` es el % ponderado por peso de frecuencia; criaturas sin dato de un elemento cuentan 100; bosses y `excluir` fuera; `recibido.pct` = peso de las criaturas que usan ese elemento / peso total.
  - `efectividad(an, el: string) -> number` (% ponderado; 100 si no hay dato).
  - `revision(revisadas, huntId, voc) -> { revisada: boolean, nota: string | null }`.
  - `ajustesPara(revisadas, huntId, voc, tramo, tipoArma?) -> { arma?: string, elementoArma?: string, excluir: string[], piezas: { [slot]: string }, nota?: string }` — mezcla, en orden, todos los ajustes de esa hunt cuyo `voc` calce, `desde <= tramo <= hasta` y (si traen `tipo`) calce el tipo de arma.
- Formato de `data/herramientas/builds-revisadas.json` (lo usan Task 7 y 9–11):

```json
{ "actualizado": "2026-12-08",
  "hunts": { "claustrophobic-inferno": {
      "revisadas": ["knight", "paladin", "sorcerer", "druid", "monk"],
      "nota": "texto opcional para todas las vocaciones",
      "ajustes": [ { "voc": "knight", "desde": 600, "hasta": 2000, "tipo": "sword",
                     "arma": "Naga Sword", "elementoArma": "ice", "excluir": [], "piezas": { "helmet": "…" }, "nota": "…" } ] } } }
```

- [ ] **Step 1: Tests que fallan** `tests/build-motor.test.mjs` (cargar con `cargarMotor('js/herramientas/build-motor.js', 'RTBuild')` y datos reales):

```js
test('tramos', () => {
  assert.equal(B.tramoDe(623), 600); assert.equal(B.tramoDe(650), 650); assert.equal(B.tramoDe(49), 8);
  assert.equal(B.tramoDe(5), 8); assert.equal(B.tramoDe(99999), 2000); assert.equal(B.tramoDe('abc'), 150);
  assert.equal(B.TRAMOS.length, 41); assert.equal(B.etiquetaTramo(600), '600–649'); assert.equal(B.etiquetaTramo(2000), '2000+');
});
test('Claustrophobic Inferno: muerte mala, hielo buena', () => {
  const an = B.analizar(H.get('claustrophobic-inferno'), CRI);
  assert.ok(B.efectividad(an, 'death') < 50); assert.ok(B.efectividad(an, 'ice') > 115);
  assert.equal(an.ranking[0], 'holy');
});
test('pondera por frecuencia', () => {
  const an = B.analizar({ criaturas: ['A', 'B'] }, new Map([['A', { n: 'A', mod: { fire: 100 }, ocur: 'Common' }], ['B', { n: 'B', mod: { fire: 0 }, ocur: 'Very Rare' }]]));
  assert.ok(Math.abs(an.debil.fire.prom - 100 / 1.05) < 0.01);
});
test('criaturas sin datos no rompen', () => {
  const an = B.analizar({ criaturas: ['X', 'Nadie'] }, new Map([['X', { n: 'X', mod: {} }]]));
  assert.equal(B.efectividad(an, 'ice'), 100);
});
test('inmune mezclado con normales da número válido', () => {
  const an = B.analizar({ criaturas: ['Librarian', 'Burning Book'] }, CRI);
  assert.ok(Number.isFinite(an.debil.ice.prom) && an.debil.ice.prom > 0);
});
test('ajustes por tramo y tipo', () => {
  const R = { hunts: { h: { revisadas: ['knight'], ajustes: [
    { voc: 'knight', desde: 600, hasta: 2000, tipo: 'sword', arma: 'Naga Sword' },
    { voc: 'knight', desde: 300, hasta: 599, nota: 'n' }] } } };
  assert.equal(B.ajustesPara(R, 'h', 'knight', 650, 'sword').arma, 'Naga Sword');
  assert.equal(B.ajustesPara(R, 'h', 'knight', 650, 'axe').arma, undefined);
  assert.equal(B.ajustesPara(R, 'h', 'knight', 300).nota, 'n');
  assert.deepEqual(B.revision(R, 'h', 'druid'), { revisada: false, nota: null });
});
```

- [ ] **Step 2: Correr** → FAIL ("Cannot find module"/ RTBuild undefined).
- [ ] **Step 3: Implementar** las funciones de la interfaz en `build-motor.js` (IIFE, sin DOM, sin depender de `RT`). `ranking`: elementos con dato en ≥ la mitad del peso, ordenados por `prom` desc.
- [ ] **Step 4: Correr** `node --test tests/` → PASS.
- [ ] **Step 5: Commit** `"Motor de build: tramos, análisis ponderado y ajustes"`.

---

### Task 6: Motor de build — arma por vocación, munición, spells e imbuement de daño

**Files:**
- Modify: `js/herramientas/build-motor.js`, `tests/build-motor.test.mjs`

**Interfaces:**
- Consumes: `analizar`, `efectividad` (Task 5); armas de `proficiency.json` (Task 1).
- Produces en `RTBuild`:
  - `ELEM_SPELLS = { sorcerer: ['fire','energy','death'], druid: ['ice','earth'] }`.
  - `elementoSpells(an, voc) -> { el, pct } | null` (el de mayor `efectividad` entre los de la vocación; `null` para otras).
  - `bonusMagicos(atr: string) -> { ml: number, fire?: number, ice?: number, energy?: number, earth?: number, death?: number, holy?: number, healing?: number }` (parsea "magic level +4, ice magic level +1").
  - `MUNICION = { arrow: [[0,'Arrow'],[20,'Sniper Arrow'],[30,'Tarsal Arrow'],[40,'Onyx Arrow'],[90,'Crystalline Arrow'],[150,'Diamond Arrow']], bolt: [[0,'Bolt'],[30,'Piercing Bolt'],[55,'Power Bolt'],[70,'Drill Bolt'],[90,'Prismatic Bolt'],[150,'Spectral Bolt']] }`; `municionPara(arma, level) -> string | null` (arrow para `sub: 'bow'`, bolt para `sub: 'crossbow'`; la de mayor nivel ≤ level).
  - `elegirArma(an, { vocacion, level, tipo }, armas, ajuste?) -> [{ a, pts, ef }]` (top 4; `armas` ya filtradas por vocación/nivel/tipo/manos por el llamador). Reglas por vocación (spec §4):
    - knight: `pts = (atk||0)·ef(physical)/100 + (atkEl||0)·ef(dano)/100`; desempate `imb` desc, luego `lvl` asc.
    - paladin: sin `sub: 'throw'`; orden `lvl` desc, `imb` desc, bonus distance desc.
    - sorcerer/druid: `pts = bonus.ml + bonus[elementoSpells.el]`; desempate `imb` desc, `lvl` desc.
    - monk: `pts = (atk||0)·ef(bond||'physical')/100` (o la regla escrita en el spec en Task 1).
    - Todas: si alguna tiene `imb > 0`, solo esas. Si `ajuste.arma` existe y está en la lista, va primera. Si `ajuste.elementoArma`, se filtran primero las de ese `dano`/`bond` (si hay).
  - `imbuementDano(an, arma, voc) -> string` (id de imbuement): knight con arma elemental → el del elemento del arma; si no (knight/paladin) → el elemento con mayor efectividad si supera a physical, si no `'strike'`; monk → según bond.
- [ ] **Step 1: Tests que fallan** (datos reales):

```js
const P = cargarMotor('js/herramientas/proficiency-motor.js', 'RTProficiency');
P.usar(leerDatos('proficiency'));
const armas = (voc, o) => P.armasPara(voc, o);
test('knight 600 Claustrophobic Inferno no recibe arma de muerte', () => {
  const an = B.analizar(H.get('claustrophobic-inferno'), CRI);
  const [g] = B.elegirArma(an, { vocacion: 'knight', level: 600, tipo: 'sword' }, armas('knight', { level: 600, tipo: 'sword', manos: 1 }));
  assert.notEqual(g.a.dano, 'death'); assert.ok(g.ef >= 100);
});
test('Library Fire no recomienda fuego', () => {
  const an = B.analizar(H.get('secret-library-fire'), CRI);
  const [g] = B.elegirArma(an, { vocacion: 'knight', level: 400, tipo: 'sword' }, armas('knight', { level: 400, tipo: 'sword', manos: 1 }));
  assert.notEqual(g.a.dano, 'fire');
});
test('mages a 600 no bajan a armas de nivel 220', () => {
  const an = B.analizar(H.get('claustrophobic-inferno'), CRI);
  assert.equal(B.elementoSpells(an, 'sorcerer').el, 'energy'); assert.equal(B.elementoSpells(an, 'druid').el, 'ice');
  for (const v of ['sorcerer', 'druid']) {
    const [g] = B.elegirArma(an, { vocacion: v, level: 600 }, armas(v, { level: 600 }));
    assert.ok(g.a.lvl >= 400, `${v}: ${g.a.n} es de nivel ${g.a.lvl}`);
    assert.ok(B.bonusMagicos(g.a.atr).ml >= 4);
  }
  // hoy: sorcerer → Grand Sanguine Coil (ML +4, energy +1), druid → Grand Sanguine Rod (ML +4, ice +1)
});
test('bonusMagicos', () => assert.deepEqual(B.bonusMagicos('magic level +4, ice magic level +1, earth magic level +1'), { ml: 4, ice: 1, earth: 1 }));
test('munición', () => {
  assert.equal(B.municionPara({ sub: 'bow' }, 8), 'Arrow'); assert.equal(B.municionPara({ sub: 'crossbow' }, 160), 'Spectral Bolt');
  assert.equal(B.municionPara({ sub: 'bow' }, 149), 'Crystalline Arrow');
});
test('tramo 8 no revienta en ninguna vocación', () => {
  const an = B.analizar(H.get('carlin-graveyard'), CRI);
  for (const v of ['knight', 'paladin', 'sorcerer', 'druid', 'monk'])
    assert.ok(Array.isArray(B.elegirArma(an, { vocacion: v, level: 8, tipo: 'sword' }, armas(v, { level: 8 }))));
});
```

- [ ] **Step 2: Correr** → FAIL.
- [ ] **Step 3: Implementar** las funciones de la interfaz.
- [ ] **Step 4: Correr** `node --test tests/` → PASS.
- [ ] **Step 5: Commit** `"Motor de build: arma por vocación, munición y elemento de spells"`.

---

### Task 7: Guía de Build usa el motor (tramos, secciones, zonas, revisadas)

**Files:**
- Modify: `herramientas/guia-de-build.html` (select de nivel, script `build-motor.js`, `?v=`), `js/herramientas/guia-de-build.js`, `css/herramientas/guia-de-build.css` (marca y selector de secciones)
- Create: `data/herramientas/builds-revisadas.json` (vacío: `{ "actualizado": "2026-12-08", "hunts": {} }`)

**Interfaces:**
- Consumes: todo `RTBuild` (Tasks 5–6), `RTEquipo.recomendar({…, fijos})`, `RTProficiency.armasPara`.

- [ ] **Step 1: Selector de nivel.** Reemplazar `<input id="level">` por `<select id="level" class="form-select mb-3">` con una opción por `RTBuild.TRAMOS` (texto `etiquetaTramo`). `leerEstado` aplica `RTBuild.tramoDe` a `s.l`. Todo lo que usa `estado.l` usa el tramo.
- [ ] **Step 2: Listas de hunts.** `huntsSugeridas` y `buscarHunts` excluyen hunts con `partes`; `buscarHunts` también busca en `h.zona`; el botón muestra la zona si existe (`Soul War · Kilmaresh · lvl 600`).
- [ ] **Step 3: Hunt madre.** Si `estado.h` es una hunt con `partes`, `#resultado` muestra "Esta hunt tiene secciones, elige una" con un botón por parte (`data-hunt`), en vez de la build. Id inexistente → `estado.h = null` (ya existe).
- [ ] **Step 4: Build con el motor.** `analizar` → `RTBuild.analizar(h, CRI, ajuste.excluir)`; arma → `RTBuild.elegirArma(...)` con `ajustesPara(...)`; equipo con `fijos: ajuste.piezas`; imbuement de daño del arma con `RTBuild.imbuementDano`. Paladin: fila "Munición" con `municionPara` y, si `efectividad(an,'holy') >= 110`, nota "Usa tus spells de Holy". Sorcerer/druid: fila "Ataca con" con `elementoSpells`. Textos explicativos de la sección Arma actualizados a la regla de cada vocación.
- [ ] **Step 5: Revisión.** Cargar `builds-revisadas.json` (`RT.data('builds-revisadas').catch(() => ({ hunts: {} }))`). Si `revision(...).revisada`, mostrar en el título de la hunt la marca `<span class="gb-revisada"><i class="bi bi-patch-check-fill"></i> Revisada a mano</span>` y la nota (general + del ajuste) bajo el título. Encabezado muestra "Knight · tramo 600–649 · Solo".
- [ ] **Step 6: Verificar en el navegador** (servidor local `node <scratchpad>/servidor.mjs . 8787`): sin errores de consola; knight tramo 600 Claustrophobic Inferno muestra arma no-muerte; `?hunt=secret-library` muestra las 4 secciones; buscar "gnomprona" lista las 3 áreas; `localStorage` con `{"l":623}` abre en "600–649"; `?hunt=no-existe` no rompe. `node --test tests/` → PASS.
- [ ] **Step 7: Commit** `"Guía de Build: tramos de 50, secciones, zonas y marca de revisión"`.

---

### Task 8: Las otras herramientas ignoran las partes

**Files:**
- Modify: `js/herramientas/buscador-de-hunts.js:282`, `spots-para-tasks.js:355`, `optimizador-de-charms.js:451`, `tier-list-bounty-tasks.js:288` (y `?v=` en sus HTML)

- [ ] **Step 1: Contar antes.** En el navegador, anotar cuántas hunts muestra el Buscador de Hunts sin filtros y cuántos spots muestra Spots para Tasks para "Burning Book".
- [ ] **Step 2: Implementar.** Al cargar `hunts`, quedarse con `hunts.filter(h => !h.madre)` en las cuatro (salvo que una necesite las partes; ninguna hoy). Ingol sí aparece (no tiene `madre`).
- [ ] **Step 3: Verificar.** Los conteos del Step 1 son iguales +1 (Ingol) y + las hunts nuevas de `EXTRA`; sin errores de consola; un link del Buscador a la Guía con `?hunt=secret-library` abre el selector de secciones.
- [ ] **Step 4: Commit** `"Herramientas: ignorar secciones separadas fuera de la Guía de Build"`.

---

### Task 9: Reporte de revisión

**Files:**
- Create: `scripts/builds/revisar.mjs`, `tests/revisar.test.mjs`

**Interfaces:**
- Consumes: `cargarMotor` (Task 1) para `build-motor.js`, `equipo-motor.js`, `proficiency-motor.js`; datos JSON.
- Produces: `node scripts/builds/revisar.mjs <id-hunt> [<id-hunt> …] [--salida archivo.md]` → markdown con, por hunt × vocación (knight ×3 tipos) × modo, filas por tramo (desde `tramoDe(nivel de la hunt)` hasta que deja de cambiar, máx. 2000) juntando tramos consecutivos idénticos: arma (elemento y %), munición/elemento de spells, 7 piezas, imbuements. Exporta `chequear(build) -> string[]` con avisos automáticos:
  - arma con efectividad < 100 cuando hay otra candidata ≥ 100 en la lista;
  - el elemento recibido principal (≠ physical) sin ninguna protección en el set;
  - pieza vacía donde existe alguna candidata.
- [ ] **Step 1: Test** `tests/revisar.test.mjs`: `chequear` devuelve un aviso para un build armado a mano con Soulcutter en Claustrophobic Inferno y ninguno para la build calculada de la misma hunt a 600.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.** **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** `"Script de revisión de builds"`.

---

### Tasks 10–12: Revisión a mano por bloques

Bloques (ids según `hunts.json`; las secciones de Secret Library cuentan por separado):
- **Task 10 (hasta 200):** Cyclopolis, Banuta, Hero Cave, Oramond Minotaur Camp, Lich Hell, Okolnir, Drefia Wyrm Lair, Edron Lycantrophes Cave, Hellgorge, Warzone 4, Northern Zao Plantations, Deeper Banuta, Razachai, Ferumbras Citadel, Glooth Bandit Hideouts, Lower Roshamuul, Oramond Dungeon, Drefia Grim Reaper Dungeons.
- **Task 11 (200–500):** Asura Palace, Hyaena Lairs, Roshamuul Prison, Upper Roshamuul, Guzzlemaw Valley, Falcon Bastion, Asura Vaults, Issavi Sewers, Cobra Bastion, Secret Library (4 secciones), Grounds of Fire, Ingol, Great Pearl Fan Reef, Temple of the Moon Goddess, Bulltaur Lair, Iksupan Waterways.
- **Task 12 (500+):** Claustrophobic Inferno, Ebb and Flow, Furious Crater, Rotten Wasteland, Mirrored Nightmare, Monster Graveyard, Crystal Enigma, Sparkling Pools, Podzilla, Darklight Core, Jaded Roots, Gloom Pillars, Putrefactory, Azzilon Castle, Crimson Court, Asura Citadel.
(Si en Task 4 Martin separó alguna de estas hunts, se revisan sus partes en vez de la madre.)

**Files:** Modify `data/herramientas/builds-revisadas.json`, `tests/build-motor.test.mjs`.

Cada bloque:
- [ ] **Step 1:** `node scripts/builds/revisar.mjs <ids del bloque> --salida %TEMP%/revision-<n>.md`.
- [ ] **Step 2:** Revisar hunt por hunt con criterio de jugador: elemento del arma contra los monstruos, protecciones contra lo que pegan, sentido de las piezas por tramo, avisos de `chequear`. Cada corrección va como ajuste en `builds-revisadas.json` (nunca editando el motor para un caso puntual; si un error se repite en varias hunts, corregir la regla en el motor con su test).
- [ ] **Step 3:** Re-generar el reporte; cero avisos de `chequear` (o un ajuste con `nota` que explique por qué el aviso no aplica).
- [ ] **Step 4:** Marcar `revisadas` con las 5 vocaciones de cada hunt del bloque (todas o ninguna por hunt + vocación).
- [ ] **Step 5:** Agregar al test un caso fijo por bloque (p. ej. `knight 600 claustrophobic-inferno → arma de hielo`), `node --test tests/` → PASS.
- [ ] **Step 6: Commit** `"Builds revisadas a mano: bloque <n>"`.

---

### Task 13: Publicar

**Files:** HTML con `?v=` actualizados; `docs/superpowers/specs/...` si cambió algo.

- [ ] **Step 1:** `node --test tests/` → PASS. Revisar en el navegador local las 5 herramientas que leen `hunts.json` y la Guía de Build (consola limpia, una build por vocación).
- [ ] **Step 2:** `git push origin main`.
- [ ] **Step 3:** En el servidor (ver memoria `royalcoins-deploy`): respaldo `cp -a /usr/share/nginx/royalcoins ~/backups/royalcoins-web-<fecha>`, `git pull --ff-only`, copiar `herramientas/`, `js/herramientas/`, `css/herramientas/`, `data/`, `img/sprites/` a la carpeta web; `diff -rq` contra el repo.
- [ ] **Step 4:** Verificar en `https://royalcoins.cl/herramientas/guia-de-build?hunt=claustrophobic-inferno` (knight 600 sin arma de muerte, marca "Revisada a mano") y `?hunt=secret-library` (selector de secciones); consola sin errores.
- [ ] **Step 5:** Actualizar la memoria `herramientas-rubinot` con el estado.
