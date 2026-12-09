/* =========================================================
   Tier List de Bounty Tasks en RubinOT
   Datos: /data/herramientas/criaturas.json, hunts.json y bounty.json (TibiaWiki, CC BY-SA)

   Puntaje propio (0–100) dentro de cada dificultad de Bounty Task:
     40% Rapidez        → percentil de la vida (menos vida = la task se termina antes)
     30% Exp por vida   → percentil de exp / vida (cuánta exp te deja cada punto de daño)
     30% Facilidad      → percentil de en cuántas hunts de TibiaWiki aparece
   Tiers por percentil del puntaje: S ≥ 90, A ≥ 75, B ≥ 55, C ≥ 35, D ≥ 15, E el resto.
   ========================================================= */
(function () {
    'use strict';

    const DIFICULTADES = ['Beginner', 'Adept', 'Expert', 'Master'];
    const PESOS = { rapidez: 0.4, exp: 0.3, facilidad: 0.3 };
    const CORTES = [['S', 0.90], ['A', 0.75], ['B', 0.55], ['C', 0.35], ['D', 0.15], ['E', -1]];
    const TIERS = CORTES.map(c => c[0]);
    const FACTOR_LEVEL = 1.2;

    /* ---------- Lógica pura ---------- */

    /** Percentil por rango medio (empates comparten el promedio). 0 = peor, 1 = mejor. */
    function percentiles(valores) {
        const n = valores.length;
        const out = new Array(n);
        if (!n) return out;
        if (n === 1) { out[0] = 0.5; return out; }
        const idx = valores.map((v, i) => i).sort((a, b) => valores[a] - valores[b]);
        let i = 0;
        while (i < n) {
            let j = i;
            while (j + 1 < n && valores[idx[j + 1]] === valores[idx[i]]) j++;
            const rango = (i + j) / 2; // 0-based promedio
            for (let k = i; k <= j; k++) out[idx[k]] = rango / (n - 1);
            i = j + 1;
        }
        return out;
    }

    function tierDe(p) { for (const [t, c] of CORTES) if (p >= c) return t; return 'E'; }

    /** Índice criatura → hunts (sin eventos) con su nivel recomendado más bajo. */
    function indiceHunts(hunts) {
        const m = new Map();
        for (const h of hunts) {
            if (h.evento) continue;
            const l = h.lvl || {};
            const niveles = ['knight', 'paladin', 'mage', 'monk'].map(k => l[k]).filter(v => v > 0);
            const min = niveles.length ? Math.min(...niveles) : null;
            for (const n of (h.criaturas || [])) {
                if (!m.has(n)) m.set(n, []);
                m.get(n).push({ id: h.id, n: h.n, ciudad: h.ciudad || '', min });
            }
        }
        for (const arr of m.values()) arr.sort((a, b) => (a.min === null) - (b.min === null) || (a.min || 0) - (b.min || 0) || a.n.localeCompare(b.n));
        return m;
    }

    /**
     * Calcula la tier list de una dificultad.
     * → { lista: [{c, hp, exp, expHp, nHunts, spotMin, hunts, p:{rapidez,exp,facilidad}, puntaje, pPuntaje, tier}], sinDatos: [c] }
     */
    function calcular(criaturas, idxHunts, dificultad) {
        const grupo = criaturas.filter(c => !c.boss && Array.isArray(c.bt) && c.bt.includes(dificultad));
        const conDatos = grupo.filter(c => c.hp > 0 && c.exp > 0);
        const sinDatos = grupo.filter(c => !(c.hp > 0 && c.exp > 0));
        const filas = conDatos.map(c => {
            const hs = idxHunts.get(c.n) || [];
            const mins = hs.map(h => h.min).filter(v => v !== null);
            return { c, hp: c.hp, exp: c.exp, expHp: c.exp / c.hp, nHunts: hs.length, spotMin: mins.length ? Math.min(...mins) : null, hunts: hs };
        });
        const pR = percentiles(filas.map(f => -f.hp));
        const pE = percentiles(filas.map(f => f.expHp));
        const pF = percentiles(filas.map(f => f.nHunts));
        filas.forEach((f, i) => {
            f.p = { rapidez: pR[i], exp: pE[i], facilidad: pF[i] };
            f.puntaje = 100 * (PESOS.rapidez * pR[i] + PESOS.exp * pE[i] + PESOS.facilidad * pF[i]);
        });
        const pP = percentiles(filas.map(f => f.puntaje));
        filas.forEach((f, i) => { f.pPuntaje = pP[i]; f.tier = tierDe(pP[i]); });
        filas.sort((a, b) => b.puntaje - a.puntaje || a.c.n.localeCompare(b.c.n));
        return { lista: filas, sinDatos };
    }

    /** ¿El spot más accesible está muy por encima del level? */
    const muyArriba = (f, level) => !!(level > 0 && f.spotMin !== null && f.spotMin > level * FACTOR_LEVEL);

    if (typeof window !== 'undefined') window.RTTierBounty = { percentiles, tierDe, indiceHunts, calcular, muyArriba, PESOS, CORTES, DIFICULTADES };
    if (typeof document === 'undefined' || !document.getElementById('tierList')) return;

    /* ---------- Página ---------- */
    const $ = (id) => document.getElementById(id);
    const el = {
        dif: $('dificultad'), infoDif: $('infoDif'), buscar: $('buscar'), level: $('level'), atenuar: $('atenuar'),
        compacto: $('compacto'), tierList: $('tierList'), resumen: $('resumen'), tabla: $('tablaRanking'),
        tasks: $('tablaTasks'), modal: $('modalCriatura'), modalTitulo: $('modalTitulo'), modalCuerpo: $('modalCuerpo'),
        actualizado: $('actualizado')
    };
    const POR_PAGINA = 150;
    const estado = {
        dif: RT.store.get('bounty:dif', 'Expert'),
        level: Number(RT.store.get('level', 0)) || '',
        atenuar: RT.store.get('bounty:atenuar', true) !== false,
        compacto: !!RT.store.get('bounty:compacto', false),
        q: '',
        limiteTabla: POR_PAGINA
    };
    if (!DIFICULTADES.includes(estado.dif)) estado.dif = 'Expert';

    let CRIAT = [], IDX = new Map(), BOUNTY = null;
    const CACHE = {};
    let modal = null;

    const guardar = () => {
        RT.store.set('bounty:dif', estado.dif);
        if (estado.level) RT.store.set('level', estado.level);
        RT.store.set('bounty:atenuar', estado.atenuar);
        RT.store.set('bounty:compacto', estado.compacto);
    };
    const reglaDe = (d) => (BOUNTY && BOUNTY.dificultades || []).find(x => x.id === d) || null;
    const datosDif = (d) => CACHE[d] || (CACHE[d] = calcular(CRIAT, IDX, d));
    const ELEM = ['physical', 'fire', 'ice', 'energy', 'earth', 'death', 'holy'];
    const wikiUrl = (t) => 'https://tibia.fandom.com/wiki/' + String(t).replace(/ /g, '_').split('/').map(encodeURIComponent).join('/');

    let grupoDif = null;
    function pintarDificultades() {
        if (grupoDif) { grupoDif.set(estado.dif); return; }
        el.dif.innerHTML = DIFICULTADES.map(d => {
            const n = CRIAT.filter(c => !c.boss && Array.isArray(c.bt) && c.bt.includes(d)).length;
            return `<button type="button" class="rt-chip" data-value="${d}">${d} <span class="rt-count">${RT.fmt(n)}</span></button>`;
        }).join('');
        grupoDif = RT.optionGroup(el.dif, { onChange: (v) => { if (v) { estado.dif = v; estado.limiteTabla = POR_PAGINA; guardar(); pintar(); } } });
        grupoDif.set(estado.dif);
    }

    function pintarInfoDif() {
        const r = reglaDe(estado.dif);
        if (!r) { el.infoDif.innerHTML = ''; return; }
        el.infoDif.innerHTML = `<div class="tb-info">
            <div><span class="rt-label">Kills por task</span><strong>${RT.esc(r.tamano_bounty || 'sin dato')}</strong></div>
            <div><span class="rt-label">Bounty Points</span><strong>${r.bounty_points !== undefined ? RT.fmt(r.bounty_points) : 'sin dato'}</strong></div>
            <div class="tb-info-full"><span class="rt-label">Qué criaturas entran</span>${RT.esc(r.regla || '')}</div>
        </div>`;
    }

    function itemHTML(f) {
        const apagado = estado.atenuar && muyArriba(f, estado.level);
        const tit = `${f.c.n} · ${RT.fmt(f.hp)} HP · ${RT.fmt(f.exp)} exp · puntaje ${RT.fmt(f.puntaje)}${apagado ? ' · su spot más fácil pide level ' + f.spotMin : ''}`;
        return `<button type="button" class="tb-item${apagado ? ' tb-apagado' : ''}" data-n="${RT.esc(f.c.n)}" title="${RT.esc(tit)}">
            ${RT.sprite(f.c.n, 'criaturas', { file: f.c.img })}<span class="tb-item-n">${RT.esc(f.c.n)}</span></button>`;
    }

    function pintar() {
        pintarInfoDif();
        const { lista, sinDatos } = datosDif(estado.dif);
        const q = RT.norm(estado.q);
        const visibles = q ? lista.filter(f => RT.norm(f.c.n).includes(q)) : lista;
        el.tierList.classList.toggle('tb-compacto', estado.compacto);
        el.resumen.innerHTML = `${RT.fmt(visibles.length)} de ${RT.fmt(lista.length)} criaturas en ${RT.esc(estado.dif)}`
            + (sinDatos.length ? ` · ${sinDatos.length} sin vida o exp en la wiki (no se rankean)` : '');
        if (!visibles.length) {
            el.tierList.innerHTML = '<div class="rt-empty"><i class="bi bi-search"></i>Ninguna criatura coincide con tu búsqueda en esta dificultad.</div>';
        } else {
            el.tierList.innerHTML = TIERS.map(t => {
                const items = visibles.filter(f => f.tier === t);
                return `<div class="rt-tier-row">
                    <div class="rt-tier-label rt-tier-${t}">${t}</div>
                    <div class="rt-tier-items">${items.length ? items.map(itemHTML).join('') : '<span class="rt-note p-2">—</span>'}</div>
                </div>`;
            }).join('');
        }
        pintarTabla(visibles);
    }

    function pintarTabla(visibles) {
        const filas = visibles.slice(0, estado.limiteTabla).map((f, i) => {
            const apagado = estado.atenuar && muyArriba(f, estado.level);
            return `<tr class="${apagado ? 'tb-apagado' : ''}">
                <td><span class="tb-tier-mini rt-tier-${f.tier}">${f.tier}</span></td>
                <td class="text-nowrap"><button type="button" class="btn btn-link p-0 tb-link" data-n="${RT.esc(f.c.n)}">${RT.sprite(f.c.n, 'criaturas', { file: f.c.img })} ${RT.esc(f.c.n)}</button></td>
                <td class="rt-right rt-num">${RT.fmt(f.hp)}</td>
                <td class="rt-right rt-num">${RT.fmt(f.exp)}</td>
                <td class="rt-right rt-num">${RT.fmt(f.expHp, 2)}</td>
                <td class="rt-right rt-num">${f.nHunts}</td>
                <td class="rt-right rt-num">${f.spotMin !== null ? RT.fmt(f.spotMin) : '–'}</td>
                <td class="rt-right rt-num"><strong>${RT.fmt(f.puntaje)}</strong></td>
            </tr>`;
        }).join('');
        el.tabla.innerHTML = `<div class="rt-table-wrap"><table class="rt-table">
            <thead><tr><th>Tier</th><th>Criatura</th><th class="rt-right">Vida</th><th class="rt-right">Exp</th><th class="rt-right">Exp/vida</th><th class="rt-right" title="Hunts de TibiaWiki donde aparece">Hunts</th><th class="rt-right" title="Nivel recomendado más bajo entre sus hunts (cualquier vocación)">Spot desde</th><th class="rt-right">Puntaje</th></tr></thead>
            <tbody>${filas}</tbody></table></div>
            ${visibles.length > estado.limiteTabla ? `<div class="text-center mt-2"><button type="button" class="btn btn-rt-outline btn-sm" data-accion="mas">Mostrar más (${RT.fmt(visibles.length - estado.limiteTabla)} restantes)</button></div>` : ''}`;
    }

    function pintarTasks() {
        const ds = (BOUNTY && BOUNTY.dificultades) || [];
        el.tasks.innerHTML = `<div class="rt-table-wrap"><table class="rt-table">
            <thead><tr><th>Dificultad</th><th>Bestiary y ocurrencia</th><th class="rt-right">Kills</th><th class="rt-right">Bounty Points</th><th class="rt-right" title="Hunting Task Points que da una Weekly Hunting Task de esta dificultad">Weekly Task Points</th><th class="rt-right" title="Tope de exp de una Weekly Hunting Task de kill">Tope de exp (Weekly)</th><th class="rt-right">Criaturas</th></tr></thead>
            <tbody>${ds.map(d => `<tr>
                <td><strong>${RT.esc(d.id)}</strong></td>
                <td class="small">${RT.esc(d.regla || '')}</td>
                <td class="rt-right rt-num text-nowrap">${RT.esc(d.tamano_bounty || 'sin dato')}</td>
                <td class="rt-right rt-num">${d.bounty_points !== undefined ? RT.fmt(d.bounty_points) : 'sin dato'}</td>
                <td class="rt-right rt-num">${d.weekly_hunting_task_points !== undefined ? RT.fmt(d.weekly_hunting_task_points) : 'sin dato'}</td>
                <td class="rt-right rt-num">${d.weekly_exp_max ? RT.kk(d.weekly_exp_max) : 'sin tope'}</td>
                <td class="rt-right rt-num">${RT.fmt(CRIAT.filter(c => !c.boss && Array.isArray(c.bt) && c.bt.includes(d.id)).length)}</td>
            </tr>`).join('')}</tbody></table></div>
            <ul class="rt-note mt-2 mb-0 tb-notas">
                <li>Una criatura puede salir en dos dificultades porque la regla cruza la dificultad del Bestiary con su ocurrencia (por ejemplo, una Medium entra en Adept y en Expert).</li>
                <li>Las criaturas Harmless, Trivial y Very Rare, y los bosses, no salen en ninguna lista.</li>
                <li>Las kills de summons no cuentan; en party con exp compartida, todos reciben la kill.</li>
                <li>Las columnas de Weekly Task son de las Weekly Hunting Tasks del mismo Task Board. Confirma los números en el juego: la wiki de RubinOT no publica reglas propias.</li>
            </ul>`;
    }

    function abrir(nombre) {
        const { lista } = datosDif(estado.dif);
        const f = lista.find(x => x.c.n === nombre);
        if (!f) return;
        const c = f.c;
        const mod = c.mod || {};
        const deb = ELEM.filter(e => typeof mod[e] === 'number').sort((a, b) => mod[b] - mod[a])
            .map(e => `<span class="${mod[e] > 100 ? 'tb-debil' : mod[e] < 100 ? 'tb-fuerte' : ''}">${RT.elemento(e, mod[e] + '%')}</span>`).join(' ');
        const faltan = ELEM.filter(e => typeof mod[e] !== 'number');
        const dif = (c.bt || []).map(d => {
            const r = reglaDe(d);
            return `<li><strong>${RT.esc(d)}</strong>: ${RT.esc(r && r.tamano_bounty ? r.tamano_bounty + ' kills' : 'kills sin dato')}${r && r.bounty_points !== undefined ? ' · ' + RT.fmt(r.bounty_points) + ' Bounty Points' : ''}</li>`;
        }).join('');
        const filaDes = (nombreM, valor, p, peso) => `<tr><td>${nombreM}</td><td class="rt-right rt-num">${valor}</td><td class="rt-right rt-num">${RT.fmt(p * 100)}</td><td class="rt-right rt-num">${RT.fmt(peso * 100)}%</td><td class="rt-right rt-num">${RT.fmt(p * peso * 100, 1)}</td></tr>`;
        const spots = f.hunts.slice(0, 6).map(h => `<li>${RT.esc(h.n)}${h.ciudad ? ' <span class="rt-note">(' + RT.esc(h.ciudad) + ')</span>' : ''}${h.min !== null ? ' · desde level ' + RT.fmt(h.min) : ''}</li>`).join('');
        const apagado = muyArriba(f, estado.level);

        el.modalTitulo.innerHTML = `${RT.sprite(c.n, 'criaturas', { file: c.img, lg: true })} <span>${RT.esc(c.n)}</span> <span class="tb-tier-mini rt-tier-${f.tier}">${f.tier}</span>`;
        el.modalCuerpo.innerHTML = `
            <div class="row g-2 mb-3">
                <div class="col-6 col-sm-4"><div class="rt-stat"><div class="rt-stat-label">Vida</div><div class="rt-stat-value">${RT.fmt(c.hp)}</div></div></div>
                <div class="col-6 col-sm-4"><div class="rt-stat"><div class="rt-stat-label">Exp</div><div class="rt-stat-value">${RT.fmt(c.exp)}</div></div></div>
                <div class="col-6 col-sm-4"><div class="rt-stat"><div class="rt-stat-label">Exp / vida</div><div class="rt-stat-value">${RT.fmt(f.expHp, 2)}</div></div></div>
                <div class="col-6 col-sm-4"><div class="rt-stat"><div class="rt-stat-label">Clase</div><div class="rt-stat-value tb-chico">${RT.esc(c.clase || 'sin dato')}</div></div></div>
                <div class="col-6 col-sm-4"><div class="rt-stat"><div class="rt-stat-label">Bestiary</div><div class="rt-stat-value tb-chico">${RT.esc(c.dif || 'sin dato')}${c.ocur ? ' · ' + RT.esc(c.ocur) : ''}</div></div></div>
                <div class="col-6 col-sm-4"><div class="rt-stat"><div class="rt-stat-label">Puntaje</div><div class="rt-stat-value">${RT.fmt(f.puntaje)} <small class="rt-note">/ 100</small></div></div></div>
            </div>
            <h3 class="rt-label">Daño que recibe por elemento</h3>
            <div class="rt-gap mb-1">${deb || '<span class="rt-note">sin dato</span>'}</div>
            ${faltan.length ? `<p class="rt-note mb-2">Sin dato en la wiki: ${faltan.map(e => RT.ELEMENTO_NOMBRE[e]).join(', ')}.</p>` : '<div class="mb-2"></div>'}
            <h3 class="rt-label">Bounty Task</h3>
            <ul class="tb-lista">${dif}</ul>
            <h3 class="rt-label">Cómo sale su puntaje en ${RT.esc(estado.dif)}</h3>
            <div class="rt-table-wrap"><table class="rt-table tb-desglose">
                <thead><tr><th>Criterio</th><th class="rt-right">Valor</th><th class="rt-right" title="0 = la peor de la dificultad, 100 = la mejor">Percentil</th><th class="rt-right">Peso</th><th class="rt-right">Suma</th></tr></thead>
                <tbody>
                    ${filaDes('Rapidez (menos vida)', RT.fmt(f.hp) + ' HP', f.p.rapidez, PESOS.rapidez)}
                    ${filaDes('Exp por punto de vida', RT.fmt(f.expHp, 2), f.p.exp, PESOS.exp)}
                    ${filaDes('Facilidad (hunts donde sale)', f.nHunts, f.p.facilidad, PESOS.facilidad)}
                    <tr><td><strong>Puntaje</strong></td><td></td><td></td><td></td><td class="rt-right rt-num"><strong>${RT.fmt(f.puntaje, 1)}</strong></td></tr>
                </tbody></table></div>
            <p class="rt-note">Su puntaje queda en el percentil ${RT.fmt(f.pPuntaje * 100)} de ${RT.esc(estado.dif)} → tier <strong>${f.tier}</strong>.</p>
            <h3 class="rt-label">Dónde aparece</h3>
            ${spots ? `<ul class="tb-lista">${spots}</ul>${f.hunts.length > 6 ? `<p class="rt-note">y ${f.hunts.length - 6} hunts más.</p>` : ''}` : '<p class="rt-note">No aparece en ninguna hunt de TibiaWiki; puede estar en spots chicos o de quest.</p>'}
            ${apagado ? `<p class="rt-note text-warning"><i class="bi bi-exclamation-triangle"></i> Su spot más accesible pide level ${RT.fmt(f.spotMin)}, bastante más que tu level ${RT.fmt(estado.level)}.</p>` : ''}
            <div class="rt-gap mt-3">
                <a class="btn btn-rt" href="/herramientas/spots-para-tasks?criatura=${encodeURIComponent(c.n)}"><i class="bi bi-geo-alt"></i> Ver spots</a>
                <a class="btn btn-rt-outline" href="${wikiUrl(c.wiki || c.n)}" target="_blank" rel="noopener"><i class="bi bi-book"></i> TibiaWiki</a>
            </div>`;
        if (!modal) modal = new bootstrap.Modal(el.modal);
        modal.show();
    }

    function iniciar() {
        pintarDificultades();
        el.level.value = estado.level || '';
        el.atenuar.checked = estado.atenuar;
        el.compacto.checked = estado.compacto;
        el.buscar.addEventListener('input', RT.debounce(() => { estado.q = el.buscar.value; estado.limiteTabla = POR_PAGINA; pintar(); }, 200));
        el.level.addEventListener('input', RT.debounce(() => { estado.level = Math.max(0, Math.min(3000, parseInt(el.level.value, 10) || 0)) || ''; guardar(); pintar(); }, 250));
        el.atenuar.addEventListener('change', () => { estado.atenuar = el.atenuar.checked; guardar(); pintar(); });
        el.compacto.addEventListener('change', () => { estado.compacto = el.compacto.checked; guardar(); pintar(); });
        const clic = (e) => {
            const b = e.target.closest('[data-n]');
            if (b) { abrir(b.dataset.n); return; }
            const m = e.target.closest('[data-accion="mas"]');
            if (m) { estado.limiteTabla += POR_PAGINA; pintar(); }
        };
        el.tierList.addEventListener('click', clic);
        el.tabla.addEventListener('click', clic);
    }

    Promise.all([RT.data('criaturas'), RT.data('hunts'), RT.data('bounty')])
        .then(([cj, hj, bj]) => {
            CRIAT = cj.criaturas;
            IDX = indiceHunts(hj.hunts.filter(h => !h.madre)); // sin las secciones separadas de la Guía de Build
            BOUNTY = bj;
            if (el.actualizado && cj.actualizado) el.actualizado.textContent = cj.actualizado;
            iniciar();
            pintar();
            pintarTasks();
            const pedida = new URLSearchParams(location.search).get('criatura');
            if (pedida) {
                const c = CRIAT.find(x => RT.norm(x.n) === RT.norm(pedida));
                if (c && c.bt && c.bt.length) {
                    if (!c.bt.includes(estado.dif)) { estado.dif = c.bt[0]; pintarDificultades(); pintar(); }
                    abrir(c.n);
                }
            }
        })
        .catch((err) => { console.error(err); RT.error(el.tierList, 'No pudimos cargar las criaturas. Recarga la página.'); });
})();
