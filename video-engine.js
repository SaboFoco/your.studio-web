/* Video engine: turns a VIDEO_CONFIG (the JSON the AI writes, see docs/video-engine/SPEC.md) into motion graphics on a canvas.
   Every video of the Studio goes through here: 4 acts (hook, body by `mode`, freeze + provocation, CTA), formats 9:16 / 16:9 / 1:1.
   Self-contained on purpose: the same file runs the web preview, the MP4 recording, the downloadable HTML and the iOS app
   (off-screen WKWebView), so no imports, no web fonts, no DOM besides the canvas it is given. Every frame is a pure function of t.
   The explainer scenes below are the 18 scenes of the old reel player (ported from native/Studio/Video). */
(function () {
  'use strict'
  var PI = Math.PI
  var FONT = 'ui-rounded, "SF Pro Rounded", "Nunito", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'

  /* ---------- scenes catalogue (ids match SceneKind in the native app) ---------- */
  var META = {
    distribuzione: ['Soldi distribuiti', 'Distribuzione'],
    accumulo: ['Soldi nella cassaforte', 'Accumulo'],
    crescita: ['Grafico che sale', ''],
    calo: ['Grafico che scende', ''],
    interesse: ['Interesse composto', 'Interesse composto'],
    commissioni: ['Commissioni che erodono', 'Commissioni'],
    tasse: ['Tasse e scadenze', 'Scadenza'],
    minusvalenze: ['Bilancia perdite e guadagni', 'Minusvalenze'],
    diversificazione: ['Torta che si divide', 'Diversificazione'],
    confronto: ['A contro B', ''],
    domanda: ['Punto di domanda', ''],
    checklist: ['Lista di controllo', 'Da ricordare'],
    app: ['Telefono con il portafoglio', ''],
    protezione: ['Scudo', ''],
    tempo: ['Anni che passano', 'Tempo'],
    obiettivo: ['Bersaglio', ''],
    errore: ['Attenzione', 'Attenzione'],
    icone: ['Icone dell’argomento (telefono, server, cloud…)', ''],
    cta: ['Logo e invito', ''],
  }
  var IDS = Object.keys(META)

  /* ---------- keyword guess (SceneKind.guesses) ---------- */
  function guesses(text, label) {
    var s = ' ' + String(text || '').toLowerCase() + ' ', l = String(label || '').toLowerCase()
    var has = function (ks) { return ks.some(function (k) { return s.indexOf(k) >= 0 }) }
    var rules = [
      [l.indexOf('cta') >= 0, 'cta'],
      [has(['distribuzion']) && has(['accumul']), 'confronto'],
      [has([' vs ', ' contro ', 'differenza tra', 'confront']), 'confronto'],
      [has(['accumul', 'reinvest', 'cassaforte']), 'accumulo'],
      [has(['distribuzion', 'dividend', 'cedol', 'stacca', 'distribui', 'incass']), 'distribuzione'],
      [has(['minusvalen', 'compensa', 'plusvalen']), 'minusvalenze'],
      [has(['commission', 'costi', 'costo', ' ter ', 'spese']), 'commissioni'],
      [has(['tass', 'scadenz', 'fisco', 'fiscal', 'impost', 'dichiarazione', '26%']), 'tasse'],
      [has(['interesse composto', 'compost', 'palla di neve', 'altri interessi', 'interessi sugli']), 'interesse'],
      [has(['diversific', 'paniere', 'allocazion', 'settori']), 'diversificazione'],
      [has(['errore', 'errori', 'sbagli', 'fai attenzione', 'attenzione:', 'attenzione!', ' evita', 'da evitare']), 'errore'],
      [has(['proteg', 'scudo', 'al sicuro', 'rischio']), 'protezione'],
      [has(['obiettiv', 'traguard', 'pension', ' meta ']), 'obiettivo'],
      [has(['crollo', 'crolla', 'scende', 'ribass', 'calo', 'perdit']), 'calo'],
      [has(['cresc', 'sale ', 'salire', 'rendiment', 'guadagn']), 'crescita'],
      [has([' anni', ' anno', 'l’anno', "l'anno", 'tempo', 'lungo periodo', 'pazienza']), 'tempo'],
      [has([' app', 'portafoglio', 'yourvest', 'telefono']), 'app'],
      [has([' passi', 'regole', 'prima di', 'controlla']) && !has(['passion']), 'checklist'],
      [l.indexOf('hook') >= 0, 'domanda'], // a "?" only as the opening hook: every other line shows its answer
      [has(['€', 'euro', '%']), 'interesse'],
      [true, 'crescita'], [true, 'app'], [true, 'checklist'],
    ]
    var out = []
    rules.forEach(function (r) { if (r[0] && out.indexOf(r[1]) < 0) out.push(r[1]) })
    return out
  }
  /** Best scene for a line, never the same as the previous line's scene. */
  function guess(text, label, prev) {
    var g = guesses(text, label)
    for (var i = 0; i < g.length; i++) if (g[i] !== prev) return g[i]
    return g[0]
  }

  /** Amount or percentage written in the line ("€ 10.000", "3%"), '' when there is none: scenes never invent figures. */
  function numberIn(text) {
    var source = String(text || '')
    var pats = [/€\s*([+\-−]?)\s*(\d[\d.,]*)/i, /(\d[\d.,]*)\s?(?:euro|€)/i, /(\d+(?:[.,]\d+)?)\s?%/]
    for (var i = 0; i < pats.length; i++) {
      var m = source.match(pats[i])
      if (!m) continue
      var before = source.slice(0, m.index), mark = /([+\-−])\s*$/.exec(before)
      // Keep unary signs; the hyphen in a range (8-10%) is not a negative sign.
      var sign = i === 0 ? m[1] : ''
      if (!sign && mark) {
        var left = before.slice(0, mark.index)
        var range = mark[1] === '-' && (/\d$/.test(left) || (/\d\s+$/.test(left) && /\s$/.test(mark[0])))
        if (!range) sign = mark[1]
      }
      var value = (sign === '-' ? '−' : sign) + (i === 0 ? m[2] : m[1]).replace(/[.,]+$/, '')
      return i === 2 ? value + '%' : '€ ' + value
    }
    return ''
  }
  /** A counted quantity written in figures ("24 ore", "6 persone"), '' when there is none. */
  function quantityIn(text) {
    var m = String(text || '').match(/(?:^|[\s(])(\d[\d.,]*\s(?:ore|minuti|secondi|giorni|settimane|mesi|anni|persone|posti|km|chilometri|metri|kg|chili|grammi|litri|gradi|passi|volte|clienti|ingredienti|lezioni))(?![a-zà-ù])/i)
    return m && m[1].length <= 14 ? m[1] : ''
  }
  function amount(s) {
    var raw = String(s || ''), d = raw.replace(/[^\d.,]/g, '')
    if (!d) return null
    var v = parseFloat(d.replace(/\./g, '').replace(',', '.')) // Italian: dots group thousands
    if (/^(?:€\s*)?[-−]\s*(?:€\s*)?\d/.test(raw.trim())) v = -v
    return isFinite(v) ? v : null
  }
  function euro(v) { return '€ ' + Math.round(v).toLocaleString('it-IT') }

  /** Caption pages: at most 6 words / ~28 characters, breaking after punctuation. */
  function pages(ws) {
    var out = [], start = 0, chars = 0
    ws.forEach(function (w, i) {
      chars += w.length + 1
      var n = i - start + 1, last = w.slice(-1)
      var punct = '.!?:;'.indexOf(last) >= 0 || (last === ',' && n >= 3)
      if (punct || n >= 6 || chars >= 28 || i === ws.length - 1) { out.push([start, i + 1]); start = i + 1; chars = 0 }
    })
    return out
  }

  /* ---------- colours ---------- */
  function hex(c) {
    var s = String(c || '').trim().replace('#', '')
    if (/^[0-9a-f]{3}$/i.test(s)) s = s.replace(/./g, '$&$&')
    if (!/^[0-9a-f]{6}$/i.test(s)) return null
    var n = parseInt(s, 16)
    return [n >> 16 & 255, n >> 8 & 255, n & 255]
  }
  function toHex(p) { return '#' + p.map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2) }).join('') }
  function mix(a, b, x) { var p = hex(a), q = hex(b); return toHex([0, 1, 2].map(function (i) { return p[i] + (q[i] - p[i]) * x })) }
  function A(c, a) { var p = hex(c); return 'rgba(' + p[0] + ',' + p[1] + ',' + p[2] + ',' + Math.max(0, Math.min(1, a)) + ')' }
  function lum(c) { var p = hex(c); return (0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]) / 255 }
  function palette(k) {
    k = k || {}
    var green = hex(k.highlight) ? toHex(hex(k.highlight)) : '#1DB86A'
    var blue = hex(k.accent) ? toHex(hex(k.accent)) : '#4C8DFF'
    // white captions and scenes need a dark ground: the brand background, else its main colour, else navy
    var bg = [k.background, k.main].filter(function (c) { return hex(c) && lum(toHex(hex(c))) <= 0.3 }).map(function (c) { return toHex(hex(c)) })[0] || '#0F1729'
    var tint = function (w, b) { return mix(mix(bg, '#ffffff', w), blue, b) }
    return {
      navy: bg, navy2: tint(0.03, 0.1), panel: tint(0.06, 0.14), steel: tint(0.12, 0.2), steelHi: tint(0.2, 0.25), deep: mix(bg, '#000000', 0.35),
      green: green, greenHi: mix(green, '#ffffff', 0.15), greenLo: mix(green, '#000000', 0.3), blue: blue,
      red: '#E5484D', gold: '#F4C542', goldLo: '#C9971C', purple: '#8E6CFF', teal: '#2EC4B6',
    }
  }

  /* ---------- maths of time: every scene is a pure function of t ---------- */
  function clamp01(x) { return Math.min(Math.max(x, 0), 1) }
  function prog(t, a, b) { return b <= a ? (t >= a ? 1 : 0) : clamp01((t - a) / (b - a)) }
  function ease(x) { x = clamp01(x); return x * x * (3 - 2 * x) }
  function easeOut(x) { return 1 - Math.pow(1 - clamp01(x), 3) }
  function easeIn(x) { return Math.pow(clamp01(x), 2) }
  function back(x) { x = clamp01(x); var c = 1.9; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2) }
  function lerp(a, b, x) { return a + (b - a) * x }
  function frac(x) { return x - Math.floor(x) }
  var sin = Math.sin, cos = Math.cos

  /* ---------- drawing primitives (c = current context, P = current palette) ---------- */
  var c = null, P = palette(), BRAND = { name: '', logo: null }
  function rr(x, y, w, h, r) {
    if (w < 0) { x += w; w = -w }
    if (h < 0) { y += h; h = -h }
    var a = (Array.isArray(r) ? r : [r, r, r, r]).map(function (v) { return Math.max(0, Math.min(v, w / 2, h / 2)) })
    c.beginPath(); c.moveTo(x + a[0], y)
    c.lineTo(x + w - a[1], y); c.arcTo(x + w, y, x + w, y + a[1], a[1])
    c.lineTo(x + w, y + h - a[2]); c.arcTo(x + w, y + h, x + w - a[2], y + h, a[2])
    c.lineTo(x + a[3], y + h); c.arcTo(x, y + h, x, y + h - a[3], a[3])
    c.lineTo(x, y + a[0]); c.arcTo(x, y, x + a[0], y, a[0]); c.closePath()
  }
  function circ(x, y, r) { c.beginPath(); c.arc(x, y, Math.max(0, r), 0, 2 * PI) }
  function ell(x, y, rx, ry) { c.beginPath(); c.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), 0, 0, 2 * PI) }
  function path(pts, close) { c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); if (close) c.closePath() }
  function fill(s) { c.fillStyle = s; c.fill() }
  function stroke(s, w, cap, join) { c.strokeStyle = s; c.lineWidth = w; c.lineCap = cap || 'butt'; c.lineJoin = join || 'miter'; c.stroke() }
  function grad(a, b, x, y, w, h) { var g = c.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, a); g.addColorStop(1, b); return g }
  /** Polyline drawn up to fraction p of its length (SwiftUI trimmedPath). */
  function poly(pts, p, s, w) {
    p = clamp01(p); if (p <= 0) return
    var L = [0]
    for (var i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
    var tot = L[L.length - 1] * p
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1])
    for (i = 1; i < pts.length; i++) {
      if (L[i] <= tot) { c.lineTo(pts[i][0], pts[i][1]); continue }
      var f = (tot - L[i - 1]) / ((L[i] - L[i - 1]) || 1)
      c.lineTo(lerp(pts[i - 1][0], pts[i][0], f), lerp(pts[i - 1][1], pts[i][1], f)); break
    }
    stroke(s, w, 'round', 'round')
  }
  function quad(a, m, b, n) { var o = []; for (var i = 0; i <= n; i++) { var e = i / n; o.push([(1 - e) * (1 - e) * a[0] + 2 * (1 - e) * e * m[0] + e * e * b[0], (1 - e) * (1 - e) * a[1] + 2 * (1 - e) * e * m[1] + e * e * b[1]]) } return o }
  function font(size, weight) { return (weight || 800) + ' ' + size + 'px ' + FONT }
  /** Text centred on a point, shrunk to fit maxW. */
  function label(s, size, color, x, y, maxW, weight) {
    s = String(s); maxW = maxW || 860
    c.font = font(size, weight); var w = c.measureText(s).width
    if (w > maxW) c.font = font(size * maxW / w, weight)
    c.fillStyle = color || '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, x, y)
  }
  function glow(x, y, r, color, a) {
    var g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, A(color, a == null ? 0.35 : a)); g.addColorStop(1, A(color, 0))
    circ(x, y, r); fill(g)
  }
  function ring(x, y, r, s, w) { circ(x, y, r); stroke(s, w) }
  function note(x, y, w, ang, al) {
    c.save(); c.globalAlpha *= al == null ? 1 : clamp01(al); c.translate(x, y); c.rotate(ang || 0)
    var h = w * 0.52
    rr(-w / 2, -h / 2 + 6, w, h, 12); fill('rgba(0,0,0,.25)')
    rr(-w / 2, -h / 2, w, h, 12); fill(grad(P.greenHi, P.greenLo, -w / 2, -h / 2, w, h))
    rr(-w / 2 + w * 0.05, -h / 2 + w * 0.05, w * 0.9, h - w * 0.1, 7); stroke('rgba(255,255,255,.5)', Math.max(2, w * 0.018))
    circ(0, 0, h * 0.3); fill('rgba(255,255,255,.92)')
    label('€', h * 0.4, P.greenLo, 0, 0)
    c.restore()
  }
  function coin(x, y, r, spin, al) {
    c.save(); c.globalAlpha *= al == null ? 1 : clamp01(al); c.translate(x, y); c.scale(Math.max(0.18, Math.abs(cos(spin || 0))), 1)
    circ(0, 0, r); fill(P.goldLo); circ(0, -r * 0.06, r * 0.86); fill(P.gold)
    label('€', r * 0.95, P.goldLo, 0, -r * 0.04)
    c.restore()
  }
  function flatCoin(x, y, w) {
    var h = w * 0.32
    ell(x, y + h * 0.35, w / 2, h / 2); fill(P.goldLo)
    ell(x, y, w / 2, h / 2); fill(P.gold)
    ell(x, y, w * 0.32, h * 0.3); stroke(A(P.goldLo, 0.6), 3)
  }
  function person(x, y, color) { circ(x, y, 46); fill(color); rr(x - 86, y + 58, 172, 132, [80, 80, 18, 18]); fill(color) }
  function withT(x, y, s, fn) { c.save(); c.translate(x, y); c.scale(s, s); fn(); c.restore() }

  /* ---------- scenes: 900×900 space, t runs from 0 to dur while the line is spoken ---------- */
  var S = {}
  S.distribuzione = function (t, dur, sh) {
    var xs = [160, 450, 740], headY = 600, cols = ['#DCE6FF', '#C9F2DC', '#FFE9B8']
    var enter = back(prog(t, 0, 0.45))
    glow(450, 170, 300, P.green, 0.22)
    c.save(); c.translate(450, 170); c.scale(enter, enter); c.translate(-450, -170)
    rr(260, 60, 380, 220, 36); fill(grad(P.steelHi, P.panel, 260, 60, 380, 220)); stroke(P.green, 7)
    ;[40, 64, 52, 88].forEach(function (h, i) { rr(300 + i * 30, 230 - h, 20, h, 5); fill(A(P.green, 0.9)) })
    label(sh.alt || 'ETF', 50, '#fff', 520, 150, 210)
    rr(380, 262, 140, 14, 7); fill(P.navy)
    c.restore()
    // money flying out to the people, one every quarter of a second
    var landed = [0, 0, 0], lastLand = [-9, -9, -9], step = 0.24, fly = 0.9
    for (var i = 0; i < 80; i++) {
      var t0 = 0.4 + i * step
      if (t0 > Math.max(dur - 0.6, 1.2)) break
      var k = [1, 0, 2, 0, 2, 1][i % 6], x = prog(t, t0, t0 + fly)
      if (x >= 1) { landed[k]++; lastLand[k] = t0 + fly; continue }
      if (x <= 0) continue
      var e = easeIn(x) * 0.35 + x * 0.65
      // out of the slot, a small toss, down into the person's hands
      var px = (1 - e) * (1 - e) * 450 + 2 * (1 - e) * e * (450 + xs[k]) / 2 + e * e * xs[k]
      var py = (1 - e) * (1 - e) * 300 + 2 * (1 - e) * e * 250 + e * e * (headY - 110)
      var grow = lerp(0.35, 1, easeOut(prog(x, 0, 0.25)))
      if (i % 2 === 0) note(px, py, 130 * grow, sin(i + t * 5) * 0.5); else coin(px, py, 32 * grow, t * 9 + i)
    }
    for (k = 0; k < 3; k++) {
      var since = t - lastLand[k]
      if (since < 0.5) ring(xs[k], headY, 60 + since * 140, A(P.green, 1 - since * 2), 8)
      person(xs[k], headY, cols[k])
      for (var j = 0; j < Math.min(landed[k], 7); j++) flatCoin(xs[k], headY + 230 - j * 16, 96)
      if (landed[k] > 0) withT(xs[k], headY - 108, back(prog(since, 0, 0.3)), function () { rr(-58, -30, 116, 60, 30); fill(P.green); label('+€', 36, '#fff', 0, 0) })
    }
  }
  S.accumulo = function (t, dur, sh) {
    var ox = 264, oy = 284, ow = 372, oh = 362 // the opening, inset 54 inside the 480×470 safe at 210,230
    var closeAt = Math.max(Math.min(dur * 0.72, dur - 1.1), 1.6)
    var close = back(prog(t, closeAt, closeAt + 0.55))
    var target = sh.number && sh.number.indexOf('%') < 0 ? amount(sh.number) : null
    rr(250, 770, 400, 100, 28); fill('rgba(0,0,0,.45)'); stroke(A(P.green, 0.7), 4)
    var f = easeOut(prog(t, 0.3, closeAt + 0.3))
    if (target != null) label(euro(target * f), 60, P.greenHi, 450, 820, 360)
    else { rr(290, 806, 320, 28, 14); fill('rgba(255,255,255,.12)'); if (f > 0) { rr(290, 806, 320 * f, 28, 14); fill(P.greenHi) } } // no amount in the line: a gauge, not an invented figure
    glow(450, 470, 360, P.blue, 0.18)
    rr(250, 690, 80, 40, 10); fill(P.steel); rr(570, 690, 80, 40, 10); fill(P.steel)
    rr(210, 230, 480, 470, 44); fill(grad(P.steelHi, P.steel, 210, 230, 480, 470)); stroke('rgba(255,255,255,.25)', 5)
    rr(ox, oy, ow, oh, 26); fill(P.deep)
    var step = 0.3, fall = 0.85, inside = 0, i
    for (i = 0; i < 60; i++) { var t0 = 0.25 + i * step; if (t0 + fall > closeAt + 0.1) break; if (t >= t0 + fall) inside++ }
    for (var j = 0; j < Math.min(inside, 14); j++) {
      var nx = ox + 30 + (j % 2) * 14, ny = oy + oh - 40 - j * 15, nw = ow - 74
      rr(nx, ny, nw, 34, 6); fill(grad(P.greenHi, P.greenLo, nx, ny, nw, 34))
      rr(nx + 6, ny + 6, nw - 12, 22, 4); stroke('rgba(255,255,255,.35)', 2)
    }
    // door, hinged on the left edge of the opening
    var hx = ox, top = oy - 6, bottom = oy + oh + 6, dw = lerp(-120, ow, close), skew = 46 * (1 - Math.min(close, 1))
    path([[hx, top], [hx + dw, top - skew], [hx + dw, bottom + skew], [hx, bottom]], true)
    fill(close > 0.15 ? P.steelHi : mix(P.steel, P.blue, 0.15)); stroke('rgba(255,255,255,.3)', 4)
    if (close > 0.55) {
      var cx = hx + dw / 2, cy = (top + bottom) / 2, spin = (t - closeAt) * 5
      ring(cx, cy, 74, 'rgba(255,255,255,.75)', 10)
      for (var k = 0; k < 8; k++) { var a = spin + k * PI / 4; path([[cx + cos(a) * 44, cy + sin(a) * 44], [cx + cos(a) * 64, cy + sin(a) * 64]]); stroke('rgba(255,255,255,.75)', 8, 'round') }
      circ(cx, cy, 22); fill('rgba(255,255,255,.85)')
      var lock = prog(t, closeAt + 0.6, closeAt + 0.9)
      if (lock > 0) { circ(ox + ow - 40, oy + 40, 16); fill(A(P.green, lock)); glow(ox + ow - 40, oy + 40, 60, P.green, 0.5 * lock) }
    }
    // notes falling in from the top, shrinking as they go inside
    for (i = 0; i < 60; i++) {
      t0 = 0.25 + i * step
      if (t0 + fall > closeAt + 0.1) break
      var x = prog(t, t0, t0 + fall)
      if (x <= 0 || x >= 1) continue
      note(450 + sin(i * 2.3) * 70 * (1 - x), lerp(10, oy + oh / 2, easeIn(x)), lerp(170, 110, x), sin(i * 1.7 + t * 3) * 0.35 * (1 - x), prog(x, 0, 0.12) * (1 - prog(x, 0.75, 1)))
    }
  }
  function chart(up) {
    return function (t, dur, sh) {
      var vals = up ? [0.08, 0.14, 0.1, 0.22, 0.18, 0.32, 0.28, 0.44, 0.38, 0.55, 0.5, 0.68, 0.62, 0.8, 0.92]
        : [0.88, 0.84, 0.86, 0.72, 0.76, 0.62, 0.66, 0.5, 0.54, 0.42, 0.46, 0.3, 0.34, 0.2, 0.12]
      var color = up ? P.green : P.red, ax = 90, ay = 160, aw = 720, ah = 600
      for (var k = 0; k <= 4; k++) { var y = ay + k * ah / 4; path([[ax, y], [ax + aw, y]]); stroke('rgba(255,255,255,.08)', 3) }
      var pts = vals.map(function (v, i) { return [ax + i / (vals.length - 1) * aw, ay + ah - v * ah] })
      var f = easeOut(prog(t, 0.15, Math.max(0.9, dur * 0.75))) * (pts.length - 1), n = Math.floor(f)
      var shown = pts.slice(0, n + 1)
      if (n < pts.length - 1) { var a = pts[n], b = pts[n + 1], x = f - n; shown.push([a[0] + (b[0] - a[0]) * x, a[1] + (b[1] - a[1]) * x]) }
      var tip = shown[shown.length - 1]
      path([[ax, ay + ah]].concat(shown, [[tip[0], ay + ah]]), true)
      var g = c.createLinearGradient(0, ay, 0, ay + ah); g.addColorStop(0, A(color, 0.45)); g.addColorStop(1, A(color, 0)); fill(g)
      path(shown); stroke(color, 14, 'round', 'round')
      glow(tip[0], tip[1], 70 + 10 * sin(t * 6), color, 0.6)
      circ(tip[0], tip[1], 18); fill('#fff'); stroke(color, 6)
      var tag = sh.number || (up ? '+' : '−'), bw = Math.max(110, tag.length * 30 + 50)
      var bx = Math.min(Math.max(tip[0], ax + bw / 2), ax + aw - bw / 2), by = up ? tip[1] - 80 : tip[1] + 80
      rr(bx - bw / 2, by - 34, bw, 68, 34); fill(color); label(tag, 40, '#fff', bx, by, bw - 24)
    }
  }
  S.crescita = chart(true)
  S.calo = chart(false)
  S.interesse = function (t, dur, sh) {
    var heights = [2, 3, 4, 6, 9, 14], total = 38, span = Math.max(dur * 0.75 - 0.3, 1.2), idx = 0
    heights.forEach(function (h, k) {
      var x = 145 + k * 122
      for (var j = 0; j < h; j++) {
        var t0 = 0.3 + idx / total * span; idx++
        var a = prog(t, t0, t0 + 0.22)
        if (a > 0) flatCoin(x, 790 - j * 26 - (1 - easeIn(a)) * 60, 98)
      }
      label(String(k + 1), 34, 'rgba(255,255,255,.6)', x, 850, 860, 700)
    })
    var grow = ease(prog(t, 0.6, 0.6 + span))
    c.setLineDash([26, 18]); poly(quad([110, 700], [620, 700], [790, 210], 40), grow, P.green, 12); c.setLineDash([])
    if (grow > 0.97) { path([[752, 222], [798, 200], [784, 252]]); stroke(P.green, 12, 'round', 'round') }
    if (sh.number) { rr(120, 120, 260, 80, 40); fill(P.green); label(sh.number, 44, '#fff', 250, 160, 230) }
  }
  S.commissioni = function (t, dur, sh) {
    var fx = 100, fy = 330, fw = 700, fh = 170, pct = 30 // illustrative bar length only, never printed as a figure
    var end = Math.max(1.2, dur * 0.82), bite = ease(prog(t, 0.5, end)), keptW = fw * (1 - pct / 100 * bite)
    c.setLineDash([18, 12]); rr(fx, fy, fw, fh, 30); stroke(A(P.red, 0.7), 5); c.setLineDash([])
    c.save(); c.beginPath(); c.rect(fx, fy - 10, keptW, fh + 20); c.clip()
    rr(fx, fy, fw, fh, 30); fill(grad(P.greenHi, P.greenLo, fx, fy, fw, fh))
    for (var k = 0; k < 8; k++) { var x = fx + 44 + k * 88; rr(x - 32, fy + 34, 64, fh - 68, 10); stroke('rgba(255,255,255,.35)', 3); label('€', 46, 'rgba(255,255,255,.85)', x, fy + fh / 2) }
    c.restore()
    for (var i = 0; i < 40; i++) {
      var t0 = 0.5 + i * 0.32
      if (t0 > end) break
      var p = prog(t, t0, t0 + 0.9)
      if (p <= 0 || p >= 1) continue
      var w0 = fw * (1 - pct / 100 * ease(prog(t0, 0.5, end)))
      c.save(); c.globalAlpha *= 1 - p; c.translate(fx + w0 + 40 * p + 30, fy + fh / 2 - 260 * easeOut(p) + (i % 3) * 30); c.rotate(p * 2.4 * (i % 2 === 0 ? 1 : -1))
      rr(-30, -40, 60, 80, 12); fill(P.red); label('−', 44, '#fff', 0, 0)
      c.restore()
    }
    label('−€', 120, P.red, 450, 660)
    label(sh.number ? 'di costi' : 'di soldi in meno', 40, 'rgba(255,255,255,.7)', 450, 760, 860, 700)
  }
  S.tasse = function (t, dur, sh) {
    var day = sh.day || 30, cx = 250, cy = 120, cw = 400, ch = 460, flips = 4, every = 0.38
    var done = Math.min(flips, Math.floor(Math.max(0, t - 0.3) / every))
    function page(d) {
      rr(cx, cy + 10, cw, ch, 34); fill('rgba(0,0,0,.3)')
      rr(cx, cy, cw, ch, 34); fill('#fff')
      rr(cx, cy, cw, 120, [34, 34, 0, 0]); fill(P.red)
      ;[cx + 100, cx + cw - 100].forEach(function (x) { rr(x - 14, cy - 30, 28, 70, 14); fill('#D9DEE8') })
      label(String(Math.max(1, d)), 210, P.navy, cx + cw / 2, cy + 300)
    }
    page(done < flips ? day - flips + done + 1 : day)
    if (done < flips) {
      // the torn page flies off up-left and is gone before the next one tears
      var x = frac(Math.max(0, t - 0.3) / every), f = easeOut(prog(x, 0, 0.7))
      c.save(); c.globalAlpha *= 1 - prog(x, 0, 0.5)
      c.translate(cx + cw / 2, cy); c.rotate(-0.7 * f); c.translate(-cx - cw / 2 - 260 * f, -cy - 420 * f)
      page(day - flips + done); c.restore()
    }
    var left = flips - done
    label(left === 0 ? 'Oggi' : left === 1 ? '−1 giorno' : '−' + left + ' giorni', 64, left === 0 ? P.red : '#fff', 450, 680)
    var a0 = Math.max(0.3 + flips * every + 0.2, dur * 0.5), st = prog(t, a0, a0 + 0.25)
    if (st > 0) {
      var s = lerp(2.4, 1, easeIn(st))
      c.save(); c.globalAlpha *= st; c.translate(450, 430); c.rotate(-14 * PI / 180); c.scale(s, s)
      rr(-230, -62, 460, 124, 20); fill('rgba(255,255,255,.85)'); stroke(P.red, 12)
      label(sh.due === false ? 'FISCO' : 'SCADENZA', 72, P.red, 0, 0, 420)
      c.restore()
    }
  }
  S.minusvalenze = function (t, dur) {
    var px = 450, py = 250, gap = Math.max(0.5, dur * 0.18), drops = [0.5, 0.5 + gap, 0.5 + 2 * gap]
    var bal = drops.reduce(function (s, d) { return s + ease(prog(t, d + 0.45, d + 0.9)) }, 0) / 3
    var since = t - (drops[2] + 0.9), wobble = since > 0 ? sin(since * 10) * 0.05 * Math.exp(-since * 3) : 0
    var a = 0.3 * (1 - bal) + wobble
    rr(438, py, 24, 560, 12); fill(P.steelHi); rr(320, 790, 260, 36, 18); fill(P.steelHi)
    var L = [px - 320 * cos(a), py + 320 * sin(a)], R = [px + 320 * cos(a), py - 320 * sin(a)]
    path([L, R]); stroke('rgba(255,255,255,.9)', 18, 'round')
    circ(px, py, 24); fill(P.gold)
    function pan(p) {
      var bx = p[0], by = p[1] + 200
      c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(bx - 100, by); c.moveTo(p[0], p[1]); c.lineTo(bx + 100, by); stroke('rgba(255,255,255,.5)', 4)
      c.beginPath(); c.moveTo(bx - 120, by); c.quadraticCurveTo(bx, by + 70, bx + 120, by); fill('rgba(255,255,255,.9)')
      return [bx, by]
    }
    var lb = pan(L), rb = pan(R)
    rr(lb[0] - 80, lb[1] - 128, 160, 128, 18); fill(P.red); label('−', 96, '#fff', lb[0], lb[1] - 64)
    drops.forEach(function (d, k) {
      var x = prog(t, d, d + 0.45)
      if (x <= 0) return
      var y = rb[1] - 46 - k * 46 - (1 - easeIn(x)) * 420
      rr(rb[0] - 70, y - 21, 140, 42, 12); fill(P.green); label('+', 40, '#fff', rb[0], y)
    })
    if (bal > 0.98) label('=', 120, P.green, 450, 120)
  }
  S.diversificazione = function (t) {
    var cx = 450, cy = 440, R = 320, hole = 130, split = ease(prog(t, 0.5, 1.4))
    var parts = [0.3, 0.24, 0.2, 0.15, 0.11], cols = [P.green, P.blue, P.gold, P.purple, P.teal]
    var start = -PI / 2 + t * 0.18, pop = back(prog(t, 0, 0.5))
    parts.forEach(function (f, k) {
      var end = start + f * 2 * PI, mid = (start + end) / 2, off = 34 * split
      var ox = cx + cos(mid) * off, oy = cy + sin(mid) * off
      c.beginPath(); c.arc(ox, oy, R * pop, start, end, false); c.arc(ox, oy, hole * pop, end, start, true); c.closePath()
      fill(split < 0.02 ? P.green : cols[k]) // slice sizes are illustrative, so no percentages are printed
      start = end
    })
    label(split < 0.5 ? '1' : String(parts.length), 110, '#fff', cx, cy)
  }
  S.confronto = function (t, dur, sh) {
    var a = sh.title || 'A', b = sh.alt || 'B', low = (a + b).toLowerCase()
    var money = low.indexOf('accumul') >= 0 || low.indexOf('distribu') >= 0
    function panel(x0, dx, text, color, outflow) {
      c.save(); c.translate(dx, 0)
      rr(x0, 90, 400, 700, 40); fill(P.panel); stroke(A(color, 0.9), 6)
      rr(x0, 90, 400, 130, [40, 40, 0, 0]); fill(color)
      var mx = x0 + 200
      label(text, 54, '#fff', mx, 155, 360)
      if (money) {
        rr(mx - 110, 520, 220, 170, 26); fill(P.steelHi)
        for (var i = 0; i < 4; i++) {
          var x = frac(t * 0.8 + i / 4)
          var y = outflow ? lerp(560, 230, x) : lerp(230, 580, x)
          var px = mx + (outflow ? sin(i * 1.9) * 120 * x : sin(i * 1.9) * 40 * (1 - x))
          coin(px, y, 34, t * 6 + i, outflow ? 1 - x * 0.7 : Math.min(1, (1 - x) * 3))
        }
        rr(mx - 110, 520, 220, 30, 12); fill(A(P.steelHi, 0.9))
        label(outflow ? '→ a te' : '↺ nel fondo', 34, 'rgba(255,255,255,.8)', mx, 740, 360, 700)
      } else {
        (outflow ? [120, 180, 150, 230] : [90, 170, 240, 320]).forEach(function (h, i) {
          var hh = h * ease(prog(t, 0.6 + i * 0.12, 1.1 + i * 0.12))
          rr(x0 + 70 + i * 72, 720 - hh, 48, hh, 10); fill(color)
        })
      }
      c.restore()
    }
    panel(30, -520 * (1 - back(prog(t, 0, 0.5))), a, P.green, true)
    panel(470, 520 * (1 - back(prog(t, 0.15, 0.65))), b, P.blue, false)
    withT(450, 440, back(prog(t, 0.5, 0.9)) * (1 + 0.05 * sin(t * 5)), function () { circ(0, 0, 70); fill('#fff'); label('VS', 54, P.navy, 0, 0) })
  }
  S.domanda = function (t) {
    for (var k = 0; k < 3; k++) { var ph = frac(t * 0.6 + k / 3); ring(450, 420, 140 + 300 * ph, A(P.green, (1 - ph) * 0.45), 8) }
    glow(450, 420, 300, P.green, 0.3)
    var h = Math.abs(sin(t * 3.4)) * 130, squash = h < 25 ? 1 - 0.12 * (1 - h / 25) : 1, sh = 1 - h / 300
    ell(450, 818, 130 * sh, 18 * sh); fill('rgba(0,0,0,.35)')
    c.save(); c.translate(450, 790 - h); c.scale(2 - squash, squash); c.rotate(sin(t * 1.7) * 0.08)
    c.font = font(520, 900); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText('?', 0, 0)
    c.restore()
  }
  S.checklist = function (t, dur) {
    var rows = 4, gap = Math.max(0.5, (dur * 0.8 - 0.4) / rows), widths = [420, 340, 460, 300]
    for (var k = 0; k < rows; k++) {
      var y = 170 + k * 160, enter = easeOut(prog(t, k * 0.1, k * 0.1 + 0.45))
      c.save(); c.translate(400 * (1 - enter), 0); c.globalAlpha *= enter
      var tk = 0.45 + k * gap, done = prog(t, tk, tk + 0.3)
      rr(110, y - 55, 110, 110, 28); fill(done > 0 ? P.green : P.panel); stroke(done > 0 ? P.green : 'rgba(255,255,255,.5)', 6)
      rr(270, y - 26, widths[k], 52, 26); fill(done > 0 ? 'rgba(255,255,255,.85)' : 'rgba(255,255,255,.2)')
      if (done > 0) {
        poly([[138, y + 2], [160, y + 26], [196, y - 26]], done, '#fff', 16)
        if (done < 1) glow(165, y, 120, P.green, 0.5 * (1 - done))
      }
      c.restore()
    }
  }
  S.app = function (t, dur, sh) {
    var enter = back(prog(t, 0, 0.5))
    glow(450, 450, 420, P.green, 0.18)
    c.save(); c.translate(450, 450 + 300 * (1 - enter))
    rr(-210, -430, 420, 860, 70); fill('#070B16'); stroke('rgba(255,255,255,.3)', 6)
    rr(-192, -412, 384, 824, 54); fill(grad(P.navy2, P.navy, -192, -412, 384, 824))
    rr(-64, -400, 128, 36, 18); fill('#000')
    label('Portafoglio', 30, 'rgba(255,255,255,.6)', 0, -310, 860, 700)
    var amt = sh.number && sh.number.indexOf('%') < 0 ? amount(sh.number) : null
    if (amt != null) label(euro(amt * easeOut(prog(t, 0.3, 1.6))), 62, '#fff', 0, -245, 340)
    else { rr(-130, -268, 260 * easeOut(prog(t, 0.3, 1.2)), 44, 22); fill('rgba(255,255,255,.85)') } // no amount in the line: a placeholder bar
    if (sh.number.indexOf('%') >= 0) { rr(-70, -195, 140, 44, 22); fill(A(P.green, 0.25)); label(sh.number, 28, P.greenHi, 0, -173, 130) }
    var vals = [0.2, 0.35, 0.3, 0.5, 0.45, 0.62, 0.58, 0.8, 0.9]
    poly(vals.map(function (v, i) { return [-160 + i / 8 * 320, 70 - v * 190] }), easeOut(prog(t, 0.5, 1.8)), P.green, 8)
    ;[['Azioni', 0.6, P.green], ['Obbligazioni', 0.3, P.blue], ['Liquidità', 0.1, P.gold]].forEach(function (a, k) {
      var y = 130 + k * 82
      label(a[0], 24, 'rgba(255,255,255,.7)', -80, y - 22, 200, 600)
      rr(-160, y, 320, 22, 11); fill('rgba(255,255,255,.1)')
      rr(-160, y, 320 * a[1] * ease(prog(t, 0.9 + k * 0.2, 1.6 + k * 0.2)) + 0.1, 22, 11); fill(a[2])
    })
    for (var k = 0; k < 4; k++) { circ(-120 + k * 80, 375, 14); fill(k === 0 ? 'rgba(255,255,255,.9)' : 'rgba(255,255,255,.3)') }
    c.restore()
  }
  S.protezione = function (t) {
    for (var k = 0; k < 3; k++) { var ph = frac(t * 0.7 + k / 3); ring(450, 450, 300 + 160 * ph, A(P.green, (1 - ph) * 0.35), 8) }
    for (k = 0; k < 4; k++) { // darts bouncing off
      var p = frac(t * 0.55 + k * 0.25), fromLeft = k % 2 === 0, y = 280 + k * 100
      var edge = fromLeft ? 200 : 700, start = fromLeft ? -60 : 960, dirIn = p < 0.6
      var x = dirIn ? lerp(start, edge, p / 0.6) : lerp(edge, start + (fromLeft ? 120 : -120), (p - 0.6) / 0.4)
      c.save(); c.globalAlpha *= dirIn ? 1 : 1 - (p - 0.6) / 0.4
      c.translate(x, y + (dirIn ? 0 : -(p - 0.6) * 300)); c.scale(fromLeft === dirIn ? 1 : -1, 1)
      path([[-70, 0], [0, 0]]); stroke(P.red, 10, 'round')
      path([[0, -18], [26, 0], [0, 18]], true); fill(P.red)
      c.restore()
    }
    c.save(); c.translate(450, 450); var pop = back(prog(t, 0, 0.5)); c.scale(pop, pop)
    c.beginPath(); c.moveTo(0, -300)
    c.quadraticCurveTo(120, -230, 240, -220); c.quadraticCurveTo(250, 160, 0, 320)
    c.quadraticCurveTo(-250, 160, -240, -220); c.quadraticCurveTo(-120, -230, 0, -300)
    var g = c.createLinearGradient(0, -300, 0, 320); g.addColorStop(0, P.greenHi); g.addColorStop(1, P.greenLo)
    fill(g); stroke('rgba(255,255,255,.9)', 12)
    poly([[-100, 10], [-25, 85], [110, -70]], easeOut(prog(t, 0.45, 0.95)), '#fff', 34)
    c.restore()
  }
  S.tempo = function (t, dur, sh) {
    var cx = 450, cy = 360, R = 270
    glow(cx, cy, 380, P.blue, 0.2)
    circ(cx, cy, R); fill(P.panel); ring(cx, cy, R, 'rgba(255,255,255,.85)', 14)
    for (var k = 0; k < 12; k++) {
      var a = k / 12 * 2 * PI
      path([[cx + cos(a) * (R - 50), cy + sin(a) * (R - 50)], [cx + cos(a) * (R - 22), cy + sin(a) * (R - 22)]])
      stroke(k % 3 === 0 ? 'rgba(255,255,255,.9)' : 'rgba(255,255,255,.4)', k % 3 === 0 ? 12 : 7, 'round')
    }
    var spin = easeOut(prog(t, 0.2, dur)) * dur
    ;[[R * 0.5, 18, spin * 1.1 - 1.2, '#fff'], [R * 0.78, 12, spin * 9 - 1.57, P.green]].forEach(function (h) {
      path([[cx, cy], [cx + cos(h[2]) * h[0], cy + sin(h[2]) * h[0]]]); stroke(h[3], h[1], 'round')
    })
    circ(cx, cy, 20); fill(P.green)
    if (sh.years) label('Anno ' + Math.max(1, Math.round(sh.years * ease(prog(t, 0.2, Math.max(1, dur * 0.85))))), 120, '#fff', 450, 760)
    else label('Anno dopo anno', 84, '#fff', 450, 760) // no number of years in the line: none is invented
  }
  S.obiettivo = function (t, dur) {
    var cx = 520, cy = 400, pop = back(prog(t, 0, 0.45))
    ;[290, 220, 150, 80].forEach(function (r, k) { circ(cx, cy, r * pop); fill(k % 2 === 0 ? P.red : '#fff') })
    var hitAt = Math.min(0.9, dur * 0.4), fly = prog(t, 0.3, hitAt), fx = -150, fy = 900
    var dir = Math.atan2(cy - fy, cx - fx), since = t - hitAt
    if (since > 0) ring(cx, cy, 80 + since * 400, A(P.gold, Math.max(0, 1 - since * 2)), 10)
    if (fly <= 0) return
    var e = easeIn(fly) * 0.3 + fly * 0.7, wob = since > 0 ? sin(since * 35) * 0.06 * Math.exp(-since * 5) : 0
    c.save(); c.translate(lerp(fx, cx, e), lerp(fy, cy, e)); c.rotate(dir + wob)
    path([[-300, 0], [0, 0]]); stroke('#F3E9D2', 14, 'round')
    path([[10, 0], [-36, -22], [-36, 22]], true); fill(P.steelHi)
    ;[-1, 1].forEach(function (s) { path([[-300, 0], [-340, 34 * s], [-260, 34 * s], [-230, 0]], true); fill(P.green) })
    c.restore()
  }
  S.errore = function (t) {
    for (var k = 0; k < 2; k++) { var ph = frac(t * 0.8 + k / 2); ring(450, 450, 260 + 200 * ph, A(P.red, (1 - ph) * 0.4), 10) }
    glow(450, 450, 380, P.red, 0.3)
    var shake = sin(t * 42) * 16 * Math.exp(-t * 2.2) + sin(t * 40) * 8 * Math.max(0, 1 - frac(t / 2.2) * 6)
    c.save(); c.translate(450 + shake, 450); var pop = back(prog(t, 0, 0.4)); c.scale(pop, pop)
    path([[0, -290], [310, 250], [-310, 250]], true); fill(P.red); stroke(P.red, 60, 'butt', 'round'); stroke('rgba(255,255,255,.9)', 10, 'butt', 'round')
    rr(-24, -150, 48, 240, 24); fill('#fff'); circ(0, 160, 30); fill('#fff')
    c.restore()
  }
  S.cta = function (t, dur, sh) {
    var pop = back(prog(t, 0, 0.55))
    glow(450, 300, 380, P.green, 0.3)
    withT(450, 290, pop, function () {
      rr(-170, -156, 340, 340, 80); fill('rgba(0,0,0,.35)')
      if (BRAND.logo) { c.save(); rr(-170, -170, 340, 340, 80); c.clip(); c.drawImage(BRAND.logo, -170, -170, 340, 340); c.restore() }
      else { rr(-170, -170, 340, 340, 80); fill(grad(P.greenHi, P.greenLo, -170, -170, 340, 340)); label((BRAND.name || '★').charAt(0).toUpperCase(), 200, '#fff', 0, 10, 300, 900) }
      rr(-170, -170, 340, 340, 80); stroke('rgba(255,255,255,.25)', 4)
    })
    var b = back(prog(t, 0.35, 0.8)), ph = frac(t * 0.9)
    withT(450, 640, b * (1 + 0.04 * sin(t * 6)), function () {
      if (b > 0.9) { rr(-290 - 40 * ph, -72 - 40 * ph, 580 + 80 * ph, 144 + 80 * ph, 72 + 40 * ph); stroke(A(P.green, 1 - ph), 8) }
      rr(-290, -72, 580, 144, 72); fill(P.green)
      label(sh.title || ('Prova ' + (BRAND.name || 'l’app')), 54, '#fff', 0, 0, 520)
    })
    label(sh.alt || 'Link in bio', 40, A('#ffffff', 0.8 * clamp01(b)), 450, 790, 860, 700)
  }

  /* ---------- icons: pictograms for topics that are not about money (scene "icone") ----------
     Each draws centred on 0,0 inside ±105: white strokes, the accent k, t animates the small details. */
  var WH = '#ffffff'
  function sk(w) { stroke(WH, w || 10, 'round', 'round') }
  function star4(x, y, r) { c.beginPath(); c.moveTo(x, y - r); c.quadraticCurveTo(x, y, x + r, y); c.quadraticCurveTo(x, y, x, y + r); c.quadraticCurveTo(x, y, x - r, y); c.quadraticCurveTo(x, y, x, y - r); c.closePath() }
  function man(x, y, s, col) { circ(x, y - 45 * s, 38 * s); fill(col); c.beginPath(); c.arc(x, y + 92 * s, 76 * s, PI, 0); c.closePath(); fill(col) }
  var ICONS = {
    telefono: function (k) { rr(-62, -104, 124, 208, 26); fill(P.deep); sk(); rr(-48, -84, 96, 150, 10); fill(A(k, 0.6)); rr(-36, -70, 52, 16, 8); fill(A(WH, 0.85)); rr(-16, -44, 52, 16, 8); fill(A(WH, 0.6)); circ(0, 86, 9); fill(WH) },
    server: function (k, t) { for (var i = 0; i < 3; i++) { var y = -92 + i * 64; rr(-92, y, 184, 52, 12); fill(P.deep); sk(9); circ(-60, y + 26, 9); fill(frac(t * 1.5 + i / 3) < 0.5 ? k : A(WH, 0.3)); path([[-24, y + 26], [64, y + 26]]); stroke(A(WH, 0.5), 8, 'round') } },
    cloud: function (k) { c.beginPath(); c.arc(-50, 8, 45, PI * 0.5, PI * 1.5); c.arc(-5, -30, 58, PI, PI * 1.9); c.arc(52, 5, 48, PI * 1.6, PI * 2.5); c.closePath(); fill(A(k, 0.6)); sk() },
    ia: function (k, t) { star4(-12, 12, 88 * (1 + 0.06 * sin(t * 4))); fill(k); sk(7); star4(64, -62, 30 * (1 + 0.15 * sin(t * 4 + 2))); fill(WH) },
    chip: function (k, t) { for (var i = 0; i < 4; i++) { var o = -45 + i * 30; path([[o, -70], [o, -96]]); sk(9); path([[o, 70], [o, 96]]); sk(9); path([[-70, o], [-96, o]]); sk(9); path([[70, o], [96, o]]); sk(9) } rr(-70, -70, 140, 140, 18); fill(P.deep); sk(); rr(-38, -38, 76, 76, 10); fill(A(k, 0.55 + 0.4 * Math.abs(sin(t * 2)))) },
    lucchetto: function (k) { c.beginPath(); c.arc(0, -28, 48, PI, 0); stroke(WH, 16, 'round'); rr(-76, -30, 152, 124, 22); fill(k); sk(); circ(0, 18, 15); fill(P.deep); rr(-6, 22, 12, 38, 4); fill(P.deep) },
    wifi: function (k, t) { var on = Math.floor(frac(t * 0.8) * 4); [40, 80, 120].forEach(function (r, i) { c.beginPath(); c.arc(0, 62, r, PI * 1.25, PI * 1.75); stroke(i < on ? WH : A(WH, 0.3), 16, 'round') }); circ(0, 62, 14); fill(k) },
    offline: function () { [40, 80, 120].forEach(function (r) { c.beginPath(); c.arc(0, 62, r, PI * 1.25, PI * 1.75); stroke(A(WH, 0.35), 16, 'round') }); circ(0, 62, 14); fill(A(WH, 0.35)); path([[-88, -78], [88, 92]]); stroke(P.red, 18, 'round') },
    fulmine: function () { path([[22, -105], [-60, 12], [-5, 12], [-26, 105], [62, -16], [6, -16]], true); fill(P.gold); sk(7) },
    documento: function (k) { path([[-66, -96], [34, -96], [70, -60], [70, 96], [-66, 96]], true); fill(P.deep); sk(); path([[34, -96], [34, -60], [70, -60]]); sk(8); for (var i = 0; i < 4; i++) { rr(-44, -28 + i * 30, i === 3 ? 60 : 88, 12, 6); fill(A(k, 0.85)) } },
    persona: function (k) { man(0, 0, 1.1, k) },
    gruppo: function (k) { man(-62, 18, 0.62, A(WH, 0.75)); man(62, 18, 0.62, A(WH, 0.75)); man(0, -4, 0.8, k) },
    globo: function (k, t) { circ(0, 0, 92); fill(A(k, 0.5)); sk(9); ell(0, 0, 92 * Math.abs(cos(t * 0.8)), 92); sk(6); path([[-92, 0], [92, 0]]); sk(6); path([[-78, -46], [78, -46]]); sk(5); path([[-78, 46], [78, 46]]); sk(5) },
    orologio: function (k, t) { circ(0, 0, 92); fill(P.deep); sk(); var a = t * 0.5, b = t * 4; path([[0, 0], [sin(a) * 46, -cos(a) * 46]]); sk(12); path([[0, 0], [sin(b) * 70, -cos(b) * 70]]); stroke(k, 9, 'round'); circ(0, 0, 10); fill(k) },
    tachimetro: function (k, t) { var v = 0.55 + 0.4 * sin(t * 1.5), a = PI + PI * v; c.beginPath(); c.arc(0, 32, 92, PI, 0); stroke(A(WH, 0.25), 22, 'butt'); c.beginPath(); c.arc(0, 32, 92, PI, a); stroke(k, 22, 'butt'); path([[0, 32], [cos(a) * 74, 32 + sin(a) * 74]]); sk(10); circ(0, 32, 14); fill(WH) },
    casa: function (k) { rr(-70, -16, 140, 112, 10); fill(A(k, 0.6)); sk(); path([[-98, -6], [0, -98], [98, -6]]); sk(14); rr(-20, 36, 40, 60, 6); fill(P.deep) },
    chat: function (k, t) { path([[-44, 50], [-64, 98], [4, 50]], true); fill(A(k, 0.65)); rr(-96, -78, 192, 132, 36); fill(A(k, 0.65)); sk(); for (var i = 0; i < 3; i++) { circ(-42 + i * 42, -12, 12 * (1 + 0.3 * Math.max(0, sin(t * 6 - i)))); fill(WH) } },
    codice: function (k) { path([[-40, -62], [-96, 0], [-40, 62]]); sk(16); path([[40, -62], [96, 0], [40, 62]]); sk(16); path([[18, -82], [-18, 82]]); stroke(k, 14, 'round') },
    batteria: function (k, t) { rr(-96, -50, 176, 100, 18); fill(P.deep); sk(); rr(80, -22, 18, 44, 6); fill(WH); rr(-83, -37, 150 * (0.2 + 0.78 * frac(t * 0.3)), 74, 10); fill(k) },
    lampadina: function (k, t) { for (var i = 0; i < 5; i++) { var a = PI * (1.1 + i * 0.2); path([[cos(a) * 92, -22 + sin(a) * 92], [cos(a) * 118, -22 + sin(a) * 118]]); stroke(A(P.gold, 0.5 + 0.5 * sin(t * 4)), 10, 'round') } c.beginPath(); c.arc(0, -22, 70, PI * 0.8, PI * 2.2); c.lineTo(30, 50); c.lineTo(-30, 50); c.closePath(); fill(A(P.gold, 0.9)); sk(); rr(-32, 60, 64, 14, 7); fill(WH); rr(-22, 80, 44, 14, 7); fill(WH) },
    ingranaggio: function (k, t) { c.save(); c.rotate(t * 0.8); for (var i = 0; i < 8; i++) { c.rotate(PI / 4); rr(-17, -100, 34, 40, 6); fill(k) } circ(0, 0, 72); fill(k); circ(0, 0, 30); fill(P.deep); c.restore() },
    telescopio: function (k, t) {
      path([[0, 3], [-56, 95], [0, 76], [56, 95], [0, 3]]); stroke(A(WH, 0.8), 11, 'round')
      circ(0, 3, 10); fill(P.gold)
      c.save(); c.translate(0, -18); c.rotate(-0.49 + 0.08 * sin(t * 0.65))
      rr(-96, -16, 46, 32, 7); fill(A(WH, 0.65))
      rr(-67, -27, 119, 54, 13); fill(k); sk(8)
      rr(45, -38, 48, 76, 11); fill(P.deep); sk(8)
      path([[77, -21], [77, 21]]); stroke(k, 7, 'round')
      c.restore()
    },
    occhio: function (k, t) { c.save(); c.scale(1, frac(t * 0.4) < 0.04 ? 0.15 : 1); c.beginPath(); c.moveTo(-104, 0); c.quadraticCurveTo(0, -96, 104, 0); c.quadraticCurveTo(0, 96, -104, 0); fill(WH); circ(0, 0, 40); fill(k); circ(0, 0, 17); fill(P.deep); c.restore() },
    carrello: function (k) { rr(-38, -78, 42, 42, 6); fill(k); rr(12, -68, 44, 32, 6); fill(A(k, 0.7)); path([[-102, -72], [-72, -72], [-46, 40], [66, 40], [86, -40], [-62, -40]]); sk(12); circ(-30, 74, 16); fill(WH); circ(56, 74, 16); fill(WH) },
    auto: function (k) { path([[-60, -10], [-36, -62], [40, -62], [66, -10]], true); fill(A(k, 0.6)); sk(8); rr(-104, -12, 208, 62, 20); fill(k); sk(8); [-56, 56].forEach(function (x) { circ(x, 54, 24); fill(P.deep); sk(8) }) },
    cuore: function (k, t) { var s = 1 + 0.08 * Math.max(0, sin(t * 6)); c.save(); c.scale(s, s); c.beginPath(); c.moveTo(0, 90); c.bezierCurveTo(-125, 10, -90, -98, 0, -40); c.bezierCurveTo(90, -98, 125, 10, 0, 90); fill(P.red); sk(7); c.restore() },
    libro: function (k) { [-1, 1].forEach(function (d) { path([[0, -62], [96 * d, -84], [96 * d, 70], [0, 92]], true); fill(P.deep); sk(9); for (var i = 0; i < 3; i++) { path([[18 * d, -34 + i * 34], [76 * d, -44 + i * 34]]); stroke(A(k, 0.85), 8, 'round') } }) },
    euro: function () { circ(0, 0, 92); fill(P.gold); stroke(P.goldLo, 8); label('€', 120, P.goldLo, 0, 6) },
    grafico: function (k, t) { [50, 92, 70, 132].forEach(function (h, i) { var hh = h * ease(prog(t, 0.2 + i * 0.12, 0.6 + i * 0.12)); rr(-88 + i * 46, 86 - hh, 34, hh, 8); fill(i === 3 ? k : A(WH, 0.5)) }); path([[-100, 92], [100, 92]]); sk(8) },
    scudo: function (k, t) { c.beginPath(); c.moveTo(0, -102); c.quadraticCurveTo(40, -76, 86, -72); c.quadraticCurveTo(88, 56, 0, 106); c.quadraticCurveTo(-88, 56, -86, -72); c.quadraticCurveTo(-40, -76, 0, -102); fill(k); sk(8); poly([[-38, 4], [-8, 34], [44, -26]], easeOut(prog(t, 0.4, 0.9)), WH, 16) },
    chiave: function () { circ(-52, 0, 42); fill(P.gold); circ(-52, 0, 16); fill(P.deep); rr(-16, -12, 118, 24, 8); fill(P.gold); rr(60, 10, 14, 28, 4); fill(P.gold); rr(84, 10, 14, 20, 4); fill(P.gold) },
    posta: function (k) { rr(-100, -66, 200, 132, 16); fill(A(k, 0.6)); sk(); path([[-100, -66], [0, 14], [100, -66]]); sk() },
    calendario: function (k, t) { rr(-92, -74, 184, 170, 18); fill(P.deep); sk(); rr(-92, -74, 184, 44, [18, 18, 0, 0]); fill(k); rr(-56, -96, 14, 38, 7); fill(WH); rr(42, -96, 14, 38, 7); fill(WH); var on = Math.floor(frac(t * 0.5) * 9); for (var i = 0; i < 9; i++) { rr(-62 + (i % 3) * 46, -14 + Math.floor(i / 3) * 34, 32, 22, 6); fill(i === on ? k : A(WH, 0.4)) } },
    ricerca: function (k) { path([[24, 24], [86, 86]]); stroke(WH, 24, 'round'); circ(-20, -20, 58); fill(A(k, 0.35)); sk(16) },
    stella: function () { var p = []; for (var i = 0; i < 10; i++) { var a = -PI / 2 + i * PI / 5, r = i % 2 ? 42 : 100; p.push([cos(a) * r, sin(a) * r + 8]) } path(p, true); fill(P.gold); sk(7) },
    // tech and communication
    robot: function (k, t) { var b = frac(t * 0.5) < 0.05 ? 0.2 : 1; path([[0, -60], [0, -88]]); sk(8); circ(0, -94, 11); fill(k); rr(-92, -20, 22, 50, 8); fill(WH); rr(70, -20, 22, 50, 8); fill(WH); rr(-70, -60, 140, 120, 26); fill(A(k, 0.6)); sk(); ell(-30, -8, 16, 16 * b); fill(WH); ell(30, -8, 16, 16 * b); fill(WH); rr(-30, 28, 60, 10, 5); fill(WH) },
    laptop: function (k) { rr(-80, -72, 160, 112, 12); fill(P.deep); sk(); rr(-66, -58, 132, 84, 6); fill(A(k, 0.6)); path([[-106, 52], [106, 52], [90, 72], [-90, 72]], true); fill(WH) },
    impronta: function (k) { for (var i = 0; i < 5; i++) { c.beginPath(); c.ellipse(0, 12, 18 + i * 18, 26 + i * 18, 0, PI * 1.05, PI * (i % 2 ? 2.15 : 1.95)); stroke(i % 2 ? k : WH, 9, 'round') } },
    notifica: function (k, t) { c.save(); c.translate(0, -80); c.rotate(sin(t * 6) * 0.12 * Math.max(0, sin(t * 1.3))); c.translate(0, 80); circ(0, 74, 16); fill(P.gold); c.beginPath(); c.moveTo(-72, 52); c.quadraticCurveTo(-60, 40, -60, -10); c.quadraticCurveTo(-60, -82, 0, -82); c.quadraticCurveTo(60, -82, 60, -10); c.quadraticCurveTo(60, 40, 72, 52); c.closePath(); fill(P.gold); sk(7); c.restore(); circ(58, -66, 22); fill(P.red) },
    megafono: function (k, t) { rr(-62, 22, 26, 52, 8); fill(WH); path([[-82, -26], [30, -78], [30, 78], [-82, 26]], true); fill(A(k, 0.75)); sk(8); rr(-102, -30, 24, 60, 6); fill(WH); for (var i = 0; i < 2; i++) { c.beginPath(); c.arc(40, 0, 42 + i * 32, -0.6, 0.6); stroke(A(WH, 0.4 + 0.5 * Math.max(0, sin(t * 5 - i))), 9, 'round') } },
    videocamera: function (k, t) { rr(-98, -52, 132, 104, 18); fill(A(k, 0.6)); sk(); path([[42, -16], [100, -50], [100, 50], [42, 16]], true); fill(WH); circ(-64, -22, 10); fill(frac(t) < 0.5 ? P.red : A(P.red, 0.3)) },
    // health and sport
    pillola: function (k) { c.save(); c.rotate(-0.6); rr(-92, -36, 184, 72, 36); fill(WH); rr(-92, -36, 92, 72, [36, 0, 0, 36]); fill(k); rr(-92, -36, 184, 72, 36); sk(7); c.restore() },
    croce: function (k, t) { var s = 1 + 0.06 * Math.max(0, sin(t * 5)); c.save(); c.scale(s, s); rr(-30, -92, 60, 184, 12); fill(P.red); rr(-92, -30, 184, 60, 12); fill(P.red); c.restore() },
    termometro: function (k, t) { var v = 0.45 + 0.35 * sin(t * 1.5); rr(-18, -98, 36, 156, 18); fill(WH); rr(-8, 40 - 120 * v, 16, 120 * v + 12, 8); fill(P.red); circ(0, 64, 36); fill(P.red); sk(7) },
    siringa: function (k) { c.save(); c.rotate(0.7); path([[0, 52], [0, 104]]); sk(6); rr(-6, -112, 12, 32, 4); fill(WH); rr(-30, -86, 60, 14, 6); fill(WH); rr(-20, -72, 40, 124, 8); fill(A(k, 0.5)); sk(7); c.restore() },
    dna: function (k, t) { for (var i = 0; i < 10; i++) { var y = -92 + i * 20, x = sin(t * 2 + i * 0.6) * 60; path([[x, y], [-x, y]]); stroke(A(WH, 0.3), 5); circ(x, y, 9); fill(k); circ(-x, y, 9); fill(WH) } },
    pallone: function (k, t) { circ(0, 0, 92); fill(WH); c.save(); c.rotate(t * 0.8); var p = []; for (var i = 0; i < 5; i++) { var a = -PI / 2 + i * 2 * PI / 5; p.push([cos(a) * 34, sin(a) * 34]); path([[cos(a) * 34, sin(a) * 34], [cos(a) * 92, sin(a) * 92]]); stroke(P.deep, 7) } path(p, true); fill(P.deep); c.restore(); circ(0, 0, 92); stroke(P.deep, 6) },
    coppa: function () { c.beginPath(); c.arc(-62, -52, 28, PI * 0.5, PI * 1.5); stroke(P.gold, 12); c.beginPath(); c.arc(62, -52, 28, -PI * 0.5, PI * 0.5); stroke(P.gold, 12); c.beginPath(); c.moveTo(-62, -88); c.lineTo(62, -88); c.quadraticCurveTo(62, 12, 0, 22); c.quadraticCurveTo(-62, 12, -62, -88); fill(P.gold); rr(-12, 18, 24, 42, 4); fill(P.gold); rr(-52, 58, 104, 26, 8); fill(P.goldLo) },
    medaglia: function (k) { path([[-52, -106], [-14, -24], [8, -34], [-26, -106]], true); fill(k); path([[52, -106], [14, -24], [-8, -34], [26, -106]], true); fill(A(k, 0.7)); circ(0, 30, 64); fill(P.gold); sk(6); label('1', 74, P.goldLo, 0, 34) },
    manubrio: function (k, t) { c.save(); c.translate(0, -Math.abs(sin(t * 2.5)) * 18); rr(-72, -10, 144, 20, 8); fill(WH); rr(-98, -52, 26, 104, 8); fill(k); rr(72, -52, 26, 104, 8); fill(k); rr(-72, -36, 18, 72, 6); fill(A(k, 0.7)); rr(54, -36, 18, 72, 6); fill(A(k, 0.7)); c.restore() },
    bandiera: function (k, t) { var p = [], i; for (i = 0; i <= 8; i++) p.push([-66 + i * 20, -96 + sin(t * 4 + i * 0.6) * 8]); for (i = 8; i >= 0; i--) p.push([-66 + i * 20, -14 + sin(t * 4 + i * 0.6) * 8]); path(p, true); fill(k); path([[-70, -104], [-70, 104]]); sk(12) },
    // food and home
    posate: function () { rr(-58, -20, 16, 120, 8); fill(WH); for (var i = 0; i < 4; i++) { rr(-76 + i * 13, -102, 8, 60, 4); fill(WH) } rr(-76, -50, 47, 20, 8); fill(WH); c.beginPath(); c.moveTo(42, 100); c.lineTo(42, -102); c.quadraticCurveTo(84, -60, 74, 10); c.lineTo(58, 10); c.lineTo(58, 100); c.closePath(); fill(WH) },
    mela: function () { c.beginPath(); c.moveTo(0, -52); c.bezierCurveTo(-92, -92, -112, 42, -30, 92); c.quadraticCurveTo(0, 102, 30, 92); c.bezierCurveTo(112, 42, 92, -92, 0, -52); fill(P.red); sk(6); path([[0, -52], [-6, -90]]); sk(7); c.save(); c.translate(22, -78); c.rotate(-0.6); ell(0, 0, 28, 12); fill(P.green); c.restore() },
    tazza: function (k, t) { c.beginPath(); c.arc(50, 14, 26, -PI / 2, PI / 2); stroke(WH, 12); rr(-72, -40, 112, 112, [10, 10, 40, 40]); fill(A(k, 0.75)); sk(); for (var i = 0; i < 3; i++) { var p = []; for (var j = 0; j < 5; j++) p.push([-44 + i * 28 + sin(t * 3 + j + i) * 6, -54 - j * 12]); path(p); stroke(A(WH, 0.55), 6, 'round') } },
    chicco: function (k, t) { c.save(); c.rotate(0.6 + sin(t * 2) * 0.08); ell(0, 0, 62, 92); fill('#8A5A3C'); sk(7); c.beginPath(); c.moveTo(6, -86); c.bezierCurveTo(-44, -30, 44, 30, -6, 86); stroke(P.deep, 12, 'round'); c.restore() },
    torta: function (k, t) { path([[0, -72], [0, -44]]); stroke(WH, 9, 'round'); ell(0, -88 + sin(t * 7) * 2, 9, 15); fill(P.gold); rr(-84, -10, 168, 92, 14); fill(k); rr(-84, -44, 168, 50, 24); fill(WH); [-56, -8, 40].forEach(function (x, i) { rr(x, -10, 18, 32 + i % 2 * 16, 9); fill(WH) }); rr(-102, 82, 204, 14, 7); fill(A(WH, 0.5)) },
    pane: function () { c.save(); c.rotate(-0.35); ell(0, 0, 104, 46); fill('#D9A05B'); sk(6); [-50, 0, 50].forEach(function (x) { path([[x - 14, -24], [x + 14, 20]]); stroke(WH, 9, 'round') }); c.restore() },
    calice: function (k, t) { c.beginPath(); c.moveTo(-52, -96); c.bezierCurveTo(-60, 20, 60, 20, 52, -96); c.closePath(); fill(A(WH, 0.14)); sk(7); c.beginPath(); c.moveTo(-49, -44 + sin(t * 3) * 4); c.bezierCurveTo(-44, 12, 44, 12, 49, -44 - sin(t * 3) * 4); c.closePath(); fill(P.red); path([[0, -6], [0, 86]]); sk(9); path([[-42, 90], [42, 90]]); sk(11) },
    forbici: function (k, t) { var a = 0.32 + 0.14 * sin(t * 5); [-1, 1].forEach(function (d) { c.save(); c.rotate(d * a); path([[-9, 14], [0, -104], [9, 14]], true); fill(WH); path([[0, 10], [0, 36]]); stroke(k, 12, 'round'); circ(d * 6, 62, 26); stroke(k, 13); c.restore() }); circ(0, 8, 8); fill(P.deep) },
    fiore: function (k, t) { path([[0, 0], [6, 102]]); stroke(P.green, 11, 'round'); ell(34, 62, 28, 12); fill(P.green); c.save(); c.translate(0, -28); c.rotate(sin(t * 1.4) * 0.12); for (var i = 0; i < 6; i++) { c.save(); c.rotate(i * PI / 3); ell(0, -42, 22, 32); fill(k); c.restore() } circ(0, 0, 22); fill(P.gold); c.restore() },
    attrezzi: function (k, t) { c.save(); c.rotate(0.75 + sin(t * 3) * 0.1); rr(-15, -44, 30, 146, 14); fill(k); circ(0, -64, 42); fill(k); rr(-15, -114, 30, 52, 4); fill(P.deep); circ(0, 80, 8); fill(P.deep); c.restore() },
    dente: function () { c.beginPath(); c.moveTo(0, -66); c.bezierCurveTo(60, -112, 104, -58, 74, 14); c.bezierCurveTo(62, 50, 58, 100, 38, 100); c.bezierCurveTo(18, 100, 22, 34, 0, 34); c.bezierCurveTo(-22, 34, -18, 100, -38, 100); c.bezierCurveTo(-58, 100, -62, 50, -74, 14); c.bezierCurveTo(-104, -58, -60, -112, 0, -66); fill(WH); c.beginPath(); c.arc(-34, -42, 20, PI, PI * 1.5); stroke(P.blue, 7, 'round') },
    pizza: function () { path([[0, 96], [-82, -70], [82, -70]], true); fill(P.gold); sk(6); c.beginPath(); c.moveTo(-88, -70); c.quadraticCurveTo(0, -108, 88, -70); stroke(P.goldLo, 22, 'round'); circ(-22, -32, 14); fill(P.red); circ(26, -22, 14); fill(P.red); circ(0, 26, 12); fill(P.red) },
    bottiglia: function (k) { rr(-18, -106, 36, 42, 6); fill(WH); c.beginPath(); c.moveTo(-18, -66); c.quadraticCurveTo(-56, -52, -56, -10); c.lineTo(-56, 100); c.lineTo(56, 100); c.lineTo(56, -10); c.quadraticCurveTo(56, -52, 18, -66); c.closePath(); fill(A(k, 0.6)); sk(8); rr(-56, 4, 112, 44, 0); fill(A(WH, 0.85)) },
    divano: function (k) { rr(-82, -62, 164, 62, 16); fill(A(k, 0.75)); rr(-102, -10, 204, 72, 16); fill(k); rr(-108, -28, 32, 90, 12); fill(A(k, 0.9)); rr(76, -28, 32, 90, 12); fill(A(k, 0.9)); rr(-88, 62, 12, 24, 4); fill(WH); rr(76, 62, 12, 24, 4); fill(WH) },
    pianta: function (k, t) { [-0.7, 0, 0.7].forEach(function (a) { c.save(); c.translate(0, 20); c.rotate(a + sin(t * 2 + a) * 0.06); ell(0, -56, 18, 50); fill(P.green); c.restore() }); path([[-52, 20], [52, 20], [40, 100], [-40, 100]], true); fill(P.goldLo) },
    // travel and transport
    aereo: function (k, t) { c.save(); c.rotate(-0.5 + sin(t * 2) * 0.05); path([[-8, -12], [-50, -92], [-24, -92], [36, -12]], true); fill(A(k, 0.9)); path([[-8, 12], [-50, 92], [-24, 92], [36, 12]], true); fill(A(k, 0.9)); path([[-92, -10], [-106, -46], [-90, -46], [-70, -10]], true); fill(A(k, 0.9)); rr(-104, -15, 208, 30, 15); fill(WH); c.restore() },
    valigia: function (k) { rr(-36, -88, 72, 36, 10); sk(10); rr(-92, -56, 184, 142, 18); fill(A(k, 0.7)); sk(); path([[-46, -56], [-46, 86]]); stroke(A(WH, 0.5), 8); path([[46, -56], [46, 86]]); stroke(A(WH, 0.5), 8) },
    mappa: function (k, t) { c.save(); c.translate(0, -Math.abs(sin(t * 3)) * 12); c.beginPath(); c.arc(0, -30, 62, PI * 0.8, PI * 2.2); c.lineTo(0, 92); c.closePath(); fill(P.red); sk(7); circ(0, -30, 22); fill(WH); c.restore() },
    bussola: function (k, t) { circ(0, 0, 92); fill(P.deep); sk(); c.save(); c.rotate(sin(t * 1.5) * 0.5); path([[0, -76], [18, 0], [-18, 0]], true); fill(P.red); path([[0, 76], [18, 0], [-18, 0]], true); fill(WH); c.restore(); circ(0, 0, 10); fill(k) },
    bici: function (k, t) { [-56, 56].forEach(function (x) { circ(x, 40, 42); sk(8); for (var i = 0; i < 4; i++) { var a = t * 4 + i * PI / 2; path([[x, 40], [x + cos(a) * 38, 40 + sin(a) * 38]]); stroke(A(WH, 0.35), 4) } }); path([[-56, 40], [-10, -20], [40, -20], [56, 40]]); stroke(k, 9, 'round', 'round'); path([[-10, -20], [0, 40], [-56, 40]]); stroke(k, 9, 'round', 'round'); path([[0, 40], [40, -20]]); stroke(k, 9, 'round'); rr(-28, -36, 34, 10, 5); fill(WH); path([[40, -20], [34, -46], [56, -46]]); sk(8) },
    treno: function (k) { path([[-60, 66], [-90, 102]]); sk(8); path([[60, 66], [90, 102]]); sk(8); path([[-80, 92], [80, 92]]); stroke(A(WH, 0.5), 6); rr(-76, -96, 152, 162, 30); fill(A(k, 0.7)); sk(); rr(-56, -76, 112, 56, 10); fill(P.deep); circ(-40, 30, 12); fill(P.gold); circ(40, 30, 12); fill(P.gold) },
    nave: function (k, t) { c.save(); c.translate(0, sin(t * 2) * 6); rr(12, -78, 26, 42, 4); fill(P.red); rr(-52, -36, 92, 56, 8); fill(WH); path([[-102, 20], [102, 20], [72, 76], [-72, 76]], true); fill(k); sk(7); c.restore(); var p = []; for (var i = 0; i <= 10; i++) p.push([-100 + i * 20, 90 + sin(t * 4 + i) * 6]); path(p); stroke(A(WH, 0.6), 7, 'round') },
    carburante: function (k) { c.beginPath(); c.moveTo(30, -40); c.quadraticCurveTo(82, -40, 82, 10); c.lineTo(82, 62); stroke(WH, 10, 'round'); rr(-72, -82, 102, 182, 14); fill(A(k, 0.7)); sk(); rr(-54, -64, 66, 50, 6); fill(P.deep) },
    // work, school, science
    valigetta: function (k) { rr(-32, -78, 64, 34, 10); sk(10); rr(-96, -46, 192, 132, 16); fill(A(k, 0.7)); sk(); path([[-96, 6], [96, 6]]); sk(8); rr(-14, -4, 28, 22, 4); fill(WH) },
    laurea: function () { c.beginPath(); c.moveTo(-62, -6); c.lineTo(-62, 50); c.quadraticCurveTo(0, 86, 62, 50); c.lineTo(62, -6); fill(P.deep); sk(8); path([[-106, -30], [0, -82], [106, -30], [0, 20]], true); fill(P.deep); sk(8); path([[0, -30], [86, -10], [86, 50]]); stroke(P.gold, 7, 'round'); circ(86, 56, 11); fill(P.gold) },
    matita: function () { c.save(); c.rotate(-0.8); rr(-22, -92, 44, 152, 6); fill(P.gold); path([[-22, 60], [22, 60], [0, 106]], true); fill('#F3E9D2'); path([[-7, 90], [7, 90], [0, 106]], true); fill(P.deep); rr(-22, -108, 44, 22, 8); fill(P.red); c.restore() },
    lavagna: function (k, t) { path([[-60, 60], [-82, 102]]); stroke(P.goldLo, 10); path([[60, 60], [82, 102]]); stroke(P.goldLo, 10); rr(-102, -78, 204, 138, 10); fill(P.deep); stroke(P.goldLo, 12); poly([[-72, -32], [-32, -52], [8, -22], [62, -42]], easeOut(prog(frac(t / 3) * 3, 0.1, 1)), WH, 7); poly([[-72, 12], [52, 12]], easeOut(prog(frac(t / 3) * 3, 0.8, 1.5)), A(k, 0.9), 7) },
    atomo: function (k, t) { for (var i = 0; i < 3; i++) { c.save(); c.rotate(i * PI / 3); ell(0, 0, 96, 32); stroke(WH, 7); var a = t * 2 + i * 2.1; circ(cos(a) * 96, sin(a) * 32, 10); fill(k); c.restore() } circ(0, 0, 18); fill(k) },
    provetta: function (k, t) { c.save(); c.rotate(0.3); rr(-20, -10, 40, 92, [0, 0, 20, 20]); fill(P.green); for (var i = 0; i < 3; i++) { circ(sin(i * 2) * 8, 70 - frac(t * 0.8 + i / 3) * 70, 5); fill(A(WH, 0.7)) } rr(-30, -98, 60, 190, 30); sk(8); rr(-38, -104, 76, 14, 7); fill(WH); c.restore() },
    calcolatrice: function (k) { rr(-72, -98, 144, 196, 16); fill(P.deep); sk(); rr(-52, -78, 104, 42, 6); fill(A(k, 0.6)); for (var i = 0; i < 9; i++) { rr(-52 + (i % 3) * 38, -22 + Math.floor(i / 3) * 38, 28, 28, 6); fill(i === 8 ? k : A(WH, 0.6)) } },
    razzo: function (k, t) { c.save(); c.rotate(0.6); path([[-24, 44], [0, 88 + sin(t * 20) * 12], [24, 44]], true); fill(P.gold); path([[-40, 8], [-70, 62], [-40, 42]], true); fill(P.red); path([[40, 8], [70, 62], [40, 42]], true); fill(P.red); c.beginPath(); c.moveTo(0, -106); c.quadraticCurveTo(46, -60, 40, 42); c.lineTo(-40, 42); c.quadraticCurveTo(-46, -60, 0, -106); fill(WH); circ(0, -30, 18); fill(k); c.restore() },
    // nature and energy
    foglia: function (k, t) { c.save(); c.rotate(-0.6 + sin(t * 2) * 0.08); c.beginPath(); c.moveTo(0, 96); c.quadraticCurveTo(-100, 0, 0, -100); c.quadraticCurveTo(100, 0, 0, 96); fill(P.green); sk(6); path([[0, 96], [0, -80]]); stroke(A(WH, 0.6), 6); c.restore() },
    sole: function (k, t) { c.save(); c.rotate(t * 0.4); for (var i = 0; i < 8; i++) { c.rotate(PI / 4); rr(-9, -106, 18, 32, 9); fill(P.gold) } c.restore(); circ(0, 0, 58); fill(P.gold) },
    goccia: function () { c.beginPath(); c.moveTo(0, -100); c.bezierCurveTo(40, -40, 75, 0, 75, 30); c.arc(0, 30, 75, 0, PI); c.bezierCurveTo(-75, 0, -40, -40, 0, -100); fill(P.blue); sk(6); ell(-28, 40, 10, 20); fill(A(WH, 0.6)) },
    albero: function () { rr(-14, 20, 28, 82, 6); fill(P.goldLo); circ(-46, 0, 42); fill(P.green); circ(46, 0, 42); fill(P.green); circ(0, -36, 62); fill(P.green) },
    riciclo: function (k, t) { c.save(); c.rotate(t * 0.5); for (var i = 0; i < 3; i++) { c.rotate(2 * PI / 3); var a = PI / 6 - 0.6, x = cos(a) * 72, y = sin(a) * 72; c.beginPath(); c.arc(0, 0, 72, -PI / 2 + 0.3, a); stroke(P.green, 20, 'butt'); path([[x + cos(a) * 30, y + sin(a) * 30], [x - cos(a) * 30, y - sin(a) * 30], [x - sin(a) * 42, y + cos(a) * 42]], true); fill(P.green) } c.restore() },
    pioggia: function (k, t) { for (var i = 0; i < 6; i++) { var x = -62 + i * 25, y = 30 + frac(t * 1.2 + i * 0.37) * 62; path([[x, y], [x - 6, y + 18]]); stroke(P.blue, 7, 'round') } c.save(); c.translate(0, -30); c.scale(0.85, 0.85); ICONS.cloud('#E6EDF7'); c.restore() },
    neve: function (k, t) { for (var i = 0; i < 6; i++) { c.save(); c.rotate(i * PI / 3 + t * 0.3); path([[0, 0], [0, -96]]); sk(10); path([[0, -60], [-22, -80]]); sk(8); path([[0, -60], [22, -80]]); sk(8); c.restore() } circ(0, 0, 14); fill(k) },
    pannello: function (k, t) { path([[0, 50], [0, 96]]); sk(10); path([[-40, 96], [40, 96]]); sk(10); rr(-102, -62, 204, 112, 8); fill(P.blue); sk(6); for (var i = 1; i < 4; i++) { path([[-102 + i * 51, -62], [-102 + i * 51, 50]]); stroke(A(WH, 0.5), 4) } path([[-102, -6], [102, -6]]); stroke(A(WH, 0.5), 4); glow(-60, -40, 50, WH, 0.3 * (1 + sin(t * 3))) },
    presa: function (k) { rr(-82, -82, 164, 164, 30); fill(WH); circ(0, 0, 56); fill(A(k, 0.35)); rr(-30, -26, 14, 40, 7); fill(P.deep); rr(16, -26, 14, 40, 7); fill(P.deep); circ(0, 32, 8); fill(P.deep) },
    pala: function (k, t) { path([[0, -20], [-12, 100], [12, 100]], true); fill(WH); c.save(); c.translate(0, -20); c.rotate(t * 2); for (var i = 0; i < 3; i++) { c.rotate(2 * PI / 3); ell(0, -46, 12, 48); fill(WH) } c.restore(); circ(0, -20, 12); fill(k) },
    fuoco: function (k, t) { var f = 1 + 0.05 * sin(t * 9); c.save(); c.scale(f, 2 - f); c.beginPath(); c.moveTo(0, -100); c.bezierCurveTo(60, -40, 82, 10, 72, 40); c.bezierCurveTo(62, 92, -62, 92, -72, 40); c.bezierCurveTo(-82, 0, -40, -30, 0, -100); fill(P.red); c.translate(0, 36); c.scale(0.55, 0.55); c.beginPath(); c.moveTo(0, -100); c.bezierCurveTo(60, -40, 82, 10, 72, 40); c.bezierCurveTo(62, 92, -62, 92, -72, 40); c.bezierCurveTo(-82, 0, -40, -30, 0, -100); fill(P.gold); c.restore() },
    montagna: function (k) { circ(66, -70, 22); fill(P.gold); path([[-106, 90], [-30, -62], [20, 20], [52, -20], [106, 90]], true); fill(A(k, 0.75)); sk(7); path([[-30, -62], [-48, -26], [-30, -36], [-12, -26]], true); fill(WH) },
    // shopping and money (for any brand, not the money scenes)
    borsa: function (k) { c.beginPath(); c.arc(0, -36, 38, PI, 0); stroke(WH, 10); path([[-76, -36], [76, -36], [86, 96], [-86, 96]], true); fill(A(k, 0.75)); sk() },
    etichetta: function () { path([[-98, 0], [-42, -72], [92, -72], [92, 72], [-42, 72]], true); fill(P.gold); sk(7); circ(-50, 0, 12); fill(P.deep); label('%', 72, P.goldLo, 26, 2) },
    carta: function (k) { rr(-102, -64, 204, 128, 16); fill(grad(k, P.deep, -102, -64, 204, 128)); sk(6); rr(-102, -36, 204, 24, 0); fill(P.deep); rr(-76, 10, 40, 30, 6); fill(P.gold); rr(0, 20, 72, 10, 5); fill(A(WH, 0.6)) },
    pacco: function () { rr(-86, -72, 172, 162, 8); fill(P.goldLo); rr(-16, -72, 32, 162, 0); fill(A(WH, 0.45)); path([[-86, -22], [86, -22]]); stroke('rgba(0,0,0,.2)', 4) },
    negozio: function (k) { rr(-92, -42, 184, 134, 4); fill(A(k, 0.5)); sk(7); rr(-26, 20, 52, 72, 4); fill(P.deep); rr(-78, -22, 44, 40, 4); fill(A(WH, 0.7)); for (var i = 0; i < 5; i++) { rr(-100 + i * 40, -82, 40, 42, [0, 0, 20, 20]); fill(i % 2 ? WH : P.red) } },
    salvadanaio: function (k, t) { var p = frac(t * 0.8); coin(0, lerp(-130, -62, easeIn(p)), 20, t * 6, Math.min(1, (1 - p) * 4)); path([[-50, 50], [-50, 90]]); stroke('#F4A6C6', 22, 'round'); path([[40, 50], [40, 90]]); stroke('#F4A6C6', 22, 'round'); ell(-8, 10, 92, 68); fill('#F4A6C6'); path([[-60, -46], [-40, -84], [-22, -54]], true); fill('#F4A6C6'); ell(84, 10, 18, 24); fill('#E98BB1'); circ(40, -14, 8); fill(P.deep); rr(-28, -62, 44, 9, 4); fill(P.deep) },
    banca: function (k) { path([[-102, -44], [0, -100], [102, -44]], true); fill(WH); for (var i = 0; i < 4; i++) { rr(-76 + i * 44, -34, 22, 96, 4); fill(WH) } rr(-106, 62, 212, 24, 4); fill(WH); circ(0, -64, 12); fill(k) },
    // people, media, leisure
    bambino: function (k, t) { path([[50, -30], [20, 40]]); stroke(A(WH, 0.6), 3); circ(56 + sin(t * 2) * 4, -68, 28); fill(P.red); man(-20, 26, 0.72, k) },
    clessidra: function (k, t) { var v = frac(t * 0.25); path([[-60, -95], [60, -95], [8, 0], [60, 95], [-60, 95], [-8, 0]], true); fill(A(WH, 0.12)); sk(8); path([[-46 * (1 - v), -86 + 80 * v], [46 * (1 - v), -86 + 80 * v], [0, -6]], true); fill(P.gold); path([[-52, 88], [52, 88], [0, 88 - 70 * v]], true); fill(P.gold); path([[0, -6], [0, 88]]); stroke(P.gold, 4); rr(-76, -106, 152, 14, 6); fill(P.goldLo); rr(-76, 92, 152, 14, 6); fill(P.goldLo) },
    nota: function (k, t) { c.save(); c.translate(0, sin(t * 3) * 6); path([[-22, 60], [-22, -70], [68, -90], [68, 40]]); sk(12); path([[-22, -42], [68, -62]]); sk(12); circ(-46, 60, 26); fill(k); circ(44, 40, 26); fill(k); c.restore() },
    cuffie: function (k) { c.beginPath(); c.arc(0, 0, 80, PI, 0); stroke(WH, 16, 'round'); rr(-102, -6, 40, 82, 16); fill(k); rr(62, -6, 40, 82, 16); fill(k) },
    microfono: function (k) { c.beginPath(); c.arc(0, 0, 58, 0, PI); stroke(WH, 10, 'round'); path([[0, 58], [0, 96]]); sk(10); path([[-40, 96], [40, 96]]); sk(10); rr(-35, -102, 70, 122, 35); fill(A(k, 0.8)); sk(8); for (var i = 0; i < 3; i++) { path([[-35, -70 + i * 22], [35, -70 + i * 22]]); stroke(A(WH, 0.4), 5) } },
    altoparlante: function (k, t) { path([[-92, -30], [-52, -30], [0, -80], [0, 80], [-52, 30], [-92, 30]], true); fill(A(k, 0.8)); sk(8); for (var i = 0; i < 3; i++) { c.beginPath(); c.arc(10, 0, 35 + i * 30, -0.7, 0.7); stroke(A(WH, 0.3 + 0.7 * Math.max(0, sin(t * 5 - i))), 9, 'round') } },
    fotocamera: function (k, t) { rr(-40, -82, 80, 30, 8); fill(WH); rr(-102, -56, 204, 142, 20); fill(A(k, 0.6)); sk(); circ(0, 15, 48); fill(P.deep); sk(8); circ(0, 15, 26); fill(A(WH, 0.5)); circ(72, -30, 10); fill(frac(t * 0.5) < 0.08 ? WH : A(WH, 0.3)) },
    tavolozza: function () { ell(0, 0, 102, 82); fill('#F3E9D2'); circ(42, 36, 20); fill(P.deep); [[-50, -26, P.red], [-10, -48, P.gold], [36, -36, P.blue], [-56, 26, P.green]].forEach(function (d) { circ(d[0], d[1], 17); fill(d[2]) }) },
    play: function (k, t) { var s = 1 + 0.05 * sin(t * 4); c.save(); c.scale(s, s); circ(0, 0, 94); fill(P.red); path([[-28, -46], [52, 0], [-28, 46]], true); fill(WH); c.restore() },
    pollice: function (k, t) { c.save(); c.rotate(-Math.max(0, sin(t * 4)) * 0.12); rr(-94, -10, 42, 102, 8); fill(k); c.beginPath(); c.moveTo(-42, -6); c.lineTo(-6, -62); c.quadraticCurveTo(6, -102, 30, -86); c.quadraticCurveTo(42, -76, 30, -30); c.lineTo(80, -30); c.quadraticCurveTo(102, -28, 96, -4); c.lineTo(82, 80); c.quadraticCurveTo(76, 92, 60, 92); c.lineTo(-42, 92); c.closePath(); fill(WH); c.restore() },
    condividi: function (k) { path([[62, -62], [-62, 0], [62, 62]]); sk(10); [[62, -62], [-62, 0], [62, 62]].forEach(function (d) { circ(d[0], d[1], 28); fill(k) }) },
    hashtag: function (k) { for (var i = 0; i < 2; i++) { path([[-30 + i * 60 + 14, -96], [-30 + i * 60 - 14, 96]]); stroke(WH, 18, 'round'); path([[-92, -30 + i * 60], [92, -30 + i * 60]]); stroke(i ? k : WH, 18, 'round') } },
    bilancia: function (k, t) { var a = sin(t * 1.5) * 0.12; path([[0, -90], [0, 86]]); sk(10); path([[-62, 86], [62, 86]]); sk(12); c.save(); c.translate(0, -70); c.rotate(a); path([[-82, 0], [82, 0]]); sk(10); [-1, 1].forEach(function (d) { path([[d * 82, 0], [d * 82 - 32, 50], [d * 82 + 32, 50]], true); stroke(A(WH, 0.6), 4); c.beginPath(); c.arc(d * 82, 50, 34, 0, PI); fill(k) }); c.restore() },
    penna: function (k, t) { poly([[-92, 92], [-62, 70], [-42, 96], [-12, 72], [12, 92]], easeOut(prog(frac(t / 3) * 3, 0.2, 1.2)), WH, 5); c.save(); c.rotate(0.8); rr(-14, -102, 28, 142, 10); fill(A(k, 0.85)); sk(6); path([[-14, 40], [14, 40], [0, 86]], true); fill(WH); c.restore() },
    zampa: function (k) { ell(0, 36, 50, 42); fill(k); [[-58, -14], [-21, -52], [21, -52], [58, -14]].forEach(function (d) { ell(d[0], d[1], 18, 25); fill(k) }) },
    pesce: function (k, t) { c.save(); c.rotate(sin(t * 5) * 0.06); path([[48, 0], [100, -42], [100, 42]], true); fill(P.blue); ell(-10, 0, 72, 46); fill(P.blue); circ(-46, -10, 9); fill(WH); c.restore(); for (var i = 0; i < 2; i++) { circ(-90 + i * 14, -50 - frac(t * 0.6 + i / 2) * 50, 7); stroke(A(WH, 0.6), 3) } },
    dado: function (k, t) { c.save(); c.rotate(sin(t * 2) * 0.15); rr(-80, -80, 160, 160, 30); fill(WH); [[-40, -40], [40, -40], [0, 0], [-40, 40], [40, 40]].forEach(function (d) { circ(d[0], d[1], 14); fill(P.deep) }); c.restore() },
    controller: function (k) { rr(-102, -46, 204, 102, 50); fill(A(k, 0.8)); sk(7); rr(-72, -8, 52, 16, 4); fill(WH); rr(-54, -26, 16, 52, 4); fill(WH); circ(46, -12, 11); fill(P.gold); circ(70, 10, 11); fill(P.red) },
    puzzle: function (k) { rr(-72, -62, 132, 132, 12); fill(k); circ(-6, -62, 26); fill(k); circ(60, 4, 26); fill(k); circ(-6, 70, 24); fill(P.deep); circ(-72, 4, 24); fill(P.deep) },
    maglietta: function (k) { path([[-40, -92], [-102, -52], [-76, -10], [-56, -26], [-56, 96], [56, 96], [56, -26], [76, -10], [102, -52], [40, -92], [20, -72], [-20, -72]], true); fill(A(k, 0.8)); sk(7) },
    regalo: function (k) { ell(-30, -76, 30, 16); fill(P.gold); ell(30, -76, 30, 16); fill(P.gold); rr(-86, -30, 172, 120, 8); fill(k); rr(-96, -62, 192, 36, 8); fill(A(k, 0.8)); rr(-14, -62, 28, 152, 0); fill(P.gold) },
    palazzo: function (k, t) { rr(-72, -102, 144, 204, 8); fill(A(k, 0.5)); sk(7); for (var i = 0; i < 12; i++) { rr(-50 + (i % 3) * 36, -80 + Math.floor(i / 3) * 44, 22, 28, 4); fill(frac(i * 0.37 + t * 0.1) < 0.6 ? A(P.gold, 0.85) : A(WH, 0.25)) } },
    fabbrica: function (k, t) { for (var i = 0; i < 3; i++) { var p = frac(t * 0.5 + i / 3); circ(73 + sin(i * 2) * 8, -96 - p * 40, 12 + p * 14); fill(A(WH, 0.5 * (1 - p))) } rr(60, -92, 26, 186, 4); fill(A(k, 0.9)); path([[-102, 94], [-102, -10], [-52, -42], [-52, -10], [-2, -42], [-2, -10], [50, -42], [50, 94]], true); fill(A(k, 0.7)); sk(7) },
    bersaglio: function (k, t) { [92, 66, 40].forEach(function (r, i) { circ(0, 0, r); fill(i % 2 ? WH : P.red) }); circ(0, 0, 14); fill(P.red); var p = easeOut(prog(frac(t / 2.5) * 2.5, 0.2, 0.7)); path([[lerp(130, 10, p), lerp(-130, -10, p)], [lerp(190, 70, p), lerp(-190, -70, p)]]); stroke(P.gold, 10, 'round') },
  }
  /** Words that call an icon, matched from the start of a word. */
  var IKW = {
    telefono: ['telefono', 'smartphone', 'cellulare', 'dispositivo', 'iphone', 'locale'],
    server: ['server', 'data center', 'datacenter', 'remoto'],
    cloud: ['cloud', 'nuvola', 'online'],
    ia: [' ia ', ' ai ', 'intelligenza artificiale', 'modello linguistic', 'modelli linguistic', 'chatgpt', 'gemini', 'claude', 'llm', 'algoritm'],
    chip: ['chip', 'processore', 'hardware', 'gpu', 'calcolo'],
    lucchetto: ['privacy', 'privat', 'sicurezza', 'sicuro', 'password', 'protett', 'riservat'],
    offline: ['offline', 'senza internet', 'senza rete', 'senza connessione'],
    wifi: ['internet', 'connession', ' rete', 'wifi', 'wi-fi'],
    fulmine: ['veloc', 'rapid', 'istantane', 'energia', 'elettric', 'subito'],
    documento: ['document', ' pdf', ' file', ' scritto ', ' scritta ', 'preventiv', 'testo', 'pagine', 'riassunt', 'contratt', 'modulo'],
    gruppo: ['persone', 'squadra', ' team', 'famiglia', 'utenti', 'clienti', 'tutti'],
    persona: ['utente', 'persona', 'cliente', 'chi usa'],
    globo: ['mondo', 'global', 'paesi', 'estero', 'internazional'],
    orologio: [' ore ', 'minuti', 'secondi', 'attesa', 'ritardo', 'latenza', 'tempo'],
    tachimetro: ['prestazion', 'potenza', 'performance', 'livello', 'efficien'],
    casa: [' casa', 'immobil', 'affitto', 'abitazion', 'appartament'],
    chat: ['chat', 'messagg', 'richiest', 'rispost', 'conversazion', 'domand'],
    codice: ['codice', 'programm', 'software', 'sviluppat', ' api'],
    batteria: ['batteria', 'consumo', 'autonomia', 'ricaric'],
    ingranaggio: ['impostazion', 'processo', 'automat', 'meccanism', 'configur', 'funziona'],
    telescopio: ['telescop', 'osservatorio', 'osservatori astronomici'],
    occhio: [' vede', 'guarda', 'trasparen', 'visibil', 'osserv'],
    carrello: ['spesa', 'acquist', 'negozio', 'supermercat', 'compri'],
    auto: [' auto ', 'automobil', 'in macchina', 'guidare', 'benzina'],
    cuore: ['salute', 'cuore', 'amore', 'benessere'],
    libro: [' studia', ' studen', ' studi ', 'scuola', 'impar', 'libro', 'lezion'],
    euro: ['€', 'euro', 'soldi', 'costo ', 'costi ', 'prezzo', 'abbonament', 'pagare', 'gratis', 'gratuit'],
    grafico: ['dati', 'statistic', 'percentual', 'numeri', 'crescita'],
    scudo: ['proteg', 'difesa', 'rischi', 'truff'],
    chiave: ['chiave', 'accesso', 'login', 'credenzial'],
    posta: ['email', 'e-mail', ' mail', 'posta', 'newsletter'],
    calendario: ['giorni', 'settiman', ' mese', 'scadenz', 'calendario', ' lunedì', ' martedì', ' mercoledì', ' giovedì', ' venerdì', ' sabato', ' domenica', ' gennaio', ' febbraio', ' marzo', ' aprile', ' maggio', ' giugno', ' luglio', ' agosto', ' settembre', ' ottobre', ' novembre', ' dicembre'],
    ricerca: ['cerca', 'ricerca', 'trovare', 'google', 'motore di'],
    stella: ['miglior', 'qualità', 'stelle', 'recension'],
    lampadina: ['idea ', 'idee ', 'trucco', 'capire', 'scopri', 'consiglio'],
    robot: ['robot', 'automa ', 'automazion'],
    laptop: ['computer', 'laptop', 'portatil', ' pc '],
    impronta: ['impronta', 'biometric', 'face id', 'identità'],
    notifica: ['notific', 'avvis', 'campanell', 'allert'],
    megafono: ['annunc', 'pubblicit', 'megafono', 'promuov', 'promozion'],
    controller: ['videogioc', 'gaming', 'console', 'gioc'],
    videocamera: ['video', 'videochiamat', 'telecamer', 'registra'],
    pillola: ['pillol', 'farmac', 'medicin'],
    croce: ['ospedal', 'medic', 'pronto soccorso', 'sanit'],
    termometro: ['febbre', 'temperatur'],
    siringa: ['vaccin', 'iniezion', 'siring'],
    dna: [' dna', 'genetic', 'genoma'],
    pallone: ['calcio', 'pallone', 'partita', ' palla'],
    coppa: ['vince', 'vittori', 'campion', 'coppa', 'trofeo'],
    medaglia: ['medagli', 'primo posto', 'podio'],
    manubrio: ['palestra', 'allena', ' pesi', 'fitness', 'muscol', ' yoga', 'pilates'],
    bandiera: ['bandier', 'italia', 'nazion', 'arrivo'],
    posate: ['mangi', 'pranzo', ' cena', 'ristorant', 'pasto', 'pasti'],
    mela: ['mela', 'frutta', 'dieta', ' sano', 'vitamin'],
    tazza: ['caffè', 'caffe', 'tazz', 'colazion', ' tè ', ' moka', 'espresso', 'cappuccin', 'tisan'],
    pizza: ['pizza', 'fast food', 'cibo'],
    chicco: ['miscela', 'tostat', 'chicc', 'arabica', 'cioccolat', 'nocciol'],
    torta: ['torta', 'torte', ' dolc', 'pasticc', 'crostat', 'gelat', 'compleann'],
    pane: [' pane ', 'pagnott', ' forno', 'farina', 'lievit', 'focacci', 'panett', 'panino', 'panini'],
    calice: [' vino', ' vini ', 'aperitiv', 'cantina', 'cocktail', 'calice', 'vigneto'],
    forbici: ['parrucchier', 'capelli', 'barbier', 'sartori', ' su misura', 'cucit', ' piega '],
    fiore: [' fiore', ' fiori', 'bouquet', 'fiorist', 'estetic', 'profum', ' pelle '],
    attrezzi: ['ripar', 'officin', 'manutenz', 'artigian', 'idraulic', 'install', 'attrezz'],
    dente: ['dentist', ' denti ', 'spazzolin', 'carie', 'sorriso', 'ortodon'],
    bottiglia: ['bottigli', 'bere', 'bevand', ' vino', 'acqua'],
    divano: ['divano', 'relax', 'riposo', 'salotto', 'arred'],
    pianta: ['pianta', 'piante', 'giardin'],
    aereo: ['aereo', ' volo', ' voli', 'aeroporto'],
    valigia: ['valigia', 'vacanz', 'viaggio', 'bagagl'],
    mappa: ['mappa', 'posizion', 'indirizz', ' gps', 'luogo', 'luoghi'],
    bussola: ['bussola', 'direzion', 'orientar', 'rotta'],
    bici: ['bici', 'pedal', 'ciclis'],
    treno: ['treno', 'treni', ' metro', 'stazion', 'pendolar'],
    nave: ['nave ', ' mare', 'porto ', 'crociera', 'barca'],
    carburante: ['benzina', 'carburant', 'diesel', 'il pieno'],
    valigetta: ['lavoro', 'ufficio', 'aziend', 'impres', 'business', 'carriera'],
    laurea: ['laurea', 'universit', 'diploma', 'master'],
    matita: ['appunt', 'matita', 'compit', 'scrittur'],
    lavagna: ['lezion', 'insegn', 'spiega', 'lavagna', 'professor'],
    atomo: ['scienz', 'fisic', 'atomo', 'atomi', 'nucleare'],
    provetta: ['chimic', 'laborator', 'esperiment', 'provetta', 'analisi'],
    calcolatrice: ['calcolatrice', 'fare i conti', 'matematic', 'percentual'],
    razzo: ['lancio', 'razzo', 'startup', 'innovazion', 'decoll', 'spazio'],
    foglia: ['natura', 'ecolog', 'green', 'sostenib', 'foglia', 'ambient'],
    sole: ['sole', 'estate', 'solare', ' luce'],
    goccia: ['goccia', 'idrata', 'umidit'],
    albero: ['albero', 'alberi', 'bosco', 'foresta', 'legno'],
    riciclo: ['ricicl', 'riuso', 'rifiut', 'circolar'],
    pioggia: ['pioggia', 'piove', 'temporale', 'maltempo'],
    neve: ['neve', 'invern', 'gelo', ' freddo'],
    pannello: ['pannell', 'fotovoltaic', 'rinnovabil'],
    presa: ['presa', 'corrente', 'elettricit', 'caricator', 'spina'],
    pala: ['vento', 'eolic', 'pala '],
    fuoco: ['fuoco', 'brucia', 'incendi', 'virale', ' hot'],
    montagna: ['montagn', 'scalare', 'vetta', 'difficil', 'sfida'],
    borsa: ['shopping', 'borsa', 'compere', 'saldi'],
    etichetta: ['sconto', 'sconti', 'prezzo', 'prezzi', 'offert', 'promo', 'etichett'],
    carta: ['carta di credito', 'bancomat', 'contactless', 'pagament', 'carta '],
    pacco: ['pacco', 'pacchi', 'spedizion', 'consegn', ' ordin', 'corriere'],
    negozio: ['negozio', 'negozi', 'bottega', 'vetrina', 'commerci'],
    salvadanaio: ['risparm', 'salvadanai', 'da parte'],
    banca: ['banca', 'banche', 'conto corrente', 'bonifico'],
    bambino: ['bambin', 'figli', 'ragazz', 'giovan'],
    clessidra: ['scadenz', 'attesa', 'pazienz', 'clessidra', 'tempo che passa'],
    nota: ['musica', 'canzon', 'melodia', 'concert'],
    cuffie: ['cuffie', 'ascolt', 'podcast', 'audio'],
    microfono: ['microfon', 'intervist', 'canta', ' voce'],
    altoparlante: ['volume', 'suono', 'rumor', 'altoparlant'],
    fotocamera: ['foto ', 'fotograf', 'scatt', 'fotocamera'],
    tavolozza: [' arte', 'disegn', 'colori', 'pittur', 'creativ', 'design'],
    play: ['youtube', ' film', 'serie tv', 'streaming', 'netflix'],
    pollice: [' like', 'mi piace', 'approv', 'consens', 'follower'],
    condividi: ['condivid', 'inoltr', 'share', 'invia'],
    hashtag: ['hashtag', 'social', 'trend', 'instagram', 'tiktok'],
    bilancia: ['legge ', 'leggi ', 'giustizi', 'equilibri', 'diritt', 'avvocat'],
    penna: ['firma', 'firmare', 'penna', 'sottoscriv'],
    zampa: [' cane', ' cani', 'gatto', 'gatti', 'animal', ' pet'],
    pesce: ['pesce', 'pesci', 'pesca', 'acquario'],
    dado: ['fortuna', 'probabilit', 'scommess', 'dado', 'azzard'],
    puzzle: ['puzzle', 'soluzion', 'incastr', 'risolv'],
    maglietta: ['maglia', 'vestit', ' moda', 'abbigliament', 'outfit'],
    regalo: ['regalo', 'regali', 'bonus', 'omaggio', 'sorpresa', 'premio'],
    palazzo: ['palazz', 'città', 'edifici', 'condomin'],
    fabbrica: ['fabbric', 'industri', 'produzion', 'stabiliment'],
    bersaglio: ['obiettiv', 'target', 'traguard', 'mira '],
  }
  /** The whole word a match falls in, as a short label: "locale" -> "Locale", "ia" -> "IA". */
  function wordAt(s, i) {
    while (s.charAt(i) === ' ') i++
    while (i > 0 && /[a-zà-ù0-9]/.test(s.charAt(i - 1))) i--
    var m = s.slice(i).match(/^[a-zà-ù0-9€-]+/), w = m ? m[0] : ''
    return /^([^aeiouàèéìòù]{1,3}|ia|ai|api|gpu)$/.test(w) ? w.toUpperCase() : cut(w.charAt(0).toUpperCase() + w.slice(1), 14)
  }
  /** Up to `max` icons for a line, in the order the words appear, each labelled with the word that called it. */
  function iconsFor(text, max) {
    var low = ' ' + String(text || '').toLowerCase().replace(/[’'.,:;!?()"«»]/g, ' ') + ' ', hits = []
    Object.keys(IKW).forEach(function (id) {
      var at = -1
      IKW[id].forEach(function (k) { var j = low.indexOf(/^[a-z]/.test(k) ? ' ' + k : k); if (j >= 0 && (at < 0 || j < at)) at = j }) // from the start of a word: "brevettato" is no "vetta"
      if (at >= 0) hits.push({ id: id, at: at })
    })
    hits.sort(function (a, b) { return a.at - b.at })
    var out = [], seen = {}
    if (/(?:^|\s)(?:[Vv]ia|[Vv]iale|[Pp]iazza|[Cc]orso)\s[A-ZÀ-Ù]/.test(String(text || ''))) hits.unshift({ id: 'mappa', at: low.search(/\s(?:via|viale|piazza|corso)\s/) }) // a street address
    hits.forEach(function (h) { var l = wordAt(low, h.at); if (out.length < (max || 2) && !seen[l]) { seen[l] = 1; out.push({ id: h.id, label: l }) } })
    return out
  }
  /** chapter.icons from the AI: ["telefono", "server:Server"] or [{id, label}]; unknown ids are dropped. */
  function iconList(v) {
    return arr(v).map(function (x) {
      var s = typeof x === 'string' ? x : x && typeof x === 'object' ? String(x.id || '') + (x.label ? ':' + x.label : '') : ''
      var p = s.split(':'), id = norm(p[0]).replace(/ /g, '')
      return ICONS[id] ? { id: id, label: str(p.slice(1).join(':'), 14) } : null
    }).filter(Boolean).slice(0, 6)
  }
  /** A video is "about money" when enough of its chapters talk money: only then the money scenes (coins, ETF, charts) fit. */
  var MONEY_KW = ['etf', 'dividend', ' azion', 'obbligazion', 'borsa', 'invest', 'rendiment', 'risparm', 'interesse composto', 'interessi', 'tasse', 'fisco', 'fiscal', 'inflazion', 'mutuo', 'pension', 'portafoglio', 'cedol', 'plusvalen', 'minusvalen', 'commission', 'bitcoin', 'cripto', 'patrimoni', ' btp', ' fondi ', ' fondo ', 'tassi', 'conto deposito', 'stipendi', 'capitale']
  function moneyTalk(s) {
    // “La capitale” is a city, “il capitale” can be an investment.
    s = ' ' + String(s || '').toLowerCase().replace(/\b(?:(?:la|una|ex)\s+capitale|patrimonio\s+(?:mondiale|culturale|dell['’]umanità))\b/g, ' ') + ' '
    return MONEY_KW.some(function (k) { return s.indexOf(k) >= 0 })
  }
  var NEUTRAL = { domanda: 1, checklist: 1, errore: 1, obiettivo: 1, tempo: 1, protezione: 1, cta: 1, icone: 1 }

  /* ---------- layouts: how a chapter's icons move. Layout × domain = one named scene of the catalogue ----------
     [name, icons needed, icons shown, words in the chapter that call it] */
  var LAYOUTS = {
    eroe: ['Protagonista', 1, 1, []],
    flusso: ['Scambio', 2, 2, ['scambi', 'richiest', 'manda ', 'invia', 'trasferisc']],
    sfida: ['Sfida A contro B', 2, 2, [' vs ', ' contro ', 'differenz', 'confront', 'meglio di', 'oppure', 'mentre']],
    catena: ['Catena', 3, 3, ['quindi', 'di conseguenza', 'porta a', 'a sua volta']],
    hub: ['Rete', 5, 6, ['tutto in', 'al centro', 'collegat', 'ecosistem', 'connett', 'in un posto', 'rete di']],
    primadopo: ['Prima e dopo', 2, 2, ['prima e dopo', 'invece di', 'al posto di', 'trasform', 'diventa', 'passa da']],
    bilancia: ['Bilancia', 2, 2, ['pesa ', 'pro e contro', 'vantagg', 'svantagg', 'equilibri', 'conviene', 'vale la pena']],
    sale: ['Sale', 1, 1, ['aument', 'cresc', ' sale ', 'salgono', 'raddopp', 'record', 'boom']],
    scende: ['Scende', 1, 1, [' cala ', ' calo ', 'diminu', 'riduc', 'scende', 'crollo', 'taglia i ', 'taglia le ']],
    griglia: ['Griglia', 4, 6, ['tipi di', 'esempi', 'categori', 'opzioni', 'alternative', 'diversi', ' vari ']],
    spunte: ['Lista con spunte', 3, 3, [' passi ', 'regole', 'consigli', 'cose da', 'checklist', 'step', 'ricorda']],
    contatore: ['Contatore', 1, 1, []],
    pioggia: ['Accumulo', 2, 3, ['tanti', 'tantissim', 'milioni', 'migliaia', 'accumul', 'raccogli', 'si riempie']],
    ciclo: ['Ciclo', 3, 4, ['ciclo', 'ogni volta', 'ripet', 'di nuovo', 'abitudin', 'routine', 'ogni giorno']],
    bersaglio: ['Bersaglio', 1, 1, ['obiettiv', 'traguard', 'raggiung', ' centra ', 'target', 'risultat']],
    lente: ['Lente', 1, 1, ['dettagl', 'analizz', 'scopri', 'nascost', 'da vicino', 'esamin', 'cerca']],
    divieto: ['Divieto', 1, 1, [' evita', 'da evitare', 'vietat', ' mai ', 'da non', 'non fare', 'errore', 'sbagli', 'attenzione a']],
    timeline: ['Linea del tempo', 3, 4, [' anni', 'storia', 'evoluz', 'nel 19', 'nel 20', 'infine', 'futuro', 'una volta']],
    scudo: ['Protezione', 1, 1, ['proteg', 'sicur', 'difend', 'riparo', 'privacy']],
    onda: ['Diffusione', 2, 4, ['diffond', 'condivid', 'annunc', 'comunic', 'virale', 'notific', 'raggiunge']],
    scala: ['Scala', 3, 3, ['livell', 'passo dopo passo', 'fasi', 'gradin', 'progress', 'migliora', 'carriera']],
    unione: ['Unione', 3, 3, ['insieme', 'unisc', 'combin', 'integra', 'somma', 'mettere insieme']],
    podio: ['Podio', 3, 3, ['classific', 'podio', 'migliori', 'primo posto', 'top 3', 'vincitor']],
    percorso: ['Percorso', 3, 4, ['percorso', 'strada', 'tappe', 'itinerar', 'tragitto']],
    imbuto: ['Imbuto', 3, 4, ['filtr', 'selezion', 'imbuto', 'scegli tra', 'scrematur']],
    orbita: ['Orbita', 2, 4, ['attorno', 'intorno a', 'ruota', 'orbit', 'satellit']],
    scoppio: ['Scoppio', 1, 1, ['esplod', 'esplos', 'improvvis', 'sorpresa', 'shock', 'di colpo']],
    pila: ['Pila', 3, 4, ['costruisc', 'fondament', 'mattone', 'pezzo dopo pezzo', 'strati', 'si somma']],
    semaforo: ['Semaforo', 1, 1, ['semaforo', 'via libera', 'pronti', ' stop', 'aspetta', 'partenza']],
    settimana: ['Settimana', 1, 1, ['settiman', '7 giorni', 'sette giorni', 'tutti i giorni']],
  }
  var CUE_ORDER = ['divieto', 'sfida', 'primadopo', 'bilancia', 'scudo', 'bersaglio', 'sale', 'scende', 'semaforo', 'podio', 'imbuto', 'scoppio', 'settimana', 'timeline', 'ciclo', 'spunte', 'scala', 'unione', 'percorso', 'pila', 'orbita', 'onda', 'pioggia', 'lente', 'griglia', 'hub', 'flusso', 'catena']
  var ALT = { 1: ['eroe', 'lente', 'scoppio'], 2: ['flusso', 'orbita', 'unione'], 3: ['catena', 'hub', 'griglia', 'percorso', 'pila'] }
  /* ---------- styles: the same scene drawn three ways (tile shape and colours), one per video ---------- */
  var STYLES = { neon: 'Neon', pastello: 'Pastello', linea: 'Linea' }, STY = 'neon'
  /** The layout a chapter's words call for, never the previous chapter's one. */
  function layoutFor(text, n, prev, i, hasNum) {
    var low = ' ' + String(text || '').toLowerCase().replace(/[.,:;!?()"«»]/g, ' ') + ' ', k
    for (k = 0; k < CUE_ORDER.length; k++) { var id = CUE_ORDER[k]; if (id !== prev && LAYOUTS[id][3].some(function (w) { return low.indexOf(w) >= 0 })) return id }
    if (hasNum && prev !== 'contatore') return 'contatore'
    var alt = ALT[Math.min(3, Math.max(1, n))]
    if (alt[0] !== prev) return alt[0]
    for (k = 0; k < alt.length; k++) { var L = alt[1 + (i + k) % (alt.length - 1)]; if (L !== prev) return L }
    return alt[0]
  }

  /* ---------- domains: the icons a topic lends when a layout needs more than the chapter names ----------
     [name, its icons, words that call it] */
  var DOMAINS = {
    tecnologia: ['Tecnologia', 'laptop telefono chip codice cloud server', ['tecnolog', 'digital', 'computer', 'software', 'informatic', 'smartphone']],
    ia: ['Intelligenza artificiale', 'ia robot chip chat codice server', ['intelligenza artificiale', ' ia ', ' ai ', 'chatgpt', 'automazion', 'algoritm']],
    sicurezza: ['Sicurezza digitale', 'lucchetto scudo chiave impronta occhio notifica', ['sicurezz', 'privacy', 'hacker', 'password', 'truff', 'frode']],
    internet: ['Internet', 'wifi globo cloud ricerca posta condividi', ['internet', ' web', 'online', ' sito', 'connession']],
    social: ['Social', 'pollice hashtag condividi chat fotocamera play', ['social', 'instagram', 'tiktok', 'follower', ' like', ' post', ' reel', 'influencer']],
    comunicazione: ['Comunicazione', 'megafono chat posta notifica microfono altoparlante', ['comunica', 'messagg', 'annunc', 'pubblicit', 'parlare']],
    salute: ['Salute', 'cuore croce pillola termometro mela goccia', ['salute', 'medic', 'malatt', 'sintom', 'ospedal', 'benessere', 'sonno', 'dormire']],
    medicina: ['Medicina', 'croce termometro pillola provetta siringa dna', ['farmac', 'vaccin', 'terapi', ' cure ', 'dottor', 'dentist']],
    sport: ['Sport', 'pallone coppa medaglia manubrio bandiera orologio', ['sport', 'calcio', 'palestra', ' yoga', 'pilates', 'allen', 'partita', ' gara', 'corsa', 'atlet']],
    cibo: ['Cibo', 'mela posate pizza tazza bottiglia carrello', ['cibo', 'mangi', 'alimentaz', 'dieta', 'ricett', 'cucin', 'ristorant', 'colazion', 'gusto', 'sapor', ' menù', 'pizz', 'trattori']],
    bar: ['Bar e caffetteria', 'tazza chicco torta mela cuore negozio', ['caffè', 'caffett', ' bar ', 'moka', 'espresso', 'cappuccin', 'miscela', 'tostat', 'torrefa']],
    forno: ['Forno e pasticceria', 'pane torta tazza cuore orologio negozio', [' forno', ' pane ', 'panett', 'panific', 'pasticc', 'lievit', 'farina', 'torte', 'gelat', ' dolci']],
    vino: ['Vino e cantina', 'calice bottiglia foglia posate montagna sole', [' vino', ' vini ', 'cantina', 'vigneto', 'enotec', 'aperitiv', 'cocktail', ' birr']],
    bellezza: ['Bellezza', 'forbici fiore goccia cuore stella orologio', ['parrucchier', 'capelli', 'barbier', 'estetic', 'bellezza', 'manicur', 'trucco', ' unghie', ' pelle ', 'massagg']],
    artigianato: ['Artigianato', 'attrezzi matita tavolozza regalo cuore negozio', ['artigian', 'fatto a mano', 'ceramic', 'falegnam', 'su misura', 'sartori', 'bottega', 'officin', 'ripar']],
    casa: ['Casa', 'casa divano lampadina pianta chiave presa', [' casa', 'arred', 'affitt', 'trasloc', 'bollett', 'condomin']],
    viaggi: ['Viaggi', 'aereo valigia globo mappa bussola montagna', ['viagg', 'vacanz', 'turism', ' volo', 'hotel', 'ferie', 'estero']],
    trasporti: ['Trasporti', 'auto bici treno nave carburante mappa', ['traspor', 'traffico', 'mobilit', ' auto', 'treno', 'bici', 'pendolar']],
    lavoro: ['Lavoro', 'valigetta documento calendario grafico gruppo laptop', ['lavor', 'ufficio', 'carriera', 'colloqui', 'aziend', 'impres', 'capo ']],
    formazione: ['Formazione', 'laurea libro matita lavagna lampadina calcolatrice', ['scuola', 'studi', 'universit', 'esame', ' corso', 'impar', 'formazion', 'insegn']],
    astronomia: ['Astronomia', 'telescopio stella globo razzo sole ricerca', ['astronom', 'telescop', 'galassi', 'orbita', 'astronaut', 'nebulos']],
    scienza: ['Scienza', 'atomo provetta dna razzo lampadina ricerca', ['scienz', 'ricerca', 'esperiment', 'fisic', 'chimic', 'scopert']],
    ambiente: ['Ambiente', 'foglia albero riciclo goccia sole montagna', ['ambient', 'clima', 'inquin', 'sostenib', 'ecolog', 'natura', 'green']],
    energia: ['Energia', 'fulmine batteria sole pannello pala presa', ['energi', 'elettric', 'solare', 'rinnovabil', ' gas', 'consumi']],
    meteo: ['Meteo', 'sole pioggia neve cloud termometro albero', ['meteo', 'pioggia', 'neve', ' caldo', ' freddo', 'estate', 'invern']],
    shopping: ['Shopping', 'carrello borsa etichetta carta pacco negozio', ['shopping', 'acquist', 'negozi', 'sconto', 'saldi', 'offert', 'prezz']],
    ecommerce: ['E-commerce', 'pacco carrello laptop carta posta mappa', ['e-commerce', 'ecommerce', 'spedizion', ' ordin', 'consegn', 'amazon']],
    finanza: ['Finanza personale', 'salvadanaio banca euro grafico carta calcolatrice', ['soldi', 'risparm', 'banca', ' conto', 'budget', 'spese', 'debit', 'prestit']],
    pagamenti: ['Pagamenti', 'carta telefono euro lucchetto banca etichetta', ['pagament', 'carta di credito', 'bonifico', 'paypal', 'contactless']],
    // after the money topics: on a tie the first wins, and a lone "euro" must not bring houses and keys
    immobiliare: ['Immobiliare', 'casa palazzo chiave mappa documento euro', ['immobil', 'mutuo', 'appartament', 'compravendit', 'agenzia']],
    legale: ['Legale', 'bilancia documento penna lucchetto palazzo chiave', ['legge', 'legal', 'contratt', 'avvocat', 'diritt', 'tribunal', ' norma ', ' norme ', ' multa']],
    famiglia: ['Famiglia', 'gruppo bambino casa cuore regalo calendario', ['famigli', 'figli', 'genitor', 'bambin', 'matrimon', 'coppia']],
    animali: ['Animali', 'zampa pesce cuore casa pianta goccia', ['animal', ' cane', 'gatto', 'veterinar', ' pet']],
    musica: ['Musica', 'nota cuffie microfono altoparlante play stella', ['music', 'canzon', 'concert', ' band', 'cantant', 'playlist', 'spotify']],
    video: ['Foto e video', 'fotocamera videocamera play tavolozza stella occhio', ['foto', 'video', ' film', 'cinema', 'youtube', 'montaggio']],
    arte: ['Arte e design', 'tavolozza matita stella lampadina occhio libro', [' arte', 'design', 'disegn', 'creativ', 'grafica', 'colore']],
    giochi: ['Giochi', 'dado controller puzzle coppa stella play', ['gioc', 'videogam', 'gaming', ' game', 'puzzle']],
    moda: ['Moda', 'maglietta borsa etichetta stella fotocamera carrello', [' moda', 'vestit', 'abbigliament', ' stile', 'scarpe', 'outfit']],
    produttivita: ['Produttività', 'orologio calendario clessidra lampadina ingranaggio documento', ['produttiv', 'organizz', 'abitudin', 'focus', 'scadenz', 'routine', 'tempo']],
    eventi: ['Eventi', 'regalo calendario nota stella bandiera fuoco', ['event', 'festa', 'compleann', 'natale', 'celebraz']],
    industria: ['Industria', 'fabbrica ingranaggio fulmine pacco palazzo carburante', ['industri', 'fabbric', 'produzion', 'manifattur', 'logistic']],
    innovazione: ['Innovazione', 'razzo atomo stella globo lampadina chip', ['spazio', 'nasa', 'pianet', 'razzo', 'innovaz', 'futuro', 'startup']],
    marketing: ['Marketing', 'megafono bersaglio grafico pollice hashtag lampadina', ['marketing', 'vendit', 'campagn', ' brand', 'pubblicit']],
    benessere: ['Benessere', 'cuore manubrio mela goccia sole orologio', ['benessere', 'stress', 'relax', 'meditaz', 'forma fisica', 'stile di vita']],
    startup: ['Startup', 'razzo lampadina grafico gruppo laptop bersaglio', ['startup', 'fondator', 'idea di business', 'lanciare']],
    notizie: ['Notizie', 'documento megafono globo notifica occhio fotocamera', ['notizi', 'giornal', 'news', 'cronaca', 'attualit']],
    politica: ['Politica', 'palazzo bandiera megafono bilancia gruppo documento', ['politic', 'governo', 'elezion', 'parlament', ' voto', 'comune']],
    motori: ['Motori', 'auto carburante chiave mappa batteria tachimetro', ['motor', 'automobil', 'elettrica', 'patente', 'guida', 'ricarica']],
    domotica: ['Casa smart', 'casa wifi lampadina presa telefono lucchetto', ['domotic', 'smart home', 'casa intelligente', 'assistente vocale', 'alexa']],
    logistica: ['Logistica', 'pacco treno nave aereo mappa fabbrica', ['logistic', 'magazzin', 'merci', 'container', 'catena di fornitura']],
    solidarieta: ['Solidarietà', 'cuore gruppo regalo casa mela bambino', ['solidar', 'volontar', 'beneficen', 'donazion', 'aiutare']],
  }
  var GENERIC = 'lampadina stella persona gruppo bersaglio orologio'
  /** The domain a video talks about: its words, plus the icons its words call. '' when none. */
  function domainOf(text) {
    var low = ' ' + String(text || '').toLowerCase().replace(/[.,:;!?()"«»]/g, ' ') + ' ', hit = {}, best = '', bs = 0
    iconsFor(text, 12).forEach(function (x) { hit[x.id] = 1 })
    Object.keys(DOMAINS).forEach(function (d) {
      var D = DOMAINS[d], s = 0
      D[2].forEach(function (k) { if (low.indexOf(k) >= 0) s += 2 })
      D[1].split(' ').forEach(function (id) { if (hit[id]) s++ })
      if (s > bs) { bs = s; best = d }
    })
    return best
  }
  /** The two sides of a comparison: consecutive icons with "o / e / vs / contro" between their words ("IA locale o server"), else the first two. */
  function sidesOf(ic, line) {
    var low = String(line).toLowerCase(), pos = ic.map(function (x) { return x.label ? low.indexOf(x.label.toLowerCase()) : -1 })
    for (var i = 0; i + 1 < ic.length; i++) if (pos[i] >= 0 && pos[i + 1] > pos[i] && /\s(o|e|vs\.?|contro|oppure|invece|mentre|rispetto a)\s/.test(low.slice(pos[i], pos[i + 1]))) return [ic[i], ic[i + 1]]
    return ic.slice(0, 2)
  }
  /** The chapter's icons cut or filled up to what the layout shows, the domain lending the missing ones (no label). */
  function fitIcons(ic, layout, dom, seen) {
    var L = LAYOUTS[layout], out = ic.slice(0, L[2]), have = {}, pool = (DOMAINS[dom] ? DOMAINS[dom][1] : GENERIC).split(' ')
    out.forEach(function (x) { have[x.id] = 1 })
    seen = seen || {}
    // icons this video has already shown go last
    pool = pool.filter(function (id) { return !seen[id] }).concat(pool.filter(function (id) { return seen[id] }), GENERIC.split(' '))
    pool.forEach(function (id) { if (out.length < L[1] && !have[id] && ICONS[id]) { have[id] = 1; out.push({ id: id, label: '' }) } })
    return out
  }
  /** Every named scene: the 18 money scenes plus domain × layout × style ("salute.ciclo.pastello"). */
  function catalog() {
    var out = IDS.filter(function (id) { return id !== 'icone' }).map(function (id) { return { id: id, name: META[id][0] } })
    Object.keys(DOMAINS).forEach(function (d) { Object.keys(LAYOUTS).forEach(function (l) { Object.keys(STYLES).forEach(function (s) { out.push({ id: d + '.' + l + '.' + s, name: DOMAINS[d][0] + ' · ' + LAYOUTS[l][0] + ' · ' + STYLES[s] }) }) }) })
    return out
  }

  /* ---------- drawing the layouts (900×900, t from 0 while the line is spoken) ---------- */
  function palette6() {
    var p = [P.green, P.blue, P.gold, P.purple, P.teal, P.red]
    return STY === 'pastello' ? p.map(function (x) { return mix(x, '#ffffff', 0.35) }) : STY === 'linea' ? [P.teal, P.blue, P.purple, P.green, P.gold, P.red] : p
  }
  /** An icon on its tile (rounded square, bubble or outline, by style): s = scale (1 = 260 px), al = alpha. */
  function tile(x, y, s, id, col, t, al) {
    if (al <= 0 || s <= 0.01) return
    c.save(); c.globalAlpha *= clamp01(al); c.translate(x, y); c.scale(s, s)
    if (STY === 'pastello') { glow(0, 0, 190, col, 0.16); circ(0, 0, 138); fill(A(col, 0.2)); stroke(A(col, 0.85), 6) }
    else if (STY === 'linea') { rr(-130, -130, 260, 260, 22); fill(A(P.navy, 0.7)); stroke(col, 10); path([[-130, 70], [-130, 130], [-70, 130]]); stroke(WH, 10) }
    else { glow(0, 0, 200, col, 0.22); rr(-130, -130, 260, 260, 64); fill(grad(P.steelHi, P.panel, -130, -130, 260, 260)); stroke(A(col, 0.9), 7) }
    c.scale(0.92, 0.92); (ICONS[id] || ICONS.lampadina)(col, t)
    c.restore()
  }
  function tagT(text, x, y, size, maxW, al) { if (!text || al <= 0) return; c.save(); c.globalAlpha *= clamp01(al); label(text, size, '#fff', x, y, maxW); c.restore() }
  function okMark(x, y, r, p) { if (p <= 0) return; withT(x, y, back(clamp01(p)), function () { circ(0, 0, r); fill(P.green); poly([[-r * 0.45, 0], [-r * 0.1, r * 0.35], [r * 0.5, -r * 0.35]], clamp01(p * 1.5), '#fff', r * 0.24) }) }
  function noMark(x, y, r, p) { if (p <= 0) return; withT(x, y, back(clamp01(p)), function () { circ(0, 0, r); fill(P.red); var d = r * 0.38; path([[-d, -d], [d, d]]); stroke('#fff', r * 0.22, 'round'); path([[d, -d], [-d, d]]); stroke('#fff', r * 0.22, 'round') }) }
  function arrowTo(x1, y1, x2, y2, col, w, p) {
    p = clamp01(p); if (p <= 0) return
    var x = lerp(x1, x2, p), y = lerp(y1, y2, p), a = Math.atan2(y2 - y1, x2 - x1)
    path([[x1, y1], [x, y]]); stroke(col, w, 'round')
    path([[x + cos(a) * w * 1.4, y + sin(a) * w * 1.4], [x + cos(a + 2.4) * w * 2.2, y + sin(a + 2.4) * w * 2.2], [x + cos(a - 2.4) * w * 2.2, y + sin(a - 2.4) * w * 2.2]], true); fill(col)
  }
  function lane(t, x1, x2, y, col, rev, al) { // a dashed wire with packets running along it
    if (al <= 0) return
    c.save(); c.globalAlpha *= al
    c.setLineDash([14, 14]); c.lineDashOffset = (rev ? 1 : -1) * t * 40
    path([[x1, y], [x2, y]]); stroke(A(WH, 0.35), 6, 'round'); c.setLineDash([])
    for (var j = 0; j < 3; j++) {
      var p = frac(t * 0.6 + j / 3), x = rev ? lerp(x2, x1, p) : lerp(x1, x2, p)
      c.save(); c.globalAlpha *= Math.min(1, p * 6, (1 - p) * 6); rr(x - 18, y - 12, 36, 24, 9); fill(col); c.restore()
    }
    c.restore()
  }
  function row(vs) { // 1-3 tiles in a row, wired with packets, or A VS B
    return function (t, dur, ic) {
      var n = Math.min(3, ic.length), cl = palette6(), cy = n === 1 ? 400 : 420
      var pos = n === 1 ? [[450, cy]] : n === 2 ? [[200, cy], [700, cy]] : [[150, cy], [450, cy], [750, cy]]
      var s = n === 1 ? 1.75 : n === 2 ? 1.25 : 0.8, wires = ease(prog(t, 0.55, 0.9)), half = 130 * s + 14
      if (n === 1) for (var k = 0; k < 3; k++) { var ph = frac(t * 0.6 + k / 3); ring(450, cy, 220 + 200 * ph, A(cl[0], (1 - ph) * 0.4), 8) }
      if (n > 1 && !vs) for (var w = 0; w < n - 1; w++) {
        lane(t, pos[w][0] + half, pos[w + 1][0] - half, cy - 26, cl[w], false, wires)
        lane(t, pos[w][0] + half, pos[w + 1][0] - half, cy + 26, cl[w + 1], true, wires)
      }
      for (var i = 0; i < n; i++) {
        var pop = back(prog(t, 0.08 + i * 0.2, 0.55 + i * 0.2))
        tile(pos[i][0], pos[i][1] + sin(t * 2 + i * 1.7) * 6, pop * s, ic[i].id, cl[i], t + i, 1)
        tagT(ic[i].label, pos[i][0], pos[i][1] + 130 * s + (n === 1 ? 92 : 56), n === 3 ? 40 : 48, n === 3 ? 270 : 400, pop)
      }
      if (n === 2 && vs) withT(450, cy, back(prog(t, 0.5, 0.9)) * (1 + 0.05 * sin(t * 5)), function () { circ(0, 0, 62); fill('#fff'); label('VS', 48, P.navy, 0, 0) })
    }
  }
  function bars(up) {
    return function (t, dur, ic) {
      var col = up ? P.green : P.red, hs = up ? [130, 200, 270, 360, 460] : [460, 360, 270, 200, 130]
      for (var i = 0; i < 5; i++) { var hh = hs[i] * ease(prog(t, 0.2 + i * 0.15, 0.7 + i * 0.15)); if (hh > 1) { rr(120 + i * 135, 770 - hh, 100, hh, 14); fill(i === 4 ? col : A(WH, 0.14 + i * 0.05)) } }
      arrowTo(150, up ? 600 : 170, 520, up ? 200 : 520, A(col, 0.9), 14, ease(prog(t, 0.6, 1.4)))
      var p = back(prog(t, 1, 1.4)), top = 770 - hs[4] * ease(prog(t, 0.8, 1.3))
      tile(660, top - 100, 0.62 * p, ic[0].id, col, t, 1)
      tagT(ic[0].label, 450, 840, 42, 700, clamp01(p))
    }
  }
  var LAY = {
    eroe: row(false), flusso: row(false), catena: row(false), sfida: row(true), sale: bars(true), scende: bars(false),
    hub: function (t, dur, ic) {
      var cl = palette6(), cx = 450, cy = 430, m = Math.min(5, ic.length - 1)
      for (var j = 0; j < m; j++) {
        var a = -PI / 2 + j * 2 * PI / m + t * 0.12, x = cx + cos(a) * 310, y = cy + sin(a) * 290, al = ease(prog(t, 0.5 + j * 0.12, 0.9 + j * 0.12))
        if (al <= 0) continue
        c.save(); c.globalAlpha *= al; c.setLineDash([12, 12]); c.lineDashOffset = t * 30; path([[cx, cy], [x, y]]); stroke(A(WH, 0.3), 5); c.setLineDash([])
        var p = frac(t * 0.7 + j / m); circ(lerp(x, cx, p), lerp(y, cy, p), 10); fill(cl[(j + 1) % 6]); c.restore()
        tile(x, y, 0.5 * back(prog(t, 0.5 + j * 0.12, 0.9 + j * 0.12)), ic[j + 1].id, cl[(j + 1) % 6], t + j, 1)
        tagT(ic[j + 1].label, x, y + 92, 30, 220, al)
      }
      var pop = back(prog(t, 0.05, 0.5)); tile(cx, cy, 0.95 * pop, ic[0].id, cl[0], t, 1); tagT(ic[0].label, cx, cy + 165, 40, 300, pop)
    },
    primadopo: function (t, dur, ic) {
      var cl = palette6(), a = ease(prog(t, 0.05, 0.4)), b = back(prog(t, 0.9, 1.35))
      tile(210, 400, 0.95, ic[0].id, '#8892A6', t, a * 0.6); noMark(312, 300, 34, ease(prog(t, 0.5, 0.8)))
      arrowTo(350, 400, 520, 400, cl[1], 14, ease(prog(t, 0.5, 1)))
      tile(690, 400, 1.1 * b, ic[1].id, cl[1], t, 1); okMark(805, 285, 38, ease(prog(t, 1.2, 1.6)))
      tagT(ic[0].label || 'Prima', 210, 570, 40, 300, a * 0.7); tagT(ic[1].label || 'Dopo', 690, 595, 44, 320, clamp01(b))
    },
    bilancia: function (t, dur, ic) {
      var cl = palette6(), a = ease(prog(t, 0.6, 1.5)) * 0.2 + sin(t * 2) * 0.015, pop = back(prog(t, 0, 0.4)), px = 450, py = 230, L = 260
      path([[px, py], [px, 760]]); stroke(WH, 12, 'round'); rr(330, 750, 240, 26, 13); fill(WH)
      var ends = [[px - cos(a) * L, py - sin(a) * L], [px + cos(a) * L, py + sin(a) * L]]
      path(ends); stroke(WH, 12, 'round'); circ(px, py, 16); fill(cl[2])
      ends.forEach(function (e, j) {
        var x = e[0], y = e[1] + 170
        path([[x, e[1]], [x - 85, y]]); stroke(A(WH, 0.5), 4); path([[x, e[1]], [x + 85, y]]); stroke(A(WH, 0.5), 4)
        c.beginPath(); c.arc(x, y, 88, 0, PI); fill(A(cl[j], 0.85))
        tile(x, y - 72, 0.52 * pop, ic[j].id, cl[j], t + j, 1)
        tagT(ic[j].label, x, y + 122, 36, 280, pop)
      })
    },
    griglia: function (t, dur, ic) {
      var cl = palette6(), n = Math.min(6, ic.length), cn = n <= 4 ? 2 : 3, s = cn === 2 ? 0.82 : 0.7, xs = cn === 2 ? [270, 630] : [170, 450, 730], ys = [270, 590]
      for (var i = 0; i < n; i++) {
        var x = xs[i % cn], y = ys[Math.floor(i / cn)], p = back(prog(t, 0.1 + i * 0.22, 0.5 + i * 0.22))
        tile(x, y + sin(t * 2 + i) * 4, s * p, ic[i].id, cl[i % 6], t + i, 1)
        tagT(ic[i].label, x, y + 130 * s + 36, 32, cn === 2 ? 330 : 250, clamp01(p))
      }
    },
    spunte: function (t, dur, ic) {
      var cl = palette6(), gap = Math.max(0.5, (dur * 0.8 - 0.4) / 3)
      for (var i = 0; i < 3; i++) {
        var y = 200 + i * 240, e = easeOut(prog(t, i * 0.15, i * 0.15 + 0.45)), tk = 0.5 + i * gap, done = prog(t, tk, tk + 0.35)
        if (e <= 0) continue
        c.save(); c.globalAlpha *= e; c.translate(300 * (1 - e), 0)
        tile(170, y, 0.62, ic[i].id, cl[i], t + i, 1)
        if (ic[i].label) label(ic[i].label, 46, '#fff', 480, y, 380); else { rr(300, y - 22, 360, 44, 22); fill(A(WH, done > 0 ? 0.85 : 0.2)) }
        if (done > 0) okMark(770, y, 44, done); else { circ(770, y, 44); stroke(A(WH, 0.4), 6) }
        c.restore()
      }
    },
    contatore: function (t, dur, ic, sh) {
      var col = P.green, cy = 360, v = 1, num = String(sh.number || ''), m = num.match(/\d[\d.,]*/), f = ease(prog(t, 0.3, Math.max(1, dur * 0.7)))
      if (/%/.test(num) && m) v = clampN(parseFloat(m[0].replace(/\./g, '').replace(',', '.')) / 100, 0.02, 1)
      c.beginPath(); c.arc(450, cy, 250, 0, 2 * PI); stroke(A(WH, 0.12), 22)
      if (f > 0) { c.beginPath(); c.arc(450, cy, 250, -PI / 2, -PI / 2 + 2 * PI * v * f); stroke(col, 22, 'round') }
      tile(450, cy, 1.15 * back(prog(t, 0, 0.45)), ic[0].id, col, t, 1)
      tagT(ic[0].label, 450, 720, 56, 700, 1) // the number itself is the chapter's big figure, drawn by the explainer beside the scene
    },
    pioggia: function (t, dur, ic) {
      var cl = palette6(), lev = ease(prog(t, 0.3, Math.max(1, dur * 0.9))), top = 782 - 230 * lev
      if (lev > 0) { rr(258, top, 384, 782 - top, [0, 0, 34, 34]); fill(A(cl[0], 0.3)) }
      path([[250, 470], [250, 790], [650, 790], [650, 470]]); stroke(WH, 10, 'round', 'round')
      for (var i = 0; i < 26; i++) {
        var t0 = 0.2 + i * 0.2; if (t0 > dur) break
        var p = prog(t, t0, t0 + 0.9); if (p <= 0 || p >= 1) continue
        var it = ic[i % ic.length]
        c.save(); c.translate(300 + (i * 137) % 300, lerp(-70, top - 40, easeIn(p))); c.rotate(sin(i) * 0.4); c.scale(0.32, 0.32); ICONS[it.id](cl[i % 3], t); c.restore()
      }
      tagT(ic[0].label, 450, 845, 42, 700, lev)
    },
    ciclo: function (t, dur, ic) {
      var cl = palette6(), m = Math.min(4, ic.length), cx = 450, cy = 430, R = 270, a0 = -PI / 2 + t * 1.1
      c.beginPath(); c.arc(cx, cy, R, 0, 2 * PI); stroke(A(WH, 0.14), 10)
      for (var k = 0; k < 6; k++) { var a = a0 - k * 0.09; circ(cx + cos(a) * R, cy + sin(a) * R, 12 - k * 1.5); fill(A(cl[0], 1 - k * 0.15)) }
      c.beginPath(); c.arc(cx, cy, 70, t * 2, t * 2 + PI * 1.5); stroke(cl[0], 14, 'round')
      for (var j = 0; j < m; j++) {
        var b = -PI / 2 + j * 2 * PI / m, x = cx + cos(b) * R, y = cy + sin(b) * R, p = back(prog(t, 0.1 + j * 0.2, 0.5 + j * 0.2))
        tile(x, y, 0.55 * p, ic[j].id, cl[j], t + j, 1)
        tagT(ic[j].label, x, y + (sin(b) < -0.5 ? -100 : 100), 30, 240, clamp01(p))
      }
    },
    bersaglio: function (t, dur, ic) {
      var cx = 600, cy = 380, pop = back(prog(t, 0, 0.45)), hit = Math.min(1.3, dur * 0.45), f = prog(t, 0.3, hit), since = t - hit
      ;[200, 150, 100, 50].forEach(function (r, k) { circ(cx, cy, r * pop); fill(k % 2 ? WH : P.red) })
      if (since > 0) ring(cx, cy, 60 + since * 420, A(P.gold, Math.max(0, 1 - since * 2)), 10)
      var x = lerp(160, cx, easeOut(f)), y = lerp(760, cy, easeOut(f)) + (since > 0 ? sin(since * 30) * 6 * Math.exp(-since * 4) : 0)
      tile(x, y, 0.55, ic[0].id, P.green, t, f > 0 ? 1 : 0)
      tagT(ic[0].label, 450, 800, 44, 700, f)
    },
    lente: function (t, dur, ic) {
      var col = P.blue, pop = back(prog(t, 0, 0.45)), al = ease(prog(t, 0.4, 0.8)), mx = 450 + cos(t * 1.1) * 130, my = 400 + sin(t * 1.6) * 100
      tile(450, 400, 1.7 * pop, ic[0].id, col, t, 0.75)
      if (al > 0) {
        c.save(); c.globalAlpha *= al; c.beginPath(); c.arc(mx, my, 150, 0, 2 * PI); c.clip(); rr(mx - 150, my - 150, 300, 300, 0); fill(P.navy)
        c.translate(mx, my); c.scale(1.5, 1.5); c.translate(-mx, -my); tile(450, 400, 1.7, ic[0].id, col, t, 1); c.restore()
        c.save(); c.globalAlpha *= al; path([[mx + 110, my + 110], [mx + 205, my + 205]]); stroke(WH, 30, 'round'); ring(mx, my, 150, WH, 15); c.restore()
      }
      tagT(ic[0].label, 450, 800, 46, 700, pop)
    },
    divieto: function (t, dur, ic) {
      var shake = t > 0.6 ? sin(t * 40) * 10 * Math.exp(-(t - 0.6) * 3) : 0, p = back(prog(t, 0.5, 0.85))
      tile(450 + shake, 400, 1.2 * back(prog(t, 0, 0.45)), ic[0].id, P.red, t, 1)
      if (p > 0) withT(450 + shake, 400, p, function () { ring(0, 0, 220, P.red, 34); path([[-155, -155], [155, 155]]); stroke(P.red, 34, 'butt') })
      tagT(ic[0].label, 450, 720, 48, 700, clamp01(p))
    },
    timeline: function (t, dur, ic) {
      var cl = palette6(), m = Math.min(4, ic.length), g = ease(prog(t, 0.1, 0.8)), y = 560, step = Math.max(0.3, dur * 0.6 / m)
      path([[90, y], [90 + 700 * g, y]]); stroke(A(WH, 0.5), 8, 'round')
      if (g >= 1) arrowTo(780, y, 820, y, A(WH, 0.5), 8, 1)
      for (var j = 0; j < m; j++) {
        var x = 160 + j * (580 / Math.max(1, m - 1)), p = back(prog(t, 0.4 + j * step, 0.8 + j * step))
        if (p <= 0) continue
        circ(x, y, 16 * clamp01(p)); fill(cl[j]); path([[x, y - 118], [x, y - 16]]); stroke(A(cl[j], 0.6), 4)
        tile(x, y - 190, 0.55 * p, ic[j].id, cl[j], t + j, 1)
        tagT(ic[j].label, x, y + 60, 32, 170, clamp01(p))
      }
    },
    scudo: function (t, dur, ic) {
      var col = P.green, pop = back(prog(t, 0, 0.5))
      for (var k = 0; k < 4; k++) { // darts bouncing off the shield
        var p = frac(t * 0.55 + k * 0.25), left = k % 2 === 0, y = 260 + k * 110, edge = left ? 150 : 750, start = left ? -60 : 960, dirIn = p < 0.6
        var x = dirIn ? lerp(start, edge, p / 0.6) : lerp(edge, start + (left ? 120 : -120), (p - 0.6) / 0.4)
        c.save(); c.globalAlpha *= dirIn ? 1 : 1 - (p - 0.6) / 0.4; c.translate(x, y + (dirIn ? 0 : -(p - 0.6) * 300)); c.scale(left === dirIn ? 1 : -1, 1)
        path([[-70, 0], [0, 0]]); stroke(P.red, 10, 'round'); path([[0, -18], [26, 0], [0, 18]], true); fill(P.red); c.restore()
      }
      withT(450, 430, pop * 1.25, function () {
        c.beginPath(); c.moveTo(0, -300); c.quadraticCurveTo(120, -230, 240, -220); c.quadraticCurveTo(250, 160, 0, 320); c.quadraticCurveTo(-250, 160, -240, -220); c.quadraticCurveTo(-120, -230, 0, -300)
        fill(A(col, 0.14)); stroke(A(col, 0.9), 10)
      })
      tile(450, 410, 0.9 * pop, ic[0].id, col, t, 1)
      tagT(ic[0].label, 450, 600, 44, 420, pop)
    },
    onda: function (t, dur, ic) {
      var cl = palette6(), cx = 450, cy = 300, m = Math.min(3, ic.length - 1), xs = m === 1 ? [450] : m === 2 ? [280, 620] : [180, 450, 720]
      for (var k = 0; k < 3; k++) { var ph = frac(t * 0.7 + k / 3); ring(cx, cy, 110 + 330 * ph, A(cl[0], (1 - ph) * 0.5), 8) }
      var pop = back(prog(t, 0, 0.45)); tile(cx, cy, 0.85 * pop, ic[0].id, cl[0], t, 1); tagT(ic[0].label, cx, cy + 150, 40, 400, pop)
      for (var j = 0; j < m; j++) {
        var p = back(prog(t, 0.7 + j * 0.25, 1.1 + j * 0.25))
        tile(xs[j], 690, 0.48 * p, ic[j + 1].id, cl[(j + 1) % 6], t + j, 1)
        tagT(ic[j + 1].label, xs[j], 690 + 96, 30, 220, clamp01(p))
      }
    },
    scala: function (t, dur, ic) {
      var cl = palette6(), m = Math.min(3, ic.length), e = clamp01(t / Math.max(1, dur * 0.85)) * (m - 1)
      for (var i = 0; i < m; i++) {
        var x0 = 120 + i * 220, h = (i + 1) * 150, g = ease(prog(t, i * 0.15, i * 0.15 + 0.5)), top = 760 - h
        if (g > 0) { rr(x0, 760 - h * g, 220, h * g, [16, 16, 0, 0]); fill(A(cl[i], 0.25 + i * 0.12)) }
        tile(x0 + 110, top - 90, 0.55 * back(prog(t, 0.3 + i * 0.2, 0.7 + i * 0.2)), ic[i].id, cl[i], t + i, e + 0.001 >= i ? 1 : 0.45)
        tagT(ic[i].label, x0 + 110, top + 40, 32, 200, g)
      }
      if (e >= m - 1) glow(120 + (m - 1) * 220 + 110, 760 - m * 150 - 90, 200, P.gold, 0.4)
    },
    unione: function (t, dur, ic) {
      var cl = palette6(), mg = ease(prog(t, 0.6, 1.3)), done = back(prog(t, 1.3, 1.7)), al = 1 - clamp01(done)
      if (al > 0) {
        tile(lerp(200, 400, mg), 400, 0.7, ic[0].id, cl[0], t, al); tile(lerp(700, 500, mg), 400, 0.7, ic[1].id, cl[1], t + 1, al)
        if (mg < 0.5) withT(450, 400, back(prog(t, 0.3, 0.6)) * (1 - mg * 2), function () { circ(0, 0, 44); fill('#fff'); label('+', 64, P.navy, 0, 4) })
        tagT(ic[0].label, 200, 560, 36, 260, al * (1 - mg)); tagT(ic[1].label, 700, 560, 36, 260, al * (1 - mg))
      }
      if (done > 0) { glow(450, 400, 300 * clamp01(done), cl[2], 0.4); tile(450, 400, 1.15 * done, ic[2].id, cl[2], t, 1); tagT(ic[2].label, 450, 600, 46, 600, clamp01(done)) }
    },
    podio: function (t, dur, ic) { // the 3rd rises first, the winner last
      var cl = palette6(), xs = [450, 200, 700], hs = [300, 210, 150]
      for (var i = 2; i >= 0; i--) {
        var k = 2 - i, h = hs[i] * ease(prog(t, 0.2 + k * 0.35, 0.7 + k * 0.35)), p = back(prog(t, 0.5 + k * 0.35, 0.9 + k * 0.35)), top = 780 - hs[i]
        if (h > 1) { rr(xs[i] - 115, 780 - h, 230, h, [18, 18, 0, 0]); fill(A(cl[i], i ? 0.3 : 0.5)) }
        if (h > 90) label(String(i + 1), 64, '#fff', xs[i], 780 - h + 50, 200)
        if (!i && p > 0.5) glow(xs[0], top - 110, 230, P.gold, 0.35 * clamp01(p))
        tile(xs[i], top - 110, (i ? 0.58 : 0.72) * p, ic[i].id, cl[i], t + i, 1)
        tagT(ic[i].label, xs[i], 815, 32, 230, clamp01(p))
      }
    },
    percorso: function (t, dur, ic) { // a dot travels the road and lights each stop
      var cl = palette6(), m = Math.min(4, ic.length), pts = m === 3 ? [[150, 640], [450, 300], [750, 620]] : [[130, 660], [330, 300], [570, 640], [780, 280]]
      var g = ease(prog(t, 0.3, Math.max(1.4, dur * 0.85))), s = Math.min(m - 1.0001, g * (m - 1)), k = Math.floor(s), f = s - k
      c.save(); c.setLineDash([18, 16]); c.lineDashOffset = -t * 30; path(pts); stroke(A(WH, 0.35), 10, 'round', 'round'); c.restore()
      for (var j = 0; j < m; j++) {
        var p = back(prog(t, 0.1 + j * 0.15, 0.5 + j * 0.15))
        tile(pts[j][0], pts[j][1], 0.5 * p, ic[j].id, cl[j], t + j, g * (m - 1) >= j - 0.05 ? 1 : 0.45)
        tagT(ic[j].label, pts[j][0], pts[j][1] + 100, 30, 220, clamp01(p))
      }
      var px = lerp(pts[k][0], pts[k + 1][0], f), py = lerp(pts[k][1], pts[k + 1][1], f)
      glow(px, py, 80, P.gold, 0.6); circ(px, py, 18); fill(P.gold)
    },
    imbuto: function (t, dur, ic) { // several things go in, one comes out
      var cl = palette6(), m = Math.min(4, ic.length), ins = m - 1, xs = ins === 2 ? [300, 600] : [210, 450, 690]
      path([[160, 340], [740, 340], [520, 560], [520, 640], [380, 640], [380, 560]], true); fill(A(WH, 0.08)); stroke(A(WH, 0.5), 8, 'round', 'round')
      for (var j = 0; j < ins; j++) {
        var a = back(prog(t, 0.1 + j * 0.15, 0.5 + j * 0.15)), d = easeIn(prog(t, 0.8 + j * 0.25, 1.3 + j * 0.25))
        tile(lerp(xs[j], 450, d), lerp(220, 560, d), 0.45 * a * (1 - d * 0.6), ic[j].id, cl[j], t + j, 1 - d)
        tagT(ic[j].label, xs[j], 115, 30, 220, a * (1 - d))
      }
      var o = back(prog(t, 1.1 + ins * 0.25, 1.5 + ins * 0.25))
      if (o > 0) glow(450, 750, 160, P.green, 0.4 * clamp01(o))
      tile(450, 750, 0.6 * o, ic[ins].id, P.green, t, 1); tagT(ic[ins].label, 450, 868, 34, 600, clamp01(o))
    },
    orbita: function (t, dur, ic) { // the others circle around the first one, the far side behind it
      var cl = palette6(), m = Math.min(3, ic.length - 1), cx = 450, cy = 400, pop = back(prog(t, 0, 0.45)), al = ease(prog(t, 0.4, 0.9)), items = []
      c.save(); c.globalAlpha *= al; ell(cx, cy, 330, 150); stroke(A(WH, 0.18), 4); c.restore()
      for (var j = 0; j < m; j++) { var a = t * 0.8 + j * 2 * PI / m; items.push({ z: sin(a), j: j, x: cx + cos(a) * 330, y: cy + sin(a) * 150 }) }
      var draw1 = function (o) { tile(o.x, o.y, (0.42 + 0.12 * o.z) * al, ic[o.j + 1].id, cl[(o.j + 1) % 6], t + o.j, 0.6 + 0.4 * (o.z + 1) / 2) }
      items.filter(function (o) { return o.z < 0 }).forEach(draw1)
      tile(cx, cy, 0.85 * pop, ic[0].id, cl[0], t, 1)
      items.filter(function (o) { return o.z >= 0 }).forEach(draw1)
      tagT(ic[0].label, cx, 680, 44, 600, pop)
      tagT(ic.slice(1, m + 1).map(function (x) { return x.label }).filter(Boolean).join(' · '), cx, 760, 30, 760, al)
    },
    scoppio: function (t, dur, ic) { // it trembles, then bursts into copies of itself
      var cl = palette6(), hit = Math.min(1.1, dur * 0.4), pre = prog(t, 0.1, hit), since = t - hit, shake = since < 0 ? sin(t * 50) * 8 * pre : 0
      if (since > 0) {
        ring(450, 400, 120 + since * 600, A(P.gold, Math.max(0, 1 - since * 1.5)), 14)
        for (var k = 0; k < 12; k++) {
          var a = k * PI / 6 + 0.2, r = 170 + easeOut(clamp01(since / 1.2)) * 300
          c.save(); c.globalAlpha *= Math.max(0, 1 - clamp01((since - 0.8) / 1)); c.translate(450 + cos(a) * r, 400 + sin(a) * r); c.rotate(since * 2 + k); c.scale(0.22, 0.22); ICONS[ic[0].id](cl[k % 6], t); c.restore()
        }
      }
      tile(450 + shake, 400, (since > 0 ? 1.1 + 0.15 * Math.exp(-since * 5) : 0.8 + 0.2 * pre) * back(prog(t, 0, 0.4)), ic[0].id, cl[0], t, 1)
      tagT(ic[0].label, 450, 720, 50, 700, clamp01(since * 3))
    },
    pila: function (t, dur, ic) { // pieces drop one on another and build a tower
      var cl = palette6(), m = Math.min(4, ic.length), step = Math.max(0.35, dur * 0.7 / m)
      rr(250, 790, 400, 22, 11); fill(A(WH, 0.5))
      for (var j = 0; j < m; j++) {
        var y = 790 - 88 - j * 165, d = prog(t, 0.2 + j * step, 0.6 + j * step), land = t - (0.6 + j * step)
        if (d <= 0) continue
        var yy = lerp(-120, y, easeIn(d)) - (land > 0 ? sin(Math.min(land * 12, PI)) * 12 * Math.exp(-land * 4) : 0)
        tile(450, yy, 0.62, ic[j].id, cl[j], t + j, 1)
        tagT(ic[j].label, 700, yy, 34, 300, land > 0 ? 1 : 0)
      }
    },
    semaforo: function (t, dur, ic) { // red, yellow, then green: go
      var ph = clamp01(t / Math.max(1.2, dur * 0.7)), on = ph < 0.34 ? 0 : ph < 0.67 ? 1 : 2, lc = [P.red, P.gold, P.green], go = on === 2 ? easeOut(clamp01((ph - 0.67) * 3)) : 0
      path([[280, 660], [280, 830]]); stroke(A(WH, 0.4), 16); rr(190, 150, 180, 520, 50); fill(P.navy); stroke(A(WH, 0.4), 8)
      for (var k = 0; k < 3; k++) { var y = 240 + k * 170; if (k === on) glow(280, y, 140, lc[k], 0.5); circ(280, y, 62); fill(k === on ? lc[k] : A(lc[k], 0.18)) }
      tile(620 + go * 40, 410, 0.95 * back(prog(t, 0, 0.45)), ic[0].id, lc[on], t, 1)
      okMark(750, 290, 40, go)
      tagT(ic[0].label, 640, 610, 44, 420, 1)
    },
    settimana: function (t, dur, ic) { // seven days ticked one by one
      var col = palette6()[0], days = ['L', 'M', 'M', 'G', 'V', 'S', 'D'], step = Math.max(0.2, (dur * 0.75 - 0.6) / 7)
      tile(450, 270, 0.9 * back(prog(t, 0, 0.45)), ic[0].id, col, t, 1); tagT(ic[0].label, 450, 440, 42, 700, 1)
      for (var k = 0; k < 7; k++) {
        var x = 105 + k * 115, y = 640, d = prog(t, 0.6 + k * step, 0.9 + k * step)
        rr(x - 48, y - 60, 96, 120, 20); fill(d > 0 ? A(col, 0.25 + 0.4 * d) : A(WH, 0.08))
        label(days[k], 34, '#fff', x, y - 28, 90); okMark(x, y + 24, 24, d)
      }
    },
  }

  S.icone = function (t, dur, sh) {
    var ic = (sh.icons || []).filter(function (x) { return ICONS[x.id] })
    if (!ic.length) ic = [{ id: 'lampadina', label: '' }]
    var L = LAYOUTS[sh.layout] ? sh.layout : ic.length >= 3 ? 'catena' : ic.length === 2 ? (sh.link === 'vs' ? 'sfida' : 'flusso') : 'eroe'
    if (ic.length < LAYOUTS[L][1]) ic = fitIcons(ic, L, '') // a hand-written config may give fewer icons than the layout shows
    STY = STYLES[sh.style] ? sh.style : 'neon'
    try { LAY[L](t, dur, ic, sh) } finally { STY = 'neon' }
  }
  /* the owner's preset (template-originale.html), kept verbatim: it is the reference for mode race */
  var RACE_SAMPLE = {
    sector: "FINANZA • 10Y BATTLE",
    brand: {
      name: "NEXUS INVEST",
      qrSeed: "nexus-invest-app-2026",
      bonusText: "✓ Bonus Benvenuto: 30 giorni PRO inclusi"
    },
    timing: {
      totalDurationSec: 46,
      chartEndP: 0.72,
      freezeEndP: 0.76,
      provEndP: 0.87
    },
    headerSubtitle: "Apple (AAPL) vs Microsoft (MSFT) • Rendimento % 2016–2026",
    chartWatermark: "DATI STORICI SPLIT-ADJUSTED • RENDIMENTO CUMULATO %",
    intro: {
      tag: "NEXUS INVEST • DATA STORY",
      title: "APPLE vs MICROSOFT",
      subtitle: "10 ANNI IN 40 SECONDI",
      description: "€10.000 investiti nel 2016. Due giganti, sorpassi clamorosi e oltre €43.000 di differenza al traguardo del 2026.",
      playLabel: "GUARDA LO SPOT"
    },
    series: {
      a: { name: "APPLE", ticker: "AAPL", color: "#38BDF8", subLabel: "Ecosistema & Silicon" },
      b: { name: "MICROSOFT", ticker: "MSFT", color: "#10B981", subLabel: "Cloud Azure & AI" }
    },
    unit: {
      prefix: "+",
      negativePrefix: "-",
      suffix: "%",
      spreadSuffix: " pp",
      decimals: 1,
      higherIsBetter: true,
      baselineValue: 0
    },
    data: [
      { label: "Nov 16", fullDate: "Novembre 2016", a: 0.0, b: 0.0 },
      { label: "Mag 17", fullDate: "Maggio 2017", a: 39.6, b: 13.0 },
      { label: "Gen 18", fullDate: "Gennaio 2018", a: 58.4, b: 48.0 },
      { label: "Set 18", fullDate: "Settembre 2018", a: 98.0, b: 78.8 },
      { label: "Mag 19", fullDate: "Maggio 2019", a: 76.4, b: 110.0 },
      { label: "Gen 20", fullDate: "Gennaio 2020", a: 177.6, b: 166.5 },
      { label: "Apr 20", fullDate: "Aprile 2020", a: 115.9, b: 154.1 },
      { label: "Nov 20", fullDate: "Novembre 2020", a: 317.1, b: 255.6 },
      { label: "Ott 21", fullDate: "Ottobre 2021", a: 432.0, b: 410.8 },
      { label: "Giu 22", fullDate: "Giugno 2022", a: 406.8, b: 342.3 },
      { label: "Dic 22", fullDate: "Dicembre 2022", a: 428.8, b: 321.3 },
      { label: "Ago 23", fullDate: "Agosto 2023", a: 551.1, b: 441.5 },
      { label: "Giu 24", fullDate: "Giugno 2024", a: 642.4, b: 643.1 },
      { label: "Feb 25", fullDate: "Febbraio 2025", a: 778.5, b: 574.4 },
      { label: "Ago 25", fullDate: "Agosto 2025", a: 624.1, b: 765.9 },
      { label: "Apr 26", fullDate: "Aprile 2026", a: 815.6, b: 517.0 },
      { label: "Nov 26", fullDate: "Novembre 2026", a: 1153.8, b: 714.7 }
    ],
    milestones: [
      { idx: 3,  label: "2018 • Trillion Club", target: "a", dir: "top",    color: "#38BDF8" },
      { idx: 7,  label: "2020 • Chip M1",       target: "a", dir: "top",    color: "#38BDF8" },
      { idx: 10, label: "2022 • Bear Market",   target: "b", dir: "bottom", color: "#F59E0B" },
      { idx: 12, label: "2024 • Aggancio AI",   target: "b", dir: "top",    color: "#10B981" },
      { idx: 14, label: "2025 • Sorpasso MSFT!",target: "b", dir: "top",    color: "#10B981" },
      { idx: 16, label: "2026 • Apple > $5T",   target: "a", dir: "top",    color: "#38BDF8" }
    ],
    chapters: [
      {
        id: 1, startIdx: 0, endIdx: 4, accent: "a",
        pill: "2016–2019 • PARTENZA",
        title: "Due colossi, un solo traguardo: il club del Trilione.",
        html: `Apple e Microsoft partono alla pari nel 2016. I ricavi ricorrenti di <span class="hl-a">iPhone</span> e la svolta cloud <span class="hl-b">Azure</span> accendono la sfida del decennio.`,
        speech: "Novembre 2016. Apple e Microsoft partono alla pari verso il club del trilione."
      },
      {
        id: 2, startIdx: 5, endIdx: 10, accent: "a",
        pill: "2020–2022 • SVOLTA & SHOCK",
        title: "Boom pandemico e test di resistenza dei tassi Fed.",
        html: `Con i chip <span class="hl-a">Apple Silicon M1</span> Apple vola oltre <span class="hl-a">+317%</span>. Anche nel Bear Market del 2022 il vantaggio accumulato resta enorme.`,
        speech: "Nel 2020 Apple accelera con i chip M1. Nel 2022 i tassi Fed mettono alla prova i mercati, ma il vantaggio di lungo periodo regge."
      },
      {
        id: 3, startIdx: 11, endIdx: 14, accent: "b",
        pill: "2023–2025 • SORPASSO AI",
        title: "L'alleanza OpenAI lancia Microsoft al sorpasso!",
        html: `Copilot e i data center AI azzerano il divario nel 2024 e portano <span class="hl-b">Microsoft in testa (+765,9%)</span> nell'agosto 2025.`,
        speech: "Con l'intelligenza artificiale e Copilot, Microsoft aggancia Apple e piazza il clamoroso sorpasso nell'estate 2025."
      },
      {
        id: 4, startIdx: 15, endIdx: 16, accent: "a",
        pill: "2026 • GRAN FINALE",
        title: "Lo sprint leggendario: Apple sfonda +1.153%.",
        html: `Ribaltone finale: <span class="hl-a">Apple chiude a +1.153,8%</span> contro il <span class="hl-b">+714,7%</span> di Microsoft. Uno spread netto di <span class="hl-gold">+439,2 punti</span>!`,
        speech: "Nel 2026 arriva lo sprint leggendario di Apple, che chiude a più millecentocinquantatré per cento."
      }
    ],
    provocation: {
      line1: `Guardare chi ha vinto negli ultimi 10 anni è <span class="text-white underline decoration-sky-400/70 decoration-4 underline-offset-4">facile</span>.`,
      line2: `Ma quanti <span class="hl-a">“nuovi Apple”</span> o <span class="hl-b">“nuovi Microsoft”</span> ti stai perdendo <span class="inline-block px-2.5 py-0.5 rounded-lg bg-amber-400/15 border border-amber-300/45 text-amber-300">PROPRIO OGGI</span> perché investi ancora a intuito?`,
      speech: "Guardare chi ha vinto negli ultimi 10 anni è facile. Ma quanti nuovi Apple o nuovi Microsoft ti stai perdendo proprio oggi perché investi ancora a intuito?"
    },
    cta: {
      badge: "Smetti di indovinare. Inizia a vedere i dati.",
      subtitle: "Scarica l'app gratuita e porta l'analisi istituzionale nel palmo della tua mano:",
      features: [
        { title: "Confronti storici & AI Forecast", desc: "Compara qualsiasi titolo e visualizza scenari predittivi in 1 click." },
        { title: "Alert istantanei in tempo reale", desc: "Notifiche immediate su sorpassi, trimestrali e breakout chiave." },
        { title: "Oltre 10.000 azioni ed ETF", desc: "Bilanci, multipli, dividendi e rating analisti sempre aggiornati." },
        { title: "Simulatore di Portafoglio", desc: "Backtesta strategie PAC e allocazioni prima di investire €1." }
      ],
      speech: "Smetti di indovinare, inizia a vedere i dati. Scarica gratis Nexus Invest su App Store e Google Play."
    }
  }

  /* =====================================================================================================
     VIDEO ENGINE (VIDEO_CONFIG v2)
     ===================================================================================================== */
  var FD = '"SF Pro Display", "Helvetica Neue", "Segoe UI", Roboto, system-ui, -apple-system, sans-serif'
  var FM = 'ui-monospace, "SF Mono", Menlo, Consolas, "Roboto Mono", monospace'
  var BG = '#050811', WPS2 = 2.7, FREEZE = 1.6
  var FORMATS = { '9:16': { W: 1080, H: 1920, u: 2.1 }, '16:9': { W: 1920, H: 1080, u: 1.4 }, '1:1': { W: 1080, H: 1080, u: 1.6 } }
  var MODES = ['race', 'growth', 'ranking', 'explainer', 'list', 'stat', 'news']
  var DATA = { race: 1, growth: 1 }
  var MODE_NAME = { race: 'Gara A contro B', growth: 'Crescita nel tempo', ranking: 'Classifica', explainer: 'Spiegazione a scene', list: 'Lista di passi', stat: 'Numeri chiave', news: 'Notizia' }
  var MODE_TAG = { race: 'DATA STORY', growth: 'DATA STORY', ranking: 'CLASSIFICA', explainer: 'SPIEGONE', list: 'CHECKLIST', stat: 'I NUMERI', news: 'ULTIM’ORA' }
  var COUNTER = { race: 'FASE', growth: 'FASE', ranking: 'PARTE', explainer: 'PARTE', list: 'PASSO', stat: 'DATO', news: 'FATTO' }
  var DISCLAIMER = 'Esempio ipotetico a scopo illustrativo. Non è consulenza finanziaria.'
  var FEATURES_YV = [
    { title: 'Tutto in un posto', desc: 'Azioni, ETF, crypto e liquidità da ogni broker.' },
    { title: 'Fisco italiano già fatto', desc: 'Zainetto fiscale con le scadenze delle minusvalenze.' },
    { title: 'Prospetto per il 730', desc: 'I numeri pronti per la dichiarazione.' },
    { title: 'Previdenza e TFR', desc: 'Fondi pensione e TFR nello stesso quadro.' }]
  var FEATURES_GEN = [
    { title: 'Semplice', desc: 'Tutto chiaro in pochi tocchi.' },
    { title: 'Sempre aggiornato', desc: 'I dati che ti servono, quando servono.' },
    { title: 'Su misura', desc: 'Pensato per come lavori tu.' },
    { title: 'Inizia oggi', desc: 'Pochi minuti per partire.' }]

  /* ---------- small helpers ---------- */
  function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {} }
  function arr(v) { return Array.isArray(v) ? v : [] }
  function cut(s, max) {
    if (s.length <= max) return s
    var k = s.lastIndexOf(' ', max - 1)
    return s.slice(0, k > max * 0.6 ? k : max - 1).replace(/[\s,.;:–-]+$/, '') + '…'
  }
  /** Any value to a clean one-line string of at most max characters ('' for objects, null…). */
  function str(v, max) {
    var s = typeof v === 'string' ? v : typeof v === 'number' && isFinite(v) ? String(v) : ''
    s = s.replace(/\s+/g, ' ').trim()
    return max ? cut(s, max) : s
  }
  function raw(v, max) { return (typeof v === 'string' ? v : typeof v === 'number' && isFinite(v) ? String(v) : '').replace(/[\r\n]/g, '').slice(0, max) }
  /** Number from a number or an Italian/English numeric string ("1.153,8", "12.5"); d when there is none. */
  function num(v, d) {
    if (typeof v === 'number') return isFinite(v) ? v : d
    var s = String(v == null ? '' : v).replace(/[^\d,.-]/g, '')
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.')
    var n = parseFloat(s)
    return isFinite(n) ? n : d
  }
  function clampN(v, lo, hi) { return Math.max(lo, Math.min(hi, v)) }
  function words(s) { s = String(s || '').trim(); return s ? s.split(/\s+/).length : 0 }
  function hexOr(v, d) { return toHex(hex(v) || hex(d)) }
  function bright(col) { return lum(col) < 0.3 ? mix(col, '#ffffff', 0.45) : col } // a dark brand colour would vanish on #050811
  function esc(s) { return String(s).replace(/[&<>"]/g, function (ch) { return '&#' + ch.charCodeAt(0) + ';' }) }
  var ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
  function decode(s) {
    return String(s).replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, function (m, e) {
      e = e.toLowerCase()
      if (e.charAt(0) === '#') { var n = e.charAt(1) === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '' }
      return ENT[e] != null ? ENT[e] : m
    })
  }

  /* ---------- rich text: the hl-a / hl-b / hl-gold spans of the config, as coloured words ---------- */
  function tokOf(st, t, gap) { return { t: t, col: st.col || '', chip: st.chip ? 1 : 0, und: st.und ? 1 : 0, bold: st.bold ? 1 : 0, gap: !!gap } }
  /** html → words {t, col ('' | a | b | gold | w), chip, und, bold, gap (space before)}. Every other tag is dropped. */
  function rich(html) {
    var out = [], stack = [{}], re = /<\s*(\/?)\s*([a-z0-9]+)([^>]*)>|([^<]+)/gi, m, gap = true, src = String(html == null ? '' : html)
    while ((m = re.exec(src))) {
      var top = stack[stack.length - 1]
      if (m[4] != null) {
        var txt = decode(m[4])
        if (top.chip) { // a chip ("OGGI" in a box) never breaks
          var one = txt.replace(/\s+/g, ' ').trim()
          if (one) { out.push(tokOf(top, one, gap || /^\s/.test(txt))); gap = /\s$/.test(txt) }
          continue
        }
        txt.split(/(\s+)/).forEach(function (p) {
          if (!p) return
          if (/^\s+$/.test(p)) { gap = true; return }
          out.push(tokOf(top, p, gap)); gap = false
        })
        continue
      }
      var tag = m[2].toLowerCase()
      if (tag === 'br') { out.push({ t: '', br: 1 }); gap = true; continue }
      if (tag !== 'span' && tag !== 'b' && tag !== 'strong') continue
      if (m[1]) { if (stack.length > 1) stack.pop(); continue }
      if (/\/\s*$/.test(m[3])) continue
      var cls = (m[3].match(/class\s*=\s*["']([^"']*)["']/i) || [])[1] || ''
      var st = { col: top.col, chip: top.chip, und: top.und, bold: top.bold || tag !== 'span' }
      if (/\bhl-a\b/.test(cls)) { st.col = 'a'; st.bold = 1 } else if (/\bhl-b\b/.test(cls)) { st.col = 'b'; st.bold = 1 } else if (/\bhl-gold\b/.test(cls)) { st.col = 'gold'; st.bold = 1 } else if (/text-white/.test(cls)) st.col = 'w'
      if (/inline-block|amber|\bchip\b/.test(cls)) { st.chip = 1; st.col = 'gold'; st.bold = 1 }
      if (/underline/.test(cls)) st.und = 1
      stack.push(st)
    }
    return out
  }
  function plain(html) { return rich(html).map(function (w, i) { return (i && w.gap ? ' ' : '') + w.t }).join('').replace(/\s+/g, ' ').trim() }
  // the brand is written Yourv€$t but must be spoken "Yourvest" (every voice reads the plan's speech: app, site, HTML)
  function say(s) { return String(s).replace(/your\s*v[€e]\s*[$s]\s*t/gi, 'Yourvest') }
  /** Shortens rich text to about max visible characters, keeping its highlights. */
  function cutRich(html, max) {
    var s = String(html == null ? '' : html), ws = rich(s), n = 0, keep = []
    if (ws.reduce(function (a, w) { return a + w.t.length + 1 }, 0) <= max + 3) return s // +3: room for the … so a second pass changes nothing
    for (var i = 0; i < ws.length; i++) { n += ws[i].t.length + 1; if (n > max + 1) break; keep.push(ws[i]) }
    return keep.map(function (w, j) {
      var cls = w.chip ? 'chip' : w.col === 'w' ? 'text-white' : w.col ? 'hl-' + w.col : '', x = esc(w.t)
      return (j && w.gap ? ' ' : '') + (cls ? '<span class="' + cls + '">' + x + '</span>' : x)
    }).join('').replace(/[\s,.;:]+$/, '') + '…'
  }
  /** Text for the voice: no tags, no symbols. */
  function spoken(v, max) {
    var s = plain(typeof v === 'string' ? v : '').replace(/(\d)\s?%/g, '$1 per cento').replace(/€\s?/g, ' euro ').replace(/[#*_~^|<>]/g, ' ')
    return str(s, max)
  }
  function toks(text) { return String(text || '').split(/\s+/).filter(Boolean).map(function (t) { return { t: t, col: '', gap: true } }) }

  /* ---------- validate: any AI JSON → a config that can always be drawn ---------- */
  function slugOf(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'video' }
  function validate(input) {
    var c0 = input
    if (typeof c0 === 'string') { try { c0 = JSON.parse(c0) } catch (e) { c0 = {} } }
    c0 = obj(c0)
    var format = Object.hasOwn(FORMATS, c0.format) ? c0.format : '9:16'
    var data0 = arr(c0.data).filter(function (d) { return d && typeof d === 'object' }).slice(0, 40)
    var items0 = arr(c0.items).filter(function (d) { return d && typeof d === 'object' }).slice(0, 8)
    var hasB = data0.some(function (d) { return isFinite(num(d.b, NaN)) })
    var mode = MODES.indexOf(c0.mode) >= 0 ? c0.mode : data0.length >= 2 ? (hasB ? 'race' : 'growth') : items0.length >= 2 ? 'ranking' : 'explainer'
    if (mode === 'race' && !hasB) mode = 'growth'
    if (DATA[mode] && data0.length < 2) mode = 'explainer'
    if (mode === 'ranking' && items0.length < 2) mode = 'explainer'

    var b0 = obj(c0.brand), name = str(b0.name, 28) || 'Yourv€$t'
    var s0 = obj(c0.series), sa = obj(s0.a), sb = obj(s0.b), pal0 = obj(c0.palette)
    var colA = bright(hexOr(sa.color, hexOr(pal0.a, '#38BDF8'))), colB = bright(hexOr(sb.color, hexOr(pal0.b, '#10B981'))), gold = bright(hexOr(pal0.gold, '#FBBF24'))
    if (colA === colB) colB = colA === '#10b981' ? '#38bdf8' : '#10b981'
    var palette = { a: colA, b: colB, gold: gold }

    var i0 = obj(c0.intro)
    var intro = {
      tag: str(i0.tag, 34).toUpperCase() || name.toUpperCase() + ' • ' + MODE_TAG[mode],
      title: str(i0.title, 48) || str(c0.headerSubtitle, 48) || name,
      subtitle: str(i0.subtitle, 44), description: str(i0.description, 170),
      playLabel: str(i0.playLabel, 22).toUpperCase() || 'GUARDA ORA', speech: spoken(i0.speech, 220),
    }
    if (ICONS[i0.icon]) intro.icon = i0.icon // the cover's subject, when the title alone would not suggest it

    var out = { version: 2, format: format, mode: mode, sector: str(c0.sector, 36).toUpperCase(), brand: { name: name, qrSeed: str(b0.qrSeed, 60) || slugOf(name), bonusText: str(b0.bonusText, 70) } }
    var source = obj(c0.source)
    if (Number.isSafeInteger(source.pageId) && source.pageId > 0 && str(source.title)) {
      out.source = { pageId: source.pageId, title: str(source.title, 150) }
    }
    if (Number.isFinite(c0.targetSeconds)) out.targetSeconds = clampN(c0.targetSeconds, 20, 45)
    if (c0.editorial === true) out.editorial = true
    out.headerSubtitle = str(c0.headerSubtitle, 90)
    out.chartWatermark = str(c0.chartWatermark, 48).toUpperCase()
    out.palette = palette
    out.intro = intro

    var n = 0
    if (DATA[mode] || mode === 'ranking') {
      var u0 = obj(c0.unit)
      out.unit = {
        prefix: raw(u0.prefix, 4), negativePrefix: u0.negativePrefix == null ? '-' : raw(u0.negativePrefix, 5), suffix: raw(u0.suffix, 6),
        spreadSuffix: u0.spreadSuffix == null ? raw(u0.suffix, 6) : raw(u0.spreadSuffix, 6),
        decimals: clampN(Math.round(num(u0.decimals, 1)), 0, 3), higherIsBetter: u0.higherIsBetter !== false, baselineValue: num(u0.baselineValue, 0),
      }
    }
    if (DATA[mode]) {
      var ser = function (s, d, col) {
        var nm = str(s.name, 22) || 'Serie ' + d
        return { name: nm, ticker: str(s.ticker, 8).toUpperCase() || nm.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || d, color: col, subLabel: str(s.subLabel, 40) }
      }
      out.series = mode === 'race' ? { a: ser(sa, 'A', colA), b: ser(sb, 'B', colB) } : { a: ser(sa, 'A', colA) }
      var pa = 0, pb = 0 // a missing value repeats the previous one
      out.data = data0.map(function (d, i) {
        var a = num(d.a, pa), b = num(d.b, pb), label = str(d.label, 10) || String(i + 1)
        pa = a; pb = b
        var p = { label: label, fullDate: str(d.fullDate, 28) || label, a: a }
        if (mode === 'race') p.b = b
        return p
      })
      n = out.data.length
      out.milestones = arr(c0.milestones).slice(0, 8).map(function (m) {
        m = obj(m)
        var tg = m.target === 'b' && mode === 'race' ? 'b' : 'a'
        return { idx: clampN(Math.round(num(m.idx, 0)), 0, n - 1), label: str(m.label, 24), target: tg, dir: m.dir === 'bottom' ? 'bottom' : 'top', color: bright(hexOr(m.color, tg === 'b' ? colB : colA)) }
      }).filter(function (m) { return m.label })
    }
    if (mode === 'ranking') out.items = items0.map(function (it, i) { return { name: str(it.name, 24) || 'Voce ' + (i + 1), value: num(it.value, 0), color: it.color ? bright(hexOr(it.color, colA)) : '' } })

    /* chapters */
    var prev = null
    var chapters = arr(c0.chapters).filter(function (ch) { return ch && typeof ch === 'object' }).slice(0, 8).map(function (ch, i) {
      var html = cutRich(ch.html != null ? String(ch.html) : esc(str(ch.text) || str(ch.caption)), 210)
      var title = str(ch.title, 70), q = str(ch.q, 90)
      var o = {
        id: i + 1, pill: str(ch.pill, 30).toUpperCase(), title: title, html: html,
        speech: spoken(ch.speech, 340) || spoken((q ? q + ' ' : '') + (title ? title + ' ' : '') + plain(html), 340),
        accent: ch.accent === 'a' || ch.accent === 'b' || ch.accent === 'gold' ? ch.accent : i % 2 ? 'b' : 'a',
      }
      if (q) o.q = q
      var big = str(ch.big, 14), caption = str(ch.caption, 80), answer = title + ' ' + plain(html)
      if (!big && mode === 'explainer') { big = numberIn(answer); if (!big && (big = quantityIn(title))) o._qty = 1 } // the answer's figure, big, beside its scene
      if (big) o.big = big
      if (caption) o.caption = caption
      // the "?" scene only opens the video: a later chapter answers, so its scene comes from the answer
      if (mode === 'explainer') {
        // icons, a layout, or a catalogue scene "dominio.layout" all mean the icon scene; the post-pass fills the rest
        var ic = iconList(ch.icons), sc = String(ch.scene || ''), dot = sc.split('.')
        var lay = LAYOUTS[ch.layout] ? ch.layout : LAYOUTS[dot[1]] ? dot[1] : LAYOUTS[sc] ? sc : ''
        o.scene = ic.length || lay ? 'icone' : META[ch.scene] && !(i && ch.scene === 'domanda') ? ch.scene : guess(answer, i ? '' : 'hook', prev); prev = o.scene
        if (o.scene === 'icone') { o._ic = ic; o._lay = lay; o._dom = DOMAINS[dot[0]] ? dot[0] : ''; o._sty = STYLES[dot[2]] ? dot[2] : STYLES[ch.style] ? ch.style : '' }
      }
      if (DATA[mode]) { o.startIdx = Math.round(num(ch.startIdx, NaN)); o.endIdx = Math.round(num(ch.endIdx, NaN)) }
      return o
    })
    if (!chapters.length) { // the AI forgot them: build neutral ones so the body still plays
      if (DATA[mode]) {
        var k = Math.min(3, n - 1)
        for (var j = 0; j < k; j++) chapters.push({ id: j + 1, pill: '', title: '', html: '', speech: '', accent: j % 2 ? 'b' : 'a', startIdx: Math.round(j * (n - 1) / k), endIdx: NaN })
      } else if (mode === 'ranking') {
        out.items.forEach(function (it, j) { chapters.push({ id: j + 1, pill: '', title: it.name, html: '', speech: it.name, accent: j % 2 ? 'b' : 'a' }) })
      } else chapters.push({ id: 1, pill: '', title: intro.title, html: esc(intro.description), speech: spoken(intro.description), accent: 'a', scene: mode === 'explainer' ? guess(intro.title + ' ' + intro.description, 'hook') : undefined })
    }
    if (DATA[mode]) { // contiguous ranges from 0 to n-1, in order, never out of bounds
      chapters.sort(function (x, y) { return (isFinite(x.startIdx) ? x.startIdx : 0) - (isFinite(y.startIdx) ? y.startIdx : 0) })
      var start = 0, keep = []
      for (var q = 0; q < chapters.length && start <= n - 1; q++) {
        var ch = chapters[q], last = q === chapters.length - 1
        ch.startIdx = start
        ch.endIdx = last ? n - 1 : clampN(isFinite(ch.endIdx) ? ch.endIdx : start, start, n - 1)
        keep.push(ch); start = ch.endIdx + 1
      }
      keep[keep.length - 1].endIdx = n - 1
      chapters = keep
    }
    chapters.forEach(function (ch, i) {
      ch.id = i + 1
      if (!ch.pill) ch.pill = DATA[mode] ? (out.data[ch.startIdx].label + (ch.endIdx > ch.startIdx ? '–' + out.data[ch.endIdx].label : '')).toUpperCase() : COUNTER[mode] + ' ' + (i + 1)
      if (!ch.title && !plain(ch.html) && DATA[mode]) ch.title = out.data[ch.startIdx].fullDate + ' → ' + out.data[ch.endIdx].fullDate
      if (ch.scene === undefined) delete ch.scene
    })
    if (mode === 'explainer') { // not about money: coins, ETFs and stock charts would mislead, so the topic's own icons
      var lineOf = function (ch) { return ch.title + ' ' + plain(ch.html) + ' ' + (ch.q || '') + ' ' + (ch.speech || '') } // title first: its words pick the icons
      var talk = chapters.filter(function (ch) { return moneyTalk(lineOf(ch)) }).length
      var noMoney = talk < Math.max(1, Math.ceil(chapters.length / 3)) && !moneyTalk(intro.title)
      var dom = domainOf(intro.title + ' ' + chapters.map(lineOf).join(' ')), prevL = '', seen = {}
      // one style for the whole video: the first one asked for, else one picked from the title (same title, same look)
      var asked = chapters.filter(function (ch) { return ch._sty })[0], styles = Object.keys(STYLES)
      var vStyle = asked ? asked._sty : styles[String(intro.title).split('').reduce(function (s, x) { return s + x.charCodeAt(0) }, 0) % styles.length]
      chapters.forEach(function (ch, i) {
        var line = lineOf(ch), sty = ch._sty || vStyle
        delete ch._sty; delete ch.style
        var qty = ch._qty; delete ch._qty
        if (noMoney && !(NEUTRAL[ch.scene] && !(i && ch.scene === 'domanda'))) ch.scene = 'icone'
        var guessed = !(ch._ic && ch._ic.length), ic = !guessed ? ch._ic : ch.scene === 'icone' ? iconsFor(line, 3) : [], L = ch._lay, d = ch._dom || dom
        delete ch._ic; delete ch._lay; delete ch._dom; delete ch.icons; delete ch.layout
        if (ch.scene !== 'icone') { if (qty) delete ch.big; prevL = ''; return }
        L = L || layoutFor(line, ic.length || 1, prevL, i, /\d/.test(ch.big || ''))
        if (guessed && LAYOUTS[L][2] === 2 && ic.length > 2) ic = sidesOf(ic, line)
        ic = fitIcons(ic, L, d, seen)
        if (guessed && ch.big) ic.forEach(function (x) { if (x.label && ch.big.toLowerCase().indexOf(x.label.toLowerCase()) >= 0) x.label = '' }) // "24 ore" already says it
        ic.forEach(function (x) { seen[x.id] = 1 })
        ch.icons = ic // icons then layout: validate(validate(x)) keeps the same key order
        ch.layout = prevL = L
        ch.style = sty
      })
    }
    out.chapters = chapters

    var p0 = obj(c0.provocation), l1 = cutRich(p0.line1 || '', 130), l2 = cutRich(p0.line2 || '', 170)
    if (!plain(l1) && !plain(l2)) { l1 = 'Adesso lo sai.'; l2 = 'La differenza la fa <span class="hl-gold">quello che fai oggi</span>.' }
    out.provocation = { line1: l1, line2: l2, speech: spoken(p0.speech, 340) || spoken(plain(l1) + ' ' + plain(l2), 340) }
    if (p0.recap === true && chapters.length > 1) out.provocation.recap = true

    var t0 = obj(c0.cta), defs = /yourv[e€][s$]t/i.test(name) ? FEATURES_YV : FEATURES_GEN
    var feats = arr(t0.features).map(obj).map(function (f) { return { title: str(f.title, 34), desc: str(f.desc, 72) } }).filter(function (f) { return f.title }).slice(0, 4)
    if (!t0.compact) while (feats.length < 4) feats.push(defs[feats.length])
    out.cta = {
      badge: str(t0.badge, 60) || 'Tutto più chiaro, in un posto solo.', subtitle: str(t0.subtitle, 110), features: feats,
      button: str(t0.button, 28) || 'Link in bio', speech: spoken(t0.speech, 260) || spoken('Scopri ' + name.replace(/€/g, 'e').replace(/\$/g, 's') + '. Link in bio.'),
    }
    if (t0.compact) out.cta.compact = true
    var tm = obj(c0.timing), tot = num(tm.totalDurationSec, 0)
    out.timing = { bodyEndP: clampN(num(tm.bodyEndP, num(tm.chartEndP, 0.72)), 0.3, 0.95), freezeEndP: clampN(num(tm.freezeEndP, 0.76), 0.3, 0.97), provEndP: clampN(num(tm.provEndP, 0.87), 0.3, 0.99) }
    if (tot > 0) out.timing.totalDurationSec = clampN(tot, 10, 180)
    if (isFinite(num(c0.speed, NaN))) out.speed = clampN(num(c0.speed, 1), 1, 2) // default playback speed for plan()
    // the finance disclaimer is Yourv€$t's default, and only when the video talks about money
    out.disclaimer = c0.disclaimer === false ? false : str(c0.disclaimer, 120) || (/yourv[e€][s$]t/i.test(name) && (DATA[mode] || moneyTalk([intro.title, out.headerSubtitle].concat(chapters.map(function (ch) { return [ch.title, plain(ch.html), ch.speech, ch.big].join(' ') })).join(' ').replace(/€/g, ' risparmio '))) ? DISCLAIMER : false)
    return out
  }

  /* ---------- plan: when every act and chapter starts ---------- */
  function shotOf(ch, brandName) { // the reel player's "shot" for a scene: which labels and figures it shows
    var text = (ch.title + ' ' + plain(ch.html) + ' ' + ch.speech), low = text.toLowerCase(), title = '', alt = ''
    if (ch.scene === 'confronto') {
      if (low.indexOf('distribuzion') >= 0 && low.indexOf('accumul') >= 0) { title = 'Distribuzione'; alt = 'Accumulo' } else {
        var parts = (ch.big || ch.title).split(/\s+(?:vs\.?|contro|o)\s+/i)
        var sides = rich(ch.html).reduce(function (o, k) { if (k.col === 'a' || k.col === 'b') o[k.col] = (o[k.col] ? o[k.col] + ' ' : '') + k.t; return o }, {})
        // a side too long for its card is replaced by the two highlighted names
        if (parts.some(function (p) { return p.length > 15 }) && sides.a && sides.b && sides.a.length < 15 && sides.b.length < 15) parts = [sides.a, sides.b]
        var side = function (p) { p = cut(p.replace(/[.!?]+$/, ''), 14); return p.charAt(0).toUpperCase() + p.slice(1) }
        title = side(parts[0] || 'A'); alt = side(parts[1] || 'B')
      }
    }
    if (ch.scene === 'cta') { title = 'Prova ' + brandName; alt = 'Link in bio' }
    var dm = low.match(/\b([1-9]|[12]\d|3[01])\s+(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)/)
    var ym = low.match(/\b(\d{1,2})\s+anni\b/)
    return { title: title, alt: alt, number: /\d/.test(ch.big || '') ? ch.big : numberIn(text), day: dm ? +dm[1] : 0, due: !!dm || /scad|entro il |termine/.test(low), years: ym && +ym[1] >= 1 && +ym[1] <= 60 ? +ym[1] : 0,
      icons: ch.icons || [], layout: ch.layout || '', style: ch.style || '', link: /(\bvs\b|\bcontro\b|invece|mentre|oppure|differenz|confront)/.test(low) ? 'vs' : 'flow' }
  }
  /** opts.durations (optional, final seconds, e.g. the real voice measured at opts.speed): {intro, chapters: [], provocation, cta}; without them time comes from word count.
      opts.speed (1–2, default config.speed or 1) divides every estimated duration and the animation pacing: 2 = half as long. */
  function plan(config, opts) {
    var cfg = validate(config), f = FORMATS[cfg.format], o = obj(opts), d = obj(o.durations), dc = arr(d.chapters)
    var sp = clampN(num(o.speed, cfg.speed || 1), 1, 2)
    var given = function (v) { v = num(v, 0); return v > 0 && v < 600 ? v : 0 }
    var est = function (text, min, extra) { return Math.max(min, words(text) / WPS2 + extra) / sp }
    var segs = [], t = 0
    var add = function (kind, dur, i, text) { var s = { kind: kind, i: i, start: t, dur: dur, end: t + dur, speech: say(text || '') }; segs.push(s); t += dur; return s }
    add('intro', given(d.intro) || est(cfg.intro.speech, 3.2, 0.6), 0, cfg.intro.speech)
    cfg.chapters.forEach(function (ch, i) {
      var min = DATA[cfg.mode] ? Math.max(2.6, 0.5 * (ch.endIdx - ch.startIdx + 1)) : cfg.mode === 'stat' ? 2.8 : 2.4
      var s = add('chapter', given(dc[i]) || est(ch.speech, min, 0.5), i, ch.speech)
      // the question is said first: its share of the words is how long the answer waits
      s.qd = ch.q ? clampN(s.dur * words(ch.q) / Math.max(words(ch.speech), words(ch.q) + 1), Math.min(0.6 / sp, s.dur * 0.3), s.dur * 0.45) : 0
    })
    add('freeze', (cfg.editorial ? 0.6 : FREEZE) / sp, 0)
    add('provocation', given(d.provocation) || est(cfg.provocation.speech, 3.6, 0.9), 0, cfg.provocation.speech)
    add('cta', given(d.cta) || est(cfg.cta.speech, cfg.editorial ? 3.2 : 4.6, cfg.editorial ? 0.95 : 2.2), 0, cfg.cta.speech)
    // Pad the reading time while retaining the entire measured or estimated narration.
    if (cfg.targetSeconds && t < cfg.targetSeconds / sp) {
      var extra = (cfg.targetSeconds / sp - t) / cfg.chapters.length
      t = 0
      segs.forEach(function (s) {
        if (s.kind === 'chapter') s.dur += extra
        s.start = t
        s.end = t += s.dur
      })
    }
    var ch = segs.filter(function (s) { return s.kind === 'chapter' })
    var pl = {
      cfg: cfg, format: cfg.format, mode: cfg.mode, W: f.W, H: f.H, u: f.u, total: t, speed: sp, segs: segs, chSegs: ch,
      bodyStart: ch[0].start, bodyEnd: ch[ch.length - 1].end,
      speech: segs.filter(function (s) { return s.speech }).map(function (s) { return { at: s.start, end: s.end, kind: s.kind, i: s.i, text: s.speech } }),
      P: palette({ background: '#0B1224', highlight: cfg.palette.b, accent: cfg.palette.a }),
      shots: cfg.chapters.map(function (c1) { return c1.scene ? shotOf(c1, cfg.brand.name) : null }),
    }
    if (cfg.mode === 'ranking') { // bar k appears with chapter k, or evenly over the body when chapters are fewer
      var nIt = cfg.items.length
      pl.reveal = cfg.items.map(function (it, k) { return ch.length >= nIt ? ch[k].start + ch[k].qd : pl.bodyStart + k * (pl.bodyEnd - pl.bodyStart) / nIt })
    }
    pl.L = layout(cfg)
    return pl
  }
  function locate(pl, t) {
    var s = pl.segs[pl.segs.length - 1]
    for (var k = 0; k < pl.segs.length; k++) if (t < pl.segs[k].end) { s = pl.segs[k]; break }
    return { seg: s, lt: clampN(t - s.start, 0, s.dur) }
  }
  function chapterAt(pl, bt) {
    var cs = pl.chSegs
    // lt, dur, qd: real seconds; a = lt × speed, the animation clock (every fixed animation timing is written for 1×)
    if (bt < pl.bodyStart) return { i: 0, lt: 0, a: 0, dur: cs[0].dur, qd: 0, p: 0, pre: true }
    for (var i = cs.length - 1; i >= 0; i--) if (bt >= cs[i].start) { var lt = Math.min(bt - cs[i].start, cs[i].dur); return { i: i, lt: lt, a: lt * pl.speed, dur: cs[i].dur, qd: cs[i].qd, p: lt / cs[i].dur } }
  }
  /** Position along the data (0 … n-1) at body time bt: each chapter runs from its startIdx to the next one's. */
  function fidx(pl, bt) {
    var cfg = pl.cfg, n = cfg.data.length, st = chapterAt(pl, bt), chs = cfg.chapters
    if (st.pre) return 0
    var last = st.i === chs.length - 1, to = last ? n - 1 : chs[st.i + 1].startIdx
    var p = last ? clamp01(st.lt / Math.max(0.1, st.dur - 0.4)) : st.p
    return lerp(chs[st.i].startIdx, to, p)
  }
  function interp(cfg, fi) {
    var d = cfg.data, m = d.length - 1
    fi = clampN(fi, 0, m)
    var i0 = Math.floor(fi), i1 = Math.min(m, i0 + 1), f = fi - i0, p0 = d[i0], p1 = d[i1], nr = f < 0.5 ? p0 : p1
    return { fi: fi, i0: i0, a: p0.a + (p1.a - p0.a) * f, b: p0.b == null ? 0 : p0.b + (p1.b - p0.b) * f, label: nr.label, fullDate: nr.fullDate }
  }
  function leader(cfg, a, b) {
    var diff = cfg.unit.higherIsBetter ? a - b : b - a
    if (Math.abs(diff) < 0.01) return { who: 'tie', gap: 0 }
    return { who: diff > 0 ? 'a' : 'b', gap: Math.abs(a - b) }
  }
  /** Italian number, always grouped: 1.153,8 (by hand: Intl groups 4-digit numbers differently per engine). */
  function nf(v, dec) { var p = Math.abs(v).toFixed(dec).split('.'); return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (p[1] ? ',' + p[1] : '') }
  function fmtV(un, v) { return (v < -1e-4 ? un.negativePrefix : un.prefix) + nf(v, un.decimals) + un.suffix }
  function fmtS(un, g) { return nf(g, un.decimals) + un.spreadSuffix }

  /* ---------- layout per format (logical px; u = scale of the template's CSS px) ---------- */
  function layout(cfg) {
    var f = FORMATS[cfg.format], W = f.W, H = f.H, u = f.u, wide = cfg.format === '16:9', tall = cfg.format === '9:16'
    var pad = (wide ? 40 : tall ? 28 : 22) * u
    var top = tall ? 96 : 18 * u, bottom = tall ? H - 250 : H - 12 * u // reels: keep clear of the app's buttons and caption at the bottom
    var header = { x: pad, y: top, w: W - 2 * pad, h: (wide ? 38 : 40) * u }
    var sub = !wide && cfg.headerSubtitle ? 18 * u : 0
    var bar = { x: pad, y: header.y + header.h + sub + 6 * u, w: W - 2 * pad, h: 3 * u }
    var disc = { x: pad, y: bottom - 10 * u, w: W - 2 * pad }
    var y0 = bar.y + bar.h + 10 * u, y1 = disc.y - 14 * u, gap = 10 * u
    var bannerH = (wide ? cfg.editorial ? 122 : 104 : tall ? 196 : 148) * u
    var banner = { x: pad, y: y1 - bannerH, w: W - 2 * pad, h: bannerH }
    var vis = { x: pad, y: y0, w: W - 2 * pad, h: banner.y - gap - y0 }
    var kpiH = DATA[cfg.mode] ? (wide ? 64 : tall ? 78 : 66) * u : 0
    return {
      W: W, H: H, u: u, pad: pad, wide: wide, tall: tall, header: header, sub: sub, bar: bar, disc: disc, y0: y0, y1: y1, banner: banner, vis: vis,
      kpi: { x: pad, y: y0, w: vis.w, h: kpiH }, chart: { x: pad, y: y0 + (kpiH ? kpiH + gap : 0), w: vis.w, h: vis.h - (kpiH ? kpiH + gap : 0) },
    }
  }

  /* ---------- text on canvas ---------- */
  function setF(w, s, fam) { c.font = w + ' ' + s.toFixed(1) + 'px ' + (fam || FD) }
  /** Wraps words in maxW, shrinking the size until they fit maxH. */
  function fit(tk, maxW, maxH, size, min, w, fam, lh) {
    lh = lh || 1.22; w = w || 700
    for (;;) {
      var lines = [], cur = null, widest = 0
      setF(w, size, fam); var sp = c.measureText(' ').width
      for (var i = 0; i < tk.length; i++) {
        var k = tk[i]
        if (k.br) { cur = null; continue }
        setF(k.bold ? 800 : w, size, fam)
        var kw = c.measureText(k.t).width + (k.chip ? size * 0.7 : 0)
        var g = cur && cur.items.length && k.gap ? sp : 0
        if (!cur || (cur.items.length && cur.w + g + kw > maxW)) {
          var moved = [], j = k.gap === false && cur ? cur.items.length - 1 : 0
          while (j > 0 && cur.items[j].k.gap === false) j--
          if (j > 0) { moved = cur.items.splice(j); var end = cur.items[j - 1]; cur.w = end.x + end.w } // a full stop goes to the next line with its word
          cur = { w: 0, items: [] }; lines.push(cur); g = 0
          moved.forEach(function (it) { it.x = cur.w; cur.w += it.w; cur.items.push(it) })
        }
        cur.items.push({ k: k, x: cur.w + g, w: kw }); cur.w += g + kw
        widest = Math.max(widest, cur.w)
      }
      if ((lines.length * size * lh <= maxH + 0.5 && widest <= maxW + 0.5) || size <= min) return { size: size, lines: lines, lh: lh, h: lines.length * size * lh, w: widest, wt: w, fam: fam }
      size = Math.max(min, size * 0.92)
    }
  }
  function colOf(pa, k, base) { return k === 'a' ? pa.a : k === 'b' ? pa.b : k === 'gold' ? pa.gold : k === 'w' ? '#ffffff' : base }
  /** Draws a fit() block with its top at y; align left/center/right around x. Returns its height. */
  function paint(F, x, y, align, base, pa) {
    c.textBaseline = 'middle'; c.textAlign = 'left'
    F.lines.forEach(function (ln, i) {
      var cy = y + (i + 0.5) * F.size * F.lh, x0 = align === 'center' ? x - ln.w / 2 : align === 'right' ? x - ln.w : x
      ln.items.forEach(function (it) {
        var k = it.k, col = colOf(pa, k.col, base), tx = x0 + it.x
        setF(k.bold ? 800 : F.wt, F.size, F.fam)
        if (k.chip) { var ph = F.size * 1.3; rr(tx, cy - ph / 2, it.w, ph, F.size * 0.3); fill(A(col, 0.15)); stroke(A(col, 0.45), Math.max(1, F.size * 0.05)); tx += F.size * 0.35 }
        c.save(); if (k.al != null) c.globalAlpha *= k.al
        c.fillStyle = col; c.fillText(k.t, tx, cy); c.restore()
        if (k.und) { c.fillStyle = A(pa.a, 0.7); c.fillRect(tx, cy + F.size * 0.55, it.w, Math.max(2, F.size * 0.09)) }
      })
    })
    return F.h
  }
  /** One line of text, cut with … to maxW. */
  function line(s, x, y, maxW, col, align) {
    s = String(s || '')
    if (c.measureText(s).width > maxW) { while (s.length > 1 && c.measureText(s + '…').width > maxW) s = s.slice(0, -1); s = s.replace(/\s+$/, '') + '…' }
    c.fillStyle = col; c.textAlign = align || 'left'; c.textBaseline = 'middle'; c.fillText(s, x, y)
    return c.measureText(s).width
  }
  /** One line shrunk (not cut) to maxW. */
  function shrinkLine(s, w, size, fam, x, y, maxW, col, align) {
    setF(w, size, fam); var tw = c.measureText(s).width
    if (tw > maxW) setF(w, size * maxW / tw, fam)
    c.fillStyle = col; c.textAlign = align || 'left'; c.textBaseline = 'middle'; c.fillText(s, x, y)
  }
  function kin(lt, delay, dist) { var a = easeOut(prog(lt, delay, delay + 0.45)); return { a: a, dy: (1 - a) * dist } }
  function withKin(k, fn) { if (k.a <= 0) return; c.save(); c.globalAlpha *= k.a; c.translate(0, k.dy); try { fn() } finally { c.restore() } }
  function box(R, r, fillS, strokeS, lw) { rr(R.x, R.y, R.w, R.h, r); fill(fillS); if (strokeS) stroke(strokeS, lw || 1) }
  function logoBox(x, y, s, pa) {
    rr(x, y, s, s, s * 0.28); fill(grad(pa.a, pa.b, x, y, s, s))
    if (!/yourv[e€][s$]t/i.test(BRAND.name)) { shrinkLine(BRAND.name.replace(/[^\p{L}\p{N}]/gu, '').charAt(0).toUpperCase(), 850, s * 0.66, FD, x + s / 2, y + s * 0.53, s, '#020617', 'center'); return }
    var k = s * 0.6 / 24
    c.save(); c.translate(x + s * 0.2, y + s * 0.2); c.scale(k, k)
    c.beginPath(); c.moveTo(3, 17); c.lineTo(9, 11); c.lineTo(13, 15); c.lineTo(21, 7); c.moveTo(16, 7); c.lineTo(21, 7); c.lineTo(21, 12)
    stroke('#020617', 2.8, 'round', 'round'); c.restore()
  }
  function pill(text, x, y, size, col, align) { // y = centre
    setF(800, size, FM)
    var w = c.measureText(text).width + size * 1.6, h = size * 2
    var x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x
    rr(x0, y - h / 2, w, h, size * 0.55); fill(A(col, 0.18)); stroke(A(col, 0.45), Math.max(1, size * 0.09))
    c.fillStyle = col; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(text, x0 + size * 0.8, y + 0.5)
    return w
  }

  /* ---------- background, header, timeline, disclaimer ---------- */
  function backdrop(pl, t) {
    var W = pl.W, H = pl.H, u = pl.u, pa = pl.cfg.palette, R = Math.max(W, H)
    c.fillStyle = BG; c.fillRect(0, 0, W, H)
    glow(W * (0.14 + 0.03 * sin(t * 0.3)), H * (0.14 + 0.02 * cos(t * 0.25)), R * 0.48, pa.a, 0.14)
    glow(W * (0.86 + 0.03 * cos(t * 0.27)), H * (0.86 + 0.02 * sin(t * 0.22)), R * 0.48, pa.b, 0.13)
    if (pl.cfg.editorial) return
    var g = 28 * u
    c.beginPath()
    for (var x = 0; x <= W; x += g) { c.moveTo(x, 0); c.lineTo(x, H) }
    for (var y = 0; y <= H; y += g) { c.moveTo(0, y); c.lineTo(W, y) }
    c.strokeStyle = 'rgba(148,163,184,0.045)'; c.lineWidth = 1; c.stroke()
  }
  function header(pl, t) {
    var L = pl.L, h = L.header, u = pl.u, cfg = pl.cfg, pa = cfg.palette, cy = h.y + h.h / 2, s = 28 * u
    logoBox(h.x, cy - s / 2, s, pa)
    var x = h.x + s + 9 * u, right = h.x + h.w
    setF(700, 15 * u, FD)
    x += line(cfg.brand.name, x, cy, h.w * 0.4, '#fff') + 12 * u
    if (!cfg.editorial) { // new reels carry their own label on the cover
      var tag = MODE_TAG[cfg.mode]
      setF(700, 10 * u, FM)
      var bw = c.measureText(tag).width + 27 * u, bh = 21 * u
      rr(x, cy - bh / 2, bw, bh, bh / 2); fill('#0f172a'); stroke('#334155', u)
      circ(x + 10 * u, cy, 3.2 * u); fill(A(pa.a, 0.55 + 0.45 * sin(t * 4)))
      c.fillStyle = '#e2e8f0'; c.textAlign = 'left'; c.fillText(tag, x + 17 * u, cy + 0.5)
      x += bw + 12 * u
    }
    var sw = 0
    if (cfg.sector) {
      setF(500, 11 * u, FM)
      sw = Math.min(c.measureText(cfg.sector).width + 20 * u, Math.max(0, right - x))
      if (sw > 60 * u) { rr(right - sw, cy - 13 * u, sw, 26 * u, 8 * u); fill('rgba(15,23,42,0.9)'); stroke('#1e293b', u); line(cfg.sector, right - sw + 10 * u, cy + 0.5, sw - 20 * u, '#94a3b8') } else sw = 0
    }
    if (cfg.headerSubtitle && !(cfg.editorial && t < pl.bodyStart)) { // the cover already shows the title
      setF(700, 13 * u, FD)
      if (L.wide) { if (right - sw - 16 * u - x > 80 * u) line(cfg.headerSubtitle, x, cy, right - sw - 16 * u - x, '#cbd5e1') } else line(cfg.headerSubtitle, h.x, h.y + h.h + L.sub / 2, h.w, '#cbd5e1')
    }
  }
  function timeline(pl, t) {
    var b = pl.L.bar, pa = pl.cfg.palette, u = pl.u, p = clamp01(t / pl.total)
    rr(b.x, b.y, b.w, b.h, b.h / 2); fill('rgba(30,41,59,0.95)')
    if (p > 0) { rr(b.x, b.y, b.w * p, b.h, b.h / 2); fill(grad(pa.a, pa.b, b.x, 0, b.w, 0)) }
    c.fillStyle = BG
    pl.chSegs.forEach(function (s, i) { if (i) c.fillRect(b.x + b.w * s.start / pl.total - u, b.y, 2 * u, b.h) })
    var fx = b.x + b.w * pl.bodyEnd / pl.total
    c.save(); c.shadowColor = pa.gold; c.shadowBlur = 8 * u; c.fillStyle = pa.gold; c.fillRect(fx - 1.5 * u, b.y - 1.5 * u, 3 * u, b.h + 3 * u); c.restore()
  }
  function disclaimer(pl) {
    var d = pl.L.disc, u = pl.u
    shrinkLine(pl.cfg.disclaimer, 500, (pl.L.tall ? 11.5 : 10.5) * u, FD, pl.W / 2, d.y, d.w, 'rgba(148,163,184,0.85)', 'center')
  }

  /* ---------- live commentary (broadcast lower-third) ---------- */
  function banner(pl, R, bt) {
    if (pl.cfg.editorial) { editorialBanner(pl, R, bt); return }
    var cfg = pl.cfg, u = pl.u, pa = cfg.palette, st = chapterAt(pl, bt), ch = cfg.chapters[st.i]
    var acc = colOf(pa, ch.accent, pa.a)
    if (cfg.mode === 'race') { var ip = interp(cfg, fidx(pl, bt)), ld = leader(cfg, ip.a, ip.b); acc = ld.who === 'b' ? pa.b : pa.a }
    c.save(); c.shadowColor = A(acc, 0.32); c.shadowBlur = 30 * u; c.shadowOffsetY = 8 * u
    box(R, 16 * u, grad('rgba(11,18,36,0.97)', 'rgba(8,13,27,0.97)', R.x, R.y, R.w, R.h)); c.restore()
    rr(R.x, R.y, R.w, R.h, 16 * u); stroke(A(acc, 0.5), 1.5 * u)
    c.save(); rr(R.x, R.y, R.w, R.h, 16 * u); c.clip()
    c.fillStyle = 'rgba(30,41,59,0.9)'; c.fillRect(R.x, R.y, R.w, 3 * u)
    c.fillStyle = acc; c.fillRect(R.x, R.y, R.w * (st.pre ? 0 : st.p), 3 * u)
    var pc = colOf(pa, ch.accent, pa.a), counter = COUNTER[cfg.mode] + ' ' + (st.i + 1) + ' DI ' + cfg.chapters.length
    var pd = 16 * u, qa = st.pre ? 0 : st.qd * pl.speed, k = kin(st.a, qa, 14 * u), tx, tw, ty, th
    if (pl.L.wide) {
      var colW = 190 * u
      pill(ch.pill, R.x + pd, R.y + R.h / 2 - 13 * u, 11 * u, pc)
      setF(600, 11 * u, FM); line(counter, R.x + pd, R.y + R.h / 2 + 17 * u, colW - pd, '#94a3b8')
      c.fillStyle = 'rgba(51,65,85,0.7)'; c.fillRect(R.x + colW, R.y + 18 * u, u, R.h - 36 * u)
      tx = R.x + colW + 20 * u; tw = R.w - colW - 20 * u - pd; ty = R.y + 14 * u; th = R.h - 26 * u
    } else {
      pill(ch.pill, R.x + pd, R.y + 16 * u + 11 * u, 11 * u, pc)
      setF(600, 11 * u, FM); line(counter, R.x + R.w - pd, R.y + 27 * u, R.w * 0.35, '#94a3b8', 'right')
      tx = R.x + pd; tw = R.w - 2 * pd; ty = R.y + 52 * u; th = R.h - 52 * u - 14 * u
    }
    // the question (muted, said first), then the answer: title + text
    var qF = ch.q ? fit(toks(ch.q), tw, th * 0.3, (pl.L.tall ? 16 : 14.5) * u, 10 * u, 'italic 600', FD, 1.15) : null, qh = qF ? qF.h + 5 * u : 0
    if (qF) withKin(kin(st.a, 0, 10 * u), function () { paint(qF, tx, ty, 'left', '#94a3b8', pa) })
    withKin(k, function () {
      var tF = ch.title ? fit(toks(ch.title), tw, Math.min((th - qh) * 0.45, 2 * 21 * u * 1.18), 21 * u, 13 * u, 700, FD, 1.16) : null
      var used = qh + (tF ? paint(tF, tx, ty + qh, 'left', '#ffffff', pa) + 6 * u : 0)
      var body = rich(ch.html)
      if (body.length) paint(fit(body, tw, th - used, (pl.L.tall ? 17 : 15.5) * u, 10 * u, 500, FD, 1.32), tx, ty + used, 'left', 'rgba(226,232,240,0.95)', pa)
    })
    c.restore()
  }

  /* ---------- body visuals per mode ---------- */
  function panelBox(R, u) { box(R, 16 * u, 'rgba(5,9,20,0.9)', 'rgba(30,41,59,0.9)', u) }
  function watermark(pl, R, text) {
    if (!text) return
    var u = pl.u
    setF(500, 10 * u, FM)
    var w = Math.min(c.measureText(text).width + 14 * u, R.w - 24 * u)
    rr(R.x + 12 * u, R.y + 10 * u, w, 20 * u, 6 * u); fill('rgba(15,23,42,0.85)'); stroke('#1e293b', u)
    line(text, R.x + 19 * u, R.y + 20 * u, w - 14 * u, '#94a3b8')
  }
  function niceStep(range, lines) { var rough = Math.max(1e-9, range) / lines, pw = Math.pow(10, Math.floor(Math.log10(rough))), fr = rough / pw; return (fr <= 1.2 ? 1 : fr <= 2.5 ? 2 : fr <= 5.5 ? 5 : 10) * pw }
  function smooth(pts) {
    c.moveTo(pts[0].x, pts[0].y)
    if (pts.length === 2) { c.lineTo(pts[1].x, pts[1].y); return }
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)]
      c.bezierCurveTo(p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6, p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6, p2.x, p2.y)
    }
  }
  function tip(x, y, core, r, u) { circ(x, y, r); fill(A(core, 0.3)); circ(x, y, 4.2 * u); fill(core); stroke('#fff', 1.4 * u) }
  function tag(pl, x, y, text, col, maxX) {
    var u = pl.u
    setF(700, 11 * u, FM)
    var w = c.measureText(text).width + 12 * u, h = 22 * u, bx = Math.min(x, maxX - w)
    rr(bx, y - h / 2, w, h, 6 * u); fill('rgba(7,12,24,0.94)'); stroke(col, 1.3 * u)
    c.fillStyle = '#f8fafc'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(text, bx + 6 * u, y + 0.5)
  }
  function lineChart(pl, R, ip, now) {
    var cfg = pl.cfg, u = pl.u, data = cfg.data, maxIdx = Math.max(1, data.length - 1), two = cfg.mode === 'race', un = cfg.unit
    var colA = cfg.series.a.color, colB = two ? cfg.series.b.color : colA
    panelBox(R, u)
    var narrow = R.w < 1100
    var pad = { top: 40 * u, right: (narrow ? 104 : 122) * u, bottom: 26 * u, left: (narrow ? 54 : 66) * u }
    var plotW = Math.max(60, R.w - pad.left - pad.right), plotH = Math.max(60, R.h - pad.top - pad.bottom)
    var X0 = R.x + pad.left, Y0 = R.y + pad.top
    // y range: everything drawn so far (continuous in time, so no smoothing state is needed)
    var hi = two ? Math.max(ip.a, ip.b) : ip.a, lo = two ? Math.min(ip.a, ip.b) : ip.a
    for (var i = 0; i <= ip.i0; i++) { hi = Math.max(hi, data[i].a, two ? data[i].b : data[i].a); lo = Math.min(lo, data[i].a, two ? data[i].b : data[i].a) }
    var range = Math.max(Math.abs(hi) * 0.05 + 1e-6, 10 * Math.pow(10, -un.decimals), hi - lo)
    var yMin = lo - range * 0.14, yMax = hi + range * 0.2
    var xOf = function (k) { return X0 + (k / maxIdx) * plotW }, yOf = function (v) { return Y0 + plotH - ((v - yMin) / Math.max(1e-9, yMax - yMin)) * plotH }
    // grid Y
    var step = niceStep(yMax - yMin, R.h < 340 * u ? 4 : 5), first = Math.ceil(yMin / step) * step
    setF(700, 10.5 * u, FM); c.textAlign = 'right'; c.textBaseline = 'middle'
    for (var v = first; v <= yMax; v += step) {
      var y = yOf(v), base = Math.abs(v - un.baselineValue) < step * 0.1
      c.beginPath(); c.moveTo(X0, y); c.lineTo(X0 + plotW, y)
      c.setLineDash(base ? [4 * u, 4 * u] : []); c.strokeStyle = base ? 'rgba(148,163,184,0.34)' : 'rgba(148,163,184,0.08)'; c.lineWidth = u; c.stroke(); c.setLineDash([])
      var lbl = Math.abs(v) >= 10000 ? (un.prefix.indexOf('€') >= 0 ? '€' : '') + nf(v / 1000, Math.abs(v) >= 100000 ? 0 : 1) + 'k' : (v < 0 ? '-' : '') + nf(v, step < 1 ? 1 : 0) + un.suffix.trim()
      c.fillStyle = base ? '#e2e8f0' : '#64748b'; c.fillText(lbl, X0 - 8 * u, y)
    }
    // grid X
    setF(600, 10 * u, FM); c.textAlign = 'center'; c.textBaseline = 'top'
    var stepX = Math.max(1, Math.ceil(data.length / (narrow ? 5 : 8)))
    for (i = 0; i < data.length; i += stepX) {
      var x = xOf(i)
      c.beginPath(); c.moveTo(x, Y0); c.lineTo(x, Y0 + plotH); c.strokeStyle = 'rgba(148,163,184,0.05)'; c.lineWidth = u; c.stroke()
      c.fillStyle = i <= ip.fi + 0.2 ? '#94a3b8' : '#334155'; c.fillText(data[i].label, x, Y0 + plotH + 7 * u)
    }
    watermark(pl, R, cfg.chartWatermark)
    // traced points
    var pa = [], pb = []
    for (i = 0; i <= ip.i0; i++) { pa.push({ x: xOf(i), y: yOf(data[i].a), v: data[i].a }); if (two) pb.push({ x: xOf(i), y: yOf(data[i].b), v: data[i].b }) }
    var tx = xOf(ip.fi), tyA = yOf(ip.a), tyB = yOf(ip.b)
    if (ip.fi > ip.i0 + 1e-6) { pa.push({ x: tx, y: tyA, v: ip.a }); if (two) pb.push({ x: tx, y: tyB, v: ip.b }) }
    if (two && pa.length >= 2) { // spread coloured by who leads
      for (i = 0; i < pa.length - 1; i++) {
        var ld = leader(cfg, (pa[i].v + pa[i + 1].v) / 2, (pb[i].v + pb[i + 1].v) / 2)
        path([[pa[i].x, pa[i].y], [pa[i + 1].x, pa[i + 1].y], [pb[i + 1].x, pb[i + 1].y], [pb[i].x, pb[i].y]], true); fill(A(ld.who === 'b' ? colB : colA, 0.16))
      }
    }
    if (!two && pa.length >= 2) { // area under the single line
      c.beginPath(); smooth(pa); c.lineTo(pa[pa.length - 1].x, Y0 + plotH); c.lineTo(pa[0].x, Y0 + plotH); c.closePath()
      fill(grad(A(colA, 0.28), A(colA, 0), 0, Y0, 0, plotH))
    }
    ;[[pb, colB, 3, 14], [pa, colA, 3.2, 16]].forEach(function (s) {
      if (s[0].length < 2) return
      c.save(); c.beginPath(); smooth(s[0]); c.strokeStyle = s[1]; c.lineWidth = s[2] * u; c.lineCap = 'round'; c.lineJoin = 'round'
      c.shadowColor = A(s[1], 0.88); c.shadowBlur = s[3] * u; c.stroke(); c.restore()
    })
    // milestones: a ring wave when reached, then a badge
    cfg.milestones.forEach(function (m) {
      if (ip.fi < m.idx) return
      var age = ip.fi - m.idx, dd = data[m.idx], nx = xOf(m.idx), ny = yOf(m.target === 'b' ? dd.b : dd.a)
      c.save()
      if (age < 1.8) { var wp = age / 1.8; c.globalAlpha = (1 - wp) * 0.85; circ(nx, ny, (6 + wp * 24) * u); stroke(m.color, 2.2 * u) }
      c.globalAlpha = Math.min(1, age * 2 + 0.35)
      circ(nx, ny, 4.5 * u); fill(BG); stroke(m.color, 2.2 * u)
      setF(700, 10 * u, FD)
      var pw = c.measureText(m.label).width + 14 * u, ph = 20 * u
      var ox = clampN(nx - pw / 2, X0 + 4 * u, X0 + plotW - pw - 4 * u), oy = clampN(ny + (m.dir === 'bottom' ? 13 : -29) * u, Y0 + 2 * u, Y0 + plotH - ph - 2 * u)
      rr(ox, oy, pw, ph, 6 * u); fill('rgba(5,8,17,0.92)'); stroke(m.color, 1.1 * u)
      c.fillStyle = '#f8fafc'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(m.label, ox + pw / 2, oy + ph / 2 + 0.5)
      c.restore()
    })
    var pulse = 0.5 + 0.5 * sin(now / 0.18)
    if (two) tip(tx, tyB, colB, (8 + pulse * 4) * u, u)
    tip(tx, tyA, colA, (8 + pulse * 4) * u, u)
    var lyA = tyA, lyB = tyB, gapY = 25 * u
    if (two && Math.abs(lyA - lyB) < gapY) { var mid = (lyA + lyB) / 2; if (lyA <= lyB) { lyA = mid - gapY / 2; lyB = mid + gapY / 2 } else { lyB = mid - gapY / 2; lyA = mid + gapY / 2 } }
    var maxX = R.x + R.w - 4 * u
    tag(pl, tx + 10 * u, clampN(lyA, Y0 + 12 * u, Y0 + plotH - 12 * u), cfg.series.a.ticker + ' ' + fmtV(un, ip.a), colA, maxX)
    if (two) tag(pl, tx + 10 * u, clampN(lyB, Y0 + 12 * u, Y0 + plotH - 12 * u), cfg.series.b.ticker + ' ' + fmtV(un, ip.b), colB, maxX)
  }
  function kpiCard(pl, R, s, value, sub, isLead, col) {
    var u = pl.u, p = 12 * u
    box(R, 12 * u, 'rgba(15,23,42,0.9)', isLead ? A(col, 0.75) : 'rgba(51,65,85,0.6)', (isLead ? 1.6 : 1) * u)
    var top = R.y + R.h * 0.22, narrow = R.w < 180 * u // three cards side by side on a reel: badge is just a star, no ticker
    circ(R.x + p + 5 * u, top, 5 * u); fill(col)
    var badge = 0, bl = narrow ? '★' : '★ LEADER'
    if (isLead) {
      setF(800, 9 * u, FD); badge = c.measureText(bl).width + 14 * u
      rr(R.x + R.w - p - badge, top - 9 * u, badge, 18 * u, 9 * u); fill(col)
      c.fillStyle = '#020617'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(bl, R.x + R.w - p - badge / 2, top + 0.5)
    }
    setF(700, 13 * u, FD); var nw = line(s.name, R.x + p + 15 * u, top, R.w - 2 * p - 15 * u - badge - 6 * u, '#fff')
    if (s.ticker && s.ticker !== s.name && !narrow) { setF(500, 10 * u, FM); var room = R.w - 2 * p - 15 * u - badge - 12 * u - nw - 6 * u; if (room > 40 * u) line(s.ticker, R.x + p + 15 * u + nw + 6 * u, top, room, '#94a3b8') }
    shrinkLine(value, 800, 26 * u, FM, R.x + p, R.y + R.h * 0.56, R.w - 2 * p, col)
    if (sub) { setF(600, 11 * u, FD); line(sub, R.x + p, R.y + R.h * 0.84, R.w - 2 * p, '#94a3b8') }
  }
  function kpiRow(pl, R, ip) {
    var cfg = pl.cfg, u = pl.u, un = cfg.unit, pa = cfg.palette, g = 8 * u
    if (cfg.mode === 'race') {
      var w = (R.w - 2 * g) / 3, ld = leader(cfg, ip.a, ip.b)
      kpiCard(pl, { x: R.x, y: R.y, w: w, h: R.h }, cfg.series.a, fmtV(un, ip.a), cfg.series.a.subLabel, ld.who === 'a', pa.a)
      kpiCard(pl, { x: R.x + w + g, y: R.y, w: w, h: R.h }, cfg.series.b, fmtV(un, ip.b), cfg.series.b.subLabel, ld.who === 'b', pa.b)
      var S2 = { x: R.x + 2 * (w + g), y: R.y, w: w, h: R.h }, p = 12 * u, wc = ld.who === 'b' ? pa.b : ld.who === 'a' ? pa.a : '#e2e8f0'
      box(S2, 12 * u, 'rgba(15,23,42,0.9)', 'rgba(51,65,85,0.7)', u)
      var top = S2.y + S2.h * 0.22, bt = ld.who === 'tie' ? 'PARITÀ' : (ld.who === 'a' ? cfg.series.a.ticker : cfg.series.b.ticker) + ' IN TESTA', nar = S2.w < 180 * u
      setF(800, 9.5 * u, FM); var bw = Math.min(c.measureText(bt).width + 12 * u, nar ? S2.w - 2 * p : S2.w * 0.6)
      rr(S2.x + S2.w - p - bw, top - 9 * u, bw, 18 * u, 5 * u); fill(ld.who === 'tie' ? '#1e293b' : A(wc, 0.18)); stroke(ld.who === 'tie' ? '#334155' : A(wc, 0.45), u)
      line(bt, S2.x + S2.w - p - bw / 2, top + 0.5, bw - 8 * u, ld.who === 'tie' ? '#cbd5e1' : wc, 'center')
      setF(700, 12 * u, FD)
      if (nar) line(ip.fullDate.toUpperCase(), S2.x + S2.w - p, S2.y + S2.h * 0.53, S2.w * 0.42 - p, '#cbd5e1', 'right') // narrow: date beside the value, badge alone on top
      else line(ip.fullDate.toUpperCase(), S2.x + p, top, S2.w - 2 * p - bw - 6 * u, '#fff')
      shrinkLine(fmtS(un, ld.gap), 800, 22 * u, FM, S2.x + p, S2.y + S2.h * 0.53, S2.w * (nar ? 0.56 : 0.62) - p, wc)
      setF(700, 10.5 * u, FM); if (!nar) line(ld.who === 'tie' ? 'Equilibrio' : un.higherIsBetter ? 'Vantaggio' : 'Risparmio', S2.x + S2.w - p, S2.y + S2.h * 0.53, S2.w * 0.36 - p, '#94a3b8', 'right')
      var sum = Math.abs(ip.a) + Math.abs(ip.b), sh = sum > 0.01 ? Math.abs(ip.a) / sum : 0.5
      if (!un.higherIsBetter) sh = 1 - sh
      sh = clampN(sh, 0.16, 0.84)
      var by = S2.y + S2.h * 0.82, bw2 = S2.w - 2 * p
      c.save(); rr(S2.x + p, by, bw2, 6 * u, 3 * u); c.clip()
      c.fillStyle = pa.a; c.fillRect(S2.x + p, by, bw2 * sh, 6 * u); c.fillStyle = pa.b; c.fillRect(S2.x + p + bw2 * sh, by, bw2 * (1 - sh), 6 * u); c.restore()
    } else {
      var w1 = (R.w - g) * 0.58, first = cfg.data[0].a, delta = ip.a - first, good = un.higherIsBetter ? delta >= 0 : delta <= 0
      kpiCard(pl, { x: R.x, y: R.y, w: w1, h: R.h }, cfg.series.a, fmtV(un, ip.a), cfg.series.a.subLabel, false, pa.a)
      var D = { x: R.x + w1 + g, y: R.y, w: R.w - w1 - g, h: R.h }, q = 12 * u
      box(D, 12 * u, 'rgba(15,23,42,0.9)', 'rgba(51,65,85,0.7)', u)
      setF(700, 12 * u, FD); line(ip.fullDate.toUpperCase(), D.x + q, D.y + D.h * 0.22, D.w - 2 * q, '#fff')
      shrinkLine((delta >= 0 ? '+' : '-') + fmtV({ prefix: un.prefix.replace(/[+-]/g, ''), negativePrefix: un.prefix.replace(/[+-]/g, ''), suffix: un.suffix, decimals: un.decimals }, Math.abs(delta)), 800, 22 * u, FM, D.x + q, D.y + D.h * 0.56, D.w - 2 * q, good ? pa.b : '#F43F5E')
      setF(600, 11 * u, FD); line('dall’inizio', D.x + q, D.y + D.h * 0.84, D.w - 2 * q, '#94a3b8')
    }
  }
  function ranking(pl, R, bt, now) {
    var cfg = pl.cfg, u = pl.u, pa = cfg.palette, items = cfg.items, n = items.length, un = cfg.unit
    panelBox(R, u); watermark(pl, R, cfg.chartWatermark || 'CLASSIFICA')
    var max = Math.max.apply(null, items.map(function (it) { return Math.abs(it.value) })) || 1
    var best = items.reduce(function (b, it, k) { return (un.higherIsBetter ? it.value > items[b].value : it.value < items[b].value) ? k : b }, 0)
    var top = R.y + 44 * u, rowH = Math.min((R.h - 44 * u - 16 * u) / n, 74 * u), p = 18 * u, cyc = [pa.a, pa.b, pa.gold, mix(pa.a, pa.b, 0.5)]
    var allIn = bt >= pl.reveal[n - 1] + 0.9
    items.forEach(function (it, k) {
      var y = top + k * rowH + (R.h - 60 * u - rowH * n) / 2, since = (bt - pl.reveal[k]) * pl.speed, on = since >= 0
      var col = it.color || cyc[k % cyc.length], g = easeOut(prog(since, 0, 0.9))
      c.save(); c.globalAlpha *= on ? 0.35 + 0.65 * easeOut(prog(since, 0, 0.4)) : 0.25
      var nameSize = Math.min(15 * u, rowH * 0.3), trackY = y + rowH * 0.52, trackH = Math.min(14 * u, rowH * 0.24)
      setF(700, nameSize, FD); line((k + 1) + '. ' + it.name + (on && allIn && k === best ? '  ★' : ''), R.x + p, y + rowH * 0.26, R.w * 0.62, on && allIn && k === best ? pa.gold : '#fff')
      setF(800, nameSize, FM); line(on ? fmtV(un, it.value * g) : '—', R.x + R.w - p, y + rowH * 0.26, R.w * 0.34, on ? col : '#475569', 'right')
      rr(R.x + p, trackY, R.w - 2 * p, trackH, trackH / 2); fill('rgba(30,41,59,0.9)')
      var bw = (R.w - 2 * p) * Math.abs(it.value) / max * g
      if (bw > 1) { c.save(); c.shadowColor = A(col, 0.7); c.shadowBlur = 12 * u; rr(R.x + p, trackY, bw, trackH, trackH / 2); fill(grad(A(col, 0.65), col, R.x + p, 0, bw, 0)); c.restore() }
      if (on && since < 1.2) { var wp = since / 1.2; circ(R.x + p + bw, trackY + trackH / 2, (6 + 22 * wp) * u); stroke(A(col, 1 - wp), 2 * u) }
      c.restore()
    })
  }
  /** lt and dur on the animation clock (×speed). */
  function sceneBox(pl, i, lt, dur, x, y, s, alpha) {
    var ch = pl.cfg.chapters[i]
    if (!ch || !S[ch.scene] || alpha <= 0) return
    c.save(); c.globalAlpha *= clamp01(alpha); c.translate(x, y); c.scale(s / 900, s / 900)
    c.beginPath(); c.rect(0, 0, 900, 900); c.clip()
    try { S[ch.scene](lt, Math.max(dur, 1), pl.shots[i]) } finally { c.restore() }
  }
  /** The chapter's question, big in the visual area, before its answer shows. */
  function qCard(pl, R, q, al, acc) {
    if (!q || al <= 0) return
    var u = pl.u, F = fit(toks(q), R.w * 0.86, R.h * 0.42, (pl.L.wide ? 46 : 40) * u, 18 * u, 800, FD, 1.12), lh = 22 * u, y = R.y + (R.h - lh - 14 * u - F.h) / 2
    c.save(); c.globalAlpha *= clamp01(al)
    setF(700, 12 * u, FM); c.fillStyle = acc; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('LA DOMANDA', R.x + R.w / 2, y + lh / 2)
    paint(F, R.x + R.w / 2, y + lh + 14 * u, 'center', '#e2e8f0', pl.cfg.palette)
    c.restore()
  }
  /** Question card alpha at animation time a: in, then out as the answer arrives at qa. */
  function qAlpha(a, qa) { return qa > 0 ? ease(prog(a, 0.02, 0.3)) * (1 - ease(prog(a, qa - 0.1, qa + 0.2))) : 0 }
  function bigText(pl, text, x, y, maxW, maxH, col, align) {
    var u = pl.u
    c.save(); c.shadowColor = A(col, 0.6); c.shadowBlur = 24 * u
    var F = fit(toks(text), maxW, maxH, Math.min(maxH, 84 * u), 24 * u, 900, FD, 1.05)
    paint(F, x, y + (maxH - F.h) / 2, align, col, pl.cfg.palette)
    c.restore()
  }
  /** The figure counting up to its value, then exactly as written. */
  function countUp(big, a) { var b = parseBig(big), e = easeOut(prog(a, 0.15, 1.1)); return b && e < 1 && b.v >= 3 ? b.pre + nf(b.v * e, b.dec) + b.post : big }
  function explainer(pl, R, bt) {
    var st = chapterAt(pl, bt), ch = pl.cfg.chapters[st.i], u = pl.u, acc = colOf(pl.cfg.palette, ch.accent, pl.cfg.palette.a), SP = pl.speed
    var qa = st.qd * SP, lead = st.i === 0 && !qa ? 0.7 : 0 // the first scene starts already in (frame 0 is the cover), unless a question comes first
    var lt = st.pre ? 0.7 : st.a - qa + lead, enters = !st.pre && (st.i > 0 || qa > 0)
    var x = enters ? ease(prog(st.a, qa + 0.1, qa + 0.45)) : 1, out = st.i > 0 && !st.pre ? ease(prog(st.a, 0, 0.22)) : 1
    var sq, sx, sy, bigR = null
    if (pl.L.wide) {
      sq = Math.min(R.h, R.w * 0.5); sx = R.x + (ch.big ? R.w * 0.27 - sq / 2 : R.w / 2 - sq / 2); sy = R.y + (R.h - sq) / 2
      if (ch.big) bigR = { x: R.x + R.w * 0.55, y: R.y + R.h * 0.25, w: R.w * 0.43, h: R.h * 0.5, align: 'left' }
    } else {
      var bh = ch.big ? R.h * 0.24 : 0
      sq = Math.min(R.w, R.h - bh); sx = R.x + (R.w - sq) / 2; sy = R.y + bh + (R.h - bh - sq) / 2
      if (ch.big) bigR = { x: R.x + R.w / 2, y: R.y + bh * 0.12, w: R.w, h: bh * 0.88, align: 'center' }
    }
    glow(sx + sq / 2, sy + sq / 2, sq * (pl.cfg.editorial ? 0.85 : 0.6), acc, pl.cfg.editorial ? 0.24 : 0.1)
    if (out < 1) { var pi = st.i - 1, ps = pl.chSegs[pi], pd = (ps.dur - ps.qd) * SP; sceneBox(pl, pi, pd + st.a + (pi === 0 && !ps.qd ? 0.7 : 0), pd, sx + sq * 0.03 * out, sy - 30 * u * out, sq * (1 - 0.06 * out), 1 - out) }
    qCard(pl, R, ch.q, st.pre ? 0 : qAlpha(st.a, qa), acc)
    var sc = 0.94 + 0.06 * x + (st.pre ? 0 : 0.05 * st.p), side = st.i % 2 ? 60 * u * (1 - x) : 0 // slow push-in; odd chapters come from the side
    sceneBox(pl, st.i, lt, (st.dur - st.qd) * SP, sx + sq * (1 - sc) / 2 + side, sy + sq * (1 - sc) / 2 + (side ? 0 : 30 * u * (1 - x)), sq * sc, x)
    if (bigR) withKin(kin(st.pre ? 0.6 : st.a - qa, 0.15, 18 * u), function () { bigText(pl, countUp(ch.big, st.pre ? 9 : st.a - qa), bigR.x, bigR.y, bigR.w, bigR.h, acc, bigR.align) })
  }
  function list(pl, R, bt) {
    var cfg = pl.cfg, u = pl.u, pa = cfg.palette, chs = cfg.chapters, n = chs.length, st = chapterAt(pl, bt)
    var gap = 10 * u, rowH = Math.min((R.h - gap * (n - 1)) / n, 96 * u), y0 = R.y + (R.h - (rowH * n + gap * (n - 1))) / 2
    chs.forEach(function (ch, k) {
      var seg = pl.chSegs[k], y = y0 + k * (rowH + gap), acc = colOf(pa, ch.accent, pa.a)
      // the step ticks once its answer starts (after the question, if any); animation clock = real time × speed
      var SP = pl.speed, at0 = (seg.qd + Math.min(0.8 / SP, (seg.dur - seg.qd) * 0.5)) * SP, active = !st.pre && st.i === k && bt < pl.bodyEnd, tick = easeOut(prog((bt - seg.start) * SP, at0, at0 + 0.35))
      var k2 = kin((bt - pl.bodyStart) * SP + 0.6, k * 0.08, 20 * u), future = bt < seg.start
      withKin(k2, function () {
        c.save(); c.globalAlpha *= future ? 0.38 : 1
        if (active) { c.save(); c.shadowColor = A(acc, 0.45); c.shadowBlur = 26 * u; box({ x: R.x, y: y, w: R.w, h: rowH }, 16 * u, 'rgba(15,23,42,0.95)'); c.restore() }
        box({ x: R.x, y: y, w: R.w, h: rowH }, 16 * u, 'rgba(15,23,42,0.88)', active ? A(acc, 0.8) : 'rgba(51,65,85,0.6)', (active ? 1.8 : 1) * u)
        var cs = Math.min(rowH * 0.62, 50 * u), cx = R.x + 16 * u + cs / 2, cy = y + rowH / 2
        circ(cx, cy, cs / 2); fill(tick > 0 ? acc : 'rgba(30,41,59,0.95)'); stroke(tick > 0 ? acc : '#475569', 2 * u)
        if (tick > 0) { c.save(); c.translate(cx, cy); c.scale(cs / 60, cs / 60); poly([[-14, 1], [-4, 11], [15, -11]], tick, '#020617', 7); c.restore(); if (tick < 1) glow(cx, cy, cs * 1.4, acc, 0.5 * (1 - tick)) }
        else shrinkLine(ch.big || String(k + 1), 800, cs * 0.46, FM, cx, cy, cs * 0.8, '#e2e8f0', 'center')
        var tx = R.x + 32 * u + cs, tw = R.x + R.w - 16 * u - tx
        var F = fit(toks(ch.caption || ch.title || plain(ch.html)), tw, rowH - 16 * u, Math.min(19 * u, rowH * 0.36), 10 * u, 700, FD, 1.18)
        paint(F, tx, cy - F.h / 2, 'left', tick >= 1 && !active ? '#cbd5e1' : '#ffffff', pa)
        c.restore()
      })
    })
  }
  /** "+300%" → {pre:'+', v:300, dec:0, post:'%'}; null when there is no number. */
  function parseBig(s) {
    var m = String(s || '').match(/^(.*?)(\d[\d.,]*)(.*)$/)
    if (!m) return null
    var d = m[2], dec = 0, v
    if (d.indexOf(',') >= 0) { dec = d.length - d.lastIndexOf(',') - 1; v = parseFloat(d.replace(/\./g, '').replace(',', '.')) } else if (/\.\d{3}(\.|$)/.test(d)) v = parseFloat(d.replace(/\./g, '')); else { dec = d.indexOf('.') >= 0 ? d.length - d.indexOf('.') - 1 : 0; v = parseFloat(d) }
    return isFinite(v) ? { pre: m[1], v: v, dec: Math.min(dec, 3), post: m[3] } : null
  }
  function stat(pl, R, bt, now) {
    var st = chapterAt(pl, bt), ch = pl.cfg.chapters[st.i], u = pl.u, pa = pl.cfg.palette, acc = colOf(pa, ch.accent, pa.a)
    var qa = st.pre ? 0 : st.qd * pl.speed, lt = st.pre ? 0 : st.a - qa, ringH = R.h * 0.68, r = Math.min(R.w * 0.42, ringH * 0.44), cx = R.x + R.w / 2, cy = R.y + ringH / 2
    qCard(pl, R, ch.q, qAlpha(st.a, qa), acc)
    c.save(); if (qa) c.globalAlpha *= ease(prog(lt, -0.1, 0.25)) // the ring and the figure are the answer: they come after the question
    glow(cx, cy, r * 1.6, acc, 0.16)
    circ(cx, cy, r); stroke('rgba(30,41,59,0.9)', 10 * u)
    var sw = easeOut(prog(lt, 0.1, 1.5))
    if (sw > 0) { c.save(); c.shadowColor = A(acc, 0.8); c.shadowBlur = 18 * u; c.beginPath(); c.arc(cx, cy, r, -PI / 2, -PI / 2 + 2 * PI * sw); stroke(acc, 10 * u, 'round'); c.restore() }
    c.save(); c.translate(cx, cy); c.rotate(now * 0.35); c.setLineDash([3 * u, 14 * u]); circ(0, 0, r * 1.16); stroke(A(acc, 0.35), 2 * u); c.restore(); c.setLineDash([])
    var b = parseBig(ch.big), shown = ch.big || String(st.i + 1)
    if (b) { var e = easeOut(prog(lt, 0.2, 1.4)); shown = b.pre + nf(b.v * e, b.dec) + b.post }
    var k = kin(lt, 0.05, 16 * u)
    withKin(k, function () { bigText(pl, shown, cx, cy - r * 0.42, r * 1.6, r * 0.84, '#ffffff', 'center') })
    withKin(kin(lt, 0.35, 18 * u), function () {
      var F = fit(toks(ch.caption || ch.title), R.w * 0.92, R.h - ringH - 6 * u, 24 * u, 12 * u, 800, FD, 1.18)
      paint(F, cx, R.y + ringH + (R.h - ringH - F.h) / 2, 'center', acc, pa)
    })
    c.restore()
    var n = pl.cfg.chapters.length
    for (var i = 0; i < n; i++) { circ(cx + (i - (n - 1) / 2) * 16 * u, R.y + ringH - 4 * u, (i === st.i ? 4 : 2.6) * u); fill(i === st.i ? acc : '#334155') }
  }
  function news(pl, R, bt, now) {
    var cfg = pl.cfg, st = chapterAt(pl, bt), ch = cfg.chapters[st.i], u = pl.u, pa = cfg.palette, acc = colOf(pa, ch.accent, pa.a), red = '#F43F5E'
    var lt = st.a, qa = st.pre ? 0 : st.qd * pl.speed, p = 18 * u
    panelBox(R, u)
    // breaking strip and headline
    setF(800, 12 * u, FM); var bw = c.measureText('ULTIM’ORA').width + 30 * u
    rr(R.x + p, R.y + p, bw, 26 * u, 7 * u); fill(red)
    circ(R.x + p + 10 * u, R.y + p + 13 * u, 3.5 * u); fill(A('#ffffff', 0.55 + 0.45 * sin(now * 5)))
    c.fillStyle = '#fff'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText('ULTIM’ORA', R.x + p + 19 * u, R.y + p + 13.5 * u)
    var hF = fit(toks(cfg.headerSubtitle || cfg.intro.title), R.w - 2 * p, R.h * 0.2, 26 * u, 14 * u, 800, FD, 1.15)
    paint(hF, R.x + p, R.y + p + 38 * u, 'left', '#ffffff', pa)
    var tickH = 34 * u, cardY = R.y + p + 38 * u + hF.h + 14 * u, cardH = R.y + R.h - tickH - 14 * u - cardY
    // fact card
    withKin(kin(lt, 0, 22 * u), function () {
      var C = { x: R.x + p, y: cardY, w: R.w - 2 * p, h: cardH }
      box(C, 14 * u, 'rgba(15,23,42,0.92)', A(acc, 0.6), 1.4 * u)
      c.fillStyle = acc; c.fillRect(C.x, C.y + 14 * u, 4 * u, C.h - 28 * u)
      var iy = C.y + 16 * u, ih = C.h - 32 * u
      if (ch.q) { var qF = fit(toks(ch.q), C.w - 44 * u, ih * 0.3, 20 * u, 11 * u, 'italic 600', FD, 1.15); paint(qF, C.x + 22 * u, iy, 'left', '#94a3b8', pa); iy += qF.h + 8 * u; ih -= qF.h + 8 * u }
      withKin(kin(lt, qa, 14 * u), function () { // the answer, after the question
        if (ch.big) { var bh = Math.min(ih * 0.42, 80 * u); bigText(pl, ch.big, C.x + 22 * u, iy, C.w - 40 * u, bh, acc, 'left'); iy += bh + 6 * u; ih -= bh + 6 * u }
        var F = fit(toks(ch.title || ch.caption || plain(ch.html)), C.w - 44 * u, ih, 24 * u, 12 * u, 800, FD, 1.18)
        paint(F, C.x + 22 * u, iy + (ih - F.h) / 2, 'left', '#ffffff', pa)
      })
    })
    // ticker tape
    var T = { x: R.x, y: R.y + R.h - tickH, w: R.w, h: tickH }
    c.save(); rr(T.x, T.y, T.w, T.h, [0, 0, 16 * u, 16 * u]); c.clip(); c.fillStyle = 'rgba(15,23,42,0.98)'; c.fillRect(T.x, T.y, T.w, T.h)
    c.fillStyle = A(red, 0.9); c.fillRect(T.x, T.y, T.w, 2 * u)
    var tape = cfg.chapters.map(function (x) { return x.pill }).join('   •   ') + '   •   '
    setF(700, 12 * u, FM); var tw = c.measureText(tape).width, off = (now * 70 * u) % Math.max(1, tw)
    c.fillStyle = '#cbd5e1'; c.textAlign = 'left'; c.textBaseline = 'middle'
    for (var x = T.x - off; x < T.x + T.w; x += tw) c.fillText(tape, x, T.y + T.h / 2 + u)
    c.restore()
  }
  /** The body (visual + live commentary) at body time bt. */
  function body(pl, bt, now) {
    var L = pl.L, m = pl.mode
    if (DATA[m]) { var ip = interp(pl.cfg, fidx(pl, bt)); kpiRow(pl, L.kpi, ip); lineChart(pl, L.chart, ip, now) } else if (m === 'ranking') ranking(pl, L.vis, bt, now)
    else if (m === 'list') list(pl, L.vis, bt)
    else if (m === 'stat') stat(pl, L.vis, bt, now)
    else if (m === 'news') news(pl, L.vis, bt, now)
    else explainer(pl, L.vis, bt)
    banner(pl, L.banner, bt)
  }

  /* ---------- overlays: hook, freeze, provocation, CTA ---------- */
  function verdict(pl) {
    var cfg = pl.cfg, un = cfg.unit
    if (cfg.mode === 'race') { var l = cfg.data[cfg.data.length - 1]; return [{ t: cfg.series.a.ticker + ' ' + fmtV(un, l.a), col: 'a', bold: 1 }, { t: '•', col: 'dim' }, { t: cfg.series.b.ticker + ' ' + fmtV(un, l.b), col: 'b', bold: 1 }] }
    if (cfg.mode === 'growth') { var g = cfg.data[cfg.data.length - 1]; return [{ t: cfg.series.a.name + ' ' + fmtV(un, g.a), col: 'a', bold: 1 }, { t: '•', col: 'dim' }, { t: g.fullDate, col: '' }] }
    if (cfg.mode === 'ranking') { var it = cfg.items.reduce(function (b, x) { return (un.higherIsBetter ? x.value > b.value : x.value < b.value) ? x : b }); return [{ t: '★ ' + it.name + ' ' + fmtV(un, it.value), col: 'gold', bold: 1 }] }
    return [{ t: cfg.sector || cfg.intro.title, col: '', bold: 1 }]
  }
  function verdictPill(pl, cx, cy, size) {
    var pa = pl.cfg.palette, parts = verdict(pl), sp = size * 0.7, w = 0
    parts.forEach(function (p) { setF(p.bold ? 800 : 600, size, FM); p.w = c.measureText(p.t).width; w += p.w + sp })
    w += size * 1.6 - sp
    var scale = Math.min(1, (pl.W - 2 * pl.L.pad) / w)
    c.save(); c.translate(cx, cy); c.scale(scale, scale)
    rr(-w / 2, -size * 1.2, w, size * 2.4, size * 1.2); fill('rgba(15,23,42,0.92)'); stroke('rgba(51,65,85,0.8)', Math.max(1, size * 0.08))
    var x = -w / 2 + size * 0.8
    parts.forEach(function (p) { setF(p.bold ? 800 : 600, size, FM); c.fillStyle = p.col === 'dim' ? '#475569' : colOf(pa, p.col, '#e2e8f0'); c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(p.t, x, 0.5); x += p.w + sp })
    c.restore()
  }
  function introOverlay(pl, lt, dur, now) {
    var L = pl.L, u = pl.u, cfg = pl.cfg, pa = cfg.palette, I = cfg.intro, W = pl.W
    var fade = 1 - ease(prog(lt, dur - 0.45, dur))
    if (fade <= 0) return
    c.save(); c.globalAlpha *= fade
    c.fillStyle = 'rgba(5,8,17,0.93)'; c.fillRect(0, L.y0 - 8 * u, W, pl.H - L.y0 + 8 * u)
    var maxW = Math.min(W - 2 * L.pad, (L.wide ? 760 : 600) * u), cx = W / 2
    var tF = fit(toks(I.title), maxW, (L.wide ? 2 : 3) * 60 * u * 1.06, (L.wide ? 60 : 46) * u, 22 * u, 800, FD, 1.06)
    var sF = I.subtitle ? fit(toks(I.subtitle), maxW, 2 * 24 * u * 1.15, 24 * u, 12 * u, 800, FD, 1.15) : null
    var dF = I.description ? fit(toks(I.description), Math.min(maxW, 560 * u), 3 * 16 * u * 1.45, (L.tall ? 17 : 16) * u, 10 * u, 500, FD, 1.45) : null
    var tagH = 24 * u, btnH = 54 * u, h = tagH + 18 * u + tF.h + (sF ? 8 * u + sF.h : 0) + (dF ? 14 * u + dF.h : 0) + 30 * u + btnH
    var y = clampN((L.y0 + L.y1) / 2 - h / 2, L.y0, L.y1 - h)
    withKin(kin(lt, 0, 14 * u), function () {
      setF(700, 11 * u, FM); var tw = c.measureText(I.tag).width + 36 * u
      rr(cx - tw / 2, y, tw, tagH, tagH / 2); fill('#0f172a'); stroke('#334155', u)
      circ(cx - tw / 2 + 14 * u, y + tagH / 2, 4 * u); fill(A(pa.a, 0.55 + 0.45 * sin(now * 4)))
      c.fillStyle = '#e2e8f0'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(I.tag, cx - tw / 2 + 24 * u, y + tagH / 2 + 0.5)
    })
    y += tagH + 18 * u
    withKin(kin(lt, 0.12, 18 * u), function () { paint(tF, cx, y, 'center', '#ffffff', pa) })
    y += tF.h
    if (sF) { y += 8 * u; var gy = y; withKin(kin(lt, 0.28, 16 * u), function () { paint(sF, cx, gy, 'center', grad(pa.a, pa.b, cx - sF.w / 2, 0, sF.w, 0), pa) }); y += sF.h }
    if (dF) { y += 14 * u; var dy = y; withKin(kin(lt, 0.42, 14 * u), function () { paint(dF, cx, dy, 'center', '#cbd5e1', pa) }); y += dF.h }
    y += 30 * u
    var by = y
    withKin(kin(lt, 0.6, 14 * u), function () {
      setF(800, 18 * u, FD); var bw = c.measureText(I.playLabel).width + 84 * u, x0 = cx - bw / 2
      var ph = frac(now / 2)
      if (ph < 0.7) { var e = ph / 0.7; rr(x0 - 6 * u - bw * 0.11 * e, by - 6 * u - btnH * 0.11 * e, bw + 12 * u + bw * 0.22 * e, btnH + 12 * u + btnH * 0.22 * e, btnH); stroke(A(pa.a, 0.7 * (1 - e)), 2 * u) }
      c.save(); c.shadowColor = A(pa.a, 0.45); c.shadowBlur = 30 * u
      rr(x0, by, bw, btnH, btnH / 2); fill(grad(pa.a, pa.b, x0, by, bw, btnH)); c.restore()
      path([[x0 + 30 * u, by + btnH / 2 - 9 * u], [x0 + 30 * u, by + btnH / 2 + 9 * u], [x0 + 45 * u, by + btnH / 2]], true); fill('#020617')
      c.fillStyle = '#020617'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(I.playLabel, x0 + 56 * u, by + btnH / 2 + 0.5)
    })
    c.restore()
  }
  /** Closing recap: the title and every chapter ticked off, one after the other. */
  function recapOverlay(pl, lt, maxW, room) {
    var L = pl.L, u = pl.u, pa = pl.cfg.palette, chs = pl.cfg.chapters.slice(0, 5), x = (pl.W - maxW) / 2, ic = 34 * u, gap = 18 * u
    var head = fit(rich(pl.cfg.provocation.line1), maxW, room * 0.26, (L.wide ? 40 : 38) * u, 16 * u, 800, FD, 1.1)
    var rows = chs.map(function (ch) { return fit(toks(ch.title || plain(ch.html) || ch.speech), maxW - ic - 14 * u, room * 0.62 / chs.length - gap, (L.wide ? 24 : 25) * u, 11 * u, 700, FD, 1.18) })
    var h = head.h + 26 * u + rows.reduce(function (s, F) { return s + Math.max(F.h, ic) + gap }, -gap), y = (L.y0 + L.y1) / 2 - h / 2
    withKin(kin(lt, 0.1, 14 * u), function () { paint(head, x, y, 'left', '#ffffff', pa) })
    y += head.h + 26 * u
    rows.forEach(function (F, i) {
      var rh = Math.max(F.h, ic), y0 = y, at = 0.4 + i * 0.3
      withKin(kin(lt, at, 16 * u), function () {
        circ(x + ic / 2, y0 + rh / 2, ic / 2); fill(colOf(pa, chs[i].accent, pa.a))
        c.save(); c.translate(x + ic / 2, y0 + rh / 2); c.scale(ic / 60, ic / 60); poly([[-14, 1], [-4, 11], [15, -11]], prog(lt, at + 0.15, at + 0.45), '#020617', 7); c.restore()
        paint(F, x + ic + 14 * u, y0 + (rh - F.h) / 2, 'left', '#f1f5f9', pa)
      })
      y += rh + gap
    })
  }
  function provOverlay(pl, lt, dur) {
    var L = pl.L, u = pl.u, pa = pl.cfg.palette, P0 = pl.cfg.provocation, cx = pl.W / 2
    var maxW = Math.min(pl.W - 2 * L.pad, (L.wide ? 860 : 620) * u)
    var a1 = easeOut(prog(lt, dur * 0.04, dur * 0.04 + 0.7)), a2 = easeOut(prog(lt, dur * 0.34, dur * 0.34 + 0.7))
    var room = L.y1 - L.y0 - 90 * u
    if (P0.recap) { recapOverlay(pl, lt, maxW, room); return }
    var f1 = fit(rich(P0.line1), maxW, room * 0.42, (L.wide ? 48 : 36) * u, 16 * u, 700, FD, 1.18)
    var f2 = fit(rich(P0.line2), maxW, room * 0.58, (L.wide ? 40 : 32) * u, 14 * u, 700, FD, 1.25)
    var pill = pl.cfg.editorial ? 0 : 60 * u // an editorial reel already has the title as its first line
    var h = pill + f1.h + 26 * u + f2.h, y = (L.y0 + L.y1) / 2 - h / 2
    if (pill) withKin(kin(lt, 0, 10 * u), function () { verdictPill(pl, cx, y + 17 * u, 12 * u) })
    y += pill
    var y1 = y
    withKin({ a: a1, dy: (1 - a1) * 16 * u }, function () { paint(f1, cx, y1, 'center', '#e2e8f0', pa) })
    y += f1.h + 26 * u
    var y2 = y
    withKin({ a: a2, dy: (1 - a2) * 24 * u }, function () { paint(f2, cx, y2, 'center', '#ffffff', pa) })
  }
  function ctaOverlay(pl, lt, now) {
    var L = pl.L, cfg = pl.cfg, pa = cfg.palette, T = cfg.cta, u = pl.u * (T.compact && !T.features.length ? 1.35 : 1)
    var cardW = L.wide ? Math.min(pl.W - 2 * L.pad, 780 * u) : pl.W - 2 * L.pad, ip = (L.tall ? 22 : 26) * u, inW = cardW - 2 * ip
    var cols = L.tall ? 1 : 2, fg = 10 * u, fw = (inW - (cols - 1) * fg) / cols, fh = (L.tall ? 62 : 58) * u, rows = Math.ceil(T.features.length / cols)
    var sF = T.subtitle ? fit(toks(T.subtitle), inW, 2 * 15 * u * 1.35, 15 * u, 10 * u, 500, FD, 1.35) : null
    var badgeH = 28 * u, brandH = 46 * u, btnH = 50 * u
    var h = ip + badgeH + 14 * u + brandH + (sF ? 10 * u + sF.h : 0) + Math.max(0, rows - 1) * fg + rows * (fh + 4 * u) + 32 * u + btnH + (cfg.brand.bonusText ? 30 * u : 0) + ip
    var sc = Math.min(1, (L.y1 - L.y0) / h)
    var x0 = (pl.W - cardW) / 2, y0 = (L.y0 + L.y1) / 2 - h / 2
    var kc = kin(lt, 0, 20 * u)
    c.save(); c.translate(pl.W / 2, (L.y0 + L.y1) / 2); c.scale(sc, sc); c.translate(-pl.W / 2, -(L.y0 + L.y1) / 2)
    withKin(kc, function () {
      c.save(); c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 60 * u; c.shadowOffsetY = 24 * u
      rr(x0, y0, cardW, h, 24 * u); fill(grad('rgba(15,23,42,0.97)', 'rgba(6,10,23,0.98)', 0, y0, 0, h)); c.restore()
      rr(x0, y0, cardW, h, 24 * u); stroke('rgba(51,65,85,0.8)', 1.2 * u)
      glow(x0 + cardW / 2, y0, cardW * 0.6, pa.a, 0.1)
      var y = y0 + ip, cx = pl.W / 2
      withKin(kin(lt, 0.1, 10 * u), function () {
        setF(700, 12 * u, FD); var bw = Math.min(c.measureText(T.badge).width + 28 * u, inW)
        rr(cx - bw / 2, y, bw, badgeH, badgeH / 2); fill(A(pa.b, 0.15)); stroke(A(pa.b, 0.4), u)
        line(T.badge, cx, y + badgeH / 2 + 0.5, bw - 24 * u, mix(pa.b, '#ffffff', 0.35), 'center')
      })
      y += badgeH + 14 * u
      var by = y
      withKin(kin(lt, 0.2, 12 * u), function () {
        setF(800, 38 * u, FD); var nw = Math.min(c.measureText(cfg.brand.name).width, inW - 54 * u), lw = 40 * u + 12 * u + nw
        logoBox(cx - lw / 2, by + (brandH - 40 * u) / 2, 40 * u, pa)
        shrinkLine(cfg.brand.name, 800, 38 * u, FD, cx - lw / 2 + 52 * u, by + brandH / 2, inW - 54 * u, '#ffffff')
      })
      y += brandH
      if (sF) { y += 10 * u; var sy = y; withKin(kin(lt, 0.3, 10 * u), function () { paint(sF, cx, sy, 'center', '#cbd5e1', pa) }); y += sF.h }
      y += rows ? 16 * u : 8 * u
      T.features.forEach(function (f, k) {
        var col = k % cols, row = Math.floor(k / cols), fx = x0 + ip + col * (fw + fg), fy = y + row * (fh + fg), acc = k % 2 ? pa.b : pa.a
        withKin(kin(lt, 0.4 + 0.1 * k, 14 * u), function () {
          box({ x: fx, y: fy, w: fw, h: fh }, 14 * u, 'rgba(2,6,23,0.75)', '#1e293b', u)
          var is = 32 * u, ix = fx + 12 * u, iy = fy + (fh - is) / 2
          rr(ix, iy, is, is, 9 * u); fill(A(acc, 0.16)); stroke(A(acc, 0.35), u)
          c.save(); c.translate(ix + is / 2 - 8 * u, iy + is / 2 - 8 * u); c.scale(16 * u / 24, 16 * u / 24)
          path([[13, 10], [13, 3], [4, 14], [11, 14], [11, 21], [20, 10]], true); stroke(acc, 2.2, 'round', 'round'); c.restore()
          var tx = ix + is + 12 * u, tw = fx + fw - 12 * u - tx
          setF(700, 14 * u, FD); line(f.title, tx, fy + fh * 0.33, tw, '#ffffff')
          var dF = fit(toks(f.desc), tw, fh * 0.45, 11.5 * u, 8 * u, 500, FD, 1.2)
          paint(dF, tx, fy + fh * 0.5, 'left', '#94a3b8', pa)
        })
      })
      y += rows * (fh + 4 * u) + Math.max(0, rows - 1) * fg + (rows ? 16 : 24) * u
      var yb = y
      withKin(kin(lt, 0.9, 12 * u), function () {
        setF(800, 17 * u, FD); var bw = Math.min(c.measureText(T.button).width + 70 * u, inW), bx = cx - bw / 2
        var ph = frac(now / 1.6)
        if (ph < 0.7) { var e = ph / 0.7; rr(bx - bw * 0.06 * e, yb - btnH * 0.12 * e, bw * (1 + 0.12 * e), btnH * (1 + 0.24 * e), btnH); stroke(A(pa.b, 0.7 * (1 - e)), 2 * u) }
        c.save(); c.shadowColor = A(pa.b, 0.45); c.shadowBlur = 26 * u; rr(bx, yb, bw, btnH, btnH / 2); fill(grad(pa.a, pa.b, bx, yb, bw, btnH)); c.restore()
        line(T.button, cx, yb + btnH / 2 + 0.5, bw - 30 * u, '#020617', 'center')
        if (cfg.brand.bonusText) { setF(700, 11.5 * u, FM); line(cfg.brand.bonusText, cx, yb + btnH + 18 * u, inW, mix(pa.b, '#ffffff', 0.3), 'center') }
      })
    })
    c.restore()
  }

  /* ---------- blur of the frozen body (provocation + CTA), drawn small and scaled up: no ctx.filter needed ---------- */
  var off = null, offKey = null
  function blurred(pl, bt, alpha) {
    var k = 0.1, w = Math.max(8, Math.round(pl.W * k)), h = Math.max(8, Math.round(pl.H * k))
    if (off === null) { try { off = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : typeof document !== 'undefined' ? document.createElement('canvas') : false } catch (e) { off = false } }
    var oc = off && off.getContext && off.getContext('2d')
    if (oc) {
      var key = pl.total + '|' + pl.W + '|' + bt
      if (offKey !== key || off.__pl !== pl) {
        if (off.width !== w) off.width = w
        if (off.height !== h) off.height = h
        var main = c, mainP = P
        c = oc; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); c.setTransform(k, 0, 0, k, 0, 0)
        try { body(pl, bt, pl.bodyEnd) } finally { c = main; P = mainP }
        offKey = key; off.__pl = pl
      }
      c.save(); c.globalAlpha *= alpha; c.imageSmoothingEnabled = true; if ('imageSmoothingQuality' in c) c.imageSmoothingQuality = 'high'
      if ('filter' in c) c.filter = 'blur(' + Math.round(4 * pl.u) + 'px)'
      c.translate(pl.W / 2, pl.H / 2); c.scale(0.985, 0.985); c.translate(-pl.W / 2, -pl.H / 2)
      c.drawImage(off, 0, 0, pl.W, pl.H); c.restore()
    }
    c.fillStyle = A(BG, (pl.cfg.editorial ? 0.92 : 0.62) * alpha); c.fillRect(0, 0, pl.W, pl.H)
  }

  /* ---------- one frame ---------- */
  /** Draws the frame at time t (seconds) on a canvas of any size with the format's aspect ratio. */
  /** Cover and lower-third for new reels. The opening reuses the topic's own artwork. */
  function editorialCover(pl, lt) {
    var L = pl.L, cfg = pl.cfg, I = cfg.intro, pa = cfg.palette, u = pl.u
    var x = L.pad + 10 * u, y = L.y0 + (L.wide ? (L.y1 - L.y0) * 0.26 : 20 * u)
    var room = L.y1 - L.y0
    var titleW = L.wide ? pl.W * 0.47 : pl.W - x - L.pad
    var w = L.wide ? Math.min(pl.W * 0.47, room) : Math.min(pl.W - 2 * L.pad, room * 0.68)
    var ax = L.wide ? pl.W - L.pad - w : pl.W - L.pad - w * 0.96
    var ay = L.wide ? L.y0 + (room - w) / 2 : L.y1 - w
    var cx = ax + w / 2, cy = ay + w / 2
    glow(cx, cy, w * 0.8, pa.b, 0.32)
    c.save()
    c.globalAlpha *= 0.65
    circ(cx, cy, w * 0.44); stroke(A(pa.b, 0.3), 1.4 * u)
    circ(cx, cy, w * 0.49); stroke(A(pa.a, 0.22), u)
    c.restore()
    var MODE_ICON = { ranking: 'coppa', list: 'documento', news: 'megafono' }
    {
      var scale = w * (0.92 + 0.04 * ease(prog(lt, 0, 3)))
      var ch = cfg.chapters[0], hero = I.icon ? { id: I.icon } : cfg.mode !== 'explainer' ? iconsFor(I.title, 1)[0] || { id: MODE_ICON[cfg.mode] || 'grafico' } : ch && ch.scene === 'icone' && (iconsFor(I.title, 1)[0] || ch.icons[0])
      // one large subject on the cover, so it is not the first chapter seen early
      sceneBox(hero ? { cfg: { chapters: [{ scene: 'icone' }] }, shots: [{ icons: [{ id: hero.id, label: '' }], layout: 'eroe', style: ch.style }] } : pl,
        0, lt + 1, 5, cx - scale / 2, cy - scale / 2, scale, 0.98)
    }
    var shade = L.wide ? c.createLinearGradient(x, 0, ax + w * 0.35, 0) : c.createLinearGradient(0, y, 0, ay + w * 0.38)
    shade.addColorStop(0, A(BG, 0.94)); shade.addColorStop(0.7, A(BG, 0.55)); shade.addColorStop(1, A(BG, 0))
    c.fillStyle = shade; c.fillRect(0, L.y0, pl.W, L.y1 - L.y0)
    var label = I.tag || 'IN BREVE'
    var title = fit(toks(I.title), titleW, room * (L.wide ? 0.62 : 0.34), (L.tall ? 61 : L.wide ? 76 : 54) * u, 22 * u, 850, FD, 1.04)
    var sub = I.subtitle || I.description
    var lead = sub ? fit(toks(sub), titleW, room * 0.17, (L.tall ? 25 : 19) * u, 11 * u, 650, FD, 1.2) : null
    c.fillStyle = pa.a; c.fillRect(x, y, 38 * u, 3 * u)
    setF(750, 11.5 * u, FM); line(label, x + 47 * u, y + 1 * u, titleW - 47 * u, mix(pa.a, '#ffffff', 0.48))
    withKin(kin(lt + 0.5, 0.08, 12 * u), function () { paint(title, x, y + 16 * u, 'left', '#f8fafc', pa) })
    if (lead) withKin(kin(lt + 0.5, 0.18, 12 * u), function () { paint(lead, x, y + title.h + 27 * u, 'left', '#cad8e8', pa) })
    if (cfg.source && !L.wide) {
      setF(650, 11 * u, FM); line('FONTE · WIKIPEDIA', x, L.y1 - 4 * u, titleW, '#9db1c7')
    }
  }

  function editorialBanner(pl, R, bt) {
    var cfg = pl.cfg, st = chapterAt(pl, bt), ch = cfg.chapters[st.i], u = pl.u, pa = cfg.palette
    var accent = colOf(pa, ch.accent, pa.a), x = R.x + 17 * u, y = R.y + 14 * u, w = R.w - 34 * u
    var qa = st.pre ? 0 : st.qd * pl.speed
    var asks = qa && ch.q && st.a < qa, big = pl.cfg.mode === 'explainer' || pl.cfg.mode === 'stat'
    if (asks && big) return // the question is already large on the scene: the card comes with the answer
    c.save(); if (qa && big) c.globalAlpha *= ease(prog(st.a, qa, qa + 0.25))
    var bg = grad(mix('#101827', accent, 0.14), '#0a101d', R.x, R.y, R.w, R.h)
    box(R, 12 * u, bg, A('#b2c7df', 0.26), u)
    c.fillStyle = accent; c.fillRect(x, y, 22 * u, 2 * u)
    setF(750, 12.5 * u, FM); line(ch.pill, x + 30 * u, y + u, w - 30 * u, mix(accent, '#ffffff', 0.38))
    var available = R.h - 46 * u
    var answer = asks ? ch.q : ch.title || plain(ch.html) || ch.speech
    var extra = !asks && ch.title && plain(ch.html) && plain(ch.html) !== answer && plain(ch.html) !== ch.caption ? rich(ch.html) : []
    var tk = toks(answer), step = Math.min(0.11, 0.45 * st.dur * pl.speed / tk.length), t0 = asks ? 0 : qa
    tk.forEach(function (k, i) { k.al = st.pre ? 1 : ease(prog(st.a, t0 + i * step, t0 + i * step + 0.22)); if ((/\d/.test(k.t) && !(i > 1 && /^[A-ZÀ-Ù]/.test(tk[i - 1].t)) || i && /\d/.test(tk[i - 1].t) && quantityIn(tk[i - 1].t + ' ' + k.t.replace(/[.,;:!?]+$/, '')))) k.col = 'gold' })
    var title = fit(tk, w, available * (extra.length ? 0.55 : 0.96), (pl.L.wide ? 36 : pl.L.tall ? 38 : 32) * u, 13 * u, 800, FD, 1.13)
    var slide = st.pre ? { a: 1, dy: 0 } : kin(st.a, t0, 9 * u)
    var more = extra.length ? fit(extra, w, available - title.h - 8 * u, (pl.L.tall ? 22 : 16) * u, 10 * u, 500, FD, 1.24) : null
    var ty = y + 14 * u + Math.max(0, available - title.h - (more ? more.h + 9 * u : 0)) / 2 // centred under the pill
    withKin(slide, function () {
      paint(title, x, ty, 'left', '#f8fafc', pa)
      if (more) paint(more, x, ty + title.h + 9 * u, 'left', '#d2deed', pa)
    })
    c.restore()
  }

  function draw(ctx, pl, t) {
    c = ctx; P = pl.P; BRAND = { name: pl.cfg.brand.name, logo: null }
    t = clampN(+t || 0, 0, pl.total)
    var loc = locate(pl, t), seg = loc.seg, SP = pl.speed || 1, lt = loc.lt * SP, sd = seg.dur * SP, kind = seg.kind // lt, sd: animation clock (×speed)
    c.save(); c.setTransform(ctx.canvas.width / pl.W, 0, 0, ctx.canvas.height / pl.H, 0, 0)
    try {
      backdrop(pl, t)
      var late = kind === 'provocation' || kind === 'cta', bt = late || kind === 'freeze' ? pl.bodyEnd : t
      var blurK = kind === 'provocation' ? ease(prog(lt, 0, 0.7)) : kind === 'cta' ? 1 : 0
      if (blurK < 1 && !(kind === 'intro' && pl.cfg.editorial)) {
        c.save()
        if (kind === 'freeze') { var z = 1 + 0.02 * ease(prog(lt, 0, sd)), V = pl.L.vis; c.translate(V.x + V.w / 2, V.y + V.h / 2); c.scale(z, z); c.translate(-(V.x + V.w / 2), -(V.y + V.h / 2)) }
        try { body(pl, bt, late ? pl.bodyEnd : t) } finally { c.restore() }
      }
      if (blurK > 0) blurred(pl, bt, blurK)
      if (kind === 'intro') {
        if (pl.cfg.editorial) editorialCover(pl, lt)
        else introOverlay(pl, lt + 0.5, sd + 0.5, t)
      } // starts half entered: frame 0 is the cover the apps show in the grid
      if (kind === 'freeze') {
        c.fillStyle = A('#ffffff', 0.28 * (1 - ease(prog(lt, 0, 0.35)))); c.fillRect(0, 0, pl.W, pl.H)
        var C = DATA[pl.mode] ? pl.L.chart : pl.L.vis // the verdict stamps the middle of the frozen chart, clear of the KPI cards
        if (DATA[pl.mode] || pl.mode === 'ranking') withKin(kin(lt, 0.15, 10 * pl.u), function () { verdictPill(pl, pl.W / 2, C.y + C.h * 0.5, 15 * pl.u) })
      }
      if (kind === 'provocation') provOverlay(pl, lt, sd)
      if (kind === 'cta') ctaOverlay(pl, lt, t)
      header(pl, t)
      timeline(pl, t)
      if (pl.cfg.disclaimer) disclaimer(pl)
    } finally { c.restore() }
  }

  /* ---------- zero-token fallback: a reel's script (beats) → explainer config ---------- */
  function isQuestion(s) { return /\?["»”’]?\s*$/.test(String(s || '')) } // only a final "?": "Chi…", "Come…" open plenty of Italian statements
  function isCallToAction(text) {
    return /^(?:scarica|prova(?:l[oaie])?|iscriviti|segui|seguici|scopri(?:l[oaie])?|salva|condividi|commenta|prenota|contattaci|visita|scrivi(?:ci)?|acquista|ordina(?:l[oaie])?|richiedi|partecipa|passa(?!\s+(?:da\s+\d|un[oa]?\s|il\s))|vieni|venite|assaggia(?:l[oaie])?|chiama(?:ci)?|telefona|clicca|trovaci|registrati|candidati|approfitta(?:ne)?|fissa|tagga|rispondi|ti aspettiamo|vi aspettiamo|ci trovi)(?![\wà-ù])|\blink in bio\b/i.test(str(text))
  }
  var LOOSE_END = /\s+(?:e|o|ed|di|da|del|dello|della|dei|delle|degli|dal|dalla|dall|a|al|allo|alla|ai|alle|in|nel|nella|sul|sulla|con|per|tra|fra|che|il|la|lo|l|i|gli|le|un|una|uno|più)$/i
  /** The button repeats the invitation's own words, whole when they fit. */
  function ctaButton(text) {
    var s = str(text).replace(/[.!…]+$/, '')
    if (s.length <= 28) return s
    var head = s.split(/[,;:.!?]\s| e (?=[a-zà-ù]+(?:l[oaie]|ci|ti)(?![\wà-ù]))/)[0]
    while (head.length > 28) head = head.replace(/\s*\S+$/, '')
    while (LOOSE_END.test(head)) head = head.replace(LOOSE_END, '')
    return head || 'Scopri di più'
  }
  /** What the opening line announces, for the cover's label. */
  function promoTag(text) {
    var s = ' ' + str(text) + ' '
    return /\b(?:offert[ae]|scont[oi]|promo(?:zione)?|saldi)\b/i.test(s) ? 'OFFERTA'
      : /\b(?:evento|open day|inaugura\w*|apriamo le porte|serata|degustazione|workshop)\b/i.test(s) ? 'EVENTO'
      : /\b(?:novità|(?:la|il|le|i|gli|nostr[oaie]|una?|è) nuov[oaie]|arriva(?:no)?|è arrivat[oa]|presentiamo|ti presento)(?![\wà-ù])/i.test(s) ? 'NOVITÀ' : ''
  }
  /** "Caffè Aurora: la nuova miscela" → "La nuova miscela": the header already shows the brand. */
  function withoutBrand(text, brand) {
    var s = str(text), m = s.match(/^([^:–—]{2,40})(?::| [–—-])\s+(\S.*)$/)
    return m && brand && normalizedWords(m[1]).join(' ') === normalizedWords(brand).join(' ') ? m[2].charAt(0).toUpperCase() + m[2].slice(1) : s
  }

  function fromBeats(o) {
    o = obj(o)
    var name = str(obj(o.brand).name, 28) || 'Yourv€$t'
    var bs = arr(o.beats).map(obj).filter(function (b) { return str(b.text) })
    if (!bs.length) bs = [{ text: str(o.title) || 'Il nostro video' }]
    var hook = bs.length > 1 && (!bs[0].role || bs[0].role === 'intro') ? bs[0] : null
    var last = bs[bs.length - 1]
    var ctaB = bs.length > 2 && (last.role === 'cta' || isCallToAction(last.text)) ? last : null
    var mid = bs.slice(hook ? 1 : 0, ctaB ? bs.length - 1 : bs.length), prev = null, chapters = []
    var closing = mid.length > 1 && mid[mid.length - 1].role === 'provocation' ? mid.pop() : null
    for (var i = 0; i < mid.length; i++) {
      // a question beat followed by a statement: the question is the chapter's q, the next beat its answer (scene and figure from the answer)
      var b = mid[i], q = '', text = str(b.text)
      if (isQuestion(text) && mid[i + 1] && !isQuestion(str(mid[i + 1].text))) { q = text; b = mid[++i]; text = str(b.text) }
      var scene = META[b.scene] && b.scene !== 'domanda' ? b.scene : guess(text + ' ' + str(b.visual), str(b.screen), prev), big = numberIn(text)
      prev = scene
      var ch = { accent: chapters.length % 2 ? 'b' : 'a', pill: '', title: str(b.screen, 70) || shortHeadline(text, 70), html: '', speech: (q ? q + ' ' : '') + text, scene: scene }
      if (q) ch.q = q
      if (big) ch.big = big
      chapters.push(ch)
    }
    chapters.forEach(function (ch, i) { ch.pill = chapters.length > 1 ? (i + 1) + ' DI ' + chapters.length : 'IL PUNTO' })
    var title = str(o.title, 48) || str(bs[0].screen, 48) || shortHeadline(withoutBrand(bs[0].text, name), 48)
    var promo = promoTag(title + ' ' + str(bs[0].text))
    // The recap brings back the most concrete chapter (one with a figure, else the first), not the one just heard.
    var key = chapters.filter(function (ch) { return ch.big })[0] || chapters[0]
    var recap = chapters.length > 1 ? key.title.replace(/[.!?…]+$/, '') : ''
    var provocation = closing ? { line1: promo ? 'In due parole' : 'In sintesi', line2: esc(cut(str(closing.text), 150)), speech: str(closing.text) }
      : recap ? { recap: true, line1: esc(title), line2: esc(recap), speech: 'In breve: ' + title.replace(/[.!?…:]+$/, '') + '.' }
      : { line1: 'In sintesi', line2: esc(key.title), speech: 'Tutto qui: semplice e diretto.' }
    return validate({
      format: o.format, palette: o.palette, targetSeconds: Math.min(30, 8 + 4 * chapters.length), editorial: true, mode: 'explainer', brand: { name: name }, headerSubtitle: str(o.title, 90),
      intro: { tag: promo || 'IN BREVE', title: title, subtitle: hook && str(hook.screen) !== title ? str(hook.screen, 44) : '', description: '', speech: hook ? str(hook.text) : str(bs[0].text).startsWith(title) ? '' : title },
      chapters: chapters,
      disclaimer: /yourv[e€][s$]t/i.test(name) ? undefined : false,
      provocation: provocation,
      cta: ctaB ? { compact: true, badge: 'PROSSIMO PASSO', button: str(ctaB.screen, 28) || ctaButton(ctaB.text), speech: str(ctaB.text) }
        : promo ? { compact: true, badge: promo, button: 'Scrivici', speech: 'Vuoi saperne di più? Scrivici.' }
        : { compact: true, badge: 'IN BREVE', button: 'Salva il reel', speech: 'Salva il reel per ritrovarlo.' },
    })
  }

  function briefLines(input, limit) {
    var brief = String(input || '').trim().slice(0, 12000)
    var lines = brief.split(/\r?\n+|(?<=[.!?])\s+(?=[A-ZÀ-Ü«])/).map(function (line) {
      return line.replace(/^(?:[-•]|\d+[.)])\s+/, '').trim()
    }).filter(Boolean)
    return lines.length >= 2 && (brief.length >= 100 || brief.includes('\n')) ? lines.slice(0, limit || 8) : []
  }

  // Both clients use the same query and map the returned extract to the same four acts.
  function researchURL(topic) {
    var query = str(topic, 180).replace(/^\s*(?:fammi|crea|spiegami|parlami|scrivi)\s+(?:un reel\s+)?(?:su(?:l|lla)?\s+)?/i, '')
    query = query.replace(/^(?:come funziona(?:no)?|cos[’']è|che cos[’']è|cosa (?:è|sono)|che cosa sono)\s+(?:(?:il|la|lo|i|gli|le|un|una|uno)\s+|l[’'])?/i, '').replace(/[?!]+$/, '').trim()
    if (String(topic || '').length > 180) throw new Error('Usa un argomento più breve o un brief su più righe.')
    if (!query) throw new Error('Scrivi un argomento da cercare.')
    return 'https://it.wikipedia.org/w/api.php?action=query&generator=search&gsrnamespace=0&gsrlimit=6&prop=extracts%7Cpageprops&ppprop=disambiguation&exintro=1&explaintext=1&exlimit=6&format=json&formatversion=2&origin=*&gsrsearch=' + encodeURIComponent(query)
  }

  function detailURL(config, kind) {
    var id = obj(obj(config).source).pageId
    if (!Number.isSafeInteger(id) || id < 1 || (kind !== 'articolo' && kind !== 'newsletter' && arr(obj(config).chapters).length > 2)) return ''
    return 'https://it.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exlimit=1&exsentences=10&exsectionformat=plain&format=json&formatversion=2&origin=*&pageids=' + id
  }

  function normalizedWords(value) {
    return str(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]+/g) || []
  }

  function topicWords(value) {
    var stop = 'fammi crea creare scrivi reel video spiega spiegami parlami fare come cosa della delle degli sulla sullo quale quali differenza differenze confronto vantaggi guida breve italiano sono nella nelle nello con per tra fra una uno dell dal del che piu cos funziona funzionano perche cosi tutto spiegato semplice esempi esempio secondi dettagliato'.split(' ')
    var words = normalizedWords(value)
    return Array.from(new Set(words.filter(function (w) { return (w.length >= 3 || w === 'ai' || w === 'ia') && stop.indexOf(w) < 0 })))
  }

  function shortHeadline(text, limit, source) {
    var whole = text.replace(/[.!]+$/, ''), first = whole.split(/[;:] |, (?:che|ma|mentre|dove|perché|in cui) /i)[0]
    var s = words(first) < 4 ? whole : first // two words before a colon lose the news
    if (s.length <= limit) return s
    // Too long: stop where a phrase ends. Conditions, negations and (outside encyclopedia sources) figures keep the "…", or the meaning would change.
    if ((source || !/\d/.test(s)) && !/^(?:se|quando)\s|(?:^|\s)(?:non|mai|senza|solo|gratis|scont\S*)(?=\s)/i.test(s)) {
      var m, best = '', end = /,\s|\s(?=(?:che|in cui|come|secondo|per|con|mediante|attraverso|ovvero|ossia|oppure|quali)\s|[a-zà-ù]+(?:at|ut|it|es|ost|ott)[oaie]\s(?:[a-zà-ù]+mente\s)?(?:(?:a|al|alla|da|dal|dalla|dalle|dai|in|nel|nella|per|con|come)\s|(?:all|dall|nell)['’]))/gi
      while ((m = end.exec(s)) && m.index <= limit) {
        var head = s.slice(0, m.index)
        if (head.length >= limit * 0.3 && words(head) > 3 && !LOOSE_END.test(head) && !/\s(?:tra|fra|sia)\s/i.test(head) &&
          !/\s(?:è|sono|ha|hanno|viene|vengono|si|not[oaie]|[a-zà-ù]+(?:at|ut|it|ost|ott|ess)[oaie])$/i.test(head) && // a verb left hanging
          !(m[0].charAt(0) === ',' && /^(?:come|con|oltre|per|nel|nella|in|dopo|durante|secondo)\s/i.test(head))) { best = head; if (!source) break }
      }
      if (best) return best
    }
    var out = cut(s, limit).replace(/…$/, '')
    if (out === s) return s
    while (LOOSE_END.test(out) || /[\s,](?:non|cui|è|sono|si|sia)$/i.test(out)) out = out.replace(/[\s,]+[^\s,]+$/, '')
    return out + '…'
  }

  // "L'agopuntura è una terapia nata…" → who: "l'agopuntura", what: "Una terapia nata…". Null when the sentence does not define the title.
  function definition(fact, title) {
    var m = /^((?:(?:il|lo|la|i|gli|le|un|uno|una)\s|(?:l|un)['’])?)(.{2,60}?)\s(è|sono)\s((?:(?:il|lo|la|i|gli|le|un|uno|una)\s|(?:l|un)['’]).{12,})$/i.exec(fact)
    if (!m) return null
    var who = topicWords(m[2]), of = topicWords(title), shared = who.filter(function (w) { return of.includes(w) }).length
    if (!shared || shared < Math.min(who.length, of.length)) return null
    return { ask: m[1] ? (m[3] === 'è' ? 'Cos’è ' : 'Cosa sono ') + m[1].toLowerCase() + m[2] + '?' : '', what: capFirst(m[4]) }
  }
  // What people remember: a figure, a record, a use. Plain statements come last.
  function weight(fact) {
    return (/\d/.test(fact) ? 2 : 0) + (/(?:^|\s)(?:più|prim[oaie]|unic[oaie]|maggior[ei]?|massim[oaie]|oltre|quasi|simbol[oi])(?=[\s,.])/i.test(fact) ? 2 : 0) +
      (/(?:^|\s)(?:permett|consent|serv|utilizz|usat|grazie|evit|riduc|aument|protegg)/i.test(fact) ? 1 : 0)
  }

  // An encyclopedic sentence made sayable: no parentheses or "detto anche …" asides, cut at a clause within `max` words.
  function sayable(text, max) {
    var s = String(text || '').replace(/\s*\([^()]{0,300}\)/g, '')
      .replace(/\s+([,.;:])/g, '$1').replace(/\s+/g, ' ').trim()
      .replace(/,\s(?:(?:anche|spesso|comunemente|talvolta)\s)?(?:(?:dett|chiamat|conosciut|not|denominat)[oaie]|acronimo|sigla|in sigla)\s[^.;:]{2,160}?,\s(?=(?:è|sono|era|erano|fu|furono)\s)/i, ' ')
      .replace(/,\s(?:acronimo|sigla|in sigla|abbreviat[oaie])\s[^.;:]{2,160}?,\s(?=[a-zà-ù]+\s)/i, ' ')
    var w = s.split(' ')
    if (w.length > max) {
      var head = w.slice(0, max).join(' ')
      // Cut at the last clause break that keeps a verb, so the line never ends on a bare subject.
      var at = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(': '), head.lastIndexOf(' e '))
      var verb = /\s(?:è|sono|era|erano|fu|ha|hanno|si|può|possono|viene|vengono)\s/
      var good = function (k) { return k > head.length * 0.45 && verb.test(head.slice(0, k) + ' ') }
      if (!good(at)) at = Math.max.apply(0, [' che ', ' in cui ', ' come ', ' secondo ', ' per ', ' con ', ' da parte ', ' mediante ', ' durante '].map(function (x) { return head.lastIndexOf(x) }))
      s = good(at) ? head.slice(0, at) : head
      s = s.replace(/[,;:\s]+$/, '').replace(/\s+(?:e|o|ed|di|da|del|della|dei|delle|degli|a|al|alla|in|nel|nella|con|per|tra|fra|che|il|la|lo|l|i|gli|le|un|una|uno|più)$/i, '')
    }
    s = s.replace(/[,;:\s]+$/, '')
    return s ? s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?…]$/.test(s) ? '' : '.') : ''
  }

  function hashtagsFor(title, brand) {
    var tag = function (s) { return normalizedWords(s).join('') }
    var tags = (words(title) <= 3 ? [tag(title)] : topicWords(title).filter(function (w) {
      return w.length >= 4 && !/^\d|(?:are|ere|ire)$|^(?:nuov[aeio]|ogni|solo|quando|perche)$/.test(w)
    }).slice(0, 3)).concat(tag(String(brand || '').replace(/€/g, 'e').replace(/\$/g, 's'))) // "Yourv€$t" is #yourvest
    return Array.from(new Set(tags.filter(function (t) { return t.length >= 3 && t.length <= 30 }))).slice(0, 4).map(function (t) { return '#' + t })
  }

  function researchedDraft(kind, title, facts, config, brand, seed, question) {
    var pick = Math.abs(Math.floor(num(seed, 0)))
    var call = config.source ? ['Salva il post per ritrovarlo quando ti serve.', 'Ti è stato utile? Condividilo con chi ne ha bisogno.', 'Seguici per altri contenuti come questo.'][pick % 3]
      : ['Vuoi saperne di più? Scrivici in privato.', 'Hai una domanda? Scrivila nei commenti.', 'Mandalo a chi potrebbe averne bisogno.'][pick % 3]
    var ownCall = !config.source && facts.length > 2 && isCallToAction(facts[facts.length - 1])
    if (ownCall) {
      call = facts[facts.length - 1]
      facts = facts.slice(0, -1)
    }
    var slides, posts, script = [], topics = [isQuestion(question) ? question : title + ': cosa sapere', title + ' in parole semplici', title + ' in breve']
    // Keep the definition first, vary the angle without shuffling dependent sentences.
    var all = facts, alt = ''
    if (!config.source && facts.length > 1 && shortHeadline(withoutBrand(facts[0], brand), 70) === title && facts[0].length <= 90) facts = facts.slice(1)
    if (!config.source) { // other openings, made only of what the person wrote
      alt = shortHeadline(facts.filter(function (x) { return /\d/.test(x) })[0] || facts[facts.length > 1 ? 1 : 0], 70)
      var base = title.replace(/\?+$/, '')
      topics = [title, alt !== title ? alt : base + ': ecco i dettagli', base + (facts.length > 2 ? ': ' + facts.length + ' cose da sapere' : ', in breve')]
    }
    var variant = Math.abs(Math.floor(num(seed, 0))) % topics.length
    var titles = topics.slice(variant).concat(topics.slice(0, variant))
    if (alt && alt !== title && titles[0] === alt) facts = all.filter(function (x) { return shortHeadline(x, 70) !== alt }) // the news goes back into the text
    // A person's own lines all stay in the post, as a list when they are short; from a source, the first three are enough.
    var short = facts.length > 2 && facts.every(function (x) { return x.length <= 90 })
    var body = config.source ? facts.slice(0, 3).join('\n\n')
      : short ? facts.map(function (x) { return '• ' + x.replace(/[.;]$/, '') }).join('\n') : facts.slice(0, 8).join('\n\n')
    // An encyclopedia sentence is too long for a slide; the person's own lines are never cut.
    var brief = function (max) { return config.source ? facts.map(function (x) { return sayable(x, max) }).filter(Boolean) : facts }
    switch (kind) {
      case 'articolo': {
        var sections = [facts[0]]
        for (var i = 1; i < facts.length; i += 2) {
          var fact = facts[i]
          var heading = /\b(?:1[5-9]|20)\d{2}\b/.test(fact) ? 'Le tappe principali'
            : /\d/.test(fact) ? 'I dati in dettaglio'
            : /\b(?:ad esempio|per esempio|come nel caso)\b/i.test(fact) ? 'Un esempio concreto'
            : /\b(?:grazie a|permette|consente|serve a)\b/i.test(fact) ? 'Le applicazioni'
            : ''
          if (heading && !sections.includes(heading)) sections.push(heading)
          sections.push(facts.slice(i, i + 2).join(' '))
        }
        body = sections.join('\n\n')
        break
      }
      case 'newsletter':
        body = ['Ciao,', 'Il tema di oggi è «' + title + '».'].concat(facts.slice(0, 4), [call, 'A presto,\nIl team ' + brand]).join('\n\n')
        call = ''
        break
      case 'caption':
        if (!config.source) break // the person's own lines, all of them
        body = sayable(facts[0], 30)
        if (facts[1] && words(body) < 25 && words(body + ' ' + facts[1]) <= 60) body += ' ' + facts[1]
        break
      case 'carosello':
        slides = [titles[0]].concat(brief(26).slice(0, 5), [call])
        call = ''
        break
      case 'thread':
        posts = [titles[0]]
        brief(30).slice(0, 5).forEach(function (fact) {
          if (fact.length <= 240) posts.push(fact)
          else {
            while (fact.length > 240) {
              var split = fact.lastIndexOf(' ', 230)
              if (split < 80) split = 230
              posts.push(fact.slice(0, split) + ' …')
              fact = '… ' + fact.slice(split).trimStart()
            }
            posts.push(fact)
          }
        })
        break
      case 'storia':
        script = [{ label: 'HOOK', seconds: 4, text: titles[0] }]
          .concat(brief(20).filter(function (x) { return x !== titles[0] }).slice(0, 3).map(function (text) {
            return { label: 'VALORE', seconds: Math.max(5, Math.ceil(words(text) / 2.7)), text: text }
          }), [{ label: 'CTA', seconds: 5, text: ownCall ? call : 'Hai una domanda? Scrivila nel box qui sotto.' }])
        call = ''
        break
      case 'reel': {
        var timeline = plan(config)
        script = timeline.speech.map(function (line, i, lines) {
          var end = lines[i + 1] ? lines[i + 1].at : timeline.total
          return { label: { intro: 'HOOK', chapter: 'VALORE', provocation: 'CHIUSURA', cta: 'CTA' }[line.kind],
            seconds: (Math.round(end * 10) - Math.round(line.at * 10)) / 10, text: line.text }
        })
        call = ''
        break
      }
    }
    var tags = kind === 'articolo' || kind === 'newsletter' || kind === 'thread' ? [] : hashtagsFor(title, brand)
    return { titles: titles, body: body, slides: slides, posts: posts, script: script, cta: call, hashtags: tags }
  }

  function fromBrief(topic, opts) {
    opts = obj(opts)
    var lines = briefLines(topic, opts.kind === 'articolo' || opts.kind === 'newsletter' ? 40 : 8)
    if (!lines.length) {
      if (String(topic || '').length > 180) throw new Error('Dividi il brief in più righe oppure inserisci un argomento breve.')
      // a finance reel: the knowledge base explains it better than the first lines of an encyclopedia entry
      if ((opts.kind || 'reel') === 'reel' && /yourv[e€][s$]t/i.test(str(obj(opts.brand).name)) && pickTopic(topic)) {
        var kb = fromTopic(topic, opts), k = kb.config
        kb.config = validate(Object.assign({}, k, opts.palette ? { palette: opts.palette } : {}, DATA[k.mode] ? {} : { // about 30 seconds, same look as the other reels
          editorial: true, chapters: k.mode === 'explainer' ? k.chapters.slice(0, 3) : k.chapters, cta: Object.assign({}, k.cta, { compact: true, features: [], subtitle: '' }),
        }))
        return { config: kb.config, draft: kb.draft, facts: kb.config.chapters.map(function (ch) { return ch.speech }) }
      }
      var guide = /yourv[e€][s$]t/i.test(str(obj(opts.brand).name)) ? null : pickGuide(topic) // everyday businesses: ready advice, no network
      return guide && fromGuide(guide, topic, opts)
    }
    var title = shortHeadline(withoutBrand(lines[0], str(obj(opts.brand).name, 28)), 70)
    var config = fromBeats(Object.assign({}, opts, {
      title: title, beats: lines.slice(0, 8).map(function (text) { return { text: text } })
    }))
    var brand = str(obj(opts.brand).name, 28) || 'Studio'
    var draft = researchedDraft(opts.kind || 'reel', title, lines, config, brand, opts.seed)
    return { config: config, facts: lines, draft: draft }
  }

  function fromResearch(topic, response, opts) {
    if (obj(response).error) throw new Error('Wikipedia non ha completato la ricerca. Riprova tra poco.')
    opts = obj(opts)
    var stems = function (v) { return topicWords(v).map(function (w) { return w.length > 3 ? w.replace(/[aeio]$/, '') : w }) }
    var terms = stems(topic), pages = arr(obj(obj(response).query).pages).map(obj)
    var candidates = pages.map(function (p) {
      var title = str(p.title, 150), titleWords = stems(title), extract = str(p.extract, 4500)
      var acronym = 0, hits = terms.filter(function (w) { return titleWords.includes(w) }).length
      // "ETF" → "Exchange-traded fund, in sigla ETF"
      if (!hits && terms.length === 1 && new RegExp('(?:sigla|acronimo|abbreviat[oa]|dett[oa])\\s(?:in\\s|anche\\s|di\\s)*' + terms[0] + '(?![a-z])', 'i').test(extract.slice(0, 250))) hits = 1, acronym = 1
      if (!Number.isSafeInteger(p.pageid) || p.pageid < 1 || !hits || Object.prototype.hasOwnProperty.call(obj(p.pageprops), 'disambiguation')) return null
      var coverage = stems(extract + ' ' + title)
      if (terms.filter(function (w) { return coverage.includes(w) }).length < Math.max(1, Math.ceil(terms.length * 0.5))) return null
      var prose = String(p.extract || '').slice(0, 4500).split(/\n+/).filter(function (part) {
        return /[.!?]/.test(part) && !/^\s*(?:=|[*•])/u.test(part)
      }).join(' ')
      // Wikipedia pronunciation and transliteration notes contain sentence breaks (e.g. "lett.").
      // Strip only these notes before splitting, keeping contextual facts such as dates.
      prose = prose.replace(/\s*\((?:AFI\b|IPA\b|pronuncia\b|lett\.|traslitterazione\b)[^()]{0,300}\)/gi, '')
      prose = prose.replace(/(^|[\s(])(St|Dr|Prof|Sig|ca|cfr|es|[A-Z])\.(?=\s\S)/g, '$1$2\u2024') // "St. John" is not the end of a sentence
      var sentences = prose.replace(/\s+/g, ' ').match(/[^.!?]*(?:[.!?](?!\s|$)[^.!?]*)*[.!?](?=\s|$)/g) || []
      var unique = Array.from(new Set(sentences.map(function (x) { return x.replace(/\u2024/g, '.').trim() }).filter(function (x, i) {
        return x.length >= 32 && x.length <= (i ? 310 : 600) && // the first sentence is the definition, long or not
           !/^(?:[.!?]|[a-zà-ù]+[\s)])/.test(x) // a lowercase word first is the tail of a broken sentence
      })))
      if (!unique.length) return null
      var exact = terms.join(' ') === titleWords.join(' ')
      var scored = unique.map(function (fact) {
        var inFact = stems(fact)
        var phrase = (' ' + normalizedWords(fact).join(' ') + ' ').includes(' ' + topicWords(topic).join(' ') + ' ')
        return { text: fact, hits: terms.filter(function (w) { return inFact.includes(w) }).length, phrase: phrase }
      }).sort(function (a, b) { return b.hits - a.hits || Number(b.phrase) - Number(a.phrase) })
      var titleComplete = hits === terms.length
      if (!titleComplete && scored[0].hits < Math.ceil(terms.length * 0.67)) return null
      var facts = (titleComplete ? unique : scored.map(function (f) { return f.text })).slice(0, opts.kind === 'articolo' ? 16 : 8)
      return { title: title, id: p.pageid, facts: facts, titleComplete: titleComplete,
        rank: (exact ? 10 : 0) + acronym + hits / terms.length * 5 + scored[0].hits / terms.length * 2 + hits / titleWords.length - num(p.index, 1) * 0.3 - (num(p.index, 1) > 1 && /\sè (?:un|una) (?:comune|località|frazione|film|album|singolo|romanzo|serie)\s/.test(extract.slice(0, 200)) ? 12 : 0) } // "carbonara" is the dish, not the film or the village
    }).filter(Boolean).sort(function (a, b) { return b.rank - a.rank })
    var source = candidates[0]
    if (!source) throw new Error('Non ho trovato una fonte pertinente e abbastanza completa. Scrivi il titolo e, sotto, due o tre cose vere sulla tua attività, una per riga: le trasformo in un contenuto.')
    var brand = str(obj(opts.brand).name, 28) || 'Studio'
    var subject = str(topic, 48) || source.title
    var title = source.titleComplete ? source.title : subject.charAt(0).toUpperCase() + subject.slice(1)
    var picked = [], budget = 56
    var spokenFacts = source.facts.map(function (fact, i) {
      // Remove asides that break spoken cadence; only the lead (always used) is cut at a clause.
      return sayable(fact, i ? 999 : 28)
    })
    var leans = /^(?:(?:il|la|i|le|lo|gli)\s)?(?:loro|su[oae]|suoi|quest[oaie]|quell[oaie]|tal[ei]|ess[oaie]|ciò|infatti|inoltre|\S+ inoltre|tuttavia|però|[a-zà-ù]+(?:at|ut)[oaie]\s(?:da|dal|dalla|nel|nella))\s/i
    var clipped = function (fact, i) { return (i > 0 || !source.titleComplete) && (/^(?:se|oltre|nonostante)\s/i.test(fact) || /…$/.test(shortHeadline(fact, 70, true))) }
    var order = spokenFacts.map(function (_, i) { return i }).sort(function (a, b) { return a && b ? weight(spokenFacts[b]) - weight(spokenFacts[a]) || a - b : a - b })
    ;[false, true].forEach(function (lax) { order.forEach(function (i) {
      var fact = spokenFacts[i] // sentences whose headline would be cut only when nothing better is left
      if (lax ? picked.length > 1 || !clipped(fact, i) : clipped(fact, i)) return
      if (leans.test(fact) && !(source.titleComplete && picked.some(function (f) { return f.i === i - 1 }))) return
      var text = fact.replace(/^(?:Inoltre|Infatti),?\s+/i, '')
      text = text.charAt(0).toUpperCase() + text.slice(1)
      var count = words(text), terms = topicWords(text)
      var repeat = picked.some(function (previous) {
        var old = topicWords(previous.text)
        return old.filter(function (w) { return terms.includes(w) }).length >= 0.72 * Math.min(old.length, terms.length)
      })
      if (!picked.length || count <= Math.min(22, budget) && !repeat && picked.length < 3) {
        picked.push({ i: i, text: text })
        budget -= count
      }
    }) })
    var reelFacts = picked.sort(function (a, b) { return a.i - b.i }).map(function (f) { return f.text })
    if (reelFacts.length === 1) {
      var second = spokenFacts.slice(1).map(function (fact) { return sayable(fact, 20) }).filter(function (fact) { return fact !== reelFacts[0] && words(fact) <= budget + 4 })
        .sort(function (a, b) { return words(a) - words(b) })[0]
      if (second) reelFacts.push(second)
    }
    var previous
    var labels = ['Cos’è', 'Il dettaglio', 'Da sapere']
    var plainTitle = title.replace(/[.!?]+$/, '')
    var def = definition(reelFacts[0], title), ownWords = str(topic, 80)
    var question = isQuestion(ownWords) ? capFirst(ownWords) : def && def.ask && !(opts.seed % 2) ? def.ask : plainTitle + (opts.seed % 2 ? ': cosa c’è da sapere.' : ', in 30 secondi.')
    var config = validate({
      format: opts.format, mode: 'explainer', brand: { name: brand }, palette: opts.palette, targetSeconds: Math.min(30, 12 + 6 * reelFacts.length), editorial: true,
      source: { pageId: source.id, title: source.title }, headerSubtitle: title,
      intro: { title: title, subtitle: 'Spiegato in 30 secondi', tag: 'IN BREVE', speech: question },
      chapters: reelFacts.map(function (text, i) {
        var scene = guess(title + ' ' + text, '', previous)
        previous = scene
        var headline = shortHeadline((!i && def ? def.what : text).replace(/^Ess[oaie]\s+(\S)/, function (_, x) { return x.toUpperCase() }), 70, true)
        return { title: headline,
          speech: text, scene: scene, pill: labels[i], accent: i % 2 ? 'b' : 'a' }
      }),
      provocation: { recap: true, line1: 'Da ricordare', line2: esc(shortHeadline(reelFacts[0], 96, true)), speech: reelFacts.length > 1 ? 'Ecco i punti da ricordare.' : 'Ecco il punto da ricordare.' },
      cta: { compact: true, badge: 'FONTE · WIKIPEDIA', subtitle: source.title, button: 'Salva il reel', speech: 'Salva il reel per ritrovarlo.' },
      disclaimer: /yourv[e€][s$]t/i.test(brand) ? undefined : false,
    })
    var draft = researchedDraft(opts.kind || 'reel', title, source.facts, config, brand, opts.seed, question)
    draft.sourceURL = 'https://it.wikipedia.org/?curid=' + source.id
    return { config: config, facts: source.facts, draft: draft }
  }

  function validateDirection(input, evidence) {
    var value = typeof input === 'string' ? JSON.parse(input) : input
    if (!str(obj(obj(value).intro).title) || !arr(obj(value).chapters).some(function (chapter) {
      var c = obj(chapter)
      return str(c.speech) || str(c.html) || str(c.text)
    })) throw new Error('La regia è incompleta: servono un titolo e almeno una scena con contenuto.')
    var verified = evidence ? validate(evidence) : {}, intro = obj(value.intro), cta = obj(value.cta), prov = obj(value.provocation), prevLay = ''
    var chapters = arr(value.chapters).map(obj).filter(function (ch) { return str(ch.title) || str(ch.speech) || str(ch.html) || str(ch.text) || str(ch.caption) }).map(function (ch) {
      ch = Object.assign({}, ch)
      if (ch.layout && ch.layout === prevLay) delete ch.layout // same composition twice: the engine picks another
      prevLay = ch.layout || ''
      if (ch.html && norm(str(ch.title)).indexOf(norm(plain(ch.html))) === 0) delete ch.html // the title is not said twice
      return ch
    })
    if (!DATA[value.mode] && value.mode !== 'ranking') chapters = chapters.slice(0, 5) // about 30 seconds
    return validate(Object.assign({}, value, {
      source: verified.source,
      editorial: true,
      targetSeconds: verified.targetSeconds || Math.min(30, 12 + 4 * chapters.length),
      chapters: chapters,
      provocation: str(prov.line1) || str(prov.line2) ? prov : { recap: true, line1: esc(str(intro.title)), speech: 'In breve: ' + str(intro.title) + '.' },
      intro: Object.assign({}, intro, { speech: str(intro.speech) || str(intro.description) || str(intro.title) }),
      cta: Object.assign({}, cta, { compact: cta.compact === true || arr(cta.features).length < 4 })
    }))
  }

  /** The page ships with one clock. Recorded audio drives frames; local TTS can hold a scene until its line ends. */
  function mountStandalone(config, options) {
    var p = plan(config, options)
    var canvas = document.querySelector('canvas'), ctx = canvas.getContext('2d')
    var audio = document.getElementById('voice-track'), embedded = audio.hasAttribute('src') || !!audio.querySelector('source')
    var play = document.getElementById('play'), mute = document.getElementById('mute'), cc = document.getElementById('cc')
    var seek = document.getElementById('seek'), caption = document.getElementById('caption')
    var status = document.getElementById('status'), clock = document.getElementById('clock')
    var synth = window.speechSynthesis, audioRate = options.audioRate || 1
    var at = 0, last = 0, frame = 0, running = false, voiced = !options.silent, captions = false
    var utterance, cue, speechTime = 0, audioEnded = false, starting = false, serial = 0

    function localVoice() {
      if (!synth || typeof SpeechSynthesisUtterance !== 'function') return null
      var voices = synth.getVoices().filter(function (v) { return v.localService && /^it(?:[-_]|$)/i.test(v.lang) })
      return voices.sort(function (a, b) {
        function score(v) { return (/premium|neural|natural|enhanced|migliorat/i.test(v.name + ' ' + v.voiceURI) ? 4 : 0) + (v.default ? 1 : 0) }
        return score(b) - score(a)
      })[0] || null
    }
    function stopSpeech() {
      if (utterance) { utterance.onend = utterance.onerror = null; synth.cancel(); if (synth.paused) synth.resume(); utterance = null }
      cue = null
    }
    function speechAt(time) { return p.speech.find(function (line) { return line.at <= time && time < line.end }) }
    function speak(line, voice) {
      if (cue === line) return
      stopSpeech()
      cue = line
      speechTime = 0
      var reading = new SpeechSynthesisUtterance(line.text)
      reading.lang = voice.lang
      reading.voice = voice
      reading.rate = p.speed * 0.96
      reading.onend = function () { if (utterance === reading) utterance = null }
      reading.onerror = function () {
        if (utterance !== reading) return
        utterance = null
        status.textContent = 'Voce locale interrotta. Il reel continua con i sottotitoli.'
        if (!captions) { captions = true; cc.setAttribute('aria-pressed', 'true') }
      }
      utterance = reading
      synth.speak(reading)
    }
    function stamp(t) {
      var seconds = Math.floor(t)
      return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
    }
    function drawFrame() {
      draw(ctx, p, at)
      seek.value = at
      seek.setAttribute('aria-valuetext', stamp(at) + ' di ' + stamp(p.total))
      clock.textContent = stamp(at) + ' / ' + stamp(p.total)
      var current = captions && speechAt(at), text = current ? current.text : ''
      if (caption.textContent !== text) caption.textContent = text
      caption.hidden = !text
    }
    function buttons() {
      play.textContent = running || starting ? 'Pausa' : at >= p.total ? 'Riguarda' : voiced ? 'Riproduci con voce' : 'Riproduci'
      mute.setAttribute('aria-pressed', String(!voiced))
    }
    function pause() {
      serial++
      running = starting = false
      cancelAnimationFrame(frame)
      if (embedded) audio.pause()
      if (utterance) synth.pause()
      buttons()
    }
    function move(time) {
      at = clampN(time, 0, p.total)
      stopSpeech()
      if (embedded && Number.isFinite(audio.duration)) {
        audio.currentTime = Math.min(audio.duration, at * audioRate)
        audioEnded = audio.currentTime >= audio.duration
      }
      var line = !embedded && voiced && localVoice() && speechAt(at)
      if (line) at = line.at
      if (embedded && running && !audioEnded && audio.paused) void start()
      buttons()
      drawFrame()
    }
    function tick(now) {
      if (!running) return
      var dt = Math.min(0.12, (now - last) / 1000)
      last = now
      if (embedded && !audioEnded) {
        at = audio.currentTime / audioRate
      } else {
        var voice = !embedded && voiced ? localVoice() : null
        var line = voice && speechAt(at)
        if (line) speak(line, voice)
        var next = at + dt
        if (line && utterance) {
          speechTime += dt
          if (speechTime < Math.max(12, (line.end - line.at) * 3)) {
            next = Math.min(next, Math.max(at, line.end - 0.04))
          } else {
            stopSpeech()
            next = Math.max(next, line.end)
            status.textContent = 'Voce locale interrotta. Il reel continua.'
          }
        }
        at = next
      }
      if (at >= p.total - 0.001) {
        at = p.total
        pause()
        stopSpeech()
      } else {
        frame = requestAnimationFrame(tick)
      }
      drawFrame()
    }
    async function start() {
      if (at >= p.total) move(0)
      var ticket = ++serial
      starting = true
      buttons()
      if (embedded && !audioEnded) {
        audio.preservesPitch = true
        audio.playbackRate = audioRate
        audio.muted = !voiced
        try { await audio.play() } catch (error) {
          if (ticket !== serial) return
          pause()
          status.textContent = 'Audio non avviato. Tocca Riproduci per riprovare.'
          return
        }
      } else if (!embedded && voiced) {
        var voice = localVoice(), line = speechAt(at)
        if (voice && utterance) synth.resume()
        else if (voice && line) speak(line, voice)
        else if (!voice) {
          status.textContent = 'Voce italiana locale non disponibile. I sottotitoli sono attivi.'
          captions = true
          cc.setAttribute('aria-pressed', 'true')
        }
      }
      if (ticket !== serial) return
      starting = false
      running = true
      last = performance.now()
      buttons()
      frame = requestAnimationFrame(tick)
    }
    audio.addEventListener('ended', function () { at = Math.min(p.total, audio.currentTime / audioRate); audioEnded = true })
    function audioFailed() {
      embedded = false
      status.textContent = 'Traccia non leggibile. Puoi usare la voce italiana del dispositivo.'
      buttons()
    }
    audio.addEventListener('error', audioFailed)
    var trackSource = audio.querySelector('source')
    if (trackSource) trackSource.addEventListener('error', audioFailed)
    play.onclick = function () { if (running || starting) pause(); else void start() }
    document.getElementById('restart').onclick = function () { pause(); move(0); void start() }
    mute.onclick = function () {
      voiced = !voiced
      if (embedded) audio.muted = !voiced
      else stopSpeech()
      buttons()
    }
    cc.onclick = function () { captions = !captions; cc.setAttribute('aria-pressed', String(captions)); drawFrame() }
    seek.max = p.total
    seek.oninput = function () { move(Number(seek.value)) }
    seek.onchange = function () { seek.value = at }
    window.addEventListener('pagehide', function () { pause(); stopSpeech() })
    buttons()
    drawFrame()
  }

  function standaloneHtml(engine, cfg, title, speed, format, settings) {
    cfg = validate(cfg)
    var o = obj(settings), options = { speed: speed, durations: o.durations, audioRate: o.audioRate, silent: o.silent === true }
    var p = plan(Object.assign({}, cfg, { format: format || cfg.format }), options)
    function json(v) { return JSON.stringify(v).replace(/</g, '\\u003c') }
    function attr(v) { return String(v).replace(/[&<>"]/g, function (x) { return '&#' + x.charCodeAt(0) + ';' }) }
    var source = p.cfg.source, t = attr(title || p.cfg.intro.title || 'Reel')
    var attribution = source ? '<a href="https://it.wikipedia.org/?curid=' + source.pageId + '">Fonte · ' + attr(source.title) + '</a>' : ''
    var disclosure = o.aiVoice ? '<p class="disclosure">Voce generata con l’IA.</p>' : ''
    var voice = /^data:audio\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(o.audio || '') ? ' src="' + o.audio + '"' : ''
    return `<!doctype html>
<html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${t}</title>
<style>
*{box-sizing:border-box}html{color-scheme:dark}body{margin:0;min-height:100svh;display:grid;place-items:center;background:#090e17;color:#eef3fa;font:500 14px system-ui,sans-serif}
main{width:min(100%,48rem);display:grid;justify-items:center;gap:12px;padding:12px}.stage{position:relative;width:min(100%,max(13rem,calc((100svh - 10rem) * ${p.W / p.H})));overflow:hidden;border-radius:16px;background:#050811}
canvas{display:block;width:100%;height:auto}.caption{position:absolute;inset:auto 7% 3%;margin:0 auto;width:fit-content;max-width:86%;padding:.45em .7em;border-radius:.5em;background:#070c16ee;color:white;text-align:center;font-size:clamp(.85rem,2.4vw,1.35rem);line-height:1.35;pointer-events:none}
.controls{width:min(100%,36rem);display:grid;gap:9px}.seek,.buttons{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.seek input{flex:1;min-width:7rem;accent-color:#5eead4}.seek output{font-variant-numeric:tabular-nums;color:#c5d3e2}
button{min-height:44px;background:#192638;color:#eef3fa;font:inherit;border:1px solid #415470;border-radius:9px;padding:6px 12px;cursor:pointer}#play{background:#d6fff5;color:#09241e;border-color:transparent;font-weight:700}
button[aria-pressed=true]{border-color:#5eead4;color:#a6fdec}a{color:#a5e5f7;overflow-wrap:anywhere}#status{margin:0;color:#d4e0ee}#status:empty{display:none}.disclosure{margin:0;color:#c5d3e2}:focus-visible{outline:2px solid #5eead4;outline-offset:3px}
</style>
<body><main><div class="stage"><canvas width="${p.W}" height="${p.H}" role="img" aria-label="${t}"></canvas><p class="caption" id="caption" hidden></p></div>
<div class="controls"><div class="seek"><input id="seek" type="range" min="0" step="0.05" value="0" aria-label="Posizione nel reel"><output id="clock"></output></div>
<div class="buttons"><button id="play" type="button">Riproduci</button><button id="restart" type="button">Ricomincia</button><button id="mute" type="button" aria-pressed="false">Silenzia</button><button id="cc" type="button" aria-pressed="false">Sottotitoli</button></div>
<p id="status" role="status"></p>${attribution}${disclosure}</div>
<audio id="voice-track" preload="auto"${voice}><!--reel-voice--></audio>
</main><script>${engine.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\x21--')}</script>
<script>VideoEngine.mountStandalone(${json(p.cfg)},${json(options)})</script></body></html>`
  }

  /* ---------- zero-AI generator: a topic → VIDEO_CONFIG + post draft (built-in knowledge base, real maths, no network) ---------- */
  /* Points: [question, answer title, answer text, scene?, big?]: every chapter asks a short question, then shows and says the answer
     (never "chiediti", "dipende", "verifica tu"). In texts {a:…} {b:…} {g:…} become hl-a / hl-b / hl-gold. '#' in titles = number of points.
     k: keywords (normalized, matched word by word in any order, typo tolerant); a leading '~' halves the weight of a generic word.
     Facts are general and conservative: no advice, no promised returns; figures that are not law are computed examples. */
  var KB = [
    { id: 'distacc', n: 'ETF a distribuzione o ad accumulo', k: ['distribuz', 'accumul', 'dividendi reinvestiti'], m: 'explainer', s: 'ETF • GUIDA BASE', tax: 1,
      v: ['DISTRIBUZIONE vs ACCUMULO', 'STESSO ETF, DUE VERSIONI', 'DIVIDENDI: INCASSI O REINVESTI?'],
      h: ['ETF a distribuzione o ad accumulo: la differenza in 30 secondi.', 'Stesso ETF, due versioni: cambia tutto sui dividendi.', 'I dividendi del tuo ETF: li incassi o lavorano per te?'],
      p: [['Distribuzione o accumulo: cosa cambia?', 'Cambia dove finiscono i dividendi.', 'Stesso indice, due versioni: o {a:li incassi}, o {b:restano nel fondo}.', 'confronto'],
        ['Cosa fa un ETF a distribuzione?', 'Ti versa i dividendi sul conto.', 'A {a:distribuzione} li incassi periodicamente e paghi subito il {g:26%} su ciò che ricevi.', 'distribuzione', '26%'],
        ['E uno ad accumulo?', 'Reinveste i dividendi da solo.', 'Ad {b:accumulo} restano nel fondo: le tasse le paghi {g:solo alla vendita}, sul guadagno.', 'accumulo'],
        ['Perché nel tempo pesa?', 'Per l’interesse composto.', 'Reinvestire significa che {g:i dividendi producono altri rendimenti}, e le tasse arrivano dopo.', 'interesse'],
        ['A cosa serve l’uno e a cosa l’altro?', 'Rendita oggi o crescita domani.', 'La {a:distribuzione} dà un’entrata periodica; l’{b:accumulo} fa crescere il capitale e rimanda le tasse.', 'obiettivo']],
      x: 'Un ETF a distribuzione ti versa i proventi, già tassati; la versione ad accumulo li reinveste e rimanda le tasse alla vendita.',
      r: [['Sai quali dei tuoi ETF {a:distribuiscono}?', 'E quante tasse hai pagato {g:quest’anno} sui proventi?'], ['Incassare fa piacere.', 'Ma sai quanto ti {g:costa} in tasse ogni anno?']],
      t: ['#ETF', '#dividendi', '#investire'] },
    { id: 'ter', n: 'TER e costi dei fondi', k: ['ter', 'spese correnti', 'costo annuo', 'costi etf', 'costi fondo', 'commissioni fondo'], m: 'race', calc: 'ter', s: 'COSTI • ESEMPIO',
      v: ['IL COSTO CHE NON VEDI', 'TER BASSO vs TER ALTO', 'QUANTO TI COSTA DAVVERO?'],
      h: ['Un punto di TER sembra niente. Su vent’anni no.', 'Il TER non lo paghi con un bonifico: lo paghi in rendimento.', 'Stesso mercato, stessi anni: cambia solo il costo.'],
      p: [['Cos’è il TER?', 'Il costo annuo del fondo.', 'È una {a:percentuale} che non arriva come addebito: si sottrae dal rendimento.', 'commissioni'],
        ['Si paga anche quando il mercato scende?', 'Sì, ogni anno.', 'Anche negli anni negativi: {g:ogni anno}, su tutto il capitale.', 'calo'],
        ['Perché il tempo lo moltiplica?', 'Perdi anche il rendimento futuro.', 'Quello che paghi in costi {b:non cresce più}: su vent’anni diventa {g:migliaia di euro}.', 'interesse'],
        ['Quanto costa un ETF rispetto a un fondo attivo?', 'Spesso molto meno.', 'Molti {a:ETF} su indici ampi costano meno dello 0,3% l’anno; tanti {b:fondi attivi} superano l’1,5%.', 'commissioni']],
      r: [['Conosci il TER', 'di {g:ogni fondo} che hai in portafoglio?'], ['Non è il mercato a pesare di più.', 'Sono i {g:costi} che non guardi.']],
      t: ['#TER', '#ETF', '#costi'] },
    { id: 'composto', n: 'interesse composto', k: ['interesse composto', 'compost', 'palla di neve', 'capitalizzazione', 'interessi sugli interessi'], m: 'growth', calc: 'comp', s: 'INTERESSE COMPOSTO • ESEMPIO',
      v: ['L’INTERESSE COMPOSTO', 'LA PALLA DI NEVE', 'IL TEMPO CHE LAVORA'],
      h: ['Perché i primi dieci anni sembrano inutili (e non lo sono).', 'Interesse composto: il guadagno che genera altro guadagno.', 'Non conta solo quanto metti. Conta per quanto tempo.'],
      p: [['Cos’è l’interesse composto?', 'Interessi che producono altri interessi.', 'Ogni anno il rendimento si somma al capitale e {g:l’anno dopo rende anche lui}.', 'interesse'],
        ['Perché all’inizio sembra poco?', 'Perché lavora su cifre piccole.', 'Nei primi anni la curva è piatta: conta quasi solo {a:quello che metti}.', 'crescita'],
        ['Quando si vede davvero?', 'Dopo molti anni: la curva si piega.', 'Esempio ipotetico al 5%: {a:10.000 €} diventano circa {b:16.300 €} in 10 anni e {g:43.200 €} in 30.', 'tempo', '× 4,3'],
        ['Funziona anche contro di te?', 'Sì: con costi e debiti.', 'Commissioni e debiti si compongono allo stesso modo: {g:contro di te}.', 'commissioni']],
      r: [['Il tempo non si recupera.', 'Da quanto lo stai lasciando {g:fermo}?'], ['Non serve un colpo di fortuna.', 'Serve {g:tempo}. Lo stai usando?']],
      t: ['#interessecomposto', '#investire', '#lungoperiodo'] },
    { id: 'pac', n: 'PAC, piano di accumulo', k: ['pac', 'piano di accumulo', 'versamenti mensili', 'investire ogni mese', '~al mese'], m: 'growth', calc: 'pac', s: 'PAC • ESEMPIO',
      v: ['IL PAC IN 30 SECONDI', 'POCO, MA OGNI MESE', 'LA FORZA DELLA COSTANZA'],
      h: ['Non hai una grossa cifra da investire? Il PAC nasce per questo.', 'Investire un po’ ogni mese: cosa succede davvero.', 'Il PAC non ti rende ricco in fretta. Ti rende costante.'],
      p: [['Cos’è un PAC?', 'Una cifra fissa investita ogni mese.', 'Investi una {a:cifra fissa} a intervalli regolari, anche piccola.', 'accumulo'],
        ['Cosa succede quando il prezzo scende?', 'Compri più quote.', 'Con la stessa cifra, a prezzo basso compri {b:più quote}: il prezzo medio si livella.', 'calo'],
        ['Serve indovinare il momento giusto?', 'No, decide il calendario.', 'Entri {g:a date fisse}: niente ansia da tempismo.', 'tempo'],
        ['Quanto pesano le commissioni?', 'Tanto, se sono fisse.', 'Esempio: 2 € su un versamento da {a:100 €} sono già il {g:2%} di costo.', 'commissioni', '2%']],
      r: [['Sai quanto stai versando', 'davvero {g:ogni mese}?'], ['La costanza batte il tempismo.', 'Ma solo se {g:non ti fermi}.']],
      t: ['#PAC', '#pianodiaccumulo', '#ETF'] },
    { id: 'inflazione', n: 'inflazione', k: ['inflazion', 'potere d acquisto', 'carovita', 'prezzi salgono', 'soldi fermi', 'conto corrente fermo'], m: 'stat', calc: 'infl', s: 'INFLAZIONE • ESEMPIO',
      v: ['IL LADRO SILENZIOSO', 'SOLDI FERMI, SOLDI CHE CALANO', 'L’INFLAZIONE IN NUMERI'],
      h: ['I soldi fermi sul conto non sono al sicuro: perdono valore.', 'Stesso numero sul conto, meno cose nel carrello.', 'L’inflazione non si vede. Ma si paga.'],
      p: [['Cos’è l’inflazione?', 'L’aumento generale dei prezzi.', 'Con gli stessi soldi {g:compri meno cose}.', 'calo'],
        ['Se il saldo non cambia, cosa perdo?', 'Il potere d’acquisto.', 'Il numero sul conto resta uguale, ma {a:quello che ci compri} scende.', 'tempo'],
        ['Quanto pesa un’inflazione bassa?', 'Un terzo in vent’anni.', 'Esempio ipotetico al 2% annuo: dopo 20 anni {g:10.000 €} comprano come circa {g:6.700 €} di oggi.', 'interesse', '-33%'],
        ['Quindi cosa conta?', 'Il rendimento reale.', 'Quanto rendi {b:al netto dell’inflazione}, non il numero lordo.', 'obiettivo']],
      r: [['Il conto non scende.', 'Ma il tuo potere d’acquisto {g:sì}.'], ['Sai quanto rendono davvero', 'i tuoi soldi {g:al netto dell’inflazione}?']],
      t: ['#inflazione', '#risparmio', '#educazionefinanziaria'] },
    { id: 'diversificazione', n: 'diversificazione', k: ['diversific', 'tutte le uova', 'paniere', 'concentrazion', 'asset allocation', 'allocazion'], m: 'explainer', s: 'PORTAFOGLIO • RISCHIO',
      v: ['NON TUTTE LE UOVA', 'DIVERSIFICARE DAVVERO', 'UN SOLO PANIERE?'],
      h: ['Hai dieci titoli. Sei diversificato? Non è detto.', 'Diversificare non è avere tanti titoli: è averli diversi.', 'Tutte le uova nello stesso paniere: il rischio che non vedi.'],
      p: [['Cosa vuol dire diversificare?', 'Mettere i soldi su cose diverse.', 'Su {a:aree}, {b:settori} e strumenti che non si muovono insieme.', 'diversificazione'],
        ['Elimina il rischio?', 'No: riduce quello del singolo titolo.', 'Abbassa il peso del titolo che va male, {g:non il rischio di mercato}.', 'protezione'],
        ['Dieci titoli bastano?', 'Non se sono simili.', 'Dieci aziende dello stesso settore {g:si muovono insieme}: è un rischio solo, dieci volte.', 'errore'],
        ['Due fondi diversi bastano?', 'Non sempre: possono sovrapporsi.', 'Fondi diversi possono contenere {a:gli stessi titoli}: conta il totale, non il numero di fondi.', 'app']],
      r: [['Sai quanto pesa', 'il tuo titolo {g:più grande}?'], ['Pensi di essere diversificato.', 'Ma hai mai visto {g:il totale}?']],
      t: ['#diversificazione', '#portafoglio', '#investire'] },
    { id: 'minusvalenze', n: 'minusvalenze e zainetto fiscale', k: ['minusvalen', 'zainetto fiscale', 'zainetto', 'compensare perdite', 'perdite fiscali', 'plusvalen'], m: 'explainer', s: 'FISCO • MINUSVALENZE', tax: 1,
      v: ['MINUSVALENZE IN SCADENZA', 'LO ZAINETTO FISCALE', 'LE PERDITE CHE VALGONO'],
      h: ['Le tue perdite possono farti risparmiare tasse. Ma scadono.', 'Zainetto fiscale: le minusvalenze non durano per sempre.', 'Hai perso su un titolo? Quella perdita ha una scadenza.'],
      p: [['Cosa sono le minusvalenze?', 'Perdite realizzate vendendo.', 'Nascono da una vendita {a:sotto il prezzo di carico}.', 'minusvalenze'],
        ['A cosa servono?', 'A pagare meno tasse sui guadagni.', 'Si compensano con {b:redditi diversi}, come i guadagni su azioni e obbligazioni.', 'minusvalenze'],
        ['Quanto durano?', 'Fino al quarto anno successivo.', 'Valgono fino al {g:31 dicembre del quarto anno} dopo quello della perdita.', 'tasse', '4 anni'],
        ['Si compensano con gli ETF?', 'No, con i guadagni degli ETF no.', 'I guadagni da {a:ETF e fondi} sono redditi di capitale: {g:non si compensano}.', 'errore']],
      x: 'Una perdita realizzata nel 2022 si può usare fino al 31 dicembre 2026.',
      r: [['Quante minusvalenze hai', 'che scadono {g:quest’anno}?'], ['Una perdita può valere qualcosa.', 'Solo se {g:la usi in tempo}.']],
      t: ['#minusvalenze', '#fisco', '#zainettofiscale'] },
    { id: 'tassazione', n: 'tasse sugli investimenti', k: ['tassazion', 'tasse investiment', 'aliquota', '26', '12 5', 'capital gain', 'imposta sostitutiva', 'tasse sui guadagni', 'redditi finanziari'], m: 'explainer', s: 'FISCO • ALIQUOTE', tax: 1,
      v: ['26% O 12,5%?', 'LE TASSE SUI GUADAGNI', 'QUANTO TI TOCCA PAGARE'],
      h: ['26% o 12,5%: non tutti i guadagni pagano uguale.', 'Sui tuoi guadagni finanziari quanto paghi davvero?', 'Perché i titoli di Stato pagano meno tasse?'],
      p: [['Quanto si paga sui guadagni finanziari?', 'Di base il 26%.', 'Su gran parte dei redditi finanziari: su 1.000 € di guadagno ne restano {a:740 €}.', 'tasse', '26%'],
        ['C’è un’aliquota più bassa?', 'Sì: il 12,5% sui titoli di Stato.', 'I {b:titoli di Stato} italiani e dei Paesi white list pagano il {g:12,5%}.', 'tasse', '12,5%'],
        ['E i fondi che li contengono?', 'Pagano una via di mezzo.', 'La parte in titoli di Stato paga {a:in proporzione} l’aliquota ridotta.', 'diversificazione'],
        ['Chi le paga, materialmente?', 'Nel regime amministrato, l’intermediario.', 'La banca o il broker italiano {b:trattiene e versa} senza che tu faccia nulla.', 'app']],
      r: [['Sai quanto hai pagato', 'di tasse {g:quest’anno}?'], ['Due aliquote, un portafoglio.', 'Sai quale si applica {g:ai tuoi titoli}?']],
      t: ['#tasse', '#fisco', '#investimenti'] },
    { id: 'dividendi', n: 'dividendi', k: ['dividend', 'rendita passiva', 'reddito passivo', 'stacco cedola'], m: 'explainer', s: 'AZIONI • DIVIDENDI', tax: 1,
      v: ['DIVIDENDI: LA VERITÀ', 'IL DIVIDENDO NON È GRATIS', 'QUANTO TI RESTA DEL DIVIDENDO'],
      h: ['Il dividendo non è un regalo: esce dal valore dell’azione.', 'Incassi un dividendo. Quanto ti resta davvero?', 'Dividendi esteri: perché a volte paghi due volte.'],
      p: [['Da dove arriva il dividendo?', 'Dagli utili dell’azienda.', 'È una parte degli {a:utili} che l’azienda distribuisce ai soci.', 'distribuzione'],
        ['Quindi è un guadagno in più?', 'No: esce dal prezzo.', 'Allo stacco il prezzo dell’azione {g:scende più o meno di quanto paga}.', 'calo'],
        ['Quante tasse ci paghi?', 'Il 26% in Italia.', 'Su 100 € di dividendo italiano ne incassi {a:74 €}.', 'tasse', '26%'],
        ['E quelli esteri?', 'Possono essere tassati due volte.', 'Prima la {b:ritenuta del Paese d’origine}, poi il 26% in Italia: si recupera solo in parte.', 'errore']],
      r: [['Ti piace incassare.', 'Ma sai quanto ti resta {g:dopo le tasse}?'], ['Un dividendo alto', 'non è per forza {g:un buon affare}.']],
      t: ['#dividendi', '#azioni', '#rendita'] },
    { id: 'azobb', n: 'azioni e obbligazioni', k: ['obbligazion', 'bond', 'azionario', 'obbligazionario', 'azioni obbligazioni'], m: 'explainer', s: 'PORTAFOGLIO • BASI',
      v: ['AZIONI vs OBBLIGAZIONI', 'SOCIO O CREDITORE?', 'DUE MESTIERI DIVERSI'],
      h: ['Azioni o obbligazioni: socio o creditore?', 'Azioni e obbligazioni non fanno la stessa cosa nel portafoglio.', 'Più crescita o più stabilità? Ecco la differenza.'],
      p: [['Azioni o obbligazioni: che differenza c’è?', 'Socio o creditore.', 'Con le {a:azioni} sei socio dell’azienda; con le {b:obbligazioni} le presti soldi.', 'confronto'],
        ['Cosa ti danno le azioni?', 'Più potenziale, più oscillazioni.', 'Partecipi a utili e perdite: {a:più crescita possibile}, ma anche {g:cali più forti}.', 'crescita'],
        ['E le obbligazioni?', 'Cedole e rimborso a scadenza.', 'Ricevi {b:cedole} e il capitale indietro a scadenza, se l’emittente paga.', 'distribuzione'],
        ['Le obbligazioni possono perdere?', 'Sì, se i tassi salgono.', 'Il prezzo scende quando {g:i tassi salgono}, e l’emittente può non rimborsare.', 'calo'],
        ['Perché tenerle entrambe?', 'Si compensano.', 'Le {a:azioni} spingono la crescita, le {b:obbligazioni} di solito oscillano meno.', 'diversificazione']],
      r: [['Sai quanto del tuo portafoglio', 'è in {a:azioni} e quanto in {b:obbligazioni}?']],
      t: ['#azioni', '#obbligazioni', '#portafoglio'] },
    { id: 'emergenza', n: 'fondo emergenze', k: ['fondo emergenz', 'emergenz', 'imprevist', 'cuscinetto', 'riserva liquida'], m: 'list', s: 'RISPARMIO • BASI',
      v: ['IL FONDO EMERGENZE', 'PRIMA DI INVESTIRE', 'IL CUSCINETTO CHE SERVE'],
      h: ['Prima di investire un euro, costruisci questo.', 'L’imprevisto arriva sempre. Tu sei pronto?', 'Il fondo emergenze: la base che quasi tutti saltano.'],
      p: [['Da dove si parte?', 'Dalle spese di un mese.', 'Calcola quanto ti serve {a:ogni mese} per vivere davvero.', 'checklist'],
        ['Quanto deve essere grande?', 'Da 3 a 6 mesi di spese.', 'Il riferimento più diffuso: {g:6 mesi} con un reddito variabile, 3 con uno stabile.', 'obiettivo', '3–6'],
        ['Dove si tiene?', 'Su un conto separato.', 'Un conto a parte, {b:disponibile subito}, che non usi per altro.', 'protezione'],
        ['Si può investire?', 'No, non dove può scendere.', 'Deve esserci quando serve: {g:niente azioni né cripto}.', 'errore'],
        ['E se lo usi?', 'Lo ricostruisci per primo.', 'La priorità diventa {a:riportarlo} alla cifra di partenza.', 'tempo']],
      r: [['Se domani arriva una spesa imprevista,', 'da dove {g:prendi i soldi}?']],
      t: ['#fondoemergenza', '#risparmio', '#finanzapersonale'] },
    { id: 'ribilanciamento', n: 'ribilanciamento', k: ['ribilanci', 'riequilibr', 'pesi del portafoglio'], m: 'explainer', s: 'PORTAFOGLIO • MANUTENZIONE',
      v: ['RIBILANCIARE', 'IL PORTAFOGLIO SI SPOSTA', 'TORNARE AL PIANO'],
      h: ['Il tuo portafoglio cambia da solo. Te ne sei accorto?', 'Ribilanciare: la manutenzione che quasi nessuno fa.', 'Avevi deciso 60/40. Oggi cosa hai davvero?'],
      p: [['Perché il portafoglio cambia da solo?', 'Quello che sale pesa di più.', 'Se le azioni salgono, il tuo 60/40 può diventare {a:70/30} senza che tu faccia nulla.', 'diversificazione', '60/40'],
        ['Cosa vuol dire ribilanciare?', 'Tornare ai pesi scelti.', 'Riporti ogni parte all’{b:allocazione che avevi deciso}.', 'obiettivo'],
        ['Quando si fa?', 'A date fisse o oltre una soglia.', 'Per esempio {a:una volta l’anno}, o quando un peso si sposta di {b:5 punti}.', 'tempo'],
        ['Fa pagare tasse?', 'Sulle vendite in guadagno, sì.', 'Per evitarle si può ribilanciare {g:con i nuovi versamenti}, senza vendite.', 'tasse']],
      r: [['Sai quanto pesa oggi', 'ogni parte del tuo {g:portafoglio}?']],
      t: ['#ribilanciamento', '#assetallocation', '#portafoglio'] },
    { id: 'orizzonte', n: 'orizzonte temporale', k: ['orizzont', 'lungo periodo', 'breve periodo', 'quando mi servono'], m: 'explainer', s: 'PIANIFICAZIONE • TEMPO',
      v: ['L’ORIZZONTE TEMPORALE', 'QUANDO TI SERVONO?', 'IL TEMPO DECIDE'],
      h: ['Prima dello strumento, conta quando ti servono i soldi.', 'Lo stesso investimento può essere adatto o no: decide il tempo.', 'Orizzonte temporale: la domanda che viene prima di tutto.'],
      p: [['Cos’è l’orizzonte temporale?', 'Quanto restano investiti i soldi.', 'È {a:il tempo} che passa prima che ti servano davvero.', 'tempo'],
        ['Soldi che servono tra un anno?', 'Niente strumenti che oscillano.', 'Su un orizzonte breve {g:un calo non fa in tempo a recuperare}.', 'protezione'],
        ['E su vent’anni?', 'Più margine per i ribassi.', 'Più tempo vuol dire più spazio per {b:assorbire i cali} e recuperare.', 'crescita'],
        ['Un orizzonte per tutto il portafoglio?', 'No: uno per obiettivo.', 'Casa, pensione, vacanza: {a:ognuno ha il suo} orizzonte e il suo rischio.', 'obiettivo']],
      r: [['Sai già', 'quando ti serviranno {g:quei soldi}?']],
      t: ['#orizzontetemporale', '#investire', '#pianificazione'] },
    { id: 'rischio', n: 'rischio e volatilità', k: ['volatilit', 'rischio', 'oscillazion', 'drawdown', 'profilo di rischio'], m: 'explainer', s: 'RISCHIO • BASI',
      v: ['RISCHIO E VOLATILITÀ', 'QUANTO OSCILLA?', 'IL RISCHIO SI SCEGLIE'],
      h: ['Volatilità e rischio non sono la stessa cosa.', 'Quanto saresti disposto a veder scendere il tuo portafoglio?', 'Il rischio non si elimina. Si sceglie.'],
      p: [['Volatilità e rischio sono la stessa cosa?', 'No: una oscilla, l’altro fa perdere.', 'La {a:volatilità} misura quanto si muovono i prezzi; il {g:rischio} è perdere o mancare l’obiettivo.', 'calo'],
        ['Quanto può scendere un portafoglio azionario?', 'Anche della metà.', 'Tra il 2007 e il 2009 le Borse mondiali hanno perso {g:oltre il 50%} dal picco al minimo.', 'calo', '-50%'],
        ['Più rendimento senza più rischio?', 'No.', 'Un rendimento atteso più alto {g:arriva sempre con più rischio}.', 'obiettivo'],
        ['Allora da cosa dipende il rischio giusto?', 'Da tempo e nervi.', 'Conta {a:quanto tempo hai} e {b:quanto calo reggi} senza uscire.', 'protezione']],
      r: [['Se domani perdessi il 20%,', 'resteresti {g:calmo}?']],
      t: ['#rischio', '#volatilità', '#investire'] },
    { id: 'errori', n: 'errori da evitare quando investi', k: ['errori', 'sbagli', 'evitare', 'errore'], m: 'list', s: 'INVESTIRE • ERRORI',
      v: ['# ERRORI DA EVITARE', 'GLI ERRORI CHE COSTANO', 'NON FARLO'],
      h: ['# errori che fanno perdere soldi a chi investe.', 'L’errore più caro non è scegliere male. È uno di questi.', 'Stai facendo uno di questi # errori?'],
      p: [['Seguire chi è salito di più?', 'Inseguire i rendimenti passati.', 'Chi è salito di più {g:non è detto} che continui a farlo.', 'crescita'],
        ['Guardare solo il rendimento?', 'Ignorare i costi.', 'Un {a:TER dell’1,5%} invece dello 0,2% pesa ogni anno, su tutto il capitale.', 'commissioni'],
        ['Uscire quando tutto crolla?', 'Decidere nel panico.', 'La vendita dopo un crollo {g:rende definitiva la perdita}.', 'calo'],
        ['Puntare tutto su un titolo?', 'Non diversificare.', 'Tutto su un titolo o un settore è {b:una scommessa}, non un piano.', 'diversificazione'],
        ['Non sapere quanto hai?', 'Non avere il quadro completo.', 'Senza una visione d’insieme {a:non vedi rischi né costi}.', 'app'],
        ['Investire i soldi delle emergenze?', 'Investire soldi che ti servono.', 'Senza un {b:fondo emergenze} ogni imprevisto ti costringe a disinvestire.', 'protezione']],
      r: [['Quanti di questi errori', 'hai fatto {g:quest’anno}?'], ['Non serve essere geniali.', 'Basta {g:non sbagliare} le cose semplici.']],
      t: ['#errori', '#investire', '#educazionefinanziaria'] },
    { id: 'previdenza', n: 'TFR e fondo pensione', k: ['pension', 'tfr', 'previdenz', 'fondo pensione', 'liquidazione'], m: 'explainer', s: 'PREVIDENZA • TFR', tax: 1,
      v: ['TFR E FONDO PENSIONE', 'LA PENSIONE CHE COSTRUISCI', 'IL TFR DOVE VA?'],
      h: ['Il tuo TFR: in azienda o in un fondo pensione?', 'La pensione integrativa ha vantaggi fiscali che pochi conoscono.', 'Sai dove finisce il tuo TFR ogni anno?'],
      p: [['Quanto TFR maturi ogni anno?', 'Circa il 6,91% dello stipendio lordo.', 'Ogni anno si accantona come {a:trattamento di fine rapporto}: di base resta in azienda.', 'accumulo', '6,91%'],
        ['Si può spostare in un fondo pensione?', 'Sì, nella previdenza complementare.', 'Il TFR può andare a un {b:fondo pensione} invece che restare in azienda.', 'obiettivo'],
        ['Che vantaggio c’è in entrata?', 'I contributi abbassano l’IRPEF.', 'Sono {g:deducibili} dal reddito, entro un tetto annuo fissato dalla legge.', 'tasse'],
        ['E in uscita?', 'Paghi dal 15% al 9%.', 'Sulle prestazioni l’aliquota parte dal {a:15%} e scende fino al {g:9%} con gli anni di adesione.', 'tasse', '15% → 9%']],
      r: [['Sai quanto TFR hai maturato', 'e {g:dove sta lavorando}?']],
      t: ['#TFR', '#fondopensione', '#previdenza'] },
    { id: 'contodeposito', n: 'conti deposito', k: ['conto deposito', 'conti deposito', 'deposito vincolato', 'conto remunerato', '~liquidita'], m: 'explainer', s: 'LIQUIDITÀ • CONTI', tax: 1,
      v: ['IL CONTO DEPOSITO', 'LIQUIDITÀ CHE RENDE?', 'VINCOLATO O LIBERO?'],
      h: ['Conto deposito: i quattro numeri da sapere.', 'La liquidità ferma può rendere qualcosa. Ecco quanto resta.', 'Vincolato o libero: la differenza che conta.'],
      p: [['Cos’è un conto deposito?', 'Un conto che paga interessi.', 'La banca ti riconosce {a:interessi} sulla liquidità che lasci lì.', 'accumulo'],
        ['Vincolato o libero?', 'Vincolato rende di più, ma blocca i soldi.', 'Con il {g:vincolo} non prelevi prima della scadenza senza perdere interessi.', 'tempo'],
        ['Quante tasse si pagano?', 'Il 26% sugli interessi, più il bollo.', 'Sugli interessi il {a:26%}, più l’{b:imposta di bollo} dello 0,20% annuo.', 'tasse', '26%'],
        ['E se la banca fallisce?', 'Coperti fino a 100.000 €.', 'Il fondo di tutela dei depositi copre fino a {g:100.000 €} per depositante, per banca.', 'protezione', '100.000 €']],
      r: [['Quanto rende davvero la tua liquidità', '{g:dopo tasse e bollo}?']],
      t: ['#contodeposito', '#liquidità', '#risparmio'] },
    { id: 'cripto', n: 'criptovalute', k: ['cripto', 'crypto', 'bitcoin', 'ethereum', 'blockchain', 'altcoin', 'stablecoin'], m: 'list', s: 'CRIPTO • RISCHI', tax: 1,
      v: ['CRIPTO: I RISCHI VERI', 'CRIPTO: PRIMA LEGGI QUI', 'NON È SOLO UN GRAFICO'],
      h: ['Pensi alle cripto? Guarda prima questi rischi.', 'Cripto: quello che nei video non ti dicono.', 'Sale in fretta. Scende ancora più in fretta.'],
      p: [['Quanto possono scendere?', 'Anche oltre il 70%.', 'Bitcoin ha perso {g:oltre il 70%} dal picco più di una volta.', 'calo', '-70%'],
        ['Se la piattaforma fallisce?', 'Nessuno ti rimborsa.', 'Non c’è un fondo di tutela come per i depositi: {a:i soldi possono sparire}.', 'protezione'],
        ['Chi custodisce le cripto?', 'Chi ha le chiavi.', 'Perdere le {b:chiavi private} vuol dire perdere tutto, senza appello.', 'errore'],
        ['Come si riconosce una truffa?', 'Promesse di guadagno facile.', 'Rendimenti garantiti e guru sui social sono {g:segnali d’allarme}.', 'errore'],
        ['E le tasse?', 'Il 33% sui guadagni, dal 2026.', 'Le plusvalenze vanno {a:dichiarate}: l’aliquota è salita dal 26% al 33%.', 'tasse', '33%']],
      r: [['Sapresti spiegare', 'cosa hai comprato {g:davvero}?']],
      t: ['#cripto', '#bitcoin', '#rischio'] },
    { id: 'dichiarazione', n: 'investimenti e dichiarazione dei redditi', k: ['730', 'dichiarazion', 'quadro rw', 'rw', 'ivafe', 'regime dichiarativo', 'broker estero', 'redditi di capitale'], m: 'explainer', s: 'FISCO • DICHIARAZIONE', tax: 1,
      v: ['INVESTIMENTI E 730', 'BROKER ESTERO E TASSE', 'COSA DICHIARARE'],
      h: ['Hai un broker estero? Le tasse le calcoli tu.', 'Investimenti e dichiarazione: chi fa cosa.', 'Regime amministrato o dichiarativo: cambia chi fa i conti.'],
      p: [['Chi calcola le tasse con una banca italiana?', 'La banca, nel regime amministrato.', 'Fa da {a:sostituto d’imposta}: trattiene e versa lei.', 'app'],
        ['E con un broker estero?', 'Le calcoli e le dichiari tu.', 'Con molti broker esteri sei in {b:regime dichiarativo}: guadagni e dividendi vanno in dichiarazione.', 'tasse'],
        ['Cosa va dichiarato oltre ai guadagni?', 'Le attività all’estero, nel quadro RW.', 'Con l’{g:IVAFE} dello 0,20% sul valore delle attività finanziarie.', 'tasse', 'RW'],
        ['Cosa serve per farlo bene?', 'Lo storico completo.', 'Prezzi di carico, vendite, dividendi: {a:raccolti tutto l’anno}, non a maggio.', 'checklist']],
      r: [['Se domani dovessi compilare la dichiarazione,', 'avresti {g:tutti i numeri}?']],
      t: ['#730', '#dichiarazionedeiredditi', '#fisco'] },
    { id: 'traccia', n: 'tenere traccia del portafoglio', k: ['tenere traccia', 'traccia', 'monitorare', 'tracker', 'piu broker', 'excel', '~portafoglio'], m: 'explainer', s: 'PORTAFOGLIO • CONTROLLO',
      v: ['DOVE SONO I TUOI SOLDI?', 'TANTI BROKER, UN PORTAFOGLIO', 'IL QUADRO COMPLETO'],
      h: ['Tre broker, due app e un Excel: sai quanto hai davvero?', 'Se non lo misuri, non lo gestisci.', 'Quanto rende il tuo portafoglio, tutto insieme?'],
      p: [['Perché è difficile sapere quanto hai?', 'Ogni broker mostra solo il suo pezzo.', 'Conti, broker e fondi sparsi: {g:nessuno ti dà il totale}.', 'diversificazione'],
        ['Cosa serve vedere?', 'Valore, rendimento, costi e tasse insieme.', '{a:Valore}, {b:rendimento}, costi e tasse nello stesso quadro.', 'app'],
        ['Perché il totale conta?', 'Senza totale non vedi rischi e costi.', 'Senza il quadro completo non sai se sei {a:diversificato} né quanto paghi.', 'commissioni'],
        ['E le scadenze?', 'Una data persa costa.', 'Minusvalenze, cedole, dichiarazione: {g:ognuna ha una data}.', 'tasse']],
      r: [['Quanto vale oggi il tuo portafoglio,', '{g:tutto insieme}?']],
      t: ['#portafoglio', '#investimenti', '#finanzapersonale'] },
    { id: 'benchmark', n: 'benchmark', k: ['benchmark', 'indice di riferimento', 'battere il mercato', 'sottoperform', 'gestione attiva', 'fondo attivo'], m: 'explainer', s: 'FONDI • CONFRONTI',
      v: ['IL BENCHMARK', 'BATTE IL MERCATO?', 'CONFRONTA BENE'],
      h: ['Il tuo fondo ha fatto +5%. È tanto o poco?', 'Un rendimento da solo non dice niente. Serve un confronto.', 'Battere il mercato: cosa vuol dire davvero.'],
      p: [['Cos’è un benchmark?', 'L’indice di riferimento del fondo.', 'È il {a:metro} con cui si misura se un fondo ha fatto bene.', 'obiettivo'],
        ['+5% è tanto o poco?', 'Poco, se il suo indice ha fatto +8%.', 'Un fondo azionario globale si misura con {b:un indice globale}: lì +5% vuol dire {g:3 punti in meno}.', 'confronto', '+5% vs +8%'],
        ['Prima o dopo i costi?', 'Dopo, sempre.', 'Conta quanto resta {g:dopo le commissioni}, sullo stesso periodo.', 'commissioni'],
        ['Un anno basta per giudicare?', 'No, servono più anni.', 'Un anno buono può essere fortuna: contano {a:periodi di 5 o 10 anni}.', 'tempo']],
      r: [['Sai se il tuo fondo', 'ha fatto meglio {g:del suo indice}?']],
      t: ['#benchmark', '#fondi', '#ETF'] },
    { id: 'costinascosti', n: 'costi nascosti dei fondi', k: ['costi nascost', 'commissioni nascost', 'commissioni', 'kid', 'commissione di ingresso', 'performance fee'], m: 'list', s: 'FONDI • COSTI',
      v: ['I COSTI NASCOSTI', 'COSA PAGHI SENZA SAPERLO', 'LEGGI IL KID'],
      h: ['Il tuo fondo ti costa più di quanto pensi?', 'I costi che non vedi nell’estratto conto.', 'Dove si nascondono le commissioni.'],
      p: [['Qual è il costo principale?', 'Spese correnti.', 'Il {a:costo annuo} del fondo, tolto dal rendimento ogni anno.', 'commissioni'],
        ['Si paga per entrare o uscire?', 'Ingresso e uscita.', 'Alcuni fondi trattengono {b:qualche punto percentuale} quando entri o esci.', 'commissioni'],
        ['Cos’è la performance fee?', 'Commissione di performance.', 'Il gestore trattiene una quota del guadagno se il fondo {g:supera un obiettivo}.', 'obiettivo'],
        ['E dentro il fondo?', 'Costi di transazione.', 'Ogni operazione sui titoli dentro il fondo {a:ha un costo} che si somma.', 'calo'],
        ['Quanto pesano tutti insieme?', 'Il totale nel KID.', 'Il {g:KID} li somma in euro e in percentuale: un solo numero da confrontare.', 'checklist']],
      r: [['Sai quanto ti costano', 'i tuoi fondi {g:ogni anno}?']],
      t: ['#commissioni', '#fondi', '#costi'] },
    { id: 'oro', n: 'oro', k: ['oro', 'metalli preziosi', 'lingott', 'bene rifugio', 'etc'], m: 'explainer', s: 'ORO • BENE RIFUGIO',
      v: ['ORO: BENE RIFUGIO?', 'L’ORO NEL PORTAFOGLIO', 'BRILLA, MA…'],
      h: ['L’oro protegge sempre? Non proprio.', 'Bene rifugio: cosa fa davvero l’oro in portafoglio.', 'Oro: niente dividendi, niente cedole. E allora?'],
      p: [['L’oro paga qualcosa?', 'No: niente dividendi né cedole.', 'Guadagni {g:solo se il prezzo sale}.', 'obiettivo'],
        ['Protegge nelle crisi?', 'Spesso, non sempre.', 'In alcune crisi ha {a:tenuto meglio} delle azioni, ma non è una regola.', 'protezione'],
        ['Può scendere a lungo?', 'Sì, anche per anni.', 'Tra il 2011 e il 2015 il prezzo dell’oro è sceso di {b:oltre il 40%}.', 'calo', '-40%'],
        ['In che forma si trova?', 'Fisico o con un ETC.', 'Lingotti e monete oppure {a:ETC} in Borsa: costi e tasse cambiano.', 'checklist']],
      r: [['Hai oro in portafoglio', 'perché sai {g:a cosa ti serve}?']],
      t: ['#oro', '#benerifugio', '#investire'] },
    { id: 'ribassi', n: 'mercati che scendono', k: ['crollo', 'crolla', 'ribass', 'mercati scendono', 'borsa scende', 'mercato scende', 'crisi', 'bear market', 'panico'], m: 'explainer', s: 'MERCATI • RIBASSI',
      v: ['QUANDO I MERCATI SCENDONO', 'NIENTE PANICO', 'IL ROSSO SUL GRAFICO'],
      h: ['Il mercato scende. Cosa fai?', 'Il portafoglio in rosso fa male. La fretta può fare peggio.', 'I ribassi fanno parte del gioco. Il panico no.'],
      p: [['I crolli sono normali?', 'Sì, fanno parte della storia.', 'Dal 2000 le Borse mondiali hanno avuto {a:quattro cali oltre il 20%}: 2000, 2008, 2020 e 2022.', 'calo', '4 volte'],
        ['Cosa succede con una vendita?', 'La perdita diventa definitiva.', 'Uscire dopo un calo {g:rende definitiva la perdita} e ti fa perdere il rimbalzo.', 'errore'],
        ['Qualcuno sa quando finisce?', 'No, non in modo costante.', 'Il punto più basso {b:si riconosce solo dopo}.', 'tempo'],
        ['Quanto ci mettono a recuperare?', 'Da pochi mesi a qualche anno.', 'Nel 2020 le Borse sono tornate ai massimi in {a:pochi mesi}; dopo il 2008 ci sono voluti {g:anni}.', 'crescita']],
      r: [['Il mercato scende.', 'Il tuo piano {g:è cambiato}?']],
      t: ['#mercati', '#borsa', '#investire'] },
    { id: 'bias', n: 'emozioni e bias', k: ['emozion', 'bias', 'psicologia', 'paura', 'fomo', 'avidit', 'finanza comportamentale'], m: 'list', s: 'MENTE • INVESTIRE',
      v: ['LE TRAPPOLE DELLA MENTE', 'IL NEMICO SEI TU', 'BIAS CHE COSTANO'],
      h: ['Il nemico del tuo portafoglio? Spesso sei tu.', 'Le trappole mentali che ti fanno investire male.', 'Non è il mercato. È la testa.'],
      p: [['Perché una perdita fa così male?', 'Avversione alle perdite.', 'Una perdita {g:pesa circa il doppio} di un guadagno uguale.', 'calo'],
        ['Perché si entra quando entrano tutti?', 'Effetto gregge.', 'Si entra perché {a:lo fanno tutti}, spesso vicino ai massimi.', 'errore'],
        ['Si può prevedere il mercato?', 'Eccesso di fiducia.', 'Quasi nessuno ci riesce: chi ci crede fa {b:più operazioni} e paga più costi.', 'commissioni'],
        ['Perché conta tanto il prezzo pagato?', 'Ancoraggio.', 'Al mercato il {a:prezzo di acquisto} non interessa: contano i fatti di oggi.', 'obiettivo']],
      r: [['L’ultima volta che hai deciso,', 'era {g:un piano o un’emozione}?']],
      t: ['#finanzacomportamentale', '#bias', '#investire'] },
    { id: 'budget', n: 'budget e risparmio', k: ['budget', 'risparmiar', 'risparmio', 'spese mensili', 'stipendio', 'fine mese'], m: 'list', s: 'RISPARMIO • METODO',
      v: ['IL BUDGET CHE FUNZIONA', 'RISPARMIARE SENZA SOFFRIRE', 'DOVE VA LO STIPENDIO?'],
      h: ['A fine mese non sai dove sono finiti i soldi?', 'Risparmiare non è tagliare tutto. È decidere prima.', 'Il metodo semplice per tenere un budget.'],
      p: [['Da dove si comincia?', 'Traccia le spese.', 'Per un mese segna {a:tutto}: le sorprese arrivano dalle piccole spese.', 'checklist'],
        ['Quando si risparmia?', 'Paga prima te stesso.', 'Sposta il risparmio {b:appena arriva lo stipendio}, non a fine mese.', 'accumulo'],
        ['C’è una regola semplice?', 'La regola 50/30/20.', '{a:50%} bisogni, {b:30%} desideri, {g:20%} risparmio.', 'diversificazione', '50/30/20'],
        ['Come non mollare?', 'Dai un nome all’obiettivo.', 'Un risparmio {a:con uno scopo} e una data è più facile da mantenere.', 'obiettivo']],
      r: [['Sai quanto hai risparmiato', '{g:il mese scorso}?']],
      t: ['#budget', '#risparmio', '#finanzapersonale'] },
    { id: 'etf', n: 'ETF', k: ['etf', 'fondo indicizzato', 'replica un indice', 'indicizzat'], m: 'explainer', s: 'ETF • GUIDA BASE',
      v: ['GLI ETF IN 30 SECONDI', 'COS’È UN ETF?', 'UN INDICE IN UN TITOLO'],
      h: ['ETF: cosa sono, spiegato semplice.', 'Con un solo acquisto puoi avere centinaia di aziende. Ecco come.', 'Tutti parlano di ETF. Ma cosa compri davvero?'],
      p: [['Cos’è un ETF?', 'Un fondo scambiato in Borsa.', 'Di solito {a:replica un indice}, come l’MSCI World o l’S&P 500.', 'app'],
        ['Cosa compri con un ETF?', 'Un paniere intero.', 'Con un solo acquisto hai quote di {b:centinaia o migliaia} di aziende.', 'diversificazione'],
        ['Quanto costano?', 'Spesso pochi decimi all’anno.', 'Molti ETF su indici ampi costano {g:meno dello 0,3%} l’anno, meno dei fondi attivi.', 'commissioni', '< 0,3%'],
        ['Sono tutti uguali?', 'No: cambiano indice, costi e dividendi.', 'Contano l’indice, il {a:TER} e se è a {b:distribuzione o accumulo}.', 'checklist']],
      r: [['Sai quale indice replica', '{g:ogni ETF} che hai?']],
      t: ['#ETF', '#investire', '#educazionefinanziaria'] },
    { id: 'btp', n: 'BTP e titoli di Stato', k: ['btp', 'titoli di stato', 'bot', 'ctz', 'buoni del tesoro', 'cedola'], m: 'explainer', s: 'TITOLI DI STATO • BASI', tax: 1,
      v: ['BTP E TITOLI DI STATO', 'PRESTARE ALLO STATO', 'COSA SAPERE SUI BTP'],
      h: ['BTP: cosa compri davvero quando presti allo Stato.', 'Titoli di Stato: quattro cose da sapere prima di comprarli.', 'Perché il prezzo di un BTP si muove?'],
      p: [['Cosa compri con un BTP?', 'Un prestito allo Stato.', 'Ricevi {a:cedole} di solito ogni sei mesi e il capitale a scadenza.', 'distribuzione'],
        ['Il prezzo può scendere?', 'Sì, se i tassi salgono.', 'Prima della scadenza, il prezzo segue i {g:tassi di mercato}.', 'calo'],
        ['Quante tasse si pagano?', 'Il 12,5%, non il 26%.', 'Su cedole e guadagni dei titoli di Stato si paga il {b:12,5%}.', 'tasse', '12,5%'],
        ['C’è un altro vantaggio?', 'Niente imposta di successione.', 'I titoli di Stato sono {a:esenti dall’imposta di successione}.', 'protezione']],
      r: [['Sai quanto pagano davvero i tuoi titoli', '{g:dopo le tasse}?']],
      t: ['#BTP', '#titolidistato', '#obbligazioni'] },
    { id: 'bollo', n: 'imposta di bollo', k: ['imposta di bollo', 'bollo', '34 20', 'dossier titoli'], m: 'explainer', s: 'FISCO • BOLLO', tax: 1,
      v: ['L’IMPOSTA DI BOLLO', 'IL COSTO DI TENERE I TITOLI', 'BOLLO SU CONTI E DOSSIER'],
      h: ['Paghi una tassa solo per avere i tuoi titoli. La conosci?', 'Imposta di bollo: la voce che trovi ogni anno in estratto conto.', 'Bollo sul dossier titoli: come funziona.'],
      p: [['Si paga una tassa solo per avere titoli?', 'Sì: il bollo dello 0,20% annuo.', 'Si calcola sul valore del dossier: su {a:50.000 €} sono {g:100 €} l’anno.', 'tasse', '0,20%'],
        ['E sul conto corrente?', '34,20 € oltre i 5.000 € di giacenza.', 'Per le persone fisiche, {b:34,20 €} l’anno se la giacenza media supera 5.000 €.', 'tasse', '34,20 €'],
        ['Si paga anche in perdita?', 'Sì, perché è sul valore.', 'Non conta il guadagno: {g:si paga anche negli anni negativi}.', 'calo'],
        ['E all’estero?', 'C’è l’IVAFE, con la stessa aliquota.', 'Per le attività finanziarie all’estero l’{a:IVAFE} è dello 0,20%.', 'tasse']],
      r: [['Sai quanto paghi di bollo', '{g:ogni anno}?']],
      t: ['#impostadibollo', '#tasse', '#investimenti'] },
    { id: 'pacpic', n: 'PAC o PIC', k: ['pic', 'tutto subito', 'lump sum', 'unica soluzione', 'pac o pic', 'pac vs pic'], m: 'explainer', s: 'INVESTIRE • INGRESSO',
      v: ['PAC O PIC?', 'TUTTO SUBITO O A RATE?', 'QUANDO ENTRARE'],
      h: ['Hai una somma da investire: tutto subito o un po’ alla volta?', 'PAC o PIC: la differenza non è solo matematica.', 'Entrare tutto insieme o a rate? Ecco cosa dicono i numeri.'],
      p: [['PAC o PIC: cosa cambia?', 'A rate o tutto insieme.', 'Il {a:PAC} entra a rate, il {b:PIC} investe tutta la somma in una volta.', 'confronto'],
        ['Quale ha reso di più in passato?', 'Più spesso il PIC.', 'Con mercati che in media salgono, {b:più tempo investito} ha reso di più in circa due casi su tre.', 'crescita', '2 su 3'],
        ['Allora a cosa serve il PAC?', 'A ridurre il rimpianto.', 'Se il mercato scende subito dopo, il {a:PAC} fa meno male; e chi ha uno stipendio investe comunque a rate.', 'tempo'],
        ['Qual è l’errore vero?', 'Restare fuori ad aspettare.', 'Aspettare il momento perfetto {g:costa di più} che entrare nel modo meno ottimale.', 'errore']],
      r: [['La domanda giusta non è quando entrare.', 'È {g:quanto resti dentro}.']],
      t: ['#PAC', '#PIC', '#investire'] },
    { id: 'azetf', n: 'azioni singole o ETF', k: ['azioni singole', 'singoli titoli', 'stock picking', 'comprare azioni'], m: 'explainer', s: 'INVESTIRE • SCELTE',
      v: ['AZIONI SINGOLE vs ETF', 'UN TITOLO O UN PANIERE?', 'STOCK PICKING?'],
      h: ['Scegliere le azioni una per una o prendere tutto l’indice?', 'Azioni singole o ETF: cosa cambia per il rischio.', 'Vuoi battere il mercato o seguirlo?'],
      p: [['Azioni singole o ETF: cosa cambia?', 'Scegli tu o compri tutto l’indice.', 'Con le {a:azioni singole} scegli tu, con un {b:ETF} compri il paniere intero.', 'confronto'],
        ['Cosa rischi con poche azioni?', 'Che una sola pesi su tutto.', 'Il risultato dipende da {g:poche aziende}: se una crolla, si sente.', 'errore'],
        ['E con un ETF?', 'Diversificazione immediata.', 'Su {b:centinaia di titoli}, con un costo annuo spesso basso.', 'diversificazione'],
        ['Battere l’indice è facile?', 'No: quasi nessuno ci riesce a lungo.', 'Su 15 anni oltre l’{g:85%} dei fondi azionari attivi USA ha fatto peggio del suo indice.', 'tempo', '85%']],
      r: [['Scegli i titoli', 'con {g:un metodo} o con l’istinto?']],
      t: ['#azioni', '#ETF', '#investire'] },
    { id: 'mutuo', n: 'mutuo per la casa', k: ['mutuo', 'mutui', 'ipotec', 'tasso fisso', 'tasso variabile', 'surroga', 'taeg', 'euribor'], m: 'explainer', s: 'CASA • MUTUO',
      d: 'Esempio ipotetico a scopo illustrativo. Informazione generale, non consulenza.',
      v: ['IL MUTUO, SPIEGATO', 'MUTUO: I CONTI VERI', 'QUANTO COSTA UN MUTUO'],
      h: ['La rata del mutuo non dice quanto paghi davvero.', 'Mutuo: tre cose da capire prima di firmare.', 'Fisso o variabile? Prima guarda un altro numero.'],
      p: [['Cos’è un mutuo ipotecario?', 'Un prestito con la casa come garanzia.', 'La banca presta di solito {a:fino all’80%} del valore e mette un’{g:ipoteca} sull’immobile.', 'protezione', '80%'],
        ['Quanto costa davvero?', 'Guarda il TAEG, non solo il tasso.', 'Il TAEG somma al tasso anche {g:le spese obbligatorie}: è il numero per confrontare due offerte.', 'commissioni'],
        ['Che cosa cambia tra i tassi?', 'Rata fissa o variabile.', 'Col fisso la rata {a:resta uguale}; col variabile {b:segue l’Euribor}, in su e in giù.', 'confronto'],
        ['E se trovi di meglio?', 'Puoi spostarlo con la surroga.', 'Passi a un’altra banca {b:senza spese} per te: il debito resta, cambiano le condizioni.', 'obiettivo']],
      x: 'Esempio ipotetico: 150.000 € in 25 anni al 3,5% fisso sono circa 751 € al mese. In tutto restituisci circa 225.300 €, di cui 75.300 € di interessi.',
      r: [['Conosci la tua rata.', 'E {g:quanti interessi} paghi in tutto?'], ['Due mutui con la stessa rata', 'possono avere {g:costi diversi}.']],
      t: ['#mutuo', '#casa', '#tassi'] },
    { id: 'mattone', n: 'investire nel mattone', k: ['mattone', 'immobil', 'seconda casa', 'comprare casa', 'investire casa', 'prezzi case', 'prezzo al metro', 'metro quadro'], m: 'explainer', s: 'IMMOBILIARE • CONTI',
      d: 'Esempio ipotetico a scopo illustrativo. Informazione generale, non consulenza.',
      v: ['IL MATTONE IN NUMERI', 'CASA: QUANTO RENDE?', 'MATTONE, CONTI VERI'],
      h: ['Il mattone non tradisce mai? Ecco i conti veri.', 'Una casa da affittare: quanto rende davvero.', 'Casa come investimento: lordo, netto e rischi in 30 secondi.'],
      p: [['Il mattone è un investimento sicuro?', 'Sicuro no: concentrato sì.', 'Spesso è {g:gran parte del patrimonio} in un solo immobile, in una sola città.', 'diversificazione'],
        ['Quanto costa tenerla?', 'Più di quanto sembra.', 'Su una seconda casa paghi {a:IMU}, manutenzione, assicurazione e i mesi di {b:sfitto}.', 'commissioni'],
        ['Quanto rende al netto?', 'Esempio ipotetico: dal 4,8% lordo al 3%.', '{a:12.000 €} di affitto l’anno su {b:250.000 €} = 4,8% lordo; tolti {g:cedolare al 21%} e 2.000 € di costi, circa il 3%.', 'interesse', '3% netto'],
        ['E se ti servono i soldi?', 'Una vendita richiede mesi.', 'Tra agenzia, notaio e trattativa la casa è {g:poco liquida}: un ETF si vende in un giorno.', 'tempo']],
      x: 'Esempio ipotetico: una casa da 250.000 € affittata a 1.000 € al mese rende il 4,8% lordo e circa il 3% netto, dopo cedolare secca al 21% e 2.000 € di costi l’anno.',
      r: [['Sai quanto ti rende la casa', '{g:dopo tasse e costi}?'], ['Il mattone sembra solido.', 'Ma quanto pesa {g:sul tuo patrimonio}?']],
      t: ['#immobiliare', '#mattone', '#investire'] },
    { id: 'affitto', n: 'rendimento di una casa in affitto', k: ['affitt', 'canone', 'cedolare', 'locazion', 'rendimento casa', 'casa in affitto', 'inquilin'], m: 'stat', s: 'IMMOBILIARE • AFFITTO',
      d: 'Esempio ipotetico: casa da 250.000 €, 1.000 €/mese, 2.000 € di costi l’anno. Non è consulenza.',
      v: ['L’AFFITTO IN NUMERI', 'LORDO vs NETTO', 'QUANTO RESTA DELL’AFFITTO'],
      h: ['Affitti una casa al 4,8%? Al netto è molto meno.', 'Affitto: dal lordo al netto in 30 secondi.', 'Quanto resta davvero di un affitto, tolte tasse e costi.'],
      p: [['Quanto rende una casa in affitto, lordo?', 'Canone annuo diviso prezzo.', 'Esempio ipotetico: {a:1.000 €} al mese su una casa da {b:250.000 €} = {g:4,8% lordo}.', 'interesse', '4,8%'],
        ['Quante tasse si pagano sull’affitto?', 'Con la cedolare secca, il 21%.', 'Sul canone libero si paga la {a:cedolare secca al 21%}: di 12.000 € ne restano {g:9.480 €}.', 'tasse', '21%'],
        ['E gli altri costi?', 'IMU, manutenzione e sfitto.', 'Nell’esempio {a:2.000 €} l’anno tra IMU, spese straordinarie e mesi {b:senza inquilino}.', 'commissioni', '-2.000 €'],
        ['Quindi quanto resta?', 'Circa il 3% netto.', '{g:7.480 €} su 250.000 €: dal 4,8% lordo si scende a circa il {g:3%} netto.', 'obiettivo', '3%']],
      x: 'Esempio ipotetico: 1.000 € al mese su 250.000 € sono il 4,8% lordo; dopo cedolare al 21% e 2.000 € di costi restano 7.480 €, circa il 3% netto.',
      r: [['Conosci il rendimento netto', 'della {g:tua casa in affitto}?']],
      t: ['#affitto', '#immobiliare', '#cedolaresecca'] },
    { id: 'mattoneetf', n: 'mattone o ETF', k: ['mattone etf', 'casa etf', 'immobil etf', 'mattone borsa', 'casa borsa', 'immobil azion', 'mattone azion'], m: 'explainer', s: 'MATTONE vs ETF', tax: 1,
      v: ['MATTONE vs ETF', 'CASA O BORSA?', 'DUE INVESTIMENTI, DUE MONDI'],
      h: ['Casa o ETF: la differenza che nessuno ti spiega.', 'Mattone contro Borsa: costi, tasse e tempi a confronto.', 'Una casa o un ETF? Ecco cosa cambia.'],
      p: [['Casa o ETF: cosa compri davvero?', 'Un immobile contro migliaia di aziende.', 'Con la {a:casa} possiedi un bene in una zona; con un {b:ETF} globale, quote di {g:migliaia di aziende}.', 'confronto'],
        ['Quale si vende prima?', 'L’ETF, in un giorno.', 'Un {b:ETF} si vende in Borsa in pochi secondi; la {a:casa} richiede mesi, agenzia e notaio.', 'tempo'],
        ['Quale costa di più tenere?', 'Di solito la casa.', 'Casa: {a:IMU, manutenzione, sfitto} e i costi d’acquisto. ETF: un {b:costo annuo} spesso sotto lo 0,5%.', 'commissioni'],
        ['Come sono tassati?', 'Affitto al 21%, guadagni ETF al 26%.', 'Sull’affitto la {a:cedolare secca al 21%}; sui guadagni di un {b:ETF} il {g:26%}, alla vendita o all’incasso.', 'tasse', '21% vs 26%']],
      r: [['Il tuo patrimonio è più', '{a:mattone} o {b:mercato}?']],
      t: ['#mattone', '#ETF', '#investire'] },
  ]

  function lev(a, b) {
    var p = [], i, j
    for (j = 0; j <= b.length; j++) p[j] = j
    for (i = 1; i <= a.length; i++) {
      var q = [i]
      for (j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      p = q
    }
    return p[b.length]
  }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() }
  /** 1 exact or prefix, 0.6 typo (1 edit, 2 for long words), 0 none. Short words and numbers only exact. */
  function hitWord(k, toks) {
    var i, w
    for (i = 0; i < toks.length; i++) { w = toks[i]; if (w === k || (k.length > 3 && w.indexOf(k) === 0)) return 1 }
    if (k.length <= 3 || /\d/.test(k)) return 0
    var tol = k.length >= 7 ? 2 : 1
    for (i = 0; i < toks.length; i++) {
      w = toks[i]
      if (w.length < 4) continue
      for (var L = k.length - 1; L <= k.length + 1; L++) if (L <= w.length && lev(w.slice(0, L), k) <= tol) return 0.6
    }
    return 0
  }
  /** Best knowledge-base entry for a topic, or null: every word of a keyword must hit, in any order. */
  function pickTopic(topic) {
    var toks = norm(topic).split(' ').filter(Boolean), best = null, top = 0
    KB.forEach(function (e) {
      var sc = 0
      e.k.forEach(function (k0) {
        var half = k0.charAt(0) === '~', ws = norm(k0).split(' '), sum = 0
        for (var i = 0; i < ws.length; i++) { var h = hitWord(ws[i], toks); if (!h) return; sum += h * (ws[i].length <= 3 ? 5 : ws[i].length) }
        sc += half ? sum / 2 : sum
      })
      if (sc > top) { top = sc; best = e }
    })
    return top >= 4 ? best : null
  }
  /** Figures the user wrote: percentages, euro amounts, years, "al mese", a count ("5 errori"). */
  function figures(topic) {
    var s = ' ' + String(topic || '').toLowerCase().replace(/(\d)\s*(k|mila)\b/g, function (m, d) { return d + '000' }) + ' ', m, f = { pcts: [], eur: 0, years: 0, monthly: false, count: 0 }
    var re = /(\d+(?:[.,]\d+)?)\s*(?:%|per ?cento)/g
    while ((m = re.exec(s))) f.pcts.push(parseFloat(m[1].replace(',', '.')))
    m = s.match(/€\s*(\d[\d.]*(?:,\d+)?)|(\d[\d.]*(?:,\d+)?)\s*(?:€|euro\b|eur\b)/)
    if (m) f.eur = amount(m[1] || m[2]) || 0
    m = s.match(/(\d{1,2})\s*anni/)
    if (m) f.years = +m[1]
    f.monthly = /al mese|mensil|ogni mese/.test(s)
    m = s.match(/\b([2-9]|10)\s+(errori|consigli|passi|cose|modi|regole|motivi|trucchi|domande|segnali|step|abitudini)/)
    if (m) f.count = +m[1]
    return f
  }
  var ORD = ['Primo', 'Secondo', 'Terzo', 'Quarto', 'Quinto', 'Sesto', 'Settimo', 'Ottavo']
  var TEXT_KINDS = { post: 1, carosello: 1, carousel: 1, thread: 1, linkedin: 1, x: 1, tweet: 1, newsletter: 1, email: 1, articolo: 1, blog: 1, caption: 1, didascalia: 1 } // no script; reel, storia and unknown kinds get one
  function mk(s) { return esc(s).replace(/\{(a|b|g):([^}]*)\}/g, function (m, k, x) { return '<span class="hl-' + (k === 'g' ? 'gold' : k) + '">' + x + '</span>' }) }
  function unmk(s) { return String(s).replace(/\{(?:a|b|g):([^}]*)\}/g, '$1') }
  function capFirst(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1) }
  function pctTxt(p) { return nf(p, p % 1 ? (Math.round(p * 100) % 10 ? 2 : 1) : 0) + '%' }
  function eurT(v) { return nf(v, 0) + ' €' }
  function yearsOf(N) { var st = Math.max(1, Math.ceil(N / 15)), ys = []; for (var y = 0; y < N; y += st) ys.push(y); ys.push(N); return ys }
  function thirds(n) { var i1 = Math.floor((n - 1) / 3), i2 = Math.max(i1 + 1, Math.floor(2 * (n - 1) / 3)); return [[0, i1], [i1 + 1, i2], [i2 + 1, n - 1]] }
  var STOP = ' il lo la i gli le un una uno di da a in con su per tra fra e o ed oppure come cosa cos e perche quando quale quali quanto che del della dei delle degli al alla ai alle nel nella nei sul sulla mio tuo suo vs contro differenza fare sono non piu meglio '

  /** The computed examples: real maths on the user's figures, hypothetical defaults otherwise (always declared as such). */
  function calcOf(kind, f) {
    var N = clampN(f.years || (kind === 'comp' ? 30 : 20), 3, 50), ys = yearsOf(N), n = ys.length, T = thirds(n), o = { N: N, ys: ys, T: T }
    var label = function (y) { return { label: 'A' + y, fullDate: 'Anno ' + y } }
    if (kind === 'ter' || kind === 'rend2') {
      var ps = f.pcts.slice().sort(function (x, y) { return x - y }), C = f.eur || 10000, r, lo, hi
      if (kind === 'ter') {
        r = ps.length >= 3 ? ps.pop() : 6
        lo = ps.length >= 2 ? ps[0] : ps.length ? Math.min(ps[0], 0.2) : 0.2
        hi = ps.length >= 2 ? ps[ps.length - 1] : ps.length && ps[0] > 0.2 ? ps[0] : 1.8
      } else { hi = ps[0]; lo = ps[ps.length - 1] } // rend2: a = the higher return
      if (lo === hi) hi = lo + 1
      var gA = kind === 'ter' ? (r - lo) / 100 : lo / 100, gB = kind === 'ter' ? (r - hi) / 100 : hi / 100
      o.data = ys.map(function (y) { var d = label(y); d.a = Math.round(C * Math.pow(1 + gA, y)); d.b = Math.round(C * Math.pow(1 + gB, y)); return d })
      var last = o.data[n - 1], mid = o.data[T[1][1]], diff = last.a - last.b
      o.final = [last.a, last.b]
      o.series = kind === 'ter'
        ? { a: { name: 'TER ' + pctTxt(lo), ticker: 'BASSO', color: '#38BDF8', subLabel: 'Costo annuo più basso' }, b: { name: 'TER ' + pctTxt(hi), ticker: 'ALTO', color: '#F97316', subLabel: 'Costo annuo più alto' } }
        : { a: { name: 'Rendimento ' + pctTxt(lo), ticker: 'A', color: '#38BDF8', subLabel: 'Ipotesi costante' }, b: { name: 'Rendimento ' + pctTxt(hi), ticker: 'B', color: '#10B981', subLabel: 'Ipotesi costante' } }
      o.title = kind === 'ter' ? 'TER ' + pctTxt(lo) + ' vs ' + pctTxt(hi) : pctTxt(lo) + ' vs ' + pctTxt(hi)
      o.sub = 'SU ' + N + ' ANNI'
      o.header = eurT(C) + ' per ' + N + ' anni • ' + (kind === 'ter' ? 'TER ' : '') + pctTxt(lo) + ' vs ' + pctTxt(hi) + ' • esempio ipotetico'
      o.disc = kind === 'ter' ? 'Esempio ipotetico: ' + eurT(C) + ' al ' + pctTxt(r) + ' annuo lordo meno il TER, per ' + N + ' anni, senza tasse. Non è consulenza.'
        : 'Esempio ipotetico: ' + eurT(C) + ' a rendimenti costanti per ' + N + ' anni, senza costi né tasse. Non è consulenza.'
      o.chapters = [
        { q: 'Cosa cambia tra le due?', title: kind === 'ter' ? 'Solo il costo annuo.' : 'Solo il rendimento.', text: kind === 'ter' ? 'Si parte da {a:' + eurT(C) + '}: {a:' + pctTxt(lo) + '} contro {b:' + pctTxt(hi) + '} di costo l’anno, stesso mercato.' : 'Si parte da {a:' + eurT(C) + '}: {a:' + pctTxt(lo) + '} contro {b:' + pctTxt(hi) + '} l’anno.' },
        { q: 'Quanto pesa dopo ' + ys[T[1][1]] + ' anni?', title: eurT(mid.a - mid.b) + ' di distanza.', text: '{a:' + eurT(mid.a) + '} contro {b:' + eurT(mid.b) + '}: la differenza si compone {g:ogni anno}.' },
        { q: 'E alla fine?', title: 'Dopo ' + N + ' anni: ' + eurT(diff) + ' di differenza.', accent: 'gold', text: 'Nell’esempio la differenza è {g:' + eurT(diff) + '}, il {g:' + Math.round(diff / last.a * 100) + '%} del risultato migliore.' }]
      o.example = 'Esempio ipotetico: ' + eurT(C) + ' per ' + N + ' anni diventano ' + eurT(last.a) + ' con ' + o.series.a.name + ' e ' + eurT(last.b) + ' con ' + o.series.b.name + ': ' + eurT(diff) + ' di differenza.'
      o.mode = 'race'
      o.milestones = [{ idx: n - 1, label: '€' + nf(last.a, 0), target: 'a', dir: 'top' }, { idx: n - 1, label: '€' + nf(last.b, 0), target: 'b', dir: 'bottom' }]
      return o
    }
    if (kind === 'comp' || kind === 'pac') {
      var rr = f.pcts.length ? f.pcts[f.pcts.length - 1] : 5, pac = kind === 'pac', M = f.eur || (pac ? 200 : 10000), i = rr / 1200
      var val = function (y) { return pac ? (i ? M * (Math.pow(1 + i, 12 * y) - 1) / i : M * 12 * y) : M * Math.pow(1 + rr / 100, y) }
      var paid = function (y) { return pac ? M * 12 * y : M }
      o.data = ys.map(function (y) { var d = label(y); d.a = Math.round(val(y)); return d })
      var e1 = ys[T[0][1]], e2 = ys[T[1][1]], A1 = o.data[T[0][1]].a, A2 = o.data[T[1][1]].a, AN = o.data[n - 1].a, VN = paid(N)
      o.final = [AN]
      o.series = { a: { name: pac ? 'PAC ' + nf(M, 0) + ' €/MESE' : 'CAPITALE ' + nf(M, 0) + ' €', ticker: pac ? 'PAC' : 'CAP', color: '#38BDF8', subLabel: 'Ipotesi ' + pctTxt(rr) + ' annuo costante' } }
      o.title = pac ? nf(M, 0) + ' € AL MESE' : nf(M, 0) + ' € AL ' + pctTxt(rr)
      o.sub = 'PER ' + N + ' ANNI'
      o.header = (pac ? nf(M, 0) + ' € al mese' : eurT(M)) + ' per ' + N + ' anni • esempio ipotetico al ' + pctTxt(rr) + ' annuo'
      o.disc = 'Esempio ipotetico: ' + (pac ? nf(M, 0) + ' €/mese' : eurT(M)) + ' al ' + pctTxt(rr) + ' annuo costante per ' + N + ' anni, senza costi né tasse. Non è consulenza.'
      o.chapters = pac ? [
        { q: 'Quanto vale dopo ' + e1 + ' anni?', title: eurT(A1) + ', quasi tutto versato.', text: 'Hai messo {a:' + eurT(paid(e1)) + '}: all’inizio conta quello che versi.' },
        { q: 'E dopo ' + e2 + ' anni?', title: eurT(A2) + ': il tempo inizia a lavorare.', text: '{a:' + eurT(paid(e2)) + '} versati, {b:' + eurT(A2) + '} nell’esempio.' },
        { q: 'E dopo ' + N + ' anni?', title: eurT(AN) + ' in tutto.', accent: 'gold', text: '{a:' + eurT(VN) + '} versati, {g:' + eurT(AN - VN) + '} dal rendimento composto nell’esempio.' }] : [
        { q: 'Cos’è l’interesse composto?', title: 'Interessi che producono altri interessi.', text: 'Esempio ipotetico: {a:' + eurT(M) + '} al ' + pctTxt(rr) + ' dopo ' + e1 + ' anni sono già {a:' + eurT(A1) + '}.' },
        { q: 'E dopo ' + e2 + ' anni?', title: eurT(A2) + ': la curva si piega.', text: 'Gli interessi producono {g:altri interessi}.' },
        { q: 'E dopo ' + N + ' anni?', title: eurT(AN) + ' in tutto.', accent: 'gold', text: 'Nell’esempio {g:' + eurT(AN - M) + '} arrivano dagli interessi composti, senza nuovi versamenti.' }]
      o.example = pac ? 'Esempio ipotetico: ' + nf(M, 0) + ' € al mese per ' + N + ' anni al ' + pctTxt(rr) + ' annuo fanno ' + eurT(VN) + ' versati e ' + eurT(AN) + ' finali.'
        : 'Esempio ipotetico: ' + eurT(M) + ' al ' + pctTxt(rr) + ' annuo per ' + N + ' anni diventano ' + eurT(AN) + '.'
      o.mode = 'growth'
      o.milestones = [{ idx: T[1][1], label: e2 + ' anni • €' + nf(A2, 0), target: 'a' }, { idx: n - 1, label: N + ' anni • €' + nf(AN, 0), target: 'a' }]
      return o
    }
    if (kind === 'infl') {
      var C2 = f.eur || 10000, p = f.pcts.length ? f.pcts[0] : 2, real = C2 / Math.pow(1 + p / 100, N), loss = Math.round((1 - real / C2) * 100)
      o.final = [Math.round(real)]
      o.title = 'IL LADRO SILENZIOSO'; o.sub = N + ' ANNI DI INFLAZIONE'
      o.header = eurT(C2) + ' fermi per ' + N + ' anni • inflazione ipotetica al ' + pctTxt(p)
      o.disc = 'Esempio ipotetico: inflazione costante al ' + pctTxt(p) + ' annuo per ' + N + ' anni. Non è consulenza.'
      o.chapters = [
        { q: 'Quanto hai sul conto?', big: '€' + nf(C2, 0), caption: 'Oggi sul conto', title: eurT(C2) + ', fermi.', text: 'Lasci {a:' + eurT(C2) + '} fermi sul conto per {a:' + N + ' anni}.' },
        { q: 'Quanto salgono i prezzi?', big: N + ' anni', caption: 'Inflazione ipotetica al ' + pctTxt(p) + ' annuo', accent: 'b', title: 'Il ' + pctTxt(p) + ' l’anno, per ' + N + ' anni.', text: 'Con un’inflazione del {b:' + pctTxt(p) + '} l’anno, ogni anno compri un po’ meno.' },
        { q: 'Quanto valgono dopo ' + N + ' anni?', big: '€' + nf(real, 0), caption: 'Il potere d’acquisto nell’esempio', accent: 'gold', title: 'Come ' + eurT(real) + ' di oggi.', text: 'Dopo ' + N + ' anni quei soldi comprano come {g:' + eurT(real) + '} di oggi.' },
        { q: 'Quanto hai perso?', big: '-' + loss + '%', caption: 'Potere d’acquisto perso', title: 'Il ' + loss + '% senza veder uscire un euro.', text: 'Il numero non cambia, ma perdi il {g:' + loss + '%} del potere d’acquisto.' }]
      o.example = 'Esempio ipotetico: con un’inflazione al ' + pctTxt(p) + ' annuo, ' + eurT(C2) + ' fermi per ' + N + ' anni comprano come ' + eurT(real) + ' di oggi.'
      o.mode = 'stat'
      return o
    }
    return null
  }

  /* the two subjects of a comparison ("Roma e Milano", "Roma vs Milano", "tra X e Y", "X o Y"); request words around them are dropped */
  var FILL = /^(confront\w*|paragon\w*|compar\w*|mett\w*|differenz\w*|andament\w*|evoluzion\w*|settore|mercato|mercati|prezz\w*|quotazion\w*|valor\w*|rendiment\w*|crescit\w*|storia|immobil\w*|cas[ae]|mattone|dimmi|spiegami|mostrami|fammi|vedere|vedi|chi|cosa|dove|quale|meglio|conviene|convengono|rende|rendono|costa|va|vanno|e|è|sono|ha|hanno|tra|fra|il|lo|la|i|gli|le|un|una|uno|l|l’|del|della|dello|dei|degli|delle|di|da|dal|dalla|dai|dagli|a|al|alla|ai|agli|in|nel|nella|nei|negli|su|sul|sulla|per|con|ultim\w*|anni|anno|mesi|oggi|ed|o|oppure|vs|versus|contro|\d+)$/i
  function sideOf(s, fromEnd, keep) {
    var ws = s.replace(/[’']/g, '’ ').split(/\s+/).filter(Boolean), out = []
    if (fromEnd) ws.reverse()
    for (var i = 0; i < ws.length && out.length < 3; i++) {
      var w = ws[i].replace(/^[«"“(]+|[»"”).,;:!?]+$/g, '')
      if (!w) continue
      if (FILL.test(w) && !(keep && out.length && /^(a|di|da)$/i.test(w))) { if (out.length) break; continue }
      out.push(w)
    }
    if (fromEnd) out.reverse()
    return out.join(' ')
  }
  function pairOf(raw0) {
    var s = String(raw0 || ''), m, A = '', B = ''
    if ((m = s.match(/\b(?:tra|fra)\s+(.+?)\s+(?:e|ed|o|oppure|vs\.?|versus|contro)\s+(.+)$/i))) { A = sideOf(m[1].split(/[?!.,;:]/)[0], false, true); B = sideOf(m[2].split(/[?!.,;:]/)[0], false) }
    else if ((m = s.match(/^(.+?)\s+(?:vs\.?|versus|contro|oppure|o)\s+(.+)$/i))) { A = sideOf(m[1].split(/[?!.,;:]/).pop(), true); B = sideOf(m[2].split(/[?!.,;:]/)[0], false) }
    else if ((m = s.match(/^(.+?)\s+(?:e|ed)\s+(.+)$/i))) {
      A = sideOf(m[1].split(/[?!.,;:]/).pop(), true); B = sideOf(m[2].split(/[?!.,;:]/)[0], false)
      // "X e Y" is a comparison only when asked for one, or between two names ("Roma e Milano")
      if (!/confront|paragon|compar|differenz|meglio|chi ha/i.test(s) && !(/^[A-ZÀ-Ý]/.test(A) && /^[A-ZÀ-Ý]/.test(B))) A = B = ''
    }
    return A && B && A.toLowerCase() !== B.toLowerCase() ? [A, B] : null
  }
  /** Two places, real estate: general, correct answers and one labelled hypothetical example, no invented city figures. */
  /* well-known public figures, rounded (asking prices per m², Immobiliare.it, 2024) and the 20-year trend; s = how much prices grew over ~20 years, 0 (least) to 3.
     shortcut: a handful of big cities, values to refresh once a year; other cities get the general answer */
  var CITY = {
    milano: { m2: '5.300 €/m²', s: 3, trend: 'su forte dall’Expo 2015' },
    bologna: { m2: '3.700 €/m²', s: 2, trend: 'in salita, spinta da studenti e turismo' },
    firenze: { m2: '4.300 €/m²', s: 2, trend: 'in salita, spinta dal turismo' },
    roma: { m2: '3.400 €/m²', s: 1, trend: 'ancora sotto i massimi del 2008' },
    napoli: { m2: '2.900 €/m²', s: 1, trend: 'ripresa solo negli ultimi anni' },
    torino: { m2: '2.100 €/m²', s: 0, trend: 'ancora ben sotto i massimi del 2008' }
  }
  var cityOf = function (x) { return CITY[norm(x).replace(/ /g, '')] }
  function cityPoints(A, B, N) {
    var a = cityOf(A), b = cityOf(B), w = a && b && a.s !== b.s ? (a.s > b.s ? [A, a, B, b] : [B, b, A, a]) : null
    var q1 = (N ? 'In ' + N + ' anni chi' : 'Chi') + ' è andata meglio, ' + A + ' o ' + B + '?'
    return [w ? [q1, w[0] + (w[1].s - w[3].s >= 2 ? ', nettamente.' : ', di misura.'), '{a:' + w[0] + '} circa ' + w[1].m2 + ', ' + w[1].trend + '. {b:' + w[2] + '} circa ' + w[3].m2 + ', ' + w[3].trend + '.', 'confronto', A + ' vs ' + B]
      : [q1, 'Ha reso di più dove sono arrivati lavoro e università.', 'Conta il {a:prezzo al m²} più gli {b:affitti}, tolti tasse e costi: nelle grandi città del Nord è salito di più.', 'confronto', A + ' vs ' + B],
      ['Perché due città si separano?', 'Lavoro, studenti e poche case nuove.', 'Dove arrivano {a:lavoro e università} e si costruisce poco, il prezzo sale di più.', 'crescita'],
      ['Quanto rende una casa in affitto?', 'Esempio ipotetico: 4,8% lordo, 3% netto.', '{a:1.000 €} al mese su {b:250.000 €}, tolti {g:cedolare al 21%} e costi.', 'commissioni', '3% netto'],
      ['E se servono i soldi?', 'La casa non si vende in un giorno.', 'Servono {a:mesi}: è un bene {g:poco liquido}, e spesso è quasi tutto il patrimonio.', 'tempo']]
  }
  var GEN_STAT = ['3 risposte', 'Perché', '1 errore', '1 passo']

  /** A topic the user typed → {config (VIDEO_CONFIG, already validated), draft (post text and ~30 s script)}. Deterministic: same input, same output; another seed, another version. */
  function fromTopic(topic, opts) {
    opts = obj(opts)
    var b0 = obj(opts.brand), name = str(b0.name, 28) || 'Yourv€$t', yv = /yourv[e€][s$]t/i.test(name), say = yv ? 'Yourvest' : name.replace(/[€$#*_]/g, '')
    var seed = Math.abs(Math.floor(num(opts.seed, 0))) || 0, kind = String(opts.kind || 'reel').toLowerCase()
    var pick = function (a, slot) { return a[(seed + (slot || 0)) % a.length] }
    var raw0 = str(topic, 140) || 'Investire con metodo', low = ' ' + norm(raw0) + ' ', f = figures(raw0)
    var parts = pairOf(raw0), cmp = !!parts || / (vs|contro|oppure|differenza|meglio|versus) /.test(low)
    var costy = / ter | (cost|commission|spese)/.test(low)
    var listy = / (errori|errore|consigli|passi|step|regole|trucchi|modi per|cose da|abitudini|come (fare|iniziare|scegliere|risparmiare|evitare|smettere|organizzare|migliorare|imparare)) /.test(low) || f.count > 0
    var e = pickTopic(raw0)
    // two places and real estate: the city template, not the generic "mattone" entry
    var city = !!(e && (e.id === 'mattone' || e.id === 'affitto') && parts && !parts.some(function (x) { return /mattone|immobil|cas[ae]\b|etf|affitt|mutuo|azion|obblig|fond|oro|btp|borsa|conto|deposit/i.test(x) }))
    // the maths the figures call for; a knowledge-base entry brings its own example when the user gives none
    var numCalc = f.pcts.length >= 2 && (cmp || costy) ? (costy ? 'ter' : 'rend2') : f.eur && f.monthly ? 'pac' : f.pcts.length && (f.eur || f.years) ? 'comp' : ''
    if (e && e.id === 'ter' && f.pcts.length === 1) numCalc = 'ter'
    var calc = city ? '' : e ? (numCalc && !e.calc ? (e.m === 'explainer' || e.m === 'list' ? '' : numCalc) : e.calc || '') : numCalc
    if (!city && e && e.calc && numCalc && numCalc !== e.calc && (numCalc === 'ter' || numCalc === 'rend2')) calc = numCalc
    if (calc === 'comp' && f.monthly && f.eur) calc = 'pac' // "300 euro al mese" is a monthly plan, not a lump sum
    var C = calc ? calcOf(calc, f) : null
    var fin = e ? true : / (invest|soldi|euro|risparm|borsa|azion|fond|banca|conto|mutuo|prestit|debit|tasse|fisco|pension|finanz|rendiment|interess|portafogl|cripto|bitcoin|stipendi|spes) /.test(low) || !!(f.eur || f.pcts.length)
    var tax = !!(e && e.tax) && !city

    /* the subject of a free topic: the words without question words and articles */
    var subj = raw0.replace(/^\s*(\d+\s+)?(spiegami|dimmi|raccontami)?\s*(come|perch[eé]|cos[’']?[eè]|cosa sono|cosa|quando|quale|quali|quanto)\s+/i, '').replace(/[?!.]+$/, '').trim() || raw0

    /* points (body chapters): [question, answer title, answer text, scene, big] */
    var P, titles, hooks, provs, tags, sector, A0 = parts && capFirst(parts[0]), B0 = parts && capFirst(parts[1])
    if (city) {
      var AB = A0 + ' vs ' + B0
      P = cityPoints(A0, B0, f.years)
      titles = [A0.toUpperCase() + ' vs ' + B0.toUpperCase(), 'IL MATTONE A CONFRONTO', A0.toUpperCase() + ' O ' + B0.toUpperCase() + '?']
      hooks = [A0 + ' o ' + B0 + ': dove la casa ha reso di più?', 'Case a ' + A0 + ' e ' + B0 + ': come si confrontano davvero.', A0 + ' contro ' + B0 + ': il mattone in 30 secondi.']
      provs = [['Sai quanto rende davvero la tua casa,', '{g:al netto di tasse e costi}?'], ['Il mattone sembra solido.', 'Ma quanto pesa {g:sul tuo patrimonio}?']]
      tags = ['#immobiliare', '#' + norm(parts[0]).replace(/ /g, ''), '#' + norm(parts[1]).replace(/ /g, '')]
      sector = 'IMMOBILIARE • ' + cut(AB.toUpperCase(), 24)
    } else if (e) {
      P = e.p.slice(); titles = e.v; hooks = e.h; provs = e.r; tags = e.t; sector = e.s
    } else {
      var S = cut(subj, 40), Sl = /^[A-Z]{2}|^[A-Z][a-z]+\s+[A-Z]/.test(S) ? S : S.charAt(0).toLowerCase() + S.slice(1) // keep "ETF…" or "Milan Inter" as typed
      if (parts) P = [[A0 + ' o ' + B0 + ': cosa le distingue?', 'Due strade con pregi diversi.', 'Il confronto onesto mette {a:' + A0 + '} e {b:' + B0 + '} sugli stessi criteri e sullo stesso periodo.', 'confronto'],
        ['Su cosa si decide?', 'Sul risultato netto, non su quello di vetrina.', 'Conta quello che resta {g:dopo costi e tempo}: lì si vede la differenza vera.', 'obiettivo'],
        ['Perché due scelte simili finiscono lontane?', 'Le piccole differenze si sommano.', 'Un piccolo vantaggio ripetuto {g:ogni anno} diventa una distanza grande.', 'tempo'],
        ['Quindi chi vince?', 'Chi è avanti sui numeri, non sulle opinioni.', 'Tra {a:' + A0 + '} e {b:' + B0 + '} vince chi ottiene di più con meno, sullo stesso periodo.', 'crescita']]
      else if (listy && /error|sbagl/.test(low)) P = [['Qual è il primo errore?', 'Partire senza le basi.', 'Saltare le basi {g:costa tempo} dopo.', 'errore'], ['Serve andare veloci?', 'No: la fretta è un errore.', 'I risultati veri {a:chiedono tempo}.', 'tempo'], ['Copiare chi ci è riuscito funziona?', 'Non così com’è.', 'Quello che funziona per altri {b:va adattato} a te.', 'obiettivo'], ['Come capisci se sbagli?', 'Misurando.', 'Senza controllare i progressi {g:non sai se migliori}.', 'checklist'], ['E al primo ostacolo?', 'Si continua.', 'Gli intoppi {a:fanno parte} del percorso.', 'crescita']]
      else if (listy) P = [['Da dove si parte?', 'Dalle basi.', 'Prima capisci {a:come funziona} davvero.', 'checklist'], ['Serve un obiettivo?', 'Sì, concreto e con una data.', 'Un traguardo chiaro {b:ti tiene in rotta}.', 'obiettivo'], ['Quanto spesso?', 'Poco, ma con costanza.', 'La costanza {g:batte l’entusiasmo} del primo giorno.', 'tempo'], ['Qual è l’errore più comune?', 'Voler fare tutto subito.', 'Un passo alla volta {g:porta più lontano}.', 'errore'], ['Come vedi i progressi?', 'Misurandoli.', 'Quello che misuri {a:migliora}.', 'crescita']]
      else P = [['Di cosa parliamo?', capFirst(cut(S, 44)) + ', in tre risposte.', pick(['Tre domande semplici su {a:' + Sl + '}, una risposta alla volta.', 'Una cosa alla volta: {a:' + Sl + '}, senza giri di parole.'], 1), 'app'],
        ['Perché conta?', 'Perché cambia le scelte di ogni giorno.', pick(['Chi lo conosce bene {b:sceglie meglio} e non si affida al caso.', 'Chi lo conosce davvero {b:evita sorprese}.'], 2), 'obiettivo'],
        ['Qual è l’errore più comune?', 'Fermarsi alla superficie.', pick(['{g:Dare tutto per scontato} è il modo più rapido per sbagliare.', 'Partire senza un piano e {g:voler fare tutto subito}.'], 3), 'errore'],
        ['Da dove si comincia?', 'Dalle basi, un passo alla volta.', pick(['Le {a:basi solide} rendono facile tutto il resto.', 'Prima le basi, poi i dettagli: {a:in quest’ordine}.'], 4), 'checklist']]
      var SU = S.toUpperCase()
      titles = parts ? [cut(A0, 20).toUpperCase() + ' vs ' + cut(B0, 20).toUpperCase(), 'LE DIFFERENZE VERE', 'LA DIFFERENZA IN 30 SECONDI'] : listy ? [SU, 'COSA SAPERE', 'IN POCHI PASSI'] : [SU, 'SPIEGATO SEMPLICE', 'IN 30 SECONDI']
      hooks = parts ? [A0 + ' o ' + parts[1] + '? Ecco cosa cambia davvero.', 'Tutti scelgono tra ' + parts[0] + ' e ' + parts[1] + '. Pochi sanno perché.', 'La differenza tra ' + parts[0] + ' e ' + parts[1] + ', in 30 secondi.']
        : listy ? [capFirst(cut(raw0.replace(/[?!.]+$/, ''), 60)) + (/error|sbagl/.test(low) ? ': # errori da non fare.' : ': # passi per partire bene.'), 'Da dove si comincia? # punti, in ordine.', capFirst(cut(raw0.replace(/[?!.]+$/, ''), 60)) + '? Parti da qui.']
          : [capFirst(S) + ': quello che devi sapere in 30 secondi.', 'Tutti parlano di ' + Sl + '. Ecco cosa conta davvero.', capFirst(Sl) + ', spiegato semplice.']
      provs = parts ? [['Tu da che parte stai:', '{a:' + parts[0] + '} o {b:' + parts[1] + '}?'], ['Hai scelto', 'per {g:abitudine} o per davvero?']] : [['Adesso lo sai.', 'Il prossimo passo {g:è tuo}.'], ['Quanto ne sapevi davvero', 'di {a:' + cut(Sl, 40) + '}?']]
      tags = norm(subj).split(' ').filter(function (w) { return w.length >= 4 && STOP.indexOf(' ' + w + ' ') < 0 }).slice(0, 3).map(function (w) { return '#' + w })
      if (!tags.length) tags = ['#consigli']
      sector = (fin ? 'FINANZA' : 'GUIDA') + ' • ' + cut(SU, 24)
    }
    // counts: "5 errori" takes 5 points; a list rotates its order with the seed (every point keeps its own copy)
    var mode = C ? C.mode : city ? 'explainer' : e ? e.m : parts ? 'explainer' : listy ? 'list' : f.eur || f.pcts.length ? 'stat' : 'explainer'
    if (mode === 'list' && seed) { var rot = seed % P.length; P = P.slice(rot).concat(P.slice(0, rot)) }
    if (f.count && (mode === 'list' || !C)) P = P.slice(0, Math.max(2, Math.min(f.count, P.length)))
    else P = P.slice(0, 4) // a reel stays around 45 s at 1×: every point is a question plus its answer
    var nP = P.length, hash = function (s) { return String(s).replace(/#/g, nP) }

    /* chapters: the question first, then the answer (title + text, scene or big number) */
    var acc0 = seed % 2, chapters
    if (C && C.data) {
      chapters = C.chapters.map(function (c1, k) { return { startIdx: C.T[k][0], endIdx: C.T[k][1], accent: c1.accent || (k % 2 ? 'b' : 'a'), pill: 'ANNI ' + C.ys[C.T[k][0]] + '–' + C.ys[C.T[k][1]], q: c1.q, title: c1.title, html: mk(c1.text), speech: c1.q + ' ' + c1.title + ' ' + unmk(c1.text) } })
    } else if (C) {
      chapters = C.chapters.map(function (c1, k) { return { big: c1.big, caption: c1.caption, accent: c1.accent || (k % 2 ? 'b' : 'a'), pill: '', q: c1.q, title: c1.title, html: mk(c1.text), speech: c1.q + ' ' + c1.title + ' ' + unmk(c1.text) } })
    } else {
      var single = mode === 'stat' ? (f.pcts.length ? pctTxt(f.pcts[0]) : '€' + nf(f.eur, 0)) : ''
      chapters = P.map(function (p, k) {
        var q = hash(p[0]), t1 = hash(p[1])
        var ch = { accent: (k + acc0) % 2 ? 'b' : 'a', pill: t1.length <= 24 ? t1.replace(/[.?!]+$/, '').toUpperCase() : '', q: q, title: t1, html: mk(p[2]), speech: q + ' ' + t1 + ' ' + unmk(p[2]) }
        if (mode === 'explainer' && p[3]) ch.scene = p[3]
        if (mode === 'list') { ch.big = String(k + 1); ch.caption = t1.replace(/[.]+$/, ''); ch.pill = '' }
        if ((mode === 'news' || mode === 'explainer') && p[4]) ch.big = p[4]
        if (mode === 'stat') { ch.big = p[4] || (k ? GEN_STAT[k % 4] : single); ch.caption = t1.replace(/[.]+$/, '') }
        return ch
      })
      if (mode === 'list' || mode === 'stat') chapters.forEach(function (ch) { ch.pill = '' })
    }

    /* acts 1, 3, 4 */
    var hook = hash(pick(hooks, 0)), prov = pick(provs, 1)
    var disc = C ? C.disc : city ? (cityOf(A0) && cityOf(B0) ? 'Dati indicativi da fonti pubbliche (Immobiliare.it). Affitto: esempio ipotetico. Non è consulenza.' : cut('Esempio ipotetico, non dati reali di ' + A0 + ' e ' + B0 + '. Non è consulenza.', 120)) : e && e.d ? e.d : tax ? 'Informazione generale, non consulenza fiscale.' : fin ? 'Informazione generale, non consulenza finanziaria.' : 'Contenuto informativo generale.'
    var feats = arr(b0.features).map(obj).filter(function (x) { return str(x.title) }).slice(0, 4)
    var badge = pick(yv ? ['Tutto il tuo portafoglio, in un posto solo.', 'I tuoi numeri, sempre chiari.', 'Meno confusione, più controllo.'] : ['Tutto più chiaro, in un posto solo.', 'Il passo successivo è semplice.', 'Inizia da qui.'], 2)
    var ctaSpeech = pick(yv && !fin ? ['Segui Yourvest per altri spiegoni in 30 secondi. Link in bio.', 'Ti è servito? Segui Yourvest. Link in bio.'] : yv ? ['Con Yourvest vedi tutto il tuo portafoglio in un posto solo. Link in bio.', 'Tieni tutto sotto controllo con Yourvest. Link in bio.', 'Prova Yourvest: il link è in bio.'] : ['Scopri ' + say + '. Link in bio.', 'Prova ' + say + ': il link è in bio.'], 3)
    var raw = {
      format: opts.format, mode: mode, sector: sector, brand: { name: name },
      headerSubtitle: C ? C.header : city ? A0 + ' vs ' + B0 + ' • prezzi, affitti e rendimento netto' : capFirst(cut(raw0, 80)),
      intro: { title: C && !e ? C.title : hash(pick(titles, 0)), subtitle: C ? C.sub : city && f.years ? f.years + ' ANNI DI MATTONE' : pick(['IN 30 SECONDI', 'LE RISPOSTE, IN BREVE', 'LA VERSIONE SEMPLICE', 'SENZA GIRI DI PAROLE'], 1), description: hook, speech: hook },
      chapters: chapters,
      provocation: { line1: mk(prov[0]), line2: mk(prov[1]), speech: unmk(prov[0]) + ' ' + unmk(prov[1]) },
      cta: { badge: badge, subtitle: yv ? 'Yourv€$t mette insieme i tuoi investimenti, con il fisco italiano già fatto:' : '', features: feats, button: 'Link in bio', speech: ctaSpeech },
      disclaimer: disc,
    }
    if (C && C.data) { raw.series = C.series; raw.unit = { prefix: '€', negativePrefix: '-€', suffix: '', spreadSuffix: '', decimals: 0, higherIsBetter: true }; raw.data = C.data; raw.milestones = C.milestones; raw.chartWatermark = 'VALORE NEL TEMPO • ESEMPIO IPOTETICO' }
    var config = validate(raw)

    /* the post: three titles, body, a ~30 s script (video formats only), CTA, hashtags; every point = question + answer */
    var plainPts = P.map(function (p, k) { return (mode === 'list' ? (k + 1) + '. ' : '') + hash(p[0]) + ' ' + hash(p[1]) + ' ' + unmk(p[2]) })
    var example = C ? C.example : city ? 'Esempio ipotetico: una casa da 250.000 € affittata a 1.000 € al mese rende il 4,8% lordo e circa il 3% netto, dopo cedolare secca al 21% e 2.000 € di costi l’anno.' : e && e.x ? e.x : ''
    var proQ = unmk(prov[0]) + ' ' + unmk(prov[1])
    var body = plainPts.concat(example ? [example] : []).concat([proQ, disc]).join('\n\n')
    var tagName = yv ? '#yourvest' : '#' + (norm(name).replace(/ /g, '') || 'brand')
    var hashtags = tags.concat([tagName, fin ? '#educazionefinanziaria' : '#consigli']).filter(function (h, i, a) { return a.indexOf(h) === i }).slice(0, 5)
    var cta = pick(yv && !fin ? ['Segui Yourv€$t per altri spiegoni in 30 secondi: link in bio.', 'Ti è servito? Salva il post e segui Yourv€$t.'] : yv ? ['Tieni tutto sotto controllo con Yourv€$t: link in bio.', 'Vuoi vederlo sui tuoi numeri? Yourv€$t, link in bio.', 'Salva il post e prova Yourv€$t: link in bio.'] : ['Scopri ' + name + ': link in bio.', 'Salva il post e scopri ' + name + ': link in bio.'], 4)
    var script = !TEXT_KINDS[kind] ? [
      { label: 'HOOK', seconds: 3, text: hook },
      { label: 'CONTESTO', seconds: 7, text: plainPts[0] },
      { label: 'VALORE', seconds: 10, text: plainPts.slice(1, 3).join(' ') },
      { label: 'ESEMPIO', seconds: 6, text: example || plainPts[3] || proQ },
      { label: 'CTA', seconds: 4, text: ctaSpeech }] : []
    return { config: config, draft: { titles: [0, 1, 2].map(function (k) { return hash(hooks[(seed + k) % hooks.length]) }), body: body, script: script, cta: cta, hashtags: hashtags } }
  }


  /* ---------- everyday businesses: ready advice by trade, general and true; never prices, figures or claims about the owner's shop ----------
     re = topics it answers, u = trades whose 30-day plan can use it, h = hooks, v = reel title, p = [question, answer, why], r = closing question, c = the one invitation, t = hashtags, d = note under health topics */
  var MED = 'Informazione generale: non sostituisce il parere di un medico.'
  var GUIDES = [
    { re: /^(?!.*\bapp\b).*(?:\bturni\b|gestione del personale)/, u: /\bturni\b/, v: 'TURNI SENZA CAOS', i: 'orologio chat calendario gruppo notifica', h: ['I turni nel gruppo WhatsApp? Ecco perché ti fanno impazzire.', 'Il problema dei turni non è farli. È cambiarli.', 'Turni della settimana: tre regole per evitare il caos.'],
      p: [['Perché in chat ci si perde?', 'L’ultima versione non si trova.', 'Tra messaggi e foto nessuno sa {a:qual è il turno giusto}.'], ['Qual è la prima regola?', 'Un posto solo.', 'Un unico calendario {b:che vedono tutti}: se non è lì, non vale.'], ['E i cambi?', 'Si chiedono sempre allo stesso modo.', 'Chi chiede, chi accetta e {g:chi conferma}: tre passaggi, niente equivoci.'], ['Quando pubblicarli?', 'Con anticipo e sempre lo stesso giorno.', 'Chi conosce i turni prima {a:chiede meno cambi} dopo.']],
      r: ['Quanti messaggi servono', 'per {g:cambiare un turno} da te?'], c: 'Condividi il post con chi fa i turni ogni settimana.', t: ['#turni', '#gestionepersonale', '#piccoleimprese'] },
    { re: /\bapp\b|\bsoftware\b|gestionale|\bexcel\b/, u: /\bapp\b|software|gestionale/, v: 'L’APP GIUSTA PER TE', i: 'telefono bersaglio laptop gruppo scudo', h: ['Prima di scegliere un’app, prova a fare questo.', 'Un’altra app da imparare? Solo se ti toglie lavoro.', 'Come capire in un giorno se un’app fa per te.'],
      p: [['Da dove si parte?', 'Da un solo problema.', 'Scrivi quale attività {a:ti ruba più tempo}: l’app deve risolvere quella.'], ['Come provarla?', 'Con un caso vero.', 'Usala su {b:una giornata reale}, non sull’esempio già pronto.'], ['Chi deve provarla?', 'Chi la userà davvero.', 'Se il più impaziente del gruppo {g:la capisce subito}, è un buon segno.'], ['Cosa controllare prima di decidere?', 'I tuoi dati.', 'Verifica di poterli {a:esportare} e chi li può vedere.']],
      r: ['Quale lavoro ti piacerebbe', '{g:non fare più a mano}?'], c: 'Salva il post prima di scegliere la prossima app.', t: ['#app', '#produttività', '#lavoro'] },
    { re: /tagliatell|tortellin|ravioli|lasagn|sfoglia|\bpasta (?:fresca|fatta|all uovo)|\bragu\b/, u: /pasta fresca|pastificio|tagliatell|sfoglia/, v: 'PASTA FATTA A MANO', i: 'posate pane orologio fuoco occhio', h: ['Perché la pasta fatta a mano tiene meglio il sugo?', 'La sfoglia fatta a mano si riconosce al primo boccone.', 'Pasta fresca o secca? Ecco cosa cambia nel piatto.'],
      p: [['Perché il sugo resta attaccato?', 'La superficie è ruvida.', 'Il mattarello lascia la sfoglia {a:porosa}: il condimento si aggrappa invece di scivolare.'], ['Perché cuoce così in fretta?', 'È fresca, non secca.', 'Bastano {b:pochi minuti}: assaggiala presto e scolala appena è pronta.'], ['E il ragù?', 'Vuole il suo tempo.', 'Cotto {g:piano e a lungo} diventa più morbido e saporito: la fretta si sente.'], ['Come la riconosci?', 'Non è tutta uguale.', 'Bordi e spessore {a:un po’ diversi} sono il segno della mano, non un difetto.']],
      r: ['Tu come la preferisci:', '{a:ragù} o {b:burro e salvia}?'], c: 'Scrivici nei commenti il tuo condimento preferito.', t: ['#pastafresca', '#fattoamano', '#cucinaitaliana'] },
    { re: /(?:tavol|cena|cene|pranzo|ristorant)\w* .*(?:settimana|infrasettiman)/, u: /ristor|trattor|osteri|pizzeri/, v: 'A CENA IN SETTIMANA', i: 'posate calice chat calendario telefono', h: ['A cena fuori solo il sabato? Prova un mercoledì.', 'Il momento migliore per uscire a cena non è il sabato.', 'Vuoi una cena tranquilla? Scegli il giorno giusto.'],
      p: [['Perché in settimana?', 'C’è più calma.', 'Di solito la sala è {a:meno piena}: si parla senza alzare la voce e si resta a tavola senza fretta.'], ['Cosa cambia per te?', 'Più tempo per le domande.', 'È più facile farsi {b:consigliare} un piatto, un vino o una variante.'], ['Cosa scrivere quando prenoti?', 'Giorno, ora e persone.', 'Aggiungi {g:allergie, seggiolini o compleanni}: saperlo prima aiuta la cucina.'], ['E se cambi idea?', 'Basta un messaggio.', 'Avvisare {a:appena puoi} libera il tavolo per qualcun altro.']],
      r: ['Se dovessi scegliere una sera,', '{g:quale sarebbe}?'], c: 'Scrivici giorno, ora e numero di persone: al tavolo pensiamo noi.', t: ['#cenafuori', '#ristorante', '#prenotazione'] },
    { re: /\bpizz\w+/, u: /pizz/, v: 'IL SEGRETO È IL TEMPO', i: 'pizza clessidra bilancia fuoco occhio', h: ['Una buona pizza comincia il giorno prima.', 'Impasto leggero? Il segreto è il tempo, non la farina.', 'Perché certi impasti sono più leggeri di altri?'],
      p: [['Perché si lascia riposare?', 'Per dare tempo ai lieviti.', 'Durante il riposo l’impasto sviluppa {a:profumo e sapore} che la fretta non dà.'], ['Meno lievito è meglio?', 'Sì, se c’è più tempo.', 'Con {b:poco lievito e tante ore} il gusto resta pulito e la mollica si apre.'], ['Cosa fa il forno?', 'Il calore forte decide.', 'Una cottura {g:rapida e molto calda} lascia il bordo croccante e l’interno morbido.'], ['Come lo capisci a occhio?', 'Guarda dentro.', 'Bolle {a:irregolari} e bordo leggero raccontano una lievitazione fatta bene.']],
      r: ['Bordo alto o', '{g:sottile e croccante}?'], c: 'Scrivici nei commenti da che parte stai.', t: ['#pizza', '#impasto', '#lievitazione'] },
    { re: /\bvin[oi]\b|\bcalice\b/, u: /ristor|trattor|osteri|enotec|\bvin[oi]\b|cantina/, v: 'CHE VINO SCELGO?', i: 'calice posate bottiglia termometro chat', h: ['Rosso o bianco? Guarda il piatto, non il colore.', 'Tre regole semplici per scegliere il vino giusto.', 'Non sai che vino ordinare? Parti da qui.'],
      p: [['Da dove si parte?', 'Dal piatto più importante.', 'Piatti {a:leggeri} con vini leggeri, piatti {b:ricchi} con vini più strutturati.'], ['E con i piatti grassi?', 'Serve freschezza.', 'Un vino {g:acido o con le bollicine} pulisce la bocca tra un boccone e l’altro.'], ['Conta la temperatura?', 'Moltissimo.', 'Un rosso {b:troppo caldo} sembra solo alcolico: pochi minuti al fresco lo migliorano.'], ['Hai un dubbio?', 'Chiedi a chi serve.', 'Di’ {a:cosa mangi e cosa ti piace}: bastano due indicazioni.']],
      r: ['Qual è l’abbinamento', 'che {g:non cambieresti mai}?'], c: 'Salva il post per la prossima cena.', t: ['#vino', '#abbinamenti', '#winelover'] },
    { re: /\bcaffe\b|\bespresso\b|cappuccin/, u: /\bbar\b|caff|torrefaz/, v: 'UN BUON ESPRESSO', i: 'tazza occhio chicco cuore goccia', h: ['Il caffè buono si riconosce prima di berlo.', 'Il tuo espresso è fatto bene? Guarda la crema.', 'Amaro o bruciato? Nel caffè non è la stessa cosa.'],
      p: [['Cosa guardare subito?', 'La crema.', 'Fine, compatta e {a:color nocciola}: se sparisce in un attimo, qualcosa non va.'], ['Perché a volte sa di bruciato?', 'Spesso è la macchina.', 'Macinatura sbagliata o {b:attrezzatura poco pulita} si sentono in tazza.'], ['Serve lo zucchero?', 'Prima assaggialo senza.', 'Un espresso equilibrato ha già una sua {g:dolcezza}.'], ['E l’acqua prima?', 'Sì, un sorso.', 'Pulisce la bocca e fa sentire {a:meglio i profumi}.']],
      r: ['Al mattino tu sei', 'da {a:espresso} o da {b:cappuccino}?'], c: 'Scrivici nei commenti la tua colazione ideale.', t: ['#caffè', '#espresso', '#colazione'] },
    { re: /\btort[ae]\b|pasticcer/, u: /pasticcer|\btort[ae]\b|cake/, v: 'LA TORTA GIUSTA', i: 'torta gruppo mela calendario neve', h: ['Torta su ordinazione: 4 cose da dire subito.', 'Ordini una torta? Non partire dalla decorazione.', 'La torta perfetta comincia da una domanda.'],
      p: [['Qual è la prima cosa da dire?', 'Quante persone siete.', 'Dal numero di {a:porzioni} dipendono forma, altezza e tempi.'], ['Poi?', 'Allergie e gusti.', 'Frutta secca, latte, uova, glutine: {b:meglio dirlo prima} che scoprirlo a tavola.'], ['Quando ordinarla?', 'Con anticipo.', 'Le decorazioni fatte a mano {g:chiedono tempo}, soprattutto nei fine settimana.'], ['E il trasporto?', 'Conta il caldo.', 'Creme e panna viaggiano {a:al fresco}: chiedi come conservarla fino al taglio.']],
      r: ['Crema, cioccolato', 'o {g:frutta fresca}?'], c: 'Salva il post per la prossima festa.', t: ['#pasticceria', '#torte', '#suordinazione'] },
    { re: /ristorant|trattor|osteri|\bmenu\b|piatt[oi] (?:di stagion|del giorno|tipic)|cucina (?:di stagion|tipica|casaling|tradizional)|ingredienti (?:fresc|di stagion)/, u: /ristor|trattor|osteri|agriturism/, v: 'CUCINA DI STAGIONE', i: 'foglia sole posate chat scudo', h: ['Perché un buon menù cambia durante l’anno?', 'Un menù corto è spesso una buona notizia.', 'Cosa racconta un menù prima ancora di ordinare.'],
      p: [['Perché cambiano i piatti?', 'Cambia la stagione.', 'Frutta e verdura {a:nel loro momento} hanno più sapore e viaggiano meno.'], ['Un menù corto è un limite?', 'Spesso è un pregio.', 'Con meno piatti è più facile lavorare {b:ingredienti freschi} ogni giorno.'], ['Come scegliere?', 'Chiedi cosa consigliano oggi.', 'Chi è in cucina sa {g:cosa è arrivato di buono}.'], ['E se hai un’allergia?', 'Dillo subito.', 'Prima di ordinare, non dopo: così la cucina può {a:organizzarsi}.']],
      r: ['Qual è il piatto', 'che {g:aspetti tutto l’anno}?'], c: 'Scrivici nei commenti il tuo piatto di stagione.', t: ['#cucinadistagione', '#ristorante', '#mangiarebene'] },

    { re: /\bsquat\b/, u: /palestr|fitness|personal trainer|cross/, m: 'list', v: '# ERRORI NELLO SQUAT', i: 'manubrio persona persona persona manubrio', h: ['Squat: # errori che fanno quasi tutti all’inizio.', 'Il tuo squat è corretto? Controlla questi # punti.', 'Prima di aggiungere peso allo squat, guarda qui.'],
      p: [['I talloni si sollevano?', 'Tieni tutto il piede a terra.', 'Il peso va distribuito su {a:tutta la pianta}: se il tallone si alza, scendi un po’ meno.'], ['Le ginocchia cadono verso l’interno?', 'Seguono la punta dei piedi.', 'Spingile {b:nella stessa direzione} delle dita per tutto il movimento.'], ['La schiena si arrotonda?', 'Fermati prima.', 'Scendi solo finché riesci a tenerla {g:ferma e neutra}: la profondità arriva con la pratica.'], ['Hai già aggiunto peso?', 'Prima la tecnica.', 'Impara il movimento {a:a corpo libero}, poi carica un po’ alla volta.']],
      r: ['Quale di questi errori', '{g:ti riconosci}?'], c: 'Salva il post e riguardalo prima del prossimo allenamento.', t: ['#squat', '#tecnica', '#allenamento'], d: 'Se hai dolore o problemi alle articolazioni, chiedi prima a un medico.' },
    { re: /(?:ricominci|ripart|riprend|torna|inizia)\w* .*(?:allen|palestr|in forma|a correre|sport)/, u: /palestr|fitness|personal trainer|sportiv/, v: 'RICOMINCIA COSÌ', i: 'manubrio batteria calendario grafico cuore', h: ['Fermo da anni? Non ripartire da dove avevi lasciato.', 'Ricominciare ad allenarsi: il primo mese conta così.', 'Vuoi tornare in forma? Parti più piano di quanto pensi.'],
      p: [['Quanto fare all’inizio?', 'Meno di quello che riesci.', 'Finire con {a:un po’ di energia} ti fa tornare; finire distrutto ti fa smettere.'], ['Quante volte a settimana?', 'Poche, ma fisse.', 'Scegli {b:giorni e orari precisi} e trattali come un appuntamento.'], ['Come capisci se migliori?', 'Segna quello che fai.', 'Due righe dopo ogni allenamento mostrano {g:progressi} che lo specchio non vede.'], ['E se salti una volta?', 'Riprendi dalla prossima.', 'Una seduta persa non conta: {a:conta non perderne due di fila}.']],
      r: ['Cosa ti ha fermato', '{g:l’ultima volta}?'], c: 'Condividi il post con chi vuole ricominciare insieme a te.', t: ['#ricominciare', '#allenamento', '#costanza'], d: 'Dopo una lunga pausa, o se hai problemi di salute, senti prima il tuo medico.' },
    { re: /riscaldament\w* .*(?:allen|muscol|palestr|sport|cors)|\bstretching\b|riscaldarsi prima/, u: /palestr|fitness|personal trainer|sportiv/, v: 'PRIMA DI ALLENARTI', i: 'cuore persona manubrio foglia orologio', h: ['Salti il riscaldamento? Ecco cosa ti perdi.', 'Il riscaldamento non è tempo perso.', 'I primi minuti decidono come va l’allenamento.'],
      p: [['A cosa serve?', 'A preparare muscoli e articolazioni.', 'Si parte piano e si {a:aumenta gradualmente}: il corpo risponde meglio.'], ['Cosa fare?', 'I movimenti che userai dopo.', 'Gli stessi esercizi, {b:più leggeri e più lenti}, sono già un ottimo inizio.'], ['Lo stretching da fermi?', 'Meglio alla fine.', 'Prima preferisci {g:movimenti controllati}; le posizioni tenute a lungo lasciale a dopo.'], ['Quanto deve durare?', 'Finché ti senti pronto.', 'Se fa freddo o ti alleni presto, {a:prenditi qualche minuto in più}.']],
      r: ['Tu il riscaldamento', 'lo fai {g:sempre}?'], c: 'Salva il post e provalo nel prossimo allenamento.', t: ['#riscaldamento', '#allenamento', '#mobilità'], d: 'Informazione generale: in caso di dolore chiedi a un medico.' },
    { re: /\ballenament\w*|\ballenars\w*|\bpalestr\w*|\bfitness\b|personal trainer|\bpilates\b|\byoga\b|crossfit/, u: /palestr|fitness|personal trainer|pilates|yoga|cross|danza|sportiv/, v: 'ALLENARSI CON COSTANZA', i: 'manubrio calendario gruppo occhio bersaglio', h: ['La motivazione passa. Ecco cosa ti fa continuare.', 'Perché in gruppo si salta meno l’allenamento?', 'Allenarsi con costanza: conta più il metodo della voglia.'],
      p: [['Cosa aiuta a non mollare?', 'Un orario fisso.', 'Quando è {a:già in agenda} non devi decidere ogni volta.'], ['Perché in compagnia è più facile?', 'Qualcuno ti aspetta.', 'Sapere che {b:gli altri ci sono} rende più difficile rimandare.'], ['A cosa serve chi ti segue?', 'A correggerti.', 'Un occhio esperto vede {g:gli errori} che da solo non noti.'], ['Quale obiettivo darsi?', 'Uno che dipende da te.', '«Mi alleno due volte a settimana» funziona meglio di {a:«voglio cambiare»}.']],
      r: ['Ti alleni meglio', '{a:da solo} o {b:in gruppo}?'], c: 'Scrivici nei commenti cosa ti fa tornare ad allenarti.', t: ['#allenamento', '#costanza', '#fitness'] },

    { re: /vetro soffiato|ceramica artistica|ceramist|artigianato|(?:oggett|borse?|gioiell|mobil|lampad|vas|candel)\w* .*(?:artigianal|fatt[oaie] a mano)/, u: /artigianato|lampade artigianal|ceramist|vetro soffiato|handmade|gioielli artigianal/, v: 'FATTO A MANO', i: 'attrezzi persona stella chat cuore', h: ['Due pezzi fatti a mano non sono mai identici.', 'Quella piccola bolla nel vetro non è un difetto.', 'Come si riconosce un oggetto fatto davvero a mano?'],
      p: [['Perché non sono tutti uguali?', 'Li fa una persona.', 'Forma, spessore e colore {a:cambiano leggermente} da un pezzo all’altro.'], ['Le imperfezioni sono difetti?', 'Quasi mai.', 'Una piccola {b:bolla, una venatura, un segno} raccontano come è nato l’oggetto.'], ['Cosa chiedere prima di comprare?', 'Chi lo fa e come.', 'Chi conosce il pezzo sa dirti {g:materiale, lavorazione e cura}.'], ['Come farlo durare?', 'Pulizia delicata.', 'Panno morbido e {a:niente prodotti aggressivi}: nel dubbio, chiedi a chi lo vende.']],
      r: ['Preferisci un oggetto perfetto', 'o {g:uno unico}?'], c: 'Scrivici nei commenti qual è il pezzo a cui tieni di più.', t: ['#artigianato', '#fattoamano', '#pezziunici'] },
    { re: /\blampad\w*|illuminazione|\bluc[ei] (?:calda|fredda|giusta|per il|per la|in casa|in soggiorno)/, u: /lampad|illuminaz/, v: 'LA LUCE GIUSTA', i: 'lampadina libro sole divano occhio', h: ['La lampada giusta? Prima decidi cosa farai lì sotto.', 'Un solo lampadario non basta: ecco come illuminare il soggiorno.', 'Il tuo soggiorno sembra spento? Forse è la luce.'],
      p: [['Da dove si parte?', 'Da cosa fai in quell’angolo.', 'Per leggere serve una luce {a:diretta}, per rilassarti una {b:diffusa}.'], ['Meglio calda o fredda?', 'In soggiorno, calda.', 'Sulla scatola cerca un valore vicino a {g:2700–3000 K}: è la luce che fa atmosfera.'], ['Quante ne servono?', 'Più di una.', 'Due o tre punti {a:ad altezze diverse} danno profondità alla stanza.'], ['Dove metterla?', 'Fuori dallo sguardo.', 'Da seduto non dovresti vedere {b:la lampadina}: se abbaglia, spostala o abbassala.']],
      r: ['Qual è l’angolo di casa', 'che {g:ha bisogno di luce}?'], c: 'Salva il post prima di scegliere la prossima lampada.', t: ['#illuminazione', '#arredamento', '#casa'] },
    { re: /\bregal[oi]\b|regalar/, u: /negozi|bottega|boutique|gioieller|libreri|regal/, v: 'IL REGALO GIUSTO', i: 'regalo persona cuore etichetta penna', h: ['Non sai cosa regalare? Smetti di pensare all’oggetto.', 'Il regalo giusto parte da una domanda.', 'Regalo dell’ultimo minuto? Fatti queste domande.'],
      p: [['Da dove si parte?', 'Da come passa le giornate.', 'Un regalo {a:che si usa} viene ricordato più di uno che si guarda.'], ['Hai un dubbio tra due?', 'Scegli il più personale.', 'Un dettaglio che dice {b:«ho pensato a te»} vale più della grandezza.'], ['E se sbagli?', 'Chiedi del cambio.', 'Prima di pagare informati su {g:tempi e condizioni}: ti toglie il pensiero.'], ['Manca qualcosa?', 'Due righe scritte a mano.', 'Un biglietto {a:sincero} rende speciale anche un regalo semplice.']],
      r: ['Qual è il regalo', 'che {g:non hai mai dimenticato}?'], c: 'Salva il post per la prossima occasione.', t: ['#ideeregalo', '#regali', '#negozio'] },
    { re: /abbigliament|\bvestit[oi]\b|\boutfit\b|guardaroba|\bjeans\b|\bmaglion\w*|\bgiacc\w+/, u: /abbigliam|boutique|sartori/, v: 'COMPRA MENO, SCEGLI MEGLIO', i: 'maglietta puzzle forbici persona etichetta', h: ['Armadio pieno e niente da mettere? Prova così.', 'Prima di comprare un capo, fai questa prova.', 'Un capo buono si riconosce da dentro.'],
      p: [['Come capire se lo userai?', 'Abbinalo a mente.', 'Se non ti vengono in mente {a:tre cose che hai già}, probabilmente resterà nell’armadio.'], ['Come vedere la qualità?', 'Guarda le cuciture.', 'Rovescialo: fili tirati e {b:cuciture irregolari} si vedono subito.'], ['La taglia sull’etichetta basta?', 'No, provalo.', 'Siediti e alza le braccia: deve {g:seguirti nei movimenti}.'], ['Come farlo durare?', 'Leggi l’etichetta.', 'Lavaggi {a:meno caldi} e al rovescio aiutano colori e tessuto.']],
      r: ['Qual è il capo', 'che {g:metti sempre}?'], c: 'Salva il post prima del prossimo acquisto.', t: ['#stile', '#abbigliamento', '#guardaroba'] },
    { re: /\bpiant[ae]\b.*(?:casa|appartament|interno|annaffi|innaffi|vaso|foglie)|annaffiare|innaffiare/, u: /vivai|fiorist|\bpiante\b|garden/, v: 'PIANTE CHE DURANO', i: 'pianta goccia sole foglia valigia', h: ['La tua pianta soffre? Forse la annaffi troppo.', 'Prima di annaffiare, tocca la terra.', 'Le piante di casa muoiono quasi sempre per questo.'],
      p: [['Quando annaffiare?', 'Quando la terra è asciutta.', 'Infila un dito nel vaso: se è {a:ancora umida}, aspetta.'], ['Dove metterla?', 'Vicino alla luce giusta.', 'Molte piante da interno amano luce {b:intensa ma non diretta}.'], ['Perché ingialliscono le foglie?', 'Spesso è troppa acqua.', 'Controlla che il vaso {g:abbia i fori} e che nel sottovaso non resti acqua.'], ['Quale scegliere se sei spesso via?', 'Una che perdona.', 'Chiedi piante {a:che sopportano la sete}: ce ne sono di bellissime.']],
      r: ['Quante piante', '{g:hai in casa}?'], c: 'Salva il post per la prossima volta che annaffi.', t: ['#piante', '#pianteincasa', '#polliceverde'] },

    { re: /mal di schiena|\bschiena\b|\bpostur\w*|lombar/, u: /fisio|osteo|postur/, v: 'SCHIENA E SCRIVANIA', i: 'laptop persona orologio occhio croce', h: ['Mal di schiena in ufficio? La sedia c’entra solo in parte.', 'La posizione migliore alla scrivania? La prossima.', 'Ore seduto e schiena rigida: da dove cominciare.'],
      p: [['Qual è la posizione giusta?', 'Quella che cambi spesso.', 'Anche una buona postura {a:stanca}, se la tieni per ore.'], ['Ogni quanto muoversi?', 'Spesso e per poco.', 'Alzati per una telefonata, un bicchiere d’acqua, {b:due passi}.'], ['Come sistemare la scrivania?', 'Schermo all’altezza degli occhi.', 'Piedi appoggiati e {g:avambracci sostenuti}: le spalle restano rilassate.'], ['Quando farsi vedere?', 'Se non passa o peggiora.', 'Con formicolio, {a:perdita di forza} o dolore forte senti subito un medico.']],
      r: ['Da quanto tempo', 'sei seduto {g:adesso}?'], c: 'Salva il post e alzati per due minuti.', t: ['#maldischiena', '#postura', '#benessere'], d: MED },
    { re: /osteopat/, u: /fisio|osteo/, v: 'FISIOTERAPISTA O OSTEOPATA?', i: 'croce persona cuore termometro laurea', h: ['Fisioterapista o osteopata: a chi rivolgersi?', 'Fisioterapista e osteopata non fanno lo stesso lavoro.', 'Hai un dolore e non sai chi chiamare? Parti da qui.'],
      p: [['Cosa fa il fisioterapista?', 'Riabilita.', 'È un professionista sanitario {a:laureato e iscritto all’Ordine}: lavora sul recupero del movimento, anche con esercizi.'], ['E l’osteopata?', 'Lavora con le mani.', 'Usa {b:tecniche manuali}; in Italia la legge ha riconosciuto la professione più di recente.'], ['Da chi si comincia?', 'Dal medico, se il dolore è nuovo o forte.', 'Una {g:valutazione} chiarisce la causa e indirizza dalla persona giusta.'], ['Cosa chiedere sempre?', 'Titolo ed esperienza.', 'È una domanda normale: un professionista serio {a:risponde volentieri}.']],
      r: ['Tu sapevi già', '{g:la differenza}?'], c: 'Condividi il post con chi rimanda da mesi.', t: ['#fisioterapia', '#osteopatia', '#salute'], d: MED },
    { re: /fisioterap|riabilitazion|prima visita|visita (?:medica|specialistica)|nutrizionist/, u: /fisio|osteo|medic|nutrizion|poliambulator/, v: 'LA PRIMA VISITA', i: 'calendario documento orologio pillola chat', h: ['Prima visita? Arriva con queste 4 cose.', 'La tua prima visita rende di più se ti prepari.', 'Cosa portare alla prima visita, e cosa chiedere.'],
      p: [['Cosa portare?', 'Referti ed esami recenti.', 'Anche quelli che ti sembrano {a:poco importanti}: li valuta chi ti visita.'], ['Cosa raccontare?', 'Quando è iniziato.', 'Annota {b:cosa lo peggiora e cosa lo migliora}: a memoria si dimentica.'], ['Cosa dire subito?', 'Farmaci e allergie.', 'Un elenco {g:scritto} evita errori e fa risparmiare tempo.'], ['Cosa chiedere alla fine?', 'Il passo successivo.', 'Esci sapendo {a:cosa fare a casa} e quando rivedersi.']],
      r: ['Qual è la domanda che', '{g:dimentichi sempre di fare}?'], c: 'Salva il post per il prossimo appuntamento.', t: ['#primavisita', '#salute', '#prevenzione'], d: MED },
    { re: /\bdent[ei]\b|\bdentist\w*|spazzolin|\bgengiv\w*|igiene orale/, u: /dentist|odontoiatr/, v: 'DENTI: LE BASI', i: 'dente cuore orologio goccia calendario', h: ['Lavi i denti con forza? Non serve, anzi.', 'Lo spazzolino da solo non arriva dappertutto.', 'Denti puliti davvero: le basi che si saltano.'],
      p: [['Meglio spazzolare forte?', 'No, con delicatezza.', 'Troppa pressione può {a:irritare le gengive}: contano movimento e tempo.'], ['Quanto a lungo?', 'Circa due minuti.', 'Due volte al giorno, con {b:dentifricio al fluoro}, senza dimenticare l’interno.'], ['E tra un dente e l’altro?', 'Filo o scovolino.', 'Lì le setole {g:non arrivano}: basta una volta al giorno.'], ['Quando andare dal dentista?', 'Prima che faccia male.', 'I controlli servono a trovare i problemi {a:quando sono piccoli}.']],
      r: ['Il filo interdentale', 'lo usi {g:davvero}?'], c: 'Salva il post e provalo stasera.', t: ['#igieneorale', '#denti', '#prevenzione'], d: 'Informazione generale: non sostituisce il parere del dentista.' },

    { re: /\bcapelli\b|parrucchier|\btinta\b|messa in piega|\bbarbier\w*/, u: /parrucch|barbier|hair/, v: 'CAPELLI: PRIMA DEL TAGLIO', i: 'forbici fotocamera orologio tavolozza goccia', h: ['Dal parrucchiere, una foto vale più di mille parole.', '«Solo una spuntatina»: spiegati meglio così.', 'Vuoi un taglio che ti piaccia anche a casa?'],
      p: [['Come farsi capire?', 'Porta una foto.', 'Meglio due: una che {a:ti piace} e una che {b:non vuoi}.'], ['Cosa dire subito?', 'Quanto tempo hai al mattino.', 'Il taglio giusto è quello che {g:riesci a gestire} tutti i giorni.'], ['E per il colore?', 'Racconta i trattamenti passati.', 'Tinte e decolorazioni precedenti {a:cambiano il risultato}.'], ['Come farlo durare?', 'Acqua tiepida e calore moderato.', 'Phon e piastra {b:troppo caldi} rovinano i capelli in fretta.']],
      r: ['Taglio netto', 'o {g:un passo alla volta}?'], c: 'Salva il post per il prossimo appuntamento.', t: ['#capelli', '#parrucchiere', '#haircare'] },
    { re: /skincare|\bviso\b|estetista/, u: /estetist|centro estetic|skincare/, v: 'PELLE: MENO È MEGLIO', i: 'fiore goccia sole orologio croce', h: ['Skincare in 10 passaggi? Ne bastano 3.', 'Troppi prodotti possono irritare la pelle.', 'La tua routine viso può essere più semplice.'],
      p: [['Qual è la base?', 'Detergere, idratare, proteggere.', 'Tre gesti fatti {a:ogni giorno} valgono più di dieci fatti ogni tanto.'], ['Il passo che si salta?', 'La protezione solare.', 'Serve {b:anche in città}, non solo al mare.'], ['Come provare un prodotto nuovo?', 'Uno alla volta.', 'Se la pelle reagisce, sai {g:subito quale togliere}.'], ['E se la pelle si arrossa spesso?', 'Fermati e chiedi.', 'Un {a:dermatologo} capisce la causa; altri prodotti possono peggiorare.']],
      r: ['Quanti prodotti usi', '{g:ogni mattina}?'], c: 'Salva il post e semplifica la tua routine.', t: ['#skincare', '#cura', '#bellezza'], d: MED },

    { re: /vend\w* (?:una |la )?casa|annunci\w* .*casa|agenzia immobiliare/, u: /immobiliar/, v: 'VENDI CASA? PRIMA QUESTO', i: 'casa documento sole fotocamera chat', h: ['Vendi casa? Le foto vengono dopo questi passi.', 'Una casa pronta si vende con meno sorprese.', 'Prima dell’annuncio, controlla i documenti.'],
      p: [['Da dove si parte?', 'Dai documenti.', 'Planimetria, atto e {a:attestato energetico}: se manca qualcosa, meglio saperlo subito.'], ['Come preparare le stanze?', 'Togli, non aggiungere.', 'Spazi {b:ordinati e luminosi} sembrano più grandi, anche in foto.'], ['Quando fare le foto?', 'Di giorno.', 'Tende aperte e {g:luce naturale}: la prima foto decide se si continua a guardare.'], ['Cosa dire dei difetti?', 'La verità.', 'Un problema detto prima {a:costa meno fiducia} di uno scoperto dopo.']],
      r: ['Cosa guardi per prima', 'in un {g:annuncio}?'], c: 'Salva il post se stai pensando di vendere.', t: ['#venderecasa', '#immobiliare', '#casa'] },
    { re: /preventiv|prima di firmare/, u: /avvocat|commercialist|consulen|notai|architett|geometr|idraulic|elettricist|\bimpresa\b|ristrutturaz/, v: 'PRIMA DI FIRMARE', i: 'penna documento calendario bilancia valigetta', h: ['Un buon preventivo risponde a queste domande.', 'Prima di firmare un preventivo, chiedi questo.', 'Il preventivo più basso non è sempre il più economico.'],
      p: [['Cosa deve esserci scritto?', 'Cosa è incluso e cosa no.', 'Le sorprese arrivano quasi sempre da quello che {a:non è scritto}.'], ['Cosa chiedere sui tempi?', 'Inizio, fine, passaggi.', 'Una {b:data per ogni fase} aiuta tutti a non rincorrersi.'], ['Come confrontarne due?', 'A parità di lavoro.', 'Se le voci sono diverse, {g:non stai confrontando la stessa cosa}.'], ['Cosa preparare tu?', 'Le informazioni che hai già.', 'Documenti e obiettivi chiari rendono la risposta {a:più precisa}.']],
      r: ['Qual è la voce che', '{g:controlli per prima}?'], c: 'Salva il post per il prossimo preventivo.', t: ['#preventivo', '#consulenza', '#professionisti'] },


    { re: /\bgomme\b|pneumatic|\bofficina\b|\bmeccanico\b|tagliando|(?:control|manutenzion|viaggi)\w* .*\bauto\b/, u: /officin|gommist|meccanic|autoripar/, v: 'CONTROLLI CHE CONTANO', i: 'auto occhio termometro notifica attrezzi', h: ['Prima di un viaggio, controlla queste cose.', 'Quella spia accesa non va via da sola.', 'Bastano pochi controlli per partire tranquilli.'],
      p: [['Cosa guardare per primo?', 'Le gomme.', 'Pressione e {a:battistrada}: sono l’unico contatto con la strada.'], ['La pressione quando si misura?', 'A gomme fredde.', 'Dopo molti chilometri il valore {b:sale} e inganna.'], ['Si è accesa una spia?', 'Leggi il libretto.', 'Se è {g:rossa}, fermati appena è sicuro e chiedi assistenza.'], ['E i freni?', 'Ascoltali.', 'Fischi, vibrazioni o pedale {a:diverso dal solito} meritano un controllo subito.']],
      r: ['Da quanto non controlli', '{g:le gomme}?'], c: 'Salva il post prima della prossima partenza.', t: ['#manutenzione', '#sicurezza', '#officina'] },
    { re: /^(?!.*(?:cibo|crocchett|aliment|vaccin|razz)).*\bcan[ei]\b/, u: /toelett|veterin|\bcani\b|cinofil|educator/, v: 'IL TUO CANE TI PARLA', i: 'zampa notifica cuore occhio croce', h: ['Il tuo cane sbadiglia? Forse non ha sonno.', 'Il cane non fa i dispetti: ti sta dicendo qualcosa.', 'Tre segnali del cane che si notano poco.'],
      p: [['Sbadiglia spesso?', 'Può essere disagio.', 'Fuori dal momento della nanna è spesso un segnale di {a:tensione}.'], ['Gira la testa o si lecca il naso?', 'Ti chiede spazio.', 'Fermati un attimo e {b:lascia che si avvicini lui}.'], ['Scodinzola: è felice?', 'Non sempre.', 'Guarda {g:tutto il corpo}: se è rigido, meglio dargli tempo.'], ['Cambia all’improvviso?', 'Chiedi al veterinario.', 'Un comportamento nuovo può nascondere {a:un dolore}.']],
      r: ['Qual è il segnale', 'che il tuo cane {g:fa sempre}?'], c: 'Condividi il post con chi ha un cane.', t: ['#cani', '#comportamento', '#animali'] },

    { re: /^come (?:scegliere|si sceglie|scelgo)|quale .*(?:scegliere|comprare)/, v: 'COME SCEGLIERE BENE', i: 'ricerca orologio bilancia chat scudo', h: ['Stai per scegliere? Fermati a queste domande.', 'Scegliere bene comincia prima di guardare i prezzi.', 'Indeciso tra tante opzioni? Parti da qui.'],
      p: [['Da dove si parte?', 'Da come lo userai.', 'Scrivi {a:quando e quanto} ti servirà: metà delle opzioni sparisce da sola.'], ['Come confrontare?', 'Con gli stessi criteri.', 'Scegline {b:tre che contano per te} e ignora il resto.'], ['Cosa chiedere a chi vende?', 'I limiti, non solo i pregi.', 'Chi ti dice {g:per chi non va bene} ti sta aiutando davvero.'], ['E dopo l’acquisto?', 'Informati prima.', 'Cambio, garanzia e assistenza si chiedono {a:prima di pagare}.']],
      r: ['Qual è la cosa', 'che per te {g:conta di più}?'], c: 'Salva il post per quando dovrai scegliere.', t: ['#consigli', '#acquisti'] },
  ]
  /** The advice that answers a topic, or null: single words, history and definitions are left to the encyclopedia. */
  function pickGuide(topic) {
    var t = norm(topic)
    if (t.indexOf(' ') < 0 || /\b(?:storia|origin\w*|etimolog\w*|significat\w*|inventat\w*|cos e|chi era)\b/.test(t)) return null
    for (var i = 0; i < GUIDES.length; i++) if (norm(GUIDES[i].v.replace(/^# /, '')) === t) return GUIDES[i] // its own title, suggested by the app
    for (i = 0; i < GUIDES.length; i++) if (GUIDES[i].re.test(t)) return GUIDES[i]
    return null
  }
  /** Ready posts for a trade ("ristorante, cucina bolognese"), no figures and no claims about the shop: the 30-day plan uses them. */
  function guidesFor(about) {
    var t = norm(about)
    return GUIDES.filter(function (g) { return g.u && g.u.test(t) }).map(function (g) {
      return { title: g.v.replace(/^# /, ''), text: guidePost(g, g.p.length) }
    })
  }
  var guideLine = function (p) { return p[0] + ' ' + p[1] + ' ' + unmk(p[2]) }
  function guidePost(g, n) {
    return [g.h[0].replace('#', n), g.p.slice(0, n).map(function (p, k) { return (k + 1) + '. ' + guideLine(p) }).join('\n\n'), g.d || '', g.c, g.t.join(' ')].filter(Boolean).join('\n\n')
  }
  function fromGuide(g, topic, opts) {
    var seed = Math.abs(Math.floor(num(opts.seed, 0))) || 0, kind = opts.kind || 'reel', brand = str(obj(opts.brand).name, 28) || 'Studio'
    var asked = figures(topic).count, n = asked >= 2 ? Math.min(asked, g.p.length) : g.p.length, spoken = Math.min(n, 3) // a reel stays around 35 s
    var video = kind === 'reel' || kind === 'storia', hash = function (s) { return s.replace('#', video ? spoken : n) }
    var hook = hash(g.h[seed % g.h.length]), icons = g.i.split(' ')
    var pts = g.p.slice(0, n)
    if (video && !asked && seed) pts = pts.slice(seed % n).concat(pts.slice(0, seed % n)) // another version shows another point
    var config = validate(Object.assign({
      format: opts.format, mode: g.m || 'explainer', editorial: true, sector: g.v.replace(/# /, ''), brand: { name: brand }, headerSubtitle: '',
      intro: { icon: icons[0], title: g.v.replace('#', spoken), subtitle: '', description: hook, speech: hook },
      chapters: pts.slice(0, spoken).map(function (p, k) { // one icon each: other layouts add things the text does not say
        return Object.assign({ accent: k % 2 ? 'b' : 'a', pill: '', q: p[0], title: p[1], html: mk(p[2]), speech: guideLine(p) }, g.m !== 'list' ? { icons: [icons[g.p.indexOf(p) + 1]], layout: 'eroe' } : { big: String(k + 1), caption: p[1].replace(/\.$/, '') })
      }),
      provocation: { line1: mk(g.r[0]), line2: mk(g.r[1]), speech: g.r[0] + ' ' + unmk(g.r[1]) },
      cta: { compact: true, badge: 'TOCCA A TE', subtitle: g.c.replace('il post', 'il reel'), button: /^Condividi/.test(g.c) ? 'Condividi il reel' : /^Scrivici/.test(g.c) ? 'Scrivici' : 'Salva il reel', speech: g.c.replace('il post', 'il reel') },
      disclaimer: g.d || false,
    }, opts.palette ? { palette: opts.palette } : {}))
    var facts = pts.map(guideLine), draft = researchedDraft(kind, hook, facts.concat(g.c), config, brand, 0)
    draft.titles = g.h.map(function (_, k) { return hash(g.h[(seed + k) % g.h.length]) })
    if (kind === 'post' || kind === 'caption') draft.body = facts.map(function (x, k) { return (k + 1) + '. ' + x }).join('\n\n')
    if (g.d && draft.body) draft.body += '\n\n' + g.d
    if (draft.hashtags.length) draft.hashtags = g.t.concat(hashtagsFor(brand, brand).slice(-1)).filter(function (x, i, a) { return a.indexOf(x) === i })
    return { config: config, draft: draft, facts: facts }
  }

  /* ---------- samples: one per mode (presets in the editor, data for selfCheck) ---------- */
  var SAMPLES = {
    race: RACE_SAMPLE,
    explainer: {
      format: '9:16', mode: 'explainer', sector: 'ETF • GUIDA BASE', brand: { name: 'Yourv€$t' }, headerSubtitle: 'ETF a distribuzione o ad accumulo?',
      intro: { tag: 'YOURV€$T • SPIEGONE', title: 'DISTRIBUZIONE vs ACCUMULO', subtitle: 'LA DIFFERENZA IN 30 SECONDI', description: 'Stesso ETF, due versioni. Cambia cosa succede ai dividendi, e alle tasse.', playLabel: 'GUARDA' },
      chapters: [
        { accent: 'a', pill: 'DISTRIBUZIONE', scene: 'distribuzione', q: 'Cosa fa un ETF a distribuzione?', title: 'I dividendi arrivano sul conto.', html: 'Un ETF a <span class="hl-a">distribuzione</span> ti versa i dividendi: li incassi e paghi subito il <span class="hl-gold">26%</span> di tasse.', speech: 'Cosa fa un ETF a distribuzione? Ti versa i dividendi sul conto. Li incassi, e paghi subito il ventisei per cento di tasse.' },
        { accent: 'b', pill: 'ACCUMULO', scene: 'accumulo', q: 'E uno ad accumulo?', title: 'I dividendi restano nel fondo.', html: 'Un ETF ad <span class="hl-b">accumulo</span> li reinveste da solo: niente tasse sui dividendi finché non vendi.', speech: 'E uno ad accumulo? Li reinveste da solo. Niente tasse sui dividendi finché non vendi.' },
        { accent: 'gold', pill: 'NEL TEMPO', scene: 'interesse', big: '+ TEMPO', q: 'Perché nel tempo cambia tanto?', title: 'Reinvestire fa lavorare l’interesse composto.', html: 'Su molti anni la differenza si vede: i dividendi reinvestiti <span class="hl-gold">producono altri rendimenti</span>.', speech: 'Perché nel tempo cambia tanto? Perché i dividendi reinvestiti producono altri rendimenti.' },
        { accent: 'a', pill: 'A CHI SERVE', scene: 'obiettivo', q: 'A cosa serve l’uno e a cosa l’altro?', title: 'Rendita oggi o crescita domani.', html: 'La <span class="hl-a">distribuzione</span> dà un’entrata periodica; l’<span class="hl-b">accumulo</span> fa crescere il capitale e rimanda le tasse.', speech: 'A cosa serve l’uno e a cosa l’altro? La distribuzione dà un’entrata periodica, l’accumulo fa crescere il capitale e rimanda le tasse.' }],
      provocation: { line1: 'Sai già quali dei tuoi ETF <span class="hl-a">distribuiscono</span>?', line2: 'E quante tasse hai pagato <span class="inline-block">QUEST’ANNO</span> sui dividendi?', speech: 'Sai già quali dei tuoi ETF distribuiscono? E quante tasse hai pagato quest’anno sui dividendi?' },
      cta: { badge: 'Tutti i tuoi ETF, in un posto solo.', subtitle: 'Yourv€$t mette insieme i tuoi investimenti, con il fisco italiano già fatto:', button: 'Link in bio', speech: 'Con Yourvest vedi tutti i tuoi ETF in un posto solo. Link in bio.' },
      disclaimer: 'Informazione generale, non consulenza finanziaria o fiscale.',
    },
    list: {
      format: '9:16', mode: 'list', sector: 'ETF • CHECKLIST', brand: { name: 'Yourv€$t' }, headerSubtitle: '3 controlli prima di comprare un ETF',
      intro: { title: '3 CONTROLLI PRIMA DI UN ETF', subtitle: 'BASTANO 2 MINUTI', description: 'Tre cose da guardare nella scheda del fondo, sempre.' },
      chapters: [
        { big: '1', caption: 'Il costo annuo (TER)', pill: 'COSTI', title: 'Quanto ti costa ogni anno.', html: 'Il <span class="hl-a">TER</span> si paga ogni anno, anche quando il mercato scende.', speech: 'Primo: il TER, il costo annuo. Si paga ogni anno, anche quando il mercato scende.' },
        { big: '2', caption: 'Cosa replica davvero', pill: 'INDICE', title: 'Quale indice segue.', html: 'Mondo, Europa, un solo settore: <span class="hl-b">l’indice</span> decide quanto sei diversificato.', speech: 'Secondo: quale indice replica. Decide quanto sei diversificato.' },
        { big: '3', caption: 'Distribuzione o accumulo', pill: 'DIVIDENDI', title: 'Cosa fa con i dividendi.', html: 'Te li versa o li reinveste? Cambia <span class="hl-gold">quando paghi le tasse</span>.', speech: 'Terzo: se distribuisce o accumula i dividendi. Cambia quando paghi le tasse.' }],
      provocation: { line1: 'Hai controllato queste tre cose', line2: 'per <span class="hl-gold">tutti</span> i tuoi ETF?' },
      cta: { badge: 'I tuoi ETF, tutti in un colpo d’occhio.', speech: 'Con Yourvest li vedi tutti insieme. Link in bio.' },
      disclaimer: 'Informazione generale, non consulenza finanziaria.',
    },
    growth: {
      format: '9:16', mode: 'growth', sector: 'PAC • ESEMPIO', brand: { name: 'Yourv€$t' }, headerSubtitle: '200 € al mese per 20 anni • esempio ipotetico al 5% annuo',
      chartWatermark: 'VALORE DEL PAC • ESEMPIO IPOTETICO',
      intro: { title: '200 € AL MESE', subtitle: 'PER 20 ANNI', description: 'Un esempio ipotetico per vedere come lavora il tempo.' },
      series: { a: { name: 'PAC 200 €/MESE', ticker: 'PAC', color: '#38BDF8', subLabel: 'Ipotesi 5% annuo costante' } },
      unit: { prefix: '€', negativePrefix: '-€', suffix: '', decimals: 0, higherIsBetter: true },
      data: [0, 5036, 10601, 16750, 23557, 31056, 39329, 48499, 58627, 69817, 82207].map(function (v, i) { return { label: 'A' + i * 2, fullDate: 'Anno ' + i * 2, a: v } }),
      milestones: [{ idx: 5, label: '10 anni • €31.000', target: 'a' }, { idx: 10, label: '20 anni • €82.000', target: 'a' }],
      chapters: [
        { startIdx: 0, endIdx: 4, pill: 'ANNI 0–8', title: 'All’inizio sembra poco.', html: 'Nei primi anni conta quasi solo quello che <span class="hl-a">versi tu</span>.', speech: 'All’inizio sembra poco: conta quasi solo quello che versi tu.' },
        { startIdx: 5, endIdx: 7, pill: 'ANNI 10–14', title: 'Poi la curva si piega.', html: 'I rendimenti iniziano a produrre <span class="hl-gold">altri rendimenti</span>.', speech: 'Poi la curva si piega: i rendimenti producono altri rendimenti.' },
        { startIdx: 8, endIdx: 10, pill: 'ANNI 16–20', accent: 'gold', title: '48.000 € versati, 82.000 € nell’esempio.', html: 'Nell’ipotesi, oltre <span class="hl-gold">34.000 €</span> arrivano dal tempo, non dai versamenti.', speech: 'Quarantottomila euro versati, ottantaduemila nell’esempio: oltre trentaquattromila arrivano dal tempo.' }],
      provocation: { line1: 'Il tempo non si recupera.', line2: 'Sai quanto stai versando <span class="inline-block">OGGI</span>?' },
      cta: { badge: 'Vedi i tuoi versamenti, mese per mese.', speech: 'Con Yourvest tieni sotto controllo i tuoi versamenti. Link in bio.' },
      disclaimer: 'Esempio ipotetico: 200 €/mese al 5% annuo costante, senza costi né tasse. Non è consulenza.',
    },
    ranking: {
      format: '9:16', mode: 'ranking', sector: 'COSTI • ESEMPIO', brand: { name: 'Yourv€$t' }, headerSubtitle: 'Costo annuo su 10.000 € investiti • calcolo ipotetico', chartWatermark: 'COSTO ANNUO SU 10.000 €',
      intro: { title: 'QUANTO TI COSTA UN FONDO?', subtitle: 'SU 10.000 € INVESTITI', description: 'Lo stesso capitale, quattro livelli di costo annuo.' },
      unit: { prefix: '€', suffix: '', decimals: 0, higherIsBetter: false },
      items: [{ name: 'TER 0,2%', value: 20 }, { name: 'TER 1%', value: 100 }, { name: 'TER 1,8%', value: 180 }, { name: 'TER 2,5%', value: 250 }],
      chapters: [
        { pill: '0,2%', title: 'Un ETF a basso costo.', html: 'Con lo <span class="hl-a">0,2%</span> paghi 20 € l’anno.', speech: 'Con lo zero virgola due per cento paghi venti euro l’anno.' },
        { pill: '1%', title: 'Cinque volte tanto.', html: 'All’<span class="hl-b">1%</span> sono 100 € l’anno.', speech: 'All’uno per cento sono cento euro l’anno.' },
        { pill: '1,8%', title: 'Quasi il doppio.', html: 'Con l’1,8% arrivi a <span class="hl-gold">180 €</span>.', speech: 'Con l’uno virgola otto per cento arrivi a centottanta euro.' },
        { pill: '2,5%', title: 'Ogni anno, anche quando perdi.', html: 'Al 2,5%: <span class="hl-gold">250 €</span> l’anno, qualunque cosa faccia il mercato.', speech: 'Al due virgola cinque per cento: duecentocinquanta euro l’anno, qualunque cosa faccia il mercato.' }],
      provocation: { line1: 'Sai quanto paghi tu', line2: 'di costi <span class="hl-gold">ogni anno</span>?' },
      cta: { badge: 'Il peso dei costi, sempre in vista.', speech: 'Yourvest ti mostra quanto pesano i costi. Link in bio.' },
      disclaimer: 'Calcolo ipotetico su 10.000 €, solo costo annuo del fondo. Non è consulenza finanziaria.',
    },
    stat: {
      format: '9:16', mode: 'stat', sector: 'COSTI • 30 ANNI', brand: { name: 'Yourv€$t' }, headerSubtitle: 'L’1% di costi in più, per 30 anni • esempio ipotetico',
      intro: { title: 'L’1% CHE NON VEDI', subtitle: 'IN 30 ANNI', description: '10.000 € investiti: al 6% annuo o al 5%, dopo i costi.' },
      chapters: [
        { big: '30 anni', caption: 'Stesso capitale: 10.000 €', q: 'Da dove si parte?', title: 'Lo stesso capitale.', html: 'Investi <span class="hl-a">10.000 €</span> e non tocchi nulla per 30 anni.', speech: 'Da dove si parte? Investi diecimila euro e non tocchi nulla per trent’anni.' },
        { big: '-25%', accent: 'gold', caption: 'Capitale finale con l’1% di costi in più', q: 'Quanto pesa un punto di costi?', title: 'Un punto di costi pesa un quarto.', html: 'Al 5% invece che al 6% il capitale finale è circa il <span class="hl-gold">25% più basso</span>.', speech: 'Quanto pesa un punto di costi? Al cinque per cento invece che al sei, il capitale finale è circa un quarto più basso.' },
        { big: '€14.216', accent: 'b', caption: 'La differenza nell’esempio', q: 'Quanto fa in euro?', title: 'Più di quanto avevi investito.', html: '<span class="hl-b">14.216 €</span> di differenza: più del capitale iniziale.', speech: 'Quanto fa in euro? Quattordicimila duecento euro di differenza: più del capitale iniziale.' }],
      provocation: { line1: 'Non è il mercato.', line2: 'Sono i <span class="hl-gold">costi</span> che non guardi.' },
      cta: { badge: 'Guarda quanto ti costano i tuoi fondi.', speech: 'Yourvest ti fa vedere quanto pesano i costi. Link in bio.' },
      disclaimer: 'Esempio ipotetico: 10.000 € al 6% e al 5% annuo composto per 30 anni. Non è consulenza.',
    },
    news: {
      format: '9:16', mode: 'news', sector: 'FISCO • NOVITÀ', brand: { name: 'Yourv€$t' }, headerSubtitle: 'Minusvalenze: le scadenze da segnare',
      intro: { title: 'MINUSVALENZE IN SCADENZA', subtitle: 'COSA SAPERE', description: 'Le perdite fiscali non durano per sempre.' },
      chapters: [
        { big: '4 anni', pill: 'SCADENZA', title: 'Si usano fino al 31 dicembre del quarto anno successivo.', html: 'Art. 68 TUIR: poi <span class="hl-gold">scadono</span>.', speech: 'Le minusvalenze si usano fino al trentuno dicembre del quarto anno successivo, poi scadono.' },
        { pill: 'COSA COMPENSANO', title: 'Solo contro redditi diversi, non contro i guadagni di ETF e fondi.', html: 'Azioni, obbligazioni, certificati: <span class="hl-a">sì</span>. Guadagni di ETF: <span class="hl-b">no</span>.', speech: 'Compensano solo redditi diversi, come azioni e obbligazioni, non i guadagni di ETF e fondi.' },
        { pill: 'IN YOURV€$T', title: 'Lo zainetto fiscale mostra ogni scadenza.', html: 'Le vedi in un posto solo, con la <span class="hl-gold">data di scadenza</span>.', speech: 'Nello zainetto fiscale di Yourvest vedi ogni scadenza.' }],
      provocation: { line1: 'Quante minusvalenze hai', line2: 'che scadono <span class="inline-block">QUEST’ANNO</span>?' },
      cta: { badge: 'Le tue scadenze fiscali, sotto controllo.', bonusText: '', speech: 'Prova Yourvest: beta su invito su yourvest punto it.' },
      disclaimer: 'Informazione generale, non consulenza fiscale.',
    },
  }

  var BANNED = /chiediti|le trovi|verifica tu|verifica le regole|non esiste una risposta|scelta giusta per tutti|dipende da cosa|dipende da te/i // non-answers
  /** Asserts over every mode and format; throws on the first failure. Runs in Node too (fake 2D context). */
  function selfCheck() {
    var ok = function (v, m) { if (!v) throw new Error('VideoEngine selfCheck: ' + m) }
    var fake = function (w, h) {
      var g = { addColorStop: function () {} }, fontPx = 10
      var ctx = { canvas: { width: w, height: h }, measureText: function (s) { return { width: String(s).length * fontPx * 0.55 } }, createLinearGradient: function () { return g }, createRadialGradient: function () { return g } }
      return new Proxy(ctx, {
        get: function (o, k) { return k in o ? o[k] : function () {} },
        set: function (o, k, v) { if (k === 'font') fontPx = parseFloat((String(v).match(/([\d.]+)px/) || [])[1]) || 10; o[k] = v; return true },
      })
    }
    MODES.forEach(function (m) {
      ok(SAMPLES[m], 'sample ' + m)
      var cfg = validate(SAMPLES[m])
      ok(cfg.mode === m, m + ' keeps its mode, got ' + cfg.mode)
      ok(cfg.chapters.length >= 1 && cfg.cta.features.length === 4, m + ' complete')
      ok(cfg.disclaimer === (SAMPLES[m].disclaimer || (/yourv[e€][s$]t/i.test(cfg.brand.name) ? DISCLAIMER : false)), m + ' brand disclaimer')
      ok(JSON.stringify(validate(cfg)) === JSON.stringify(cfg), m + ' validate is idempotent')
      ;['9:16', '16:9', '1:1'].forEach(function (f) {
        var p = plan(Object.assign({}, cfg, { format: f }))
        ok(p.W === FORMATS[f].W && p.H === FORMATS[f].H && p.total > 8, m + ' ' + f + ' plan')
        for (var i = 1; i < p.segs.length; i++) ok(Math.abs(p.segs[i].start - p.segs[i - 1].end) < 1e-9, 'contiguous segments')
        var ctx = fake(p.W / 4, p.H / 4)
        for (var t = 0; t <= p.total + 0.01; t += p.total / 23) draw(ctx, p, t)
        draw(ctx, p, p.total)
        // every chapter with a question, at 2×: question line + answer drawn in every mode; speed halves the video
        var qc = Object.assign({}, cfg, { format: f, chapters: cfg.chapters.map(function (ch) { return Object.assign({}, ch, { q: 'Ma quindi quanto costa davvero?' }) }) })
        var p1 = plan(qc), p2 = plan(qc, { speed: 2 })
        ok(p1.chSegs.every(function (s) { return s.qd > 0 && s.qd <= s.dur * 0.45 }), m + ' ' + f + ' question delay')
        ok(Math.abs(p2.total - p1.total / 2) <= p1.total * 0.05 && p2.speed === 2, m + ' ' + f + ' speed 2 halves: ' + p1.total + ' → ' + p2.total)
        for (t = 0; t <= p2.total + 0.01; t += p2.total / 31) draw(ctx, p2, t)
      })
    })
    // q: optional, trimmed, kept by validate; speed: clamped, also from the config; given durations are final
    var vq = validate({ chapters: [{ q: '  Perché?  ', title: 'Perché sì.' }, { q: { x: 1 }, title: 'y' }] })
    ok(vq.chapters[0].q === 'Perché?' && !('q' in vq.chapters[1]) && /^Perché\? Perché sì/.test(vq.chapters[0].speech) && JSON.stringify(validate(vq)) === JSON.stringify(vq), 'q validated: ' + JSON.stringify(vq.chapters))
    ok(plan(SAMPLES.stat, { speed: 5 }).speed === 2 && plan(SAMPLES.stat, { speed: 0.3 }).speed === 1 && plan(Object.assign({}, SAMPLES.stat, { speed: 1.5 })).speed === 1.5 && plan(Object.assign({}, SAMPLES.stat, { speed: 1.5 }), { speed: 1 }).speed === 1, 'speed clamp and default')
    var d2 = plan(SAMPLES.race, { speed: 2, durations: { intro: 5, chapters: [4, 4, 4, 4], provocation: 6, cta: 7 } })
    ok(Math.abs(d2.total - (5 + 16 + FREEZE / 2 + 6 + 7)) < 1e-9, 'durations are final at any speed: ' + d2.total)
    ok(guess('Ma quanto rende davvero?', '', '') !== 'domanda' && validate({ mode: 'explainer', chapters: [{ title: 'a' }, { title: 'Quanto?', scene: 'domanda' }] }).chapters[1].scene !== 'domanda', 'the ? scene only as the hook')
    var race = plan(SAMPLES.race)
    ok(race.cfg.data.length === 17 && race.cfg.chapters.length === 4 && race.cfg.format === '9:16', 'owner preset read as race 9:16')
    ok(fidx(race, race.bodyEnd) === 16 && fidx(race, 0) === 0, 'race runs from the first to the last point')
    ok(locate(race, 0).seg.kind === 'intro' && locate(race, race.total).seg.kind === 'cta' && locate(race, race.bodyEnd + 0.1).seg.kind === 'freeze', 'locate')
    // broken AI output never breaks the video
    var bad = validate({ mode: 'race', format: '4:3', data: [{ a: 'x', b: '1,5' }, { a: 3 }, { label: 'fine', a: 9, b: 2 }], chapters: [{ startIdx: -5, endIdx: 99, html: '<b>ciao</b> <script>x</script>' }, { startIdx: 7 }], milestones: [{ idx: 99, label: 'oltre' }, { idx: 1 }], series: { a: { color: 'nope' }, b: { color: '#000' } } })
    ok(bad.format === '9:16' && bad.data[0].a === 0 && bad.data[0].b === 1.5 && bad.data[1].b === 1.5, 'numbers repaired')
    ok(bad.chapters.length === 1 && bad.chapters[0].startIdx === 0 && bad.chapters[0].endIdx === 2, 'chapters clamped: ' + JSON.stringify(bad.chapters))
    ok(bad.milestones.length === 1 && bad.milestones[0].idx === 2, 'milestones clamped')
    ok(bad.palette.a === '#38bdf8' && lum(bad.palette.b) >= 0.3, 'colours filled and brightened')
    ok(validate(null).mode === 'explainer' && validate('not json').chapters.length === 1 && validate({ mode: 'race', data: [{ a: 1 }] }).mode === 'explainer', 'garbage in, video out')
    var two = validate({ mode: 'race', data: [{ a: 0, b: 0 }, { a: 1, b: 2 }, { a: 2, b: 1 }, { a: 3, b: 5 }], chapters: [{ startIdx: 2, endIdx: 3 }, { startIdx: 0, endIdx: 0 }] })
    ok(two.chapters[0].startIdx === 0 && two.chapters[0].endIdx === 0 && two.chapters[1].startIdx === 1 && two.chapters[1].endIdx === 3, 'chapters sorted and contiguous')
    ok(validate({ chapters: [{ title: 'x'.repeat(300), html: 'parola '.repeat(80) }] }).chapters[0].title.length <= 70, 'long text cut')
    ok(plain(cutRich('<span class="hl-a">' + 'lungo '.repeat(60) + '</span>', 50)).length <= 52, 'cutRich')
    var rt = rich('Con <span class="hl-a">Apple</span>, ok <span class="inline-block px-2">PROPRIO OGGI</span>.')
    ok(rt.length === 6 && rt[1].col === 'a' && rt[2].t === ',' && !rt[2].gap && rt[3].gap && rt[4].chip && rt[4].t === 'PROPRIO OGGI' && rt[5].t === '.' && !rt[5].gap, 'rich text: ' + JSON.stringify(rt))
    ok(spoken('Il 26% su € 300') === 'Il 26 per cento su euro 300', 'speech has no symbols')
    var dur = plan(SAMPLES.race, { durations: { intro: 5, chapters: [4, 4, 4, 4], provocation: 6, cta: 7 } })
    ok(Math.abs(dur.total - (5 + 16 + FREEZE + 6 + 7)) < 1e-9 && dur.speech[0].kind === 'chapter' && dur.speech[0].at === 5, 'durations drive the timing')
    var fb = fromBeats({ title: 'ETF: distribuzione o accumulo?', brand: { name: 'Yourv€$t' }, beats: [{ text: 'ETF a distribuzione o ad accumulo?', screen: 'Quale scegli?' }, { text: 'Un ETF a distribuzione ti paga i dividendi', screen: 'Distribuzione' }, { text: 'Un ETF ad accumulo reinveste i dividendi', screen: 'Accumulo' }, { text: 'Prova Yourvest, link in bio', screen: 'Link in bio' }] })
    ok(fb.mode === 'explainer' && fb.chapters.length === 2 && fb.chapters[0].scene === 'distribuzione' && fb.chapters[1].scene === 'accumulo' && fb.cta.speech.indexOf('Prova') === 0, 'fromBeats: ' + JSON.stringify(fb.chapters.map(function (x) { return x.scene })))
    ok(parseBig('+1.153,8%').v === 1153.8 && parseBig('€14.216').v === 14216 && parseBig('-25%').pre === '-' && parseBig('niente') === null, 'parseBig')
    // guides: [topic, expected title ('' = none: left to the encyclopedia)]
    ;[['tagliatelle al ragù fatte a mano', 'PASTA FATTA A MANO'], ['app per gestire i turni di un bar', 'L’APP GIUSTA PER TE'], ['organizzare i turni del personale', 'TURNI SENZA CAOS'], ['lampade artigianali in vetro soffiato', 'FATTO A MANO'], ['come scegliere la lampada per il soggiorno', 'LA LUCE GIUSTA'],
      ['3 errori nello squat', '# ERRORI NELLO SQUAT'], ['bolletta della luce', ''], ['studenti fuori sede', ''], ['riscaldamento a pavimento', ''], ['birra artigianale', ''], ['storia della pizza napoletana', ''], ['Caffè', '']].forEach(function (x) {
      var g = pickGuide(x[0]); ok((g ? g.v : '') === x[1], 'guide for ' + x[0] + ': ' + (g && g.v))
    })
    GUIDES.forEach(function (g) {
      ok(g.h.length === 3 && g.p.length === 4 && g.c && g.t.length && !/€|%|\bgratis\b|sconto/i.test(JSON.stringify([g.h, g.p, g.c])), 'guide complete, no prices: ' + g.v)
      var ids = g.i.split(' '); ok(ids.length === 5 && ids.every(function (id) { return ICONS[id] }), 'guide icons: ' + g.v)
    })
    GUIDES.forEach(function (g) { ok(pickGuide(g.v.replace(/^# /, '').toLowerCase()) === g, 'a guide answers to its own title: ' + g.v) })
    ok(guidesFor('ristorante cucina bolognese').length >= 3 && !guidesFor('studio fotografico').length, 'guides by trade')
    // fromTopic: [topic, expected entry id (null = generic), expected mode]; typos and a non-finance topic included
    var TOPICS = [
      ['differenza tra TER 0,15% e 1,5%', 'ter', 'race'], ['ETF a distribuzione o accumulo', 'distacc', 'explainer'], ['5 errori da evitare quando investi', 'errori', 'list'],
      ['interese conposto', 'composto', 'growth'], ['diferenza tra etf a distribuzzione e acumulo', 'distacc', 'explainer'], ['PAC da 300 euro al mese per 25 anni', 'pac', 'growth'],
      ['inflazzione e soldi fermi sul conto', 'inflazione', 'stat'], ['mutuo ipotecario', 'mutuo', 'explainer'], ['minusvalenze in scadenza', 'minusvalenze', 'explainer'], ['tassazione titoli di stato 12,5%', null, null],
      ['fondo pensione o TFR in azienda', 'previdenza', 'explainer'], ['bitcoin conviene?', 'cripto', 'list'], ['3 consigli per il fondo emergenze', 'emergenza', 'list'],
      ['come fare il pane in casa', null, 'list'], ['la storia del jazz', null, 'explainer'], ['Milan contro Inter', null, 'explainer'], ['rendimento 4% vs 7% in 30 anni', null, 'race'],
      ['10.000 euro al 5% per 15 anni', null, 'growth'], ['il 26% di tasse sui guadagni', 'tassazione', 'explainer'], ['oro bene rifugio', 'oro', 'explainer'],
      ['quando i mercati crollano', 'ribassi', 'explainer'], ['5 consigli per imparare a suonare la chitarra', null, 'list']]
    var ctx0 = fake(270, 480)
    TOPICS.forEach(function (tc) {
      var e0 = pickTopic(tc[0]), r0 = fromTopic(tc[0], { brand: { name: 'Yourv€$t' } }), r1 = fromTopic(tc[0], { brand: { name: 'Yourv€$t' }, seed: 1 }), cf = r0.config, d = r0.draft, w = tc[0] + ': '
      if (tc[1] !== null || tc[2] === null) ok(tc[1] === null ? true : e0 && e0.id === tc[1], w + 'topic ' + (e0 && e0.id))
      if (tc[1] === null && tc[2] !== null) ok(!e0, w + 'expected generic, got ' + (e0 && e0.id))
      if (tc[2]) ok(cf.mode === tc[2], w + 'mode ' + cf.mode)
      ok(JSON.stringify(validate(cf)) === JSON.stringify(cf), w + 'passes validate unchanged')
      var p0 = plan(cf), kinds = p0.segs.map(function (sg) { return sg.kind }).join(' ')
      ok(/^intro( chapter)+ freeze provocation cta$/.test(kinds), w + '4 acts: ' + kinds)
      for (var t1 = 0; t1 <= p0.total; t1 += p0.total / 7) draw(ctx0, p0, t1)
      ok(cf.disclaimer && cf.chapters.length >= 2 && cf.cta.features.length === 4, w + 'complete')
      ok(d.titles.length === 3 && d.titles.every(function (x) { return x.length > 5 && x.indexOf('#') < 0 }) && d.body.length > 80 && d.cta && d.hashtags.length >= 3 && d.hashtags.length <= 5, w + 'draft ' + JSON.stringify(d.titles))
      ok(d.script.length === 5 && d.script.map(function (x) { return x.label }).join() === 'HOOK,CONTESTO,VALORE,ESEMPIO,CTA' && d.script.every(function (x) { return typeof x.seconds === 'number' && x.text }) && d.script.reduce(function (a, x) { return a + x.seconds }, 0) === 30, w + 'script')
      ok(JSON.stringify(r1) !== JSON.stringify(r0) && r1.draft.titles[0] !== d.titles[0] && JSON.stringify(validate(r1.config)) === JSON.stringify(r1.config), w + 'seed 1 differs')
      ok(JSON.stringify(fromTopic(tc[0], { brand: { name: 'Yourv€$t' } })) === JSON.stringify(r0), w + 'deterministic')
      ok(!/garantit|sicuramente|rendimento certo/i.test(d.body + JSON.stringify(cf)) || /garantiti e guru/.test(d.body), w + 'no promises')
      if (e0 && e0.tax) ok(/Informazione generale, non consulenza fiscale\.$/.test(cf.disclaimer) && /Informazione generale, non consulenza fiscale\.$/.test(d.body), w + 'tax disclaimer')
      if (cf.data) ok(/ipotetic/i.test(cf.disclaimer) && /ipotetic/i.test(cf.headerSubtitle), w + 'example declared hypothetical')
      // answers, not questions: every chapter asks (q) and answers (title + text); nothing sends the viewer elsewhere
      ok(cf.chapters.every(function (ch) { return ch.q && ch.title && ch.title !== ch.q && ch.speech.indexOf(ch.q.slice(0, 12)) >= 0 }), w + 'q + answer in every chapter')
      ok(!BANNED.test(JSON.stringify(cf.chapters) + JSON.stringify(d.script) + d.body), w + 'no "chiediti / le trovi / verifica tu"')
      ok(cf.chapters.every(function (ch, i) { return !i || ch.scene !== 'domanda' }), w + 'no ? scene after the hook')
    })
    // the knowledge base itself: a question per point, no non-answers
    KB.forEach(function (e) {
      ok(e.p.every(function (p) { return /\?$/.test(p[0]) && p[1] && p[2] && !/\?$/.test(p[1]) && (!p[3] || META[p[3]]) }), 'KB ' + e.id + ' points are question + answer')
      ok(!BANNED.test(JSON.stringify(e)), 'KB ' + e.id + ' has no non-answers')
    })
    // comparisons: the two subjects, not the request's verbs
    ;[['confrontami l’andamento del settore immobiliare a Roma e Milano negli ultimi 20 anni', 'Roma|Milano'], ['Roma vs Milano', 'Roma|Milano'], ['differenza tra Roma e Milano', 'Roma|Milano'], ['Roma o Milano: dove conviene comprare casa?', 'Roma|Milano'],
      ['Milan contro Inter', 'Milan|Inter'], ['fondo pensione o TFR in azienda', 'fondo pensione|TFR'], ['rendimento 4% vs 7% in 30 anni', '4%|7%'], ['confronta Apple e Microsoft', 'Apple|Microsoft'], ['inflazzione e soldi fermi sul conto', ''], ['come fare il pane in casa', '']].forEach(function (tc) {
      var pr = pairOf(tc[0]); ok((pr ? pr.join('|') : '') === tc[1], 'pairOf ' + tc[0] + ': ' + pr)
    })
    var rm = fromTopic('confrontami l’andamento del settore immobiliare a Roma e Milano negli ultimi 20 anni').config
    ok(rm.intro.title === 'ROMA vs MILANO' && !/CONFRONT/i.test(rm.intro.title + rm.sector + rm.headerSubtitle) && rm.mode === 'explainer' && rm.chapters.length === 4 && /fonti pubbliche/i.test(rm.disclaimer) && /ipotetic/i.test(rm.disclaimer) && /20 anni/.test(rm.chapters[0].q) && /^Milano/.test(rm.chapters[0].title) && /5\.300/.test(rm.chapters[0].html), 'Roma e Milano: ' + rm.intro.title + ' / ' + rm.chapters[0].q)
    var ic = fromTopic('spiegami cos’è l’interesse composto').config
    ok(pickTopic('spiegami cos’è l’interesse composto').id === 'composto' && ic.mode === 'growth' && ic.chapters.every(function (ch) { return ch.q && /\d/.test(ch.title + ch.html) }), 'interesse composto: q + figures in the answers')
    // a script with questions: the question becomes q, the next beat its answer (scene and figure from the answer)
    var fq = fromBeats({ title: 'Interesse composto', beats: [{ text: 'Sai cos’è l’interesse composto?' }, { text: 'Cos’è l’interesse composto?' }, { text: 'Sono interessi che fanno altri interessi: 10.000 euro al 5% diventano 43.000 in 30 anni.' }, { text: 'E se aspetti dieci anni?' }, { text: 'Ne perdi quasi la metà.' }, { text: 'Prova Yourvest, link in bio' }] })
    ok(fq.chapters.length === 2 && fq.chapters[0].q === 'Cos’è l’interesse composto?' && fq.chapters[0].scene === 'interesse' && /10\.000/.test(fq.chapters[0].big) && fq.chapters[1].q === 'E se aspetti dieci anni?' && fq.chapters[1].scene !== 'domanda', 'fromBeats pairs questions: ' + JSON.stringify(fq.chapters.map(function (x) { return [x.q, x.scene, x.big] })))
    // a topic that is not about money gets its own icons, never coins or ETFs; an ETF video keeps its money scenes
    var tech = validate({ mode: 'explainer', intro: { title: 'IA in locale o server' }, chapters: [
      { title: 'Locale: sul dispositivo. Server: la richiesta viaggia', html: 'In locale il modello gira sul telefono.', scene: 'distribuzione' },
      { title: 'Potenza: i server usano modelli più grandi', html: 'Hardware enorme.', scene: 'crescita' },
      { title: 'Connessione e costi', html: 'Il locale funziona anche offline.', scene: 'commissioni' }] })
    ok(tech.chapters.every(function (x) { return x.scene === 'icone' && x.icons.length && LAYOUTS[x.layout] }) && tech.chapters[0].icons.slice(0, 2).map(function (x) { return x.id + ':' + x.label }).join() === 'telefono:Locale,server:Server' && tech.chapters[0].layout !== tech.chapters[1].layout && tech.chapters[1].layout !== tech.chapters[2].layout, 'tech icons: ' + JSON.stringify(tech.chapters.map(function (x) { return x.icons })))
    var asked = validate({ mode: 'explainer', chapters: [{ title: 'Un titolo', icons: ['cloud:Cloud', 'nonesiste', { id: 'Lucchetto', label: 'Privacy' }] }] }).chapters[0]
    ok(asked.scene === 'icone' && asked.icons.length === 2 && asked.icons[1].id === 'lucchetto' && asked.icons[1].label === 'Privacy', 'icons from the AI: ' + JSON.stringify(asked.icons))
    ok(JSON.stringify(validate(tech)) === JSON.stringify(tech), 'icons and layouts survive a second validate')
    // the catalogue: layouts called by the chapter's words, filled from the topic's domain, named scenes "dominio.layout"
    var cue = validate({ mode: 'explainer', chapters: [{ title: 'Evita le password deboli', icons: ['lucchetto'] }] }).chapters[0]
    ok(cue.layout === 'divieto' && cue.icons.length === 1, 'layout from cue words: ' + JSON.stringify(cue))
    var hubc = validate({ mode: 'explainer', intro: { title: 'Lo smartphone' }, chapters: [{ title: 'Tutto in un posto', icons: ['telefono:Telefono'], layout: 'hub' }] }).chapters[0]
    ok(hubc.layout === 'hub' && hubc.icons.length === 5 && hubc.icons[0].label === 'Telefono', 'hub padded from the domain: ' + JSON.stringify(hubc.icons))
    var named = validate({ mode: 'explainer', chapters: [{ title: 'Ogni giorno', scene: 'salute.ciclo' }] })
    ok(named.chapters[0].scene === 'icone' && named.chapters[0].layout === 'ciclo' && named.chapters[0].icons.length >= 3 && JSON.stringify(validate(named)) === JSON.stringify(named), 'named catalogue scene: ' + JSON.stringify(named.chapters[0]))
    var sides = validate(fromTopic('differenza tra intelligenza artificiale locale e via server').config).chapters[0]
    ok(sides.layout === 'sfida' && sides.icons.map(function (x) { return x.id }).join() === 'telefono,server', 'comparison sides: ' + JSON.stringify(sides.icons))
    var styled = validate({ mode: 'explainer', intro: { title: 'In viaggio' }, chapters: [{ title: 'Le tappe', scene: 'viaggi.percorso.pastello' }, { title: 'Valigia pronta', icons: ['valigia:Valigia'] }] })
    ok(styled.chapters[0].layout === 'percorso' && styled.chapters.every(function (x) { return x.style === 'pastello' }) && JSON.stringify(validate(styled)) === JSON.stringify(styled), 'style from the scene id, one per video: ' + JSON.stringify(styled.chapters))
    ok(catalog().length >= 4000 && Object.keys(LAYOUTS).every(function (l) { return LAY[l] }), 'catalogue size ' + catalog().length)
    ok(validate({ mode: 'explainer', chapters: [{ title: 'Ti versa i dividendi', html: 'Un ETF a distribuzione.', scene: 'distribuzione' }] }).chapters[0].scene === 'distribuzione', 'money video keeps money scenes')
    // the TER case against a hand calculation: 10.000 € at 6% gross minus TER for 20 years → 10000·1,0585^20 ≈ 31.176, 10000·1,045^20 ≈ 24.117
    var ter = fromTopic('differenza tra TER 0,15% e 1,5%').config, lastP = ter.data[ter.data.length - 1]
    ok(lastP.label === 'A20' && lastP.a === 31176 && lastP.b === 24117 && ter.series.a.name === 'TER 0,15%' && ter.series.b.name === 'TER 1,5%', 'TER maths: ' + JSON.stringify(lastP))
    ok(fromTopic('PAC 200 euro al mese al 5% per 20 anni').config.data.slice(-1)[0].a === 82207, 'PAC maths matches the growth sample')
    ok(fromTopic('interese conposto con 200 euro al mese per 20 anni').config.data.slice(-1)[0].a === 82207, 'a monthly amount is a PAC')
    // every Crea kind: draft fields always present; text kinds have an empty script, video and unknown kinds a 30 s one
    ;['reel', 'storia', 'post', 'carosello', 'thread', 'linkedin', 'newsletter', 'qualcosa-di-nuovo', ''].forEach(function (kd) {
      var dk = fromTopic('ETF a distribuzione o accumulo', { kind: kd, seed: 2.7, format: '1:1' }), dd = dk.draft
      ok(Array.isArray(dd.titles) && dd.titles.length === 3 && typeof dd.body === 'string' && dd.body && Array.isArray(dd.script) && typeof dd.cta === 'string' && Array.isArray(dd.hashtags) && dk.config.format === '1:1', 'kind ' + kd + ' fields')
      ok(dd.script.length === ({ post: 1, carosello: 1, thread: 1, linkedin: 1, newsletter: 1 }[kd] ? 0 : 5), 'kind ' + kd + ' script')
    })
    ok(JSON.stringify(fromTopic('ETF', { seed: 2.7 })) === JSON.stringify(fromTopic('ETF', { seed: 2 })) && fromTopic('').config.chapters.length >= 2 && fromTopic(null, { seed: -3 }).draft.titles.length === 3, 'seed integer, empty topic')
    ok(/Yourv/.test(fromTopic('come fare il pane in casa').config.cta.features[0].title + fromTopic('come fare il pane in casa').config.cta.subtitle) || fromTopic('come fare il pane in casa').config.cta.features[0].title === FEATURES_YV[0].title, 'Yourv€$t CTA by default')
    var signedBeat = fromBeats({ beats: [{ text: 'Il portafoglio ETF scende a -250 euro.' }] })
    ok(numberIn('Nel 2026 -2,5%') === '−2,5%' && numberIn('8-10%') === '10%' &&
      signedBeat.chapters[0].big === '€ −250' && amount(signedBeat.chapters[0].big) === -250,
      'I valori del reel conservano il segno originale, anche nel contatore animato')
    return true
  }

  var api = {
    version: 2, formats: FORMATS, modes: MODES, modeNames: MODE_NAME,
    scenes: IDS.map(function (id) { return { id: id, name: META[id][0] } }),
    validate: validate, plan: plan, draw: draw, locate: locate, fromBeats: fromBeats, fromTopic: fromTopic, guidesFor: guidesFor, briefLines: briefLines, researchURL: researchURL, detailURL: detailURL, fromResearch: fromResearch, fromBrief: fromBrief, standaloneHtml: standaloneHtml, mountStandalone: mountStandalone, validateDirection: validateDirection, guess: guess, numberIn: numberIn, plain: plain,
    samples: SAMPLES, selfCheck: selfCheck, catalog: catalog,
    icons: Object.keys(ICONS), layouts: Object.keys(LAYOUTS).map(function (id) { return { id: id, name: LAYOUTS[id][0] } }),
    domains: Object.keys(DOMAINS).map(function (id) { return { id: id, name: DOMAINS[id][0] } }),
    styles: Object.keys(STYLES).map(function (id) { return { id: id, name: STYLES[id] } }),
  }
  if (typeof window !== 'undefined') window.VideoEngine = api
  if (typeof module !== 'undefined') module.exports = api
})()
