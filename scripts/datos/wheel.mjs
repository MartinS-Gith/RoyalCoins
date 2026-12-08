// Genera data/herramientas/wheel.json (Wheel of Destiny por vocación)
// Uso: node scripts/datos/wheel.mjs
//
// Fuentes:
//  - TibiaWiki (https://tibia.fandom.com, CC BY-SA): reglas, puntos por level, valores de
//    Dedication/Conviction/Revelation Perks y los cambios del update 15.25 (2026).
//  - Canary / OpenTibiaBR (https://github.com/opentibiabr/canary, GPL-2.0): qué perk va en cada
//    una de las 36 porciones y cuáles porciones son vecinas. TibiaWiki no publica ese layout en
//    texto (solo como imagen). Canary tiene el layout anterior al update 15.25; los reemplazos de
//    ese update ("These replace X augments") se aplican leyendo la página del update en TibiaWiki.
//
// - Peticiones secuenciales con pausa y reintentos; cache cruda en os.tmpdir()/rt-datos-cache.
// - Todo lo descargado se trata como texto: solo se parsea con expresiones regulares y un
//   mini-parser de if/else; nunca se evalúa ni se ejecuta.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const API = 'https://tibia.fandom.com/api.php';
const CANARY = 'https://raw.githubusercontent.com/opentibiabr/canary/main/';
const UA = 'tibia-tools-data-script/1.0';
const CACHE = path.join(os.tmpdir(), 'rt-datos-cache');
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SALIDA = path.join(RAIZ, 'data', 'herramientas', 'wheel.json');
const PAUSA_MS = 350;
const avisos = [];
const avisar = (m) => { avisos.push(m); console.warn('  AVISO: ' + m); };

fs.mkdirSync(CACHE, { recursive: true });
const dormir = (ms) => new Promise(r => setTimeout(r, ms));

async function bajar(url) {
    const f = path.join(CACHE, 'wh-' + crypto.createHash('sha1').update(url).digest('hex') + '.txt');
    if (fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs < 12 * 3600e3) return fs.readFileSync(f, 'utf8');
    for (let intento = 1; intento <= 5; intento++) {
        await dormir(PAUSA_MS);
        const r = await fetch(url, { headers: { 'User-Agent': UA } });
        if (r.ok) { const t = await r.text(); fs.writeFileSync(f, t); return t; }
        if (r.status === 429 || r.status >= 500) { await dormir(2000 * intento); continue; }
        throw new Error(`HTTP ${r.status} en ${url}`);
    }
    throw new Error('Demasiados reintentos: ' + url);
}

async function wiki(titulos) {
    const url = API + '?' + new URLSearchParams({
        action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', redirects: '1',
        titles: titulos.join('|'), format: 'json', formatversion: '2'
    });
    const j = JSON.parse(await bajar(url));
    const res = {};
    for (const p of j.query.pages) {
        if (!p.revisions) { avisar('No existe en TibiaWiki: ' + p.title); continue; }
        res[p.title] = p.revisions[0].slots.main.content;
    }
    return res;
}

