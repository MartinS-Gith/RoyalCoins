/* =========================================================
   Wheel of Destiny + RTC · royalcoins.cl/herramientas/wheel-of-destiny
   Depende de comun.js (RT) y wheel-motor.js (RTWheel).
   ========================================================= */
(function () {
    'use strict';

    const $ = (s, el = document) => el.querySelector(s);
    const $$ = (s, el = document) => [...el.querySelectorAll(s)];
    const KEY = 'wod:estado';
    const LEVEL_MAX = 5000;

    /* ---------- Geometría de la rueda (viewBox -300 -300 600 600) ---------- */
    const COLOR = { g: '#3f9b4f', r: '#c2413b', p: '#9150b8', b: '#2f7fc1' };
    // Ángulo donde empieza cada dominio (0° = derecha, sentido horario) y hacia dónde avanza.
    // "Top" de cada dominio = el borde que comparte con el dominio vecino de arriba/abajo.
    const GEO = { g: [270, -1], r: [270, 1], p: [0, 1], b: [180, -1] };
    const R_HUB = 50, ANCHO = 46, REV_IN = 285, REV_OUT = 297;
    const POS_NOMBRE = (p) => p.n === 1 ? '' : p.i === 0 ? ' superior' : p.i === p.n - 1 ? ' inferior' : ' central';
    const MAX_FILAS = { cura: 5, ataque: 5, runa: 5 };

    let W = null;   // wheel.json
    let SP = null;  // spells.json
    let vocGroup, modoGroup;
    let resumenActual = null;
    let revMapa = {};

    const st = {
        voc: 'knight',
        level: 500,
        extras: { scrolls: [], monk: 0, task: 0, mods: 0 },
        asig: {},
        sel: null,
        modo: 'llenar',
        rtc: { cura: [], ataque: [], runa: [], stance: '', tecla: false, auto: false }
    };

    /* =========================================================
       Utilidades
       ========================================================= */
    const entero = (v, min, max, def) => {
        const n = Math.floor(Number(v));
        if (!Number.isFinite(n)) return def;
        return Math.max(min, Math.min(max, n));
    };
    const fmtDec = (n) => {
        if (n === null || n === undefined || isNaN(n)) return '–';
        if (Number.isInteger(n)) return RT.fmt(n);
        return RT.fmt(n, 3).replace(/0+$/, '');
    };
    const dom = (id) => W.dominios.find(d => d.id === id);
    const nombrePorcion = (p) => `${dom(p.d).n} ${p.cap}${POS_NOMBRE(p)}`;
    const disponibles = () => RTWheel.puntosTotales(st.level, st.extras, st.voc);
    const iniciales = (n) => n.replace(/['’]/g, '').split(/\s+/).filter(Boolean).map(w => w[0].toUpperCase()).join('').slice(0, 3);
    function etiqueta(clave) {
        if (!clave) return '?';
        if (clave === 'mana_leech') return 'ML';
        if (clave === 'life_leech') return 'LL';
        if (clave === 'skill') return '+1';
        if (clave === 'vessel') return 'VR';
        const perk = W.perks[clave];
        return perk ? iniciales(perk.n) : '?';
    }
    function rad(a) { return a * Math.PI / 180; }
    function punto(r, a) { return [(r * Math.cos(rad(a))).toFixed(2), (r * Math.sin(rad(a))).toFixed(2)]; }
    function arco(r0, r1, a0, a1) {
        const s = Math.min(a0, a1), e = Math.max(a0, a1);
        const large = e - s > 180 ? 1 : 0;
        const [x0, y0] = punto(r1, s), [x1, y1] = punto(r1, e), [x2, y2] = punto(r0, e), [x3, y3] = punto(r0, s);
        return `M${x0} ${y0}A${r1} ${r1} 0 ${large} 1 ${x1} ${y1}L${x2} ${y2}A${r0} ${r0} 0 ${large} 0 ${x3} ${y3}Z`;
    }
    function angulos(p) {
        const [T, dir] = GEO[p.d];
        const w = 90 / p.n;
        return [T + dir * p.i * w, T + dir * (p.i + 1) * w];
    }
    const radios = (p) => [R_HUB + (p.a - 1) * ANCHO, R_HUB + p.a * ANCHO];

    /* =========================================================
       Estado: guardar, compartir, cargar
       ========================================================= */
    function rtcCompacto() {
        const r = st.rtc;
        return {
            c: r.cura.map(f => [f.s, f.hp, f.mp]),
            a: r.ataque.map(f => [f.s, f.mp, f.mobs, f.o]),
            u: r.runa.map(f => [f.s, f.mobs, f.o]),
            s: r.stance, k: r.tecla ? 1 : 0, t: r.auto ? 1 : 0
        };
    }
    function serializar(tab) {
        return {
            t: tab === 'rtc' ? 'r' : 'w',
            v: st.voc, l: st.level,
            x: [st.extras.scrolls, st.extras.monk, st.extras.task, st.extras.mods],
            p: W ? RTWheel.aArreglo(st.asig) : [],
            m: st.modo,
            r: rtcCompacto()
        };
    }
    const txt = (v, max = 60) => typeof v === 'string' ? v.slice(0, max) : '';
    function aplicar(o) {
        if (!o || typeof o !== 'object') return;
        if (RT.vocacion(o.v)) st.voc = o.v;
        st.level = entero(o.l, 1, LEVEL_MAX, st.level);
        if (Array.isArray(o.x)) {
            st.extras.scrolls = Array.isArray(o.x[0]) ? o.x[0].filter(s => typeof s === 'string').slice(0, 10) : [];
            st.extras.monk = entero(o.x[1], 0, 999, 0);
            st.extras.task = entero(o.x[2], 0, 999, 0);
            st.extras.mods = entero(o.x[3], 0, 999, 0);
        }
        if (Array.isArray(o.p)) st.asigCruda = o.p.slice(0, 36);
        if (['1', '10', 'llenar'].includes(o.m)) st.modo = o.m;
        const r = o.r;
        if (r && typeof r === 'object') {
            const filas = (a, n) => (Array.isArray(a) ? a : []).filter(Array.isArray).slice(0, n);
            st.rtc.cura = filas(r.c, MAX_FILAS.cura).map(f => ({ s: txt(f[0]), hp: entero(f[1], 0, 100, 50), mp: entero(f[2], 0, 100, 0) }));
            st.rtc.ataque = filas(r.a, MAX_FILAS.ataque).map(f => ({ s: txt(f[0]), mp: entero(f[1], 0, 100, 0), mobs: entero(f[2], 1, 10, 1), o: entero(f[3], 1, 5, 1) }));
            st.rtc.runa = filas(r.u, MAX_FILAS.runa).map(f => ({ s: txt(f[0]), mobs: entero(f[1], 1, 10, 1), o: entero(f[2], 1, 5, 1) }));
            st.rtc.stance = txt(r.s);
            st.rtc.tecla = !!r.k;
            st.rtc.auto = !!r.t;
        }
    }
    function tabActual() { return $('#tab-rtc').classList.contains('active') ? 'rtc' : 'wod'; }
    function guardar() { RT.store.set(KEY, serializar(tabActual())); }
    const guardarLuego = RT.debounce(guardar, 400);

    /* =========================================================
       Rueda (SVG)
       ========================================================= */
    function construirRueda() {
        let h = `<svg class="wod-svg" viewBox="-300 -300 600 600" role="group" aria-label="Wheel of Destiny: 36 porciones">`;
        // Banda de Revelation por dominio
        for (const d of W.dominios) {
            const [T, dir] = GEO[d.id];
            h += `<path class="wod-rev-bg" d="${arco(REV_IN, REV_OUT, T, T + dir * 90)}"/>`;
            h += `<path class="wod-rev-fill" data-d="${d.id}" fill="${COLOR[d.id]}" d=""/>`;
            for (const u of W.reglas.umbrales.slice(0, -1)) {
                const a = T + dir * 90 * u / 1000;
                const [x0, y0] = punto(REV_IN - 2, a), [x1, y1] = punto(REV_OUT + 2, a);
                h += `<line class="wod-rev-tick" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}"/>`;
            }
        }
        for (const p of W.porciones) {
            const [a0, a1] = angulos(p);
            const [r0, r1] = radios(p);
            const am = (a0 + a1) / 2, rm = (r0 + r1) / 2;
            const [tx, ty] = punto(rm, am);
            h += `<g class="wod-slice" data-id="${p.id}" tabindex="0" role="button">`
                + `<title></title>`
                + `<path class="wod-base" fill="${COLOR[p.d]}" fill-opacity=".22" d="${arco(r0, r1, a0, a1)}"/>`
                + `<path class="wod-fill" fill="${COLOR[p.d]}" d=""/>`
                + `<text class="wod-txt wod-txt-lbl" x="${tx}" y="${(ty - 8).toFixed(2)}" font-size="13"></text>`
                + `<text class="wod-txt wod-txt-pts" x="${tx}" y="${(+ty + 9).toFixed(2)}" font-size="11"></text>`
                + `</g>`;
        }
        h += `<circle class="wod-hub" r="${R_HUB - 4}"/>`
            + `<text class="wod-hub-txt" id="hubUsados" y="-8" font-size="20"></text>`
            + `<text class="wod-hub-txt wod-hub-sub" id="hubDisp" y="14" font-size="11"></text>`
            + `</svg>`;
        $('#ruedaWrap').innerHTML = h;

        const svg = $('#ruedaWrap svg');
        svg.addEventListener('click', (e) => {
            const g = e.target.closest('.wod-slice');
            if (g) sumar(g.dataset.id, cantidadModo());
        });
        svg.addEventListener('contextmenu', (e) => {
            const g = e.target.closest('.wod-slice');
            if (!g) return;
            e.preventDefault();
            restar(g.dataset.id, cantidadModo(true));
        });
        svg.addEventListener('keydown', (e) => {
            const g = e.target.closest('.wod-slice');
            if (!g) return;
            if (e.key === 'Enter' || e.key === ' ' || e.key === '+') { e.preventDefault(); sumar(g.dataset.id, cantidadModo()); }
            else if (e.key === 'Delete' || e.key === 'Backspace' || e.key === '-') { e.preventDefault(); restar(g.dataset.id, cantidadModo(true)); }
        });

        $('#wodLeyenda').innerHTML = W.dominios.map(d => `<span><span class="wod-dot wod-${d.id}"></span>${RT.esc(d.n)}</span>`).join('')
            + '<span><b>ML</b> Mana Leech</span><span><b>LL</b> Life Leech</span><span><b>+1</b> skill</span><span><b>VR</b> Vessel Resonance</span>'
            + '<span><b>Letras</b> augment o pasiva (toca la porción)</span><span>Borde punteado: puedes invertir</span>';
    }
    function cantidadModo(restando) {
        if (st.modo === 'llenar') return restando ? 'vaciar' : 'llenar';
        return Number(st.modo);
    }

    function pintarRueda(res) {
        const acc = RTWheel.accesibles(st.asig);
        const conv = W.voc[st.voc].conv;
        for (const p of W.porciones) {
            const g = $(`.wod-slice[data-id="${p.id}"]`);
            if (!g) continue;
            const pts = st.asig[p.id] || 0;
            const llena = pts >= p.cap;
            const abierta = acc.has(p.id);
            g.classList.toggle('llena', llena);
            g.classList.toggle('abierta', abierta && !llena);
            g.classList.toggle('bloq', !abierta && !pts);
            g.classList.toggle('sel', st.sel === p.id);
            const [a0, a1] = angulos(p);
            const [r0, r1] = radios(p);
            $('.wod-fill', g).setAttribute('d', pts ? arco(r0, r0 + (r1 - r0) * pts / p.cap, a0, a1) : '');
            const perk = W.perks[conv[p.id]];
            $('.wod-txt-lbl', g).textContent = etiqueta(conv[p.id]);
            $('.wod-txt-pts', g).textContent = `${pts}/${p.cap}`;
            const nom = `${nombrePorcion(p)}: ${pts} de ${p.cap} puntos. ${perk ? perk.n : ''}${abierta || pts ? '' : ' (bloqueada)'}`;
            $('title', g).textContent = nom;
            g.setAttribute('aria-label', nom);
        }
        for (const d of W.dominios) {
            const [T, dir] = GEO[d.id];
            const pts = res.porDominio[d.id];
            const f = Math.min(1, pts / 1000);
            $(`.wod-rev-fill[data-d="${d.id}"]`).setAttribute('d', f ? arco(REV_IN, REV_OUT, T, T + dir * 90 * f) : '');
        }
        const disp = res.disponibles;
        const hu = $('#hubUsados');
        hu.textContent = RT.fmt(res.usados);
        hu.classList.toggle('wod-hub-mal', res.excedido);
        $('#hubDisp').textContent = disp ? `de ${RT.fmt(disp)}` : 'level 51+';
        $('#wodPts').textContent = `${RT.fmt(res.usados)} / ${RT.fmt(disp)}`;
        $('#ptsTop').textContent = RT.fmt(disp);
    }

    /* ---------- Acciones ---------- */
    function sumar(id, cant) {
        st.sel = id;
        const disp = disponibles();
        const r = RTWheel.agregar(st.asig, id, cant, disp);
        if (r.cambio) st.asig = r.asig;
        if (!r.cambio) {
            if (r.motivo === 'vecindad') RT.toast('Primero llena una porción vecina (parte por el centro).');
            else if (r.motivo === 'sin-puntos') RT.toast(disp ? 'No te quedan puntos: sube el level o suma puntos extra.' : 'La rueda se abre en el level 51.');
            else if (r.motivo === 'llena') RT.toast('Esa porción ya está llena.');
        } else if (r.motivo === 'sin-puntos') {
            RT.toast(`Solo te alcanzó para ${r.cambio} punto${r.cambio === 1 ? '' : 's'}.`);
        }
        cambio();
    }
    function restar(id, cant) {
        st.sel = id;
        const r = RTWheel.quitar(st.asig, id, cant);
        if (!r.cambio) { RT.toast('Esa porción no tiene puntos.'); cambio(); return; }
        st.asig = r.asig;
        if (r.quitadas.length) {
            const n = r.quitadas.length;
            RT.toast(`Se ${n === 1 ? 'vació 1 porción que dependía' : `vaciaron ${n} porciones que dependían`} de esta.`);
        }
        cambio();
    }

    /* =========================================================
       Detalle de la porción seleccionada
       ========================================================= */
    function textoDedicacion(p) {
        const v = st.voc;
        const t = {
            hp: `+${W.ded.hp[v]} Hit Points por punto`,
            mana: `+${W.ded.mana[v]} Mana por punto`,
            hm: `+${W.ded.hp[v]} Hit Points y +${W.ded.mana[v]} Mana por punto`,
            cap: `+${W.ded.cap[v]} oz de Capacity por punto`,
            mit: `+${fmtDec(W.reglas.mitPorPunto)}% de Mitigation por punto`
        };
        return t[p.ded] || 'sin dato';
    }
    function totalDedicacion(p, pts) {
        const v = st.voc;
        if (p.ded === 'hp') return `+${RT.fmt(pts * W.ded.hp[v])} HP`;
        if (p.ded === 'mana') return `+${RT.fmt(pts * W.ded.mana[v])} Mana`;
        if (p.ded === 'hm') return `+${RT.fmt(pts * W.ded.hp[v])} HP y +${RT.fmt(pts * W.ded.mana[v])} Mana`;
        if (p.ded === 'cap') return `+${RT.fmt(pts * W.ded.cap[v])} oz`;
        if (p.ded === 'mit') return `+${fmtDec(Math.round(pts * W.reglas.mitPorPunto * 1000) / 1000)}% Mitigation`;
        return '';
    }
    function htmlPerkConviction(clave, idActual) {
        const perk = W.perks[clave];
        if (!perk) return '<div class="wod-perk">Conviction: sin dato</div>';
        const conv = W.voc[st.voc].conv;
        if (perk.t === 'aug') {
            const otras = Object.keys(conv).filter(id => conv[id] === clave && id !== idActual).map(id => nombrePorcion(RTWheel.porcion(id)));
            return `<div class="wod-perk"><span class="wod-perk-n">${RT.esc(perk.n)}</span> <span class="wod-tag">augment</span>`
                + `<ul><li><strong>Etapa 1</strong> (1 porción llena): ${RT.esc(perk.e[0])}</li>`
                + `<li><strong>Etapa 2</strong> (las 2 porciones llenas): ${RT.esc(perk.e[1])}</li></ul>`
                + (otras.length ? `<div class="rt-note mt-1">La otra porción con este augment: ${RT.esc(otras.join(', '))}.</div>` : '')
                + '</div>';
        }
        if (perk.t === 'pas') {
            return `<div class="wod-perk"><span class="wod-perk-n">${RT.esc(perk.n)}</span> <span class="wod-tag">pasiva</span><div class="mt-1">${RT.esc(perk.d)}</div></div>`;
        }
        let d = perk.d;
        if (clave === 'skill') d = `+1 de ${W.voc[st.voc].skill}`;
        return `<div class="wod-perk"><span class="wod-perk-n">${RT.esc(perk.n)}</span><div class="mt-1">${RT.esc(d)}</div></div>`;
    }
    function renderDetalle(res) {
        const box = $('#detalle');
        if (!st.sel || !RTWheel.porcion(st.sel)) {
            box.innerHTML = '<div class="rt-empty py-3"><i class="bi bi-hand-index"></i>Toca una porción para ver qué da.</div>';
            return;
        }
        const p = RTWheel.porcion(st.sel);
        const pts = st.asig[p.id] || 0;
        const acc = RTWheel.accesibles(st.asig).has(p.id);
        const estado = pts >= p.cap ? ['full', 'Llena'] : acc ? ['ok', 'Puedes invertir'] : ['bloq', 'Bloqueada'];
        const rev = res.revelacion.find(r => r.dominio === p.d);
        box.innerHTML = `
            <div class="wod-det-head">
                <span class="wod-dot wod-${p.d}"></span>
                <h3>${RT.esc(nombrePorcion(p))}</h3>
                <span class="wod-estado ${estado[0]}">${estado[1]}</span>
                <span class="ms-auto rt-num fw-bold">${pts} / ${p.cap}</span>
            </div>
            ${!acc && !pts ? '<p class="rt-note mb-2">Para abrirla, llena una porción vecina que ya esté conectada al centro.</p>' : ''}
            <div class="rt-label mb-1">Dedication (cada punto)</div>
            <div>${RT.esc(textoDedicacion(p))}${pts ? ` <span class="wod-off">· ahora ${RT.esc(totalDedicacion(p, pts))}</span>` : ''}</div>
            <div class="rt-label mt-3 mb-1">Conviction (al llenarla)</div>
            ${htmlPerkConviction(W.voc[st.voc].conv[p.id], p.id)}
            <div class="rt-note mt-2">Sus puntos cuentan para la Revelation Perk del dominio ${RT.esc(dom(p.d).n.toLowerCase())}: ${RT.esc(rev.n)} (${RT.fmt(rev.puntos)} puntos en el dominio).</div>
            <div class="wod-btns" role="group" aria-label="Cambiar puntos de esta porción">
                <button type="button" class="btn btn-sm btn-rt-outline" data-acc="-10">−10</button>
                <button type="button" class="btn btn-sm btn-rt-outline" data-acc="-1">−1</button>
                <button type="button" class="btn btn-sm btn-rt-outline" data-acc="1">+1</button>
                <button type="button" class="btn btn-sm btn-rt-outline" data-acc="10">+10</button>
                <button type="button" class="btn btn-sm btn-rt" data-acc="llenar">Llenar</button>
                <button type="button" class="btn btn-sm btn-rt-outline" data-acc="vaciar">Vaciar</button>
            </div>`;
    }

    /* =========================================================
       Resumen
       ========================================================= */
    function etapaHtml(e) {
        return `<span class="wod-etapa" title="Etapa ${e} de 3">${[1, 2, 3].map(k => `<i class="${k <= e ? 'on' : ''}"></i>`).join('')}</span>`;
    }
    function renderResumen(res) {
        const disp = res.disponibles;
        const conv = W.voc[st.voc].conv;
        let h = '<h2 class="rt-panel-title"><i class="bi bi-clipboard-data"></i> Resumen de tu build</h2>';
        if (!disp) h += '<div class="wod-alerta">Con level menor a 51 la Wheel of Destiny todavía está cerrada.</div>';
        if (res.excedido) h += `<div class="wod-alerta">Estás usando ${RT.fmt(res.usados)} puntos y tienes ${RT.fmt(disp)}. Sube el level, suma puntos extra o quita ${RT.fmt(res.usados - disp)}.</div>`;
        if (res.huerfanas.length) h += `<div class="wod-alerta">Hay ${res.huerfanas.length} porciones sin conexión con el centro; no cuentan para Conviction.</div>`;

        const pct = disp ? Math.min(100, res.usados / disp * 100) : 0;
        h += `<div class="wod-grid">
            <div class="rt-stat"><div class="rt-stat-label">Usados</div><div class="rt-stat-value rt-num">${RT.fmt(res.usados)}</div></div>
            <div class="rt-stat"><div class="rt-stat-label">Te quedan</div><div class="rt-stat-value rt-num ${res.excedido ? 'rt-neg' : ''}">${RT.fmt(disp - res.usados)}</div></div>
        </div>
        <div class="wod-bar ${res.excedido ? 'mal' : ''}" aria-hidden="true"><span style="width:${pct.toFixed(1)}%"></span></div>`;

        h += '<div class="wod-sec">Dedication</div><div class="wod-grid">'
            + `<div class="rt-stat"><div class="rt-stat-label">Hit Points</div><div class="rt-stat-value rt-num">+${RT.fmt(res.ded.hp)}</div></div>`
            + `<div class="rt-stat"><div class="rt-stat-label">Mana</div><div class="rt-stat-value rt-num">+${RT.fmt(res.ded.mana)}</div></div>`
            + `<div class="rt-stat"><div class="rt-stat-label">Capacity</div><div class="rt-stat-value rt-num">+${RT.fmt(res.ded.cap)} oz</div></div>`
            + `<div class="rt-stat"><div class="rt-stat-label">Mitigation</div><div class="rt-stat-value rt-num">+${fmtDec(res.ded.mit)}%</div></div>`
            + '</div>';

        h += '<div class="wod-sec">Revelation</div>';
        for (const r of res.revelacion) {
            h += `<div class="wod-rev">
                <div class="wod-rev-top">
                    <span class="wod-dot wod-${r.dominio}"></span>
                    <span class="wod-rev-n">${RT.esc(r.n)}</span>
                    <span class="wod-tag">${r.tipo === 'Spell' ? 'spell' : 'pasiva'}</span>
                    ${etapaHtml(r.etapa)}
                    <span class="wod-rev-pts rt-num">${RT.fmt(r.puntos)} pts</span>
                </div>`;
            if (r.etapa) h += `<ul>${r.efectos.map(e => `<li>${RT.esc(e)}</li>`).join('')}</ul>`;
            h += r.siguiente
                ? `<div class="rt-note mt-1">Te faltan ${RT.fmt(r.faltan)} puntos en el dominio ${RT.esc(r.dominioNombre.toLowerCase())} para la etapa ${r.etapa + 1}.</div>`
                : '<div class="rt-note mt-1">Etapa máxima.</div>';
            h += '</div>';
        }
        h += `<p class="rt-note mb-0">Cada etapa de Revelation también suma daño y curación (${W.reglas.bonusRev.map(b => '+' + b).join(' / ')} por etapa 1 / 2 / 3). Con tu build: <strong>+${RT.fmt(res.bonusDanoCura)}</strong>.</p>`;

        h += '<div class="wod-sec">Conviction</div>';
        const g = res.gen;
        const gen = [];
        if (g.manaLeech) gen.push(`Mana Leech +${fmtDec(g.manaLeech)}%`);
        if (g.lifeLeech) gen.push(`Life Leech +${fmtDec(g.lifeLeech)}%`);
        if (g.skill) gen.push(`+${g.skill} de ${g.skillNombre}`);
        const vr = Object.values(g.vessel).reduce((s, v) => s + v, 0);
        if (vr) gen.push(`Vessel Resonance en ${vr} porción${vr === 1 ? '' : 'es'} (depende de las gemas, no se calcula aquí)`);
        if (!gen.length && !res.augments.length && !res.pasivas.length) {
            h += '<p class="rt-note">Llena porciones completas para activar sus Conviction Perks.</p>';
        }
        if (gen.length) h += `<ul class="wod-list">${gen.map(x => `<li>${RT.esc(x)}</li>`).join('')}</ul>`;
        if (res.pasivas.length) {
            h += '<ul class="wod-list">' + res.pasivas.map(p => `<li><strong>${RT.esc(p.n)}</strong><span class="wod-tag">pasiva</span><br>${RT.esc(p.d)}</li>`).join('') + '</ul>';
        }
        if (res.augments.length) {
            h += '<ul class="wod-list">' + res.augments.map(a => {
                const otras = Object.keys(conv).filter(id => conv[id] === a.clave && !a.porciones.includes(id));
                const falta = a.etapa < 2 && otras.length ? `<br><span class="wod-off">Etapa 2: llena también ${RT.esc(otras.map(id => nombrePorcion(RTWheel.porcion(id))).join(', '))}.</span>` : '';
                return `<li><strong>${RT.esc(a.n)}</strong><span class="wod-tag">augment etapa ${a.etapa}</span><br>${a.efectos.map(RT.esc).join(' · ')}${falta}</li>`;
            }).join('') + '</ul>';
        }
        $('#resumen').innerHTML = h;
    }

    /* =========================================================
       Puntos extra
       ========================================================= */
    function construirExtras() {
        const sc = W.extras.filter(e => e.tipo === 'scroll');
        const nums = W.extras.filter(e => e.tipo === 'num');
        let h = '<span class="rt-label">Promotion Scrolls (cada uno se usa una vez)</span><div class="wod-extras">';
        for (const e of sc) {
            h += `<div class="form-check"><input class="form-check-input" type="checkbox" id="ex-${e.id}" data-scroll="${e.id}">`
                + `<label class="form-check-label" for="ex-${e.id}">${RT.esc(e.n.replace(/ Promotion Scroll$/, ''))} <span class="wod-off">+${e.p}</span></label></div>`;
        }
        h += '</div><div class="wod-extras-num">';
        for (const e of nums) {
            h += `<div data-solo="${e.voc || ''}"><label class="rt-label" for="ex-${e.id}">${RT.esc(e.n)} <span class="wod-off">(máx. ${e.max})</span></label>`
                + `<input type="number" class="form-control rt-num" id="ex-${e.id}" data-num="${e.id}" min="0" max="${e.max}" step="1" inputmode="numeric"></div>`;
        }
        h += '</div><p class="rt-note mt-2 mb-0">Los Promotion Scrolls se lootean de Bakragore (Rotten Blood Quest). RubinOT también vende puntos de promoción en su Hunting Task Shop. Topes según TibiaWiki.</p>';
        const box = $('#extras');
        box.innerHTML = h;
        box.addEventListener('change', (e) => {
            const t = e.target;
            if (t.dataset.scroll) {
                const set = new Set(st.extras.scrolls);
                t.checked ? set.add(t.dataset.scroll) : set.delete(t.dataset.scroll);
                st.extras.scrolls = [...set];
                cambio();
            }
        });
        box.addEventListener('input', RT.debounce((e) => {
            const t = e.target;
            if (!t.dataset.num) return;
            const ex = W.extras.find(x => x.id === t.dataset.num);
            st.extras[ex.id] = entero(t.value, 0, ex.max, 0);
            cambio();
        }, 250));
        box.addEventListener('focusout', (e) => {
            const t = e.target;
            if (t.dataset && t.dataset.num) t.value = st.extras[t.dataset.num] || 0;
        });
    }
    function pintarExtras() {
        for (const e of W.extras) {
            const el = $('#ex-' + e.id);
            if (!el) continue;
            if (e.tipo === 'scroll') el.checked = st.extras.scrolls.includes(e.id);
            else if (document.activeElement !== el) el.value = st.extras[e.id] || 0;
        }
        $$('#extras [data-solo]').forEach(d => { d.hidden = !!d.dataset.solo && d.dataset.solo !== st.voc; });
        const ex = RTWheel.puntosExtra(st.extras, st.voc);
        $('#extrasTotal').textContent = ex ? `+${RT.fmt(ex)}` : '';
    }

    /* =========================================================
       RTC
       ========================================================= */
    const buscarSpell = (n) => SP.spells.find(s => s.n === n) || null;
    const buscarRuna = (n) => SP.runas.find(r => r.n === n) || null;
    function calcRevMapa() {
        // spell → etapa actual de su Revelation Perk (0 = bloqueado)
        const m = {};
        for (const v of RT.VOCACIONES) {
            for (const d of 'grpb') {
                const rp = W.rev[W.voc[v.id] && W.voc[v.id].rev[d]];
                if (rp && rp.sp) rp.sp.forEach(n => { m[n] = 0; });
            }
        }
        for (const r of resumenActual.revelacion) {
            const rp = W.rev[r.id];
            if (rp && rp.sp) rp.sp.forEach(n => { m[n] = r.etapa; });
        }
        revMapa = m;
    }
    function bloqueo(item, esRuna) {
        if (!item) return 'no está en los datos';
        if (!item.voc.includes(st.voc)) return `no es de ${RT.vocacion(st.voc).nombre}`;
        if (st.level < item.lvl) return `pide level ${item.lvl}`;
        if (!esRuna) {
            if (item.n in revMapa && revMapa[item.n] < 1) return 'necesita su Revelation Perk (actívala en la rueda)';
        }
        return null;
    }
    function listaCura() {
        const sp = SP.spells.filter(s => s.tipo === 'curacion' && s.bp && !s.amigo && s.voc.includes(st.voc));
        const ru = SP.runas.filter(r => r.tipo === 'curacion' && r.bp && r.voc.includes(st.voc));
        return { sp, ru };
    }
    const listaAtaque = () => SP.spells.filter(s => s.tipo === 'ataque' && s.voc.includes(st.voc));
    const listaRunas = () => SP.runas.filter(r => r.tipo === 'ataque' && r.voc.includes(st.voc));
    const listaStance = () => SP.spells.filter(s => s.grp === 'Stance' && s.voc.includes(st.voc));

    function opcionesItems(items, sel, esRuna) {
        return items.map(it => {
            const b = bloqueo(it, esRuna);
            return `<option value="${RT.esc(it.n)}"${it.n === sel ? ' selected' : ''}>${RT.esc(it.n)}${b ? ' (' + RT.esc(b.replace(/ \(.*\)$/, '')) + ')' : ''}</option>`;
        }).join('');
    }
    // Si la fila trae un nombre que no está en la lista (otra vocación, link viejo), se muestra igual
    const opcionFaltante = (sel, listas) => sel && !listas.some(l => l.some(it => it.n === sel))
        ? `<option value="${RT.esc(sel)}" selected>${RT.esc(sel)} (no disponible)</option>` : '';
    function opciones(items, sel, esRuna) {
        return '<option value="">Elige…</option>' + opcionesItems(items, sel, esRuna) + opcionFaltante(sel, [items]);
    }
    const ordenOpts = (o) => [1, 2, 3, 4, 5].map(k => `<option value="${k}"${k === o ? ' selected' : ''}>${k}º</option>`).join('');

    function infoItem(n, grupo) {
        if (!n) return '';
        const esRuna = grupo === 'runa' || (grupo === 'cura' && !buscarSpell(n) && !!buscarRuna(n));
        const it = esRuna ? buscarRuna(n) : buscarSpell(n);
        if (!it) return '<span class="rt-neg">No está en los datos de TibiaWiki.</span>';
        const p = [];
        if (it.w) p.push(`<span class="rt-mono">${RT.esc(it.w)}</span>`);
        if (it.el) p.push(RT.elemento(it.el));
        if (it.tipo === 'ataque') p.push(it.area === 1 ? 'área' : it.area === 0 ? 'un objetivo' : 'área: sin dato');
        if (!esRuna && it.mana !== undefined && it.mana !== null) p.push(`${RT.fmt(it.mana)} maná`);
        if (!esRuna && it.cd) p.push(`cooldown ${RT.fmt(it.cd)} s`);
        p.push(`level ${it.lvl}`);
        if (esRuna && it.ml) p.push(`magic level ${it.ml}`);
        p.push(it.bp ? `base power ${it.bp}` : 'base power: sin dato');
        const aug = resumenActual.augments.find(a => a.n === it.n);
        if (aug) p.push(`<span class="wod-tag">augment etapa ${aug.etapa}</span>`);
        const b = bloqueo(it, esRuna);
        if (b) p.push(`<span class="rt-neg">${RT.esc(b)}</span>`);
        return p.join(' · ');
    }

    function filaHtml(grupo, f, i) {
        const id = `${grupo[0]}${i}`;
        const del = `<button type="button" class="btn btn-sm btn-rt-outline rtc-del" data-del aria-label="Quitar fila"><i class="bi bi-x-lg"></i></button>`;
        if (grupo === 'cura') {
            const { sp, ru } = listaCura();
            const sel = '<option value="">Elige…</option>'
                + `<optgroup label="Spells">${opcionesItems(sp, f.s, false)}</optgroup>`
                + (ru.length ? `<optgroup label="Runas">${opcionesItems(ru, f.s, true)}</optgroup>` : '')
                + opcionFaltante(f.s, [sp, ru]);
            return `<div class="rtc-fila rtc-fila-cura" data-g="cura" data-i="${i}">
                <div><label class="rt-label" for="${id}s">Spell o runa</label><select id="${id}s" class="form-select" data-k="s">${sel}</select></div>
                <div><label class="rt-label" for="${id}hp">Vida ≤ %</label><input id="${id}hp" type="number" class="form-control rt-num" min="1" max="100" data-k="hp" value="${f.hp}"></div>
                <div><label class="rt-label" for="${id}mp">Maná mín. %</label><input id="${id}mp" type="number" class="form-control rt-num" min="0" max="100" data-k="mp" value="${f.mp}"></div>
                ${del}<div class="rtc-info">${infoItem(f.s, 'cura')}</div></div>`;
        }
        if (grupo === 'ataque') {
            return `<div class="rtc-fila rtc-fila-ataque" data-g="ataque" data-i="${i}">
                <div><label class="rt-label" for="${id}s">Spell</label><select id="${id}s" class="form-select" data-k="s">${opciones(listaAtaque(), f.s)}</select></div>
                <div><label class="rt-label" for="${id}mp">Maná mín. %</label><input id="${id}mp" type="number" class="form-control rt-num" min="0" max="100" data-k="mp" value="${f.mp}"></div>
                <div><label class="rt-label" for="${id}mobs">Mobs mín.</label><input id="${id}mobs" type="number" class="form-control rt-num" min="1" max="10" data-k="mobs" value="${f.mobs}"></div>
                <div><label class="rt-label" for="${id}o">Orden</label><select id="${id}o" class="form-select" data-k="o">${ordenOpts(f.o)}</select></div>
                ${del}<div class="rtc-info">${infoItem(f.s, 'ataque')}</div></div>`;
        }
        return `<div class="rtc-fila rtc-fila-runa" data-g="runa" data-i="${i}">
            <div><label class="rt-label" for="${id}s">Runa</label><select id="${id}s" class="form-select" data-k="s">${opciones(listaRunas(), f.s, true)}</select></div>
            <div><label class="rt-label" for="${id}mobs">Mobs mín.</label><input id="${id}mobs" type="number" class="form-control rt-num" min="1" max="10" data-k="mobs" value="${f.mobs}"></div>
            <div><label class="rt-label" for="${id}o">Orden</label><select id="${id}o" class="form-select" data-k="o">${ordenOpts(f.o)}</select></div>
            ${del}<div class="rtc-info">${infoItem(f.s, 'runa')}</div></div>`;
    }
    const VACIO = {
        cura: 'Sin curas. Agrega una o usa "Sugerir configuración".',
        ataque: 'Sin spells de ataque.',
        runa: 'Sin runas.'
    };
    const CONT = { cura: '#filasCura', ataque: '#filasAtaque', runa: '#filasRuna' };
    function renderFilas() {
        for (const g of ['cura', 'ataque', 'runa']) {
            const filas = st.rtc[g];
            $(CONT[g]).innerHTML = filas.length ? filas.map((f, i) => filaHtml(g, f, i)).join('') : `<p class="rt-note mb-0">${VACIO[g]}</p>`;
            const btn = $(`[data-agregar="${g}"]`);
            btn.disabled = filas.length >= MAX_FILAS[g];
        }
        const sts = listaStance();
        const stance = st.rtc.stance;
        let h = '<option value="">Sin stance</option>' + sts.map(s => `<option value="${RT.esc(s.n)}"${s.n === stance ? ' selected' : ''}>${RT.esc(s.n)}${st.level < s.lvl ? ` (level ${s.lvl})` : ''}</option>`).join('');
        if (stance && !sts.some(s => s.n === stance)) h += `<option value="${RT.esc(stance)}" selected>${RT.esc(stance)} (no es de tu vocación)</option>`;
        $('#rtcStance').innerHTML = h;
        $('#rtcTecla').checked = st.rtc.tecla;
        $('#rtcAuto').checked = st.rtc.auto;
        renderRevision();
    }

    function validar() {
        const out = [];
        const err = (t) => out.push(['e', t]);
        const avi = (t) => out.push(['a', t]);
        const r = st.rtc;
        // Cura
        const vidas = {};
        r.cura.forEach((f, i) => {
            const n = i + 1;
            if (!f.s) { avi(`Cura ${n}: falta elegir spell o runa.`); return; }
            const it = buscarSpell(f.s) || buscarRuna(f.s);
            const b = bloqueo(it, !buscarSpell(f.s));
            if (b) err(`Cura ${n} (${f.s}): ${b}.`);
            if (!(f.hp >= 1 && f.hp <= 100)) err(`Cura ${n} (${f.s}): el % de vida debe estar entre 1 y 100.`);
            if (!(f.mp >= 0 && f.mp <= 100)) err(`Cura ${n} (${f.s}): el % de maná debe estar entre 0 y 100.`);
            if (f.hp >= 1 && f.hp <= 100) (vidas[f.hp] = vidas[f.hp] || []).push(f.s);
        });
        for (const hp of Object.keys(vidas)) {
            if (vidas[hp].length > 1) avi(`Hay ${vidas[hp].length} curas que se activan con vida ≤ ${hp}% (${vidas[hp].join(', ')}). Deja la más fuerte con el % más bajo.`);
        }
        // Ataque
        const ord = {}, rep = {};
        r.ataque.forEach((f, i) => {
            const n = i + 1;
            if (!f.s) { avi(`Ataque ${n}: falta elegir spell.`); return; }
            const it = buscarSpell(f.s);
            const b = bloqueo(it, false);
            if (b) err(`Ataque ${n} (${f.s}): ${b}.`);
            if (!(f.mp >= 0 && f.mp <= 100)) err(`Ataque ${n} (${f.s}): el % de maná debe estar entre 0 y 100.`);
            if (!(f.mobs >= 1 && f.mobs <= 10)) err(`Ataque ${n} (${f.s}): mobs mínimos debe estar entre 1 y 10.`);
            if (it && it.area === 1 && f.mobs <= 1) avi(`${f.s} es de área: con mobs mínimos 1 lo gastarás contra un solo mob. Sube a 2 o más, o usa un spell de un objetivo para eso.`);
            if (it && it.area === 0 && f.mobs >= 2) avi(`${f.s} golpea a un solo objetivo: con mobs mínimos ${f.mobs} no lo usarás cuando quede un mob solo.`);
            (ord[f.o] = ord[f.o] || []).push(f.s);
            (rep[f.s] = rep[f.s] || 0); rep[f.s]++;
        });
        for (const o of Object.keys(ord)) if (ord[o].length > 1) err(`Ataque: el orden ${o}º está repetido (${ord[o].join(', ')}).`);
        for (const s of Object.keys(rep)) if (rep[s] > 1) avi(`Ataque: ${s} aparece ${rep[s]} veces.`);
        // Runas
        const ordR = {}, repR = {};
        r.runa.forEach((f, i) => {
            const n = i + 1;
            if (!f.s) { avi(`Runa ${n}: falta elegir runa.`); return; }
            const it = buscarRuna(f.s);
            const b = bloqueo(it, true);
            if (b) err(`Runa ${n} (${f.s}): ${b}.`);
            if (!(f.mobs >= 1 && f.mobs <= 10)) err(`Runa ${n} (${f.s}): mobs mínimos debe estar entre 1 y 10.`);
            if (it && it.area === 1 && f.mobs <= 1) avi(`${f.s} es de área: con mobs mínimos 1 la gastarás contra un solo mob.`);
            (ordR[f.o] = ordR[f.o] || []).push(f.s);
            (repR[f.s] = repR[f.s] || 0); repR[f.s]++;
        });
        for (const o of Object.keys(ordR)) if (ordR[o].length > 1) err(`Runas: el orden ${o}º está repetido (${ordR[o].join(', ')}).`);
        for (const s of Object.keys(repR)) if (repR[s] > 1) avi(`Runas: ${s} aparece ${repR[s]} veces.`);
        // Stance
        if (r.stance) {
            const s = buscarSpell(r.stance);
            const b = bloqueo(s, false);
            if (b) err(`Stance ${r.stance}: ${b}.`);
        }
        return out;
    }
    function renderRevision() {
        const v = validar();
        const ul = $('#rtcAvisos');
        if (!v.length) {
            const vacio = !st.rtc.cura.length && !st.rtc.ataque.length && !st.rtc.runa.length;
            ul.innerHTML = `<li><i class="bi bi-check-circle"></i><span>${vacio ? 'Agrega filas o usa "Sugerir configuración".' : 'Todo en orden.'}</span></li>`;
        } else {
            ul.innerHTML = v.map(([t, m]) => `<li><i class="bi ${t === 'e' ? 'bi-x-octagon' : 'bi-exclamation-circle'}"></i><span>${RT.esc(m)}</span></li>`).join('');
        }
        const e = v.filter(x => x[0] === 'e').length, a = v.length - e;
        $('#rtcAvisosN').textContent = v.length ? `${e} error${e === 1 ? '' : 'es'} · ${a} aviso${a === 1 ? '' : 's'}` : '';
        $('#rtcTexto').value = textoRTC();
    }

    function textoRTC() {
        const r = st.rtc;
        const v = RT.vocacion(st.voc);
        const L = [];
        L.push(`RTC · ${v.nombre} level ${st.level}`);
        L.push('');
        L.push('CURA');
        if (!r.cura.length) L.push('  (sin filas)');
        r.cura.forEach((f, i) => {
            const it = buscarSpell(f.s) || buscarRuna(f.s);
            L.push(`  ${i + 1}. ${f.s || '(sin elegir)'}${it && it.w ? ` (${it.w})` : ''} · vida ≤ ${f.hp}%${f.mp ? ` · maná ≥ ${f.mp}%` : ''}`);
        });
        L.push('');
        L.push('ATAQUE (RTCaster)');
        if (!r.ataque.length) L.push('  (sin filas)');
        [...r.ataque].sort((a, b) => a.o - b.o).forEach((f) => {
            const it = buscarSpell(f.s);
            L.push(`  ${f.o}º ${f.s || '(sin elegir)'}${it && it.w ? ` (${it.w})` : ''} · maná ≥ ${f.mp}% · mobs ≥ ${f.mobs}`);
        });
        L.push('');
        L.push('RUNAS');
        if (!r.runa.length) L.push('  (sin filas)');
        [...r.runa].sort((a, b) => a.o - b.o).forEach((f) => {
            L.push(`  ${f.o}º ${f.s || '(sin elegir)'} · mobs ≥ ${f.mobs}`);
        });
        L.push('');
        L.push(`Stance: ${r.stance || 'ninguna'}`);
        L.push(`La tecla tiene prioridad: ${r.tecla ? 'sí' : 'no'}`);
        L.push(`Auto Target: ${r.auto ? 'sí' : 'no'}`);
        L.push('');
        L.push('Planificado en royalcoins.cl/herramientas/wheel-of-destiny');
        return L.join('\n');
    }

    /* ---------- Sugerencia (regla transparente, explicada en la página) ---------- */
    const REGLA = 'Cómo sugerimos: Ataque = hasta 3 spells de área con mayor base power (mobs ≥ 3) y el spell de un objetivo con mayor base power (mobs ≥ 1), en ese orden. '
        + 'Cura = tu spell de curación con mayor base power con vida ≤ 50% y, entre los que gastan menos maná, el de mayor base power con vida ≤ 80%. '
        + 'Runas = la de área y la de un objetivo con mayor base power (si empatan, la de menor level). '
        + 'Solo entran spells de tu vocación y level; los de Revelation, solo si los activaste en tu rueda. '
        + 'Base power: TibiaWiki. Los % de vida y maná son valores de ejemplo: ajústalos a tu hunt.';
    function porBp(a, b) { return (b.bp || 0) - (a.bp || 0) || a.lvl - b.lvl || a.n.localeCompare(b.n); }
    function sugerir() {
        const r = st.rtc;
        if ((r.cura.length || r.ataque.length || r.runa.length) && !window.confirm('Esto reemplaza las filas de cura, ataque y runas. ¿Seguir?')) return;
        const ok = (it, runa) => it.bp && !bloqueo(it, runa);
        const atk = listaAtaque().filter(s => ok(s, false));
        const area = atk.filter(s => s.area === 1).sort(porBp).slice(0, 3);
        const uno = atk.filter(s => s.area === 0).sort(porBp)[0];
        r.ataque = area.map((s, i) => ({ s: s.n, mp: 30, mobs: 3, o: i + 1 }));
        if (uno) r.ataque.push({ s: uno.n, mp: 15, mobs: 1, o: r.ataque.length + 1 });

        const heals = listaCura().sp.filter(s => ok(s, false)).sort(porBp);
        r.cura = [];
        if (heals[0]) {
            r.cura.push({ s: heals[0].n, hp: 50, mp: 0 });
            const barata = heals.slice(1).filter(s => (s.mana || 0) < (heals[0].mana || 0)).sort(porBp)[0];
            if (barata) r.cura.push({ s: barata.n, hp: 80, mp: 0 });
        }
        const runas = listaRunas().filter(x => ok(x, true));
        const rA = runas.filter(x => x.area === 1).sort(porBp)[0];
        const rU = runas.filter(x => x.area === 0).sort(porBp)[0];
        r.runa = [];
        if (rA) r.runa.push({ s: rA.n, mobs: 3, o: 1 });
        if (rU) r.runa.push({ s: rU.n, mobs: 1, o: r.runa.length + 1 });
        renderFilas();
        guardarLuego();
        RT.toast(r.ataque.length || r.cura.length ? 'Listo. Revisa los valores y ajústalos a tu hunt.' : 'No hay spells con base power para tu vocación y level.');
    }

    function eventosRTC() {
        const panel = $('#panel-rtc');
        panel.addEventListener('click', (e) => {
            const add = e.target.closest('[data-agregar]');
            if (add) {
                const g = add.dataset.agregar;
                const filas = st.rtc[g];
                if (filas.length >= MAX_FILAS[g]) return;
                const usados = new Set(filas.map(f => f.o));
                const libre = [1, 2, 3, 4, 5].find(k => !usados.has(k)) || 5;
                if (g === 'cura') filas.push({ s: '', hp: 50, mp: 0 });
                else if (g === 'ataque') filas.push({ s: '', mp: 0, mobs: 1, o: libre });
                else filas.push({ s: '', mobs: 1, o: libre });
                renderFilas();
                const nueva = $(`${CONT[g]} .rtc-fila:last-child select`);
                if (nueva) nueva.focus();
                guardarLuego();
                return;
            }
            const del = e.target.closest('[data-del]');
            if (del) {
                const fila = del.closest('.rtc-fila');
                st.rtc[fila.dataset.g].splice(Number(fila.dataset.i), 1);
                renderFilas();
                guardarLuego();
            }
        });
        const leer = (e) => {
            const t = e.target;
            const fila = t.closest('.rtc-fila');
            if (!fila || !t.dataset.k) return;
            const f = st.rtc[fila.dataset.g][Number(fila.dataset.i)];
            const k = t.dataset.k;
            if (k === 's') f.s = t.value;
            else if (k === 'o') f.o = entero(t.value, 1, 5, 1);
            else f[k] = t.value === '' ? NaN : Number(t.value);
            if (k === 's') $('.rtc-info', fila).innerHTML = infoItem(f.s, fila.dataset.g);
            renderRevision();
            guardarLuego();
        };
        panel.addEventListener('change', leer);
        panel.addEventListener('input', RT.debounce(leer, 200));
        panel.addEventListener('focusout', (e) => {
            // Normaliza números al salir del campo
            const t = e.target;
            const fila = t.closest && t.closest('.rtc-fila');
            if (!fila || !t.dataset.k || t.dataset.k === 's' || t.dataset.k === 'o') return;
            const f = st.rtc[fila.dataset.g][Number(fila.dataset.i)];
            const lim = { hp: [1, 100, 50], mp: [0, 100, 0], mobs: [1, 10, 1] }[t.dataset.k];
            f[t.dataset.k] = entero(t.value, lim[0], lim[1], lim[2]);
            t.value = f[t.dataset.k];
            renderRevision();
            guardarLuego();
        });
        $('#rtcStance').addEventListener('change', (e) => { st.rtc.stance = e.target.value; renderRevision(); guardarLuego(); });
        $('#rtcTecla').addEventListener('change', (e) => { st.rtc.tecla = e.target.checked; renderRevision(); guardarLuego(); });
        $('#rtcAuto').addEventListener('change', (e) => { st.rtc.auto = e.target.checked; renderRevision(); guardarLuego(); });
        $('#rtcSugerir').addEventListener('click', sugerir);
        $('#rtcLimpiar').addEventListener('click', () => {
            if (!window.confirm('¿Borrar todas las filas del RTC?')) return;
            st.rtc = { cura: [], ataque: [], runa: [], stance: '', tecla: false, auto: false };
            renderFilas();
            guardarLuego();
        });
        $('#rtcCopiar').addEventListener('click', () => RT.copy(textoRTC(), 'Configuración copiada'));
        $('#rtcLink').addEventListener('click', () => RT.copy(RT.share.url(serializar('rtc')), 'Link copiado (incluye tu RTC y tu rueda)'));
        $('#rtcGuardar').addEventListener('click', () => { guardar(); RT.toast('Guardado en este navegador'); });
        $('#rtcRegla').textContent = REGLA;
    }

    /* =========================================================
       Render general
       ========================================================= */
    function cambio() {
        if (!W || !SP) return;
        resumenActual = RTWheel.resumen(st.voc, st.asig, { level: st.level, extras: st.extras });
        calcRevMapa();
        pintarRueda(resumenActual);
        renderResumen(resumenActual);
        renderDetalle(resumenActual);
        pintarExtras();
        renderFilas();
        guardarLuego();
    }

    function eventosGenerales() {
        const lvl = $('#level');
        lvl.addEventListener('input', RT.debounce(() => {
            if (lvl.value === '') return;
            st.level = entero(lvl.value, 1, LEVEL_MAX, st.level);
            cambio();
        }, 250));
        lvl.addEventListener('change', () => { lvl.value = st.level; });
        $('#detalle').addEventListener('click', (e) => {
            const b = e.target.closest('[data-acc]');
            if (!b || !st.sel) return;
            const a = b.dataset.acc;
            if (a === 'llenar') sumar(st.sel, 'llenar');
            else if (a === 'vaciar') restar(st.sel, 'vaciar');
            else if (Number(a) > 0) sumar(st.sel, Number(a));
            else restar(st.sel, -Number(a));
        });
        $('#wodReiniciar').addEventListener('click', () => {
            if (RTWheel.usados(st.asig) && !window.confirm('¿Vaciar toda la rueda?')) return;
            st.asig = {};
            st.sel = null;
            cambio();
            RT.toast('Rueda reiniciada');
        });
        $('#wodLink').addEventListener('click', () => RT.copy(RT.share.url(serializar('wod')), 'Link copiado (incluye tu rueda y tu RTC)'));
        $('#wodGuardar').addEventListener('click', () => { guardar(); RT.toast('Guardado en este navegador'); });
        $$('#pestanas [data-bs-toggle="tab"]').forEach(b => b.addEventListener('shown.bs.tab', () => {
            const h = tabActual() === 'rtc' ? '#rtc' : '';
            history.replaceState(null, '', location.pathname + location.search + h);
            guardarLuego();
        }));
    }

    function abrirTab(tab) {
        if (tab !== 'rtc') return;
        const b = $('#tab-rtc');
        if (window.bootstrap && bootstrap.Tab) bootstrap.Tab.getOrCreateInstance(b).show();
    }

    async function init() {
        $('#vocaciones').innerHTML = RT.VOCACIONES.map(v =>
            `<button type="button" class="rt-option" data-value="${v.id}"><i class="bi ${v.icon} rt-option-icon"></i>${RT.esc(v.nombre)}</button>`).join('');

        // Estado inicial: link compartido > guardado > por defecto
        let tab = null;
        const compartido = RT.share.read();
        if (compartido && compartido.v) {
            aplicar(compartido);
            tab = compartido.t === 'r' ? 'rtc' : 'wod';
            history.replaceState(null, '', location.pathname + location.search + (tab === 'rtc' ? '#rtc' : ''));
        } else {
            aplicar(RT.store.get(KEY, null));
        }
        if (location.hash === '#rtc') tab = 'rtc';

        vocGroup = RT.optionGroup('#vocaciones', { onChange: (v) => { if (v) { st.voc = v; cambio(); } } });
        modoGroup = RT.optionGroup('#modoClic', { onChange: (v) => { if (v) { st.modo = v; guardarLuego(); } } });
        vocGroup.set(st.voc);
        modoGroup.set(st.modo);
        $('#level').value = st.level;

        try {
            const [w, s] = await Promise.all([RTWheel.cargar(), RT.data('spells')]);
            W = w;
            SP = s;
        } catch (e) {
            RT.error('#ruedaWrap');
            RT.error('#resumen');
            RT.error('#filasCura');
            return;
        }
        // Asignación guardada: se normaliza y se poda si viene inválida
        if (st.asigCruda) {
            const r = RTWheel.podar(st.asigCruda);
            st.asig = r.asig;
            if (r.quitadas.length) RT.toast('Algunas porciones del link no estaban conectadas al centro y se vaciaron.');
            delete st.asigCruda;
        }
        const f = $('#fechaDatos');
        if (f && W.actualizado) f.textContent = W.actualizado;

        construirRueda();
        construirExtras();
        eventosGenerales();
        eventosRTC();
        cambio();
        abrirTab(tab);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
