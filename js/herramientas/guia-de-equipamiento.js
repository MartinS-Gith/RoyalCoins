/* Guía de Equipamiento para RubinOT
   La lógica de puntajes vive en equipo-motor.js (window.RTEquipo); acá solo va la interfaz. */
(function () {
    'use strict';

    const E = window.RTEquipo;
    const $ = (s) => document.querySelector(s);
    const STORE_KEY = 'equipo:estado';
    const DEF = { v: 'knight', l: 100, e: ['physical'], p: 'equilibrio', a: 'sword', m: 'quiver', x: false, f: {} };

    const CORTO = {
        ml: 'ML', sword: 'Sword', axe: 'Axe', club: 'Club', distance: 'Distance', fist: 'Fist',
        shielding: 'Shielding', speed: 'Speed', cap: 'Cap', critc: 'Crit. chance', critd: 'Crit. damage',
        lleech: 'Life Leech', mleech: 'Mana Leech', reflect: 'Reflection', msc: 'M. Shield cap.', mscp: 'M. Shield cap. %',
        ml_fire: 'Fire ML', ml_ice: 'Ice ML', ml_energy: 'Energy ML', ml_earth: 'Earth ML',
        ml_death: 'Death ML', ml_holy: 'Holy ML', ml_healing: 'Healing ML'
    };
    const ORDEN_BON = ['ml', 'sword', 'axe', 'club', 'distance', 'fist', 'shielding', 'ml_fire', 'ml_ice', 'ml_energy',
        'ml_earth', 'ml_death', 'ml_holy', 'ml_healing', 'speed', 'cap', 'critc', 'critd', 'lleech', 'mleech', 'reflect', 'msc', 'mscp'];
    const EXTRA_EL = ['drown', 'lifedrain', 'manadrain'];
    const PCT = ['mscp', 'lleech', 'mleech', 'critc', 'critd']; // bonos que son porcentaje

    let items = [];
    let estado = leerEstado();
    let ultimo = null; // último resultado de recomendar()

    /* ---------- Estado ---------- */
    function limpiarEstado(s) {
        const out = Object.assign({}, DEF, s || {});
        if (!RT.vocacion(out.v)) out.v = DEF.v;
        out.l = Math.max(1, Math.min(5000, parseInt(out.l, 10) || DEF.l));
        out.e = Array.isArray(out.e) ? out.e.filter(x => E.ELEMENTOS.includes(x)) : DEF.e.slice();
        if (!E.PRIORIDADES[out.p]) out.p = DEF.p;
        if (!['sword', 'axe', 'club'].includes(out.a)) out.a = DEF.a;
        if (!['quiver', 'shield'].includes(out.m)) out.m = DEF.m;
        out.x = !!out.x;
        out.f = (out.f && typeof out.f === 'object') ? Object.assign({}, out.f) : {};
        return out;
    }
    function leerEstado() {
        const compartido = RT.share.read();
        if (compartido) {
            // El link compartido se aplica una vez; desde ahí manda lo guardado en este navegador
            try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* nada */ }
        }
        return limpiarEstado(compartido || RT.store.get(STORE_KEY, DEF));
    }
    function guardar() { RT.store.set(STORE_KEY, estado); }

    /* ---------- Utilidades de formato ---------- */
    function n(v) {
        if (v === null || v === undefined || isNaN(v)) return '–';
        const r = Math.round(v * 100) / 100;
        return Number.isInteger(r) ? RT.fmt(r) : RT.fmt(r, 2).replace(/0$/, '');
    }
    const sg = (v) => (v > 0 ? '+' : '') + n(v);
    const vocNombres = (voc) => (voc && voc.length) ? voc.map(v => (RT.vocacion(v) || { nombre: v }).nombre).join(', ') : 'Todas';
    const sprite = (it, lg) => RT.sprite(it.n, 'items', { file: it.img, lg });

    function metaItem(it) {
        const p = [];
        if (it.arm) p.push(`<span>Arm ${n(it.arm)}</span>`);
        if (it.def) p.push(`<span>Def ${n(it.def)}</span>`);
        if (it.mantra) p.push(`<span>Mantra ${n(it.mantra)}</span>`);
        Object.keys(it.res || {}).forEach(el => p.push(RT.elemento(el, sg(it.res[el]) + '%')));
        ORDEN_BON.forEach(k => {
            if (it.bon && it.bon[k] !== undefined) p.push(`<span>${RT.esc(CORTO[k] || k)} ${sg(it.bon[k])}${PCT.includes(k) ? '%' : ''}</span>`);
        });
        if (it.imb) p.push(`<span title="Imbuement slots"><i class="bi bi-gem"></i> ${it.imb}</span>`);
        p.push(`<span class="text-secondary">lvl ${it.lvl || 0}</span>`);
        return `<div class="eq-meta">${p.join('')}</div>`;
    }

    function comoSeConsigue(it) {
        const partes = [];
        if (it.dr && it.dr.length) {
            const mas = it.drn ? ` y ${it.drn - it.dr.length} más` : '';
            partes.push(`Lo dropea: ${it.dr.map(RT.esc).join(', ')}${mas}.`);
        }
        if (it.npc && it.npc.length) partes.push(`Se compra a: ${it.npc.map(RT.esc).join(', ')}.`);
        if (!partes.length) partes.push('Sin dato de drop o NPC en la wiki (puede ser de quest, evento o crafteo).');
        return partes.join(' ');
    }

    function extrasItem(it) {
        const x = [];
        if (it.otros && it.otros.length) x.push('También: ' + it.otros.map(RT.esc).join(', ') + '.');
        if (it.aug) x.push('Augments: ' + RT.esc(it.aug) + '.');
        if (it.carg) x.push(`${n(it.carg)} cargas.`);
        if (it.dur) x.push('Dura ' + RT.esc(it.dur) + '.');
        if (it.mlreq) x.push(`Pide magic level ${it.mlreq}.`);
        return x.join(' ');
    }

    /* ---------- Controles ---------- */
    function pintarControles() {
        $('#voc').innerHTML = RT.VOCACIONES.map(v =>
            `<button type="button" class="rt-option" data-value="${v.id}"><i class="bi ${v.icon} rt-option-icon"></i>${RT.esc(v.nombre)}<small>${RT.esc(v.promo)}</small></button>`
        ).join('');
        $('#elementos').innerHTML = E.ELEMENTOS.map(el =>
            `<button type="button" class="rt-chip" data-value="${el}"><i class="bi ${RT.ELEMENTO_ICONO[el]}"></i>${RT.esc(RT.ELEMENTO_NOMBRE[el])}</button>`
        ).join('');
    }

    let gVoc, gEl, gPri, gArma, gMano;
    function enlazarControles() {
        gVoc = RT.optionGroup('#voc', {
            onChange: v => {
                if (!v) { gVoc.set(estado.v); return; }
                if (v !== estado.v) estado.f = {}; // las piezas fijas eran de otra vocación
                estado.v = v;
                actualizar();
            }
        });
        gEl = RT.optionGroup('#elementos', { multi: true, onChange: v => { estado.e = v; actualizar(); } });
        gPri = RT.optionGroup('#prioridad', { onChange: v => { if (!v) { gPri.set(estado.p); return; } estado.p = v; actualizar(); } });
        gArma = RT.optionGroup('#arma', { onChange: v => { if (!v) { gArma.set(estado.a); return; } estado.a = v; actualizar(); } });
        gMano = RT.optionGroup('#mano', {
            onChange: v => {
                if (!v) { gMano.set(estado.m); return; }
                if (v !== estado.m) delete estado.f.mano;
                estado.m = v;
                actualizar();
            }
        });
        const lvl = $('#lvl');
        lvl.addEventListener('input', RT.debounce(() => {
            const v = parseInt(lvl.value, 10);
            if (!v || v < 1) return;
            estado.l = Math.min(5000, v);
            actualizar();
        }, 250));
        lvl.addEventListener('change', () => { lvl.value = estado.l; });
        $('#emergencia').addEventListener('change', (e) => { estado.x = e.target.checked; actualizar(); });
        $('#btnReset').addEventListener('click', () => { estado.f = {}; actualizar(); RT.toast('Volviste al set recomendado'); });
        $('#btnCompartir').addEventListener('click', () => RT.copy(RT.share.url(estado), 'Link copiado: pégalo donde quieras'));

        // Cambiar / fijar piezas (delegación)
        $('#panelSet').addEventListener('change', (e) => {
            const sel = e.target.closest('select[data-slot]');
            if (!sel) return;
            fijar(sel.dataset.slot, sel.value);
        });
        $('#panelSet').addEventListener('click', (e) => {
            const b = e.target.closest('[data-soltar]');
            if (b) fijar(b.dataset.soltar, '');
        });
        $('#panelTop').addEventListener('click', (e) => {
            const b = e.target.closest('[data-usar]');
            if (!b) return;
            fijar(b.dataset.slot, b.dataset.usar);
            document.getElementById('panelSet').scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    }

    function fijar(slot, nombre) {
        const rec = ultimo && ultimo.recomendado[slot];
        if (!nombre || (rec && rec.item.n === nombre)) delete estado.f[slot];
        else estado.f[slot] = nombre;
        actualizar();
    }

    function sincronizarControles() {
        gVoc.set(estado.v);
        gEl.set(estado.e);
        gPri.set(estado.p);
        gArma.set(estado.a);
        gMano.set(estado.m);
        $('#lvl').value = estado.l;
        $('#emergencia').checked = estado.x;
        $('#bloqueArma').classList.toggle('d-none', estado.v !== 'knight');
        $('#bloqueMano').classList.toggle('d-none', estado.v !== 'paladin');
    }

    /* ---------- Render ---------- */
    function actualizar() {
        sincronizarControles();
        guardar();
        if (!items.length) return;
        ultimo = E.recomendar({
            vocacion: estado.v, level: estado.l, elementos: estado.e, prioridad: estado.p,
            arma: estado.v === 'knight' ? estado.a : null,
            mano: estado.v === 'paladin' ? estado.m : null,
            emergencia: estado.x, fijos: estado.f, items
        });
        // Fijos que ya no existen en los datos se limpian
        let limpio = false;
        Object.keys(estado.f).forEach(k => {
            if (!ultimo.set[k] || ultimo.set[k].item.n !== estado.f[k]) { delete estado.f[k]; limpio = true; }
        });
        if (limpio) guardar();
        pintarSet(ultimo);
        pintarTotales(ultimo);
        pintarTop(ultimo);
        pintarPesos();
    }

    function pintarSet(r) {
        const voc = RT.vocacion(estado.v);
        const els = estado.e.length ? estado.e.map(el => RT.elemento(el)).join(' ') : '<span class="text-secondary">ningún elemento marcado</span>';
        let html = `<h2 class="rt-panel-title"><i class="bi bi-person-badge"></i> Set recomendado <span class="rt-panel-aside">${RT.esc(voc.promo)} · level ${RT.fmt(estado.l)} · ${RT.esc(E.PRIORIDADES[estado.p].nombre)}</span></h2>
            <p class="rt-note mb-2">Daño que recibes: ${els}</p><div class="eq-set">`;
        E.SLOTS.forEach(s => {
            const e = r.set[s.id];
            const rec = r.recomendado[s.id];
            const lista = r.todos[s.id];
            if (!e) {
                const msg = (s.id === 'mano' && estado.v === 'monk')
                    ? 'Los monks pelean con armas de dos manos: no usan escudo ni spellbook.'
                    : 'No hay piezas con datos para tu vocación y level en este slot.';
                html += `<div class="eq-row"><div class="eq-slot-name">${RT.esc(s.nombre)}</div><div class="eq-vacio">${msg}</div><div></div></div>`;
                return;
            }
            const cambiada = e.fijo && rec && e.item.n !== rec.item.n;
            const badges = [];
            if (cambiada) badges.push('<span class="rt-badge">Elegida por ti</span>');
            if (e.noCumple) badges.push('<span class="rt-badge rt-badge-hot">No cumple vocación o level</span>');
            const opciones = lista.map(c =>
                `<option value="${RT.esc(c.item.n)}"${c.item.n === e.item.n ? ' selected' : ''}>${RT.esc(c.item.n)} · ${n(c.score)} pts · lvl ${c.item.lvl || 0}</option>`
            ).join('');
            const extraFijo = e.noCumple ? `<option value="${RT.esc(e.item.n)}" selected>${RT.esc(e.item.n)} (no cumple)</option>` : '';
            html += `<div class="eq-row${cambiada ? ' eq-cambiada' : ''}">
                <div class="eq-slot-name">${RT.esc(s.nombre)}${s.id === 'mano' ? `<br><small class="text-secondary text-lowercase">${RT.esc(E.tiposMano(estado.v, estado.m).join(' / '))}</small>` : ''}</div>
                <div class="eq-item">${sprite(e.item)}<div class="eq-item-txt"><div class="eq-item-name">${RT.esc(e.item.n)} ${badges.join(' ')}</div>${metaItem(e.item)}</div></div>
                <div class="eq-score"><b>${n(e.score)}</b><small>puntos</small></div>
                <div class="eq-change">
                    <label class="visually-hidden" for="sel-${s.id}">Cambiar ${RT.esc(s.nombre)}</label>
                    <select class="form-select form-select-sm" id="sel-${s.id}" data-slot="${s.id}">${extraFijo}${opciones}</select>
                    ${cambiada || e.noCumple ? `<button type="button" class="btn btn-rt-outline btn-sm text-nowrap" data-soltar="${s.id}" title="Volver a la recomendada"><i class="bi bi-arrow-counterclockwise"></i></button>` : ''}
                </div>
            </div>`;
        });
        html += '</div>';
        $('#panelSet').innerHTML = html;
    }

    function filaComp(label, a, b, opts = {}) {
        const d = Math.round((b - a) * 100) / 100;
        const mejor = opts.invertir ? d < 0 : d > 0;
        const cls = d === 0 ? 'text-secondary' : (opts.neutro ? '' : (mejor ? 'rt-pos' : 'rt-neg'));
        const suf = opts.suf || '';
        const fmtV = (v) => (opts.conSigno ? sg(v) : n(v)) + (v !== 0 || opts.conSigno ? suf : '');
        return `<tr class="${opts.marcado ? 'eq-marcado' : ''}"><td>${label}</td>
            <td class="rt-right rt-num">${fmtV(a)}</td>
            <td class="rt-right rt-num">${fmtV(b)}</td>
            <td class="rt-right rt-num eq-dif ${cls}">${d === 0 ? '–' : sg(d) + suf}</td></tr>`;
    }

    function pintarTotales(r) {
        const A = r.totalesRecomendado, B = r.totales;
        const hayCambios = E.SLOTS.some(s => {
            const x = r.set[s.id], y = r.recomendado[s.id];
            return (x && x.item.n) !== (y && y.item.n);
        });
        const scoreA = E.SLOTS.reduce((t, s) => t + (r.recomendado[s.id] ? r.recomendado[s.id].score : 0), 0);
        const scoreB = E.SLOTS.reduce((t, s) => t + (r.set[s.id] ? r.set[s.id].score : 0), 0);

        let filas = '';
        filas += filaComp('<strong>Puntaje total</strong>', scoreA, scoreB);
        filas += filaComp('Armor', A.arm, B.arm);
        if (A.def || B.def) filas += filaComp('Defense (mano izquierda)', A.def, B.def);
        if (A.mantra || B.mantra) filas += filaComp('Mantra', A.mantra, B.mantra);
        filas += `<tr class="eq-sep"><td colspan="4">Protección por elemento (suma de las piezas)</td></tr>`;
        E.ELEMENTOS.concat(EXTRA_EL).forEach(el => {
            const a = A.res[el] || 0, b = B.res[el] || 0;
            if (EXTRA_EL.includes(el) && !a && !b) return;
            const marcado = estado.e.includes(el);
            filas += filaComp(RT.elemento(el) + (marcado ? ' <i class="bi bi-check2-circle" title="Lo marcaste"></i>' : ''), a, b, { suf: '%', conSigno: true, marcado });
        });
        const bon = ORDEN_BON.filter(k => (A.bon[k] || B.bon[k]));
        if (bon.length) {
            filas += `<tr class="eq-sep"><td colspan="4">Bonos</td></tr>`;
            bon.forEach(k => { filas += filaComp(RT.esc(E.NOMBRE_BON[k] || k), A.bon[k] || 0, B.bon[k] || 0, { conSigno: true, suf: PCT.includes(k) ? '%' : '' }); });
        }
        filas += `<tr class="eq-sep"><td colspan="4">Otros</td></tr>`;
        filas += filaComp('Imbuement slots', A.imb, B.imb);
        filas += filaComp('Peso (oz)', A.peso, B.peso, { neutro: true });

        $('#panelTotales').innerHTML = `<h2 class="rt-panel-title"><i class="bi bi-bar-chart-line"></i> Totales del set
                <span class="rt-panel-aside">${hayCambios ? 'comparando con tus cambios' : 'cambia una pieza para comparar'}</span></h2>
            <div class="rt-table-wrap"><table class="rt-table eq-tot">
                <thead><tr><th></th><th class="rt-right">Recomendado</th><th class="rt-right">Tu set</th><th class="rt-right">Cambio</th></tr></thead>
                <tbody>${filas}</tbody>
            </table></div>
            <p class="rt-note mt-2 mb-0">Es la suma simple de lo que trae cada pieza, sin imbuements, charms, prey ni Wheel of Destiny.</p>`;
    }

    function tarjeta(c, i, slotId, enSet) {
        const it = c.item;
        const filas = c.desglose.length
            ? c.desglose.map(d => `<li><span>${RT.esc(d.txt)}</span><span>${sg(d.pts)}</span></li>`).join('')
            : '<li><span>Nada de esta pieza suma para tu perfil</span><span>0</span></li>';
        const extra = extrasItem(it);
        return `<div class="col-md-4"><div class="eq-card${enSet ? ' eq-en-set' : ''}">
            <div class="eq-card-head"><span class="eq-rank">#${i + 1}</span>${sprite(it)}<div class="eq-item-txt"><div class="eq-item-name">${RT.esc(it.n)}</div>
                <div class="eq-extra">lvl ${it.lvl || 0} · ${RT.esc(vocNombres(it.voc))}${it.clase ? ' · clase ' + it.clase : ''}${it.peso ? ' · ' + n(it.peso) + ' oz' : ''}</div></div></div>
            ${metaItem(it)}
            <ul class="eq-desglose">${filas}<li class="eq-total"><span>Total</span><span>${n(c.score)}</span></li></ul>
            ${extra ? `<div class="eq-extra">${extra}</div>` : ''}
            <div class="eq-extra"><i class="bi bi-signpost-2"></i> ${comoSeConsigue(it)}</div>
            ${enSet ? '<span class="btn btn-sm btn-rt-outline disabled">En tu set</span>'
                    : `<button type="button" class="btn btn-sm btn-rt-outline" data-usar="${RT.esc(it.n)}" data-slot="${slotId}">Usar esta</button>`}
        </div></div>`;
    }

    function pintarTop(r) {
        let html = `<h2 class="rt-panel-title"><i class="bi bi-trophy"></i> Top 3 por slot <span class="rt-panel-aside">con el desglose del puntaje</span></h2>`;
        E.SLOTS.forEach(s => {
            const top = r.porSlot[s.id];
            if (!top.length) return;
            const actual = r.set[s.id] && r.set[s.id].item.n;
            html += `<div class="eq-top-slot"><h3>${RT.esc(s.nombre)}</h3><div class="row g-2">${top.map((c, i) => tarjeta(c, i, s.id, c.item.n === actual)).join('')}</div></div>`;
        });
        $('#panelTop').innerHTML = html;
    }

    function pintarPesos() {
        const P = E.PUNTOS;
        const sk = E.skillsDe(estado.v, estado.v === 'knight' ? estado.a : null);
        const principal = sk.principal.map(k => E.NOMBRE_BON[k]).join(' / ');
        const secundarias = sk.secundarias.map(k => E.NOMBRE_BON[k]).join(', ');
        const f = (v) => RT.fmt(v, v % 1 ? 2 : 0).replace(/0$/, '');
        const filas = [
            ['Armor', `${f(P.armor)} por punto (¼ si no marcaste Physical, porque el armor solo frena Physical)`],
            ['Defense de escudo o spellbook', `${f(P.def)} por punto, solo si marcaste Physical`],
            ['Protección elemental', `${f(P.res)} por cada 1%, promedio de los elementos que marcaste`],
            ['Mantra (monk)', `${f(P.mantra)} por punto × la parte de tus elementos que son Fire, Ice, Energy o Earth`],
            [`Skill principal (${principal})`, `${f(P.skillPrincipal)} por punto`],
            [`Skills secundarias (${secundarias})`, `${f(P.skillSecundaria)} por punto`],
            ['Speed', `${f(P.speed)} por punto`],
            ['Imbuement slot', `${f(P.imb)} por slot`]
        ];
        $('#tablaPesos').innerHTML = filas.map(([a, b]) => `<tr><td>${RT.esc(a)}</td><td class="rt-right">${RT.esc(b)}</td></tr>`).join('');
        const pr = E.PRIORIDADES;
        const x = (v) => '×' + RT.fmt(v, v % 1 ? 1 : 0);
        $('#notaPrioridad').innerHTML = `Prioridad: la parte defensiva (armor, defense, protección y mantra) y la ofensiva (skills) se multiplican así —
            <strong>Protección</strong> ${x(pr.proteccion.def)} / ${x(pr.proteccion.ofe)},
            <strong>Equilibrio</strong> ${x(pr.equilibrio.def)} / ${x(pr.equilibrio.ofe)},
            <strong>Ofensiva</strong> ${x(pr.ofensiva.def)} / ${x(pr.ofensiva.ofe)}. Speed e imbuement slots no cambian.
            Los amulets y rings de ${E.MAX_CARGAS_EMERGENCIA} cargas o menos quedan fuera salvo que los incluyas.`;
    }

    /* ---------- Inicio ---------- */
    pintarControles();
    enlazarControles();
    sincronizarControles();
    pintarPesos();

    RT.data('equipo').then(d => {
        items = d.items || [];
        if (d.actualizado) $('#actualizado').textContent = d.actualizado;
        actualizar();
    }).catch(() => {
        RT.error('#panelSet', 'No pudimos cargar los datos del equipamiento. Recarga la página.');
    });
})();
