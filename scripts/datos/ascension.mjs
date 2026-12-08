// Genera data/herramientas/ascension.json desde la wiki oficial de RubinOT.
// Uso: node scripts/datos/ascension.mjs
// Fuente: https://wiki.rubinot.com/pt-BR/ascension (HTML renderizado en servidor, Next.js).
// - Una sola petición (con cache en os.tmpdir()); solo se parsea texto, nunca se ejecuta nada.
// - Extrae: Season actual, requisito de level del Solo Ascension, slots y categorías, General Bonuses,
//   razas, elementos, recompensas de la Season y las reglas de requisitos de los Perks.
// - Si algún día la wiki publica los items de cada Perk (tabla con cantidades), quedan en "perks".
//   Hoy (Season 02) la wiki NO los publica: solo dice que se pagan con gold coins + items de la
//   Ascension Stash, que la cantidad escala con el level (Solo) o con los miembros (Guild) y que el
//   Perk V pide una pieza de set.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const URL_PAG = 'https://wiki.rubinot.com/pt-BR/ascension';
const UA = 'tibia-tools-data-script/1.0';
const CACHE_DIR = path.join(os.tmpdir(), 'rt-datos-cache');
const CACHE = path.join(CACHE_DIR, 'rubinot-ascension.html');
const CACHE_HORAS = process.env.RT_CACHE_HORAS !== undefined ? Number(process.env.RT_CACHE_HORAS) : 24;
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SALIDA = path.join(RAIZ, 'data', 'herramientas', 'ascension.json');

const dormir = (ms) => new Promise(r => setTimeout(r, ms));

async function bajar() {
    try {
        const st = fs.statSync(CACHE);
        if ((Date.now() - st.mtimeMs) / 3.6e6 < CACHE_HORAS) return fs.readFileSync(CACHE, 'utf8');
    } catch (e) { /* sin cache */ }
    for (let intento = 1; ; intento++) {
        let res;
        try { res = await fetch(URL_PAG, { headers: { 'User-Agent': UA } }); } catch (e) {
            if (intento >= 4) throw e;
            await dormir(2000 * intento);
            continue;
        }
        if (res.status === 429 || res.status >= 500) {
            if (intento >= 4) throw new Error('HTTP ' + res.status);
            await dormir(3000 * intento);
            continue;
        }
        if (!res.ok) throw new Error('HTTP ' + res.status + ' en ' + URL_PAG);
        const html = await res.text();
        fs.mkdirSync(CACHE_DIR, { recursive: true });
        fs.writeFileSync(CACHE, html);
        return html;
    }
}

