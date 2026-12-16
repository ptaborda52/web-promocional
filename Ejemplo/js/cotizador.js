/* ============================================================================
   PLANTILLA COMPLEJOS — cotizador.js (v3.0 · Fase 3 disponibilidad real)
   ----------------------------------------------------------------------------
   · Selector de unidades dinámico desde config.unidades (soporta ARS y USD).
   · Modo "none": inputs nativos <input type="date"> 100% estático.
   · Modo "api" / "ical": calendario visual de rango, bloqueo de fechas ocupadas,
     cálculo con priceOverrides, degradación elegante (4 s) y registro previo
     de leads vía POST /v1/:slug/inquiries antes de abrir WhatsApp.
   ========================================================================== */

(function () {
  'use strict';

  var DATA = null;
  var wired = false;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function $(sel) { return document.querySelector(sel); }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function iso(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function human(d) {
    if (!d || isNaN(d.getTime())) return '—';
    return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear();
  }
  function parse(v) {
    if (!v) return null;
    var p = v.split('-');
    if (p.length !== 3) return null;
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return isNaN(d.getTime()) ? null : d;
  }
  function tpl(str, vars) {
    var out = String(str || '');
    Object.keys(vars || {}).forEach(function (k) {
      out = out.split('{' + k + '}').join(String(vars[k]));
    });
    return out;
  }
  function fmtMoney(n, cur) {
    if (window.ClientUtils && window.ClientUtils.formatMoney) {
      return window.ClientUtils.formatMoney(n, cur);
    }
    var code = String(cur || 'USD').toUpperCase();
    var num = Number(n).toLocaleString('es-AR');
    return code === 'ARS' ? '$ ' + num : code + ' ' + num;
  }
  function track(name, params) {
    if (window.ClientUtils && window.ClientUtils.trackEvent) {
      window.ClientUtils.trackEvent(name, params);
    }
  }
  function buildRefCode(prefix) {
    var now = new Date();
    var yy = String(now.getFullYear()).slice(-2);
    var mm = pad2(now.getMonth() + 1);
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var rnd = '';
    for (var i = 0; i < 4; i++) rnd += chars.charAt(Math.floor(Math.random() * chars.length));
    return (prefix || 'WEB') + '-' + yy + mm + '-' + rnd;
  }

  function init(d) {
    if (wired || !d) return;
    wired = true;
    DATA = d;

    var ui = d.ui || {};
    var cui = ui.cotizador || {};
    var waUi = ui.whatsapp || {};
    var priceUnit = ui.priceUnit || '/ noche';
    var sessionRef = buildRefCode(d.contacto && d.contacto.prefijoRef);

    var uni = $('#unidad'), ci = $('#checkin'), co = $('#checkout'), gu = $('#guests');
    var outN = $('#out-nights'), outR = $('#out-rate'), outT = $('#out-total');
    var outMin = $('#out-minstay'), wa = $('#wa-link');
    var dateWrap = document.querySelector('.quote__date-inputs');
    var pickerWrap = $('#avail-picker');
    if (!uni || !ci || !co || !gu) return;

    var AP = window.AvailabilityProvider;
    var dispCfg = DATA.disponibilidad || {};
    var dispMode = AP ? AP.getMode(DATA) : 'none';
    var picker = null;
    var availState = {
      ok: true,
      degraded: false,
      blockedDates: [],
      priceOverrides: [],
      baseRate: null,
      minNights: null,
      message: dispCfg.mensajeFallback || 'Disponibilidad a confirmar por WhatsApp.'
    };
    var blockedAlertMsg = '';
    var fetchSeq = 0;

    function capacidadTexto(u) {
      if (!u) return '';
      if (u.capacidadMin <= 1) {
        return tpl(cui.capacidadHasta || 'hasta {max} personas', { max: u.capacidadMax });
      }
      return tpl(cui.capacidadRango || '{min} a {max} personas', { min: u.capacidadMin, max: u.capacidadMax });
    }

    function unidadPorId(id) {
      var list = DATA.unidades || [];
      for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
      return list[0];
    }

    function unidadActual() { return unidadPorId(uni.value); }

    function unidadMoneda(u) {
      return (u && u.moneda) || (DATA.contacto && DATA.contacto.moneda) || 'USD';
    }

    function unidadTarifaBase(u) {
      if (dispMode === 'api' && availState.ok && !availState.degraded && availState.baseRate != null) {
        return Number(availState.baseRate);
      }
      return Number(u.precioNoche);
    }

    function unidadEstadiaMinima(u) {
      var liveMin = (dispMode === 'api' && availState.ok && availState.minNights != null) ? availState.minNights : null;
      return Math.max(1, Number(liveMin || (u && u.estadiaMinima) || (DATA.contacto && DATA.contacto.estadiaMinima) || 1));
    }

    /* ── selector de unidades ──────────────────────────────────────────── */
    uni.innerHTML = (DATA.unidades || []).map(function (u) {
      var cur = unidadMoneda(u);
      return '<option value="' + esc(u.id) + '">' + esc(u.nombre) + ' — ' + esc(capacidadTexto(u)) +
        ' · ' + esc(fmtMoney(u.precioNoche, cur) + ' ' + priceUnit) + '</option>';
    }).join('');

    var def = DATA.unidadPorDefecto;
    var defOk = (DATA.unidades || []).some(function (u) { return u.id === def; });
    uni.value = defOk ? def : ((DATA.unidades[0] && DATA.unidades[0].id) || '');

    /* ── fechas por defecto: dentro de una semana, 5 noches (o minStay) ── */
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var initMin = unidadEstadiaMinima(unidadActual());
    var defNights = Math.max(5, initMin);
    var defIn = new Date(today.getTime() + 7 * 864e5);
    var defOut = new Date(defIn.getTime() + defNights * 864e5);

    ci.value = iso(defIn);
    co.value = iso(defOut);
    ci.min = iso(today);
    co.min = iso(new Date(defIn.getTime() + 864e5));

    /* ── inicializar calendario visual si modo es api o ical ───────────── */
    if (dispMode !== 'none' && AP && pickerWrap) {
      if (dateWrap) dateWrap.hidden = true;
      pickerWrap.hidden = false;
      picker = AP.mountRangePicker(pickerWrap, {
        checkIn: ci.value,
        checkOut: co.value,
        minStay: initMin,
        blockedMessage: dispCfg.mensajeSinDisponibilidad || 'Esas fechas no están disponibles. Probá otro rango.',
        onChange: function (newCi, newCo) {
          ci.value = newCi;
          co.value = newCo;
          blockedAlertMsg = '';
          var st = compute();
          track('quote_calculated', { unit: st.unidad.id, nights: st.nights, total: st.total });
        },
        onBlockedAttempt: function (msg) {
          blockedAlertMsg = msg;
          compute();
        }
      });
    }

    function ajustarHuespedes(u) {
      var min = Math.max(1, u.capacidadMin);
      var max = u.capacidadMax;
      var cur = parseInt(gu.value, 10) || min;
      gu.innerHTML = '';
      for (var n = min; n <= max; n++) {
        var o = document.createElement('option');
        o.value = String(n);
        o.textContent = n + ' ' + (n === 1 ? (cui.huespedSingular || 'huésped') : (cui.huespedPlural || 'huéspedes'));
        gu.appendChild(o);
      }
      if (cur < min) cur = min;
      if (cur > max) cur = max;
      gu.value = String(cur);
      gu.setAttribute('max', String(max));
      return cur;
    }

    function syncCheckoutFloor() {
      var a = parse(ci.value), b = parse(co.value);
      if (!a) return;
      co.min = iso(new Date(a.getTime() + 864e5));
      if (!b || b <= a) {
        var ms = unidadEstadiaMinima(unidadActual());
        co.value = iso(new Date(a.getTime() + ms * 864e5));
      }
    }

    function calculateStayTotal(unit, baseRate) {
      if (!ci.value || !co.value || co.value <= ci.value) return 0;
      if (!AP || dispMode === 'none') {
        var n0 = Math.round((parse(co.value) - parse(ci.value)) / 864e5);
        return n0 * baseRate;
      }
      var nightsArr = AP.eachNight(ci.value, co.value, 180);
      var ovMap = Object.create(null);
      (availState.priceOverrides || []).forEach(function (o) {
        if (o && o.date) ovMap[o.date] = Number(o.price);
      });
      var sum = 0;
      for (var i = 0; i < nightsArr.length; i++) {
        var dt = nightsArr[i];
        sum += (ovMap[dt] != null) ? ovMap[dt] : baseRate;
      }
      return sum;
    }

    function loadUnitAvailability(unit, autoAdjustIfBlocked, forceRefresh) {
      if (dispMode === 'none' || !AP || !unit) return Promise.resolve();
      var seq = ++fetchSeq;
      if (picker) picker.setLoading(true);
      var fromYMD = AP.todayYMD();
      var toYMD = AP.addDaysYMD(fromYMD, 150);

      return AP.fetchAvailability(DATA, unit.id, fromYMD, toYMD, { forceRefresh: !!forceRefresh })
        .then(function (res) {
          if (seq !== fetchSeq) return res;
          availState = res;
          blockedAlertMsg = '';
          if (picker) picker.setAvailability(res);

          if (autoAdjustIfBlocked && picker && res.ok && !res.degraded && picker.isRangeBlocked(ci.value, co.value)) {
            var nextFree = picker.findFirstAvailableRange(Math.max(3, unidadEstadiaMinima(unit)), 120);
            if (nextFree) {
              ci.value = nextFree.checkIn;
              co.value = nextFree.checkOut;
              picker.setRange(nextFree.checkIn, nextFree.checkOut, false);
            }
          }
          compute();
          return res;
        });
    }

    function buildWhatsAppLines(st, refCode, extra) {
      var cleanTitle = String((DATA.marca && DATA.marca.titulo) || '').replace(/\.+$/, '');
      var cur = unidadMoneda(st.unidad);
      var baseRate = st.baseRate || st.unidad.precioNoche;
      var lines = [];
      lines.push((extra ? DATA.contacto.prefijoReserva : DATA.contacto.prefijoConsulta) + ' *' + cleanTitle + '*.');
      lines.push('');
      lines.push('[' + (waUi.etiquetaRef || 'REF') + ': ' + refCode + ']');
      if (extra) {
        lines.push((waUi.etiquetaNombre || 'Nombre') + ': ' + extra.nombre);
        lines.push((waUi.etiquetaTelefono || 'WhatsApp') + ': ' + extra.telefono);
      }
      lines.push((waUi.etiquetaUnidad || 'Unidad') + ': ' + st.unidad.nombre + ' (' + capacidadTexto(st.unidad) + ')');
      lines.push((waUi.etiquetaCheckin || 'Check-in') + ': ' + human(st.a));
      lines.push((waUi.etiquetaCheckout || 'Check-out') + ': ' + human(st.b));
      lines.push((waUi.etiquetaHuespedes || 'Huéspedes') + ': ' + st.guests);
      lines.push((waUi.etiquetaNoches || 'Noches') + ': ' + (st.nights || '—'));
      lines.push((waUi.etiquetaTarifa || 'Tarifa base') + ': ' + fmtMoney(baseRate, cur) + ' ' + priceUnit);
      lines.push((waUi.etiquetaTotal || 'Total estimado') + ': ' + (st.nights ? fmtMoney(st.total, cur) : '—'));
      if (st.minStay > 1) {
        lines.push((waUi.etiquetaEstadiaMinima || 'Condición') + ': ' +
          tpl(waUi.textoEstadiaMinima || 'Estadía mínima de {min} noches', { min: st.minStay }));
      }
      if (st.degraded) {
        lines.push('Nota: ' + (dispCfg.mensajeFallback || 'Disponibilidad a confirmar por WhatsApp.'));
      }
      if (extra) {
        lines.push('');
        lines.push((waUi.etiquetaMensaje || 'Mensaje') + ': ' + (extra.mensaje || '—'));
      } else {
        lines.push('');
        lines.push(DATA.contacto.cierreConsulta);
      }
      return lines.join('\n');
    }

    function compute() {
      var a = parse(ci.value), b = parse(co.value);
      var nights = 0;
      var badOrder = false;
      if (a && b) {
        var diff = Math.round((b - a) / 864e5);
        if (diff <= 0) badOrder = true;
        else nights = diff;
      }

      var u = unidadActual();
      var cur = unidadMoneda(u);
      var baseRate = unidadTarifaBase(u);
      var minStay = unidadEstadiaMinima(u);
      var g = parseInt(gu.value, 10) || 1;
      var rangeBlocked = !!(picker && dispMode !== 'none' && !availState.degraded && ci.value && co.value && co.value > ci.value && picker.isRangeBlocked(ci.value, co.value));
      var total = (nights && !rangeBlocked) ? calculateStayTotal(u, baseRate) : 0;

      if (outN) {
        outN.textContent = (nights && !rangeBlocked)
          ? nights + ' ' + (nights === 1 ? (cui.nocheSingular || 'noche') : (cui.nochePlural || 'noches'))
          : '—';
      }
      if (outR) outR.textContent = fmtMoney(baseRate, cur) + ' ' + priceUnit;
      if (outT) outT.textContent = (nights && !rangeBlocked) ? fmtMoney(total, cur) : (cur === 'ARS' ? '$ —' : cur + ' —');

      if (outMin) {
        if (blockedAlertMsg || rangeBlocked) {
          outMin.hidden = false;
          outMin.className = 'calc__min calc__min--warn';
          outMin.textContent = blockedAlertMsg || dispCfg.mensajeSinDisponibilidad || 'El rango elegido incluye fechas ocupadas.';
        } else if (badOrder) {
          outMin.hidden = false;
          outMin.className = 'calc__min calc__min--warn';
          outMin.textContent = cui.errorFechas || 'El check-out debe ser posterior al check-in.';
        } else if (nights > 0 && nights < minStay) {
          outMin.hidden = false;
          outMin.className = 'calc__min calc__min--warn';
          outMin.textContent = tpl(cui.avisoEstadiaMinima || 'Esta unidad requiere un mínimo de {min} noches.', { min: minStay });
        } else if (dispMode !== 'none' && availState.degraded) {
          outMin.hidden = false;
          outMin.className = 'calc__min';
          outMin.textContent = availState.message || 'Disponibilidad a confirmar por WhatsApp.';
        } else if (minStay > 1) {
          outMin.hidden = false;
          outMin.className = 'calc__min';
          outMin.textContent = tpl(cui.labelEstadiaMinima || 'Estadía mínima: {min} noches', { min: minStay });
        } else {
          outMin.hidden = true;
        }
      }

      var state = {
        a: a,
        b: b,
        checkIn: ci.value,
        checkOut: co.value,
        nights: nights,
        guests: g,
        baseRate: baseRate,
        total: total,
        unidad: u,
        minStay: minStay,
        rangeBlocked: rangeBlocked,
        degraded: !!(dispMode !== 'none' && availState.degraded)
      };

      var msgText = buildWhatsAppLines(state, sessionRef, null);
      if (wa) {
        if (rangeBlocked || badOrder || (nights > 0 && nights < minStay && dispMode !== 'none')) {
          wa.href = '#cotizador';
          wa.classList.add('btn--disabled');
          wa.setAttribute('aria-disabled', 'true');
        } else {
          wa.href = 'https://wa.me/' + DATA.contacto.whatsapp + '?text=' + encodeURIComponent(msgText);
          wa.classList.remove('btn--disabled');
          wa.removeAttribute('aria-disabled');
        }
      }

      return state;
    }

    function sendLeadInBackground(st, refCode, extra) {
      if (!AP) return;
      AP.submitInquiry(DATA, {
        refCode: refCode,
        unitId: st.unidad.id,
        unitName: st.unidad.nombre,
        checkIn: ci.value,
        checkOut: co.value,
        nights: st.nights,
        guests: st.guests,
        estimatedTotal: st.total,
        currency: unidadMoneda(st.unidad),
        guestName: extra ? extra.nombre : null,
        guestPhone: extra ? extra.telefono : null,
        guestEmail: extra ? extra.email : null,
        message: extra ? extra.mensaje : null,
        sourceChannel: extra ? 'formulario' : 'cotizador'
      });
    }

    ci.addEventListener('change', function () {
      syncCheckoutFloor();
      if (picker) picker.setRange(ci.value, co.value, false);
      var st = compute();
      track('quote_calculated', { unit: st.unidad.id, nights: st.nights, total: st.total });
    });
    co.addEventListener('change', function () {
      if (picker) picker.setRange(ci.value, co.value, false);
      var st = compute();
      track('quote_calculated', { unit: st.unidad.id, nights: st.nights, total: st.total });
    });
    gu.addEventListener('change', compute);
    uni.addEventListener('change', function () {
      var u = unidadActual();
      ajustarHuespedes(u);
      var st = compute();
      track('quote_calculated', { unit: st.unidad.id, nights: st.nights, total: st.total });
      loadUnitAvailability(u, true, false);
    });
    if (wa) {
      wa.addEventListener('click', function (e) {
        if (wa.getAttribute('aria-disabled') === 'true') {
          e.preventDefault();
          return;
        }
        var st = compute();
        sendLeadInBackground(st, sessionRef, null);
        track('whatsapp_click', { ref: sessionRef, unit: uni.value });
      });
    }

    ajustarHuespedes(unidadActual());
    compute();
    loadUnitAvailability(unidadActual(), true, false);

    /* ── formulario de solicitud de reserva ───────────────────────────── */
    var form = $('#reserva');
    var ok = $('#rform-ok');
    if (form && ok) {
      var F = DATA.landing.formulario;

      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var st = compute();
        if (st.rangeBlocked) {
          ok.hidden = false;
          ok.innerHTML = esc(dispCfg.mensajeSinDisponibilidad || 'Las fechas elegidas están ocupadas.');
          return;
        }
        var name = $('#rname');
        var phone = $('#rphone');
        var email = $('#remail');
        if (!name.value.trim() || !phone.value.trim()) {
          ok.hidden = false;
          ok.innerHTML = F.avisoFaltantes;
          return;
        }

        var formRef = buildRefCode(DATA.contacto && DATA.contacto.prefijoRef);
        var extra = {
          nombre: name.value.trim(),
          telefono: phone.value.trim(),
          email: email ? email.value.trim() : '',
          mensaje: $('#rmsg').value.trim()
        };
        var msgText = buildWhatsAppLines(st, formRef, extra);
        var link = 'https://wa.me/' + DATA.contacto.whatsapp + '?text=' + encodeURIComponent(msgText);

        sendLeadInBackground(st, formRef, extra);

        ok.hidden = false;
        ok.innerHTML = tpl(F.confirmacion, {
          nombre: esc(extra.nombre),
          unidad: esc(st.unidad.nombre),
          ref: esc(formRef)
        }) + ' <a href="' + link + '" target="_blank" rel="noopener" class="rform__send">' +
        esc(F.botonEnvio) + '</a>';

        track('reservation_request_built', { ref: formRef, unit: st.unidad.id, nights: st.nights });
      });
    }

    window.__cotizador = {
      getRef: function () { return sessionRef; },
      getState: function () { return compute(); },
      getAvailability: function () { return availState; },
      refreshAvailability: function () { return loadUnitAvailability(unidadActual(), false, true); },
      selectRange: function (newCi, newCo) {
        if (picker) {
          var okRange = picker.setRange(newCi, newCo, true);
          if (!okRange) return false;
        } else {
          ci.value = newCi;
          co.value = newCo;
          compute();
        }
        return true;
      }
    };
  }

  document.addEventListener('client:data', function (e) { init(e.detail); });
  if (window.CLIENT_DATA_RUNTIME) init(window.CLIENT_DATA_RUNTIME);
})();
