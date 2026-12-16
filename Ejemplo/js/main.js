/* ============================================================================
   PLANTILLA COMPLEJOS — main.js (v2.0 · 100% data-driven)
   ----------------------------------------------------------------------------
   · Carga config/client_data.json por fetch (o respaldo window.CLIENT_DATA).
   · Inyecta tema (paleta y tipografías) desde client_data.tema.
   · Renderiza las secciones de la landing (incluyendo #galeria antes de #cotizador).
   · Monta el motor unificado window.ScrollWorld desde js/scroll-engine.js.
   · Expone utilidades globales en window.ClientUtils para cotizador.js y QA.
   ========================================================================== */

(function () {
  'use strict';

  var DATA = null;

  /* ════════════════════════════════════════════════ utilidades ═══════ */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function altLabel(full, short) {
    if (!short) return esc(full);
    return '<span class="pb-alt__full">' + esc(full) + '</span>' +
           '<span class="pb-alt__short">' + esc(short) + '</span>';
  }

  function multiline(txt) {
    return esc(txt).replace(/\n/g, '<br />');
  }

  function formatMoney(amount, currency) {
    var cur = String(currency || (DATA && DATA.contacto && DATA.contacto.moneda) || 'USD').toUpperCase();
    var num = Number(amount);
    if (!isFinite(num)) return cur + ' —';
    var hasDec = Math.abs(num % 1) > 0.001;
    var formatted = num.toLocaleString('es-AR', {
      minimumFractionDigits: hasDec ? 2 : 0,
      maximumFractionDigits: hasDec ? 2 : 0
    });
    if (cur === 'ARS') return '$ ' + formatted;
    if (cur === 'USD') return 'USD ' + formatted;
    return cur + ' ' + formatted;
  }

  function minPriceUnit(d) {
    var list = (d && d.unidades) || [];
    if (!list.length) return null;
    var best = list[0];
    for (var i = 1; i < list.length; i++) {
      if (Number(list[i].precioNoche) < Number(best.precioNoche)) best = list[i];
    }
    return best;
  }

  function sanitizeHtml(html) {
    if (html == null) return '';
    var tpl = document.createElement('template');
    tpl.innerHTML = String(html);
    var ALLOWED = { STRONG: 1, B: 1, EM: 1, I: 1, BR: 1 };
    function clean(parent) {
      var children = Array.prototype.slice.call(parent.childNodes);
      children.forEach(function (node) {
        if (node.nodeType === 3) return;
        if (node.nodeType !== 1) { parent.removeChild(node); return; }
        var tag = node.tagName.toUpperCase();
        if (!ALLOWED[tag]) {
          if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'OBJECT' || tag === 'EMBED') {
            parent.removeChild(node);
            return;
          }
          clean(node);
          while (node.firstChild) parent.insertBefore(node.firstChild, node);
          parent.removeChild(node);
          return;
        }
        while (node.attributes.length) node.removeAttribute(node.attributes[0].name);
        clean(node);
      });
    }
    clean(tpl.content);
    return tpl.innerHTML;
  }

  function pictureHtml(src, fallback, mobileSrc, alt, cls, lazy) {
    var sources = '';
    if (mobileSrc) {
      sources += '<source media="(max-width: 760px)" srcset="' + esc(mobileSrc) + '" type="image/webp" />';
    }
    if (src && /\.webp(\?|$)/i.test(src)) {
      sources += '<source srcset="' + esc(src) + '" type="image/webp" />';
    }
    var imgSrc = fallback || src || '';
    var attrs = (cls ? ' class="' + esc(cls) + '"' : '') +
      ' src="' + esc(imgSrc) + '" alt="' + esc(alt || '') + '"' +
      (lazy !== false ? ' loading="lazy"' : '') + ' decoding="async"';
    return '<picture>' + sources + '<img' + attrs + ' /></picture>';
  }

  function trackEvent(name, params) {
    if (!DATA || !DATA.analytics || !DATA.analytics.enabled) return;
    try { if (typeof window.gtag === 'function') window.gtag('event', name, params || {}); } catch (e) {}
    try { if (typeof window.fbq === 'function') window.fbq('trackCustom', name, params || {}); } catch (e) {}
  }

  function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255);
  }

  window.ClientUtils = {
    esc: esc,
    formatMoney: formatMoney,
    minPriceUnit: minPriceUnit,
    sanitizeHtml: sanitizeHtml,
    pictureHtml: pictureHtml,
    trackEvent: trackEvent
  };

  /* ═══════════════════════════════════════ carga de configuración ═══════ */
  function loadConfig(done) {
    var url = 'config/client_data.json';
    if (location.protocol === 'file:') { fallback(); return; }
    fetch(url, { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) { DATA = d; done(d); })
      .catch(fallback);

    function fallback() {
      if (window.CLIENT_DATA) { DATA = window.CLIENT_DATA; done(DATA); return; }
      document.body.innerHTML =
        '<div style="padding:48px;font-family:system-ui;color:#F8FAFC;background:#0F172A">' +
        '<h1 style="font-weight:600">No se pudo cargar la configuración</h1>' +
        '<p style="opacity:.7">Esperaba <code>config/client_data.json</code> (o el respaldo ' +
        '<code>config/client_data.js</code>). Abrí el sitio con un servidor local ' +
        '(por ejemplo <code>python tools/serve.py</code>).</p></div>';
    }
  }

  /* ══════════════════════════════════════════ head / tema / analytics ═══ */
  function applyTheme(d) {
    var tema = d.tema || {};
    var pal = tema.paleta || {};
    var tip = tema.tipografia || {};
    var root = document.documentElement.style;

    var map = {
      '--ink': pal.bg,
      '--ink-2': pal.bg2,
      '--ink-3': pal.bg3,
      '--ink-deep': pal.bgDeep,
      '--bone': pal.ink,
      '--sand': pal.sand,
      '--gold': pal.accent,
      '--sage': pal.accentSecondary,
      '--sage-light': pal.accentSecondaryLight,
      '--glass': pal.glass,
      '--menu-bg': pal.menuBg,
      '--display': tip.display,
      '--body': tip.body,
      '--sw-bg': pal.bg,
      '--sw-ink': pal.ink,
      '--sw-ink-soft': pal.sand,
      '--sw-accent': pal.accent,
      '--sw-accent-2': pal.accentSecondary,
      '--sw-menu-bg': pal.menuBg,
      '--sw-font-display': tip.display,
      '--sw-font-body': tip.body
    };
    Object.keys(map).forEach(function (k) {
      if (map[k]) root.setProperty(k, map[k]);
    });

    var goldRgb = hexToRgb(pal.accent);
    var sageRgb = hexToRgb(pal.accentSecondary);
    var inkRgb = hexToRgb(pal.bg);
    var inkDeepRgb = hexToRgb(pal.bgDeep);
    var ink3Rgb = hexToRgb(pal.bg3);
    if (goldRgb) root.setProperty('--gold-rgb', goldRgb);
    if (sageRgb) root.setProperty('--sage-rgb', sageRgb);
    if (inkRgb) root.setProperty('--ink-rgb', inkRgb);
    if (inkDeepRgb) root.setProperty('--ink-deep-rgb', inkDeepRgb);
    if (ink3Rgb) root.setProperty('--ink-3-rgb', ink3Rgb);

    var fontLink = document.getElementById('theme-fonts');
    if (fontLink && tip.googleFontsUrl) fontLink.href = tip.googleFontsUrl;
  }

  function renderHead(d) {
    applyTheme(d);
    document.title = (d.marca && (d.marca.seoTitle || d.marca.titulo)) || 'Complejo';
    var desc = document.querySelector('meta[name="description"]');
    if (desc) desc.setAttribute('content', (d.marca && d.marca.seoDescription) || '');
    var pal = (d.tema && d.tema.paleta) || {};
    var themeColor = (d.marca && d.marca.themeColor) || pal.bg || '#0F172A';
    var theme = document.querySelector('meta[name="theme-color"]');
    if (theme) theme.setAttribute('content', themeColor);

    var mono = (d.marca && d.marca.monograma) || ((d.marca && d.marca.nombre) ? d.marca.nombre.slice(0, 2) : '');
    if (mono) {
      var bgHex = encodeURIComponent(pal.bg || '#0F172A');
      var accHex = encodeURIComponent(pal.accent || '#C9A66B');
      var svg = '%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 32 32\'%3E' +
        '%3Crect width=\'32\' height=\'32\' rx=\'7\' fill=\'' + bgHex + '\'/%3E' +
        '%3Ctext x=\'16\' y=\'22\' font-family=\'Georgia,serif\' font-size=\'14\' fill=\'' + accHex + '\' ' +
        'text-anchor=\'middle\'%3E' + esc(mono) + '%3C/text%3E%3C/svg%3E';
      var icon = document.querySelector('link[rel="icon"]');
      if (icon) icon.setAttribute('href', 'data:image/svg+xml,' + svg);
    }

    initAnalytics(d);
  }

  function initAnalytics(d) {
    var a = d.analytics;
    if (!a || !a.enabled || location.protocol === 'file:') return;
    if (a.ga4Id) {
      var s = document.createElement('script');
      s.async = true;
      s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(a.ga4Id);
      document.head.appendChild(s);
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag('js', new Date());
      window.gtag('config', a.ga4Id);
    }
  }

  /* ══════════════════════════════════════════════ 1 · NOCTURNO ═══════ */
  function renderNocturno(d) {
    var sec = $('#nocturno');
    var n = d.landing && d.landing.nocturno;
    if (!sec || !n || n.enabled === false) { if (sec) sec.hidden = true; return; }
    sec.hidden = false;
    sec.setAttribute('aria-labelledby', 'nocturno-title');
    sec.innerHTML =
      '<figure class="night__figure">' +
        pictureHtml(n.imagen, n.imagenFallback, n.imagenMobile, n.alt || '', '', true) +
      '</figure>' +
      '<div class="night__scrim"></div>' +
      '<div class="night__inner">' +
        '<span class="kicker">' + esc(n.kicker) + '</span>' +
        '<h2 class="night__title" id="nocturno-title">' + multiline(n.titulo) + '</h2>' +
        '<p class="night__lead">' + multiline(n.bajada) + '</p>' +
        '<ul class="metrics">' +
          (n.metricas || []).map(function (m) {
            return '<li class="metric"><span class="metric__value">' + esc(m.valor) + '</span>' +
                   '<span class="metric__label">' + esc(m.label) + '</span></li>';
          }).join('') +
        '</ul>' +
      '</div>';
  }

  /* ══════════════════════════════════════════════ 2 · PLANOS ═══════ */
  function renderPlanos(d) {
    var sec = $('#planos');
    var p = d.landing && d.landing.planos;
    if (!sec || !p || p.enabled === false) { if (sec) sec.hidden = true; return; }
    sec.hidden = false;
    var ui = d.ui || {};
    sec.setAttribute('aria-labelledby', 'planos-title');
    var html =
      '<div class="shell">' +
        '<header class="sec-head">' +
          '<span class="kicker">' + esc(p.kicker) + '</span>' +
          '<h2 class="sec-title" id="planos-title">' + esc(p.titulo) + '</h2>' +
          '<p class="sec-lead">' + esc(p.bajada) + '</p>' +
        '</header>' +
        '<div class="tabs" role="tablist" aria-label="' + esc(ui.ariaPlanosTabs || 'Niveles del complejo') + '">' +
          (p.niveles || []).map(function (n, i) {
            return '<button class="tab' + (i === 0 ? ' is-active' : '') + '" role="tab" id="tab-' + esc(n.id) + '"' +
              ' aria-selected="' + (i === 0 ? 'true' : 'false') + '" aria-controls="plan-' + esc(n.id) + '"' +
              ' data-plan="' + esc(n.id) + '">' + esc(n.etiqueta) + '</button>';
          }).join('') +
        '</div>';

    (p.niveles || []).forEach(function (n, i) {
      var viz = n.tipo === 'grid'
        ? '<div class="plan__viz" id="viz-' + esc(n.id) + '"></div>'
        : '<div class="plan__viz"><img class="plan__svg" src="' + esc(n.imagen) + '" alt="' + esc(n.alt || n.etiqueta) + '" loading="lazy" /></div>';
      html +=
        '<div class="plan' + (i === 0 ? ' is-active' : '') + '" id="plan-' + esc(n.id) + '" role="tabpanel"' +
          ' aria-labelledby="tab-' + esc(n.id) + '"' + (i === 0 ? '' : ' hidden') + '>' +
          viz +
          '<div class="plan__list">' +
            '<h3 class="plan__title">' + esc(n.titulo || n.etiqueta) + '</h3>' +
            '<p class="plan__lead">' + esc(n.bajada || '') + '</p>' +
            '<ul class="checklist">' +
              (n.lista || []).map(function (it, idx) {
                var thumb = it.modal && (it.modal.imageMobile || it.modal.image);
                var btnHtml = it.modal
                  ? '<button type="button" class="plan__photo-btn" data-plan-idx="' + esc(n.id) + '" data-item-idx="' + idx + '">' +
                      (thumb ? '<img src="' + esc(thumb) + '" alt="" loading="lazy" />' : '') +
                      '<span>Ver foto ↗</span>' +
                    '</button>'
                  : '';
                return '<li' + (it.modal ? ' class="has-photo"' : '') + (it.ambiente ? ' data-room="' + esc(it.ambiente) + '"' : '') + '>' +
                  '<span>' + esc(it.texto) + '</span>' + btnHtml + '</li>';
              }).join('') +
            '</ul>' +
          '</div>' +
        '</div>';
    });
    html += '</div>';
    sec.innerHTML = html;

    (p.niveles || []).forEach(function (n) {
      if (n.tipo !== 'grid' || !d.planos) return;
      var grid = d.planos[n.gridKey] || (n.id === 'pb' ? d.planos.plantaBaja : d.planos[n.id]);
      if (!grid) return;
      var host = $('#viz-' + n.id);
      if (host) host.appendChild(buildPlanGrid(grid, n, ui));
    });
  }

  function buildPlanGrid(pb, levelCfg, ui) {
    var plan = el('div', pb.compact ? 'pbplan pbplan--compact' : 'pbplan');
    plan.setAttribute('role', 'group');
    plan.setAttribute('aria-label', (levelCfg && levelCfg.titulo) || (ui && ui.ariaPlantaBaja) || 'Plano interactivo');
    var rel = (levelCfg && levelCfg.relacion) || d_plano_relacion(pb);
    if (rel) plan.style.aspectRatio = rel;
    if (pb.filasRaiz) plan.style.gridTemplateRows = pb.filasRaiz;

    var house = null;
    (pb.franjas || []).forEach(function (fr) {
      var band = el('div', 'pbband pbband--' + fr.clase);
      if (fr.altura) band.style.flex = fr.altura + ' 1 0';
      var cols = (fr.columnas || []).map(function (c) {
        return (typeof c.ancho === 'number') ? c.ancho + 'fr' : (c.ancho || '1fr');
      });
      band.style.gridTemplateColumns = cols.join(' ');

      (fr.columnas || []).forEach(function (c) { band.appendChild(buildRoom(c)); });

      if (fr.casa) {
        if (!house) { house = el('div', 'pbhouse'); plan.appendChild(house); }
        house.appendChild(band);
      } else {
        plan.appendChild(band);
      }
    });
    if (pb.orientacion) {
      var orient = el('div', 'pborient');
      orient.setAttribute('aria-hidden', 'true');
      orient.textContent = pb.orientacion;
      plan.appendChild(orient);
    }
    return plan;
  }

  function d_plano_relacion(pb) {
    var lv = DATA && DATA.landing && DATA.landing.planos && DATA.landing.planos.niveles;
    if (!lv) return null;
    for (var i = 0; i < lv.length; i++) if (lv[i].id === pb.id) return lv[i].relacion || null;
    return null;
  }

  function buildRoom(c) {
    if (c.mitades && c.mitades.length) {
      var cell = el('div', c.apilada ? 'pbcell pbcell--stack' : 'pbcell pbcell--split');
      c.mitades.forEach(function (m) { cell.appendChild(buildRoom(m)); });
      return cell;
    }
    var room = el('div', 'pbroom');
    if (c.tono && c.tono !== 'neutro') room.classList.add('pbroom--' + c.tono);
    if (c.textura === 'agua') room.classList.add('pbroom--pileta');
    if (c.textura === 'verde') room.classList.add('pbroom--parque');
    if (c.icono === 'escalera') room.classList.add('pbroom--escalera');
    if (c.icono === 'puerta') room.classList.add('pbroom--puerta');
    if (c.modal) {
      room.classList.add('pbroom--hasmodal');
      room._modalData = c.modal;
      room.setAttribute('data-has-modal', '1');
    }
    room.setAttribute('data-room', c.ambiente || '');
    room.setAttribute('tabindex', '0');
    room.setAttribute('role', 'button');
    room.setAttribute('aria-label', (c.nombre || '') + (c.sub ? ' — ' + c.sub : '') + (c.modal ? ' (clic para ver foto)' : ''));

    var inner = el('span', 'pbroom__inner' + (c.fila ? ' pbroom__inner--row' : ''));
    if (c.icono === 'escalera') {
      var steps = el('span', 'pbroom__steps');
      steps.setAttribute('aria-hidden', 'true');
      inner.appendChild(steps);
    }
    if (c.icono === 'puerta') inner.appendChild(buildDoorIcon());
    var name = el('span', 'pbroom__name', altLabel(c.nombre, c.nombreCorto));
    inner.appendChild(name);
    if (c.sub) inner.appendChild(el('span', 'pbroom__sub', altLabel(c.sub, c.subCorto)));
    if (c.jardineras) {
      inner.appendChild(el('span', 'pbroom__planters', '<i></i><i></i><i></i>'));
    }
    if (c.modal) {
      var th = c.modal.imageMobile || c.modal.image;
      inner.appendChild(el('span', 'pbroom__thumb',
        (th ? '<img src="' + esc(th) + '" alt="" loading="lazy" />' : '') + '<span>Ver foto ↗</span>'));
    }
    room.appendChild(inner);
    return room;
  }

  function buildDoorIcon() {
    var span = el('span', 'pbdoor');
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML =
      '<svg viewBox="0 0 44 44" focusable="false">' +
        '<path d="M38 6 V38" stroke="rgba(248,250,252,.55)" stroke-width="2.4" stroke-linecap="round"/>' +
        '<path d="M12 38 V14" stroke="rgba(248,250,252,.95)" stroke-width="2.4" stroke-linecap="round"/>' +
        '<path d="M12 14 A26 26 0 0 1 38 38" fill="none" stroke="var(--gold, #C9A66B)" stroke-width="1.8" stroke-dasharray="4 3"/>' +
        '<circle cx="12" cy="38" r="2" fill="var(--gold, #C9A66B)"/>' +
      '</svg>';
    return span;
  }

  /* ══════════════════════════════════════════════ 3 · FICHA ═══════ */
  function renderFicha(d) {
    var sec = $('#ficha');
    var f = d.landing && d.landing.ficha;
    if (!sec || !f || f.enabled === false) { if (sec) sec.hidden = true; return; }
    sec.hidden = false;
    var ui = d.ui || {};
    sec.setAttribute('aria-labelledby', 'ficha-title');
    var ids = (f.tabs || []).map(function (t) { return t.id; });

    var html =
      '<div class="shell">' +
        '<header class="sec-head">' +
          '<span class="kicker">' + esc(f.kicker) + '</span>' +
          '<h2 class="sec-title" id="ficha-title">' + esc(f.titulo) + '</h2>' +
          '<p class="sec-lead">' + esc(f.bajada) + '</p>' +
        '</header>' +
        '<div class="switch" role="tablist" aria-label="' + esc(ui.ariaFichaTabs || 'Modo de ficha') + '" data-mode="' + esc(ids[0]) + '">' +
          (f.tabs || []).map(function (t, i) {
            return '<button class="switch__btn' + (i === 0 ? ' is-active' : '') + '" role="tab"' +
              ' aria-selected="' + (i === 0 ? 'true' : 'false') + '" data-mode="' + esc(t.id) + '">' +
              esc(t.etiqueta) + '</button>';
          }).join('') +
          '<span class="switch__thumb" aria-hidden="true"></span>' +
        '</div>';

    (f.tabs || []).forEach(function (t, i) {
      var tipo = t.tipo || t.id;
      var panel = (tipo === 'servicios') ? buildServiciosPanel(f.servicios, d) : buildAlquilerPanel(f.alquiler);
      html += '<div class="sheet__panel' + (i === 0 ? ' is-active' : '') + '" id="mode-' + esc(t.id) + '"' +
        (i === 0 ? '' : ' hidden') + '>' + panel + '</div>';
    });
    html += '</div>';
    sec.innerHTML = html;
  }

  function buildAlquilerPanel(a) {
    if (!a) return '';
    return '<div class="spec-grid">' +
        (a.specs || []).map(function (s) {
          return '<div class="spec"><span class="spec__k">' + esc(s.k) + '</span>' +
                 '<span class="spec__v">' + esc(s.v) + '</span></div>';
        }).join('') +
      '</div>' + buildCta(a.cta);
  }

  function buildServiciosPanel(s, d) {
    if (!s) return '';
    var ui = d.ui || {};
    var priceUnit = ui.priceUnit || '/ noche';
    var html = '<p class="sheet__lead">' + multiline(s.lead) + '</p>';
    html += '<div class="spec-grid spec-grid--3" id="servicios-grid">' +
      (d.servicios || []).map(function (x) {
        return '<div class="spec"><span class="spec__k">' + esc(x.k) + '</span>' +
               '<span class="spec__v">' + esc(x.v) + '</span></div>';
      }).join('') + '</div>';
    html += '<h3 class="sheet__sub">' + esc(s.tituloUnidades || 'Unidades') + '</h3>';
    html += '<div class="spec-grid spec-grid--3" id="unidades-grid">' +
      (d.unidades || []).map(function (u) {
        var cur = u.moneda || (d.contacto && d.contacto.moneda) || 'USD';
        return '<div class="spec"><span class="spec__k">' + esc(u.nombre) + '</span>' +
               '<span class="spec__v">' + esc(capacidadTexto(u, ui.cotizador)) + ' · ' +
               esc(formatMoney(u.precioNoche, cur) + ' ' + priceUnit) + '</span></div>';
      }).join('') + '</div>';
    return html + buildCta(s.cta);
  }

  function buildCta(cta) {
    if (!cta || !cta.length) return '';
    return '<div class="sheet__cta">' + cta.map(function (b) {
      if (b.wa) {
        return '<a class="btn btn--ghost" data-wa href="https://wa.me/' + esc(DATA.contacto.whatsapp) + '"' +
          ' target="_blank" rel="noopener">' + esc(b.texto) + '</a>';
      }
      return '<a class="btn btn--' + esc(b.estilo || 'ghost') + '" href="' + esc(b.href || '#') + '">' +
        esc(b.texto) + '</a>';
    }).join('') + '</div>';
  }

  function capacidadTexto(u, cotUi) {
    if (!u) return '';
    cotUi = cotUi || {};
    if (u.capacidadMin <= 1) {
      return (cotUi.capacidadHasta || 'hasta {max} personas').replace('{max}', u.capacidadMax);
    }
    return (cotUi.capacidadRango || '{min} a {max} personas')
      .replace('{min}', u.capacidadMin)
      .replace('{max}', u.capacidadMax);
  }

  /* ══════════════════════════════════════════════ 4 · GALERÍA ═══════ */
  function renderGaleria(d) {
    var sec = $('#galeria');
    var g = d.galeria;
    if (!sec || !g || g.enabled === false) { if (sec) sec.hidden = true; return; }
    sec.hidden = false;
    sec.setAttribute('aria-labelledby', 'galeria-title');

    var largo = g.largo || {};
    var playIco = '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="8,5 19,12 8,19" fill="currentColor"/></svg>';
    var volIco = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>';

    var longHtml =
      '<div class="media__longcard">' +
        '<div class="media__longwrap" id="media-long-stage">' +
          '<button type="button" class="media__facade" id="media-long-play" aria-label="Reproducir ' + esc(largo.titulo || 'video principal') + '">' +
            pictureHtml(largo.poster, largo.posterFallback, '', largo.titulo || '', 'media__poster', true) +
            '<span class="media__scrim" aria-hidden="true"></span>' +
            '<span class="media__playbtn" aria-hidden="true">' + playIco + '</span>' +
            (largo.duracion ? '<span class="media__badge">' + esc(largo.duracion) + '</span>' : '') +
          '</button>' +
        '</div>' +
        '<div class="media__longmeta">' +
          '<div>' +
            '<h3 class="media__longtitle">' + esc(largo.titulo || '') + '</h3>' +
            (largo.copy ? '<p class="media__longcopy">' + esc(largo.copy) + '</p>' : '') +
          '</div>' +
        '</div>' +
      '</div>';

    var reelsHtml = (g.verticales || []).map(function (v, idx) {
      var poster = v.poster || v.posterFallback || '';
      return '<article class="media__reel" data-reel-id="' + esc(v.id || ('reel-' + idx)) + '">' +
        '<div class="media__reelframe">' +
          '<video class="media__clip" src="' + esc(v.src || '') + '"' +
            (poster ? ' poster="' + esc(poster) + '"' : '') +
            ' muted loop playsinline preload="none" aria-label="' + esc(v.titulo || '') + '"></video>' +
          (v.duracion ? '<span class="media__badge media__badge--sm">' + esc(v.duracion) + '</span>' : '') +
          '<button type="button" class="media__reelplay" aria-label="Reproducir ' + esc(v.titulo || 'clip') + '" aria-pressed="false">' +
            '<span class="media__reelicon" aria-hidden="true">' + playIco + '</span>' +
          '</button>' +
          '<button type="button" class="media__reelmute" aria-label="Activar o silenciar sonido" aria-pressed="false">' +
            volIco +
          '</button>' +
        '</div>' +
        '<div class="media__reelinfo">' +
          '<h3 class="media__reeltitle">' + esc(v.titulo || '') + '</h3>' +
          (v.copy ? '<p class="media__reelcopy">' + esc(v.copy) + '</p>' : '') +
        '</div>' +
      '</article>';
    }).join('');

    sec.innerHTML =
      '<div class="shell">' +
        '<header class="sec-head">' +
          '<span class="kicker">' + esc(g.kicker || '') + '</span>' +
          '<h2 class="sec-title" id="galeria-title">' + esc(g.titulo || '') + '</h2>' +
          '<p class="sec-lead">' + esc(g.bajada || '') + '</p>' +
        '</header>' +
        longHtml +
        (reelsHtml ? '<div class="media__verticals">' + reelsHtml + '</div>' : '') +
      '</div>';
  }

  function bindGaleria(d) {
    var g = d.galeria;
    if (!g || g.enabled === false) return;
    var largo = g.largo || {};
    var stage = $('#media-long-stage');
    var facade = $('#media-long-play');
    var reelCards = $$('.media__reel');

    function pauseLong() {
      if (!stage) return;
      var v = stage.querySelector('video');
      if (v && !v.paused) { try { v.pause(); } catch (e) {} }
      var ifr = stage.querySelector('iframe');
      if (ifr && ifr.contentWindow) {
        try { ifr.contentWindow.postMessage('{"event":"command","func":"pauseVideo","args":""}', '*'); } catch (e) {}
      }
    }

    function pauseReels(exceptVideo) {
      reelCards.forEach(function (card) {
        var v = card.querySelector('.media__clip');
        var btn = card.querySelector('.media__reelplay');
        if (!v || v === exceptVideo) return;
        if (!v.paused) { try { v.pause(); } catch (e) {} }
        card.classList.remove('is-playing');
        if (btn) btn.setAttribute('aria-pressed', 'false');
      });
    }

    if (facade && stage) {
      facade.addEventListener('click', function () {
        pauseReels(null);
        var useYoutube = (largo.tipo === 'youtube' && largo.youtubeId && location.protocol !== 'file:');
        if (useYoutube) {
          stage.innerHTML =
            '<iframe class="media__yt" ' +
            'src="https://www.youtube-nocookie.com/embed/' + esc(largo.youtubeId) + '?autoplay=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1" ' +
            'title="' + esc(largo.titulo || 'Video del complejo') + '" ' +
            'allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" ' +
            'referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>';
        } else {
          var vSrc = largo.fallbackSrc || largo.src || '';
          var vPoster = largo.poster || largo.posterFallback || '';
          stage.innerHTML =
            '<video class="media__long" src="' + esc(vSrc) + '"' +
            (vPoster ? ' poster="' + esc(vPoster) + '"' : '') +
            ' controls autoplay playsinline></video>';
          var lv = stage.querySelector('video');
          if (lv) lv.addEventListener('play', function () { pauseReels(null); });
        }
        trackEvent('long_video_play', { title: largo.titulo || '' });
      });
    }

    reelCards.forEach(function (card) {
      var v = card.querySelector('.media__clip');
      var playBtn = card.querySelector('.media__reelplay');
      var muteBtn = card.querySelector('.media__reelmute');
      if (!v || !playBtn) return;

      function setPlayingState(playing) {
        card.classList.toggle('is-playing', playing);
        playBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
      }

      function togglePlay() {
        if (v.paused) {
          pauseLong();
          pauseReels(v);
          v.muted = false;
          card.classList.add('is-unmuted');
          if (muteBtn) muteBtn.setAttribute('aria-pressed', 'true');
          var pr = v.play();
          setPlayingState(true);
          if (pr && pr.catch) {
            pr.catch(function () {
              // Fallback por política de autoplay si el navegador bloquea con audio
              v.muted = true;
              card.classList.remove('is-unmuted');
              if (muteBtn) muteBtn.setAttribute('aria-pressed', 'false');
              var pr2 = v.play();
              if (pr2 && pr2.catch) pr2.catch(function () {});
            });
          }
          trackEvent('reel_play', { id: card.dataset.reelId || '' });
        } else {
          v.pause();
          setPlayingState(false);
        }
      }

      playBtn.addEventListener('click', togglePlay);
      v.addEventListener('click', togglePlay);
      v.addEventListener('pause', function () { setPlayingState(false); });
      v.addEventListener('play', function () { pauseReels(v); setPlayingState(true); });

      if (muteBtn) {
        muteBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          v.muted = !v.muted;
          card.classList.toggle('is-unmuted', !v.muted);
          muteBtn.setAttribute('aria-pressed', v.muted ? 'false' : 'true');
        });
      }
    });

    if ('IntersectionObserver' in window && reelCards.length) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) {
            var v = entry.target.querySelector('.media__clip');
            if (v && !v.paused) { try { v.pause(); } catch (e) {} }
          }
        });
      }, { threshold: 0.15 });
      reelCards.forEach(function (c) { io.observe(c); });
    }
  }

  /* ══════════════════════════════════════════════ 5 · FAQ ═══════ */
  function renderFaq(d) {
    var sec = $('#preguntas');
    var f = d.landing && d.landing.faq;
    if (!sec || !f || f.enabled === false) { if (sec) sec.hidden = true; return; }
    sec.hidden = false;
    sec.setAttribute('aria-labelledby', 'faq-title');
    sec.innerHTML =
      '<div class="shell shell--narrow">' +
        '<header class="sec-head">' +
          '<span class="kicker">' + esc(f.kicker) + '</span>' +
          '<h2 class="sec-title" id="faq-title">' + esc(f.titulo) + '</h2>' +
        '</header>' +
        '<div class="acc">' +
          (f.items || []).map(function (it, i) {
            return '<details class="acc__item"' + (i === 0 ? ' open' : '') + '>' +
              '<summary class="acc__q">' + esc(it.q) + '<span class="acc__sign" aria-hidden="true"></span></summary>' +
              '<div class="acc__a"><p>' + sanitizeHtml(it.a) + '</p></div>' +
            '</details>';
          }).join('') +
        '</div>' +
      '</div>';
  }

  /* ══════════════════════════════════════════ 6 · COTIZADOR ═══════ */
  function renderCotizador(d) {
    var sec = $('#cotizador');
    var q = d.landing && d.landing.cotizador;
    var f = d.landing && d.landing.formulario;
    if (!sec || !q || q.enabled === false) { if (sec) sec.hidden = true; return; }
    sec.hidden = false;
    sec.setAttribute('aria-labelledby', 'quote-title');

    var ui = d.ui || {};
    var cui = ui.cotizador || {};
    var defUnit = (d.unidades || [])[0] || { precioNoche: 0, moneda: (d.contacto && d.contacto.moneda) || 'USD' };
    var rateTxt = formatMoney(defUnit.precioNoche, defUnit.moneda || (d.contacto && d.contacto.moneda)) + ' ' + (ui.priceUnit || '/ noche');

    var waIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" class="btn__ico">' +
      '<path fill="currentColor" d="M17.5 14.4c-.3-.2-1.7-.9-2-1-.3-.1-.5-.1-.7.2-.2.3-.7 1-.9 1.2-.2.2-.3.2-.6.1-1.7-.8-2.8-1.5-3.9-3.4-.3-.5.3-.5.8-1.5.1-.2.1-.3 0-.5 0-.2-.7-1.6-.9-2.2-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.2.2 2.1 3.3 5.2 4.6 2 .9 2.8.9 3.7.8.6-.1 1.7-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.2-.3-.2-.6-.4zM12 2C6.5 2 2 6.5 2 12c0 1.8.5 3.4 1.3 4.9L2 22l5.2-1.3c1.4.8 3.1 1.3 4.8 1.3 5.5 0 10-4.5 10-10S17.5 2 12 2z"/></svg>';

    var campoFecha = function (id, label) {
      return '<div class="field"><label for="' + id + '">' + esc(label) + '</label>' +
             '<input type="date" id="' + id + '" /></div>';
    };

    sec.innerHTML =
      '<div class="shell">' +
        '<header class="sec-head sec-head--center">' +
          '<span class="kicker">' + esc(q.kicker) + '</span>' +
          '<h2 class="sec-title" id="quote-title">' + esc(q.titulo) + '</h2>' +
          '<p class="sec-lead">' + esc(q.bajada) + '</p>' +
        '</header>' +
        '<div class="quote__grid">' +

          '<div class="calc">' +
            '<h3 class="calc__title">' + esc(cui.cardTitle || 'Cotizador') + '</h3>' +
            '<div class="field">' +
              '<label for="unidad">' + esc(cui.labelUnidad || 'Tipo de Cabaña / Unidad') + '</label>' +
              '<select id="unidad" aria-describedby="out-rate"></select>' +
            '</div>' +
            '<div class="quote__date-inputs">' +
              campoFecha('checkin', cui.labelCheckin || 'Check-in') +
              campoFecha('checkout', cui.labelCheckout || 'Check-out') +
            '</div>' +
            '<div id="avail-picker" hidden></div>' +
            '<div class="field">' +
              '<label for="guests">' + esc(cui.labelHuespedes || 'Huéspedes') + '</label>' +
              '<select id="guests"></select>' +
            '</div>' +
            '<div class="calc__total">' +
              '<div class="calc__row"><span>' + esc(cui.labelNoches || 'Noches') + '</span><strong id="out-nights">—</strong></div>' +
              '<div class="calc__row"><span>' + esc(cui.labelTarifa || 'Tarifa base') + '</span><strong id="out-rate">' + esc(rateTxt) + '</strong></div>' +
              '<div class="calc__row calc__row--total"><span>' + esc(cui.labelTotal || 'Total estimado') + '</span><strong id="out-total">—</strong></div>' +
              '<p class="calc__min" id="out-minstay" hidden></p>' +
              '<p class="calc__note">' + esc(q.nota) + '</p>' +
            '</div>' +
            '<a class="btn btn--wa btn--block" id="wa-link" href="#" target="_blank" rel="noopener">' +
              waIcon + esc(cui.botonWa || 'Consultar por WhatsApp') + '</a>' +
          '</div>' +

          '<form class="rform" id="reserva" novalidate>' +
            '<h3 class="calc__title">' + esc(f.titulo) + '</h3>' +
            '<p class="rform__lead">' + esc(f.lead) + '</p>' +
            '<div class="field"><label for="rname">' + esc(f.campos.nombre.label) + '</label>' +
              '<input type="' + esc(f.campos.nombre.type) + '" id="rname" name="nombre" autocomplete="' +
              esc(f.campos.nombre.autocomplete) + '" required placeholder="' + esc(f.campos.nombre.placeholder) + '" /></div>' +
            '<div class="field"><label for="rphone">' + esc(f.campos.telefono.label) + '</label>' +
              '<input type="' + esc(f.campos.telefono.type) + '" id="rphone" name="telefono" autocomplete="' +
              esc(f.campos.telefono.autocomplete) + '" required placeholder="' + esc(f.campos.telefono.placeholder) + '" /></div>' +
            '<div class="field"><label for="remail">' + esc(f.campos.email.label) + '</label>' +
              '<input type="' + esc(f.campos.email.type) + '" id="remail" name="email" autocomplete="' +
              esc(f.campos.email.autocomplete) + '" placeholder="' + esc(f.campos.email.placeholder) + '" /></div>' +
            '<div class="field"><label for="rmsg">' + esc(f.campos.mensaje.label) + '</label>' +
              '<textarea id="rmsg" name="mensaje" rows="3" placeholder="' + esc(f.campos.mensaje.placeholder) + '"></textarea></div>' +
            '<button class="btn btn--gold btn--block" type="submit">' + esc(f.boton) + '</button>' +
            '<p class="rform__ok" id="rform-ok" hidden></p>' +
          '</form>' +

        '</div>' +
      '</div>';
  }

  /* ══════════════════════════════════════════════ 7 · ZONA ═══════ */
  function renderZona(d) {
    var sec = $('#zona');
    var z = d.zona;
    if (!sec || !z || z.enabled === false) { if (sec) sec.hidden = true; return; }
    sec.hidden = false;
    var ui = d.ui || {};
    var unitMin = ui.zonaUnidadTiempo || 'min';
    sec.setAttribute('aria-labelledby', 'zona-title');

    var mapHtml = '';
    if (z.tipoMapa === 'google-maps' && z.mapsEmbedUrl) {
      mapHtml = '<div class="zona__mapa zona__embed"><iframe src="' + esc(z.mapsEmbedUrl) + '" title="' + esc(z.alt || z.titulo) + '" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe></div>';
    } else {
      mapHtml = '<div class="zona__mapa"><img src="' + esc(z.mapa) + '" alt="' + esc(z.alt || '') + '" loading="lazy" /></div>';
    }

    var ctaHtml = z.mapsLinkUrl
      ? '<a class="btn btn--ghost zona__cta" href="' + esc(z.mapsLinkUrl) + '" target="_blank" rel="noopener">' + esc(z.mapsLinkLabel || 'Ver en Google Maps →') + '</a>'
      : '';

    sec.innerHTML =
      '<div class="shell">' +
        '<header class="sec-head">' +
          '<span class="kicker">' + esc(z.kicker) + '</span>' +
          '<h2 class="sec-title" id="zona-title">' + esc(z.titulo) + '</h2>' +
          '<p class="sec-lead">' + esc(z.bajada) + '</p>' +
        '</header>' +
        '<div class="zona__grid">' +
          mapHtml +
          '<div class="zona__info">' +
            '<ul class="zona__lista">' +
              (z.distancias || []).map(function (x) {
                return '<li class="zona__item"><span class="zona__lugar">' + esc(x.lugar) + '</span>' +
                       '<span class="zona__min">' + esc(x.minutos) + ' ' + esc(unitMin) + '</span></li>';
              }).join('') +
            '</ul>' +
            ctaHtml +
          '</div>' +
        '</div>' +
      '</div>';
  }

  /* ══════════════════════════════════════════════ 8 · PIE ═══════ */
  function renderFooter(d) {
    var foot = $('#pie');
    var f = d.landing && d.landing.footer;
    if (!foot || !f || f.enabled === false) { if (foot) foot.hidden = true; return; }
    foot.hidden = false;
    foot.className = 'foot';
    foot.innerHTML =
      '<div class="shell foot__inner">' +
        '<div><span class="foot__brand">' + esc(f.marca) + '</span>' +
        '<span class="foot__sub">' + esc(f.sub) + '</span></div>' +
        '<p class="foot__note">' + esc(f.nota) + '</p>' +
        '<p class="foot__legal">' + esc(f.legal) + '</p>' +
      '</div>';
  }

  /* ══════════════════════════════════════ interacciones de la landing ══════ */
  function bindTabs() {
    var tabs = $$('.tab');
    var plans = $$('.plan');
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        var key = tab.dataset.plan;
        tabs.forEach(function (t) {
          var on = t === tab;
          t.classList.toggle('is-active', on);
          t.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        plans.forEach(function (p) {
          var on = p.id === 'plan-' + key;
          p.hidden = !on;
          p.classList.toggle('is-active', on);
        });
        fitPlanTextSoon();
      });
    });
  }

  function bindSwitch() {
    var sw = $('.switch');
    if (!sw) return;
    var btns = $$('.switch__btn', sw);
    btns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var mode = btn.dataset.mode;
        sw.dataset.mode = mode;
        btns.forEach(function (b) {
          var on = b === btn;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        (sw.dataset.modes || '').split(' ').forEach(function (m) {
          if (!m) return;
          var p = document.getElementById('mode-' + m);
          if (!p) return;
          var on = m === mode;
          p.hidden = !on;
          p.classList.toggle('is-active', on);
        });
      });
    });
    sw.dataset.modes = $$('.switch__btn', sw).map(function (b) { return b.dataset.mode; }).join(' ');
  }

  function bindPlanRooms() {
    $$('.plan').forEach(function (panel) {
      var rooms = $$('.pbroom[data-room]', panel);
      var items = $$('.checklist li[data-room]', panel);
      function select(room) {
        var key = room.getAttribute('data-room');
        rooms.forEach(function (r) { r.classList.toggle('is-active', r === room); });
        items.forEach(function (li) { li.classList.toggle('is-active', li.getAttribute('data-room') === key); });
      }
      rooms.forEach(function (room) {
        function activate() {
          select(room);
          if (room._modalData && window.__sw && typeof window.__sw.openModal === 'function') {
            window.__sw.openModal(room._modalData);
          }
        }
        room.addEventListener('click', activate);
        room.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
        });
      });
    });

    $$('.plan__photo-btn').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var pid = btn.getAttribute('data-plan-idx');
        var idx = parseInt(btn.getAttribute('data-item-idx'), 10);
        var niveles = (DATA && DATA.landing && DATA.landing.planos && DATA.landing.planos.niveles) || [];
        var niv = niveles.filter(function (x) { return x.id === pid; })[0];
        var it = niv && niv.lista && niv.lista[idx];
        if (it && it.modal && window.__sw && typeof window.__sw.openModal === 'function') {
          window.__sw.openModal(it.modal);
        }
      });
    });
  }

  function fitPlanText() {
    $$('.pbroom').forEach(function (room) {
      var inner = room.querySelector('.pbroom__inner');
      if (!inner) return;
      inner.style.transform = 'none';
      var roomR = room.getBoundingClientRect();
      if (!roomR.width || !roomR.height) return;
      var cs = getComputedStyle(room);
      var availW = roomR.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2;
      var availH = roomR.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 2;
      if (availW <= 0 || availH <= 0) return;
      var l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
      var boxes = [inner.getBoundingClientRect()].concat(
        Array.prototype.slice.call(inner.children).map(function (kid) { return kid.getBoundingClientRect(); }));
      boxes.forEach(function (k) {
        if (!k.width && !k.height) return;
        l = Math.min(l, k.left); r = Math.max(r, k.right);
        t = Math.min(t, k.top);  b = Math.max(b, k.bottom);
      });
      if (!isFinite(l) || !isFinite(t)) return;
      var k2 = Math.min(1, availW / (r - l), availH / (b - t));
      if (k2 < 1) inner.style.transform = 'scale(' + k2.toFixed(3) + ')';
    });
  }
  var fitTimer = null;
  function fitPlanTextSoon() {
    if (fitTimer) clearTimeout(fitTimer);
    fitTimer = setTimeout(fitPlanText, 80);
  }

  /* ═══════════════════════════════════════════════════ arranque ═══════ */
  loadConfig(function (d) {
    renderHead(d);
    renderNocturno(d);
    renderPlanos(d);
    renderFicha(d);
    renderGaleria(d);
    renderFaq(d);
    renderCotizador(d);
    renderZona(d);
    renderFooter(d);

    var cleanTitle = String((d.marca && d.marca.titulo) || '').replace(/\.+$/, '');
    $$('[data-wa]').forEach(function (a) {
      a.href = 'https://wa.me/' + d.contacto.whatsapp +
        '?text=' + encodeURIComponent(d.contacto.prefijoConsulta + ' ' + cleanTitle + '.');
    });

    bindTabs();
    bindSwitch();
    bindPlanRooms();
    bindGaleria(d);

    var world = document.getElementById('world');
    if (world && window.ScrollWorld) {
      var minU = minPriceUnit(d);
      var ui = d.ui || {};
      var chapters = (d.scrollWorld.chapters || []).map(function (ch) {
        if (ch.price === 'auto' && minU) {
          var copy = Object.assign({}, ch);
          copy.priceText = formatMoney(minU.precioNoche, minU.moneda || (d.contacto && d.contacto.moneda));
          copy.priceLabel = ch.priceLabel || ui.priceFrom || 'Desde';
          copy.priceUnit = ch.priceUnit || ui.priceUnit || '/ noche';
          return copy;
        }
        return ch;
      });

      window.ScrollWorld.mount(world, {
        scrollScreens: d.video.scrollScreens,
        duration: d.video.duracion,
        source: d.video.src,
        poster: d.video.poster,
        posterFallback: d.video.posterFallback,
        alternatives: d.video.alternativas,
        brand: {
          name: d.marca.nombre,
          mark: d.marca.monograma,
          logo: d.marca.logo || null,
          href: '#top'
        },
        cta: ui.topCta || { label: 'Reservar', href: '#cotizador' },
        modalEyebrow: ui.modalEyebrow,
        modalCloseLabel: ui.modalCloseLabel,
        priceFrom: ui.priceFrom,
        priceUnit: ui.priceUnit,
        hint: d.scrollWorld.hint,
        chapters: chapters
      });
    }

    window.CLIENT_DATA_RUNTIME = d;
    document.dispatchEvent(new CustomEvent('client:data', { detail: d }));

    window.addEventListener('resize', fitPlanTextSoon);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitPlanTextSoon);
    setTimeout(fitPlanText, 350);
  });
})();