/* ===================== Utilidades de texto ===================== */
const sinLinks = (s) => String(s || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\[\[(?:File|Image):[^\]]*\]\]/gi, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/'''?/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const num = (s) => Number(String(s).replace(',', '.'));
const esNum = (n) => String(n).replace('.', ',');

/* ===================== 1) Layout desde Canary ===================== */
// Orden del enum WheelSlots_t (1..36): define el índice de cada porción para links compartidos.
const ORDEN = [
    'SLOT_GREEN_200', 'SLOT_GREEN_TOP_150', 'SLOT_GREEN_TOP_100', 'SLOT_RED_TOP_100', 'SLOT_RED_TOP_150', 'SLOT_RED_200',
    'SLOT_GREEN_BOTTOM_150', 'SLOT_GREEN_MIDDLE_100', 'SLOT_GREEN_TOP_75', 'SLOT_RED_TOP_75', 'SLOT_RED_MIDDLE_100', 'SLOT_RED_BOTTOM_150',
    'SLOT_GREEN_BOTTOM_100', 'SLOT_GREEN_BOTTOM_75', 'SLOT_GREEN_50', 'SLOT_RED_50', 'SLOT_RED_BOTTOM_75', 'SLOT_RED_BOTTOM_100',
    'SLOT_BLUE_TOP_100', 'SLOT_BLUE_TOP_75', 'SLOT_BLUE_50', 'SLOT_PURPLE_50', 'SLOT_PURPLE_TOP_75', 'SLOT_PURPLE_TOP_100',
    'SLOT_BLUE_TOP_150', 'SLOT_BLUE_MIDDLE_100', 'SLOT_BLUE_BOTTOM_75', 'SLOT_PURPLE_BOTTOM_75', 'SLOT_PURPLE_MIDDLE_100', 'SLOT_PURPLE_TOP_150',
    'SLOT_BLUE_200', 'SLOT_BLUE_BOTTOM_150', 'SLOT_BLUE_BOTTOM_100', 'SLOT_PURPLE_BOTTOM_100', 'SLOT_PURPLE_BOTTOM_150', 'SLOT_PURPLE_200'
];
const DOM = { GREEN: 'g', RED: 'r', PURPLE: 'p', BLUE: 'b' };
const ANILLO = { 50: 1, 75: 2, 100: 3, 150: 4, 200: 5 };
const POS = { '': 0, TOP: 0, MIDDLE: 1, BOTTOM: null };
function idSlot(enumName) {
    const m = enumName.match(/^SLOT_(GREEN|RED|PURPLE|BLUE)_(?:(TOP|MIDDLE|BOTTOM)_)?(\d+)$/);
    return DOM[m[1]].toUpperCase() + (m[2] ? m[2][0] : '') + m[3];
}
function geom(enumName) {
    const m = enumName.match(/^SLOT_(GREEN|RED|PURPLE|BLUE)_(?:(TOP|MIDDLE|BOTTOM)_)?(\d+)$/);
    const cap = Number(m[3]);
    const anillo = ANILLO[cap];
    const n = [0, 1, 2, 3, 2, 1][anillo];
    let i = POS[m[2] || ''];
    if (i === null) i = n - 1; // BOTTOM = último de su anillo
    return { d: DOM[m[1]], cap, anillo, i, n };
}

function vecinos(playerWheel) {
    const ini = playerWheel.indexOf('bool PlayerWheel::canPlayerSelectPointOnSlot');
    const fin = playerWheel.indexOf('\n}\n', ini);
    const cuerpo = playerWheel.slice(ini, fin);
    const adj = {};
    let actual = null;
    for (const linea of cuerpo.split('\n')) {
        let m = linea.match(/slot == WheelSlots_t::(SLOT_\w+)\)/);
        if (m && !/return/.test(linea)) { actual = m[1]; adj[actual] = adj[actual] || new Set(); continue; }
        m = linea.match(/canSelectSlotFullOrPartial\(WheelSlots_t::(SLOT_\w+)\)/);
        if (m && actual) adj[actual].add(m[1]);
    }
    // Simétrico: si A puede abrirse desde B, B es vecino de A
    for (const a of Object.keys(adj)) for (const b of adj[a]) { (adj[b] = adj[b] || new Set()).add(a); }
    return adj;
}

/* ---- Mini-parser de las funciones slotXxx de io_wheel.cpp ---- */
function cuerpoFuncion(src, nombre) {
    const ini = src.indexOf('void IOWheel::' + nombre + '(');
    if (ini < 0) return null;
    let i = src.indexOf('{', ini), nivel = 0, j = i;
    for (; j < src.length; j++) {
        if (src[j] === '{') nivel++;
        else if (src[j] === '}') { nivel--; if (nivel === 0) break; }
    }
    return src.slice(i + 1, j);
}
function parseBloque(s) {
    const nodos = [];
    let i = 0;
    const saltar = () => {
        for (;;) {
            while (i < s.length && /\s/.test(s[i])) i++;
            if (s.startsWith('//', i)) { i = s.indexOf('\n', i); if (i < 0) i = s.length; continue; }
            if (s.startsWith('/*', i)) { i = s.indexOf('*/', i) + 2; continue; }
            break;
        }
    };
    const leerParen = () => {
        let n = 0, ini = i;
        for (; i < s.length; i++) { if (s[i] === '(') n++; else if (s[i] === ')') { n--; if (n === 0) { i++; break; } } }
        return s.slice(ini + 1, i - 1);
    };
    const leerCuerpo = () => {
        saltar();
        if (s[i] === '{') {
            let n = 0, ini = i;
            for (; i < s.length; i++) { if (s[i] === '{') n++; else if (s[i] === '}') { n--; if (n === 0) { i++; break; } } }
            return parseBloque(s.slice(ini + 1, i - 1));
        }
        const fin = s.indexOf(';', i);
        const st = s.slice(i, fin + 1); i = fin + 1;
        return parseBloque(st);
    };
    const leerIf = () => {
        i += 2; saltar();
        const cond = leerParen();
        const entonces = leerCuerpo();
        saltar();
        let sino = [];
        if (/^else\b/.test(s.slice(i))) {
            i += 4; saltar();
            if (/^if\b/.test(s.slice(i))) sino = [leerIf()];
            else sino = leerCuerpo();
        }
        return { t: 'if', cond, entonces, sino };
    };
    while (true) {
        saltar();
        if (i >= s.length) break;
        if (/^if\b/.test(s.slice(i))) { nodos.push(leerIf()); continue; }
        if (/^for\b/.test(s.slice(i))) { i += 3; saltar(); leerParen(); nodos.push({ t: 'bloque', cuerpo: leerCuerpo() }); continue; }
        const fin = s.indexOf(';', i);
        if (fin < 0) break;
        nodos.push({ t: 'st', txt: s.slice(i, fin).trim() });
        i = fin + 1;
    }
    return nodos;
}
// Evalúa una condición booleana simple (T/F, ||, &&, !, paréntesis) sin eval.
function evalCond(cond, voc) {
    let c = cond
        .replace(/isMaxPointAddedToSlot\([^)]*\)/g, 'T')
        .replace(/is(Knight|Paladin|Sorcerer|Druid|Monk)\(vocationCipId\)/g, (_, v) => (v.toLowerCase() === voc ? 'T' : 'F'))
        .replace(/\b(pointsInSlot|onSlot|isPointsAtSlot)\b/g, 'T')
        .replace(/\s+/g, '');
    if (/[^TF|&!()]/.test(c)) { avisar('Condición no reconocida en Canary: ' + cond); return false; }
    let k = 0;
    const o = () => { let v = y(); while (c.startsWith('||', k)) { k += 2; const w = y(); v = v || w; } return v; };
    const y = () => { let v = u(); while (c.startsWith('&&', k)) { k += 2; const w = u(); v = v && w; } return v; };
    const u = () => {
        if (c[k] === '!') { k++; return !u(); }
        if (c[k] === '(') { k++; const v = o(); k++; return v; }
        const v = c[k] === 'T'; k++; return v;
    };
    return o();
}
function ejecutar(nodos, voc, out) {
    for (const n of nodos) {
        if (n.t === 'st') out.push(n.txt);
        else if (n.t === 'bloque') ejecutar(n.cuerpo, voc, out);
        else if (n.t === 'if') ejecutar(evalCond(n.cond, voc) ? n.entonces : n.sino, voc, out);
    }
    return out;
}
const VOCS = ['knight', 'paladin', 'sorcerer', 'druid', 'monk'];
const camel = (s) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase());
function leerSlot(ioWheel, enumName) {
    const nombreFn = 'slot' + enumName.replace(/^SLOT_/, '').toLowerCase().split('_').map(w => w[0].toUpperCase() + w.slice(1)).join('');
    const cuerpo = cuerpoFuncion(ioWheel, nombreFn);
    if (!cuerpo) throw new Error('No encontré ' + nombreFn + ' en io_wheel.cpp');
    const ast = parseBloque(cuerpo);
    const porVoc = {};
    for (const v of VOCS) {
        const st = ejecutar(ast, v, []);
        const r = { hp: 0, mana: 0, cap: 0, mit: false, conv: null };
        for (const t of st) {
            let m;
            if ((m = t.match(/stats\.health \+= (\d+) \* points/))) r.hp = Number(m[1]);
            if ((m = t.match(/stats\.mana \+= (\d+) \* points/))) r.mana = Number(m[1]);
            if ((m = t.match(/stats\.capacity \+= (\d+) \* points/))) r.cap = Number(m[1]);
            if (/mitigation \+= MITIGATION_INCREASE \* points/.test(t)) r.mit = true;
            if ((m = t.match(/addSpell\([^"]*"([^"]+)"\)/))) r.conv = { t: 'aug', n: m[1] };
            if (/addSpell\([^)]*focusSpellName\)/.test(t)) r.conv = { t: 'aug', n: 'Focus Spells' };
            if ((m = t.match(/instant\.(\w+) = true/))) r.conv = { t: 'pas', n: camel(m[1]) };
            if (/skills\.(melee|distance|magic|fist) \+= 1/.test(t)) r.conv = { t: 'gen', n: 'skill' };
            if (/leech\.manaLeech \+=/.test(t)) r.conv = { t: 'gen', n: 'mana_leech' };
            if (/leech\.lifeLeech \+=/.test(t)) r.conv = { t: 'gen', n: 'life_leech' };
            if (/addVesselResonance\(/.test(t)) r.conv = { t: 'gen', n: 'vessel' };
        }
        porVoc[v] = r;
    }
    return porVoc;
}

/* ===================== 2) Valores desde TibiaWiki ===================== */
const TRADUCCION = [
    [/^-(\d+) Mana Cost$/i, '−$1 de costo de maná'],
    [/^\+([\d.]+)% Base Damage$/i, '+$1% de daño base'],
    [/^\+([\d.]+)% Base Healing$/i, '+$1% de curación base'],
    [/^\+([\d.]+)% Base Power$/i, '+$1% de base power'],
    [/^Cooldown reduced by (\d+) seconds?$/i, '−$1 s de cooldown'],
    [/^\+([\d.]+)% Life Leech$/i, '+$1% de Life Leech'],
    [/^\+([\d.]+)% Damage Reduction \(([\d.]+)% total\)$/i, '+$1% de reducción de daño ($2% en total)'],
    [/^\+(\d+) sqms? hit$/i, '+$1 sqm de área'],
    [/^Number of targets chained \+(\d+)$/i, '+$1 objetivos en la cadena'],
    [/^Increased duration by (\d+) seconds?, reduced cooldown by (\d+) seconds?$/i, '+$1 s de duración y −$2 s de cooldown'],
    [/^Adds critical hit chance of ([\d.]+)% and \+([\d.]+)% critical extra damage$/i, '+$1% de probabilidad de crítico y +$2% de daño crítico extra'],
    [/^(Increased area|Area increased|Enlarges the affected area)$/i, 'Área más grande'],
    [/^Adds ([\d.]+)% life leech to this spell$/i, '+$1% de Life Leech en este spell'],
    [/^Focus Secondary Cooldown reduced by (\d+) seconds?$/i, '−$1 s al cooldown secundario de los Focus Spells'],
    [/^Jumps to \+(\d+) additional targets?$/i, '+$1 objetivo extra en la cadena'],
    [/^Adds \+(\d+) targets?$/i, '+$1 objetivo extra'],
    [/^\+([\d.]+)% critical extra damage$/i, '+$1% de daño crítico extra'],
    [/^\+([\d.]+)% Critical Chance$/i, '+$1% de probabilidad de crítico']
];
function traducir(en) {
    const t = sinLinks(en);
    for (const [re, es] of TRADUCCION) if (re.test(t)) return t.replace(re, es).replace(/(\d)\.(\d)/g, '$1,$2');
    avisar('Efecto sin traducir (queda en inglés): ' + t);
    return t;
}
function augmentsDesdeWiki(texto) {
    // Secciones "== Elite Knight ==" etc.; filas "| [[File..]] [[Spell]] || etapa 1 || etapa 2"
    const SECC = { 'Elite Knight': 'knight', 'Royal Paladin': 'paladin', 'Elder Druid': 'druid', 'Master Sorcerer': 'sorcerer', 'Exalted Monk': 'monk' };
    const res = {};
    let voc = null;
    for (const linea of texto.split('\n')) {
        const h = linea.match(/^==\s*([^=]+?)\s*==\s*$/);
        if (h) { voc = SECC[h[1]] || null; continue; }
        if (!voc) continue;
        const m = linea.match(/^\|\s*(?:<!--.*?-->)?\s*(?:\[\[File:[^\]]*\]\])?\s*\[\[([^\]|]+)(?:\|[^\]]*)?\]\]\s*\|\|\s*(.+?)\s*\|\|\s*(.+?)\s*$/);
        if (m) (res[voc] = res[voc] || {})[m[1].trim()] = [m[2], m[3]];
    }
    return res;
}

/* Textos propios en español (números tomados de TibiaWiki; ver "src"). */
const PASIVAS = {
    'Battle Instinct': {
        d: 'Con 5 o más criaturas a tu alrededor ganas +1 de sword/axe/club fighting y +6 de shielding por cada criatura sobre 4.',
        src: 'Canary (checkBattleInstinct): la sección de TibiaWiki repite por error el texto de Battle Healing.'
    },
    'Battle Healing': {
        d: 'Tus spells de curación curan +10%; si usas escudo el bonus se duplica.',
        src: 'TibiaWiki: Conviction Perks + patch 15.25.bd5a04 (con escudo pasó de ×3 a ×2).'
    },
    'Positional Tactics': {
        d: '+3 de distance fighting si no tienes monstruos a 1 sqm; si los tienes, +3 de holy magic level y +3 de healing magic level.',
        src: 'TibiaWiki: Conviction Perks.'
    },
    'Ballistic Mastery': {
        d: 'Con crossbow, +10% de daño crítico extra. Con bow, tus ataques y spells tienen +4% de pierce physical y holy.',
        src: 'TibiaWiki: Conviction Perks.'
    },
    'Healing Link': {
        d: 'Cuando curas a alguien con Nature\'s Embrace o Heal Friend, tú te curas el 25% de esa curación.',
        src: 'TibiaWiki: update 15.25.3a4a52 (subió de 10% a 25%; la página de Conviction Perks aún dice 10%).'
    },
    'Runic Mastery': {
        d: 'Al usar una runa tienes 25% de probabilidad de subir tu magic level un 10% para ese efecto (20% si tu vocación puede crear esa runa).',
        src: 'TibiaWiki: Conviction Perks.'
    },
    'Focus Mastery': {
        d: 'Después de un Focus spell (Hell\'s Core o Rage of the Skies), tu siguiente spell de daño en 12 s hace +35% de daño. Además, −2 s al cooldown de grupo de los Focus Spells.',
        src: 'TibiaWiki: Conviction Perks.'
    },
    'Guiding Presence': {
        d: 'Aura que comparte el 100% de tu Mantra con tu party y sube un 33% tus bonus pasivos de party.',
        src: 'TibiaWiki: Conviction Perks + update 15.25.3a4a52 (comparte 100% en vez de 50%).'
    },
    'Sanctuary': {
        d: 'Al consumir Harmony creas un campo de 5 s: +2% de daño y curación por cada Harmony consumido. Además, +10% de daño a enemigos adyacentes y +10% de curación a aliados adyacentes.',
        src: 'TibiaWiki: Conviction Perks.'
    }
};
const N = (a) => a.map(esNum);
const REVELACION = {
    giftOfLife: {
        n: 'Gift of Life', tipo: 'Pasiva',
        e: (s) => [`Si un golpe te mataría y el daño sobrante es menor al ${N([20, 25, 30])[s]}% de tu HP máx., antes te curas ese ${N([20, 25, 30])[s]}% y recuperas ${N([20, 25, 30])[s]}% de maná.`,
            'Además, reduce en 60 s el cooldown de todos tus spells.',
            `Cooldown: ${[30, 20, 10][s]} horas (solo baja con battle sign).`],
        check: [['Gift of Life', '20% of max HP'], ['Gift of Life', '30 hours']]
    },
    executionersThrow: {
        n: "Executioner's Throw", tipo: 'Spell', spell: "Executioner's Throw",
        e: (s) => [`Lanza tu arma al objetivo y rebota en ${[2, 3, 4][s]} enemigos cercanos.`, `+${[100, 125, 150][s]}% de daño a objetivos bajo 30% de vida.`, `Cooldown: ${[18, 14, 10][s]} s.`],
        check: [['Wheel of Destiny/Revelation Perks', '2/3/4'], ['Wheel of Destiny/Revelation Perks', '100/125/150%'], ['Wheel of Destiny/Revelation Perks', '18/14/10']]
    },
    combatMastery: {
        n: 'Combat Mastery', tipo: 'Pasiva',
        e: (s) => [`Recibes 1% menos daño por cada ${[14, 12, 10][s]}% de vida que te falte (doble con escudo).`, `Haces 1% más daño por cada ${[14, 12, 10][s]}% de vida que le falte al objetivo (doble con arma de dos manos).`],
        check: [['Wheel of Destiny/Revelation Perks', '14/12/10%']]
    },
    divineGrenade: {
        n: 'Divine Grenade', tipo: 'Spell', spell: 'Divine Grenade',
        e: (s) => ['Marca los pies del objetivo y explota a los 3 s con daño holy.', s ? `+${16 * s}% de daño base (16% por cada etapa extra).` : 'Daño base de la etapa 1.', `Cooldown: ${[26, 20, 14][s]} s.`],
        check: [['Wheel of Destiny/Revelation Perks', '+16% base damage per additional stage'], ['Wheel of Destiny/Revelation Perks', '26/20/14']]
    },
    divineEmpowerment: {
        n: 'Divine Empowerment', tipo: 'Spell', spell: 'Divine Empowerment',
        e: (s) => ['Crea un campo holy de 3x3 bajo tus pies por 5 s.', `Mientras estás encima haces +${[8, 10, 12][s]}% de daño.`, `Cooldown: ${[32, 28, 24][s]} s.`],
        check: [['Wheel of Destiny/Revelation Perks', '8/10/12%'], ['Wheel of Destiny/Revelation Perks', '32/28/24']]
    },
    blessingOfTheGrove: {
        n: 'Blessing of the Grove', tipo: 'Pasiva',
        e: (s) => ['Tus spells de curación pueden hacer curación crítica.', `+${N([5, 7.5, 10])[s]}% de curación a objetivos entre 30% y 60% de vida.`, `+${[10, 15, 20][s]}% de curación a objetivos bajo 30% de vida.`],
        check: [['Wheel of Destiny/Revelation Perks', '|| 5% || 7.5% || 10%'], ['Wheel of Destiny/Revelation Perks', '|| 10% || 15% || 20%']]
    },
    twinBurst: {
        n: 'Twin Bursts', tipo: 'Spell', spell: 'Ice Burst / Terra Burst',
        e: (s) => ['Spells Ice Burst y Terra Burst: anillo de daño ice o earth a tu alrededor.', `+${[20, 40, 60][s]}% de daño a objetivos con más de 60% de vida.`, `Cooldown: ${[22, 18, 14][s]} s.`],
        check: [['Wheel of Destiny/Revelation Perks', '20%/40%/60%'], ['Wheel of Destiny/Revelation Perks', '22/18/14']]
    },
    beamMastery: {
        n: 'Beam Mastery', tipo: 'Pasiva',
        e: (s) => [`Por cada objetivo que golpea el centro de un beam: +${[10, 12, 14][s]}% de daño a ese beam (máx. ${[30, 36, 42][s]}%) y −1 s al cooldown de todos tus spells (máx. 3 s).`, `Las casillas al lado del beam reciben ${[25, 40, 70][s]}% del daño central.`],
        check: [['Wheel of Destiny/Revelation Perks', '10% (30% max.)'], ['Wheel of Destiny/Revelation Perks', '|| 25% || 40% || 70%']]
    },
    lordOfDestruction: {
        n: 'Lord of Destruction', tipo: 'Pasiva',
        e: (s) => [`Master of Flames: +${[2, 3, 4][s]}% de base power en spells fire.`, `Master of Thunder: +${[2, 3, 4][s]}% de probabilidad de crítico en spells energy.`, `Master of Decay: +${N([15, 22.5, 30])[s]}% de daño crítico extra en spells death.`],
        check: [['Updates/15.25.3a4a52', '+15/22.5/30% critical extra damage'], ['Updates/15.25.3a4a52', '+2/3/4% base power']]
    },
    spiritualOutburst: {
        n: 'Spiritual Outburst', tipo: 'Spell', spell: 'Spiritual Outburst',
        e: (s) => ['Consume tu Harmony: ataque que encadena a 7 enemigos más.', `Con Harmony completa se repite al segundo con ${N([37.5, 50, 62.5])[s]}% del daño.`, `Cooldown: ${[24, 20, 16][s]} s.`],
        check: [['Wheel of Destiny/Revelation Perks', '37.5/50/62.5%'], ['Wheel of Destiny/Revelation Perks', '24/20/16']]
    },
    ascetic: {
        n: 'Ascetic', tipo: 'Pasiva',
        e: (s) => [`+${[1, 2, 3][s]}% al bonus base de Harmony.`, `Tus auto ataques hacen daño extra igual al ${[100, 200, 300][s]}% de tu Mantra.`],
        check: [['Wheel of Destiny/Revelation Perks', '1%/2%/3%'], ['Wheel of Destiny/Revelation Perks', '100%/200%/300%']]
    },
    avatar: {
        tipo: 'Spell',
        e: (s) => [`Te transformas por 15 s: +${[5, 10, 15][s]}% de reducción de daño, 100% de probabilidad de crítico y +${[5, 10, 15][s]}% de daño crítico extra.`, `Cooldown: ${[120, 90, 60][s]} minutos.`],
        check: [['Avatar of Steel', '{{!}} 5% {{!}}{{!}} 10% {{!}}{{!}} 15%'], ['Avatar of Steel', '120 minutes']]
    }
};
const AVATAR = { steel: 'Avatar of Steel', light: 'Avatar of Light', nature: 'Avatar of Nature', storm: 'Avatar of Storm', balance: 'Avatar of Balance' };

function revelacionPorDominio(playerWheel, update) {
    // applyRedStageBonus / applyPurpleStageBonus / applyBlueStageBonus: VOCATION_X_CIP → stages.y / avatar.y
    const res = {};
    for (const [color, d] of [['Red', 'r'], ['Purple', 'p'], ['Blue', 'b']]) {
        const ini = playerWheel.indexOf('void PlayerWheel::apply' + color + 'StageBonus');
        const fin = playerWheel.indexOf('\n}\n', ini);
        const cuerpo = playerWheel.slice(ini, fin);
        const re = /VOCATION_(KNIGHT|PALADIN|SORCERER|DRUID|MONK)_CIP\)\s*\{\s*m_playerBonusData\.(stages|avatar)\.(\w+)/g;
        let m;
        while ((m = re.exec(cuerpo))) {
            const voc = m[1].toLowerCase();
            let clave = m[2] === 'avatar' ? 'avatar:' + m[3] : m[3];
            (res[voc] = res[voc] || {})[d] = clave;
        }
    }
    for (const v of VOCS) (res[v] = res[v] || {}).g = 'giftOfLife';
    // Update 15.25: "[[Lord of Destruction]] [[Revelation Perk]] replaces [[Drain Body]]"
    if (/Lord of Destruction\]\] \[\[Revelation Perk\]\] replaces \[\[Drain Body/.test(update)) {
        for (const v of VOCS) for (const d of 'grpb') if (res[v][d] === 'drainBody') res[v][d] = 'lordOfDestruction';
    } else avisar('No encontré el reemplazo de Drain Body por Lord of Destruction en el update 15.25');
    return res;
}

/* Reemplazos de augments del update 15.25 (por vocación), leídos del texto del update */
function reemplazos15(update) {
    const SECC = { Knights: 'knight', Paladins: 'paladin', Sorcerers: 'sorcerer', Druids: 'druid', Monks: 'monk' };
    const res = { knight: [], paladin: [], sorcerer: [], druid: [], monk: [] };
    let voc = null;
    for (const linea of update.split('\n')) {
        const h = linea.match(/^===\s*(\w+)\s*===/);
        if (h) { voc = SECC[h[1]] || null; continue; }
        if (!voc) continue;
        let m = linea.match(/^\*\*\s*(.+?) augments:.*?(?:These|They) replace (.+?) augments/);
        if (m) res[voc].push({ t: 'reemplazo', nuevo: sinLinks(m[1]), viejo: sinLinks(m[2]) });
        m = linea.match(/positions of (.+?) and (.+?) augments have been switched/);
        if (m) res[voc].push({ t: 'cambio', a: sinLinks(m[1]), b: sinLinks(m[2]) });
    }
    return res;
}

async function main() {
    console.log('Bajando fuentes…');
    const ioWheel = await bajar(CANARY + 'src/io/io_wheel.cpp');
    const playerWheel = await bajar(CANARY + 'src/creatures/players/components/wheel/player_wheel.cpp');
    const W = await wiki([
        'Wheel of Destiny', 'Wheel of Destiny/Dedication Perks', 'Wheel of Destiny/Conviction Perks',
        'Wheel of Destiny/Revelation Perks', 'Updates/15.25.3a4a52', 'Updates/15.25.bd5a04', 'Promotion Scroll',
        'Monk', 'Gift of Life', 'Avatar of Steel'
    ]);
    const req = (t) => { if (!W[t]) throw new Error('Falta la página ' + t); return W[t]; };
    const conv = req('Wheel of Destiny/Conviction Perks');
    const ded = req('Wheel of Destiny/Dedication Perks');
    const upd = req('Updates/15.25.3a4a52');
    const wod = req('Wheel of Destiny');

    /* ---- Reglas generales ---- */
    const reglas = {};
    let m = wod.match(/Starting with level (\d+)/);
    reglas.nivelInicio = m ? Number(m[1]) : (avisar('nivel inicial no encontrado'), null);
    m = wod.match(/accommodates up to ([\d,]+) points/);
    reglas.maxRueda = m ? Number(m[1].replace(/,/g, '')) : null;
    m = req('Wheel of Destiny/Revelation Perks').match(/after spending (\d+), (\d+), and (\d+) points/);
    reglas.umbrales = m ? [1, 2, 3].map(k => Number(m[k])) : (avisar('umbrales no encontrados'), null);
    m = req('Wheel of Destiny/Revelation Perks').match(/Damage and healing increase \|\| (\d+) \|\| (\d+) \|\| (\d+)/);
    reglas.bonusRev = m ? [1, 2, 3].map(k => Number(m[k])) : (avisar('bonus de revelación no encontrado'), null);
    m = ded.match(/by ([\d.]+)% for each promotion point/);
    reglas.mitPorPunto = m ? num(m[1]) : (avisar('mitigation por punto no encontrado'), null);

    /* ---- Puntos extra ---- */
    const extras = [];
    const scrolls = [...req('Promotion Scroll').matchAll(/\[\[(\w+ Promotion Scroll)\]\], (\d+) points/g)];
    for (const s of scrolls) extras.push({ id: 'sc' + s[2], n: s[1], p: Number(s[2]), tipo: 'scroll' });
    for (const [re, id, n, voc] of [
        [/Up to (\d+) extra points can be obtained during \[\[The Way of the Monk Quest\]\]/, 'monk', 'The Way of the Monk Quest', 'monk'],
        [/Up to (\d+) extra points can be obtained via the \[\[Task Board\|Hunting Task Shop\]\]/, 'task', 'Hunting Task Shop', null],
        [/Up to (\d+) extra points can be obtained via upgrading/, 'mods', 'Mods de gemas en Grade IV (Fragment Workshop)', null]
    ]) {
        const r = wod.match(re);
        if (r) extras.push({ id, n, max: Number(r[1]), tipo: 'num', ...(voc ? { voc } : {}) });
        else avisar('Puntos extra no encontrados: ' + n);
    }

    /* ---- Dedication por vocación ---- */
    const porPunto = { hp: {}, mana: {}, cap: {} };
    const leerDed = (etiqueta, clave) => {
        const r = ded.match(new RegExp("'''" + etiqueta + "''':[^(]*\\((\\d+)/(\\d+)/(\\d+)/(\\d+)\\)"));
        if (!r) { avisar('Dedication sin dato: ' + etiqueta); return; }
        ['knight', 'paladin', 'sorcerer', 'druid'].forEach((v, k) => { porPunto[clave][v] = Number(r[k + 1]); });
    };
    leerDed('Hit Points', 'hp'); leerDed('Mana', 'mana'); leerDed('Capacity', 'cap');
    // Monk: TibiaWiki dice que el valor sale de lo que gana la vocación por level (÷5 en las otras 4).
    const monk = req('Monk');
    const gan = {
        hp: (monk.match(/\* (\d+) \[\[hitpoint\]\]s/) || [])[1],
        mana: (monk.match(/\* (\d+) \[\[mana\]\]/) || [])[1],
        cap: (monk.match(/\* (\d+) \[\[oz\]\] of capacity/) || [])[1]
    };

    /* ---- Layout + conviction desde Canary ---- */
    const adj = vecinos(playerWheel);
    const slots = ORDEN.map(e => ({ e, id: idSlot(e), ...geom(e) }));
    const porSlot = {};
    for (const s of slots) porSlot[s.id] = leerSlot(ioWheel, s.e);

    // Tipo de dedication y valores por vocación; se contrasta con TibiaWiki
    for (const s of slots) {
        const k = porSlot[s.id].knight;
        s.ded = k.mit ? 'mit' : k.cap ? 'cap' : (k.hp && k.mana) ? 'hm' : k.hp ? 'hp' : k.mana ? 'mana' : null;
        if (!s.ded) avisar('Porción sin dedication: ' + s.id);
        for (const v of VOCS) {
            const r = porSlot[s.id][v];
            for (const c of ['hp', 'mana', 'cap']) {
                if (!r[c]) continue;
                if (porPunto[c][v] === undefined) porPunto[c][v] = r[c];
                else if (porPunto[c][v] !== r[c]) avisar(`${v} ${c}: TibiaWiki ${porPunto[c][v]} vs Canary ${r[c]} (${s.id})`);
            }
        }
    }
    for (const c of ['hp', 'mana', 'cap']) {
        if (gan[c] && porPunto[c].monk !== undefined && Number(gan[c]) / 5 !== porPunto[c].monk) {
            avisar(`monk ${c}: Canary ${porPunto[c].monk} vs TibiaWiki (ganancia por level ÷ 5) ${Number(gan[c]) / 5}`);
        }
    }

    /* ---- Conviction por vocación + reemplazos 15.25 ---- */
    const augWiki = augmentsDesdeWiki(conv);
    const cambios = reemplazos15(upd);
    const perks = {};
    const voc = {};
    const aug = (n) => 'aug:' + n;
    for (const v of VOCS) {
        const mapa = {};
        for (const s of slots) {
            const c = porSlot[s.id][v].conv;
            if (!c) { avisar(`Sin conviction: ${v} ${s.id}`); continue; }
            mapa[s.id] = c.t === 'aug' ? aug(c.n) : c.t === 'pas' ? 'pas:' + c.n : c.n;
        }
        for (const ch of cambios[v]) {
            if (ch.t === 'reemplazo') {
                const ids = Object.keys(mapa).filter(id => mapa[id] === aug(ch.viejo));
                if (!ids.length) avisar(`${v}: no encontré "${ch.viejo}" para reemplazar por "${ch.nuevo}"`);
                ids.forEach(id => { mapa[id] = aug(ch.nuevo); });
            } else {
                const A = Object.keys(mapa).filter(id => mapa[id] === aug(ch.a));
                const B = Object.keys(mapa).filter(id => mapa[id] === aug(ch.b));
                if (!A.length || !B.length) avisar(`${v}: no pude intercambiar ${ch.a} y ${ch.b}`);
                A.forEach(id => { mapa[id] = aug(ch.b); });
                B.forEach(id => { mapa[id] = aug(ch.a); });
            }
        }
        // Perks usados por la vocación
        for (const id of Object.keys(mapa)) {
            const k = mapa[id];
            if (perks[k + (k.startsWith('aug:') ? '|' + v : '')]) continue;
            if (k.startsWith('aug:')) {
                const n = k.slice(4);
                const fila = (augWiki[v] || {})[n];
                if (!fila) avisar(`${v}: augment "${n}" no está en la tabla de TibiaWiki`);
                perks[k + '|' + v] = { n, t: 'aug', e: fila ? fila.map(traducir) : ['sin dato', 'sin dato'] };
            } else if (k.startsWith('pas:')) {
                const n = k.slice(4);
                const p = PASIVAS[n];
                if (!p) avisar('Pasiva sin texto: ' + n);
                perks[k] = { n, t: 'pas', d: p ? p.d : 'sin dato', src: p ? p.src : '' };
            }
        }
        // Las claves de augments se guardan por vocación (mismo nombre puede tener otro efecto)
        const conv = {};
        for (const id of Object.keys(mapa)) conv[id] = mapa[id].startsWith('aug:') ? mapa[id] + '|' + v : mapa[id];
        voc[v] = { conv };
    }

    // Genéricos
    m = conv.match(/'''Mana Leech''': Grants ([\d.]+)%/);
    perks.mana_leech = { n: 'Mana Leech', t: 'gen', v: m ? num(m[1]) : null, d: m ? `+${esNum(m[1])}% de Mana Leech` : 'sin dato' };
    m = conv.match(/'''Life Leech''': Grants ([\d.]+)%/);
    perks.life_leech = { n: 'Life Leech', t: 'gen', v: m ? num(m[1]) : null, d: m ? `+${esNum(m[1])}% de Life Leech` : 'sin dato' };
    perks.skill = { n: 'Skill Boost', t: 'gen', v: 1, d: '+1 al skill principal de tu vocación' };
    perks.vessel = { n: 'Vessel Resonance', t: 'gen', d: 'Activa un mod de la gema del dominio (Gem Atelier; las gemas no se calculan aquí).' };
    const SKILL = { knight: 'sword/axe/club fighting', paladin: 'distance fighting', sorcerer: 'magic level', druid: 'magic level', monk: 'fist fighting' };

    /* ---- Revelation ---- */
    const revDom = revelacionPorDominio(playerWheel, upd);
    const rev = {};
    for (const v of VOCS) {
        voc[v].rev = {};
        voc[v].skill = SKILL[v];
        for (const d of 'grpb') {
            const clave = revDom[v][d];
            if (!clave) { avisar(`Sin revelation: ${v} ${d}`); continue; }
            let id, def, nombre;
            if (clave.startsWith('avatar:')) { id = 'avatar_' + clave.slice(7); def = REVELACION.avatar; nombre = AVATAR[clave.slice(7)]; }
            else { id = clave; def = REVELACION[clave]; nombre = def && def.n; }
            if (!def) { avisar('Revelation sin texto: ' + clave); continue; }
            voc[v].rev[d] = id;
            if (!rev[id]) {
                rev[id] = { n: nombre, tipo: def.tipo, e: [0, 1, 2].map(s => def.e(s)) };
                // Spells que solo existen con esta Revelation Perk (para el panel RTC)
                const sp = def === REVELACION.avatar ? [nombre] : def.spell ? def.spell.split(' / ') : null;
                if (sp) rev[id].sp = sp;
            }
        }
    }
    // Verificación: los números de los textos deben seguir en TibiaWiki
    for (const def of Object.values(REVELACION)) {
        for (const [pagina, trozo] of def.check || []) {
            if (!W[pagina] || !W[pagina].includes(trozo)) avisar(`Revisar "${def.n || 'Avatar'}": no encontré "${trozo}" en ${pagina}`);
        }
    }

    /* ---- Porciones ---- */
    const porciones = slots.map(s => ({
        id: s.id, d: s.d, cap: s.cap, a: s.anillo, i: s.i, n: s.n, ded: s.ded,
        adj: [...(adj[s.e] || [])].map(idSlot).sort()
    }));
    for (const p of porciones) if (p.cap !== 50 && !p.adj.length) avisar('Porción sin vecinas: ' + p.id);

    const out = {
        actualizado: new Date().toISOString().slice(0, 10),
        fuente: 'TibiaWiki (CC BY-SA): Wheel of Destiny, Dedication/Conviction/Revelation Perks, Promotion Scroll, Updates/15.25.3a4a52 y 15.25.bd5a04. Layout de las 36 porciones y vecindad: Canary (OpenTibiaBR, GPL-2.0) con los reemplazos de augments del update 15.25.',
        reglas,
        extras,
        dominios: [
            { id: 'g', n: 'Verde', pos: 'arriba a la izquierda' },
            { id: 'r', n: 'Rojo', pos: 'arriba a la derecha' },
            { id: 'p', n: 'Morado', pos: 'abajo a la derecha' },
            { id: 'b', n: 'Azul', pos: 'abajo a la izquierda' }
        ],
        ded: porPunto,
        porciones,
        voc,
        perks,
        rev,
        avisos
    };
    fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
    fs.writeFileSync(SALIDA, JSON.stringify(out));
    const kb = (fs.statSync(SALIDA).size / 1024).toFixed(1);
    console.log(`OK: ${porciones.length} porciones, ${Object.keys(perks).length} perks, ${Object.keys(rev).length} revelation → ${path.relative(RAIZ, SALIDA)} (${kb} KB)`);
    if (avisos.length) console.log(`  ${avisos.length} aviso(s) guardados en "avisos".`);
}

main().catch(e => { console.error(e); process.exit(1); });
