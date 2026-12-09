/* =========================================================
   Optimizador de Charms para RubinOT
   Datos: /data/herramientas/charms.json, criaturas.json, hunts.json (TibiaWiki, CC BY-SA)
   Cálculo: js/herramientas/charms-motor.js (window.RTCharms)
   Acepta ?hunt=<id> o ?criaturas=Hydra,Serpent%20Spawn en la URL.
   ========================================================= */
(function () {
    'use strict';

    /* ---------- Lógica pura (se puede probar en Node) ---------- */

    /** Busca una criatura por nombre tal como viene del cliente ("hellspawn", "dragon lords", "a rat"). */
    function resolverNombre(nombre, indice) {
        const n = RT.norm(nombre).replace(/^(a|an|the)\s+/, '');
        if (indice.has(n)) return indice.get(n);
        const variantes = [];
        if (n.endsWith('ies')) variantes.push(n.slice(0, -3) + 'y');
        if (n.endsWith('es')) variantes.push(n.slice(0, -2));
        if (n.endsWith('s')) variantes.push(n.slice(0, -1));
        // plurales irregulares típicos del cliente
        variantes.push(n.replace(/\bmen\b/g, 'man').replace(/\bwomen\b/g, 'woman').replace(/\bwolves\b/g, 'wolf').replace(/\bdwarves\b/g, 'dwarf').replace(/\bmice\b/g, 'mouse'));
        for (const v of variantes) if (indice.has(v)) return indice.get(v);
        return null;
    }

    /**
     * Lee el bloque "Killed Monsters" del Hunt Analyzer.
     * Acepta líneas "  211x hellspawn" o "211 x hellspawn". Si no hay encabezado, lee todas las
     * líneas con ese formato que estén antes de "Looted Items".
     */
    function leerAnalyzer(txt, indice) {
        const lineas = String(txt || '').split(/\r?\n/);
        let ini = lineas.findIndex(l => /killed\s+monsters/i.test(l));
        const hayEncabezado = ini >= 0;
        if (!hayEncabezado) ini = -1;
        const filas = [];
        const noEncontradas = [];
        for (let i = ini + 1; i < lineas.length; i++) {
            const l = lineas[i];
            if (/looted\s+items|^\s*loot\s*:/i.test(l)) break;
            const m = /^\s*([\d.,]+)\s*x\s+(.+?)\s*$/i.exec(l);
            if (!m) {
                if (hayEncabezado && l.trim() && /:\s*$/.test(l.trim())) break; // empieza otra sección
                continue;
            }
            const kills = parseInt(m[1].replace(/[.,]/g, ''), 10);
            if (!(kills > 0)) continue;
            const c = resolverNombre(m[2], indice);
            if (!c) { noEncontradas.push(m[2].trim()); continue; }
            const ya = filas.find(f => f.n === c.n);
            if (ya) ya.kills += kills; else filas.push({ n: c.n, kills });
        }
        return { filas, noEncontradas };
    }

    if (typeof window !== 'undefined') window.RTCharmsPagina = { leerAnalyzer, resolverNombre };
    if (typeof document === 'undefined' || !document.getElementById('misCharms')) return;

    /* ---------- Página ---------- */
    const $ = (id) => document.getElementById(id);
    const el = {
        level: $('level'), hp: $('hp'), mana: $('mana'), limite: $('limite'), misCharms: $('misCharms'),
        modo: $('modoCarga'), buscar: $('buscar'), sug: $('sugerencias'), hunt: $('hunt'), cargarHunt: $('cargarHunt'),
        analyzer: $('analyzer'), leerAnalyzer: $('leerAnalyzer'), lista: $('lista'), cuenta: $('cuenta'),
        res: $('resultado'), catalogo: $('catalogo'), reglas: $('reglas'), reglasFuente: $('reglasFuente'), actualizado: $('actualizado')
    };
    const ROMANO = ['—', 'I', 'II', 'III'];
    const MAX_SUG = 8;

    const pj = RT.store.get('charms:pj', {}) || {};
    const estado = {
        level: Number(pj.level) || Number(RT.store.get('level', 0)) || '',
        hp: Number(pj.hp) || '',
        mana: Number(pj.mana) || '',
        limite: RT.store.get('charms:limite', 'inf'),
        tiers: RT.store.get('charms:tiers', null),
        lista: RT.store.get('charms:lista', []) || [],
        modo: RT.store.get('charms:modo', 'buscar')
    };
    if (!['2', '6', 'inf'].includes(String(estado.limite))) estado.limite = 'inf';
    if (!Array.isArray(estado.lista)) estado.lista = [];

    let CHARMS = null, CRIAT = [], INDICE = new Map(), HUNTS = [];
    let sugeridas = [], sugActiva = -1;

    const guardar = () => {
        RT.store.set('charms:pj', { level: estado.level, hp: estado.hp, mana: estado.mana });
        if (estado.level) RT.store.set('level', estado.level);
        RT.store.set('charms:limite', estado.limite);
        RT.store.set('charms:tiers', estado.tiers);
        RT.store.set('charms:lista', estado.lista);
        RT.store.set('charms:modo', estado.modo);
    };
    const fmtDec = (x) => (x === null || x === undefined || isNaN(x)) ? '–' : (Math.abs(x) >= 100 ? RT.fmt(x) : Math.abs(x) >= 10 ? RT.fmt(x, 1) : RT.fmt(x, 2));
    const wikiUrl = (t) => 'https://tibia.fandom.com/wiki/' + String(t).replace(/ /g, '_').split('/').map(encodeURIComponent).join('/');
    const spotsUrl = (n) => '/herramientas/spots-para-tasks?criatura=' + encodeURIComponent(n);

    /* ----- Charms del usuario ----- */
    function charmsCalculables() { return CHARMS.charms.filter(c => RTCharms.esDanoPorAtaque(c)); }
    function charmsLeech() { return CHARMS.charms.filter(c => c.g === 'leech'); }

    function pintarMisCharms() {
        const fila = (c) => {
            const t = Number(estado.tiers[c.n]) || 0;
            const elem = c.dano ? (c.dano.ignoraRes ? '<span class="rt-badge" title="Daño neutro: ignora resistencias">Neutro</span>' : RT.elemento(c.dano.el)) : '<span class="rt-badge">Minor</span>';
            const base = c.dano ? (c.dano.base === 'hpPropio' ? 'tu vida' : c.dano.base === 'manaPropio' ? 'tu maná' : 'vida del monstruo') : 'leech';
            return `<div class="co-charm">
                <div class="co-charm-n"><strong>${RT.esc(c.n)}</strong> ${elem}<small>${RT.esc(base)}</small></div>
                <div class="co-tiers" role="group" aria-label="Tier de ${RT.esc(c.n)}">
                    ${[0, 1, 2, 3].map(k => `<button type="button" class="co-tier${k === t ? ' active' : ''}" data-charm="${RT.esc(c.n)}" data-tier="${k}" aria-pressed="${k === t}" title="${k ? 'Tier ' + ROMANO[k] + (c.v ? ': ' + RT.fmt(c.v[k - 1], c.v[k - 1] % 1 ? 1 : 0) + '%' : '') : 'No lo tengo'}">${ROMANO[k]}</button>`).join('')}
                </div>
            </div>`;
        };
        el.misCharms.innerHTML = '<div class="rt-label mb-1">Charms de daño (Major)</div>'
            + charmsCalculables().map(fila).join('')
            + '<div class="rt-label mt-3 mb-1">Leech (Minor)</div>'
            + charmsLeech().map(fila).join('');
    }

    /* ----- Lista de criaturas ----- */
    function pintarLista() {
        const n = estado.lista.length;
        el.cuenta.textContent = n ? `${n} ${n === 1 ? 'monstruo' : 'monstruos'}` : '';
        if (!n) {
            el.lista.innerHTML = `<div class="rt-empty py-3"><i class="bi bi-bug"></i>Todavía no hay monstruos. Búscalos, elige una hunt o pega tu Hunt Analyzer.
                <div class="mt-2"><button type="button" class="btn btn-sm btn-rt-outline" data-accion="ejemplo">Probar con un ejemplo</button></div></div>`;
            return;
        }
        const filas = estado.lista.map((f, i) => {
            const c = INDICE.get(RT.norm(f.n)) || { n: f.n };
            return `<tr>
                <td>${RT.sprite(c.n, 'criaturas', { file: c.img })}</td>
                <td><a href="${spotsUrl(c.n)}" title="Ver spots de ${RT.esc(c.n)}">${RT.esc(c.n)}</a>${c.boss ? ' <span class="rt-badge">Boss</span>' : ''}</td>
                <td class="rt-right rt-num">${c.hp ? RT.fmt(c.hp) : '<span class="rt-note">sin dato</span>'}</td>
                <td class="rt-right"><input type="number" class="form-control form-control-sm co-kills" min="0" step="1" inputmode="numeric" value="${f.kills || ''}" placeholder="–" data-i="${i}" aria-label="Kills de ${RT.esc(c.n)}"></td>
                <td class="rt-right"><button type="button" class="btn btn-sm btn-link text-danger p-0" data-quitar="${i}" aria-label="Quitar ${RT.esc(c.n)}"><i class="bi bi-x-lg"></i></button></td>
            </tr>`;
        }).join('');
        el.lista.innerHTML = `<div class="rt-table-wrap"><table class="rt-table co-tabla-lista">
            <thead><tr><th></th><th>Monstruo</th><th class="rt-right">Vida</th><th class="rt-right">Kills</th><th></th></tr></thead>
            <tbody>${filas}</tbody></table></div>
            <div class="rt-gap mt-2"><button type="button" class="btn btn-sm btn-rt-outline" data-accion="vaciar"><i class="bi bi-trash"></i> Vaciar lista</button>
            <span class="rt-note">Las kills son opcionales: sin kills, todos los monstruos pesan igual.</span></div>`;
    }

    function agregar(nombre, kills) {
        const c = INDICE.get(RT.norm(nombre));
        if (!c) return false;
        const ya = estado.lista.find(f => f.n === c.n);
        if (ya) { if (kills) ya.kills = (Number(ya.kills) || 0) + kills; RT.toast(c.n + ' ya estaba en la lista'); }
        else estado.lista.push({ n: c.n, kills: kills || 0 });
        return true;
    }

    /* ----- Autocompletar ----- */
    function buscarSugerencias(q) {
        q = RT.norm(q);
        if (q.length < 2) return [];
        const empieza = [], contiene = [];
        for (const c of CRIAT) {
            if (c.boss || !(c.hp > 0)) continue;
            const n = c._n;
            if (n.startsWith(q)) empieza.push(c); else if (n.includes(q)) contiene.push(c);
            if (empieza.length >= MAX_SUG) break;
        }
        return empieza.concat(contiene).slice(0, MAX_SUG);
    }
    function pintarSugerencias() {
        if (!sugeridas.length) {
            el.sug.classList.add('d-none');
            el.buscar.setAttribute('aria-expanded', 'false');
            if (RT.norm(el.buscar.value).length >= 2) {
                el.sug.innerHTML = '<li class="co-sug-vacio">Sin resultados (los bosses no se muestran)</li>';
                el.sug.classList.remove('d-none');
            }
            return;
        }
        el.sug.innerHTML = sugeridas.map((c, i) => `<li role="option" id="sug-${i}" class="${i === sugActiva ? 'active' : ''}" data-n="${RT.esc(c.n)}" aria-selected="${i === sugActiva}">
            ${RT.sprite(c.n, 'criaturas', { file: c.img })}<span class="co-sug-n">${RT.esc(c.n)}</span><small>${RT.fmt(c.hp)} HP${c.dif ? ' · ' + RT.esc(c.dif) : ''}</small></li>`).join('');
        el.sug.classList.remove('d-none');
        el.buscar.setAttribute('aria-expanded', 'true');
    }
    function elegirSugerencia(n) {
        if (agregar(n)) { el.buscar.value = ''; sugeridas = []; sugActiva = -1; pintarSugerencias(); actualizar(); el.buscar.focus(); }
    }

    /* ----- Resultado ----- */
    function calcular() {
        const charmsUsuario = {};
        for (const [n, t] of Object.entries(estado.tiers)) if (t > 0) charmsUsuario[n] = t;
        return RTCharms.recomendar({
            criaturas: estado.lista.map(f => ({ n: f.n, kills: Number(f.kills) || 0 })),
            charms: charmsUsuario,
            hp: estado.hp, mana: estado.mana, level: estado.level,
            limite: estado.limite === 'inf' ? Infinity : Number(estado.limite),
            datos: { charms: CHARMS, criaturas: CRIAT }
        });
    }

    function celdaTitulo(cr, ch, x) {
        if (x.nd) return `${ch.n} en ${cr.n}: ${x.nd}`;
        const partes = [
            `${ch.n} tier ${ROMANO[ch.tier]} en ${cr.n}`,
            `Activación: ${fmtDec(x.dano)} de daño${x.tope ? ' (con tope)' : ''}${ch.ignoraRes ? ' (ignora resistencias)' : ` (${x.modDesc ? 'resistencia desconocida, se usa 100%' : 'recibe ' + x.mod + '%'})`}`,
            `Probabilidad: ${RT.fmt(x.prob, x.prob % 1 ? 1 : 0)}%`,
            `Esperado por ataque: ${fmtDec(x.esperado)}`,
            `Aporte en la hunt: ${fmtDec(x.valor)} por ataque`
        ];
        if (x.delta !== null && !x.asignado) partes.push(`Si lo fuerzas aquí, el total baja ${fmtDec(-x.delta)}`);
        return partes.join('\n');
    }

    function pintarResultado() {
        if (!CHARMS) return;
        if (!estado.lista.length) {
            el.res.innerHTML = `<h2 class="rt-panel-title"><i class="bi bi-stars"></i> Recomendación</h2>
                <div class="rt-empty"><i class="bi bi-arrow-up-circle"></i>Agrega los monstruos de tu hunt para ver qué charm conviene en cada uno.</div>`;
            return;
        }
        const r = calcular();
        const t = r.tabla;
        const lim = r.limite === Infinity ? 'sin límite' : r.limite;
        let html = `<h2 class="rt-panel-title"><i class="bi bi-stars"></i> Recomendación <span class="rt-panel-aside">${r.conKills ? 'ponderado por kills × vida' : 'sin kills: todos pesan igual (× vida)'}</span></h2>`;

        if (!r.asignacion.length) {
            html += `<div class="rt-empty"><i class="bi bi-emoji-neutral"></i>No hay ningún charm de daño que sume en estos monstruos. Revisa que tengas charms marcados (con tier) y que los monstruos tengan vida en la wiki.</div>`;
        } else {
            const maxValor = r.asignacion[0].valor || 1;
            html += `<div class="row g-2 mb-3">
                <div class="col-6 col-md-4"><div class="rt-stat"><div class="rt-stat-label">Daño extra por ataque</div><div class="rt-stat-value">+${fmtDec(r.total)}</div></div></div>
                <div class="col-6 col-md-4"><div class="rt-stat"><div class="rt-stat-label">Charms puestos</div><div class="rt-stat-value">${r.asignacion.length} <small class="rt-note">/ ${lim}</small></div></div></div>
                <div class="col-12 col-md-4"><div class="rt-stat"><div class="rt-stat-label">Monstruos</div><div class="rt-stat-value">${t.criaturas.length}</div></div></div>
            </div>
            <div class="rt-table-wrap"><table class="rt-table co-asig">
                <thead><tr><th></th><th>Monstruo</th><th>Charm</th><th class="rt-right" title="Daño de una activación, ya con tope y resistencia">Activación</th><th class="rt-right">Prob.</th><th class="rt-right" title="Probabilidad × activación">Esperado / ataque</th><th class="rt-right" title="Parte de tus golpes que van a este monstruo">% golpes</th><th class="rt-right" title="Esperado × % golpes">Aporte</th></tr></thead>
                <tbody>${r.asignacion.map(a => {
                    const cr = t.criaturas.find(x => x.n === a.criatura) || {};
                    const elem = a.ignoraRes ? '<span class="rt-badge" title="Ignora resistencias">Neutro</span>' : RT.elemento(a.el, a.modDesc ? '?' : (cr.mod && cr.mod[a.el] !== undefined ? cr.mod[a.el] + '%' : ''));
                    return `<tr>
                        <td>${RT.sprite(a.criatura, 'criaturas', { file: cr.img })}</td>
                        <td><a href="${spotsUrl(a.criatura)}">${RT.esc(a.criatura)}</a></td>
                        <td class="text-nowrap"><strong class="text-warning">${RT.esc(a.charm)}</strong> <small class="rt-note">${ROMANO[a.tier]}</small> ${elem}</td>
                        <td class="rt-right rt-num">${fmtDec(a.dano)}${a.tope ? ' <i class="bi bi-arrow-bar-up co-tope" title="Llegó al tope"></i>' : ''}</td>
                        <td class="rt-right rt-num">${RT.fmt(a.prob, a.prob % 1 ? 1 : 0)}%</td>
                        <td class="rt-right rt-num">${fmtDec(a.esperado)}</td>
                        <td class="rt-right rt-num">${RT.pct(a.share * 100, 1)}</td>
                        <td class="rt-right rt-num"><span class="co-barra" style="--w:${Math.max(4, Math.round(a.valor / maxValor * 100))}%"></span>${fmtDec(a.valor)}</td>
                    </tr>`;
                }).join('')}</tbody></table></div>`;
            const sinCharm = t.criaturas.filter(c => !r.asignacion.some(a => a.criatura === c.n));
            if (sinCharm.length) {
                html += `<p class="rt-note mt-2 mb-0"><i class="bi bi-info-circle"></i> Sin charm de daño: ${sinCharm.map(c => RT.esc(c.n)).join(', ')}${r.asignacion.length >= r.limite ? ' (llegaste al límite de charms activos)' : ' (no quedan charms que sumen ahí)'}.</p>`;
            }
        }

        if (r.menores.length) {
            html += `<h3 class="rt-label mt-3">Charms Minor de leech</h3><ul class="co-menores">${r.menores.map(m =>
                `<li><strong class="text-warning">${RT.esc(m.charm)}</strong> <small class="rt-note">${ROMANO[m.tier]}${m.valorTier ? ' · +' + RT.fmt(m.valorTier, 1) + '%' : ''}</small> en <strong>${RT.esc(m.criatura)}</strong> <span class="rt-note">— es a quien más golpeas (${RT.pct(m.share * 100, 1)} de tus golpes); solo funciona si tu equipo ya da leech.</span></li>`).join('')}</ul>`;
        }

        // Matriz criatura × charm
        if (t.charms.length && t.criaturas.length) {
            let maxCelda = 0;
            t.celdas.forEach(f => f.forEach(x => { if (x.valor > maxCelda) maxCelda = x.valor; }));
            html += `<h3 class="rt-label mt-4">Tabla completa: aporte de cada charm en cada monstruo</h3>
            <div class="rt-table-wrap"><table class="rt-table co-matriz">
                <thead><tr><th>Monstruo</th><th class="rt-right">% golpes</th>${t.charms.map(c => `<th class="rt-right" title="${RT.esc(c.n)} tier ${ROMANO[c.tier]} (${RT.fmt(c.prob, c.prob % 1 ? 1 : 0)}%)">${RT.esc(c.n)}<br><small>${ROMANO[c.tier]}${c.ignoraRes ? ' · neutro' : ''}</small></th>`).join('')}</tr></thead>
                <tbody>${t.criaturas.map((cr, i) => `<tr>
                    <td class="text-nowrap">${RT.sprite(cr.n, 'criaturas', { file: cr.img })} ${RT.esc(cr.n)}</td>
                    <td class="rt-right rt-num">${RT.pct(cr.share * 100, 1)}</td>
                    ${t.celdas[i].map((x, j) => {
                        const ch = t.charms[j];
                        const alfa = maxCelda > 0 ? Math.min(1, x.valor / maxCelda) : 0;
                        const cls = ['rt-right', 'rt-num', 'co-celda'];
                        if (x.asignado) cls.push('co-asignado');
                        if (x.nd || x.valor <= 0) cls.push('co-cero');
                        const txt = x.nd ? '<span title="' + RT.esc(x.nd) + '">n/d</span>' : (x.valor > 0 ? fmtDec(x.valor) : '0');
                        return `<td class="${cls.join(' ')}" style="--a:${alfa.toFixed(3)}" title="${RT.esc(celdaTitulo(cr, ch, x))}">${txt}${x.modDesc ? '<sup class="co-desc">?</sup>' : ''}${x.tope ? '<sup class="co-tope-s">▲</sup>' : ''}</td>`;
                    }).join('')}
                </tr>`).join('')}</tbody></table></div>
            <p class="rt-note mt-1"><span class="co-leyenda co-asignado">dorado</span> = recomendado · <sup class="co-desc">?</sup> resistencia desconocida (se usa 100%) · <sup class="co-tope-s">▲</sup> llegó al tope · Pasa el mouse (o mantén apretado) sobre una celda para ver el detalle.</p>`;

            // Alternativas
            const alts = [];
            t.criaturas.forEach((cr, i) => {
                const opciones = t.celdas[i].map((x, j) => ({ x, ch: t.charms[j] })).filter(o => o.x.delta !== null && !o.x.asignado).sort((a, b) => b.x.delta - a.x.delta).slice(0, 2);
                if (!opciones.length) return;
                const puesto = r.asignacion.find(a => a.criatura === cr.n);
                alts.push(`<li><strong>${RT.esc(cr.n)}</strong>${puesto ? ` <span class="rt-note">(recomendado: ${RT.esc(puesto.charm)})</span>` : ''}: ${opciones.map(o =>
                    `${RT.esc(o.ch.n)} <span class="${o.x.delta < -1e-9 ? 'rt-neg' : 'rt-pos'}">${o.x.delta < -1e-9 ? '−' + fmtDec(-o.x.delta) + (r.total > 0 ? ' (' + RT.pct(-o.x.delta / r.total * 100, 0) + ')' : '') : 'mismo total'}</span>`).join(' · ')}</li>`);
            });
            if (alts.length) {
                html += `<details class="mt-2"><summary class="rt-label" style="cursor:pointer">Alternativas y cuánto pierdes con cada una</summary>
                    <ul class="co-alts mt-2">${alts.join('')}</ul>
                    <p class="rt-note mb-0">"Pierdes" = cuánto baja el aporte total si pones ese charm ahí y el resto se reacomoda de la mejor forma.</p></details>`;
            }
        }

        const notas = r.avisos.slice();
        if (r.fuera.length) notas.push('Fuera del cálculo: ' + r.fuera.map(f => f.n + ' (' + f.motivo + ')').join(', ') + '.');
        if (t.criaturas.some(c => !c.dif)) notas.push('Algunos monstruos no tienen ficha de Bestiary en la wiki: revisa en el juego que acepten charms.');
        if (notas.length) html += `<div class="co-avisos mt-3">${notas.map(a => `<p class="rt-note mb-1"><i class="bi bi-exclamation-circle"></i> ${RT.esc(a)}</p>`).join('')}</div>`;
        el.res.innerHTML = html;
    }

    function pintarCatalogo() {
        const GRUPOS = { dano: 'Daño', area: 'Daño en área', critico: 'Crítico', defensivo: 'Defensivo', control: 'Control', botin: 'Loot', leech: 'Leech', otro: 'Otro' };
        const fila = (c) => `<tr>
            <td><a href="${wikiUrl(c.wiki)}" target="_blank" rel="noopener"><strong>${RT.esc(c.n)}</strong></a></td>
            <td><span class="rt-badge">${c.tipo}</span></td>
            <td class="text-nowrap">${RT.esc(GRUPOS[c.g] || c.g)}${c.dano && !c.dano.ignoraRes ? ' ' + RT.elemento(c.dano.el) : ''}</td>
            <td>${RT.esc(c.es || c.ef)}</td>
            <td class="rt-right rt-num text-nowrap">${c.v ? c.v.map(x => RT.fmt(x, x % 1 ? 1 : 0) + '%').join(' / ') : 'sin dato'}</td>
            <td class="rt-right rt-num text-nowrap">${c.costo ? c.costo.map(x => RT.fmt(x)).join(' / ') : 'sin dato'}</td>
        </tr>`;
        el.catalogo.innerHTML = `<div class="rt-table-wrap"><table class="rt-table co-catalogo">
            <thead><tr><th>Charm</th><th>Tipo</th><th>Grupo</th><th>Efecto</th><th class="rt-right">Tier I / II / III</th><th class="rt-right" title="Major: Charm Points · Minor: Minor Charm Echoes">Costo por tier</th></tr></thead>
            <tbody>${CHARMS.charms.map(fila).join('')}</tbody></table></div>
            <p class="rt-note mt-2 mb-0">Costo: los Major se pagan con Charm Points y los Minor con Minor Charm Echoes (los ganas al desbloquear y subir charms Major). "Tier I / II / III" es la probabilidad o el bono de cada tier, según el charm.</p>`;
        el.reglas.innerHTML = `<ul class="co-reglas">${CHARMS.reglas.map(r => `<li>${RT.esc(r.es)} <a href="${RT.esc(r.src)}" target="_blank" rel="noopener" class="rt-note">fuente</a></li>`).join('')}</ul>`;
        el.reglasFuente.textContent = 'TibiaWiki · revisado ' + CHARMS.actualizado;
    }

    function actualizar() { guardar(); pintarLista(); pintarResultado(); }
    const actualizarLento = RT.debounce(actualizar, 250);
    const resultadoLento = RT.debounce(() => { guardar(); pintarResultado(); }, 250);

    function cambiarModo(m) {
        estado.modo = m;
        document.querySelectorAll('[data-modo]').forEach(d => d.classList.toggle('d-none', d.dataset.modo !== m));
        guardar();
    }

    function iniciar() {
        // Tiers por defecto: todos los charms de daño en tier I
        if (!estado.tiers || typeof estado.tiers !== 'object') {
            estado.tiers = {};
            for (const c of charmsCalculables()) estado.tiers[c.n] = 1;
        }
        el.level.value = estado.level || '';
        el.hp.value = estado.hp ? RT.fmt(estado.hp) : '';
        el.mana.value = estado.mana ? RT.fmt(estado.mana) : '';
        el.limite.value = String(estado.limite);
        pintarMisCharms();

        el.level.addEventListener('input', () => { estado.level = Math.max(0, Math.min(3000, parseInt(el.level.value, 10) || 0)) || ''; resultadoLento(); });
        el.hp.addEventListener('input', () => { const v = RT.parseNum(el.hp.value); estado.hp = v > 0 ? Math.round(v) : ''; resultadoLento(); });
        el.mana.addEventListener('input', () => { const v = RT.parseNum(el.mana.value); estado.mana = v > 0 ? Math.round(v) : ''; resultadoLento(); });
        el.limite.addEventListener('change', () => { estado.limite = el.limite.value; guardar(); pintarResultado(); });

        el.misCharms.addEventListener('click', (e) => {
            const b = e.target.closest('[data-tier]');
            if (!b) return;
            estado.tiers[b.dataset.charm] = Number(b.dataset.tier);
            pintarMisCharms();
            guardar(); pintarResultado();
        });
        document.querySelectorAll('[data-todos]').forEach(b => b.addEventListener('click', () => {
            const t = Number(b.dataset.todos);
            for (const c of charmsCalculables().concat(charmsLeech())) estado.tiers[c.n] = t;
            pintarMisCharms(); guardar(); pintarResultado();
        }));

        const grupo = RT.optionGroup(el.modo, { onChange: (v) => { if (v) cambiarModo(v); } });
        grupo.set(estado.modo);
        cambiarModo(estado.modo);

        // Autocompletar
        el.buscar.addEventListener('input', RT.debounce(() => { sugeridas = buscarSugerencias(el.buscar.value); sugActiva = sugeridas.length ? 0 : -1; pintarSugerencias(); }, 120));
        el.buscar.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown' && sugeridas.length) { e.preventDefault(); sugActiva = (sugActiva + 1) % sugeridas.length; pintarSugerencias(); }
            else if (e.key === 'ArrowUp' && sugeridas.length) { e.preventDefault(); sugActiva = (sugActiva - 1 + sugeridas.length) % sugeridas.length; pintarSugerencias(); }
            else if (e.key === 'Enter') { e.preventDefault(); if (sugeridas[sugActiva]) elegirSugerencia(sugeridas[sugActiva].n); }
            else if (e.key === 'Escape') { sugeridas = []; pintarSugerencias(); }
        });
        el.sug.addEventListener('mousedown', (e) => { const li = e.target.closest('[data-n]'); if (li) { e.preventDefault(); elegirSugerencia(li.dataset.n); } });
        el.buscar.addEventListener('blur', () => setTimeout(() => { el.sug.classList.add('d-none'); el.buscar.setAttribute('aria-expanded', 'false'); }, 150));

        // Hunt
        el.cargarHunt.addEventListener('click', () => {
            const h = HUNTS.find(x => x.id === el.hunt.value);
            if (!h) { RT.toast('Elige una hunt'); return; }
            cargarHunt(h);
        });

        // Analyzer
        el.leerAnalyzer.addEventListener('click', () => {
            const r = leerAnalyzer(el.analyzer.value, INDICE);
            if (!r.filas.length) { RT.toast('No encontramos líneas tipo "211x hellspawn"'); return; }
            estado.lista = r.filas;
            actualizar();
            RT.toast(`${r.filas.length} monstruos cargados` + (r.noEncontradas.length ? `, ${r.noEncontradas.length} sin reconocer` : ''));
            if (r.noEncontradas.length) {
                el.lista.insertAdjacentHTML('beforeend', `<p class="rt-note mt-2 mb-0"><i class="bi bi-question-circle"></i> No reconocimos: ${r.noEncontradas.map(RT.esc).join(', ')}.</p>`);
            }
        });

        // Lista
        el.lista.addEventListener('input', (e) => {
            const inp = e.target.closest('.co-kills');
            if (!inp) return;
            const f = estado.lista[Number(inp.dataset.i)];
            if (f) { f.kills = Math.max(0, parseInt(inp.value, 10) || 0); resultadoLento(); }
        });
        el.lista.addEventListener('click', (e) => {
            const q = e.target.closest('[data-quitar]');
            if (q) { estado.lista.splice(Number(q.dataset.quitar), 1); actualizar(); return; }
            const a = e.target.closest('[data-accion]');
            if (!a) return;
            if (a.dataset.accion === 'vaciar') { estado.lista = []; actualizar(); }
            if (a.dataset.accion === 'ejemplo') {
                const h = HUNTS.find(x => x.id === 'deeper-banuta') || HUNTS.find(x => (x.criaturas || []).length >= 3);
                if (h) { el.hunt.value = h.id; cargarHunt(h); }
            }
        });
    }

    function cargarHunt(h) {
        estado.lista = (h.criaturas || []).filter(n => { const c = INDICE.get(RT.norm(n)); return c && !c.boss; }).map(n => ({ n, kills: 0 }));
        actualizar();
        RT.toast(`${h.n}: ${estado.lista.length} monstruos`);
    }

    function preparar(cj, crj, hj) {
        CHARMS = cj;
        CRIAT = crj.criaturas;
        for (const c of CRIAT) { c._n = RT.norm(c.n); INDICE.set(c._n, c); }
        HUNTS = hj.hunts.slice().sort((a, b) => a.n.localeCompare(b.n, 'es'));
        // Las secciones separadas (Secret Library (Fire)…) no van en la lista, salvo la que pide la Guía de Build con ?hunt=
        const pedida = new URLSearchParams(location.search).get('hunt');
        el.hunt.innerHTML = '<option value="">Elige una hunt…</option>' + HUNTS.filter(h => (h.criaturas || []).length && (!h.madre || h.id === pedida)).map(h => {
            const l = h.lvl || {};
            const nv = [l.knight && 'K ' + l.knight, l.paladin && 'P ' + l.paladin, l.mage && 'M ' + l.mage].filter(Boolean).join(' / ');
            return `<option value="${RT.esc(h.id)}">${RT.esc(h.n)}${h.ciudad ? ' — ' + RT.esc(h.ciudad) : ''}${nv ? ' (' + nv + ')' : ''}</option>`;
        }).join('');
        if (el.actualizado && cj.actualizado) el.actualizado.textContent = cj.actualizado;

        // Parámetros de la URL
        const qs = new URLSearchParams(location.search);
        const hid = qs.get('hunt');
        const lista = qs.get('criaturas');
        if (hid) {
            const h = HUNTS.find(x => x.id === hid);
            if (h) { el.hunt.value = h.id; estado.lista = (h.criaturas || []).filter(n => { const c = INDICE.get(RT.norm(n)); return c && !c.boss; }).map(n => ({ n, kills: 0 })); }
        } else if (lista) {
            estado.lista = [];
            lista.split(',').forEach(n => agregar(n.trim()));
        }
        // Limpia nombres guardados que ya no existan
        estado.lista = estado.lista.filter(f => f && INDICE.has(RT.norm(f.n)));
    }

    Promise.all([RT.data('charms'), RT.data('criaturas'), RT.data('hunts')])
        .then(([cj, crj, hj]) => {
            preparar(cj, crj, hj);
            iniciar();
            pintarCatalogo();
            actualizar();
        })
        .catch((err) => { console.error(err); RT.error(el.res, 'No pudimos cargar los datos de charms. Recarga la página.'); });
})();
