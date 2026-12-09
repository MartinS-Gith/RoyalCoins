# Guía de Build: builds por hunt y por tramo de nivel

Fecha: 2026-12-08 · Página: `/herramientas/guia-de-build` (royalcoins.cl)

## Por qué

La Guía de Build da recomendaciones que un jugador de RubinOT reconoce al tiro como malas. Ejemplo que encontró Martin: en Claustrophobic Inferno recomienda **Soulcutter** (pega muerte) contra demonios que resisten la muerte (Brachiodemon 50%, Infernal Demon 50%, Infernal Phantom 0%). La sección Tibia Tools existe para atraer jugadores de RubinOT al sitio de venta de Rubini Coins; una guía que se equivoca en lo básico le quita credibilidad al sitio.

## Qué pidió Martin (decidido)

1. **Builds que calcen con cada hunt y con el nivel**, revisando todos los items disponibles a ese nivel.
2. **Hunts separadas por sección** cuando mezclan zonas distintas: Library fuego / hielo / energía / tierra, "y así varias hunts".
3. **Enfoque C (mezcla):** la calculadora corregida cubre las ~443 hunts, y además Claude revisa a mano unas **40 hunts populares** y corrige lo que la calculadora no capte.
4. **Tramos de 50 niveles:** el nivel **no se escribe**, se elige de una lista: 8, 50, 100, 150, … Quien tiene nivel 623 elige 600. La build mostrada es la del tramo.
5. Las builds revisadas a mano llevan una marca visible ("Revisada a mano").

## Causa raíz del error (verificado)

- `scripts/datos/proficiency.mjs` lee `attack` del `{{Infobox Object}}` pero ignora los campos elementales `fire_attack`, `ice_attack`, `energy_attack`, `earth_attack`, `death_attack` (y `holy_attack` si existe). Resultado: **0 de 576** armas de melee/distancia tienen elemento en `proficiency.json`. Soulcutter queda como "Atk 7, físico" cuando en TibiaWiki es `attack = 7`, `death_attack = 45`.
- `elegirArma()` en `js/herramientas/guia-de-build.js` puntúa `nivel del arma × % del elemento del arma` y, sin elemento, usa el % físico. El nivel del arma pesa más que el daño real.
- `scripts/datos/hunts.mjs` junta **todas** las `{{CreatureList}}` de la página de la hunt. Secret Library tiene en TibiaWiki secciones `== Fire Section ==`, `== Energy Section ==`, `== Ice Section ==`, `== Earth Section ==` (+ `== Bosses ==`), cada una con su lista, pero en `hunts.json` quedan 15 monstruos mezclados.
- Todas las criaturas pesan lo mismo, incluidas las raras, los bosses y las de "And sometimes".

## Metas

- Elegir el arma por **daño efectivo** contra los monstruos de la hunt: `atk físico × %físico + atk elemental × %elemento`, ponderado por monstruo.
- Ponderar monstruos por frecuencia (campo `ocur`: Common 1, Uncommon 0,5, Rare 0,2, Very Rare 0,05; sin dato = Common). Excluir bosses y secciones tipo "Bosses", "And sometimes", "Raid Creatures", "Special Creatures".
- Separar en hunts propias las secciones que de verdad piden otra build.
- Selector de nivel por tramos de 50 en la Guía de Build.
- Revisión a mano de ~40 hunts, todas las vocaciones, tramo por tramo.

## No-metas (por ahora)

- Cambiar las otras herramientas (Guía de Equipamiento, Buscador de Hunts, etc.) salvo que lean `hunts.json` y necesiten tolerar las hunts nuevas.
- Datos propios de RubinOT: los items salen de TibiaWiki (Tibia oficial). Si RubinOT cambió algún item, solo se corrige si Martin lo avisa.

## Anti-metas (sería un fracaso aunque funcione)

- Que la guía siga recomendando un arma cuyo elemento los monstruos resisten cuando existe una alternativa mejor a ese nivel.
- Partir hunts en pedazos sin sentido (pisos de una cueva de nivel 20 que piden la misma build).
- Que una build marcada "Revisada a mano" tenga un error evidente.

