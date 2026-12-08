#!/usr/bin/env node
/**
 * Genera data/herramientas/imbuements.json a partir de TibiaWiki (CC BY-SA).
 *
 *   node scripts/datos/imbuements.mjs
 *
 * Fuentes:
 *  - https://tibia.fandom.com/wiki/Imbuing                 (tarifas, duración, tablas, grupos, desbloqueo de Powerful)
 *  - https://tibia.fandom.com/wiki/Basic_Vampirism (etc.)  ({{Infobox Imbuement}} de cada tier: efecto, slots, materiales)
 *  - https://tibia.fandom.com/wiki/Template:Imbuement_Effect/*  (texto del efecto)
 *  - https://tibia.fandom.com/wiki/Module:ItemPrices/data  (lo que vende Yana por Gold Tokens)
 *  - https://github.com/opentibiabr/canary (data-otservbr-global/npc/yana.lua): contenido de cada paquete de Yana
 *    (se usa solo para comprobar que los paquetes son acumulativos; Canary es la base de muchos OT como RubinOT).
 *
 * Sin dependencias npm. Peticiones secuenciales con pausa, cache fuera del repo (os.tmpdir()).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SALIDA = path.join(RAIZ, 'data', 'herramientas', 'imbuements.json');
const CACHE = path.join(os.tmpdir(), 'rt-datos-cache', 'imbuements');
const API = 'https://tibia.fandom.com/api.php';
const UA = 'tibia-tools-data-script/1.0';
const PAUSA_MS = 400;
const CANARY_YANA = 'https://raw.githubusercontent.com/opentibiabr/canary/main/data-otservbr-global/npc/yana.lua';

const avisos = [];
const aviso = (m) => { avisos.push(m); console.warn('AVISO:', m); };
const dormir = (ms) => new Promise(r => setTimeout(r, ms));

/* ---------------- descarga con cache ---------------- */
let ultima = 0;
async function bajar(url) {
    fs.mkdirSync(CACHE, { recursive: true });
    const archivo = path.join(CACHE, crypto.createHash('sha1').update(url).digest('hex') + '.txt');
    if (fs.existsSync(archivo) && !process.argv.includes('--sin-cache')) return fs.readFileSync(archivo, 'utf8');
    for (let intento = 1; intento <= 5; intento++) {
        const espera = PAUSA_MS - (Date.now() - ultima);
        if (espera > 0) await dormir(espera);
        ultima = Date.now();
        let res;
        try {
            res = await fetch(url, { headers: { 'User-Agent': UA } });
        } catch (e) {
            console.warn(`  error de red (${e.message}), reintento ${intento}`);
            await dormir(2000 * intento);
            continue;
        }
        if (res.status === 429 || res.status >= 500) {
            console.warn(`  HTTP ${res.status}, reintento ${intento}`);
            await dormir(3000 * intento);
            continue;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
        const txt = await res.text();
        fs.writeFileSync(archivo, txt);
        return txt;
    }
    throw new Error('No se pudo bajar ' + url);
}

async function api(params) {
    const qs = new URLSearchParams({ format: 'json', formatversion: '2', ...params });
    return JSON.parse(await bajar(API + '?' + qs.toString()));
}

/** Wikitext de varias páginas (máx. 50 por petición). Devuelve Map título -> texto|null */
async function wikitext(titulos) {
    const out = new Map();
    for (let i = 0; i < titulos.length; i += 50) {
        const lote = titulos.slice(i, i + 50);
        const j = await api({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: lote.join('|') });
        const norm = new Map((j.query.normalized || []).map(n => [n.to, n.from]));
        for (const p of j.query.pages) {
            const txt = p.missing ? null : p.revisions[0].slots.main.content;
            out.set(norm.get(p.title) || p.title, txt);
            out.set(p.title, txt);
        }
    }
    return out;
}

/** ¿Existen estos archivos en TibiaWiki? Devuelve Set con los que existen (formato "A_B.gif"). */
async function archivosExistentes(archivos) {
    const ok = new Set();
    for (let i = 0; i < archivos.length; i += 50) {
        const lote = archivos.slice(i, i + 50);
        const j = await api({ action: 'query', prop: 'info', titles: lote.map(f => 'File:' + f).join('|') });
        for (const p of j.query.pages) {
            if (!p.missing) ok.add(p.title.replace(/^File:/, '').replace(/ /g, '_'));
        }
    }
    return ok;
}

async function categoria(cat) {
    const j = await api({ action: 'query', list: 'categorymembers', cmtitle: 'Category:' + cat, cmlimit: '500', cmnamespace: '0' });
    return j.query.categorymembers.map(m => m.title);
}

/* ---------------- parseo de wikitext ---------------- */
function infobox(txt) {
    const campos = {};
    if (!txt) return campos;
    // Campos de una línea "| clave = valor" (las plantillas de imbuement no usan valores multilínea relevantes)
    for (const linea of txt.split('\n')) {
        const m = linea.match(/^\|\s*([a-z_]+)\s*=\s*(.*)$/i);
        if (m) campos[m[1].toLowerCase()] = m[2].trim();
    }
    return campos;
}

const limpiarLinks = (s) => String(s)
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1')
    .replace(/'''?/g, '')
    .replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>/g, '')
    .trim();

/** "Vampire Teeth: 25, Bloody Pincers: 15" -> [["Vampire Teeth",25],["Bloody Pincers",15]] */
function parseAstral(s) {
    return String(s || '').split(',').map(x => x.trim()).filter(Boolean).map(x => {
        const m = x.match(/^(.+?)\s*:\s*(\d+)$/);
        if (!m) { aviso('Material sin formato reconocible: ' + x); return null; }
        return [m[1].trim(), Number(m[2])];
    }).filter(Boolean);
}

/** "25 [[Fiery Heart]]s, 5 [[Green Dragon Scale]]s" -> [["Fiery Heart",25],...] (tabla de la página Imbuing) */
function parseTablaMats(s) {
    const out = [];
    const re = /(\d+)\s*\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g;
    let m;
    while ((m = re.exec(s))) out.push([m[2].trim(), Number(m[1])]);
    return out;
}

/* ---------------- textos del efecto (en español, a partir de los argumentos de TibiaWiki) ---------------- */
const ELEM = { fire: 'Fire', ice: 'Ice', energy: 'Energy', earth: 'Earth', death: 'Death', holy: 'Holy' };
function elementoDe(cat) {
    const m = String(cat || '').match(/\b(Fire|Ice|Energy|Earth|Death|Holy)\b/i);
    return m ? m[1].toLowerCase() : null;
}
function efectoES(tipo, args, cat) {
    const [a1, a2] = args;
    const el = elementoDe(cat);
    switch (tipo) {
        case 'Scorch': case 'Venom': case 'Frost': case 'Electrify': case 'Reap':
            return `${a1} del daño físico se convierte en daño ${ELEM[el] || el}`;
        case 'Vampirism':
            return `${a1} de Life Leech` + (a2 && a2 !== '100%' ? ` (chance ${a2})` : '');
        case 'Void':
            return `${a1} de Mana Leech` + (a2 && a2 !== '100%' ? ` (chance ${a2})` : '');
        case 'Strike':
            // Template: {{{1}}} = daño crítico extra, {{{2}}} = chance de crítico
            return `+${a2} de chance de golpe crítico y +${a1} de daño crítico`;
        case 'Lich Shroud': case 'Snake Skin': case 'Dragon Hide': case 'Quara Scale': case 'Cloud Fabric': case 'Demon Presence':
            return `+${a1} de protección ${ELEM[el] || el}`;
        case 'Vibrancy':
            return `${a1} de chance de quitarte la paralysis`;
        case 'Swiftness':
            return `+${a1} de speed`;
        case 'Featherweight':
            return `+${a1} de capacidad (cap)`;
        case 'Epiphany': case 'Punch': case 'Bash': case 'Slash': case 'Chop': case 'Precision': case 'Blockade':
            return `+${a1} ${cat}`;
        default:
            return null;
    }
}

/* Notas cortas traducidas de las notas al pie de la página Imbuing (TibiaWiki). */
const SIN_NATIVO = (el) => `No se puede poner en items que ya traen protección ${el} propia.`;
const NOTAS = {
    Scorch: 'En bows y crossbows no funciona con munición de área ni con munición que ya hace daño elemental (el tiempo igual se gasta).',
    Venom: 'En bows y crossbows no funciona con munición de área ni con munición que ya hace daño elemental (el tiempo igual se gasta).',
    Frost: 'En bows y crossbows no funciona con munición de área ni con munición que ya hace daño elemental (el tiempo igual se gasta).',
    Electrify: 'En bows y crossbows no funciona con munición de área ni con munición que ya hace daño elemental (el tiempo igual se gasta).',
    Reap: 'En bows y crossbows no funciona con munición de área ni con munición que ya hace daño elemental (el tiempo igual se gasta).',
    Vampirism: 'No se puede poner en armas que ya traen Life Leech propio.',
    Void: 'El leech es exacto contra un solo objetivo; si pegas a varios con el mismo ataque rinde menos.',
    Strike: 'Powerful Strike no entra en wands/rods de level menor a 150. Cobra Wand y Lion Rod no aceptan Strike.',
    'Lich Shroud': SIN_NATIVO('Death') + ' La protección Death es más baja que la de los otros elementos.',
    'Snake Skin': SIN_NATIVO('Earth'),
    'Dragon Hide': SIN_NATIVO('Fire'),
    'Quara Scale': SIN_NATIVO('Ice'),
    'Cloud Fabric': SIN_NATIVO('Energy'),
    'Demon Presence': SIN_NATIVO('Holy'),
    Vibrancy: 'Contra paralysis de otros jugadores (PvP) funciona siempre.',
    Swiftness: 'No entra en botas que ya dan speed (salvo Pair of Soulwalkers y Pair of Soulstalkers). Su tiempo corre aunque no estés en combate.',
    Featherweight: 'Va en la mochila (backpack). Su tiempo corre aunque no estés en combate.',
    Epiphany: 'Solo en wands, rods y cascos exclusivos de mago (Sorcerer/Druid); algunos cascos tienen excepciones.'
};

const ID = (tipo) => tipo.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const TIERS = ['Basic', 'Intricate', 'Powerful'];

const GRUPOS = {
    'attack imbuements': 'dano',
    'protective imbuements': 'proteccion',
    'support imbuements': 'soporte',
    'skill improving imbuements': 'skill'
};

/* ---------------- main ---------------- */
async function main() {
    console.log('Bajando lista de imbuements…');
    const basicos = await categoria('Basic Imbuements');
    const tipos = basicos.map(t => t.replace(/^Basic /, '')).sort();
    console.log(`  ${tipos.length} imbuements:`, tipos.join(', '));

    // Página Imbuing
    const pag = await wikitext(['Imbuing']);
    const imbuing = pag.get('Imbuing');
    if (!imbuing) throw new Error('No se encontró la página Imbuing');

    // Tarifas
    const tarifa = (re) => { const m = imbuing.match(re); return m ? Number(m[1].replace(/[.,]/g, '')) : null; };
    const tarifas = {
        basic: tarifa(/Basic Imbuement:\s*([\d.,]+)\s*gold/i),
        intricate: tarifa(/Intricate Imbuement:\s*([\d.,]+)\s*gold/i),
        powerful: tarifa(/Powerful Imbuement:\s*([\d.,]+)\s*gold/i),
        limpiar: tarifa(/Clearing Imbu\w*:\s*([\d.,]+)\s*gold/i)
    };
    for (const [k, v] of Object.entries(tarifas)) if (v === null) aviso('Sin tarifa para ' + k);
    const mDur = imbuing.match(/lasts for (\d+) hours/i);
    const duracion = mDur ? Number(mDur[1]) : null;
    if (!duracion) aviso('Sin duración en la página Imbuing');

    // Grupos (=== Attack Imbuements === …) y materiales de las tablas
    const grupo = {};
    const tabla = {}; // "Basic Scorch" -> mats
    const icono = {}; // tipo -> "Scorch.png" (icono que usa la página Imbuing en cada tabla)
    let grupoActual = null;
    let filaActual = null;
    let iconoActual = null;
    for (const linea of imbuing.split('\n')) {
        const h3 = linea.match(/^===\s*([^=]+?)\s*===\s*$/);
        if (h3) { grupoActual = GRUPOS[h3[1].toLowerCase()] || null; continue; }
        if (/^==[^=]/.test(linea)) grupoActual = null;
        const fi = linea.match(/^\[\[File:([^|\]]+\.(?:png|gif))/i);
        if (fi) { iconoActual = fi[1].trim().replace(/ /g, '_'); continue; }
        const fila = linea.match(/^\|\s*\[\[((?:Basic|Intricate|Powerful) [^\]|]+)\]\]\s*$/);
        if (fila) {
            filaActual = fila[1];
            const tipo = filaActual.replace(/^(Basic|Intricate|Powerful) /, '');
            if (grupoActual && !grupo[tipo]) grupo[tipo] = grupoActual;
            if (iconoActual && !icono[tipo]) icono[tipo] = iconoActual;
            continue;
        }
        if (filaActual && /^\|\s*\d+\s*\[\[/.test(linea)) {
            tabla[filaActual] = parseTablaMats(linea);
            filaActual = null;
        }
    }

    // Desbloqueo de Powerful
    const desbloqueo = {};
    const secDes = imbuing.split(/==\s*Unlocking Powerful Imbuements\s*==/)[1];
    if (secDes) {
        for (const linea of secDes.split(/\n==[^=]/)[0].split('\n')) {
            if (!/^\*/.test(linea)) continue;
            const [izq, der] = linea.split(/\s+[–-]\s+/);
            if (!der) continue;
            const como = limpiarLinks(der).replace(/[;.]\s*$/, '')
                .replace(/\bdefeating\b/gi, 'derrotar a')
                // "the" en minúscula es artículo; "The" con mayúscula es parte del nombre (The Dream Courts Quest)
                .replace(/\bcompleting the\b/g, 'completar la')
                .replace(/\bcompleting\b/gi, 'completar')
                .replace(/\bduring the\b/g, 'durante la')
                .replace(/\s+or\s+/gi, ' o ');
            const re = /\[\[Powerful ([^\]|]+)(?:\|[^\]]*)?\]\]/g;
            let m;
            while ((m = re.exec(izq))) desbloqueo[m[1].trim()] = como;
        }
    }

    // Infobox de cada tier
    const titulos = tipos.flatMap(t => TIERS.map(p => `${p} ${t}`));
    const paginas = await wikitext(titulos);

    // Plantillas de efecto (solo para el texto en inglés de respaldo)
    const plantillas = await wikitext(tipos.map(t => `Template:Imbuement Effect/${t}`));

    // Gold Tokens: lo que vende Yana (Module:ItemPrices/data)
    const modulo = (await wikitext(['Module:ItemPrices/data'])).get('Module:ItemPrices/data') || '';
    const iYana = modulo.indexOf('["Yana"]');
    const bloqueYana = iYana >= 0 ? modulo.slice(iYana, modulo.indexOf('\n\t["', iYana + 10)) : '';
    const yana = {}; // tipo -> {basic:2,...}
    {
        const re = /\["item"\]\s*=\s*"(Basic|Intricate|Powerful) ([^"]+)",\s*\["price"\]\s*=\s*(\d+),\s*\["currency"\]\s*=\s*"gold token"/g;
        let m;
        while ((m = re.exec(bloqueYana))) {
            (yana[m[2]] = yana[m[2]] || {})[m[1].toLowerCase()] = Number(m[3]);
        }
    }
    if (!Object.keys(yana).length) aviso('No se encontraron ofertas de Yana en Module:ItemPrices/data');
    const notaYana = (modulo.match(/\["astralsources"\]\s*=\s*"([^"]+)"/) || [])[1] || null;

    // Comprobación con Canary: ¿los paquetes son acumulativos?
    let acumulativo = null;
    try {
        const lua = await bajar(CANARY_YANA);
        const conteos = {};
        for (const tipo of ['strike', 'vampirism', 'void']) {
            const iT = lua.indexOf(`["${tipo}"] = {`);
            if (iT < 0) continue;
            conteos[tipo] = {};
            for (const nivel of ['basic', 'intricate', 'powerful']) {
                const iN = lua.indexOf(`["${nivel}"] = {`, iT);
                const fin = lua.indexOf('value =', iN);
                conteos[tipo][nivel] = (lua.slice(iN, fin).match(/\{\s*id\s*=/g) || []).length;
            }
        }
        acumulativo = Object.values(conteos).length > 0 &&
            Object.values(conteos).every(c => c.basic === 1 && c.intricate === 2 && c.powerful === 3);
        console.log('  Paquetes de Yana en Canary (n.º de materiales por nivel):', JSON.stringify(conteos));
    } catch (e) {
        aviso('No se pudo leer yana.lua de Canary: ' + e.message);
    }

    // Armar imbuements
    const imbuements = [];
    const todosMats = new Set();
    for (const tipo of tipos) {
        const tiers = [];
        let cat = null;
        // Cantidades por material: votación entre infobox (3 tiers) y tabla de la página Imbuing (3 filas)
        const votos = {};
        const votar = (mats, fuente) => mats.forEach(([n, q]) => {
            (votos[n] = votos[n] || []).push({ q, fuente });
        });
        const crudos = [];
        for (const pref of TIERS) {
            const titulo = `${pref} ${tipo}`;
            const ib = infobox(paginas.get(titulo));
            if (!ib.name) { aviso('Falta infobox de ' + titulo); continue; }
            cat = cat || ib.category;
            const mEf = String(ib.effect || '').match(/\{\{\s*Imbuement Effect\/([^|}]+)((?:\|[^|}]*)*)\}\}/);
            const args = mEf ? mEf[2].split('|').slice(1).map(s => s.trim()) : [];
            const mats = parseAstral(ib.astralsources);
            votar(mats, 'infobox ' + titulo);
            if (tabla[titulo]) votar(tabla[titulo], 'tabla Imbuing ' + titulo);
            else aviso('Sin fila en la tabla de Imbuing para ' + titulo);
            const slots = String(ib.slots || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
            let efecto = efectoES(tipo, args, ib.category);
            if (!efecto) {
                const pl = (plantillas.get(`Template:Imbuement Effect/${tipo}`) || '').replace(/<noinclude>[\s\S]*?<\/noinclude>/g, '');
                efecto = limpiarLinks(pl.replace(/\{\{\{(\d)\}\}\}/g, (_, i) => args[i - 1] || ''));
                aviso(`Efecto de ${titulo} sin traducción; se usa el texto de TibiaWiki`);
            }
            crudos.push({ t: pref, efecto, v: args, matsNombres: mats.map(m => m[0]), slots });
        }
        // Resolver cantidades
        const cantidad = {};
        for (const [n, vs] of Object.entries(votos)) {
            const cuenta = {};
            vs.forEach(v => { cuenta[v.q] = (cuenta[v.q] || 0) + 1; });
            const orden = Object.entries(cuenta).sort((a, b) => b[1] - a[1]);
            let q = Number(orden[0][0]);
            if (orden.length > 1) {
                if (orden[0][1] === orden[1][1]) {
                    // empate: manda la tabla de la página Imbuing
                    const deTabla = vs.find(v => v.fuente.startsWith('tabla'));
                    if (deTabla) q = deTabla.q;
                }
                aviso(`${tipo}: cantidad de "${n}" inconsistente en TibiaWiki (${vs.map(v => v.q + ' en ' + v.fuente).join('; ')}). Se usa ${q}.`);
            }
            cantidad[n] = q;
        }
        // Orden de materiales: el de la infobox Powerful (base → intricate → powerful)
        const union = [];
        for (const c of crudos) for (const n of c.matsNombres) if (!union.includes(n)) union.push(n);
        // Slots: los de la infobox del tier más alto (la más completa); las diferencias entre tiers se avisan
        const slotsImb = crudos.length ? crudos[crudos.length - 1].slots : [];
        for (const c of crudos) {
            if (c.slots.slice().sort().join(',') !== slotsImb.slice().sort().join(',')) {
                aviso(`${c.t} ${tipo}: slots distintos en TibiaWiki (${c.slots.join(', ')}) vs Powerful (${slotsImb.join(', ')}). Se usan los de Powerful.`);
            }
        }

        for (let i = 0; i < crudos.length; i++) {
            const c = crudos[i];
            const tier = { t: c.t, efecto: c.efecto, mats: union.slice(0, i + 1).map(n => [n, cantidad[n]]) };
            // comprobación: la infobox debería traer exactamente i+1 materiales
            if (c.matsNombres.length !== i + 1) aviso(`${c.t} ${tipo}: la infobox trae ${c.matsNombres.length} materiales (se esperaban ${i + 1}).`);
            tiers.push(tier);
            tier.mats.forEach(([n]) => todosMats.add(n));
        }

        const el = elementoDe(cat);
        const imb = {
            id: ID(tipo),
            n: tipo,
            cat: grupo[tipo] || null,
            efecto_tipo: cat === 'Hit Points Leech' ? 'Life Leech' : cat,
            slots: slotsImb,
            tiers
        };
        if (!imb.cat) aviso('Sin grupo para ' + tipo);
        if (el) imb.el = el;
        if (desbloqueo[tipo]) imb.desbloqueo = desbloqueo[tipo];
        if (NOTAS[tipo]) imb.nota = NOTAS[tipo];
        if (yana[tipo]) imb.gt = true;
        imbuements.push(imb);
    }

    // Imágenes (solo nombres de archivo; no se descargan)
    console.log('Comprobando nombres de archivo de imágenes en TibiaWiki…');
    const archivoDe = (n) => n.trim().replace(/\s+/g, '_') + '.gif';
    const candidatos = [
        ...imbuements.map(i => icono[i.n]).filter(Boolean),
        ...[...todosMats].map(archivoDe)
    ];
    const existen = await archivosExistentes(candidatos);
    for (const imb of imbuements) {
        const f = icono[imb.n];
        if (f && existen.has(f)) imb.img = f;
        else aviso('Sin icono en TibiaWiki para ' + imb.n + (f ? ' (' + f + ')' : ''));
    }
    const img = {};
    for (const n of [...todosMats].sort()) {
        const f = archivoDe(n);
        if (existen.has(f)) img[n] = f; else aviso('Sin imagen de material en TibiaWiki: ' + f);
    }

    // Regla de Gold Tokens
    const tiposYana = Object.keys(yana).sort();
    const tokens = {};
    for (const nivel of ['basic', 'intricate', 'powerful']) {
        const vals = [...new Set(tiposYana.map(t => yana[t][nivel]).filter(v => v !== undefined))];
        if (vals.length !== 1) aviso(`Precio en Gold Tokens distinto entre imbuements para ${nivel}: ${vals.join(', ')}`);
        tokens[nivel] = vals.length ? Math.max(...vals) : null;
    }
    if (acumulativo === false) aviso('Los paquetes de Yana en Canary NO parecen acumulativos: revisar la regla.');

    const gold_token = {
        npc: 'Yana',
        lugar: "Adventurers' Guild",
        imbuements: tiposYana.map(ID),
        tokens,
        paquete: 'completo',
        nota_tibiawiki: notaYana,
        acumulativo_verificado: acumulativo,
        fuentes: [
            'https://tibia.fandom.com/wiki/Yana',
            'https://tibia.fandom.com/wiki/Module:ItemPrices/data',
            'https://tibia.fandom.com/wiki/Updates/11.40.5409',
            CANARY_YANA
        ]
    };

    const salida = {
        actualizado: new Date().toISOString().slice(0, 10),
        fuente: 'TibiaWiki (tibia.fandom.com, CC BY-SA): Imbuing, Infobox Imbuement de cada tier, Yana y Module:ItemPrices/data',
        duracion_h: duracion,
        tarifas,
        gold_token,
        imbuements,
        img
    };

    fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
    fs.writeFileSync(SALIDA, JSON.stringify(salida));
    const kb = (fs.statSync(SALIDA).size / 1024).toFixed(1);
    console.log(`\nListo: ${SALIDA} (${kb} KB)`);
    console.log(`  ${imbuements.length} imbuements, ${imbuements.reduce((a, i) => a + i.tiers.length, 0)} tiers, ${todosMats.size} materiales`);
    console.log('  Tarifas:', JSON.stringify(tarifas), '· duración', duracion, 'h');
    console.log('  Gold Token (Yana):', JSON.stringify(tokens), 'para', tiposYana.join(', '), '· acumulativo:', acumulativo);
    console.log('  Por grupo:', JSON.stringify(imbuements.reduce((a, i) => { a[i.cat] = (a[i.cat] || 0) + 1; return a; }, {})));
    if (avisos.length) console.log(`\n${avisos.length} aviso(s) — revisar arriba.`);
}

main().catch(e => { console.error(e); process.exit(1); });
