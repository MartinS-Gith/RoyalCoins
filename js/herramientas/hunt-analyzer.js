/* =========================================================
   Hunt Analyzer para RubinOT
   Lee el texto de "Copy to clipboard" del Hunting Session Analyser (solo)
   y del Party Hunt Analyser (party). Todo corre en el navegador.
   ========================================================= */
(function () {
    'use strict';

    /* ========================= Parser (lógica pura) ========================= */

    /** Número del analyzer: "2,108,409" "2.108.409" "2 108 409" "-322,665" "0" */
    function parseNumero(s) {
        if (s === null || s === undefined) return NaN;
        let t = String(s).trim()
            .replace(/[−‒–—]/g, '-')
            .replace(/[\s  ']/g, '')
            .replace(/(gp|gold)$/i, '');
        const neg = t.startsWith('-');
        t = t.replace(/^[-+]/, '');
        if (/^\d{1,3}([.,]\d{3})+$/.test(t)) t = t.replace(/[.,]/g, '');
        else if (/^\d+$/.test(t)) { /* ok */ }
        else if (/^\d+[.,]\d+$/.test(t)) t = t.replace(',', '.');
        else return NaN;
        const v = Number(t);
        return neg ? -v : v;
    }

    const CAMPOS = {
        'raw xp gain': 'xpRaw', 'xp gain': 'xp', 'raw xp/h': 'xpRawH', 'xp/h': 'xpH',
        'loot': 'loot', 'supplies': 'supplies', 'balance': 'balance',
        'damage': 'damage', 'damage/h': 'damageH', 'healing': 'healing', 'healing/h': 'healingH'
    };
    const CAMPOS_JUGADOR = ['loot', 'supplies', 'balance', 'damage', 'healing'];
    const esNum = (v) => typeof v === 'number' && isFinite(v);

    function fechaDe(a, mes, d, h, mi, s) { return new Date(+a, +mes - 1, +d, +h, +mi, +s); }

    /**
     * Lee el texto pegado. Devuelve un objeto con todo lo que encontró y `tipo`:
     * 'solo' | 'party' | null (no se reconoce).
     */
    function parseAnalyzer(texto) {
        const r = {
            tipo: null, desde: null, hasta: null, sesionTxt: null, sesionMin: null, segundos: null,
            lootType: null, campos: {}, monstruos: [], items: [], jugadores: [], ignoradas: 0
        };
        const lineas = String(texto || '').replace(/\r\n?/g, '\n').replace(/[  ]/g, ' ').split('\n');
        let seccion = null;   // 'monstruos' | 'items'
        let jugador = null;

        for (const crudo of lineas) {
            const l = crudo.trim().replace(/^[>*•-]\s+(?=\S)/, '');
            if (!l) continue;

            // "211x hellspawn" / "3x a demonic finger"
            const mc = l.match(/^(\d[\d.,]*)\s*x\s+(.+)$/i);
            if (mc) {
                const n = parseNumero(mc[1]);
                if (seccion && esNum(n)) {
                    let nombre = mc[2].trim();
                    if (seccion === 'items') nombre = nombre.replace(/^(an?|the)\s+/i, '');
                    const lista = seccion === 'monstruos' ? r.monstruos : r.items;
                    const prev = lista.find(x => x.nombre.toLowerCase() === nombre.toLowerCase());
                    if (prev) prev.n += n; else lista.push({ nombre, n });
                } else {
                    r.ignoradas++;
                }
                continue;
            }

            const kv = l.match(/^([A-Za-z][A-Za-z /]*?)\s*:\s*(.*)$/);
            if (kv) {
                const k = kv[1].toLowerCase().replace(/\s+/g, ' ').trim();
                const v = kv[2].trim();
                if (k === 'session data') {
                    seccion = null;
                    jugador = null;
                    const m = v.match(/(\d{4})-(\d{1,2})-(\d{1,2}),?\s+(\d{1,2}):(\d{2}):(\d{2})\s+to\s+(\d{4})-(\d{1,2})-(\d{1,2}),?\s+(\d{1,2}):(\d{2}):(\d{2})/i);
                    if (m) {
                        r.desde = fechaDe(m[1], m[2], m[3], m[4], m[5], m[6]);
                        r.hasta = fechaDe(m[7], m[8], m[9], m[10], m[11], m[12]);
                    }
                    continue;
                }
                if (k === 'session') {
                    jugador = null;
                    const m = v.match(/^(\d+):(\d{2})\s*h?$/i);
                    if (m) { r.sesionMin = Number(m[1]) * 60 + Number(m[2]); r.sesionTxt = v; }
                    continue;
                }
                if (k === 'killed monsters') { seccion = 'monstruos'; jugador = null; continue; }
                if (k === 'looted items') { seccion = 'items'; jugador = null; continue; }
                seccion = null;
                if (k === 'loot type') { r.lootType = v; jugador = null; continue; }
                const campo = CAMPOS[k];
                if (!campo) { r.ignoradas++; continue; }
                const n = parseNumero(v);
                if (!esNum(n)) { r.ignoradas++; continue; }
                // Los campos que solo existen en el analyzer solo (XP, /h) cierran cualquier bloque de jugador
                if (!CAMPOS_JUGADOR.includes(campo)) jugador = null;
                if (jugador) jugador[campo] = n;
                else r.campos[campo] = n;
                continue;
            }

            if (seccion && /^none$/i.test(l)) continue;

            // Línea sin ":" ni "Nx": nombre de un jugador del party ("Nombre (Leader)")
            seccion = null;
            const leader = /\(\s*leader\s*\)\s*$/i.test(l);
            const nombre = l.replace(/\s*\(\s*leader\s*\)\s*$/i, '').trim();
            jugador = { nombre, leader };
            r.jugadores.push(jugador);
        }

        // Solo cuentan como jugadores los bloques que traen datos
        const todos = r.jugadores;
        r.jugadores = todos.filter(j => CAMPOS_JUGADOR.some(c => esNum(j[c])));
        r.ignoradas += todos.length - r.jugadores.length;

        // Duración: diferencia exacta entre fechas (es lo que usa el cliente para las /h); si no, "Session: HH:MMh"
        if (r.desde && r.hasta) {
            const s = (r.hasta - r.desde) / 1000;
            if (s > 0 && s < 14 * 86400) r.segundos = s;
        }
        if (r.segundos === null && esNum(r.sesionMin) && r.sesionMin > 0) r.segundos = r.sesionMin * 60;

        const c = r.campos;
        if (r.jugadores.length) r.tipo = 'party';
        else if (['xpRaw', 'xp', 'xpRawH', 'xpH', 'damageH', 'healingH', 'loot', 'supplies', 'balance'].some(k => esNum(c[k])) ||
            r.monstruos.length || r.items.length) r.tipo = 'solo';
        return r;
    }

    const porHora = (v, horas) => (esNum(v) && horas > 0) ? v / horas : null;

    function calcularSolo(p) {
        const c = p.campos;
        const horas = p.segundos ? p.segundos / 3600 : null;
        let balance = esNum(c.balance) ? c.balance : (esNum(c.loot) && esNum(c.supplies) ? c.loot - c.supplies : null);
        const killsTotal = p.monstruos.reduce((a, m) => a + m.n, 0);
        return {
            horas,
            balance,
            profitH: porHora(balance, horas),
            loot: esNum(c.loot) ? c.loot : null,
            lootH: porHora(c.loot, horas),
            supplies: esNum(c.supplies) ? c.supplies : null,
            suppliesH: porHora(c.supplies, horas),
            xp: esNum(c.xp) ? c.xp : null,
            xpH: esNum(c.xpH) ? c.xpH : porHora(c.xp, horas),
            xpRaw: esNum(c.xpRaw) ? c.xpRaw : null,
            xpRawH: esNum(c.xpRawH) ? c.xpRawH : porHora(c.xpRaw, horas),
            damage: esNum(c.damage) ? c.damage : null,
            damageH: esNum(c.damageH) ? c.damageH : porHora(c.damage, horas),
            healing: esNum(c.healing) ? c.healing : null,
            healingH: esNum(c.healingH) ? c.healingH : porHora(c.healing, horas),
            killsTotal,
            killsH: porHora(killsTotal, horas),
            monstruos: p.monstruos.slice().sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre)),
            items: p.items.slice().sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre))
        };
    }

    /**
     * Transferencias para que todos queden con el mismo profit.
     * Trabaja en enteros escalados por N (balance*N - total) para que la suma cuadre exacto,
     * y empareja siempre al que más debe con el que más tiene que recibir (máx. N-1 transferencias).
     */
    function transferencias(miembros) {
        const n = miembros.length;
        if (n < 2) return [];
        const total = miembros.reduce((a, m) => a + m.balance, 0);
        const pagan = [], reciben = [];
        miembros.forEach(m => {
            const d = m.balance * n - total;          // > 0: le sobra, paga; < 0: recibe
            if (d > 0) pagan.push({ nombre: m.nombre, d });
            else if (d < 0) reciben.push({ nombre: m.nombre, d: -d });
        });
        pagan.sort((a, b) => b.d - a.d);
        reciben.sort((a, b) => b.d - a.d);
        const out = [];
        let i = 0, j = 0;
        while (i < pagan.length && j < reciben.length) {
            const x = Math.min(pagan[i].d, reciben[j].d);
            const gp = Math.round(x / n);
            if (gp >= 1) out.push({ de: pagan[i].nombre, para: reciben[j].nombre, gp, cmd: `transfer ${gp} to ${reciben[j].nombre}` });
            pagan[i].d -= x;
            reciben[j].d -= x;
            if (pagan[i].d === 0) i++;
            if (reciben[j].d === 0) j++;
        }
        return out;
    }

    function calcularParty(p) {
        const horas = p.segundos ? p.segundos / 3600 : null;
        const miembros = p.jugadores.map(j => {
            const loot = esNum(j.loot) ? j.loot : 0;
            const supplies = esNum(j.supplies) ? j.supplies : 0;
            const balance = esNum(j.balance) ? j.balance : loot - supplies;
            return { nombre: j.nombre, leader: !!j.leader, loot, supplies, balance,
                damage: esNum(j.damage) ? j.damage : 0, healing: esNum(j.healing) ? j.healing : 0 };
        });
        const n = miembros.length;
        const total = miembros.reduce((a, m) => a + m.balance, 0);
        const dmgT = miembros.reduce((a, m) => a + m.damage, 0);
        const healT = miembros.reduce((a, m) => a + m.healing, 0);
        const porPersona = n ? total / n : null;
        miembros.forEach(m => {
            m.damagePct = dmgT > 0 ? m.damage / dmgT * 100 : null;
            m.healingPct = healT > 0 ? m.healing / healT * 100 : null;
            m.ajuste = porPersona === null ? null : porPersona - m.balance; // > 0 recibe, < 0 paga
        });
        const c = p.campos;
        return {
            horas, n, miembros,
            balance: total,
            loot: miembros.reduce((a, m) => a + m.loot, 0),
            supplies: miembros.reduce((a, m) => a + m.supplies, 0),
            cabecera: { loot: esNum(c.loot) ? c.loot : null, supplies: esNum(c.supplies) ? c.supplies : null, balance: esNum(c.balance) ? c.balance : null },
            porPersona,
            porPersonaH: porHora(porPersona, horas),
            balanceH: porHora(total, horas),
            lootType: p.lootType,
            transferencias: transferencias(miembros)
        };
    }

    if (typeof module === 'object' && module.exports) {
        module.exports = { parseNumero, parseAnalyzer, calcularSolo, calcularParty, transferencias };
        return;
    }

    /* ========================= UI ========================= */
    const RT = window.RT;
    const KEY_HIST = 'hunt:historial';
    const KEY_ULTIMO = 'hunt:ultimo';
    const MAX_HIST = 100;
    const MAX_FILAS = 150;

    const EJEMPLO_SOLO = [
        'Session data: From 2026-01-10, 20:09:31 to 2026-01-10, 21:15:02',
        'Session: 01:05h',
        'Raw XP Gain: 2,108,409',
        'XP Gain: 3,162,614',
        'Raw XP/h: 1,930,876',
        'XP/h: 2,896,314',
        'Loot: 1,845,220',
        'Supplies: 612,480',
        'Balance: 1,232,740',
        'Damage: 9,874,551',
        'Damage/h: 9,043,089',
        'Healing: 1,204,337',
        'Healing/h: 1,102,929',
        'Killed Monsters:',
        '  211x hellspawn',
        '  34x dragon lord',
        '  12x dragon',
        'Looted Items:',
        '  3x a demonic finger',
        '  41x a hellspawn tail',
        '  187x a platinum coin',
        '  2950x a gold coin',
        '  6x a great spirit potion',
        '  1x a dragon scale mail'
    ].join('\n');

    const EJEMPLO_PARTY = [
        'Session data: From 2026-01-12, 21:02:10 to 2026-01-12, 22:47:55',
        'Session: 01:45h',
        'Loot Type: Market',
        'Loot: 8,452,300',
        'Supplies: 2,914,650',
        'Balance: 5,537,650',
        'Knight Ejemplo (Leader)',
        '    Loot: 5,120,400',
        '    Supplies: 1,102,300',
        '    Balance: 4,018,100',
        '    Damage: 6,512,880',
        '    Healing: 2,104,220',
        'Druid Ejemplo',
        '    Loot: 1,210,500',
        '    Supplies: 845,100',
        '    Balance: 365,400',
        '    Damage: 3,204,110',
        '    Healing: 4,880,320',
        'Paladin Ejemplo',
        '    Loot: 1,421,400',
        '    Supplies: 512,250',
        '    Balance: 909,150',
        '    Damage: 7,845,000',
        '    Healing: 820,450',
        'Sorcerer Ejemplo',
        '    Loot: 700,000',
        '    Supplies: 455,000',
        '    Balance: 245,000',
        '    Damage: 9,102,330',
        '    Healing: 410,200'
    ].join('\n');

    const $texto = document.getElementById('texto');
    const $tipo = document.getElementById('tipoDetectado');
    const $res = document.getElementById('resultado');
    const $hist = document.getElementById('historial');
    const $histRes = document.getElementById('historialResumen');

    let actual = null; // { p, r, texto }

    /* ---------- Formato ---------- */
    const esN = (v) => typeof v === 'number' && isFinite(v);
    const kk = (v) => esN(v) ? RT.kk(v) : '–';
    const gpTitle = (v) => esN(v) ? `title="${RT.esc(RT.gp(v))}"` : '';
    const numTitle = (v) => esN(v) ? `title="${RT.esc(RT.fmt(v))}"` : '';
    const signo = (v) => esN(v) ? (v > 0 ? 'rt-pos' : v < 0 ? 'rt-neg' : '') : '';
    const PEQ = ['of', 'the', 'and', 'from', 'with', 'in', 'on', 'to', 'a', 'an', 'for'];
    /** "a piece of dead brain" -> "Piece of Dead Brain" (como los nombres de TibiaWiki) */
    function nombreJuego(s) {
        return String(s || '').trim().split(/\s+/).map((w, i) => {
            const lw = w.toLowerCase();
            if (i > 0 && PEQ.includes(lw)) return lw;
            return lw.replace(/(^|[-'])([a-z])/g, (m, a, b) => a + b.toUpperCase());
        }).join(' ');
    }
    function duracion(seg) {
        if (!esN(seg)) return '–';
        const m = Math.floor(seg / 60 + 1e-9); // igual que el cliente: minutos completos
        return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`;
    }
    function fechaTxt(d) {
        if (!(d instanceof Date) || isNaN(d)) return '';
        const p = (x) => String(x).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }
    function stat(label, valor, opts = {}) {
        const cls = opts.cls || '';
        return `<div class="${opts.col || 'col-6 col-md-4'}"><div class="rt-stat h-100">
            <div class="rt-stat-label">${label}</div>
            <div class="rt-stat-value rt-num ${cls}" ${opts.title || ''}>${valor}</div>
            ${opts.sub ? `<div class="rt-note rt-num">${opts.sub}</div>` : ''}
        </div></div>`;
    }

    /* ---------- Render: solo ---------- */
    function listaConSprites(lista, tipo, total, limite) {
        const filas = lista.slice(0, limite).map(x => `<tr>
            <td class="ha-sprite-cell">${RT.sprite(nombreJuego(x.nombre), tipo)}</td>
            <td>${RT.esc(nombreJuego(x.nombre))}</td>
            <td class="rt-right rt-num">${RT.fmt(x.n)}</td>
            ${total ? `<td class="rt-right rt-num rt-note">${RT.pct(x.n / total * 100)}</td>` : ''}
        </tr>`).join('');
        const mas = lista.length > limite
            ? `<button type="button" class="btn btn-sm btn-rt-outline mt-2" data-mas="${tipo}">Mostrar ${lista.length - limite} más</button>` : '';
        return { filas, mas };
    }

    function renderSolo(p, r, limites = {}) {
        const sinHoras = !r.horas;
        const bal = r.balance;
        const titulo = esN(bal) ? (bal >= 0 ? 'Profit' : 'Waste') : 'Balance';
        const limM = limites.criaturas || MAX_FILAS;
        const limI = limites.items || MAX_FILAS;
        const mon = listaConSprites(r.monstruos, 'criaturas', r.killsTotal, limM);
        const its = listaConSprites(r.items, 'items', 0, limI);
        return `
            <div class="ha-head">
                <span class="rt-badge"><i class="bi bi-person-fill"></i> Hunt solo</span>
                ${p.desde ? `<span class="rt-note">${RT.esc(fechaTxt(p.desde))} → ${RT.esc(fechaTxt(p.hasta))}</span>` : ''}
                <span class="rt-note"><i class="bi bi-clock"></i> ${duracion(p.segundos)}</span>
            </div>
            <div class="ha-hero ${esN(bal) && bal < 0 ? 'ha-hero-neg' : ''}">
                <div class="rt-stat-label">${titulo} de la sesión</div>
                <div class="rt-big rt-num ${signo(bal)}" ${gpTitle(bal)}>${esN(bal) ? RT.gp(bal) : 'sin dato'}</div>
                <div class="rt-num ${signo(r.profitH)}">${esN(r.profitH) ? `${RT.kk(r.profitH)} por hora` : (sinHoras ? 'Sin duración: no se puede calcular por hora' : '')}</div>
            </div>
            <div class="row g-2 mt-1">
                ${stat('XP/h', kk(r.xpH), { title: numTitle(r.xpH), sub: esN(r.xpRawH) ? `raw: ${RT.kk(r.xpRawH)}/h` : '' })}
                ${stat('XP ganada', kk(r.xp), { title: numTitle(r.xp), sub: esN(r.xpRaw) ? `raw: ${RT.kk(r.xpRaw)}` : '' })}
                ${stat('Loot/h', kk(r.lootH), { title: gpTitle(r.lootH), sub: esN(r.loot) ? `total: ${RT.kk(r.loot)}` : '' })}
                ${stat('Supplies/h', kk(r.suppliesH), { title: gpTitle(r.suppliesH), sub: esN(r.supplies) ? `total: ${RT.kk(r.supplies)}` : '' })}
                ${stat('Damage/h', kk(r.damageH), { title: numTitle(r.damageH), sub: esN(r.damage) ? `total: ${RT.kk(r.damage)}` : '' })}
                ${stat('Healing/h', kk(r.healingH), { title: numTitle(r.healingH), sub: esN(r.healing) ? `total: ${RT.kk(r.healing)}` : '' })}
            </div>
            <div class="row g-3 mt-1">
                <div class="col-md-6">
                    <h3 class="rt-panel-title mt-2"><i class="bi bi-bug"></i> Monstruos matados <span class="rt-panel-aside rt-num">${RT.fmt(r.killsTotal)}${esN(r.killsH) ? ` · ${RT.fmt(r.killsH)}/h` : ''}</span></h3>
                    ${r.monstruos.length ? `<div class="rt-table-wrap"><table class="rt-table"><thead><tr><th></th><th>Criatura</th><th class="rt-right">Kills</th><th class="rt-right">%</th></tr></thead><tbody data-lista="criaturas">${mon.filas}</tbody></table></div>${mon.mas}` : '<p class="rt-note">El texto no trae monstruos.</p>'}
                </div>
                <div class="col-md-6">
                    <h3 class="rt-panel-title mt-2"><i class="bi bi-bag"></i> Items looteados <span class="rt-panel-aside rt-num">${RT.fmt(r.items.length)} distintos</span></h3>
                    ${r.items.length ? `<div class="rt-table-wrap"><table class="rt-table"><thead><tr><th></th><th>Item</th><th class="rt-right">Cantidad</th></tr></thead><tbody data-lista="items">${its.filas}</tbody></table></div>${its.mas}` : '<p class="rt-note">El texto no trae items looteados.</p>'}
                </div>
            </div>`;
    }

    /* ---------- Render: party ---------- */
    function renderParty(p, r) {
        const bal = r.balance;
        const trans = r.transferencias;
        const cmds = trans.map(t => t.cmd).join('\n');
        const filasT = trans.map((t, i) => `<li class="ha-trans">
            <div><strong>${RT.esc(t.de)}</strong> le paga <strong class="rt-num text-warning" title="${RT.esc(RT.gp(t.gp))}">${RT.esc(RT.gp(t.gp))}</strong> a <strong>${RT.esc(t.para)}</strong></div>
            <div class="ha-cmd"><code class="rt-mono">${RT.esc(t.cmd)}</code>
                <button type="button" class="btn btn-sm btn-rt-outline" data-copiar="${i}" aria-label="Copiar comando para ${RT.esc(t.de)}"><i class="bi bi-clipboard"></i> Copiar</button></div>
        </li>`).join('');
        const filas = r.miembros.map(m => `<tr>
            <td class="text-nowrap">${m.leader ? '<i class="bi bi-star-fill text-warning" title="Leader"></i> ' : ''}${RT.esc(m.nombre)}</td>
            <td class="rt-right rt-num" ${gpTitle(m.loot)}>${RT.kk(m.loot)}</td>
            <td class="rt-right rt-num" ${gpTitle(m.supplies)}>${RT.kk(m.supplies)}</td>
            <td class="rt-right rt-num ${signo(m.balance)}" ${gpTitle(m.balance)}>${RT.kk(m.balance)}</td>
            <td class="rt-right rt-num">${esN(m.damagePct) ? RT.pct(m.damagePct) : '–'}</td>
            <td class="rt-right rt-num">${esN(m.healingPct) ? RT.pct(m.healingPct) : '–'}</td>
            <td class="rt-right rt-num ${m.ajuste > 0 ? 'rt-pos' : m.ajuste < 0 ? 'rt-neg' : ''}" ${gpTitle(m.ajuste)}>${esN(m.ajuste) ? (m.ajuste > 0 ? '+' : '') + RT.kk(m.ajuste) : '–'}</td>
        </tr>`).join('');
        const cab = r.cabecera;
        const difiere = esN(cab.balance) && Math.abs(cab.balance - bal) > 1;
        return `
            <div class="ha-head">
                <span class="rt-badge"><i class="bi bi-people-fill"></i> Party de ${r.n}</span>
                ${p.desde ? `<span class="rt-note">${RT.esc(fechaTxt(p.desde))} → ${RT.esc(fechaTxt(p.hasta))}</span>` : ''}
                <span class="rt-note"><i class="bi bi-clock"></i> ${duracion(p.segundos)}</span>
                ${r.lootType ? `<span class="rt-note">Loot Type: ${RT.esc(r.lootType)}</span>` : ''}
            </div>
            <div class="row g-2">
                <div class="col-md-6"><div class="ha-hero ${bal < 0 ? 'ha-hero-neg' : ''}">
                    <div class="rt-stat-label">${bal >= 0 ? 'Profit' : 'Waste'} del party</div>
                    <div class="rt-big rt-num ${signo(bal)}" ${gpTitle(bal)}>${RT.gp(bal)}</div>
                    <div class="rt-num">${esN(r.balanceH) ? `${RT.kk(r.balanceH)} por hora` : ''}</div>
                </div></div>
                <div class="col-md-6"><div class="ha-hero">
                    <div class="rt-stat-label">A cada uno le toca</div>
                    <div class="rt-big rt-num ${signo(r.porPersona)}" ${gpTitle(r.porPersona)}>${RT.gp(r.porPersona)}</div>
                    <div class="rt-num">${esN(r.porPersonaH) ? `${RT.kk(r.porPersonaH)} por hora por persona` : ''}</div>
                </div></div>
            </div>
            ${difiere ? `<p class="rt-note mt-2"><i class="bi bi-exclamation-circle"></i> La suma de los jugadores (${RT.gp(bal)}) no cuadra con el Balance del encabezado (${RT.gp(cab.balance)}). El reparto se hace con la suma de los jugadores.</p>` : ''}

            <h3 class="rt-panel-title mt-3"><i class="bi bi-arrow-left-right"></i> Transferencias para quedar parejos
                ${trans.length ? `<span class="rt-panel-aside"><button type="button" class="btn btn-sm btn-rt" id="copiarTodas"><i class="bi bi-clipboard-check"></i> Copiar todas</button></span>` : ''}</h3>
            ${trans.length ? `<ol class="ha-trans-lista">${filasT}</ol>
                <p class="rt-note mb-0">Cada comando se le dice a cualquier banker NPC (después de <span class="rt-kbd">hi</span>), y luego confirmas con <span class="rt-kbd">yes</span>.</p>`
            : `<p class="rt-note">${r.n < 2 ? 'Con un solo jugador no hay nada que repartir.' : 'Están todos parejos: nadie tiene que transferir.'}</p>`}
            <textarea class="d-none" id="cmdsTodos">${RT.esc(cmds)}</textarea>

            <h3 class="rt-panel-title mt-3"><i class="bi bi-table"></i> Detalle por jugador</h3>
            <div class="rt-table-wrap"><table class="rt-table ha-tabla-party">
                <thead><tr><th>Jugador</th><th class="rt-right">Loot</th><th class="rt-right">Supplies</th><th class="rt-right">Balance</th><th class="rt-right">Damage</th><th class="rt-right">Healing</th><th class="rt-right">Ajuste</th></tr></thead>
                <tbody>${filas}</tbody>
            </table></div>
            <p class="rt-note mt-2 mb-0"><strong>Ajuste</strong>: lo que recibe (+) o paga (−) cada uno para que todos terminen con ${RT.gp(r.porPersona)}.</p>`;
    }

    /* ---------- Analizar ---------- */
    function analizar(opts = {}) {
        const texto = $texto.value;
        RT.store.set(KEY_ULTIMO, texto.length > 30000 ? '' : texto);
        if (!texto.trim()) {
            actual = null;
            $tipo.innerHTML = '';
            $res.innerHTML = `<div class="rt-empty"><i class="bi bi-clipboard-data"></i>Pega el texto de tu Hunt Analyzer o prueba con un ejemplo.</div>`;
            return;
        }
        const p = parseAnalyzer(texto);
        if (!p.tipo) {
            actual = null;
            $tipo.innerHTML = '<span class="rt-badge rt-badge-hot">No reconocido</span>';
            $res.innerHTML = `<div class="rt-empty"><i class="bi bi-question-circle"></i>No reconocemos ese texto. Copia el analyzer con el botón <strong>Copy to clipboard</strong> del Hunting Session Analyser o del Party Hunt Analyser y pégalo completo, desde la línea <span class="rt-kbd">Session data</span>.</div>`;
            return;
        }
        const r = p.tipo === 'party' ? calcularParty(p) : calcularSolo(p);
        actual = { p, r, texto };
        $tipo.innerHTML = p.tipo === 'party'
            ? '<span class="rt-badge rt-badge-new"><i class="bi bi-people-fill"></i> Party Hunt Analyser</span>'
            : '<span class="rt-badge rt-badge-new"><i class="bi bi-person-fill"></i> Hunting Session Analyser</span>';
        const cuerpo = p.tipo === 'party' ? renderParty(p, r) : renderSolo(p, r, opts.limites);
        const yaGuardada = historial().some(h => h.hash === hashTexto(texto));
        $res.innerHTML = cuerpo + `
            <div class="rt-divider"></div>
            <div class="rt-gap">
                <button type="button" class="btn btn-rt" id="guardar" ${yaGuardada ? 'disabled' : ''}><i class="bi bi-bookmark-plus"></i> ${yaGuardada ? 'Ya está en tu historial' : 'Guardar en historial'}</button>
                ${p.ignoradas ? `<span class="rt-note">${p.ignoradas} línea(s) no reconocida(s) se ignoraron.</span>` : ''}
            </div>`;
    }

    /* ---------- Historial ---------- */
    function historial() { const h = RT.store.get(KEY_HIST, []); return Array.isArray(h) ? h : []; }
    function hashTexto(t) {
        let h = 5381;
        const s = String(t).replace(/\s+/g, ' ').trim();
        for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
        return (h >>> 0).toString(36);
    }

    function entradaDe(a) {
        const { p, r, texto } = a;
        const base = {
            id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            hash: hashTexto(texto),
            guardado: Date.now(),
            inicio: p.desde ? p.desde.getTime() : null,
            seg: p.segundos,
            tipo: p.tipo,
            texto: texto.length <= 20000 ? texto : null
        };
        if (p.tipo === 'party') {
            return Object.assign(base, { n: r.n, profit: r.porPersona, profitParty: r.balance, loot: r.loot, supplies: r.supplies });
        }
        return Object.assign(base, { profit: r.balance, loot: r.loot, supplies: r.supplies, xp: r.xp, xpH: r.xpH, kills: r.killsTotal });
    }

    function resumenHist(h) {
        const conHoras = h.filter(e => esN(e.seg) && e.seg > 0 && esN(e.profit));
        const seg = conHoras.reduce((a, e) => a + e.seg, 0);
        const profitConHoras = conHoras.reduce((a, e) => a + e.profit, 0);
        const profit = h.reduce((a, e) => a + (esN(e.profit) ? e.profit : 0), 0);
        return {
            n: h.length, seg, profit,
            profitH: seg > 0 ? profitConHoras / (seg / 3600) : null,
            promedio: h.length ? profit / h.length : null
        };
    }

    function pintarHistorial() {
        const h = historial().slice().sort((a, b) => (b.inicio || b.guardado) - (a.inicio || a.guardado));
        if (!h.length) {
            $histRes.innerHTML = '';
            $hist.innerHTML = '<div class="rt-empty"><i class="bi bi-journal"></i>Todavía no guardas sesiones. Analiza una y toca <strong>Guardar en historial</strong>.</div>';
            document.getElementById('histAcciones').classList.add('d-none');
            return;
        }
        document.getElementById('histAcciones').classList.remove('d-none');
        const s = resumenHist(h);
        $histRes.innerHTML = `<div class="row g-2 mb-3">
            ${stat('Sesiones', RT.fmt(s.n), { col: 'col-6 col-md-3' })}
            ${stat('Tiempo total', duracion(s.seg), { col: 'col-6 col-md-3' })}
            ${stat('Profit total', kk(s.profit), { col: 'col-6 col-md-3', cls: signo(s.profit), title: gpTitle(s.profit), sub: esN(s.promedio) ? `promedio ${RT.kk(s.promedio)} por sesión` : '' })}
            ${stat('Profit/h promedio', kk(s.profitH), { col: 'col-6 col-md-3', cls: signo(s.profitH), title: gpTitle(s.profitH) })}
        </div>`;
        $hist.innerHTML = `<div class="rt-table-wrap"><table class="rt-table">
            <thead><tr><th>Fecha</th><th>Tipo</th><th class="rt-right">Duración</th><th class="rt-right">Profit</th><th class="rt-right">Profit/h</th><th class="rt-right">XP/h</th><th></th></tr></thead>
            <tbody>${h.map(e => {
                const ph = (esN(e.seg) && e.seg > 0 && esN(e.profit)) ? e.profit / (e.seg / 3600) : null;
                return `<tr>
                    <td class="text-nowrap">${RT.esc(e.inicio ? fechaTxt(new Date(e.inicio)) : fechaTxt(new Date(e.guardado)))}</td>
                    <td>${e.tipo === 'party' ? `<i class="bi bi-people-fill"></i> Party (${RT.fmt(e.n)})` : '<i class="bi bi-person-fill"></i> Solo'}</td>
                    <td class="rt-right rt-num">${duracion(e.seg)}</td>
                    <td class="rt-right rt-num ${signo(e.profit)}" ${gpTitle(e.profit)}>${kk(e.profit)}</td>
                    <td class="rt-right rt-num ${signo(ph)}" ${gpTitle(ph)}>${kk(ph)}</td>
                    <td class="rt-right rt-num">${e.tipo === 'party' ? '–' : kk(e.xpH)}</td>
                    <td class="rt-right text-nowrap">
                        ${e.texto ? `<button type="button" class="btn btn-sm btn-rt-outline" data-ver="${RT.esc(e.id)}" title="Ver esta sesión" aria-label="Ver sesión"><i class="bi bi-eye"></i></button>` : ''}
                        <button type="button" class="btn btn-sm btn-rt-outline" data-borrar="${RT.esc(e.id)}" title="Borrar" aria-label="Borrar sesión"><i class="bi bi-trash"></i></button>
                    </td>
                </tr>`;
            }).join('')}</tbody></table></div>
            <p class="rt-note mt-2 mb-0">En las sesiones de party se guarda el profit <strong>por persona</strong> (lo que te toca a ti). El profit/h promedio es el profit total dividido por las horas totales.</p>`;
    }

    function exportarTexto() {
        const h = historial().slice().sort((a, b) => (a.inicio || a.guardado) - (b.inicio || b.guardado));
        const s = resumenHist(h);
        const g = (v) => esN(v) ? RT.gp(v) : '–';
        const lineas = [
            'Historial de Hunt Analyzer (RoyalCoins · royalcoins.cl/herramientas/hunt-analyzer)',
            'Exportado: ' + fechaTxt(new Date()),
            `Sesiones: ${s.n} · Tiempo total: ${duracion(s.seg)} · Profit total: ${g(s.profit)} · Profit/h promedio: ${g(s.profitH)}`,
            ''
        ];
        h.forEach((e, i) => {
            const ph = (esN(e.seg) && e.seg > 0 && esN(e.profit)) ? e.profit / (e.seg / 3600) : null;
            const partes = [
                `${i + 1}. ${e.inicio ? fechaTxt(new Date(e.inicio)) : fechaTxt(new Date(e.guardado))}`,
                e.tipo === 'party' ? `Party de ${e.n}` : 'Solo',
                duracion(e.seg),
                `${e.tipo === 'party' ? 'Profit por persona' : 'Profit'}: ${g(e.profit)}`,
                `Profit/h: ${g(ph)}`
            ];
            if (e.tipo === 'party') partes.push(`Profit del party: ${g(e.profitParty)}`);
            else if (esN(e.xpH)) partes.push(`XP/h: ${RT.fmt(e.xpH)}`);
            lineas.push(partes.join(' · '));
        });
        return lineas.join('\n');
    }

    /* ---------- Eventos ---------- */
    $texto.addEventListener('input', RT.debounce(() => analizar(), 300));
    document.getElementById('btnAnalizar').addEventListener('click', () => analizar());
    document.getElementById('btnEjemploSolo').addEventListener('click', () => { $texto.value = EJEMPLO_SOLO; analizar(); RT.toast('Ejemplo inventado de hunt solo'); });
    document.getElementById('btnEjemploParty').addEventListener('click', () => { $texto.value = EJEMPLO_PARTY; analizar(); RT.toast('Ejemplo inventado de party'); });
    document.getElementById('btnLimpiar').addEventListener('click', () => { $texto.value = ''; analizar(); $texto.focus(); });

    $res.addEventListener('click', (e) => {
        const c = e.target.closest('[data-copiar]');
        if (c && actual && actual.r.transferencias) {
            const t = actual.r.transferencias[Number(c.dataset.copiar)];
            if (t) RT.copy(t.cmd, `Copiado: ${t.cmd}`);
            return;
        }
        if (e.target.closest('#copiarTodas') && actual && actual.r.transferencias) {
            RT.copy(actual.r.transferencias.map(t => `${t.de}: ${t.cmd}`).join('\n'), 'Comandos copiados');
            return;
        }
        const mas = e.target.closest('[data-mas]');
        if (mas && actual) {
            const lim = {}; lim[mas.dataset.mas] = Infinity;
            analizar({ limites: lim });
            return;
        }
        if (e.target.closest('#guardar') && actual) {
            const h = historial();
            const ent = entradaDe(actual);
            if (h.some(x => x.hash === ent.hash)) { RT.toast('Esa sesión ya está guardada'); return; }
            h.push(ent);
            while (h.length > MAX_HIST) h.shift();
            RT.store.set(KEY_HIST, h);
            pintarHistorial();
            const b = document.getElementById('guardar');
            if (b) { b.disabled = true; b.innerHTML = '<i class="bi bi-bookmark-check"></i> Guardada'; }
            RT.toast('Sesión guardada en tu historial');
        }
    });

    $hist.addEventListener('click', (e) => {
        const ver = e.target.closest('[data-ver]');
        if (ver) {
            const ent = historial().find(x => x.id === ver.dataset.ver);
            if (ent && ent.texto) {
                $texto.value = ent.texto;
                analizar();
                document.getElementById('analizador').scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
            return;
        }
        const del = e.target.closest('[data-borrar]');
        if (del) {
            RT.store.set(KEY_HIST, historial().filter(x => x.id !== del.dataset.borrar));
            pintarHistorial();
            if (actual) analizar();
            RT.toast('Sesión borrada');
        }
    });

    document.getElementById('btnBorrarTodo').addEventListener('click', () => {
        if (!historial().length) return;
        if (!window.confirm('¿Borrar todas las sesiones guardadas? No se puede deshacer.')) return;
        RT.store.del(KEY_HIST);
        pintarHistorial();
        if (actual) analizar();
        RT.toast('Historial borrado');
    });
    document.getElementById('btnCopiarHist').addEventListener('click', () => RT.copy(exportarTexto(), 'Historial copiado'));
    document.getElementById('btnDescargarHist').addEventListener('click', () => {
        const blob = new Blob([exportarTexto()], { type: 'text/plain;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'historial-hunt-analyzer.txt';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    });

    /* ---------- Inicio ---------- */
    const ultimo = RT.store.get(KEY_ULTIMO, '');
    if (ultimo && !$texto.value) $texto.value = ultimo;
    analizar();
    pintarHistorial();
})();