const ent = (s) => String(s).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const texto = (s) => ent(String(s).replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Bloque HTML de la sección con id dado (hasta la siguiente sección con id conocido). */
function seccion(html, id) {
    const i = html.indexOf('id="' + id + '"');
    if (i < 0) return '';
    const resto = html.slice(i + id.length + 5);
    const j = resto.search(/id="(?:information|how-it-works|general-bonus|race-damage|elemental-damage|elemental-defense|perks|perk-requirements|ascension-stash|system-switch|ascension-modes|requirements|mode-progression|contributing|member-update|reroll|season-rewards|ascension-content)"/);
    return j < 0 ? resto.slice(0, 40000) : resto.slice(0, j);
}

/** Textos de traducción (next-intl) embebidos en el payload RSC: objeto "ascension". */
function i18n(html, clave) {
    const re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
    let m, all = '';
    while ((m = re.exec(html))) {
        try { all += JSON.parse('"' + m[1] + '"'); } catch (e) { /* trozo raro: se ignora */ }
    }
    const i = all.indexOf('"' + clave + '":{');
    if (i < 0) return null;
    let j = all.indexOf('{', i), d = 0, k = j;
    for (; k < all.length; k++) {
        if (all[k] === '{') d++;
        else if (all[k] === '}') { d--; if (!d) break; }
    }
    try { return JSON.parse(all.slice(j, k + 1)); } catch (e) { return null; }
}

// Descripción en español de cada General Bonus (texto propio; el nombre es el del juego).
const GENERAL_ES = {
    experience: 'Más % de experiencia ganada.',
    stamina_regeneration: 'La Stamina se regenera más rápido.',
    fast_exercise: 'Entrenas más rápido con Exercise Weapons.',
    life_leech: 'Más % de Life Leech.',
    mana_leech: 'Más % de Mana Leech.',
    critical: 'Más % de probabilidad de golpe crítico.',
    skill: 'Sube el skill principal de tu vocación.',
    weapon_proficiency: 'Más % de experiencia de Weapon Proficiency.',
    familiar_damage: 'Tu Familiar hace más daño.',
    loot: 'Más % de loot de los monstruos que matas.'
};

async function run() {
    const html = await bajar();
    const avisos = [];

    const season = (/>\s*Season\s*(\d{1,3})\s*<\/p>/.exec(html) || [])[1];
    if (!season) avisos.push('No se encontró la Season en el banner');
    const soloLevel = Number((/Solo Ascension:\s*level\s*(\d+)/i.exec(texto(html)) || [])[1]) || null;

    const t = i18n(html, 'ascension');
    if (!t) avisos.push('No se encontró el bloque de textos "ascension"');

    const general = [];
    const gb = t && t.general_bonus && t.general_bonus.bonuses;
    if (gb) {
        for (const [k, v] of Object.entries(gb)) {
            general.push({ id: k, n: v.name, es: GENERAL_ES[k] || null, pt: v.effect });
            if (!GENERAL_ES[k]) avisos.push('General Bonus sin texto en español: ' + k);
        }
    }

    const alts = (bloque) => [...bloque.matchAll(/<img alt="([^"]+)"/g)].map(m => ent(m[1])).filter(a => !/icon|^$/i.test(a));
    const razas = [...new Set(alts(seccion(html, 'race-damage')))];
    const elementos = [...new Set(alts(seccion(html, 'elemental-damage')))];

    const recompensas = [];
    const rew = seccion(html, 'season-rewards');
    for (const m of rew.matchAll(/<tr[^>]*>\s*<td[^>]*>#(?:<!-- -->)?\s*(\d+)\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/g)) {
        recompensas.push({ n: Number(m[1]), item: texto(m[2]) });
    }
    if (!recompensas.length) avisos.push('No se encontraron las recompensas de la Season');

    // Slots (tabla "Como funciona"): 1 ao 3 -> General Bonus, 4 -> Race Damage, 5 -> Elemental Damage, 6 -> Elemental Defense
    const tb = t && t.how_it_works && t.how_it_works.table;
    const slots = tb ? [
        { slots: [1, 2, 3], cat: tb.general_bonus },
        { slots: [4], cat: tb.race_damage },
        { slots: [5], cat: tb.elemental_damage },
        { slots: [6], cat: tb.elemental_defense }
    ] : [];

    // ¿La wiki publica items por Perk? Buscamos una tabla de requisitos con cantidades en la sección de Perks.
    const perkSec = texto(seccion(html, 'perk-requirements'));
    const perks = [];
    const hayTablaItems = /Perk\s+I\b[^.]{0,80}\d[\d.]*\s*x?\s*[A-Z][a-z]+/.test(perkSec) && /<table/.test(seccion(html, 'perk-requirements'));
    if (hayTablaItems) avisos.push('Parece haber una tabla de items por Perk: revisar el parser (no implementado porque hoy no existe).');

    const p = (t && t.perks) || {};
    const reglas = [];
    if (p.item_1) reglas.push({ id: 'cincoPerks', es: 'Cada uno de los 6 slots tiene 5 Perks (I a V) que se desbloquean en orden; los bonos se acumulan.' });
    if (p.unlock_item_1) reglas.push({ id: 'gold', es: 'El gold se descuenta de lo que llevas encima y del banco.' });
    if (p.unlock_item_2) reglas.push({ id: 'stash', es: 'Los items se descuentan de la Ascension Stash (se abre desde cualquier Locker; es por personaje).' });
    if (p.unlock_item_3 || p.attention) reglas.push({ id: 'escala', es: 'Solo Ascension: la cantidad de cada Perk escala con tu level. Guild Ascension: se multiplica por la cantidad de miembros elegibles de la guild.' });
    if (p.unlock_item_4) reglas.push({ id: 'perk5', es: 'En el Perk V el item pedido es una pieza de set: sirve cualquier pieza de ese set.' });
    const minGuild = Number((/mais de (\d+) membros eleg/i.exec(texto(html)) || [])[1]) || null;
    if (!minGuild) avisos.push('No se encontró el mínimo de miembros del Guild Ascension');
    if (soloLevel || minGuild) {
        reglas.push({ id: 'requisitos', es: [soloLevel ? `Solo Ascension desde level ${soloLevel}` : '', minGuild ? `Guild Ascension requiere una guild con más de ${minGuild} miembros elegibles` : ''].filter(Boolean).join('; ') + '.' });
    }
    reglas.push({ id: 'reset', es: 'Al terminar la Season se reinicia todo, incluidos los bonos.' });

    const out = {
        actualizado: new Date().toISOString().slice(0, 10),
        fuente: URL_PAG,
        season: season ? 'Season ' + season.padStart(2, '0') : null,
        soloLevel,
        guildMinMiembros: minGuild,
        slots,
        general,
        razas,
        elementos,
        recompensas,
        reglas,
        perksPublicados: perks.length > 0,
        perks,
        nota: perks.length ? '' : 'La wiki oficial no publica la lista de items ni las cantidades de cada Perk: la cantidad depende de tu level (Solo) o de los miembros de la guild (Guild). Copia los requisitos desde la ventana de Ascension del juego.'
    };
    fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
    fs.writeFileSync(SALIDA, JSON.stringify(out));
    console.log(`ascension.json: ${out.season}, ${general.length} General Bonuses, ${razas.length} razas, ${elementos.length} elementos, ${recompensas.length} recompensas, perks publicados: ${out.perksPublicados}.`);
    if (avisos.length) console.log('Avisos:\n - ' + avisos.join('\n - '));
}

run().catch(e => { console.error(e); process.exit(1); });
