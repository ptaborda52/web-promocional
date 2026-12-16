/* ============================================================================
   PLANTILLA COMPLEJOS — availability-provider.js (Fase 3)
   ----------------------------------------------------------------------------
   Proveedor modular de disponibilidad en tiempo real (API REST / iCal) +
   selector visual de rango de fechas + trazabilidad no bloqueante de leads.

   Modos soportados en client_data.json -> disponibilidad.modo:
     · "none" : inputs nativos <input type="date"> (100% estático / retrocompatible)
     · "ical" : lectura y parseo directo de feed .ics
     · "api"  : backend multi-tenant /v1/:slug/availability + POST /inquiries
   ========================================================================== */
(function (global) {
  'use strict';

  var YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var MONTHS_ES = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];
  var DOW_ES = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];

  function pad2(n) { return String(n).padStart(2, '0'); }

  function isValidYMD(s) {
    if (typeof s !== 'string') return false;
    var m = YMD_RE.exec(s);
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
    var dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }

  function todayYMD() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function addDaysYMD(ymd, days) {
    if (!isValidYMD(ymd)) return null;
    var p = ymd.split('-');
    var dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    dt.setUTCDate(dt.getUTCDate() + Number(days || 0));
    return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
  }

  function diffDaysYMD(a, b) {
    if (!isValidYMD(a) || !isValidYMD(b)) return 0;
    var pa = a.split('-'), pb = b.split('-');
    var da = Date.UTC(+pa[0], +pa[1] - 1, +pa[2]);
    var db = Date.UTC(+pb[0], +pb[1] - 1, +pb[2]);
    return Math.round((db - da) / 86400000);
  }

  function eachNight(ci, co, maxNights) {
    var cap = maxNights || 180;
    var diff = diffDaysYMD(ci, co);
    if (diff <= 0) return [];
    var out = [];
    for (var i = 0; i < Math.min(diff, cap); i++) {
      out.push(addDaysYMD(ci, i));
    }
    return out;
  }

  function formatShortEs(ymd) {
    if (!isValidYMD(ymd)) return 'Elegir';
    var p = ymd.split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function getDispConfig(config) {
    return (config && config.disponibilidad) || {};
  }

  function getMode(config) {
    var d = getDispConfig(config);
    var m = d.modo || d.mode || (d.enabled ? 'api' : 'none');
    if (d.enabled === false && !d.modo && !d.mode) return 'none';
    return (m === 'api' || m === 'ical') ? m : 'none';
  }

  function isActive(config) {
    return getMode(config) !== 'none';
  }

  function resolveEndpoint(config) {
    var d = getDispConfig(config);
    try {
      if (typeof location !== 'undefined' && location.search) {
        var qs = new URLSearchParams(location.search);
        var override = qs.get('api');
        if (override) return String(override).replace(/\/+$/, '');
      }
    } catch (e) {}
    return d.endpoint ? String(d.endpoint).replace(/\/+$/, '') : '';
  }

  function parseIcsDates(icsText) {
    if (!icsText || typeof icsText !== 'string') return [];
    var unfolded = icsText.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
    var lines = unfolded.split(/\r?\n/);
    var set = Object.create(null);
    var ev = null;

    function icalToYmd(v) {
      var m = /^(\d{4})(\d{2})(\d{2})/.exec(String(v || '').trim());
      if (!m) return null;
      var s = m[1] + '-' + m[2] + '-' + m[3];
      return isValidYMD(s) ? s : null;
    }

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (line === 'BEGIN:VEVENT') { ev = {}; continue; }
      if (line === 'END:VEVENT') {
        if (ev && String(ev.status || '').toUpperCase() !== 'CANCELLED' && ev.start) {
          var end = ev.end || addDaysYMD(ev.start, 1);
          var nights = eachNight(ev.start, end, 366);
          for (var k = 0; k < nights.length; k++) set[nights[k]] = true;
        }
        ev = null;
        continue;
      }
      if (!ev) continue;
      var col = line.indexOf(':');
      if (col === -1) continue;
      var prop = line.slice(0, col).toUpperCase().split(';')[0];
      var val = line.slice(col + 1).trim();
      if (prop === 'DTSTART') ev.start = icalToYmd(val);
      else if (prop === 'DTEND') ev.end = icalToYmd(val);
      else if (prop === 'STATUS') ev.status = val;
    }
    return Object.keys(set).sort();
  }

  function cacheKey(endpoint, slug, unitId, from, to) {
    return 'sw_avail_v1:' + (endpoint || 'local') + ':' + (slug || 'site') + ':' + (unitId || 'unit') + ':' + from + ':' + to;
  }

  function readCache(key, ttlMin) {
    try {
      if (!global.sessionStorage) return null;
      var raw = global.sessionStorage.getItem(key);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.ts) return null;
      if (Date.now() - parsed.ts > Math.max(1, ttlMin || 5) * 60000) {
        global.sessionStorage.removeItem(key);
        return null;
      }
      return parsed.data;
    } catch (e) {
      return null;
    }
  }

  function writeCache(key, data) {
    try {
      if (!global.sessionStorage) return;
      global.sessionStorage.setItem(key, JSON.stringify({ ts: Date.now(), data: data }));
    } catch (e) {}
  }

  function invalidateCache(complexSlug, unitId) {
    try {
      if (!global.sessionStorage) return;
      var toDel = [];
      for (var i = 0; i < global.sessionStorage.length; i++) {
        var k = global.sessionStorage.key(i);
        if (k && k.indexOf('sw_avail_v1:') === 0 &&
            (!complexSlug || k.indexOf(':' + complexSlug + ':') !== -1) &&
            (!unitId || k.indexOf(':' + unitId + ':') !== -1)) {
          toDel.push(k);
        }
      }
      for (var j = 0; j < toDel.length; j++) global.sessionStorage.removeItem(toDel[j]);
    } catch (e) {}
  }

  function fetchWithTimeout(url, options, timeoutMs) {
    var ms = Math.max(500, Number(timeoutMs || 4000));
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, ms) : null;
    var opts = Object.assign({}, options || {});
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(url, opts).finally(function () {
      if (timer) clearTimeout(timer);
    });
  }

  function fetchAvailability(config, unitId, fromYMD, toYMD, opts) {
    opts = opts || {};
    var d = getDispConfig(config);
    var mode = getMode(config);
    var slug = d.complexSlug || (config && config.meta && config.meta.slug) || 'complejo';
    var fallbackMsg = d.mensajeFallback || 'Disponibilidad a confirmar por WhatsApp.';

    if (mode === 'none') {
      return Promise.resolve({
        ok: true, degraded: false, mode: 'none',
        blockedDates: [], priceOverrides: [], minNights: null, baseRate: null
      });
    }

    if (typeof location !== 'undefined' && location.protocol === 'file:') {
      return Promise.resolve({
        ok: false, degraded: true, mode: mode,
        blockedDates: [], priceOverrides: [], minNights: null, baseRate: null,
        message: fallbackMsg
      });
    }

    var endpoint = resolveEndpoint(config);
    var timeoutMs = Number(d.timeoutMs || 4000);
    var key = cacheKey(endpoint, slug, unitId, fromYMD, toYMD);
    if (!opts.forceRefresh) {
      var cached = readCache(key, d.cacheMinutos || 5);
      if (cached) return Promise.resolve(cached);
    }

    if (mode === 'ical') {
      var icalUrl = (d.icalUrls && d.icalUrls[unitId]) || endpoint;
      if (!icalUrl) {
        return Promise.resolve({
          ok: false, degraded: true, mode: 'ical',
          blockedDates: [], priceOverrides: [], message: fallbackMsg
        });
      }
      return fetchWithTimeout(icalUrl, { headers: { Accept: 'text/calendar,text/plain' } }, timeoutMs)
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.text();
        })
        .then(function (txt) {
          var dates = parseIcsDates(txt).filter(function (dt) {
            return dt >= fromYMD && dt <= toYMD;
          });
          var result = {
            ok: true, degraded: false, mode: 'ical',
            blockedDates: dates, priceOverrides: [],
            minNights: null, baseRate: null, updatedAt: new Date().toISOString()
          };
          writeCache(key, result);
          return result;
        })
        .catch(function () {
          return {
            ok: false, degraded: true, mode: 'ical',
            blockedDates: [], priceOverrides: [], message: fallbackMsg
          };
        });
    }

    if (!endpoint) {
      return Promise.resolve({
        ok: false, degraded: true, mode: 'api',
        blockedDates: [], priceOverrides: [], message: fallbackMsg
      });
    }

    var url = endpoint + '/v1/' + encodeURIComponent(slug) + '/availability?unit=' +
      encodeURIComponent(unitId) + '&from=' + encodeURIComponent(fromYMD) + '&to=' + encodeURIComponent(toYMD);

    return fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, timeoutMs)
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (payload) {
        var result = {
          ok: true,
          degraded: false,
          mode: 'api',
          blockedDates: Array.isArray(payload.blockedDates) ? payload.blockedDates : [],
          priceOverrides: Array.isArray(payload.priceOverrides) ? payload.priceOverrides : [],
          minNights: payload.minNights != null ? Number(payload.minNights) : null,
          baseRate: payload.baseRate != null ? Number(payload.baseRate) : null,
          updatedAt: payload.updatedAt || null
        };
        writeCache(key, result);
        return result;
      })
      .catch(function () {
        return {
          ok: false,
          degraded: true,
          mode: 'api',
          blockedDates: [],
          priceOverrides: [],
          minNights: null,
          baseRate: null,
          message: fallbackMsg
        };
      });
  }

  function submitInquiry(config, payload) {
    if (getMode(config) !== 'api') return Promise.resolve({ skipped: true });
    if (typeof location !== 'undefined' && location.protocol === 'file:') return Promise.resolve({ skipped: true });
    var endpoint = resolveEndpoint(config);
    if (!endpoint) return Promise.resolve({ skipped: true });

    var d = getDispConfig(config);
    var slug = d.complexSlug || (config && config.meta && config.meta.slug) || 'complejo';
    var url = endpoint + '/v1/' + encodeURIComponent(slug) + '/inquiries';

    return fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
      keepalive: true
    }, 3500)
      .then(function (res) { return res.ok ? res.json() : { ok: false, status: res.status }; })
      .catch(function () { return { ok: false, offline: true }; });
  }

  /* ═══════════════════════════ SELECTOR DE RANGO VISUAL LIVIANO ═══════ */
  function mountRangePicker(containerEl, opts) {
    opts = opts || {};
    var today = todayYMD();
    var tp = today.split('-');
    var viewYear = +tp[0];
    var viewMonth = +tp[1] - 1;
    var minYear = viewYear, minMonth = viewMonth;

    var selStart = isValidYMD(opts.checkIn) ? opts.checkIn : null;
    var selEnd = isValidYMD(opts.checkOut) ? opts.checkOut : null;
    var minStay = Math.max(1, Number(opts.minStay || 1));
    var blockedSet = Object.create(null);
    var overrideMap = Object.create(null);
    var loading = false;
    var degraded = false;
    var statusText = 'Consultando disponibilidad…';
    var warnMsg = '';
    var blockedAlertText = opts.blockedMessage || 'Ese rango incluye fechas ocupadas. Elegí otras fechas.';

    function monthOffset(y, m, delta) {
      var tot = y * 12 + m + delta;
      return { y: Math.floor(tot / 12), m: ((tot % 12) + 12) % 12 };
    }

    function rangeCrossesBlocked(ci, co) {
      var nights = eachNight(ci, co, 180);
      if (!nights.length) return true;
      for (var i = 0; i < nights.length; i++) {
        if (blockedSet[nights[i]]) return true;
      }
      return false;
    }

    function isMonthPast(y, m) {
      return y < minYear || (y === minYear && m <= minMonth);
    }

    function render() {
      var firstDow = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
      var padStart = (firstDow + 6) % 7; // Lunes = 0
      var daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();

      var statusCls = loading ? 'is-loading' : (degraded ? 'is-degraded' : 'is-live');
      var cells = [];
      for (var i = 0; i < padStart; i++) {
        cells.push('<span class="dp__empty" aria-hidden="true"></span>');
      }

      for (var day = 1; day <= daysInMonth; day++) {
        var ymd = viewYear + '-' + pad2(viewMonth + 1) + '-' + pad2(day);
        var isPast = ymd < today;
        var isBlocked = !!blockedSet[ymd];
        var isStart = selStart === ymd;
        var isEnd = selEnd === ymd;
        var isIn = !!(selStart && selEnd && ymd > selStart && ymd < selEnd);
        var hasOverride = overrideMap[ymd] != null;

        var cls = 'dp__day';
        if (isPast) cls += ' dp__day--past';
        if (isBlocked) cls += ' dp__day--blocked';
        if (isStart) cls += ' dp__day--start';
        if (isEnd) cls += ' dp__day--end';
        if (isIn) cls += ' dp__day--inrange';
        if (hasOverride && !isBlocked) cls += ' dp__day--override';
        if (ymd === today) cls += ' dp__day--today';

        var disabled = isPast || isBlocked;
        var label = ymd + (isBlocked ? ' (ocupado)' : '');
        cells.push(
          '<button type="button" class="' + cls + '" data-ymd="' + ymd + '"' +
          (disabled ? ' disabled aria-disabled="true"' : '') +
          ' aria-label="' + esc(label) + '">' +
            '<span>' + day + '</span>' +
            (hasOverride && !isBlocked ? '<i class="dp__dot" aria-hidden="true"></i>' : '') +
          '</button>'
        );
      }

      containerEl.innerHTML =
        '<div class="dp" data-dp>' +
          '<div class="dp__summary">' +
            '<div class="dp__box' + (selStart && !selEnd ? ' is-picking' : '') + '">' +
              '<span class="dp__boxlbl">Check-in</span>' +
              '<strong id="dp-ci-txt">' + esc(formatShortEs(selStart)) + '</strong>' +
            '</div>' +
            '<div class="dp__box' + (selStart && selEnd ? ' is-ready' : '') + '">' +
              '<span class="dp__boxlbl">Check-out</span>' +
              '<strong id="dp-co-txt">' + esc(selEnd ? formatShortEs(selEnd) : (selStart ? 'Elegí salida' : 'Elegir')) + '</strong>' +
            '</div>' +
          '</div>' +
          '<div class="dp__head">' +
            '<button type="button" class="dp__nav" data-nav="-1" aria-label="Mes anterior"' +
              (isMonthPast(viewYear, viewMonth) ? ' disabled' : '') + '>‹</button>' +
            '<span class="dp__month">' + esc(MONTHS_ES[viewMonth] + ' ' + viewYear) + '</span>' +
            '<button type="button" class="dp__nav" data-nav="1" aria-label="Mes siguiente">›</button>' +
          '</div>' +
          '<div class="dp__grid dp__dows">' +
            DOW_ES.map(function (d) { return '<span class="dp__dow">' + d + '</span>'; }).join('') +
          '</div>' +
          '<div class="dp__grid dp__days">' + cells.join('') + '</div>' +
          '<div class="dp__foot">' +
            '<span class="dp__status ' + statusCls + '" id="dp-status">' + esc(statusText) + '</span>' +
            '<span class="dp__legend"><i></i> Ocupado</span>' +
          '</div>' +
          (warnMsg ? '<p class="dp__warn" id="dp-warn" role="alert">' + esc(warnMsg) + '</p>' : '') +
        '</div>';
    }

    function handleDayClick(ymd) {
      if (!isValidYMD(ymd) || ymd < today || blockedSet[ymd]) return;
      warnMsg = '';

      if (!selStart || (selStart && selEnd) || ymd <= selStart) {
        selStart = ymd;
        selEnd = null;
        render();
        return;
      }

      if (rangeCrossesBlocked(selStart, ymd)) {
        warnMsg = blockedAlertText;
        render();
        if (typeof opts.onBlockedAttempt === 'function') {
          opts.onBlockedAttempt(blockedAlertText);
        }
        return;
      }

      selEnd = ymd;
      render();
      if (typeof opts.onChange === 'function') {
        opts.onChange(selStart, selEnd);
      }
    }

    containerEl.addEventListener('click', function (e) {
      var navBtn = e.target.closest('[data-nav]');
      if (navBtn && !navBtn.disabled) {
        var step = Number(navBtn.getAttribute('data-nav'));
        var next = monthOffset(viewYear, viewMonth, step);
        if (step < 0 && (next.y < minYear || (next.y === minYear && next.m < minMonth))) return;
        if (monthOffset(minYear, minMonth, 12).y * 12 + monthOffset(minYear, minMonth, 12).m < next.y * 12 + next.m) return;
        viewYear = next.y;
        viewMonth = next.m;
        render();
        return;
      }

      var dayBtn = e.target.closest('[data-ymd]');
      if (dayBtn && !dayBtn.disabled) {
        handleDayClick(dayBtn.getAttribute('data-ymd'));
      }
    });

    render();

    return {
      setAvailability: function (avail) {
        avail = avail || {};
        blockedSet = Object.create(null);
        (avail.blockedDates || []).forEach(function (d) { blockedSet[d] = true; });
        overrideMap = Object.create(null);
        (avail.priceOverrides || []).forEach(function (o) {
          if (o && o.date) overrideMap[o.date] = Number(o.price);
        });
        loading = false;
        degraded = !!avail.degraded;
        statusText = degraded
          ? (avail.message || 'Disponibilidad a confirmar.')
          : 'Disponibilidad en vivo';
        if (avail.minNights) minStay = Math.max(1, Number(avail.minNights));
        render();
      },
      setLoading: function (flag) {
        loading = !!flag;
        if (loading) statusText = 'Actualizando fechas…';
        render();
      },
      setRange: function (ci, co, emit) {
        if (isValidYMD(ci) && isValidYMD(co) && co > ci) {
          if (rangeCrossesBlocked(ci, co)) {
            warnMsg = blockedAlertText;
            render();
            if (typeof opts.onBlockedAttempt === 'function') opts.onBlockedAttempt(blockedAlertText);
            return false;
          }
          selStart = ci;
          selEnd = co;
          warnMsg = '';
          var p = ci.split('-');
          viewYear = +p[0];
          viewMonth = +p[1] - 1;
          render();
          if (emit && typeof opts.onChange === 'function') opts.onChange(selStart, selEnd);
          return true;
        }
        return false;
      },
      isRangeBlocked: function (ci, co) {
        return rangeCrossesBlocked(ci, co);
      },
      getOverridesMap: function () {
        return overrideMap;
      },
      findFirstAvailableRange: function (nightsCount, maxDaysAhead) {
        var n = Math.max(1, Number(nightsCount || minStay));
        var limit = Number(maxDaysAhead || 120);
        for (var off = 1; off <= limit; off++) {
          var ci = addDaysYMD(today, off);
          var co = addDaysYMD(ci, n);
          if (!rangeCrossesBlocked(ci, co)) return { checkIn: ci, checkOut: co };
        }
        return null;
      },
      getRange: function () {
        return { checkIn: selStart, checkOut: selEnd };
      },
      goToMonth: function (year, monthZeroIdx) {
        viewYear = year;
        viewMonth = monthZeroIdx;
        render();
      }
    };
  }

  global.AvailabilityProvider = {
    getMode: getMode,
    isActive: isActive,
    resolveEndpoint: resolveEndpoint,
    fetchAvailability: fetchAvailability,
    invalidateCache: invalidateCache,
    submitInquiry: submitInquiry,
    mountRangePicker: mountRangePicker,
    parseIcsDates: parseIcsDates,
    todayYMD: todayYMD,
    addDaysYMD: addDaysYMD,
    diffDaysYMD: diffDaysYMD,
    eachNight: eachNight
  };
})(window);