## Enfoques considerados

- **A. Solo calculadora corregida:** cubre todo, sin el criterio de un jugador.
- **B. Solo builds escritas a mano:** más precisas, pero alcanzan para ~40–60 hunts, no 443.
- **C. Mezcla (elegido por Martin):** A para todas + revisión a mano de ~40 hunts con correcciones guardadas en un archivo de ajustes.

## Diseño

### 1. Datos de armas (`scripts/datos/proficiency.mjs`)
- Leer `<elemento>_attack` → `a.dano = elemento`, `a.atkEl = número`. Mantener `a.atk` como ataque físico.
- Wands/rods ya traen `damagetype`; sin cambios.
- Regenerar `data/herramientas/proficiency.json` (la cache cruda está en `%TEMP%/rt-datos-cache`).

### 2. Hunts por sección (`scripts/datos/hunts.mjs`)
- Guardar las criaturas **por sección** (`secciones: [{ n, criaturas }]`), y marcar las secciones de bosses/raras/"And sometimes" para excluirlas del análisis.
- 66 hunts de TibiaWiki tienen 2+ secciones con su propia lista; la mayoría son pisos de una misma cueva. Se separan **solo** las de una lista explícita en el script (`SEPARAR`). Para armar la lista, un análisis marca las hunts cuyas secciones tienen distinto "mejor elemento" o distinto daño recibido; Claude la revisa y **se la muestra a Martin para confirmar** antes de regenerar. Candidatas claras: Secret Library (4 secciones), Seacrest Grounds, Asura Palace (pisos normales vs. sótano secreto), Roshamuul Prison, Radiant Skyhold/Ascendancy (Regular vs. Devoted), Oramond Dungeon, Razachai, Grimvale (luna llena vs. normal).
- **Hunts que no están en "Hunting Places"** (revisado 2026-12-08 a pedido de Martin):
  - **Ingol** es una página `{{Infobox Geography}}` (categoría Locations), sin ficha de hunt. Se agrega como hunt desde su `{{CreatureList}}`: Harpy, Carnivostrich, Liodile, Rhindeer, Crape Man, Boar Man (comunes, 7.700–9.200 HP) + Killer Rabbit y Berserker Chicken (poco comunes, irrelevantes). Débiles a holy/fuego/hielo/físico, resisten energía y tierra. **Sin nivel en la wiki:** Martin confirmó **nivel 300**.
  - **Gnomprona** ya está como sus tres zonas: Monster Graveyard, Crystal Enigma y Sparkling Pools (nivel 600). **Marapur** ya está como Temple of the Moon Goddess (nagas + makara, 400) y Great Pearl Fan Reef (foam stalkers, 350). Corrupt Naga y Rogue Naga son de la sala del boss Timira: no van.
  - **Cada área sigue siendo su propia hunt con su propia build** (las 5 de Soul War, las 3 de Gnomprona, las 4 de Rotten Blood, etc.). Nada se fusiona. Martin pidió explícitamente que estas zonas con varias partes se traten parte por parte.
  - La búsqueda de hunts también busca por **zona**, para que "Gnomprona", "Soul War", "Rotten Blood", "Marapur" o "Ingol" encuentren sus áreas. La zona sale del campo de ubicación de la wiki ("One of the three hunting areas in Gnomprona") o de un mapa manual en el script.
- Cada sección separada es una hunt propia: id `secret-library-fire`, nombre `Secret Library (Fire)`, mismo nivel/ciudad/mapa que la hunt madre salvo que la sección traiga datos propios. La hunt madre se mantiene como entrada (para no romper links `?hunt=secret-library`) pero la guía la redirige a la primera sección o muestra las secciones para elegir (a criterio del builder, ver abajo).

