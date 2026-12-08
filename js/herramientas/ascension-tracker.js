/* =========================================================
   Ascension Tracker para RubinOT
   Datos: /data/herramientas/ascension.json (wiki oficial de RubinOT),
          loot.json y criaturas.json (TibiaWiki, CC BY-SA)
   La lista del usuario se guarda en RT.store('ascension:lista').
   ========================================================= */
(function () {
    'use strict';

    /* ---------- Lógica pura ---------- */

    const RAREZAS = ['always', 'common', 'uncommon', 'semi-rare', 'rare', 'very rare'];
    const RAREZA_ES = {
        'always': 'siempre', 'common': 'común', 'uncommon': 'poco común',
        'semi-rare': 'semi-raro', 'rare': 'raro', 'very rare': 'muy raro'
    };
    const rangoRareza = (r) => { const i = RAREZAS.indexOf(String(r || '').toLowerCase()); return i < 0 ? RAREZAS.length : i; };
    const normTxt = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

    /** loot.json → Map(item → [{c: criatura, r: rareza|null}]) */
    function indiceInverso(loot) {
        const m = new Map();
        for (const [criatura, items] of Object.entries(loot || {})) {
            for (const e of items) {
                const it = e[0];
                if (!it) continue;
                if (!m.has(it)) m.set(it, []);
                const arr = m.get(it);
                if (!arr.some(x => x.c === criatura)) arr.push({ c: criatura, r: e[1] || null });
            }
        }
        return m;
    }

    /** Criaturas que dropean el item: primero las normales y al final los bosses; en cada grupo,
        por rareza (más fácil primero) y luego por exp. */
    function quienDropea(item, idx, criaturas) {
        const arr = idx.get(item) || [];
        const esBoss = (x) => (x.cr && x.cr.boss ? 1 : 0);
        return arr.map(x => ({ ...x, cr: criaturas.get(x.c) || null }))
            .sort((a, b) => esBoss(a) - esBoss(b)
                || rangoRareza(a.r) - rangoRareza(b.r)
                || ((b.cr && b.cr.exp) || 0) - ((a.cr && a.cr.exp) || 0)
                || a.c.localeCompare(b.c));
    }

    /** Nombre canónico de un item escrito por el usuario (acepta plurales simples). */
    function resolverItem(nombre, porNorm) {
        const n = normTxt(nombre).replace(/^(a|an)\s+/, '');
        if (!n) return null;
        if (porNorm.has(n)) return porNorm.get(n);
        const vars = [];
        if (n.endsWith('ies')) vars.push(n.slice(0, -3) + 'y');
        if (n.endsWith('es')) vars.push(n.slice(0, -2));
        if (n.endsWith('s')) vars.push(n.slice(0, -1));
        for (const v of vars) if (porNorm.has(v)) return porNorm.get(v);
        return null;
    }

    const numero = (s) => {
        const v = (typeof RT !== 'undefined' && RT.parseNum) ? RT.parseNum(s) : Number(String(s).replace(/[.,]/g, ''));
        return isFinite(v) && v >= 0 ? Math.round(v) : NaN;
    };
    const NUM = '(\\d[\\d.,]*\\s*k{0,3})';

    /**
     * Lee una lista en texto. Formatos por línea:
     *   "Demon Horn: 150/1000" · "150/1000 Demon Horn" · "1000 Demon Horn" · "1000x Demon Horn" · "Demon Horn x1000"
     *   Un "[ok]" o "✓" al final marca el item como completo. "#" = comentario.
     * → { items: [{n, tengo, necesito, ok, manual}], errores: [línea] }
     */
    function importar(txt, porNorm) {
        const items = [], errores = [];
        const res = [
            [new RegExp('^(.+?)\\s*[:=\\-–]\\s*' + NUM + '\\s*/\\s*' + NUM + '$', 'i'), (m) => ({ n: m[1], tengo: m[2], necesito: m[3] })],
            [new RegExp('^' + NUM + '\\s*/\\s*' + NUM + '\\s*x?\\s+(.+)$', 'i'), (m) => ({ n: m[3], tengo: m[1], necesito: m[2] })],
            [new RegExp('^' + NUM + '\\s*x?\\s+(.+)$', 'i'), (m) => ({ n: m[2], tengo: '0', necesito: m[1] })],
            [new RegExp('^(.+?)\\s*(?:[x×:]\\s*|\\s)' + NUM + '$', 'i'), (m) => ({ n: m[1], tengo: '0', necesito: m[2] })]
        ];
        for (const bruta of String(txt || '').split(/\r?\n/)) {
            let l = bruta.trim().replace(/^[-*•]\s*/, '');
            if (!l || l.startsWith('#')) continue;
            let ok = false;
            const mOk = /\s*(\[ok\]|✓|✔)\s*$/i.exec(l);
            if (mOk) { ok = true; l = l.slice(0, mOk.index).trim(); }
            let d = null;
            for (const [re, fn] of res) { const m = re.exec(l); if (m) { d = fn(m); break; } }
            if (!d) { errores.push(bruta.trim()); continue; }
            const tengo = numero(d.tengo), necesito = numero(d.necesito);
            const nombre = d.n.replace(/\s+/g, ' ').trim().replace(/[:\-–]$/, '').trim();
            if (!nombre || !(necesito > 0) || isNaN(tengo)) { errores.push(bruta.trim()); continue; }
            const canon = resolverItem(nombre, porNorm);
            const n = canon || nombre;
            const ya = items.find(x => x.n.toLowerCase() === n.toLowerCase());
            if (ya) { ya.necesito += necesito; ya.tengo += tengo; ya.ok = ya.ok || ok; }
            else items.push({ n, tengo, necesito, ok, manual: !canon });
        }
        return { items, errores };
    }

    /** Lista → texto (formato que importar() entiende). */
    function exportar(lista, encabezado) {
        const lineas = encabezado ? ['# ' + encabezado] : [];
        for (const x of lista) lineas.push(`${x.n}: ${x.tengo}/${x.necesito}${x.ok ? ' [ok]' : ''}`);
        return lineas.join('\n');
    }

    /** Une dos listas: los items importados reemplazan las cantidades de los existentes. */
    function unir(lista, nuevos) {
        const out = lista.map(x => ({ ...x }));
        for (const it of nuevos) {
            const ya = out.find(x => x.n.toLowerCase() === it.n.toLowerCase());
            if (ya) { ya.tengo = it.tengo; ya.necesito = it.necesito; ya.ok = it.ok; }
            else out.push({ n: it.n, tengo: it.tengo, necesito: it.necesito, ok: it.ok });
        }
        return out;
    }

    if (typeof window !== 'undefined') window.RTAscension = { indiceInverso, quienDropea, resolverItem, importar, exportar, unir, rangoRareza, RAREZAS };
    if (typeof document === 'undefined' || !document.getElementById('formAgregar')) return;

    /* ---------- Página ---------- */
    const $ = (id) => document.getElementById(id);
    const el = {
        pestanas: $('pestanas'), form: $('formAgregar'), item: $('item'), sug: $('sugItems'), necesito: $('necesito'), tengo: $('tengo'),
        lista: $('lista'), resumen: $('resumenLista'), total: $('progresoTotal'), totalItems: $('totalItems'), ocultarOk: $('ocultarOk'),
        texto: $('texto'), exportar: $('btnExportar'), importar: $('btnImportar'), reemplazar: $('btnReemplazar'), panelTexto: $('panelTexto'),
        detalle: $('detalle'), oficial: $('oficial'), actualizado: $('actualizado')
    };
    const MAX_SUG = 8, POR_PAGINA = 60;

    const limpiar = (arr) => (Array.isArray(arr) ? arr : []).filter(x => x && x.n).map(x => ({
        n: String(x.n).slice(0, 80), tengo: Math.max(0, Math.round(Number(x.tengo) || 0)),
        necesito: Math.max(1, Math.round(Number(x.necesito) || 1)), ok: !!x.ok
    }));
    const estado = {
        lista: limpiar(RT.store.get('ascension:lista', [])),
        ocultarOk: !!RT.store.get('ascension:ocultarOk', false),
        pestana: RT.store.get('ascension:pestana', 'lista'),
        editando: null,
        seleccionado: null,
        limiteDetalle: POR_PAGINA
    };
    if (!['lista', 'oficial'].includes(estado.pestana)) estado.pestana = 'lista';

    let IDX = new Map(), CRIAT = new Map(), ITEMS = [], POR_NORM = new Map(), ASC = null;
    let sugeridas = [], sugActiva = -1;

    const guardar = () => {
        RT.store.set('ascension:lista', estado.lista);
        RT.store.set('ascension:ocultarOk', estado.ocultarOk);
        RT.store.set('ascension:pestana', estado.pestana);
    };
    const completo = (x) => x.ok;
    const pct = (x) => Math.min(100, x.necesito > 0 ? x.tengo / x.necesito * 100 : 0);
    const spotsUrl = (n) => '/herramientas/spots-para-tasks?criatura=' + encodeURIComponent(n);

    /* ----- Pestañas ----- */
    function cambiarPestana(p) {
        estado.pestana = p;
        document.querySelectorAll('[data-pestana]').forEach(d => d.classList.toggle('d-none', d.dataset.pestana !== p));
        el.pestanas.querySelectorAll('[data-value]').forEach(b => b.setAttribute('aria-selected', b.dataset.value === p ? 'true' : 'false'));
        guardar();
    }

    /* ----- Autocompletar ----- */
    function buscarItems(q) {
        q = normTxt(q);
        if (q.length < 2) return [];
        const empieza = [], contiene = [];
        for (const it of ITEMS) {
            if (it._n.startsWith(q)) empieza.push(it); else if (it._n.includes(q)) contiene.push(it);
            if (empieza.length >= MAX_SUG) break;
        }
        return empieza.concat(contiene).slice(0, MAX_SUG);
    }
    function pintarSug() {
        if (!sugeridas.length) { el.sug.classList.add('d-none'); el.item.setAttribute('aria-expanded', 'false'); return; }
        el.sug.innerHTML = sugeridas.map((it, i) => `<li role="option" class="${i === sugActiva ? 'active' : ''}" aria-selected="${i === sugActiva}" data-n="${RT.esc(it.n)}">
            ${RT.sprite(it.n, 'items')}<span class="at-sug-n">${RT.esc(it.n)}</span><small>${it.cuantas} ${it.cuantas === 1 ? 'monstruo' : 'monstruos'}</small></li>`).join('');
        el.sug.classList.remove('d-none');
        el.item.setAttribute('aria-expanded', 'true');
    }
    function elegirSug(n) {
        el.item.value = n;
        sugeridas = []; sugActiva = -1; pintarSug();
        el.necesito.focus();
    }

    /* ----- Lista ----- */
    function agregar(nombre, necesito, tengo) {
        const canon = resolverItem(nombre, POR_NORM) || nombre.replace(/\s+/g, ' ').trim();
        if (!canon) return;
        const ya = estado.lista.find(x => x.n.toLowerCase() === canon.toLowerCase());
        if (ya) {
            ya.necesito = necesito;
            if (tengo !== null && tengo >= 0) ya.tengo = tengo;
            ya.ok = ya.tengo >= ya.necesito;
            RT.toast(canon + ': cantidades actualizadas');
        } else {
            estado.lista.push({ n: canon, tengo: Math.max(0, tengo || 0), necesito, ok: (tengo || 0) >= necesito });
            RT.toast(canon + ' agregado' + (IDX.has(canon) ? '' : ' (item manual)'));
        }
        estado.seleccionado = canon;
        guardar(); pintarLista(); pintarDetalle();
    }

    function pintarLista() {
        const n = estado.lista.length;
        const ok = estado.lista.filter(completo).length;
        el.totalItems.textContent = ITEMS.length ? RT.fmt(ITEMS.length) + ' items en la base' : '';
        el.resumen.textContent = n ? `${ok} de ${n} completos` : '';
        if (!n) {
            el.total.innerHTML = '';
            el.lista.innerHTML = `<div class="rt-empty"><i class="bi bi-inbox"></i>Tu lista está vacía. Agrega los items que te pide tu próximo Perk.
                <div class="mt-2"><button type="button" class="btn btn-sm btn-rt-outline" data-accion="verOficial">¿Cómo sé qué items pide?</button></div></div>`;
            return;
        }
        const sumaPct = estado.lista.reduce((s, x) => s + (completo(x) ? 100 : pct(x)), 0) / n;
        el.total.innerHTML = `<div class="d-flex justify-content-between small mb-1"><span>Avance total</span><strong class="text-warning">${RT.pct(sumaPct, 0)}</strong></div>
            <div class="progress at-barra" role="progressbar" aria-label="Avance total" aria-valuenow="${Math.round(sumaPct)}" aria-valuemin="0" aria-valuemax="100"><div class="progress-bar" style="width:${sumaPct.toFixed(1)}%"></div></div>`;
        const visibles = estado.lista.map((x, i) => ({ x, i })).filter(({ x }) => !(estado.ocultarOk && completo(x)));
        if (!visibles.length) {
            el.lista.innerHTML = '<div class="rt-empty py-3"><i class="bi bi-check2-all"></i>¡Todo completo! Desmarca "Ocultar los completos" para verlos.</div>';
            return;
        }
        el.lista.innerHTML = '<ul class="at-filas">' + visibles.map(({ x, i }) => {
            const p = completo(x) ? 100 : pct(x);
            const sel = estado.seleccionado === x.n ? ' at-sel' : '';
            const manual = !IDX.has(x.n);
            const edit = estado.editando === i;
            return `<li class="at-fila${completo(x) ? ' at-ok' : ''}${sel}">
                <div class="at-fila-top">
                    <div class="form-check m-0"><input class="form-check-input" type="checkbox" data-ok="${i}" id="ok-${i}" ${completo(x) ? 'checked' : ''} aria-label="Marcar ${RT.esc(x.n)} como completo"></div>
                    <button type="button" class="at-item" data-ver="${i}" title="Ver quién lo dropea">${RT.sprite(x.n, 'items')}<span>${RT.esc(x.n)}</span>${manual ? ' <span class="rt-badge" title="No está en las listas de loot de TibiaWiki">manual</span>' : ''}</button>
                    <span class="at-cant rt-num">${RT.fmt(x.tengo)} / ${RT.fmt(x.necesito)}</span>
                </div>
                <div class="progress at-barra" role="progressbar" aria-label="Avance de ${RT.esc(x.n)}" aria-valuenow="${Math.round(p)}" aria-valuemin="0" aria-valuemax="100"><div class="progress-bar" style="width:${p.toFixed(1)}%"></div></div>
                ${edit ? `<div class="at-editar">
                    <label class="visually-hidden" for="ed-t-${i}">Tengo</label><input type="text" class="form-control form-control-sm" id="ed-t-${i}" value="${x.tengo}" inputmode="numeric">
                    <span>/</span>
                    <label class="visually-hidden" for="ed-n-${i}">Necesito</label><input type="text" class="form-control form-control-sm" id="ed-n-${i}" value="${x.necesito}" inputmode="numeric">
                    <button type="button" class="btn btn-sm btn-rt" data-guardar="${i}">Guardar</button>
                    <button type="button" class="btn btn-sm btn-rt-outline" data-cancelar="${i}">Cancelar</button>
                </div>` : `<div class="at-acciones">
                    <button type="button" class="btn btn-sm btn-rt-outline" data-sumar="${i}" data-cant="1">+1</button>
                    <button type="button" class="btn btn-sm btn-rt-outline" data-sumar="${i}" data-cant="10">+10</button>
                    <button type="button" class="btn btn-sm btn-rt-outline" data-editar="${i}"><i class="bi bi-pencil"></i> Editar</button>
                    <button type="button" class="btn btn-sm btn-link text-danger ms-auto" data-borrar="${i}" aria-label="Borrar ${RT.esc(x.n)}"><i class="bi bi-trash"></i></button>
                </div>`}
            </li>`;
        }).join('') + '</ul>';
    }

    /* ----- Detalle: quién dropea ----- */
    function pintarDetalle() {
        const item = estado.seleccionado;
        const titulo = '<h2 class="rt-panel-title" id="tituloDetalle"><i class="bi bi-bug"></i> Quién lo dropea</h2>';
        if (!item) {
            el.detalle.innerHTML = titulo + '<div class="rt-empty"><i class="bi bi-hand-index"></i>Haz clic en un item de tu lista para ver qué monstruos lo dropean.</div>';
            return;
        }
        const drops = quienDropea(item, IDX, CRIAT);
        let html = titulo + `<div class="at-det-head">${RT.sprite(item, 'items', { lg: true })}<div><h3 class="h5 m-0">${RT.esc(item)}</h3>
            <a class="rt-note" href="https://tibia.fandom.com/wiki/${encodeURIComponent(item.replace(/ /g, '_'))}" target="_blank" rel="noopener">Ver en TibiaWiki</a></div></div>`;
        if (!drops.length) {
            html += '<div class="rt-empty py-3"><i class="bi bi-question-circle"></i>Ningún monstruo de TibiaWiki lo tiene en su loot. Puede salir de quests, NPCs, eventos o del Market.</div>';
            el.detalle.innerHTML = html;
            return;
        }
        html += `<p class="rt-note mb-2">${drops.length} ${drops.length === 1 ? 'monstruo' : 'monstruos'} · ordenados por rareza y luego por exp (los bosses van al final).</p><ul class="at-drops rt-scroll">`;
        html += drops.slice(0, estado.limiteDetalle).map((d, k, arr) => {
            const c = d.cr || { n: d.c };
            const sep = c.boss && (k === 0 || !(arr[k - 1].cr && arr[k - 1].cr.boss)) ? '<li class="at-sep">Bosses</li>' : '';
            const rz = d.r ? `<span class="at-rz at-rz-${RT.slug(d.r)}" title="Rareza en TibiaWiki: ${RT.esc(d.r)}">${RT.esc(RAREZA_ES[d.r] || d.r)}</span>` : '<span class="at-rz" title="TibiaWiki no indica la rareza">sin rareza</span>';
            return `${sep}<li>
                ${RT.sprite(c.n, 'criaturas', { file: c.img })}
                <div class="at-drop-txt">
                    <strong>${RT.esc(c.n)}</strong>${c.boss ? ' <span class="rt-badge rt-badge-hot">Boss</span>' : ''}
                    <small>${c.hp ? RT.fmt(c.hp) + ' HP' : 'HP sin dato'} · ${c.exp ? RT.fmt(c.exp) + ' exp' : 'exp sin dato'}</small>
                </div>
                ${rz}
                ${c.boss ? '' : `<a class="btn btn-sm btn-rt-outline" href="${spotsUrl(c.n)}" title="Ver spots de ${RT.esc(c.n)}">Ver spots</a>`}
            </li>`;
        }).join('') + '</ul>';
        if (drops.length > estado.limiteDetalle) html += `<div class="text-center mt-2"><button type="button" class="btn btn-sm btn-rt-outline" data-mas="1">Mostrar más (${drops.length - estado.limiteDetalle})</button></div>`;
        el.detalle.innerHTML = html;
    }

    /* ----- Pestaña oficial ----- */
    function pintarOficial() {
        const a = ASC;
        if (!a) return;
        const roman = ['I', 'II', 'III', 'IV', 'V'];
        let html = `<h2 class="rt-panel-title"><i class="bi bi-stars"></i> Ascension de RubinOT <span class="rt-panel-aside">${RT.esc(a.season || 'Season sin dato')} · revisado ${RT.esc(a.actualizado)}</span></h2>`;
        if (a.perksPublicados && a.perks && a.perks.length) {
            html += a.perks.map((p, k) => `<div class="at-perk">
                <div class="d-flex flex-wrap align-items-center gap-2 mb-2"><strong class="text-warning">${RT.esc(p.n || 'Perk ' + roman[k])}</strong>
                <button type="button" class="btn btn-sm btn-rt ms-auto" data-cargar-perk="${k}"><i class="bi bi-download"></i> Cargar al tracker</button></div>
                <ul class="at-perk-items">${(p.items || []).map(it => `<li>${RT.sprite(it.n, 'items')} ${RT.esc(it.n)} <span class="rt-num">× ${RT.fmt(it.q)}</span></li>`).join('')}</ul>
            </div>`).join('');
        } else {
            html += `<div class="at-aviso mb-3"><i class="bi bi-info-circle"></i> <div><strong>Sin lista oficial de items por Perk.</strong> ${RT.esc(a.nota || '')}</div></div>
            <h3 class="rt-label">Cómo usar el tracker con tu Ascension</h3>
            <ol class="at-pasos">
                <li>En el juego abre la ventana de Ascension y entra al Perk que vas a subir.</li>
                <li>Para cada requisito de item mira cuánto falta (<em>Still needed</em>) y agrégalo en <strong>Mi lista</strong> con esa cantidad.</li>
                <li>Si son varios, escríbelos de una en <strong>Exportar / importar como texto</strong>, uno por línea (ej. <span class="rt-kbd">1000 Demon Horn</span>) y aprieta "Importar".</li>
                <li>Haz clic en cada item para ver qué monstruos lo dropean y elige tu hunt. Ve sumando con +1 / +10 a medida que juntas.</li>
                <li>Los items se descuentan de tu <strong>Ascension Stash</strong> (se abre en cualquier Locker): guárdalos ahí solo cuando estés seguro de usarlos.</li>
            </ol>
            <div class="rt-gap mb-3"><button type="button" class="btn btn-rt" data-accion="irLista"><i class="bi bi-list-check"></i> Ir a mi lista</button></div>`;
        }
        html += `<div class="row g-3 mt-1">
            <div class="col-md-6">
                <h3 class="rt-label">Los 6 slots</h3>
                <div class="rt-table-wrap"><table class="rt-table"><thead><tr><th>Slots</th><th>Categoría</th></tr></thead><tbody>
                ${(a.slots || []).map(s => `<tr><td class="rt-num">${s.slots.join(', ')}</td><td>${RT.esc(s.cat)}</td></tr>`).join('')}
                </tbody></table></div>
                <p class="rt-note mt-1">Cada slot sube del Perk I al V, en orden, y los bonos se acumulan.</p>
                <h3 class="rt-label mt-3">General Bonus posibles</h3>
                <ul class="at-lista-def">${(a.general || []).map(g => `<li><strong>${RT.esc(g.n)}</strong> — ${RT.esc(g.es || g.pt)}</li>`).join('')}</ul>
            </div>
            <div class="col-md-6">
                <h3 class="rt-label">Race Damage: razas posibles</h3>
                <div class="rt-chips mb-3">${(a.razas || []).map(r => `<span class="rt-badge">${RT.esc(r)}</span>`).join('')}</div>
                <h3 class="rt-label">Elemental Damage / Defense: elementos</h3>
                <div class="rt-gap mb-3">${(a.elementos || []).map(e => RT.elemento(String(e).toLowerCase())).join('')}</div>
                <h3 class="rt-label">Recompensas de la Season (Guild Ascension)</h3>
                <ol class="at-recompensas">${(a.recompensas || []).map(r => `<li>${RT.sprite(r.item, 'items')} ${RT.esc(r.item)}</li>`).join('')}</ol>
                <p class="rt-note">Se liberan en ese orden cada vez que la guild completa el Perk V de un bono.</p>
            </div>
        </div>
        <h3 class="rt-label mt-2">Reglas que conviene saber</h3>
        <ul class="at-lista-def">${(a.reglas || []).map(r => `<li>${RT.esc(r.es)}</li>`).join('')}</ul>
        <p class="rt-note mb-0">Fuente: <a href="${RT.esc(a.fuente)}" target="_blank" rel="noopener">wiki oficial de RubinOT (Ascension)</a>.</p>`;
        el.oficial.innerHTML = html;
    }

    /* ----- Eventos ----- */
    function iniciar() {
        const grupo = RT.optionGroup(el.pestanas, { onChange: (v) => { if (v) cambiarPestana(v); } });
        grupo.set(estado.pestana);
        cambiarPestana(estado.pestana);
        const irA = (p) => { grupo.set(p); cambiarPestana(p); window.scrollTo({ top: 0, behavior: 'smooth' }); };

        el.ocultarOk.checked = estado.ocultarOk;
        el.ocultarOk.addEventListener('change', () => { estado.ocultarOk = el.ocultarOk.checked; guardar(); pintarLista(); });

        el.item.addEventListener('input', RT.debounce(() => { sugeridas = buscarItems(el.item.value); sugActiva = sugeridas.length ? 0 : -1; pintarSug(); }, 120));
        el.item.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown' && sugeridas.length) { e.preventDefault(); sugActiva = (sugActiva + 1) % sugeridas.length; pintarSug(); }
            else if (e.key === 'ArrowUp' && sugeridas.length) { e.preventDefault(); sugActiva = (sugActiva - 1 + sugeridas.length) % sugeridas.length; pintarSug(); }
            else if (e.key === 'Enter' && sugeridas.length && sugActiva >= 0) { e.preventDefault(); elegirSug(sugeridas[sugActiva].n); }
            else if (e.key === 'Escape') { sugeridas = []; pintarSug(); }
        });
        el.sug.addEventListener('mousedown', (e) => { const li = e.target.closest('[data-n]'); if (li) { e.preventDefault(); elegirSug(li.dataset.n); } });
        el.item.addEventListener('blur', () => setTimeout(() => { el.sug.classList.add('d-none'); el.item.setAttribute('aria-expanded', 'false'); }, 150));

        el.form.addEventListener('submit', (e) => {
            e.preventDefault();
            const nombre = el.item.value.trim();
            const necesito = numero(el.necesito.value);
            const tengo = el.tengo.value.trim() ? numero(el.tengo.value) : null;
            if (!nombre) { RT.toast('Escribe un item'); el.item.focus(); return; }
            if (!(necesito > 0)) { RT.toast('¿Cuántos necesitas?'); el.necesito.focus(); return; }
            agregar(nombre, necesito, tengo === null || isNaN(tengo) ? null : tengo);
            el.item.value = ''; el.necesito.value = ''; el.tengo.value = '';
            el.item.focus();
        });

        el.lista.addEventListener('click', (e) => {
            const t = e.target.closest('button, input');
            if (!t) return;
            const d = t.dataset;
            if (d.accion === 'verOficial') { irA('oficial'); return; }
            if (d.ver !== undefined) { estado.seleccionado = estado.lista[+d.ver].n; estado.limiteDetalle = POR_PAGINA; pintarLista(); pintarDetalle();
                if (window.innerWidth < 992) el.detalle.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
            if (d.sumar !== undefined) {
                const x = estado.lista[+d.sumar];
                x.tengo += Number(d.cant);
                if (!x.ok && x.tengo >= x.necesito) { x.ok = true; RT.toast('¡' + x.n + ' completo!'); }
                guardar(); pintarLista(); return;
            }
            if (d.editar !== undefined) { estado.editando = +d.editar; pintarLista(); const inp = $('ed-t-' + d.editar); if (inp) inp.focus(); return; }
            if (d.cancelar !== undefined) { estado.editando = null; pintarLista(); return; }
            if (d.guardar !== undefined) {
                const i = +d.guardar, x = estado.lista[i];
                const tg = numero($('ed-t-' + i).value), nc = numero($('ed-n-' + i).value);
                if (!(nc > 0) || isNaN(tg)) { RT.toast('Revisa los números'); return; }
                x.tengo = tg; x.necesito = nc; x.ok = tg >= nc;
                estado.editando = null; guardar(); pintarLista(); return;
            }
            if (d.borrar !== undefined) {
                const x = estado.lista[+d.borrar];
                estado.lista.splice(+d.borrar, 1);
                if (estado.seleccionado === x.n) { estado.seleccionado = null; pintarDetalle(); }
                estado.editando = null; guardar(); pintarLista(); RT.toast(x.n + ' borrado'); return;
            }
        });
        el.lista.addEventListener('change', (e) => {
            const c = e.target.closest('[data-ok]');
            if (!c) return;
            estado.lista[+c.dataset.ok].ok = c.checked;
            guardar(); pintarLista();
        });
        el.lista.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            const inp = e.target.closest('.at-editar input');
            if (inp) { e.preventDefault(); const b = inp.parentElement.querySelector('[data-guardar]'); if (b) b.click(); }
        });

        el.detalle.addEventListener('click', (e) => { if (e.target.closest('[data-mas]')) { estado.limiteDetalle += POR_PAGINA; pintarDetalle(); } });

        el.exportar.addEventListener('click', () => {
            if (!estado.lista.length) { RT.toast('Tu lista está vacía'); return; }
            const txt = exportar(estado.lista, 'Ascension Tracker · royalcoins.cl/herramientas/ascension-tracker');
            el.texto.value = txt;
            RT.copy(txt, 'Lista copiada al portapapeles');
        });
        const imp = (reemplazar) => {
            const r = importar(el.texto.value, POR_NORM);
            if (!r.items.length) { RT.toast('No encontramos items en el texto'); return; }
            if (reemplazar && estado.lista.length && !confirm('¿Reemplazar tu lista actual por la del texto?')) return;
            estado.lista = reemplazar ? r.items.map(x => ({ n: x.n, tengo: x.tengo, necesito: x.necesito, ok: x.ok })) : unir(estado.lista, r.items);
            guardar(); pintarLista();
            RT.toast(`${r.items.length} items importados` + (r.errores.length ? `, ${r.errores.length} líneas sin leer` : ''));
            if (r.errores.length) el.texto.value = '# No pudimos leer estas líneas:\n' + r.errores.join('\n');
        };
        el.importar.addEventListener('click', () => imp(false));
        el.reemplazar.addEventListener('click', () => imp(true));

        el.oficial.addEventListener('click', (e) => {
            if (e.target.closest('[data-accion="irLista"]')) { irA('lista'); return; }
            const b = e.target.closest('[data-cargar-perk]');
            if (b && ASC && ASC.perks) {
                const p = ASC.perks[+b.dataset.cargarPerk];
                estado.lista = unir(estado.lista, (p.items || []).map(it => ({ n: it.n, tengo: 0, necesito: it.q, ok: false })));
                guardar(); pintarLista(); irA('lista');
                RT.toast('Perk cargado en tu lista');
            }
        });
    }

    Promise.all([RT.data('loot'), RT.data('criaturas'), RT.data('ascension')])
        .then(([lj, cj, aj]) => {
            IDX = indiceInverso(lj.loot);
            for (const c of cj.criaturas) CRIAT.set(c.n, c);
            ITEMS = [...IDX.entries()].map(([n, arr]) => ({ n, _n: normTxt(n), cuantas: arr.length }))
                .sort((a, b) => b.cuantas - a.cuantas || a.n.localeCompare(b.n));
            for (const it of ITEMS) POR_NORM.set(it._n, it.n);
            ASC = aj;
            if (el.actualizado && aj.actualizado) el.actualizado.textContent = aj.actualizado;
            // Corrige mayúsculas de items guardados a mano que sí existen
            estado.lista.forEach(x => { const c = resolverItem(x.n, POR_NORM); if (c) x.n = c; });
            if (estado.lista.length && !estado.seleccionado) estado.seleccionado = (estado.lista.find(x => !x.ok) || estado.lista[0]).n;
            iniciar();
            pintarLista();
            pintarDetalle();
            pintarOficial();
        })
        .catch((err) => { console.error(err); RT.error(el.lista, 'No pudimos cargar los datos. Recarga la página.'); });
})();
