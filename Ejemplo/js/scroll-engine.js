/* ============================================================================
   SCROLL WORLD · scroll-engine.js  (v2.0 · motor unificado y móvil-first)
   ----------------------------------------------------------------------------
   Motor de scroll-video: un <video> real scrubbeado por el scroll, con
   selección adaptativa desktop / mobile / portrait, capítulos, tarjetas,
   hotspots, velo oscuro y modal.

   ORDEN DE CARGA:
     GSAP + ScrollTrigger (opcional) → scroll-engine.js → main.js

   API:
     ScrollWorld.mount(selector|element, config) → instancia
     ScrollWorld.auto()                          → monta [data-scroll-world]
     ScrollWorld.destroyAll()                    → desmonta todo

   QA (window.__sw):
     __sw.goTo(i)        salta al capítulo i
     __sw.chapter()      índice del capítulo activo
     __sw.time()         { p, target, dur, ready }
     __sw.variant()      'desktop' | 'mobile' | 'portrait'
     __sw.source()       URL efectiva del video cargado
     __sw.chapters       array de capítulos
     __sw.setProgress(p) fuerza el progreso 0..1
   ========================================================================== */

(function (global) {
  'use strict';

  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  function resolveBase(cfgBase) {
    var docBase = (typeof document !== 'undefined' && document.baseURI) ? document.baseURI : '';
    if (!cfgBase) return docBase;
    var dir = String(cfgBase).replace(/\/+$/, '') + '/';
    try { return docBase ? new URL(dir, docBase).href : dir; } catch (e) { return dir; }
  }

  function resolveUrl(u, base) {
    if (!u) return '';
    if (/^(https?:|blob:|data:|\/)/i.test(u)) return u;
    if (!base) return u;
    try { return new URL(u, base).href; } catch (e) { return u; }
  }

  function clamp(x, a, b) {
    if (a === undefined) a = 0;
    if (b === undefined) b = 1;
    if (typeof x !== 'number' || isNaN(x)) return a;
    return Math.min(b, Math.max(a, x));
  }

  function smooth(x) { x = clamp(x); return x * x * (3 - 2 * x); }

  var INSTANCES = [];

  function mountScrollWorld(container, config) {
    if (!container) return null;
    config = config || {};
    var CH = config.chapters || [];
    if (!CH.length) return null;

    container.classList.add('sw-root');

    var reduce = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var isTouch = !!(
      (global.matchMedia && global.matchMedia('(hover: none) and (pointer: coarse)').matches) ||
      ('ontouchstart' in global) ||
      (global.navigator && global.navigator.maxTouchPoints > 0)
    );
    var isPortrait = false;
    var isMobileWidth = false;
    function detectEnv() {
      isPortrait = !!(global.matchMedia && global.matchMedia('(orientation: portrait) and (max-width: 900px)').matches);
      isMobileWidth = !!(global.matchMedia && global.matchMedia('(max-width: 900px)').matches);
    }
    detectEnv();
    var conn = global.navigator && (global.navigator.connection || global.navigator.mozConnection || global.navigator.webkitConnection);
    var isSlowNet = !!(conn && (conn.saveData || /^(slow-2g|2g|3g)$/.test(conn.effectiveType || '')));

    var SCREENS = config.scrollScreens || 6;
    var hasGSAP = !!(global.gsap && global.ScrollTrigger);
    var BASE = resolveBase(config.base);

    /* ────────────────────── Selección adaptativa de fuente ────────────────────── */
    function selectSource() {
      var alt = config.alternatives || config.alternativas || {};
      var chosen = {
        variant: 'desktop',
        src: config.source || '',
        poster: config.poster || config.posterFallback || ''
      };

      if (config.useResponsiveSource !== false) {
        if (isPortrait && alt.portrait && alt.portrait.src) {
          chosen = {
            variant: 'portrait',
            src: alt.portrait.src,
            poster: alt.portrait.poster || alt.portrait.posterFallback || chosen.poster
          };
        } else if ((isMobileWidth || isSlowNet) && alt.mobile && alt.mobile.src) {
          chosen = {
            variant: 'mobile',
            src: alt.mobile.src,
            poster: alt.mobile.poster || alt.mobile.posterFallback || chosen.poster
          };
        }
      }
      return chosen;
    }

    var selected = selectSource();
    var activeVariant = selected.variant;
    container.dataset.swVariant = activeVariant;

    /* ───────────────────────────── DOM ───────────────────────────── */
    var stage = container.querySelector('.sw-stage') || el('div', 'sw-stage');
    var video = container.querySelector('#tour-video') || container.querySelector('.sw-video');
    if (!video) {
      video = document.createElement('video');
      video.id = 'tour-video';
    }
    video.classList.add('sw-video');

    var posterUrl = resolveUrl(selected.poster, BASE);
    var srcUrl = resolveUrl(selected.src, BASE);
    if (posterUrl) video.setAttribute('poster', posterUrl);
    if (srcUrl) video.src = srcUrl;
    video.dataset.variant = activeVariant;
    video.muted = true;
    video.playsInline = true;
    video.preload = isSlowNet ? 'metadata' : 'auto';
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('preload', video.preload);
    video.setAttribute('aria-hidden', 'true');
    if (video.parentNode !== stage) stage.appendChild(video);

    var sky = el('div', 'sw-sky');
    var grad = el('div', 'sw-sky__grad');
    sky.appendChild(grad);

    var bar = el('div', 'sw-scrollbar');
    var barFill = el('span');
    bar.appendChild(barFill);

    var topbar = el('header', 'sw-topbar');
    if (config.brand) {
      var brand = el('a', 'sw-brand');
      brand.href = config.brand.href || '#';
      if (config.brand.logo) {
        var logo = document.createElement('img');
        logo.className = 'sw-brand__logo';
        logo.src = resolveUrl(config.brand.logo, BASE);
        logo.alt = config.brand.name || '';
        brand.appendChild(logo);
      } else if (config.brand.mark) {
        var mark = el('span', 'sw-brand__mark');
        mark.textContent = config.brand.mark;
        brand.appendChild(mark);
      }
      var nm = el('span', 'sw-brand__name');
      nm.textContent = config.brand.name || '';
      brand.appendChild(nm);
      topbar.appendChild(brand);
    }

    var chap = el('div', 'sw-chapter');
    var chapBtn = el('button', 'sw-chapter__btn');
    chapBtn.type = 'button';
    chapBtn.setAttribute('aria-haspopup', 'true');
    chapBtn.setAttribute('aria-expanded', 'false');
    var chapNum = el('span', 'sw-chapter__num');
    var chapLabel = el('span', 'sw-chapter__label');
    var chapChev = el('span', 'sw-chapter__chev');
    chapBtn.appendChild(chapNum);
    chapBtn.appendChild(chapLabel);
    chapBtn.appendChild(chapChev);
    var chapMenu = el('div', 'sw-chapter__menu');
    chap.appendChild(chapBtn);
    chap.appendChild(chapMenu);
    topbar.appendChild(chap);

    if (config.cta && config.cta.label) {
      var topCta = el('a', 'sw-topcta');
      topCta.href = config.cta.href || '#';
      topCta.textContent = config.cta.label;
      topbar.appendChild(topCta);
    }

    var veil = el('div', 'sw-veil');
    var copylayer = el('div', 'sw-copylayer');
    var hotlayer = el('div', 'sw-hotlayer');
    var route = el('div', 'sw-route');
    var hint = el('div', 'sw-hint');
    var hintText = el('span');
    hintText.textContent = config.hint || 'Deslizá para entrar';
    hint.appendChild(hintText);
    hint.appendChild(el('i'));
    var track = el('div', 'sw-track');

    [sky, bar, topbar, stage, veil, copylayer, hotlayer, route, hint, track].forEach(function (n) {
      container.appendChild(n);
    });

    /* ──────────────────── chapter copy / nav / pills ──────────────────── */
    var copyEls = [], copyOps = [], dots = [], menuBtns = [], pills = [];

    CH.forEach(function (c, i) {
      var card = el('article', 'sw-copy');
      card.style.setProperty('--sw-accent', c.accent || '');
      if (c.layout === 'center') card.classList.add('sw-copy--center');
      card.setAttribute('data-transition', c.transition || 'fade');

      var html = '';
      if (c.eyebrow) html += '<span class="sw-copy__eyebrow">' + esc(c.eyebrow) + '</span>';
      if (c.title) html += '<h2 class="sw-copy__title">' + esc(c.title) + '</h2>';
      if (c.body) html += '<p class="sw-copy__body">' + esc(c.body) + '</p>';
      if (c.specs && c.specs.length) {
        html += '<ul class="sw-specs">' + c.specs.map(function (s) {
          return '<li class="sw-spec"><span class="sw-spec__dot"></span>' + esc(s) + '</li>';
        }).join('') + '</ul>';
      }
      if (c.badges && c.badges.length) {
        html += '<ul class="sw-badges">' + c.badges.map(function (b) {
          return '<li>' + esc(b) + '</li>';
        }).join('') + '</ul>';
      }
      if (c.priceText || c.price) {
        var pVal = c.priceText ? c.priceText : ((c.priceCurrency ? c.priceCurrency + ' ' : '') + c.price);
        var pFrom = c.priceLabel || config.priceFrom || 'Desde';
        var pUnit = c.priceUnit || config.priceUnit || '/ noche';
        html += '<div class="sw-price"><span class="sw-price__from">' + esc(pFrom) + '</span>' +
          '<span class="sw-price__value">' + esc(pVal) + '</span>' +
          '<span class="sw-price__unit">' + esc(pUnit) + '</span></div>';
      }
      if (c.cta) {
        html += '<div class="sw-copy__cta">' +
          (c.cta.primary ? '<a class="sw-btn sw-btn--primary" href="' + esc(c.cta.primary.href || '#') + '">' + esc(c.cta.primary.label) + '</a>' : '') +
          (c.cta.secondary ? '<a class="sw-btn sw-btn--ghost" href="' + esc(c.cta.secondary.href || '#') + '">' + esc(c.cta.secondary.label) + '</a>' : '') +
          '</div>';
      }
      card.innerHTML = html;
      copylayer.appendChild(card);
      copyEls.push(card);
      copyOps.push(-1);

      var dot = el('button', 'sw-route__dot');
      dot.type = 'button';
      dot.style.setProperty('--sw-accent', c.accent || '');
      dot.innerHTML = '<span class="sw-route__label">' + esc(c.label || '') + '</span><i></i>';
      dot.addEventListener('click', function () { jumpTo(i); });
      route.appendChild(dot);
      dots.push(dot);

      var mb = el('button', 'sw-chapter__item');
      mb.type = 'button';
      mb.textContent = c.label || '';
      mb.style.setProperty('--sw-accent', c.accent || '');
      mb.addEventListener('click', function () { closeChapterMenu(); jumpTo(i); });
      chapMenu.appendChild(mb);
      menuBtns.push(mb);

      (c.hotspots || []).forEach(function (h) {
        var thumbSrc = h.thumb || (h.modal && (h.modal.imageMobile || h.modal.image));
        var hasAnchor = Array.isArray(h.anchor) && h.anchor.length > 0;
        if (hasAnchor || thumbSrc) {
          var pin = el('div', 'sw-pin');
          var beacon = el('button', 'sw-pin__beacon');
          beacon.type = 'button';
          beacon.setAttribute('aria-label', (h.doorHint ? h.doorHint + ' — ' : '') + (h.label || 'Ver ambiente'));
          beacon.innerHTML = '<span class="sw-pin__ring"></span><span class="sw-pin__core"></span>';

          var cardBtn = el('button', 'sw-pin__card');
          cardBtn.type = 'button';
          cardBtn.innerHTML =
            (thumbSrc
              ? '<span class="sw-pin__thumb"><img src="' + esc(resolveUrl(thumbSrc, BASE)) + '" alt="" loading="eager" />' +
                '<span class="sw-pin__zoom" aria-hidden="true">' +
                  '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14zm.5-7H9v2H7v1h2v2h1v-2h2V9h-2V7z"/></svg>' +
                '</span></span>'
              : '') +
            '<span class="sw-pin__meta">' +
              '<span class="sw-pin__tag">' + esc(h.doorHint || config.modalEyebrow || 'Ambiente oculto') + '</span>' +
              '<strong class="sw-pin__title">' + esc(h.label || 'Ver foto') + '</strong>' +
              '<span class="sw-pin__cta">Tocá para ampliar ↗</span>' +
            '</span>';

          var openIt = function (ev) { ev.stopPropagation(); openModal(h.modal); };
          beacon.addEventListener('click', openIt);
          cardBtn.addEventListener('click', openIt);

          pin.appendChild(beacon);
          pin.appendChild(cardBtn);
          hotlayer.appendChild(pin);
          pills.push({ el: pin, isPin: true, h: h, ci: i });
        } else {
          var pill = el('button', 'sw-pill');
          pill.type = 'button';
          pill.innerHTML = '<span class="sw-pill__plus">+</span><span>' + esc(h.label) + '</span>';
          pill.addEventListener('click', function (ev) { ev.stopPropagation(); openModal(h.modal); });
          hotlayer.appendChild(pill);
          pills.push({ el: pill, isPin: false, h: h, ci: i });
        }
      });
    });

    /* ───────────────────────────── modal ───────────────────────────── */
    var modal = el('div', 'sw-modal');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-hidden', 'true');
    modal.innerHTML =
      '<div class="sw-modal__backdrop"></div>' +
      '<div class="sw-modal__panel" role="document">' +
      '<button class="sw-modal__close" type="button" aria-label="' + esc(config.modalCloseLabel || 'Cerrar') + '">&times;</button>' +
      '<figure class="sw-modal__figure"><img alt="" decoding="async"></figure>' +
      '<div class="sw-modal__body">' +
      '<span class="sw-modal__eyebrow">' + esc(config.modalEyebrow || 'Detalle') + '</span>' +
      '<h3 class="sw-modal__title"></h3>' +
      '<ul class="sw-modal__specs"></ul>' +
      '</div></div>';
    container.appendChild(modal);

    var mImg = modal.querySelector('.sw-modal__figure img');
    var mTitle = modal.querySelector('.sw-modal__title');
    var mSpecs = modal.querySelector('.sw-modal__specs');
    var mClose = modal.querySelector('.sw-modal__close');
    var lastFocus = null;

    function openModal(data) {
      if (!data) return;
      lastFocus = document.activeElement;
      var primaryImg = (isMobileWidth && data.imageMobile) ? data.imageMobile : data.image;
      var fbImg = data.imageFallback ? resolveUrl(data.imageFallback, BASE) : '';
      mImg.onerror = fbImg ? function () { mImg.onerror = null; mImg.src = fbImg; } : null;
      mImg.src = resolveUrl(primaryImg, BASE);
      mImg.alt = data.title || '';
      mTitle.textContent = data.title || '';
      mSpecs.innerHTML = (data.specs || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
      modal.classList.add('is-open');
      modal.setAttribute('aria-hidden', 'false');
      document.documentElement.classList.add('sw-modal-open');
      mClose.focus();
    }

    function closeModal() {
      modal.classList.remove('is-open');
      modal.setAttribute('aria-hidden', 'true');
      document.documentElement.classList.remove('sw-modal-open');
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }

    mClose.addEventListener('click', closeModal);
    modal.querySelector('.sw-modal__backdrop').addEventListener('click', closeModal);
    function onModalKey(e) {
      if (!modal.classList.contains('is-open')) return;
      if (e.key === 'Escape') { closeModal(); return; }
      if (e.key === 'Tab') {
        var f = [mClose].concat(Array.prototype.slice.call(modal.querySelectorAll('a[href], button:not([disabled])')));
        var i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    }
    document.addEventListener('keydown', onModalKey);

    /* ── menú de capítulos: abre, cierra al elegir y al clickear afuera ── */
    function closeChapterMenu() {
      chap.classList.remove('is-open');
      chapBtn.setAttribute('aria-expanded', 'false');
    }

    function toggleChapterMenu() {
      var open = !chap.classList.contains('is-open');
      chap.classList.toggle('is-open', open);
      chapBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    chapBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      toggleChapterMenu();
    });

    function onPointerDown(e) { if (!chap.contains(e.target)) closeChapterMenu(); }
    function onDocClick(e) { if (!chap.contains(e.target)) closeChapterMenu(); }
    function onMenuKey(e) { if (e.key === 'Escape') closeChapterMenu(); }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onMenuKey);

    /* ─────────────────────────── timeline ─────────────────────────── */
    var duration = config.duration || 60;
    var ready = false;
    var activeChapter = -1;
    var proxy = { p: 0 };
    var st = null;

    function syncStageMetrics() {
      var tbH = topbar ? Math.round(topbar.getBoundingClientRect().height) : 58;
      var stRect = stage.getBoundingClientRect();
      container.style.setProperty('--sw-topbar-h', tbH + 'px');
      container.style.setProperty('--sw-stage-top', Math.round(stRect.top) + 'px');
      container.style.setProperty('--sw-stage-h', Math.round(stRect.height) + 'px');
      container.style.setProperty('--sw-stage-bottom', Math.round(stRect.bottom) + 'px');
    }

    video.addEventListener('loadedmetadata', function () {
      syncMetadata(); syncStageMetrics(); render(); if (st) st.refresh();
    });
    video.addEventListener('loadeddata', function () { syncMetadata(); render(); });
    video.addEventListener('canplay', function () { syncMetadata(); });
    video.addEventListener('error', function () {
      ready = false;
      stage.classList.add('sw-error');
    });

    function syncMetadata() {
      if (video.readyState >= 1 && isFinite(video.duration) && video.duration > 1) {
        duration = video.duration;
        ready = true;
        ensureSeekable();
      }
    }

    /* En desktop, si el servidor estático no responde Range, descarga Blob.
       En móviles/touch/redes lentas se omite para evitar OOM en Safari iOS. */
    var blobTried = false;
    function ensureSeekable() {
      if (blobTried) return;
      if (isMobileWidth || isTouch || isSlowNet) return;
      if (video.seekable.length && video.seekable.end(0) > 0.5) return;
      var s = video.currentSrc || video.src;
      if (!s || s.indexOf('blob:') === 0) return;
      blobTried = true;
      fetch(s)
        .then(function (r) { if (!r.ok) throw new Error('media ' + r.status); return r.blob(); })
        .then(function (blob) { video.src = URL.createObjectURL(blob); video.load(); })
        .catch(function () { /* file:// o sin CORS → fuente directa */ });
    }
    syncMetadata();

    function applyTime(p) {
      var t = clamp(p) * duration;
      if (ready && !video.seeking) {
        var delta = t - video.currentTime;
        if (Math.abs(delta) > 0.033) {
          try { video.currentTime = t; } catch (e) {}
        }
      }
      renderScene(t);
    }

    function renderScene(time) {
      var i = 0;
      for (var k = 0; k < CH.length; k++) if (time >= CH[k].videoStart) i = k;
      var c = CH[i];

      /* tarjetas flotantes */
      for (var n = 0; n < CH.length; n++) {
        var cc = CH[n];
        var sp = Math.max(cc.videoEnd - cc.videoStart, 0.001);
        var pp = clamp((time - cc.videoStart) / sp);
        var before = time < cc.videoStart;
        var after = n < CH.length - 1 && time > cc.videoEnd;
        var enter = cc.overlayEnter == null ? 0.1 : clamp(Number(cc.overlayEnter));
        var exit = cc.overlayExit == null ? 0.92 : clamp(Number(cc.overlayExit));
        var edge = 0.13;
        var eo = enter <= 0 ? 1 : smooth((pp - enter) / edge);
        var xo = exit >= 1 ? 1 : smooth((exit - pp) / edge);
        var op = (before || after || exit <= enter) ? 0 : Math.min(eo, xo);

        if (op === 0 && copyOps[n] === 0) continue;
        copyOps[n] = op;
        copyEls[n].style.opacity = op.toFixed(3);
        copyEls[n].style.pointerEvents = op > 0.55 ? 'auto' : 'none';
        applyTransition(copyEls[n], cc.transition, pp, op);
      }

      /* píldoras / pins espaciales de hotspots */
      for (var p = 0; p < pills.length; p++) {
        var pill = pills[p];
        var vis = 0;
        if (pill.ci === i) {
          var a = pill.h.from, b = pill.h.to;
          var fade = 0.45;
          var hIn = smooth((time - a) / fade);
          var hOut = smooth((b - time) / fade);
          vis = Math.min(hIn, hOut);
        }
        if (pill.isPin && pill.h.anchor && pill.h.anchor.length) {
          var ptsA = pill.h.anchor;
          var ax = ptsA[0].x, ay = ptsA[0].y;
          if (time >= ptsA[ptsA.length - 1].t) {
            ax = ptsA[ptsA.length - 1].x; ay = ptsA[ptsA.length - 1].y;
          } else if (time > ptsA[0].t) {
            for (var ka = 0; ka < ptsA.length - 1; ka++) {
              if (time >= ptsA[ka].t && time <= ptsA[ka + 1].t) {
                var spanA = ptsA[ka + 1].t - ptsA[ka].t;
                var fracA = spanA > 0 ? smooth((time - ptsA[ka].t) / spanA) : 0;
                ax = ptsA[ka].x + (ptsA[ka + 1].x - ptsA[ka].x) * fracA;
                ay = ptsA[ka].y + (ptsA[ka + 1].y - ptsA[ka].y) * fracA;
                break;
              }
            }
          }
          pill.el.style.setProperty('--pin-x', ax.toFixed(2) + '%');
          pill.el.style.setProperty('--pin-y', ay.toFixed(2) + '%');
          pill.el.style.setProperty('--pin-y-num', (ay / 100).toFixed(4));
          pill.el.classList.toggle('is-right', ax <= 64);
          pill.el.classList.toggle('is-left', ax > 64);
        }
        pill.el.style.opacity = vis.toFixed(3);
        pill.el.style.pointerEvents = vis > 0.45 ? 'auto' : 'none';
        pill.el.classList.toggle('is-on', vis > 0.45);
      }

      /* velo oscuro interpolado por tiempo de video */
      var vop = 0;
      var pts = c.veil;
      if (pts && pts.length) {
        if (time <= pts[0].t) vop = pts[0].o;
        else if (time >= pts[pts.length - 1].t) vop = pts[pts.length - 1].o;
        else {
          for (var q = 0; q < pts.length - 1; q++) {
            if (time >= pts[q].t && time <= pts[q + 1].t) {
              var sp2 = pts[q + 1].t - pts[q].t;
              var k2 = sp2 > 0 ? (time - pts[q].t) / sp2 : 0;
              k2 = k2 * k2 * (3 - 2 * k2);
              vop = pts[q].o + (pts[q + 1].o - pts[q].o) * k2;
              break;
            }
          }
        }
      }
      veil.style.opacity = vop.toFixed(3);
      veil.classList.toggle('is-on', vop > 0.002);

      /* estado del capítulo activo */
      if (i !== activeChapter) {
        activeChapter = i;
        chapNum.textContent = pad(i + 1) + ' / ' + pad(CH.length);
        chapLabel.textContent = c.label || '';
        copyEls.forEach(function (n2, ix) { n2.classList.toggle('is-active', ix === i); });
        dots.forEach(function (d, ix) { d.classList.toggle('is-active', ix === i); });
        menuBtns.forEach(function (m, ix) { m.classList.toggle('is-active', ix === i); });
        container.style.setProperty('--sw-accent', c.accent || '');
        if (config.onChapterChange) config.onChapterChange(i, c);
      }
    }

    function getUsableScroll() {
      return Math.max(1, (track.offsetHeight || (SCREENS * global.innerHeight)) - global.innerHeight);
    }

    function getVideoSpan() {
      return Math.max(1, getUsableScroll() * 0.82);
    }

    function syncChrome() {
      var y = global.scrollY || 0;
      var usable = getUsableScroll();
      barFill.style.transform = 'scaleX(' + clamp(y / usable).toFixed(4) + ')';
      var past = y > usable;
      // Al salir del hold final hacia #nocturno, desvanecer suave copylayer para evitar solapamientos
      var fadeProgress = y <= usable ? 0 : clamp((y - usable) / (0.28 * global.innerHeight));
      copylayer.style.opacity = (1 - fadeProgress).toFixed(3);
      copylayer.style.pointerEvents = fadeProgress > 0.65 ? 'none' : 'none';
      hotlayer.style.opacity = (1 - fadeProgress).toFixed(3);
      route.style.opacity = past ? '0' : '1';
      route.style.pointerEvents = past ? 'none' : 'auto';
      var hintOp = (past || proxy.p > 0.02) ? 0 : clamp(1 - y / (0.32 * global.innerHeight));
      hint.style.opacity = hintOp.toFixed(3);
      hint.style.pointerEvents = hintOp > 0.2 ? 'auto' : 'none';
    }

    function render() {
      applyTime(proxy.p);
      syncChrome();
    }

    function applyTransition(card, kind, pr, op) {
      if (reduce) { card.style.transform = 'none'; card.style.filter = 'none'; return; }
      if (isPortrait || isMobileWidth) {
        card.style.transform = 'translateY(' + ((1 - op) * 14).toFixed(1) + 'px)';
        card.style.filter = 'none';
        return;
      }
      var t = clamp(pr);
      switch (kind) {
        case 'slide-up':
          card.style.transform = 'translateY(' + ((1 - op) * 6 + (0.5 - t) * 2).toFixed(2) + 'vh)';
          card.style.filter = 'none'; break;
        case 'lateral':
          card.style.transform = 'translateX(' + ((1 - op) * -4 + (0.5 - t) * 3).toFixed(2) + 'vw)';
          card.style.filter = 'none'; break;
        case 'blur':
          if (isTouch) {
            card.style.transform = 'translateY(' + ((1 - op) * 2.5).toFixed(2) + 'vh)';
            card.style.filter = 'none';
          } else {
            card.style.transform = 'none';
            card.style.filter = 'blur(' + ((1 - op) * 7).toFixed(2) + 'px)';
          }
          break;
        case 'progressive':
          card.style.transform = 'translateX(' + ((1 - op) * -3 + (0.5 - t) * 2).toFixed(2) + 'vw)';
          card.style.filter = 'none'; break;
        case 'veil':
          card.style.transform = 'translateY(' + ((1 - op) * 3).toFixed(2) + 'vh)';
          card.style.filter = 'none'; break;
        case 'scale':
          card.style.transform = 'scale(' + (0.955 + op * 0.045 + (t - 0.5) * 0.02).toFixed(4) + ')';
          card.style.filter = 'none'; break;
        default:
          card.style.transform = 'scale(' + (0.99 + op * 0.01).toFixed(4) + ')';
          card.style.filter = 'none';
      }
    }

    /* ─────────────────────── layout & navigation ─────────────────────── */
    function layout() {
      track.style.height = Math.round(SCREENS * global.innerHeight) + 'px';
      syncStageMetrics();
    }

    function jumpTo(i) {
      var c = CH[i];
      if (!c) return;
      var span = Math.max(c.videoEnd - c.videoStart, 0.001);
      var t = (i === CH.length - 1)
        ? Math.min(duration, c.videoStart + span * 0.72)
        : (c.videoStart + Math.min(2, span * 0.35));
      var top = track.getBoundingClientRect().top + global.scrollY;
      var y = top + (t / Math.max(duration, 0.001)) * getVideoSpan();
      global.scrollTo({ top: y, behavior: reduce ? 'auto' : 'smooth' });
    }

    /* ───────────────────────── scrub ───────────────────────── */
    var tween = null;
    if (hasGSAP) {
      global.gsap.registerPlugin(global.ScrollTrigger);
      global.ScrollTrigger.config({ ignoreMobileResize: true });
      tween = global.gsap.to(proxy, {
        p: 1,
        ease: 'none',
        onUpdate: render,
        scrollTrigger: {
          trigger: track,
          start: 'top top',
          end: function () { return '+=' + getVideoSpan(); },
          scrub: reduce ? true : 0.5,
          invalidateOnRefresh: true,
          onUpdate: render,
          onRefresh: render
        }
      });
      st = global.ScrollTrigger.getAll().filter(function (x) { return x.trigger === track; })[0] || null;
      global.addEventListener('scroll', syncChrome, { passive: true });
    } else {
      var onScroll = function () {
        proxy.p = clamp((global.scrollY || 0) / getVideoSpan());
        render();
      };
      global.addEventListener('scroll', onScroll, { passive: true });
    }

    var lastW = global.innerWidth;
    var lastPortrait = global.innerHeight > global.innerWidth;
    function onResize() {
      var w = global.innerWidth;
      var port = global.innerHeight > global.innerWidth;
      if (isTouch && Math.abs(w - lastW) <= 20 && port === lastPortrait) return;
      lastW = w;
      lastPortrait = port;
      detectEnv();
      var next = selectSource();
      if (next.variant !== activeVariant && next.src) {
        var prevTime = proxy.p * duration;
        activeVariant = next.variant;
        container.dataset.swVariant = activeVariant;
        video.dataset.variant = activeVariant;
        var np = resolveUrl(next.poster, BASE);
        var ns = resolveUrl(next.src, BASE);
        if (np) video.setAttribute('poster', np);
        if (ns && video.src !== ns) {
          ready = false;
          video.addEventListener('loadedmetadata', function onSwap() {
            video.removeEventListener('loadedmetadata', onSwap);
            syncMetadata();
            if (ready && prevTime > 0) {
              try { video.currentTime = clamp(prevTime / Math.max(duration, 1)) * duration; } catch (e) {}
            }
            syncStageMetrics();
            render();
          });
          video.src = ns;
          video.load();
        }
      }
      layout();
      syncStageMetrics();
      render();
      if (global.ScrollTrigger) global.ScrollTrigger.refresh();
    }
    global.addEventListener('resize', onResize);
    global.addEventListener('orientationchange', onResize);
    global.addEventListener('load', function () {
      layout();
      syncStageMetrics();
      render();
      if (global.ScrollTrigger) global.ScrollTrigger.refresh();
    });

    if (global.requestAnimationFrame) {
      global.requestAnimationFrame(function () { syncStageMetrics(); });
    }

    /* iOS necesita un gesto antes de pintar un video muteado */
    var userReady = false;
    function prime() {
      if (userReady || reduce) return;
      userReady = true;
      try {
        var pr = video.play();
        if (pr && pr.then) pr.then(function () { try { video.pause(); } catch (e) {} }).catch(function () {});
      } catch (e) {}
    }
    global.addEventListener('pointerdown', prime, { once: true, passive: true });
    global.addEventListener('touchstart', prime, { once: true, passive: true });

    layout();

    var api = {
      goTo: function (i) { jumpTo(i); },
      chapter: function () { return activeChapter; },
      time: function () { return { p: proxy.p, target: proxy.p * duration, dur: duration, ready: ready }; },
      variant: function () { return activeVariant; },
      source: function () { return video.currentSrc || video.src; },
      chapters: CH,
      setProgress: function (p) { proxy.p = clamp(p); render(); },
      openModal: openModal,
      destroy: function () { instance.destroy(); }
    };

    var instance = {
      container: container,
      video: video,
      api: api,
      destroy: function () {
        if (tween && tween.scrollTrigger && tween.scrollTrigger.kill) tween.scrollTrigger.kill();
        if (tween && tween.kill) tween.kill();
        global.removeEventListener('resize', onResize);
        global.removeEventListener('orientationchange', onResize);
        global.removeEventListener('scroll', syncChrome);
        document.removeEventListener('pointerdown', onPointerDown);
        document.removeEventListener('click', onDocClick);
        document.removeEventListener('keydown', onMenuKey);
        document.removeEventListener('keydown', onModalKey);
        [sky, bar, topbar, veil, copylayer, hotlayer, route, hint, track, modal].forEach(function (n) {
          if (n && n.parentNode) n.parentNode.removeChild(n);
        });
        if (global.__sw && global.__sw === api) {
          try { delete global.__sw; } catch (e) { global.__sw = undefined; }
        }
      }
    };

    global.__sw = api;
    INSTANCES.push(instance);
    return instance;
  }

  function mount(target, config) {
    var node = typeof target === 'string' ? document.querySelector(target) : target;
    if (!node) return null;
    return mountScrollWorld(node, config || {});
  }

  function auto() {
    var nodes = document.querySelectorAll('[data-scroll-world],[data-scroll-world-src]');
    Array.prototype.forEach.call(nodes, function (node) {
      if (node.__swMounted) return;
      node.__swMounted = true;
      var cfg = null;
      var raw = node.getAttribute('data-scroll-world');
      var src = node.getAttribute('data-scroll-world-src');
      if (raw) {
        try { cfg = JSON.parse(raw); } catch (e) { cfg = null; }
      } else if (src) {
        fetch(src).then(function (r) { return r.json(); }).then(function (d) {
          mount(node, adapt(d));
        }).catch(function (e) {
          if (global.console) console.error('[ScrollWorld] no se pudo cargar ' + src, e);
        });
        return;
      } else if (global.SCROLL_WORLD_CONFIG) {
        cfg = global.SCROLL_WORLD_CONFIG;
      }
      if (cfg) mount(node, adapt(cfg));
    });
  }

  function adapt(d) {
    if (!d) return {};
    if (d.scrollWorld && d.scrollWorld.chapters) {
      var ui = d.ui || {};
      return {
        source: d.video && d.video.src,
        poster: d.video && d.video.poster,
        posterFallback: d.video && d.video.posterFallback,
        alternatives: d.video && (d.video.alternativas || d.video.alternatives),
        duration: d.video && d.video.duracion,
        scrollScreens: (d.video && d.video.scrollScreens) || 6,
        hint: d.scrollWorld.hint,
        brand: d.marca ? {
          name: d.marca.nombre,
          mark: d.marca.monograma,
          logo: d.marca.logo || null,
          href: '#top'
        } : null,
        cta: ui.topCta || { label: 'Reservar', href: '#cotizador' },
        modalEyebrow: ui.modalEyebrow,
        modalCloseLabel: ui.modalCloseLabel,
        priceFrom: ui.priceFrom,
        priceUnit: ui.priceUnit,
        chapters: d.scrollWorld.chapters
      };
    }
    return d;
  }

  function destroyAll() {
    INSTANCES.slice().forEach(function (i) { try { i.destroy(); } catch (e) {} });
    INSTANCES.length = 0;
  }

  global.ScrollWorld = {
    mount: mount,
    auto: auto,
    destroyAll: destroyAll,
    adapt: adapt,
    version: '2.0.0'
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', auto);
  } else {
    auto();
  }
})(typeof window !== 'undefined' ? window : this);