### 2b. Datos de monstruos (`scripts/datos/criaturas.mjs` / `lib-tibiawiki-criaturas.mjs`)
- 534 de 1.565 monstruos no-boss no tienen ataques en la wiki (p. ej. Liodile, Jaracal, casi todo Crystal Enigma), así que "Te atacan con" sale incompleto. **Regla:** sin ataques conocidos se asume Physical (todo monstruo pega cuerpo a cuerpo), marcado como supuesto.
- Los modificadores con "?" en la wiki ("100%?") hoy se descartan; se aceptan como valor aproximado.
- Los 0% de holy de Crystal Enigma son reales según TibiaWiki (inmunes): no se tocan.

### 3. Selector de nivel por tramos (`herramientas/guia-de-build.html` + `.js`)
- Reemplazar `<input type="number" id="level">` por un `<select>` con 8, 50, 100, …, 2000 (los items llegan hasta nivel 800 y las armas hasta 1000; arriba de eso solo cambian los puntos de la Wheel).
- El estado guarda el inicio del tramo. Links o `localStorage` antiguos con otro número se redondean hacia abajo al tramo (623 → 600; < 50 → 8).
- Todo lo que hoy usa `estado.l` (items, armas, Wheel, hunts sugeridas) usa el inicio del tramo. La UI dice "tramo 600–649".

### 4. Motor de la build (`js/herramientas/guia-de-build.js`)
- `analizar()`: promedios **ponderados por frecuencia**, sin bosses ni secciones excluidas.
`elegirArma()` cambia según la vocación (no hay una sola fórmula que sirva para todas). Se mantiene "solo armas con slots si existen".

- **Knight:** puntaje = daño efectivo esperado: `atk físico × %físico + atk elemental × %elemento`, ponderado por monstruo. Desempates: más slots, luego nivel; con stats idénticos, la versión base (Sanguine antes que Grand Sanguine). Sigue con armas de una mano (escudo).
- **Paladin:** los arcos y ballestas no traen ataque en TibiaWiki; el elemento lo pone la munición. **Decisión de Claude:** no se agrega un scraper de munición en esta ronda. El arma se elige por nivel, slots y atributos (distance, etc.). Se muestra una **munición recomendada fija por nivel** (las físicas de uso común, p. ej. Diamond Arrow / Spectral Bolt desde su nivel) y, si los monstruos son débiles a Holy, se destacan sus spells de Holy. El 3er slot del arma lleva el imbuement de daño del elemento al que la hunt es más débil si supera a Physical; si no, Strike. Como la munición recomendada es física, no choca con la regla de "imbuement elemental + munición elemental".
- **Sorcerer y druid:** el daño viene de los spells, no del ataque de la wand/rod. **Decisión de Claude:** la wand/rod se elige por bonus de magic level (y magic level elemental, parseando el texto de atributos, p. ej. "magic level +4, ice magic level +1"), slots y nivel, prefiriendo la que potencia el elemento recomendado. Además se muestra el **elemento recomendado para sus spells** (sorcerer: fire/energy/death; druid: ice/earth) según la debilidad ponderada de la hunt.
- **Monk:** las armas de fist traen `attack` + `elementalbond` (Physical/Earth/Energy). **Decisión de Claude:** antes de programarlo se investiga en TibiaWiki qué convierte exactamente el bond; si no queda claro, se trata el bond como el elemento del daño del arma (puntaje = `attack × %elemento del bond`) y se explica en la nota. La regla de imbuement de daño del monk se ajusta a ese elemento.
  - **Investigado (2026-12-09):** TibiaWiki no tiene página "Elemental Bond" ni lo explica en Monk, Fist Fighting o las armas; solo lo muestra en la ficha ("Elemental Bond: Energy") y arma las categorías "Physical/Earth/Energy Elemental Bond Weapons". De 37 armas de fist: 11 Physical, 9 Earth, 17 Energy. **Regla aplicada:** la del párrafo anterior (el bond es el elemento del daño del arma).
- **Imbuement de daño (knight):** el del elemento del arma elegida si es elemental; si es física, la regla actual (el que más le duela si supera a Physical, si no Strike).

