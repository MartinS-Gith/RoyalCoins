/* Planificador de Weapon Proficiency para RubinOT
   Los datos y helpers vienen de proficiency-motor.js (window.RTProficiency). */
(function () {
    'use strict';

    const P = window.RTProficiency;
    const $ = (s) => document.querySelector(s);
    const STORE_KEY = 'proficiency:ultima';
    const PASO = 150;

    const filtros = { q: '', tipo: 'todas', manos: 'todas', hasta: 0, orden: 'lvl' };
    let limite = PASO;
    let sel = null;          // { a: nombre, p: [índice elegido por nivel o -1] }
    let niveles = [];        // perksDe(arma) del arma elegida
    const memoria = {};      // elecciones por arma durante la visita

    /* ---------- Utilidades ---------- */
    const tipoTxt = (a) => P.TIPOS[a.tipo] + (a.sub ? ' · ' + P.SUBTIPOS[a.sub] : '');
    const vocTxt = (a) => P.vocacionesDe(a).map(v => (RT.vocacion(v) || { nombre: v }).nombre).join(', ');
    const sprite = (a, lg) => RT.sprite(a.n, 'items', { file: a.img, lg });
    const wikiUrl = (n) => 'https://tibia.fandom.com/wiki/' + encodeURIComponent(n.replace(/ /g, '_'));

    function porDefecto(nv) {
        // Los niveles con una sola opción vienen marcados
        return nv.map(l => (l.opciones.length === 1 ? 0 : -1));
    }
    function validarP(p, nv) {
        if (!Array.isArray(p)) return porDefecto(nv);
        return nv.map((l, i) => {
            const v = parseInt(p[i], 10);
            return Number.isInteger(v) && v >= 0 && v < l.opciones.length ? v : -1;
        });
    }

    /* ---------- Lista de armas ---------- */
    function filtradas() {
        const q = RT.norm(filtros.q);
        const d = P.datos();
        let lista = d.armas.filter(a => {
            if (filtros.tipo === 'wandrod') { if (a.tipo !== 'wand' && a.tipo !== 'rod') return false; }
            else if (filtros.tipo !== 'todas' && a.tipo !== filtros.tipo) return false;
            if (filtros.manos !== 'todas' && String(a.manos) !== filtros.manos) return false;
            if (filtros.hasta && (a.lvl || 0) > filtros.hasta) return false;
            if (q && !RT.norm(a.n + ' ' + a.tipo + ' ' + (a.sub || '') + ' ' + a.tb).includes(q)) return false;
            return true;
        });
        const nNiv = (a) => (d.tablas[a.tb] || []).length;
        if (filtros.orden === 'nombre') lista.sort((x, y) => x.n.localeCompare(y.n));
        else if (filtros.orden === 'niveles') lista.sort((x, y) => (nNiv(y) - nNiv(x)) || ((y.lvl || 0) - (x.lvl || 0)) || x.n.localeCompare(y.n));
        else lista.sort((x, y) => ((y.lvl || 0) - (x.lvl || 0)) || x.n.localeCompare(y.n));
        return lista;
    }

    function pintarLista() {
        const d = P.datos();
        const lista = filtradas();
        $('#conteo').textContent = `${RT.fmt(lista.length)} de ${RT.fmt(d.armas.length)}`;
        if (!lista.length) {
            $('#lista').innerHTML = '<div class="rt-empty"><i class="bi bi-search"></i>No hay armas con esos filtros.</div>';
            return;
        }
        const html = lista.slice(0, limite).map(a => {
            const activa = sel && sel.a === a.n;
            const nNiv = (d.tablas[a.tb] || []).length;
            return `<button type="button" class="wp-arma${activa ? ' active' : ''}" data-arma="${RT.esc(a.n)}" aria-pressed="${activa}">
                ${sprite(a)}
                <span class="wp-arma-txt"><span class="wp-arma-nombre d-block">${RT.esc(a.n)}</span>
                <span class="wp-arma-meta">${RT.esc(tipoTxt(a))} · ${a.manos === 2 ? '2 manos' : '1 mano'} · lvl ${a.lvl || 0}</span></span>
                <span class="wp-niv" title="Niveles con perks">${nNiv} niv.</span>
            </button>`;
        }).join('');
        const mas = lista.length > limite
            ? `<button type="button" class="btn btn-rt-outline btn-sm mt-1" id="verMas">Mostrar más (${RT.fmt(lista.length - limite)} restantes)</button>`
            : '';
        $('#lista').innerHTML = html + mas;
    }

    /* ---------- Arma elegida ---------- */
    function elegirArma(nombre, p, desplazar) {
        const a = P.arma(nombre);
        if (!a) return false;
        niveles = P.perksDe(a);
        sel = { a: a.n, p: validarP(p !== undefined ? p : memoria[a.n], niveles) };
        guardar();
        pintarPlanner();
        pintarResumen();
        pintarExperiencia();
        document.querySelectorAll('.wp-arma').forEach(b => {
            const on = b.dataset.arma === a.n;
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        if (desplazar && window.innerWidth < 992) $('#planner').scrollIntoView({ behavior: 'smooth', block: 'start' });
        return true;
    }

    function guardar() {
        if (!sel) return;
        memoria[sel.a] = sel.p.slice();
        RT.store.set(STORE_KEY, sel);
        try { history.replaceState(null, '', location.pathname + location.search + '#c=' + RT.share.encode(sel)); } catch (e) { /* nada */ }
    }

    function pintarPlanner() {
        const a = P.arma(sel.a);
        const tags = [
            tipoTxt(a),
            a.manos === 2 ? 'Dos manos' : 'Una mano',
            'Level ' + (a.lvl || 0),
            (a.voc && a.voc.length ? '' : 'Sin requisito de vocación · ') + vocTxt(a)
        ];
        if (a.atk) tags.push('Atk ' + a.atk + (a.def ? ' · Def ' + a.def : ''));
        if (a.dano) tags.push('Daño ' + RT.titulo(a.dano));
        if (a.clase) tags.push('Clase ' + a.clase);
        if (a.imb) tags.push(a.imb + ' imbuement slot' + (a.imb > 1 ? 's' : ''));
        if (a.atr) tags.push(a.atr);

        const cols = niveles.map((l, i) => {
            const elegido = sel.p[i];
            const xp = l.xp != null ? RT.fmt(l.xp) + ' exp' : 'exp: sin dato';
            const ops = l.opciones.map(o => {
                const on = elegido === o.i;
                return `<button type="button" class="wp-perk${on ? ' active' : ''}" data-nivel="${i}" data-op="${o.i}" aria-pressed="${on}" title="${RT.esc(o.cat.nombre)}">
                    <span class="wp-ico"><i class="bi ${o.cat.bi}"></i></span>
                    <span>${RT.esc(o.texto)}${o.marca ? `<br><span class="wp-marca">${RT.esc(o.marca)}</span>` : ''}</span>
                </button>`;
            }).join('');
            return `<div class="wp-col${elegido >= 0 ? ' wp-ok' : ''}">
                <div class="wp-col-head"><b>Nivel ${l.nivel}</b><small>${xp}</small></div>
                ${ops}
                ${l.opciones.length === 1 ? '<div class="wp-unica">Única opción</div>' : ''}
            </div>`;
        }).join('');

        $('#planner').innerHTML = `
            <div class="wp-head mb-3">
                ${sprite(a, true)}
                <div class="flex-grow-1">
                    <h2>${RT.esc(a.n)}</h2>
                    <div class="wp-tags">${tags.map(t => `<span class="wp-tag">${RT.esc(t)}</span>`).join('')}</div>
                </div>
                <a class="btn btn-rt-outline btn-sm" href="${wikiUrl(a.n)}" target="_blank" rel="noopener"><i class="bi bi-box-arrow-up-right"></i> TibiaWiki</a>
            </div>
            <p class="rt-note mb-2">Haz clic en un perk por nivel (vuelve a hacer clic para quitarlo). ${niveles.length} niveles con perks; la experiencia es la de la columna <strong>${RT.esc(P.COLUMNAS[P.columnaXp(a)])}</strong> de la tabla de TibiaWiki.</p>
            <div class="wp-grid">${cols}</div>`;
    }

    function textoBuild() {
        const a = P.arma(sel.a);
        const lineas = [`Weapon Proficiency · ${a.n}`];
        niveles.forEach((l, i) => {
            const o = sel.p[i] >= 0 ? l.opciones[sel.p[i]] : null;
            lineas.push(`Nivel ${l.nivel}: ${o ? o.texto : '(sin elegir)'}`);
        });
        lineas.push(RT.share.url(sel));
        return lineas.join('\n');
    }

    function pintarResumen() {
        const elegidos = sel.p.filter(v => v >= 0).length;
        const filas = niveles.map((l, i) => {
            const o = sel.p[i] >= 0 ? l.opciones[sel.p[i]] : null;
            return o
                ? `<li><b>Nivel ${l.nivel}</b><span><i class="bi ${o.cat.bi} text-warning"></i> ${RT.esc(o.texto)}</span></li>`
                : `<li class="wp-falta"><b>Nivel ${l.nivel}</b><span>Sin elegir (${l.opciones.length} opciones)</span></li>`;
        }).join('');
        const el = $('#resumen');
        el.classList.remove('d-none');
        el.innerHTML = `<h2 class="rt-panel-title"><i class="bi bi-list-check"></i> Tu build <span class="rt-panel-aside">${elegidos} de ${niveles.length} niveles elegidos</span></h2>
            <ul class="wp-resumen mb-3">${filas}</ul>
            <div class="rt-gap">
                <button type="button" class="btn btn-rt btn-sm" id="btnLink"><i class="bi bi-link-45deg"></i> Copiar link</button>
                <button type="button" class="btn btn-rt-outline btn-sm" id="btnTexto"><i class="bi bi-clipboard"></i> Copiar como texto</button>
                <button type="button" class="btn btn-rt-outline btn-sm" id="btnLimpiar"><i class="bi bi-eraser"></i> Limpiar</button>
            </div>`;
    }

    function pintarExperiencia() {
        const a = P.arma(sel.a);
        const d = P.datos();
        const filas = P.xpNiveles(a).map(x =>
            `<tr><td>${x.mastery ? 'Mastery · ' : ''}Nivel ${x.nivel}</td><td class="rt-right rt-num">${x.xp != null ? RT.fmt(x.xp) : 'sin dato'}</td></tr>`
        ).join('');
        const dif = (d.xp.dificultad || []).map(f => {
            if (f.boss) return `<tr><td>${RT.esc(f.d)} <span class="text-secondary small">(boss)</span></td><td class="rt-right rt-num" colspan="3">${RT.fmt(f.base)}</td></tr>`;
            return `<tr><td>${RT.esc(f.d)}</td><td class="rt-right rt-num">${RT.fmt(f.base)}</td><td class="rt-right rt-num">${RT.fmt(f.stacks[f.stacks.length - 1])}</td><td class="rt-right rt-num">${RT.fmt(f.fiend)}</td></tr>`;
        }).join('');
        const el = $('#experiencia');
        el.classList.remove('d-none');
        el.innerHTML = `<h2 class="rt-panel-title"><i class="bi bi-graph-up"></i> Experiencia de proficiency</h2>
            <div class="row g-3">
                <div class="col-md-5">
                    <div class="rt-table-wrap"><table class="rt-table">
                        <thead><tr><th>Nivel</th><th class="rt-right">Exp. (${RT.esc(P.COLUMNAS[P.columnaXp(a)])})</th></tr></thead>
                        <tbody>${filas}</tbody>
                    </table></div>
                    <p class="rt-note mt-2 mb-0">Valores tal como los muestra TibiaWiki para cada nivel. Los dos últimos son de Mastery: solo dan título y logros.</p>
                </div>
                <div class="col-md-7">
                    <div class="rt-table-wrap"><table class="rt-table">
                        <thead><tr><th>Criatura</th><th class="rt-right">Normal</th><th class="rt-right">5 stacks</th><th class="rt-right">Fiendish</th></tr></thead>
                        <tbody>${dif}</tbody>
                    </table></div>
                    <p class="rt-note mt-2 mb-0">Exp. de proficiency por cada kill según la dificultad del Bestiary o la categoría del Bosstiary. Cada stack de Influenced suma 10%.</p>
                </div>
            </div>`;
    }

    /* ---------- Eventos ---------- */
    function enlazar() {
        const gTipo = RT.optionGroup('#tipo', { onChange: v => { filtros.tipo = v || 'todas'; if (!v) gTipo.set('todas'); limite = PASO; pintarLista(); } });
        const gManos = RT.optionGroup('#manos', { onChange: v => { filtros.manos = v || 'todas'; if (!v) gManos.set('todas'); limite = PASO; pintarLista(); } });
        gTipo.set('todas');
        gManos.set('todas');
        $('#buscar').addEventListener('input', RT.debounce(e => { filtros.q = e.target.value; limite = PASO; pintarLista(); }, 150));
        $('#hastaLvl').addEventListener('input', RT.debounce(e => { filtros.hasta = parseInt(e.target.value, 10) || 0; limite = PASO; pintarLista(); }, 250));
        $('#orden').addEventListener('change', e => { filtros.orden = e.target.value; pintarLista(); });

        $('#lista').addEventListener('click', e => {
            if (e.target.closest('#verMas')) { limite += PASO; pintarLista(); return; }
            const b = e.target.closest('[data-arma]');
            if (b) elegirArma(b.dataset.arma, undefined, true);
        });
        $('#planner').addEventListener('click', e => {
            const b = e.target.closest('.wp-perk');
            if (!b || !sel) return;
            const i = parseInt(b.dataset.nivel, 10), op = parseInt(b.dataset.op, 10);
            sel.p[i] = sel.p[i] === op ? -1 : op;
            guardar();
            pintarPlanner();
            pintarResumen();
        });
        $('#resumen').addEventListener('click', e => {
            if (!sel) return;
            if (e.target.closest('#btnLink')) RT.copy(RT.share.url(sel), 'Link copiado: pégalo donde quieras');
            else if (e.target.closest('#btnTexto')) RT.copy(textoBuild(), 'Build copiada como texto');
            else if (e.target.closest('#btnLimpiar')) {
                sel.p = porDefecto(niveles);
                guardar();
                pintarPlanner();
                pintarResumen();
            }
        });
    }

    /* ---------- Inicio ---------- */
    enlazar();
    P.cargar().then(d => {
        if (d.actualizado) $('#actualizado').textContent = d.actualizado;
        pintarLista();
        const inicial = RT.share.read() || RT.store.get(STORE_KEY, null);
        if (inicial && inicial.a && P.arma(inicial.a)) elegirArma(inicial.a, inicial.p, false);
    }).catch(() => {
        RT.error('#lista', 'No pudimos cargar las armas. Recarga la página.');
    });
})();
