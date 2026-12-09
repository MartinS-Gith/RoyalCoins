/* =========================================================
   Spots para Tasks en RubinOT
   Datos: /data/herramientas/criaturas.json, hunts.json y bounty.json (TibiaWiki, CC BY-SA)
   Acepta ?criatura=Nombre en la URL.
   ========================================================= */
(function () {
    'use strict';

    const ELEMS = ['physical', 'fire', 'ice', 'energy', 'earth', 'death', 'holy', 'drown', 'lifedrain'];
    const BT = ['Beginner', 'Adept', 'Expert', 'Master'];
    const POR_PAGINA = 150;
    const MAX_SUG = 12;
    const VOC_CLAVE = { knight: 'knight', paladin: 'paladin', sorcerer: 'mage', druid: 'mage', monk: 'monk' };
    const NIVELES = [['knight', 'Knight'], ['paladin', 'Paladin'], ['mage', 'Mage'], ['monk', 'Monk']];

    const $ = (id) => document.getElementById(id);
    const el = {
        res: $('resultado'), buscar: $('buscar'), sug: $('sugerencias'), filtroBt: $('filtroBt'),
        btRegla: $('btRegla'), conBosses: $('conBosses'), soloConHunts: $('soloConHunts'), actualizado: $('actualizado')
    };

    const estado = {
        bt: RT.store.get('tasks:bt', 'todas'),
        conBosses: !!RT.store.get('tasks:bosses', false),
        soloConHunts: RT.store.get('tasks:soloConHunts', true) !== false,
        orden: RT.store.get('tasks:orden', 'nombre'),
        sel: null,
        q: '',
        limite: POR_PAGINA,
        activo: -1,
        sugerencias: []
    };
    if (estado.bt !== 'todas' && !BT.includes(estado.bt)) estado.bt = 'todas';
    if (!['nombre', 'exphp', 'exp', 'hunts'].includes(estado.orden)) estado.orden = 'nombre';
    const vocUsuario = VOC_CLAVE[RT.store.get('vocacion', '')] || null;

    let CRIAT = [];
    let BOUNTY = null;
    const POR_CLAVE = new Map();
    const HUNTS_DE = new Map();

    const wikiUrl = (t) => 'https://tibia.fandom.com/wiki/' + String(t).replace(/ /g, '_').split('/').map(encodeURIComponent).join('/');
    const expHp = (c) => (c.hp > 0 && typeof c.exp === 'number' ? c.exp / c.hp : null);

    function guardar() {
        RT.store.set('tasks:bt', estado.bt);
        RT.store.set('tasks:bosses', estado.conBosses);
        RT.store.set('tasks:soloConHunts', estado.soloConHunts);
        RT.store.set('tasks:orden', estado.orden);
    }

    function preparar(cj, hj, bj) {
        CRIAT = cj.criaturas.slice().sort((a, b) => a.n.localeCompare(b.n, 'en'));
        for (const c of CRIAT) {
            c._k = RT.norm(c.n);
            POR_CLAVE.set(c._k, c);
        }
        for (const c of CRIAT) { const k = RT.norm(c.wiki); if (!POR_CLAVE.has(k)) POR_CLAVE.set(k, c); }
        for (const h of hj.hunts.filter(x => !x.madre)) { // sin las secciones separadas de la Guía de Build
            for (const n of (h.criaturas || []).concat(h.bosses || [])) {
                if (!HUNTS_DE.has(n)) HUNTS_DE.set(n, []);
                HUNTS_DE.get(n).push(h);
            }
        }
        BOUNTY = bj;
        document.querySelectorAll('[data-bt-count]').forEach(s => {
            s.textContent = RT.fmt(CRIAT.filter(c => c.bt && c.bt.includes(s.dataset.btCount)).length);
        });
        if (cj.actualizado && el.actualizado) el.actualizado.textContent = cj.actualizado;
    }

    /* ---------- Filtros ---------- */
    function candidatos() {
        return CRIAT.filter(c => (estado.conBosses || !c.boss) && (estado.bt === 'todas' || (c.bt && c.bt.includes(estado.bt))));
    }

    function textoRegla() {
        if (estado.bt === 'todas') {
            el.btRegla.textContent = 'Elige una dificultad para ver solo las criaturas que pueden salir en esa Bounty Task.';
            return;
        }
        const d = BOUNTY && BOUNTY.dificultades ? BOUNTY.dificultades.find(x => x.id === estado.bt) : null;
        el.btRegla.innerHTML = d
            ? `<strong>${RT.esc(d.id)}:</strong> Bestiary ${RT.esc(d.bestiary.join(' o '))}, ocurrencia ${RT.esc(d.ocurrencia.join(', '))}. Pide ${RT.esc(d.tamano_bounty)} kills y da ${RT.fmt(d.bounty_points)} Bounty Points.`
            : '';
    }

    /* ---------- Autocompletar ---------- */
    function sugerir() {
        const q = RT.norm(el.buscar.value);
        if (!q) { cerrarSug(); return; }
        const empieza = [], contiene = [];
        for (const c of candidatos()) {
            if (c._k.startsWith(q)) empieza.push(c);
            else if (c._k.includes(q)) contiene.push(c);
        }
        estado.sugerencias = empieza.concat(contiene).slice(0, MAX_SUG);
        estado.activo = estado.sugerencias.length ? 0 : -1;
        if (!estado.sugerencias.length) {
            el.sug.innerHTML = '<li class="st-sug-vacia" role="presentation">Sin resultados con estos filtros</li>';
        } else {
            el.sug.innerHTML = estado.sugerencias.map((c, i) => `<li role="option" id="sug-${i}" data-i="${i}" aria-selected="${i === estado.activo}" class="${i === estado.activo ? 'activo' : ''}">
                ${RT.sprite(c.n, 'criaturas', { file: c.img })}
                <span class="st-sug-n">${RT.esc(c.n)}</span>
                <small>${c.boss ? 'Boss' : RT.esc((c.bt || []).join(' / ') || c.dif || '')}</small>
            </li>`).join('');
        }
        el.sug.classList.remove('d-none');
        el.buscar.setAttribute('aria-expanded', 'true');
        el.buscar.setAttribute('aria-activedescendant', estado.activo >= 0 ? 'sug-' + estado.activo : '');
    }
    function cerrarSug() {
        el.sug.classList.add('d-none');
        el.buscar.setAttribute('aria-expanded', 'false');
        el.buscar.removeAttribute('aria-activedescendant');
        estado.activo = -1;
    }
    function moverActivo(d) {
        if (!estado.sugerencias.length) return;
        estado.activo = (estado.activo + d + estado.sugerencias.length) % estado.sugerencias.length;
        el.sug.querySelectorAll('[role="option"]').forEach((li, i) => {
            li.classList.toggle('activo', i === estado.activo);
            li.setAttribute('aria-selected', i === estado.activo ? 'true' : 'false');
            if (i === estado.activo) li.scrollIntoView({ block: 'nearest' });
        });
        el.buscar.setAttribute('aria-activedescendant', 'sug-' + estado.activo);
    }

    function seleccionar(c, opts = {}) {
        estado.sel = c;
        if (c) el.buscar.value = c.n;
        cerrarSug();
        const url = c ? location.pathname + '?criatura=' + encodeURIComponent(c.n) : location.pathname;
        history.replaceState(null, '', url);
        render();
        if (c && !opts.inicial && window.innerWidth < 992) el.res.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    /* ---------- Ficha ---------- */
    function modTexto(v) {
        if (v === 0) return 'inmune';
        if (v < 0) return 'lo cura';
        if (v > 100) return '+' + (v - 100) + '%';
        if (v < 100) return '−' + (100 - v) + '%';
        return '';
    }

    function bloqueElementos(c) {
        const mod = c.mod || {};
        const conDato = ELEMS.filter(e => typeof mod[e] === 'number');
        const deb = conDato.filter(e => mod[e] > 100).sort((a, b) => mod[b] - mod[a]);
        const res = conDato.filter(e => mod[e] < 100).sort((a, b) => mod[a] - mod[b]);
        const neu = conDato.filter(e => mod[e] === 100);
        const sin = ELEMS.filter(e => typeof mod[e] !== 'number');
        const fila = (titulo, lista, extra) => `<div class="st-el-fila"><span class="st-lbl">${titulo}</span>
            <span class="st-el-lista">${lista.length ? lista.map(e => RT.elemento(e, extra ? modTexto(mod[e]) : '')).join(' ') : '<span class="st-sin">ninguna</span>'}</span></div>`;
        return fila('Débil a', deb, true)
            + fila('Resiste', res, true)
            + (neu.length ? fila('Neutro (100%)', neu, false) : '')
            + (sin.length ? `<div class="st-el-fila"><span class="st-lbl">Sin dato</span><span class="st-el-lista st-sin">${sin.map(e => RT.esc(RT.ELEMENTO_NOMBRE[e])).join(', ')}</span></div>` : '');
    }

    function nivelesHunt(h) {
        if (!h.lvl) return '<span class="st-sin">sin nivel en la wiki</span>';
        return NIVELES.filter(([k]) => h.lvl[k])
            .map(([k, nom]) => `<span class="st-lv${k === vocUsuario ? ' activo' : ''}">${nom} <strong>${h.aprox ? '≈' : ''}${RT.fmt(h.lvl[k])}</strong></span>`)
            .join('');
    }

    function huntsOrdenadas(c) {
        const lista = (HUNTS_DE.get(c.n) || []).slice();
        const tipos = (h) => (h.criaturas || []).length || 1;
        const minLvl = (h) => (h.lvl ? Math.min(...Object.values(h.lvl)) : 1e9);
        return lista.sort((a, b) => tipos(a) - tipos(b) || minLvl(a) - minLvl(b) || a.n.localeCompare(b.n, 'es'));
    }

    function huntHTML(h, c) {
        const otras = (h.criaturas || []).filter(n => n !== c.n);
        const total = (h.criaturas || []).length;
        const esBoss = (h.bosses || []).includes(c.n);
        const mini = otras.slice(0, 10).map(n => {
            const o = POR_CLAVE.get(RT.norm(n)) || { n };
            return `<button type="button" class="st-mini" data-n="${RT.esc(o.n)}" title="Ver ${RT.esc(o.n)}">${RT.sprite(o.n, 'criaturas', { file: o.img })}<span>${RT.esc(o.n)}</span></button>`;
        }).join('') + (otras.length > 10 ? `<span class="st-sin">+${otras.length - 10} más</span>` : '');
        const tiposTxt = esBoss
            ? '<span class="rt-badge rt-badge-hot">Boss del lugar</span>'
            : `<span class="rt-badge" title="Tipos de criaturas distintas que lista TibiaWiki en esta hunt">${total === 1 ? 'Única criatura' : '1 de ' + total + ' tipos'}</span>`;
        return `<article class="st-hunt">
            <div class="st-hunt-head">
                <h4 class="st-hunt-n">${RT.esc(h.n)}</h4>
                ${tiposTxt}
                ${h.evento ? '<span class="rt-badge" title="TibiaWiki lo marca como contenido de evento o quest">Evento</span>' : ''}
            </div>
            <div class="st-hunt-meta">
                ${h.ciudad ? `<span><i class="bi bi-geo-alt"></i> ${RT.esc(h.ciudad)}</span>` : ''}
                <span class="st-lvls"><span class="st-lbl">Nivel</span> ${nivelesHunt(h)}</span>
            </div>
            ${otras.length ? `<div class="st-otras"><span class="st-lbl">También hay</span> ${mini}</div>` : ''}
            ${h.loc ? `<p class="st-loc">${RT.esc(h.loc)}</p>` : ''}
            <div class="st-links">
                <a class="btn btn-sm btn-rt-outline" href="${wikiUrl(h.wiki)}" target="_blank" rel="noopener"><i class="bi bi-book"></i> Ver en TibiaWiki</a>
                ${h.mapa ? `<a class="btn btn-sm btn-rt-outline" href="https://tibiamaps.io/map#${encodeURI(h.mapa)}" target="_blank" rel="noopener"><i class="bi bi-map"></i> Ver en mapa</a>` : ''}
                <a class="btn btn-sm btn-rt-outline" href="/herramientas/guia-de-build?hunt=${encodeURIComponent(h.id)}"><i class="bi bi-diagram-3"></i> Armar build</a>
            </div>
        </article>`;
    }

    function fichaHTML(c) {
        const r = expHp(c);
        const hunts = huntsOrdenadas(c);
        const badges = [
            c.boss ? '<span class="rt-badge rt-badge-hot">Boss</span>' : '',
            c.clase ? `<span class="rt-badge" title="Clase del Bestiary">${RT.esc(c.clase)}</span>` : '',
            c.dif ? `<span class="rt-badge" title="Dificultad del Bestiary">${RT.esc(c.dif)}</span>` : '',
            c.ocur ? `<span class="rt-badge" title="Ocurrencia en el Bestiary">${RT.esc(c.ocur)}</span>` : ''
        ].join('');
        const bt = c.bt && c.bt.length
            ? c.bt.map(b => `<span class="rt-badge rt-badge-new">${RT.esc(b)}</span>`).join(' ')
            : '<span class="st-sin">No sale en Bounty Tasks</span>';
        const stat = (lbl, val) => `<div class="col-6 col-sm-3"><div class="rt-stat"><div class="rt-stat-label">${lbl}</div><div class="rt-stat-value rt-num">${val}</div></div></div>`;
        return `<div class="st-ficha">
            <button type="button" class="btn btn-sm btn-rt-outline mb-3" data-accion="volver"><i class="bi bi-arrow-left"></i> Volver a la lista</button>
            <div class="st-ficha-head">
                ${RT.sprite(c.n, 'criaturas', { file: c.img, lg: true })}
                <div class="st-ficha-txt">
                    <h2 class="st-nombre">${RT.esc(c.n)}</h2>
                    <div class="rt-gap">${badges}</div>
                </div>
            </div>
            <div class="row g-2 mt-2">
                ${stat('HP', c.hp != null ? RT.fmt(c.hp) : 'sin dato')}
                ${stat('Exp', c.exp != null ? RT.fmt(c.exp) : 'sin dato')}
                ${stat('Exp / HP', r !== null ? RT.fmt(r, 2) : 'sin dato')}
                ${stat('Hunts', RT.fmt(hunts.length))}
            </div>
            <div class="st-bloque"><span class="st-lbl">Bounty Task</span> ${bt}</div>
            <div class="st-bloque">${bloqueElementos(c)}</div>
            ${c.ataca && c.ataca.length ? `<div class="st-bloque st-el-fila"><span class="st-lbl">Te pega con</span><span class="st-el-lista">${c.ataca.map(e => RT.elemento(e)).join(' ')}</span></div>` : ''}
            ${c.loc ? `<div class="st-bloque"><span class="st-lbl">Ubicación (TibiaWiki)</span> ${RT.esc(c.loc)}</div>` : ''}
            <div class="st-links mt-2">
                <a class="btn btn-sm btn-rt-outline" href="${wikiUrl(c.wiki)}" target="_blank" rel="noopener"><i class="bi bi-book"></i> Ver ${RT.esc(c.n)} en TibiaWiki</a>
            </div>
        </div>
        <div class="rt-divider"></div>
        <h3 class="rt-panel-title"><i class="bi bi-geo-alt"></i> Hunts donde aparece <span class="rt-panel-aside">${RT.fmt(hunts.length)}</span></h3>
        ${hunts.length
            ? '<p class="rt-note">Primero las hunts con menos tipos de criaturas: ahí una parte mayor del respawn cuenta para tu task.</p>' + hunts.map(h => huntHTML(h, c)).join('')
            : '<div class="rt-empty"><i class="bi bi-map"></i>TibiaWiki no lista esta criatura en ningún Hunting Place. Revisa la ubicación de la ficha o su página en TibiaWiki.</div>'}`;
    }

    /* ---------- Lista (sin criatura elegida) ---------- */
    function listaHTML() {
        const q = RT.norm(estado.q);
        let lista = candidatos().filter(c => (!q || c._k.includes(q)) && (!estado.soloConHunts || HUNTS_DE.has(c.n)));
        const nH = (c) => (HUNTS_DE.get(c.n) || []).length;
        if (estado.orden === 'exphp') lista.sort((a, b) => (expHp(b) ?? -1) - (expHp(a) ?? -1));
        else if (estado.orden === 'exp') lista.sort((a, b) => (b.exp ?? -1) - (a.exp ?? -1));
        else if (estado.orden === 'hunts') lista.sort((a, b) => nH(b) - nH(a) || a.n.localeCompare(b.n, 'en'));
        const titulo = estado.bt === 'todas' ? 'Criaturas' : 'Criaturas para ' + estado.bt;
        let html = `<h2 class="rt-panel-title"><i class="bi bi-list-ul"></i> ${RT.esc(titulo)} <span class="rt-panel-aside">${RT.fmt(lista.length)}</span></h2>
            <div class="d-flex flex-wrap gap-2 align-items-center mb-2">
                <label class="rt-label mb-0" for="orden">Ordenar por</label>
                <select class="form-select form-select-sm st-orden" id="orden">
                    <option value="nombre"${estado.orden === 'nombre' ? ' selected' : ''}>Nombre</option>
                    <option value="exphp"${estado.orden === 'exphp' ? ' selected' : ''}>Exp / HP</option>
                    <option value="exp"${estado.orden === 'exp' ? ' selected' : ''}>Exp</option>
                    <option value="hunts"${estado.orden === 'hunts' ? ' selected' : ''}>Cantidad de hunts</option>
                </select>
            </div>`;
        if (!lista.length) return html + '<div class="rt-empty"><i class="bi bi-search"></i>No hay criaturas con estos filtros.</div>';
        html += `<div class="rt-table-wrap"><table class="rt-table st-tabla">
            <thead><tr><th scope="col">Criatura</th><th scope="col" class="rt-right">HP</th><th scope="col" class="rt-right">Exp</th>
            <th scope="col" class="rt-right">Exp/HP</th><th scope="col" class="d-none d-sm-table-cell">Bestiary</th>
            <th scope="col" class="d-none d-md-table-cell">Bounty</th><th scope="col" class="rt-right">Hunts</th></tr></thead><tbody>`;
        html += lista.slice(0, estado.limite).map(c => {
            const r = expHp(c);
            return `<tr>
                <td><button type="button" class="st-fila" data-n="${RT.esc(c.n)}">${RT.sprite(c.n, 'criaturas', { file: c.img })}<span>${RT.esc(c.n)}</span>${c.boss ? ' <span class="rt-badge rt-badge-hot">Boss</span>' : ''}</button></td>
                <td class="rt-right rt-num">${c.hp != null ? RT.fmt(c.hp) : '–'}</td>
                <td class="rt-right rt-num">${c.exp != null ? RT.fmt(c.exp) : '–'}</td>
                <td class="rt-right rt-num">${r !== null ? RT.fmt(r, 2) : '–'}</td>
                <td class="d-none d-sm-table-cell">${RT.esc(c.dif || '–')}</td>
                <td class="d-none d-md-table-cell small">${RT.esc((c.bt || []).join(', ') || '–')}</td>
                <td class="rt-right rt-num">${RT.fmt(nH(c))}</td>
            </tr>`;
        }).join('');
        html += '</tbody></table></div>';
        if (lista.length > estado.limite) {
            html += `<div class="text-center mt-3"><button type="button" class="btn btn-rt-outline" data-accion="mas">Mostrar más (${RT.fmt(lista.length - estado.limite)} restantes)</button></div>`;
        }
        return html;
    }

    function render() {
        textoRegla();
        el.res.innerHTML = estado.sel ? fichaHTML(estado.sel) : listaHTML();
    }

    function buscarCriatura(nombre) {
        return POR_CLAVE.get(RT.norm(nombre)) || null;
    }

    /* ---------- Eventos ---------- */
    function iniciar() {
        const grupo = RT.optionGroup(el.filtroBt, {
            onChange: (v) => { estado.bt = v || 'todas'; estado.limite = POR_PAGINA; guardar(); if (!estado.sel) render(); else textoRegla(); if (RT.norm(el.buscar.value) && document.activeElement === el.buscar) sugerir(); }
        });
        grupo.set(estado.bt);
        el.conBosses.checked = estado.conBosses;
        el.conBosses.addEventListener('change', () => { estado.conBosses = el.conBosses.checked; estado.limite = POR_PAGINA; guardar(); if (!estado.sel) render(); });
        el.soloConHunts.checked = estado.soloConHunts;
        el.soloConHunts.addEventListener('change', () => { estado.soloConHunts = el.soloConHunts.checked; estado.limite = POR_PAGINA; guardar(); if (!estado.sel) render(); });

        const filtrarLista = RT.debounce(() => { if (!estado.sel) { estado.limite = POR_PAGINA; render(); } }, 200);
        el.buscar.addEventListener('input', () => {
            estado.q = el.buscar.value;
            if (estado.sel && RT.norm(el.buscar.value) !== estado.sel._k) { estado.sel = null; history.replaceState(null, '', location.pathname); render(); }
            sugerir();
            filtrarLista();
        });
        el.buscar.addEventListener('keydown', (e) => {
            const abierto = !el.sug.classList.contains('d-none');
            if (e.key === 'ArrowDown') { e.preventDefault(); if (!abierto) sugerir(); else moverActivo(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); moverActivo(-1); }
            else if (e.key === 'Enter') {
                e.preventDefault();
                const c = estado.sugerencias[estado.activo] || buscarCriatura(el.buscar.value);
                if (abierto && c) seleccionar(c);
                else if (c) seleccionar(c);
            } else if (e.key === 'Escape') { cerrarSug(); }
        });
        el.buscar.addEventListener('focus', () => { if (el.buscar.value && !estado.sel) sugerir(); });
        el.buscar.addEventListener('blur', () => setTimeout(cerrarSug, 150));
        el.sug.addEventListener('mousedown', (e) => {
            const li = e.target.closest('[data-i]');
            if (!li) return;
            e.preventDefault();
            seleccionar(estado.sugerencias[Number(li.dataset.i)]);
        });

        el.res.addEventListener('click', (e) => {
            const fila = e.target.closest('[data-n]');
            if (fila) { const c = buscarCriatura(fila.dataset.n); if (c) seleccionar(c); return; }
            const b = e.target.closest('[data-accion]');
            if (!b) return;
            if (b.dataset.accion === 'mas') { estado.limite += POR_PAGINA; render(); }
            if (b.dataset.accion === 'volver') { el.buscar.value = ''; estado.q = ''; seleccionar(null); el.buscar.focus(); }
        });
        el.res.addEventListener('change', (e) => {
            if (e.target.id === 'orden') { estado.orden = e.target.value; estado.limite = POR_PAGINA; guardar(); render(); }
        });
    }

    iniciar();
    Promise.all([RT.data('criaturas'), RT.data('hunts'), RT.data('bounty').catch(() => null)])
        .then(([cj, hj, bj]) => {
            preparar(cj, hj, bj);
            const pedida = new URLSearchParams(location.search).get('criatura');
            if (pedida) {
                const c = buscarCriatura(pedida);
                if (c) { seleccionar(c, { inicial: true }); return; }
                render();
                el.res.insertAdjacentHTML('afterbegin', `<div class="alert alert-warning py-2 small">No encontramos la criatura “${RT.esc(pedida)}”. Búscala en la lista.</div>`);
                return;
            }
            render();
        })
        .catch((err) => { console.error(err); RT.error(el.res, 'No pudimos cargar las criaturas. Recarga la página.'); });
})();
