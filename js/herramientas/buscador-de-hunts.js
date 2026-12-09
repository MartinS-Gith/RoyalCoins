/* =========================================================
   Buscador de Hunts para RubinOT
   Datos: /data/herramientas/hunts.json y criaturas.json (TibiaWiki, CC BY-SA)
   ========================================================= */
(function () {
    'use strict';

    // Elementos con los que puede pegar un jugador (para debilidades y "mejor elemento")
    const ATAQUE = ['physical', 'fire', 'ice', 'energy', 'earth', 'death', 'holy'];
    // Rango de nivel recomendado que se muestra, como fracción de tu level
    const RANGOS = {
        normal: { min: 0.5, max: 1 },
        todas: { min: 0, max: 1 },
        reto: { min: 0.5, max: 1.25 },
        todo: null
    };
    const POR_PAGINA = 30;
    const MAX_CRIATURAS = 8;
    // Sorcerer y Druid usan el nivel "mages" de la wiki
    const VOC_CLAVE = { knight: 'knight', paladin: 'paladin', sorcerer: 'mage', druid: 'mage', monk: 'monk' };
    const NIVELES = [['knight', 'Knight'], ['paladin', 'Paladin'], ['mage', 'Mage'], ['monk', 'Monk']];

    const $ = (id) => document.getElementById(id);
    const el = {
        res: $('resultado'), voc: $('vocacion'), level: $('level'), levelRango: $('levelRango'),
        rango: $('rango'), rangoTexto: $('rangoTexto'), buscar: $('buscar'), ciudad: $('ciudad'),
        orden: $('orden'), sinNivel: $('sinNivel'), notaMonk: $('notaMonk'), actualizado: $('actualizado')
    };

    const clampLevel = (v) => Math.max(1, Math.min(3000, Math.round(Number(v) || 1)));
    const estado = {
        voc: RT.store.get('vocacion', 'knight'),
        level: clampLevel(RT.store.get('level', 100)),
        rango: RT.store.get('hunts:rango', 'normal'),
        orden: RT.store.get('hunts:orden', 'cercana'),
        sinNivel: !!RT.store.get('hunts:sinNivel', false),
        q: '',
        ciudad: '',
        limite: POR_PAGINA
    };
    if (!RT.vocacion(estado.voc)) estado.voc = 'knight';
    if (!(estado.rango in RANGOS)) estado.rango = 'normal';
    if (!['cercana', 'exp', 'loot', 'nombre'].includes(estado.orden)) estado.orden = 'cercana';

    let HUNTS = [];
    const CRIAT = new Map();

    function guardar() {
        RT.store.set('vocacion', estado.voc);
        RT.store.set('level', estado.level);
        RT.store.set('hunts:rango', estado.rango);
        RT.store.set('hunts:orden', estado.orden);
        RT.store.set('hunts:sinNivel', estado.sinNivel);
    }

    const wikiUrl = (t) => 'https://tibia.fandom.com/wiki/' + String(t).replace(/ /g, '_').split('/').map(encodeURIComponent).join('/');

    /** Nivel recomendado de la hunt para la vocación elegida. */
    function nivelDe(h, voc) {
        const l = h.lvl || {};
        const k = VOC_CLAVE[voc];
        if (l[k]) return { v: l[k], aprox: !!h.aprox };
        if (voc === 'monk' && l.knight) return { v: l.knight, aprox: true, deKnight: true };
        return null;
    }

    /** Promedio simple del % de daño que reciben las criaturas normales de la hunt, por elemento. */
    function mejoresElementos(h) {
        const crs = h.criaturas.map(n => CRIAT.get(n)).filter(Boolean);
        if (!crs.length) return [];
        const out = [];
        for (const e of ATAQUE) {
            const vals = crs.map(c => c.mod && c.mod[e]).filter(v => typeof v === 'number');
            if (!vals.length || vals.length < crs.length / 2) continue;
            out.push({ e, prom: vals.reduce((a, b) => a + b, 0) / vals.length });
        }
        return out.sort((a, b) => b.prom - a.prom).slice(0, 2);
    }

    function debilidades(c) {
        if (!c.mod) return '';
        return ATAQUE.filter(e => c.mod[e] > 100)
            .sort((a, b) => c.mod[b] - c.mod[a])
            .slice(0, 3)
            .map(e => RT.elemento(e, '+' + (c.mod[e] - 100) + '%'))
            .join(' ');
    }

    function estrellas(n, etiqueta) {
        if (!n) return `<span class="hf-rating"><span class="hf-rating-lbl">${etiqueta}</span> <span class="hf-sin">sin dato</span></span>`;
        let s = '';
        for (let i = 1; i <= 5; i++) s += `<i class="bi ${i <= n ? 'bi-star-fill' : 'bi-star'}"></i>`;
        return `<span class="hf-rating" title="${etiqueta}: ${n} de 5 según TibiaWiki"><span class="hf-rating-lbl">${etiqueta}</span> <span class="hf-stars" role="img" aria-label="${n} de 5 estrellas">${s}</span></span>`;
    }

    function preparar(hj, cj) {
        for (const c of cj.criaturas) CRIAT.set(c.n, c);
        // Las secciones separadas (Secret Library (Fire)…) son solo de la Guía de Build: aquí va la hunt completa
        HUNTS = hj.hunts.filter(h => !h.madre).map(h => {
            h.criaturas = h.criaturas || [];
            h._txt = RT.norm([h.n, h.wiki, h.ciudad || '', h.zona || '', h.criaturas.join(' '), (h.bosses || []).join(' ')].join(' '));  // zona: "Soul War", "Gnomprona"…
            h._mejor = mejoresElementos(h);
            return h;
        });
        const ciudades = [...new Set(HUNTS.map(h => h.ciudad).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
        el.ciudad.insertAdjacentHTML('beforeend', ciudades.map(c => `<option value="${RT.esc(c)}">${RT.esc(c)}</option>`).join(''));
        if (hj.actualizado && el.actualizado) el.actualizado.textContent = hj.actualizado;
    }

    function limites() {
        const r = RANGOS[estado.rango];
        if (!r) return null;
        return { min: Math.floor(estado.level * r.min), max: Math.floor(estado.level * r.max) };
    }

    function filtrar() {
        const q = RT.norm(estado.q);
        const lim = limites();
        const lista = [];
        let fuera = 0;
        for (const h of HUNTS) {
            if (estado.ciudad && h.ciudad !== estado.ciudad) continue;
            if (q && !h._txt.includes(q)) continue;
            const nv = nivelDe(h, estado.voc);
            if (!nv) { if (!estado.sinNivel) { fuera++; continue; } }
            else if (lim && (nv.v < lim.min || nv.v > lim.max)) { fuera++; continue; }
            lista.push({ h, nv });
        }
        const L = estado.level;
        const dist = (x) => (x.nv ? Math.abs(L - x.nv.v) : 1e9);
        const cmp = {
            cercana: (a, b) => dist(a) - dist(b) || (b.h.exp || 0) - (a.h.exp || 0),
            exp: (a, b) => (b.h.exp || 0) - (a.h.exp || 0) || dist(a) - dist(b),
            loot: (a, b) => (b.h.loot || 0) - (a.h.loot || 0) || dist(a) - dist(b),
            nombre: () => 0
        }[estado.orden];
        lista.sort((a, b) => cmp(a, b) || a.h.n.localeCompare(b.h.n, 'es'));
        return { lista, fuera };
    }

    function criaturaHTML(c) {
        const deb = debilidades(c);
        return `<li class="hf-crit">
            ${RT.sprite(c.n, 'criaturas', { file: c.img })}
            <div class="hf-crit-txt">
                <a class="hf-crit-n" href="/herramientas/spots-para-tasks?criatura=${encodeURIComponent(c.n)}" title="Ficha y spots de ${RT.esc(c.n)}">${RT.esc(c.n)}</a>
                <div class="hf-deb">${deb || '<span class="hf-sin">Sin debilidades</span>'}</div>
            </div>
        </li>`;
    }

    function card({ h, nv }) {
        const claveVoc = VOC_CLAVE[estado.voc];
        const niveles = NIVELES.filter(([k]) => h.lvl && h.lvl[k])
            .map(([k, nom]) => `<span class="hf-lv${k === claveVoc ? ' activo' : ''}">${nom} <strong>${h.aprox ? '≈' : ''}${RT.fmt(h.lvl[k])}</strong></span>`)
            .join('');
        const monkAprox = estado.voc === 'monk' && nv && nv.deKnight
            ? '<span class="hf-lv activo" title="Sin dato para Monk en la wiki: se usa el nivel de Knight">Monk <strong>≈' + RT.fmt(nv.v) + '</strong></span>' : '';
        const skills = h.sk ? NIVELES.filter(([k]) => h.sk[k]).map(([k, nom]) => `${nom} ${RT.esc(h.sk[k])}`).join(' · ') : '';
        const crs = h.criaturas.map(n => CRIAT.get(n) || { n });
        const visibles = crs.slice(0, MAX_CRIATURAS).map(criaturaHTML).join('');
        const resto = crs.length > MAX_CRIATURAS
            ? `<details class="hf-mas"><summary>Ver ${crs.length - MAX_CRIATURAS} criaturas más</summary><ul class="hf-crits">${crs.slice(MAX_CRIATURAS).map(criaturaHTML).join('')}</ul></details>` : '';
        const bosses = (h.bosses || []).map(n => {
            const c = CRIAT.get(n) || { n };
            return `<span class="hf-boss">${RT.sprite(c.n, 'criaturas', { file: c.img })}${RT.esc(c.n)}</span>`;
        }).join('');
        const mejor = h._mejor.length
            ? `<div class="hf-mejor"><span class="hf-rating-lbl">Mejor elemento</span> ${h._mejor.map(m => RT.elemento(m.e, RT.fmt(m.prom) + '%')).join(' ')}</div>` : '';
        const lvlGrande = nv
            ? `<div class="hf-lvl-big" title="${nv.deKnight ? 'Nivel de Knight usado como aproximado para Monk' : 'Nivel recomendado para ' + RT.esc(RT.vocacion(estado.voc).nombre)}"><small>Nivel</small>${nv.aprox ? '≈' : ''}${RT.fmt(nv.v)}</div>`
            : '<div class="hf-lvl-big hf-sin" title="La wiki no trae nivel para tu vocación"><small>Nivel</small>–</div>';

        return `<article class="hf-card">
            <div class="hf-head">
                <div class="hf-head-txt">
                    <h3 class="hf-title">${RT.esc(h.n)}</h3>
                    <div class="hf-meta">
                        ${h.ciudad ? `<span><i class="bi bi-geo-alt"></i> ${RT.esc(h.ciudad)}</span>` : ''}
                        ${h.evento ? '<span class="rt-badge" title="TibiaWiki marca este lugar como contenido de evento o quest: puede no estar siempre disponible">Evento</span>' : ''}
                    </div>
                </div>
                ${lvlGrande}
            </div>
            <div class="hf-info">
                ${niveles || monkAprox ? `<div class="hf-niveles"><span class="hf-rating-lbl">Nivel recomendado</span> ${niveles}${monkAprox}</div>` : ''}
                <div class="hf-ratings">${estrellas(h.exp, 'Exp')}${estrellas(h.loot, 'Loot')}</div>
                ${skills ? `<div class="hf-skills"><span class="hf-rating-lbl">Skills</span> ${skills}</div>` : ''}
                ${mejor}
            </div>
            ${crs.length ? `<ul class="hf-crits">${visibles}</ul>${resto}` : ''}
            ${bosses ? `<div class="hf-bosses"><span class="hf-rating-lbl">Bosses</span> ${bosses}</div>` : ''}
            ${h.loc ? `<p class="hf-loc"><i class="bi bi-signpost-2"></i> ${RT.esc(h.loc)}</p>` : ''}
            <div class="hf-links">
                <a class="btn btn-sm btn-rt-outline" href="${wikiUrl(h.wiki)}" target="_blank" rel="noopener"><i class="bi bi-book"></i> Ver en TibiaWiki</a>
                ${h.mapa ? `<a class="btn btn-sm btn-rt-outline" href="https://tibiamaps.io/map#${encodeURI(h.mapa)}" target="_blank" rel="noopener"><i class="bi bi-map"></i> Ver en mapa</a>` : ''}
                <a class="btn btn-sm btn-rt" href="/herramientas/guia-de-build?hunt=${encodeURIComponent(h.id)}"><i class="bi bi-diagram-3"></i> Armar build para esta hunt</a>
            </div>
        </article>`;
    }

    function textoRango() {
        const lim = limites();
        const voc = RT.vocacion(estado.voc).nombre;
        el.rangoTexto.innerHTML = lim
            ? `Nivel recomendado para ${RT.esc(voc)} entre <strong>${RT.fmt(lim.min)}</strong> y <strong>${RT.fmt(lim.max)}</strong>.`
            : 'Se muestran todas las hunts, sin importar el nivel.';
        el.notaMonk.classList.toggle('d-none', estado.voc !== 'monk');
    }

    function render() {
        textoRango();
        const { lista, fuera } = filtrar();
        const voc = RT.vocacion(estado.voc);
        let html = `<h2 class="rt-panel-title"><i class="bi bi-compass"></i> Hunts para ${RT.esc(voc.nombre)} level ${RT.fmt(estado.level)}
            <span class="rt-panel-aside">${RT.fmt(lista.length)} ${lista.length === 1 ? 'hunt' : 'hunts'}</span></h2>`;
        if (!lista.length) {
            html += `<div class="rt-empty"><i class="bi bi-search"></i>No hay hunts con estos filtros.
                ${fuera ? `<div class="mt-2"><button type="button" class="btn btn-sm btn-rt-outline" data-accion="todo">Ver ${RT.fmt(fuera)} que quedan fuera de tu rango</button></div>` : ''}</div>`;
        } else {
            html += lista.slice(0, estado.limite).map(card).join('');
            if (lista.length > estado.limite) {
                html += `<div class="text-center mt-3"><button type="button" class="btn btn-rt-outline" data-accion="mas">Mostrar más (${RT.fmt(lista.length - estado.limite)} restantes)</button></div>`;
            }
            if (fuera && (estado.q || estado.ciudad)) {
                html += `<p class="rt-note text-center mt-3 mb-0">${RT.fmt(fuera)} ${fuera === 1 ? 'hunt más coincide' : 'hunts más coinciden'} con tu búsqueda fuera de tu rango de level.
                    <button type="button" class="btn btn-link btn-sm p-0 align-baseline" data-accion="todo">Verlas</button></p>`;
            }
        }
        el.res.innerHTML = html;
    }

    const rerender = () => { estado.limite = POR_PAGINA; guardar(); render(); };
    const rerenderLento = RT.debounce(rerender, 180);

    function iniciarControles() {
        el.voc.innerHTML = RT.VOCACIONES.map(v =>
            `<button type="button" class="rt-option" data-value="${v.id}"><i class="bi ${v.icon} rt-option-icon"></i>${RT.esc(v.nombre)}</button>`).join('');
        const grupo = RT.optionGroup(el.voc, { onChange: (v) => { if (v) { estado.voc = v; rerender(); } } });
        grupo.set(estado.voc);

        el.level.value = estado.level;
        el.levelRango.value = Math.min(1000, Math.max(8, estado.level));
        el.level.addEventListener('input', () => {
            const v = parseInt(el.level.value, 10);
            if (!(v >= 1)) return;
            estado.level = clampLevel(v);
            el.levelRango.value = Math.min(1000, Math.max(8, estado.level));
            rerenderLento();
        });
        el.level.addEventListener('change', () => { el.level.value = estado.level; });
        el.levelRango.addEventListener('input', () => {
            estado.level = clampLevel(el.levelRango.value);
            el.level.value = estado.level;
            rerenderLento();
        });

        el.rango.value = estado.rango;
        el.rango.addEventListener('change', () => { estado.rango = el.rango.value; rerender(); });
        el.orden.value = estado.orden;
        el.orden.addEventListener('change', () => { estado.orden = el.orden.value; rerender(); });
        el.sinNivel.checked = estado.sinNivel;
        el.sinNivel.addEventListener('change', () => { estado.sinNivel = el.sinNivel.checked; rerender(); });
        el.ciudad.addEventListener('change', () => { estado.ciudad = el.ciudad.value; rerender(); });
        el.buscar.addEventListener('input', RT.debounce(() => { estado.q = el.buscar.value; rerender(); }, 200));

        el.res.addEventListener('click', (e) => {
            const b = e.target.closest('[data-accion]');
            if (!b) return;
            if (b.dataset.accion === 'mas') { estado.limite += POR_PAGINA; render(); }
            if (b.dataset.accion === 'todo') {
                estado.rango = 'todo';
                estado.sinNivel = true;
                el.rango.value = 'todo';
                el.sinNivel.checked = true;
                rerender();
            }
        });
        textoRango();
    }

    iniciarControles();
    Promise.all([RT.data('hunts'), RT.data('criaturas')])
        .then(([hj, cj]) => { preparar(hj, cj); render(); })
        .catch((err) => { console.error(err); RT.error(el.res, 'No pudimos cargar las hunts. Recarga la página.'); });
})();
