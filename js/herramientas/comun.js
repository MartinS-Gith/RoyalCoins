/* =========================================================
   Herramientas RubinOT · utilidades compartidas
   Expone un único objeto global: window.RT
   ========================================================= */
(function () {
    'use strict';

    const NF0 = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 });
    const nfCache = {};
    const jsonCache = {};

    const RT = {};

    /* ---------- Vocaciones ---------- */
    RT.VOCACIONES = [
        { id: 'knight',   nombre: 'Knight',   promo: 'Elite Knight',    icon: 'bi-shield-shaded' },
        { id: 'paladin',  nombre: 'Paladin',  promo: 'Royal Paladin',   icon: 'bi-bullseye' },
        { id: 'sorcerer', nombre: 'Sorcerer', promo: 'Master Sorcerer', icon: 'bi-fire' },
        { id: 'druid',    nombre: 'Druid',    promo: 'Elder Druid',     icon: 'bi-snow' },
        { id: 'monk',     nombre: 'Monk',     promo: 'Exalted Monk',    icon: 'bi-hand-index-thumb' }
    ];
    RT.vocacion = (id) => RT.VOCACIONES.find(v => v.id === id) || null;

    /* Elementos del juego (nombres tal como aparecen en el cliente) */
    RT.ELEMENTOS = ['physical', 'fire', 'ice', 'energy', 'earth', 'death', 'holy', 'drown', 'lifedrain', 'manadrain'];
    RT.ELEMENTO_NOMBRE = {
        physical: 'Physical', fire: 'Fire', ice: 'Ice', energy: 'Energy', earth: 'Earth',
        death: 'Death', holy: 'Holy', drown: 'Drown', lifedrain: 'Life Drain', manadrain: 'Mana Drain'
    };
    RT.ELEMENTO_ICONO = {
        physical: 'bi-hammer', fire: 'bi-fire', ice: 'bi-snow', energy: 'bi-lightning-charge-fill',
        earth: 'bi-flower1', death: 'bi-moon-stars-fill', holy: 'bi-sun-fill', drown: 'bi-droplet-fill',
        lifedrain: 'bi-heart-pulse-fill', manadrain: 'bi-droplet-half'
    };
    /** Badge HTML de un elemento. extra: texto opcional (ej. "+10%"). */
    RT.elemento = function (el, extra) {
        const k = String(el || '').toLowerCase().replace(/\s+/g, '');
        const nombre = RT.ELEMENTO_NOMBRE[k] || el;
        const ic = RT.ELEMENTO_ICONO[k] ? `<i class="bi ${RT.ELEMENTO_ICONO[k]}"></i>` : '';
        return `<span class="rt-el rt-el-${k}">${ic}${RT.esc(nombre)}${extra ? ' ' + RT.esc(extra) : ''}</span>`;
    };

    /* ---------- Formato de números (estilo Chile: 1.234.567) ---------- */
    RT.fmt = function (n, dec) {
        if (n === null || n === undefined || isNaN(n)) return '–';
        if (!dec) return NF0.format(Math.round(n));
        if (!nfCache[dec]) nfCache[dec] = new Intl.NumberFormat('es-CL', { minimumFractionDigits: dec, maximumFractionDigits: dec });
        return nfCache[dec].format(n);
    };
    RT.gp = (n) => RT.fmt(n) + ' gp';
    RT.pct = (n, dec = 1) => RT.fmt(n, dec) + '%';

    /** Formato corto al estilo Tibia: 950, 12,5k, 3,2kk, 1,1kkk */
    RT.kk = function (n) {
        if (n === null || n === undefined || isNaN(n)) return '–';
        const s = n < 0 ? '-' : '';
        const a = Math.abs(n);
        if (a >= 1e9) return s + RT.fmt(a / 1e9, a >= 1e10 ? 1 : 2).replace(/,?0+$/, '') + 'kkk';
        if (a >= 1e6) return s + RT.fmt(a / 1e6, a >= 1e7 ? 1 : 2).replace(/,?0+$/, '') + 'kk';
        if (a >= 1e3) return s + RT.fmt(a / 1e3, a >= 1e4 ? 0 : 1).replace(/,0$/, '') + 'k';
        return s + RT.fmt(a);
    };

    /**
     * Lee un número escrito por un jugador o copiado del cliente:
     * "1,234,567"  "1.234.567"  "1.5kk"  "250k"  "2,5kk"  "-12,000"
     */
    RT.parseNum = function (txt) {
        if (typeof txt === 'number') return txt;
        if (txt === null || txt === undefined) return NaN;
        let s = String(txt).trim().toLowerCase().replace(/\s+/g, '').replace(/gp$/, '');
        if (!s) return NaN;
        let mult = 1;
        const m = s.match(/(k+)$/);
        if (m) { mult = Math.pow(1000, m[1].length); s = s.slice(0, -m[1].length); }
        const neg = s.startsWith('-');
        s = s.replace(/^[-+]/, '');
        if (mult > 1) {
            // Con sufijo k/kk el separador es decimal: 1.5kk o 1,5kk
            s = s.replace(',', '.');
        } else if (/^\d{1,3}([.,]\d{3})+$/.test(s)) {
            // Separadores de miles (cliente usa coma, en Chile se usa punto)
            s = s.replace(/[.,]/g, '');
        } else {
            s = s.replace(',', '.');
        }
        const v = parseFloat(s);
        if (isNaN(v)) return NaN;
        return (neg ? -1 : 1) * v * mult;
    };

    /* ---------- Texto ---------- */
    RT.esc = function (s) {
        return String(s === null || s === undefined ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    };
    /** Minúsculas y sin tildes, para buscar. */
    RT.norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
    /** "dragon lord" -> "Dragon Lord" */
    RT.titulo = (s) => String(s || '').replace(/\b([a-z])/g, (m) => m.toUpperCase());
    RT.slug = (s) => RT.norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

    /* ---------- Datos ---------- */
    /** Carga un JSON una sola vez (cache en memoria). */
    RT.loadJSON = function (url) {
        if (!jsonCache[url]) {
            jsonCache[url] = fetch(url, { cache: 'no-cache' }).then(r => {
                if (!r.ok) throw new Error('No se pudo cargar ' + url + ' (' + r.status + ')');
                return r.json();
            });
        }
        return jsonCache[url];
    };
    /** Datos compartidos de las herramientas */
    RT.data = (nombre) => RT.loadJSON('/data/herramientas/' + nombre + '.json');

    /* ---------- localStorage con prefijo ---------- */
    RT.store = {
        get(key, def) {
            try {
                const v = localStorage.getItem('rt:' + key);
                return v === null ? def : JSON.parse(v);
            } catch (e) { return def; }
        },
        set(key, val) {
            try { localStorage.setItem('rt:' + key, JSON.stringify(val)); } catch (e) { /* cuota llena o modo privado */ }
        },
        del(key) { try { localStorage.removeItem('rt:' + key); } catch (e) { /* nada */ } }
    };

    /* ---------- Estado compartible en la URL (#c=...) ---------- */
    RT.share = {
        encode(obj) {
            const json = JSON.stringify(obj);
            const b64 = btoa(unescape(encodeURIComponent(json)));
            return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        },
        decode(code) {
            try {
                let b64 = String(code).replace(/-/g, '+').replace(/_/g, '/');
                while (b64.length % 4) b64 += '=';
                return JSON.parse(decodeURIComponent(escape(atob(b64))));
            } catch (e) { return null; }
        },
        /** Lee el estado desde location.hash (#c=...) */
        read() {
            const m = location.hash.match(/[#&]c=([^&]+)/);
            return m ? RT.share.decode(m[1]) : null;
        },
        /** Devuelve una URL absoluta con el estado */
        url(obj) {
            return location.origin + location.pathname + '#c=' + RT.share.encode(obj);
        }
    };

    /* ---------- UI ---------- */
    RT.debounce = function (fn, ms = 200) {
        let t;
        return function (...args) { clearTimeout(t); t = setTimeout(() => fn.apply(this, args), ms); };
    };

    let toastEl, toastTimer;
    RT.toast = function (msg) {
        if (!toastEl) {
            toastEl = document.createElement('div');
            toastEl.className = 'rt-toast';
            toastEl.setAttribute('role', 'status');
            document.body.appendChild(toastEl);
        }
        toastEl.textContent = msg;
        toastEl.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
    };

    RT.copy = function (text, msg = 'Copiado al portapapeles') {
        const done = () => RT.toast(msg);
        if (navigator.clipboard && window.isSecureContext) {
            return navigator.clipboard.writeText(text).then(done).catch(() => fallback());
        }
        fallback();
        function fallback() {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); done(); } catch (e) { RT.toast('No se pudo copiar'); }
            ta.remove();
        }
    };

    /**
     * Grupo de botones de opción (.rt-chip / .rt-option con data-value).
     * multi=false: uno activo. Devuelve { get(), set(v) }.
     */
    RT.optionGroup = function (container, { multi = false, onChange } = {}) {
        const el = typeof container === 'string' ? document.querySelector(container) : container;
        const btns = () => [...el.querySelectorAll('[data-value]')];
        function paint(values) {
            btns().forEach(b => {
                const on = values.includes(b.dataset.value);
                b.classList.toggle('active', on);
                b.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
        }
        function current() {
            const v = btns().filter(b => b.classList.contains('active')).map(b => b.dataset.value);
            return multi ? v : (v[0] || null);
        }
        el.addEventListener('click', (e) => {
            const b = e.target.closest('[data-value]');
            if (!b || !el.contains(b) || b.disabled) return;
            let vals = multi ? current() : [];
            if (multi) {
                vals = vals.includes(b.dataset.value) ? vals.filter(x => x !== b.dataset.value) : vals.concat(b.dataset.value);
            } else {
                vals = [b.dataset.value];
            }
            paint(vals);
            if (onChange) onChange(current());
        });
        return {
            get: current,
            set(v) { paint(multi ? (v || []) : [v]); }
        };
    };

    /* ---------- Sprites ----------
       Las imágenes viven en /img/sprites/<tipo>/<Archivo>.gif (mismo nombre de archivo
       que en TibiaWiki, con espacios como "_"). Si no existe la imagen se muestra un
       cuadrito con las iniciales, así la herramienta funciona igual sin sprites. */
    RT.spriteFile = (name) => String(name || '').trim().replace(/\s+/g, '_').replace(/[\\/:*?"<>|]/g, '') + '.gif';
    RT.iniciales = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('');
    /**
     * @param name   nombre de la criatura o item (ej. "Dragon Lord")
     * @param tipo   'criaturas' | 'items' | 'outfits'
     * @param opts   { lg: bool, title: string, file: string (archivo exacto si se conoce) }
     */
    RT.sprite = function (name, tipo = 'criaturas', opts = {}) {
        const file = opts.file || RT.spriteFile(name);
        const cls = 'rt-sprite' + (opts.lg ? ' rt-sprite-lg' : '');
        const title = RT.esc(opts.title || name);
        return `<img class="${cls}" src="/img/sprites/${tipo}/${encodeURIComponent(file)}" alt="${title}" title="${title}" loading="lazy" decoding="async" data-rt-ini="${RT.esc(RT.iniciales(name))}">`;
    };
    // Reemplazo global de imágenes rotas por el cuadrito con iniciales
    document.addEventListener('error', function (e) {
        const img = e.target;
        if (!(img instanceof HTMLImageElement) || !img.classList.contains('rt-sprite')) return;
        const span = document.createElement('span');
        span.className = 'rt-sprite-fallback' + (img.classList.contains('rt-sprite-lg') ? ' rt-sprite-lg' : '');
        span.textContent = img.dataset.rtIni || '?';
        span.title = img.title || img.alt || '';
        img.replaceWith(span);
    }, true);

    /** Muestra un error amable dentro de un contenedor */
    RT.error = function (container, msg) {
        const el = typeof container === 'string' ? document.querySelector(container) : container;
        if (el) el.innerHTML = `<div class="rt-empty"><i class="bi bi-exclamation-triangle"></i>${RT.esc(msg || 'Algo falló al cargar los datos. Recarga la página.')}</div>`;
    };

    window.RT = RT;
})();