### 5. Ajustes a mano (`data/herramientas/builds-revisadas.json`)
- Por hunt revisada: lista de vocaciones revisadas y ajustes opcionales que se aplican **sobre** la calculadora, por ejemplo: excluir criaturas, forzar elemento del arma, fijar una pieza en un rango de tramos, nota corta para el jugador.
- Formato a criterio del builder; requisito: que cubra "esta hunt/vocación/tramo fue revisada" + los ajustes, sin duplicar builds completas.
- La guía muestra la marca "Revisada a mano" cuando la hunt + vocación están revisadas, y la nota si existe.
- **Decisión de Claude sobre qué cubre la marca:** "revisada" para una hunt + vocación significa que se revisaron **todos** sus tramos, los 3 tipos de arma del knight (sword/axe/club) y los dos modos (solo/party). El reporte de revisión junta las filas idénticas para que esto sea abordable. Si algo no alcanza a revisarse, esa hunt + vocación queda sin marca (nunca marca parcial).

### 6. Revisión a mano (~40 hunts)
- Script de apoyo (p. ej. `scripts/builds/revisar.mjs`) que genera una tabla por hunt × vocación × tramo con arma, piezas e imbuements, juntando tramos consecutivos idénticos, para revisar rápido.
- Rango por hunt: desde el tramo de su nivel recomendado hasta que la build deja de cambiar (en la práctica ~600–1000).
- Lista propuesta (Martin la corrige; varias hunts nuevas no tienen nivel en TibiaWiki y hay que ponérselo a mano en los ajustes):
  - Hasta 100: Cyclopolis, Banuta, Hero Cave, Oramond Minotaur Camp, Lich Hell, Okolnir, Drefia Wyrm Lair
  - 100–200: Edron Lycantrophes Cave, Hellgorge, Warzone 4, Northern Zao Plantations, Deeper Banuta, Razachai, Ferumbras Citadel, Glooth Bandit Hideouts, Lower Roshamuul, Oramond Dungeon, Drefia Grim Reaper Dungeons
  - 200–300: Asura Palace, Hyaena Lairs, Roshamuul Prison, Upper Roshamuul, Guzzlemaw Valley, Falcon Bastion
  - 300–500: Asura Vaults, Issavi Sewers, Cobra Bastion, Secret Library (por sección), Grounds of Fire, Ingol, Great Pearl Fan Reef, Temple of the Moon Goddess, Bulltaur Lair, Iksupan Waterways
  - 500+: Claustrophobic Inferno, Ebb and Flow, Furious Crater, Rotten Wasteland, Mirrored Nightmare, Monster Graveyard, Crystal Enigma, Sparkling Pools, Podzilla, Darklight Core, Jaded Roots, Gloom Pillars, Putrefactory, Azzilon Castle, Crimson Court, Asura Citadel

## Restricciones

- Sitio estático (nginx sirve una copia manual en `/usr/share/nginx/royalcoins`); todo corre en el navegador, sin backend.
- Datos de TibiaWiki (CC BY-SA), regenerados con los scripts de `scripts/datos/` (orden: criaturas → hunts → resto). Bred World solo como inspiración; no copiar sus textos ni builds.
- Español chileno en la UI; nombres del juego en inglés tal cual.
- Commits solo con la identidad de Martin, sin atribución a Claude.
- No romper links existentes (`?hunt=<id>`, `#c=` compartidos) ni las otras herramientas que leen `hunts.json` (Buscador de Hunts, Spots para Tasks, Optimizador de Charms).

## Lo que queda al builder

- Cómo mostrar una hunt madre que se separó (redirigir a la primera sección vs. pantalla para elegir sección).
- Formato exacto de `builds-revisadas.json` y del reporte de revisión.
- Pesos de frecuencia exactos y si se pondera también por HP/exp.
- Cómo verificar: casos de prueba mínimos con resultados esperados (p. ej. knight 600 en Claustrophobic Inferno no debe recibir un arma de muerte; Library (Fire) no debe recomendar fuego).
