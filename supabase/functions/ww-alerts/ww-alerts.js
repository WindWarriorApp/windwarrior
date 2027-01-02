// ww-alerts – WindWarrior condition alerts (Supabase Edge Function). Built by build.sh into index.ts with the app's
// own util.js + forecast.js + alerts-core.js inlined (so ratings and matching are exactly what the app shows).
// Called hourly by pg_cron (job ww-alerts, :25). Sends only when it is alert_config.send_hour (18) in a spot's time zone.
// Safe to call by anyone: nothing is sent twice (alert_sent), no data is returned.
// Secrets: RESEND_API_KEY (Kev enters it in Edge Functions › Secrets). SUPABASE_URL / service key are provided by Supabase.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const WW = (() => { const window = {};
// Small helpers shared by every screen
const WW = window.WW = {};
WW.CARD = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
WW.dir = d => d == null || isNaN(d) ? '' : WW.CARD[Math.round(((d % 360) + 360) % 360 / 22.5) % 16];
WW.deg = s => { const i = WW.CARD.indexOf(String(s || '').toUpperCase()); return i < 0 ? null : i * 22.5; };
WW.band = k => k < 12 ? '#D64541' : k < 18 ? '#E0A829' : k < 29 ? '#3F9D4A' : '#8E4A2E';
WW.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
WW.r = v => v == null || isNaN(v) ? '–' : Math.round(v);
WW.f1 = v => v == null || isNaN(v) ? '–' : Number(v).toFixed(1);
WW.slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
WW.isAdmin = app => !!(app && app.member && ['admin', 'super'].includes(app.member.role));   // super = Kev (also manages admins)
WW.isSuper = app => !!(app && app.member && app.member.role === 'super');
WW.hands = v => { v = Number(v); if (isNaN(v)) return ''; if (v <= 0) return '🚫'; const f = Math.floor(v); return '👌🏼'.repeat(f) + (v - f >= 0.5 ? '.5' : ''); };
WW.hr = t => { const m = String(t || '').match(/T(\d\d):(\d\d)/); return m ? +m[1] + (+m[2]) / 60 : null; };
WW.hhmm = h => String(Math.floor(h)).padStart(2, '0') + String(Math.round((h % 1) * 60)).padStart(2, '0');
WW.ampm = h => { const H = Math.floor(h), m = Math.round((h - H) * 60); return (H % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (H < 12 ? 'am' : 'pm'); };
// Dates in a spot's own time zone
WW.localParts = (date, tz) => {
  const p = new Intl.DateTimeFormat('en-AU', { timeZone: tz || 'Australia/Perth', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(date));
  const o = {}; p.forEach(x => o[x.type] = x.value); return { y: o.year, m: o.month, d: o.day, H: o.hour === '24' ? '00' : o.hour, M: o.minute };
};
WW.dmy = (date, tz) => { const p = WW.localParts(date, tz); return p.d + '/' + p.m + '/' + p.y; };
WW.isoDay = (date, tz) => { const p = WW.localParts(date, tz); return p.y + '-' + p.m + '-' + p.d; };
WW.dmyIso = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '';
WW.dayLabel = iso => { const d = new Date(iso + 'T12:00:00Z'); return d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).toUpperCase(); };
// Google encoded polyline → [[lat, lon], …]; several tracks may be joined with spaces
WW.decode = str => {
  const out = [];
  String(str || '').split(' ').filter(Boolean).forEach(seg => {
    let i = 0, lat = 0, lon = 0; const pts = [];
    while (i < seg.length) {
      let b, s = 0, r = 0; do { b = seg.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32 && i < seg.length);
      lat += (r & 1) ? ~(r >> 1) : (r >> 1);
      s = 0; r = 0; do { b = seg.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32 && i < seg.length);
      lon += (r & 1) ? ~(r >> 1) : (r >> 1);
      pts.push([lat / 1e5, lon / 1e5]);
    }
    out.push(pts);
  });
  return out;
};
WW.WAVE_COLOURS = ['#2563eb','#f97316','#16a34a','#dc2626','#9333ea','#92400e','#db2777','#0891b2','#65a30d','#475569'];

// Forecasts: WindWarrior Predictor rating, guides, live wind estimate and charts.
// F = Open-Meteo forecast JSON (spot time zone, knots), M = Open-Meteo marine JSON, obs = gauge reading list.
(function () {
const { dir, band, esc, r, hhmm, hr } = WW;

// Live gauge per spot: station name in live_stations + factor (provisional until calibrated)
const LIVE = {
  'Hang Over': ['Lancelin (Defence)', 1.35], 'Temples': ['Lancelin (Defence)', 1.35], 'Looney Tunes': ['Lancelin (Defence)', 1.35],
  'Thirsty Point': ['Lancelin (Defence)', 1.35], 'Kooks': ['Lancelin (Defence)', 1.35], 'Green Head': ['Lancelin (Defence)', 1.35],
  'Wedge': ['Lancelin (Defence)', 1.0], 'Wedge Island': ['Lancelin (Defence)', 1.0],
  'Red Head': ['Nobbys', 0.88], 'Blacksmiths': ['Nobbys', 0.88], 'Toowoon Bay': ['Norah Head', 1.0],
  '16 Footers': ["Mark's Point", 1.0], 'Valentine': ["Mark's Point", 1.0], 'Croudace Bay': ["Mark's Point", 1.0],
  'Manawa': ['Plaisance airport', 1.0], 'Platin Rouge': ['Plaisance airport', 1.0], 'One Eye': ['Plaisance airport', 1.0],   // Plaisance airport (FIMP) METAR, ~40 km E – estimate only
  'Pinnaroo': ['Swanbourne', 1.0], 'Seal Island': ['Swanbourne', 1.0], 'Mettams': ['Swanbourne', 1.0], 'Dutch Inn': ['Swanbourne', 1.0], 'Swan River': ['Swanbourne', 0.9]
};
const DISPLAY = { 'Dutch Inn': 'Dutchies', 'Pinnaroo': 'Pinnaroo Point', 'Green Head': 'Centre Break', 'Wedge': 'Back Beach', 'Wedge Island': 'Wedge Island' };
WW.spotName = n => DISPLAY[n] || n;
// Break name + its location (Kev 1 Jan 2027): Centre Break · Green Head, Back Beach · Wedge, Wedge Island · Wedge
const AREA = { 'Green Head': 'Green Head', 'Wedge': 'Wedge', 'Wedge Island': 'Wedge', 'Muddies': 'Old Bar, North Coast', 'Manawa': 'Le Morne', 'Platin Rouge': 'Le Morne', 'One Eye': 'Le Morne', 'Toowoon Bay': 'Central Coast' };
WW.spotArea = (n, region) => AREA[n] || region || '';
WW.spotFull = n => AREA[n] ? WW.spotName(n) + ' · ' + AREA[n] : WW.spotName(n);

// ---------- Predictor rating ----------
// Direction score 0–3 (0 = no go) and wind score 0–3; stars = best 3 daylight hours, 0–5 in halves.
function dirScore(spot, d) {
  if (d == null) return null;
  const k = WW.cervKey ? WW.cervKey(spot) : null; if (k) return cervDir(k, d);
  const o = spot.options || {};
  const c = dir(d);
  if (o.dirs) {                                                          // explicit per-spot table (spots.options.dirs = { best:[], good:[], ok:[] }; unlisted = no go)
    const t = o.dirs; return (t.best || []).includes(c) ? 3 : (t.good || []).includes(c) ? 2 : (t.ok || []).includes(c) ? 1 : 0;
  }
  if (spot.region === 'Perth' && spot.kind === 'Ocean') {           // Kev's interim Perth rules (30 Dec)
    if (['S', 'SSE', 'SSW'].includes(c)) return 3;
    if (c === 'SW') return 2;
    if (['WSW', 'W'].includes(c)) return 1;
    if (d >= 45 && d <= 124) return 0;                                  // easterlies: no go
    return 1;
  }
  if (spot.kind === 'River') return (d >= 160 && d <= 290) ? 3 : 2;
  if (o.flat || spot.facing == null) {                                  // Thirsty Point: almost any direction, best SE round to NW
    if (d >= 124 && d <= 326) return 3;
    if (d >= 34 && d < 124) return 1;
    return 2;
  }
  const rel = Math.abs((((d - spot.facing) % 360) + 540) % 360 - 180);  // 0 straight onshore, 180 straight offshore
  if (rel < 35) return 0;
  if (rel < 65) return 1;
  if (rel <= 150) return 3;
  return spot.kind === 'Lake' ? 1 : 0;
}
const windScore = w => { const k = Math.round(w); return k < 12 ? 0 : k < 15 ? 1 : k < 18 ? 2 : k <= 25 ? 3 : k <= 30 ? 2 : 1; };
WW.dirScore = dirScore;


// ---------- Cervantes Predictor (port of Glide WW3/WW4 Score, rules as agreed 11–14 Nov 2026) ----------
// Per daylight hour: direction 0–3 + wind 0–4 + swell 0–3 → stars = points / 2, best 3-hour window.
// Local wind = forecast GUST at Hang Over (incl. Temples / Looney), Thirsty, Kooks; MEAN at Back Beach (Wedge), Centre Break (Green Head).
const C16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const tbl = (best, good, ok) => { const t = {}; best.forEach(c => t[c] = 3); good.forEach(c => t[c] = 2); ok.forEach(c => t[c] = 1); return t; };
const HOF = { W: 1, WSW: .95, SW: .9, SSW: .75, S: .57, SSE: .4, WNW: .85, NW: .5, NNW: .3 };   // HO / Back Beach swell direction factors (else 0.3)
const KOF = { W: 1, WNW: .75, WSW: .5, NW: .5 };                                                  // Kooks: only these count
const CERV = {
  HO: { dir: tbl(['S', 'SSE', 'SSW'], ['SW'], ['SE', 'WSW', 'NW', 'WNW']), gust: true, min: 13 },
  TP: { dir: tbl(['S', 'SSW', 'SSE'], ['SW', 'SE', 'NW'], ['W', 'WSW', 'NNW', 'ESE', 'WNW']), gust: true, min: 12 },
  KO: { dir: tbl(['S', 'SSE'], ['SSW'], ['SW']), gust: true, min: 17 },
  WE: { dir: tbl(['SSE', 'S'], ['SE', 'SSW'], ['SW', 'NE']), gust: false, min: 15 },
  GH: { dir: tbl(['S', 'SSE'], ['SSW', 'SE'], ['SW']), gust: false, min: 15 }
};
const CKEY = { 'Hang Over': 'HO', 'Temples': 'HO', 'Looney Tunes': 'HO', 'Thirsty Point': 'TP', 'Kooks': 'KO', 'Wedge': 'WE', 'Green Head': 'GH' };
WW.cervKey = spot => CKEY[spot && spot.name] || null;
function cervDir(k, d) { return d == null ? null : (CERV[k].dir[dir(d)] || 0); }            // unlisted = No Go (Kev confirmed)
function cervWind(k, w) {
  const n = Math.round(w), c = CERV[k];
  if (n < c.min) return 0;
  if (k === 'TP' && n <= 17) return 1;
  if (n <= 17) return 1; if (n <= 19) return 2; if (n <= 21) return 3; if (k === 'GH') return n <= 25 ? 4 : n <= 30 ? 3 : 1;             // GH 26–30 kn: still sailable, capped below (Kev 1 Jan 2027)
  if (n <= 26) return 4;
  if (k === 'WE') return n <= 28 ? 3 : 2;
  return n <= 30 ? 3 : 2;
}
// Kev 1 Jan 2027 (Al & Waar chose Thirsty on 1.2 m SW 8 s): S / SSW / SW swell under 1.4 m doesn't get into Hang Over = flat (Glide's original rule)
function hoFlat(raw, sd) { const c = dir(sd); return raw != null && (c === 'S' || c === 'SSW' || c === 'SW') && raw < 1.4; }
function cervAdj(k, raw, sd) {
  if (raw == null) return null; const c = dir(sd);
  if (k === 'HO' || k === 'WE') return raw * (HOF[c] != null ? HOF[c] : .3);
  if (k === 'KO') return raw * (KOF[c] || 0);
  if (k === 'TP') return raw * .2;
  return raw;                                                                           // GH raw
}
function cervSwell(k, raw, sd) {
  const a = cervAdj(k, raw, sd); if (a == null) return null;
  if (k === 'TP') return a <= .4 ? 1 : a <= .6 ? .5 : 0;                               // flat water: smaller is better
  if (k === 'HO' && hoFlat(raw, sd)) return 0;
  if (k === 'GH') return a < 1 ? 0 : a < 2 ? 1 : a < 3 ? 2 : 3;
  if (k === 'KO') return a < 1 ? 0 : a < 1.75 ? 1 : a < 2.5 ? 2 : 3;
  return a < 1 ? 0 : a < 1.5 ? 1 : a < 2.75 ? 2 : 3;                                   // HO / WE
}
function gate5(k, c, w, a, swc) {                                                         // 5★ only if every hour of the window meets this
  const n = Math.round(w), best = CERV[k].dir[c] === 3;
  if (!best) return false;
  if (k === 'HO') return n >= 22 && n <= 26 && a >= 2.75 && ['W', 'WSW', 'SW'].includes(swc);
  if (k === 'KO') return n >= 22 && n <= 26 && a >= 2.5;
  if (k === 'WE') return n >= 22 && n <= 26 && a >= 2.75;
  if (k === 'GH') return n >= 20 && n <= 25 && a >= 3;
  if (k === 'TP') return n >= 22 && n <= 26 && a <= .4;
  return false;
}
// one hour → { pts, cap, … }
function cervHour(k, w, d, raw, sd) {
  const ds = cervDir(k, d), ws = cervWind(k, w), sc = cervSwell(k, raw, sd), a = cervAdj(k, raw, sd);
  let st = (ds + ws + (sc || 0)) / 2, cap = 5, why = [];
  if (ws === 0) { st = 0; why.push('not sailable'); }
  if (ds === 0) { cap = Math.min(cap, 1); why.push('no-go direction'); }
  if (k !== 'TP' && sc === 0) { cap = Math.min(cap, 1); why.push(k === 'HO' && hoFlat(raw, sd) ? 'flat' : 'no swell'); }
  if (ws === 1) cap = Math.min(cap, k === 'TP' ? 1.5 : 2);
  // Centre Break wind chop (Kev 1 Jan 2027): 26–30 kn mean = max 2.5, over 30 kn = 1
  if (k === 'GH' && Math.round(w) > 30) { cap = Math.min(cap, 1); why.push('too choppy > 30 kn'); }
  else if (k === 'GH' && Math.round(w) > 25) { cap = Math.min(cap, 2.5); why.push('choppy 26–30 kn'); }
  if (k === 'GH' && raw != null && raw < 2) cap = Math.min(cap, 3.5);
  if (k === 'HO' && a != null && a < 2) cap = Math.min(cap, 3.5);
  return { st: Math.min(st, cap), g5: gate5(k, dir(d), w, a, dir(sd)), flat: k === 'HO' && hoFlat(raw, sd), adj: a, why };
}
// Day pick order (Kev 1 Jan 2027): Hang Over with rideable waves beats Thirsty when level or up to 0.5 behind; otherwise higher rating, then stronger wind.
WW.pickCmp = (a, b) => {
  const ka = WW.cervKey(a.s), kb = WW.cervKey(b.s), ra = a.rt || {}, rb = b.rt || {};
  if (ka === 'HO' && kb === 'TP' && ra.waves && (ra.stars || 0) >= (rb.stars || 0) - 0.5) return -1;
  if (kb === 'HO' && ka === 'TP' && rb.waves && (rb.stars || 0) >= (ra.stars || 0) - 0.5) return 1;
  return (rb.stars || 0) - (ra.stars || 0) || (rb.kn || 0) - (ra.kn || 0);
};
WW.rateCerv = function (spot, F, M, d) {
  const k = WW.cervKey(spot); if (!k || !F || !F.hourly) return null;
  const o = d * 24, c = CERV[k], H = F.hourly, MH = M && M.hourly;
  const L = (c.gust && H.wind_gusts_10m ? H.wind_gusts_10m : H.wind_speed_10m).slice(o, o + 24), D = H.wind_direction_10m.slice(o, o + 24);
  // Centre Break (outer reef) feels the whole sea: rate it on total wave height (swell + wind waves), not the swell-only figure (Kev 1 Jan 2027)
  const sea = k === 'GH' && MH && MH.wave_height, SH = sea ? MH.wave_height : (MH && MH.swell_wave_height);
  const S = SH ? SH.slice(o, o + 24) : [], SD = MH && MH.swell_wave_direction ? MH.swell_wave_direction.slice(o, o + 24) : [];
  const [sr, ss] = sun(F, d); let best = null;
  for (let h = 0; h + 2 < 24; h++) {
    let ok = true, sum = 0, g5 = true, rows = [];
    for (let i = h; i < h + 3; i++) {
      if (!(i + 1 > sr && i < ss) || L[i] == null || D[i] == null) { ok = false; break; }
      const r1 = cervHour(k, L[i], D[i], S[i], SD[i]); rows.push(r1); sum += r1.st; if (!r1.g5) g5 = false;
    }
    if (!ok) continue;
    let st = Math.round(sum / 3 * 2) / 2; if (!g5) st = Math.min(st, 4.5);
    const mx = Math.max(L[h], L[h + 1], L[h + 2]), sw = S[h + 1];
    if (!best || st > best.stars || (st === best.stars && mx > best.kn))
      best = { tp: k === 'TP', sea: !!sea, stars: st, from: h, to: h + 3, dir: dir(D[h + 1]), kn: Math.round(mx), swell: sw, swellDir: dir(SD[h + 1]), adj: rows[1].adj,
        waves: k === 'HO' && rows.every(x => !x.why.includes('flat') && !x.why.includes('no swell')),
        flat: rows.every(x => x.flat), note: (w => w.includes('flat') ? w.filter(x => x !== 'no swell') : w)([...new Set(rows.flatMap(x => x.why))]).join(', '), local: c.gust ? 'gust' : 'mean' };
  }
  return best || { stars: 0, from: null, to: null, dir: '', kn: 0 };
};
// Thirsty Point is in the bay: no waves get in. Glide showed chop / sweep from the outside swell (inside ≈ outside × 0.2), same bands as the rating.
WW.waterState = (raw, sd) => { if (raw == null) return ''; const a = raw * .2;
  return (a <= .4 ? 'Flat water' : a <= .6 ? 'Some chop' : 'Sweep / current likely') + ' (' + raw.toFixed(1) + ' m ' + (sd != null && typeof sd === 'number' ? dir(sd) : (sd || '')) + ' outside)'; };
const isTP = spot => spot && (spot.name || spot) === 'Thirsty Point';
// "13–16h S 23 kn gust · 1.8 m SW · flat" – the window the rating used
WW.rtLine = rt => (!rt || rt.from == null) ? 'No sailable window' : String(rt.from).padStart(2, '0') + '–' + String(rt.to).padStart(2, '0') + 'h ' + rt.dir + ' ' + rt.kn + ' kn' + (rt.local === 'gust' ? ' (local)' : '') +
  (rt.swell != null ? ' · ' + (rt.tp ? WW.waterState(rt.swell, rt.swellDir) : rt.swell.toFixed(1) + ' m ' + rt.swellDir + (rt.sea ? ' sea' : ' swell')) : '') + (rt.note ? ' · ' + rt.note : '');
// Down Winder (Hang Over → Cervantes / Thirsty): 3 flat hours at HO with local wind ≥ 22 kn SSE–W → 4★ (25+ → 5★);
// or Centre Break (Green Head) daylight mean > 25 kn with a Hang Over window ≥ 18 kn → 3–4★.
WW.downWinder = function (spots, fc, d) {
  const g = n => (fc[n + '|wind'] || {}).data, m = n => (fc[n + '|marine'] || {}).data;
  const F = g('Hang Over'), M = m('Hang Over'); if (!F || !F.hourly) return null;
  const o = d * 24, G = (F.hourly.wind_gusts_10m || F.hourly.wind_speed_10m).slice(o, o + 24), D = F.hourly.wind_direction_10m.slice(o, o + 24);
  const S = M && M.hourly ? M.hourly.swell_wave_height.slice(o, o + 24) : [], SD = M && M.hourly ? M.hourly.swell_wave_direction.slice(o, o + 24) : [];
  const [sr, ss] = sun(F, d), dwDir = x => x != null && x >= 146 && x <= 281;              // SSE – W
  let out = null;
  for (let h = 0; h + 2 < 24; h++) {
    let ok = true, mn = 99;
    for (let i = h; i < h + 3; i++) { if (!(i + 1 > sr && i < ss) || !dwDir(D[i]) || !hoFlat(S[i], SD[i]) || G[i] == null) { ok = false; break; } mn = Math.min(mn, G[i]); }
    if (ok && Math.round(mn) >= 22) { const st = Math.round(mn) >= 25 ? 5 : 4; if (!out || st > out.stars) out = { stars: st, from: h, to: h + 3, dir: dir(D[h + 1]), kn: Math.round(mn), why: 'Hang Over flat + ' + Math.round(mn) + ' kn' }; }
  }
  const FG = g('Green Head');
  if (!out && FG && FG.hourly) {
    let pk = 0; for (let h = Math.ceil(sr); h < ss && h < 24; h++) pk = Math.max(pk, FG.hourly.wind_speed_10m[o + h] || 0);
    if (Math.round(pk) >= 28) for (let h = 0; h + 2 < 24; h++) {            // Centre Break too lumpy from 28 kn mean (Kev 1 Jan 2027, was > 25)
      let ok = true, mn = 99;
      for (let i = h; i < h + 3; i++) { if (!(i + 1 > sr && i < ss) || !dwDir(D[i]) || G[i] == null) { ok = false; break; } mn = Math.min(mn, G[i]); }
      if (ok && Math.round(mn) >= 18) { const st = Math.round(mn) >= 22 ? 4 : 3; if (!out || st > out.stars) out = { stars: st, from: h, to: h + 3, dir: dir(D[h + 1]), kn: Math.round(mn), why: 'Centre Break overpowered (' + Math.round(pk) + ' kn)' }; }
    }
  }
  return out;
};

function sun(F, d) {
  let sr = hr(F && F.daily && F.daily.sunrise && F.daily.sunrise[d]), ss = hr(F && F.daily && F.daily.sunset && F.daily.sunset[d]);
  return [sr == null ? 6 : sr, ss == null ? 19 : ss];
}
WW.sun = sun;

WW.rate = function (spot, F, d, M) {
  if (!F || !F.hourly) return null;
  if (WW.cervKey(spot)) return WW.rateCerv(spot, F, M, d);
  const o = d * 24, W = F.hourly.wind_speed_10m.slice(o, o + 24), D = F.hourly.wind_direction_10m.slice(o, o + 24);
  const [sr, ss] = sun(F, d);
  let best = null;
  for (let h = 0; h + 2 < 24; h++) {
    let ok = true, sum = 0, cap = false, zero = false, minWs = 3;
    for (let i = h; i < h + 3; i++) {
      if (!(i + 1 > sr && i < ss) || W[i] == null || D[i] == null) { ok = false; break; }
      const ds = dirScore(spot, D[i]), ws = windScore(W[i]);
      if (ds === 0) cap = true; if (ws === 0) zero = true; minWs = Math.min(minWs, ws); sum += ds + ws;
    }
    if (!ok) continue;
    let st = Math.round((sum / 3) / 6 * 5 * 2) / 2;
    if (cap) st = Math.min(st, 1); if (minWs === 1) st = Math.min(st, 2); if (minWs === 2) st = Math.min(st, 3); if (zero) st = 0;  // light wind caps the rating
    const mx = Math.max(W[h], W[h + 1], W[h + 2]);
    if (!best || st > best.stars || (st === best.stars && mx > best.kn)) best = { stars: st, from: h, to: h + 3, dir: dir(D[h + 1]), kn: Math.round(mx) };
  }
  return best || { stars: 0, from: null, to: null, dir: '', kn: 0 };
};

// ---------- guides ----------
WW.peak = function (F, M, d, spot) {
  if (!F || !F.hourly) return '–';
  const o = d * 24, [sr, ss] = sun(F, d); let bi = -1, bw = -1;
  for (let h = Math.ceil(sr); h < ss && h < 24; h++) { const w = F.hourly.wind_speed_10m[o + h]; if (w != null && w > bw) { bw = w; bi = h; } }
  if (bi < 0) return '–';
  const g = F.hourly.wind_gusts_10m ? F.hourly.wind_gusts_10m[o + bi] : null;
  let s = r(bw) + (g ? '–' + r(g) : '') + ' kn ' + dir(F.hourly.wind_direction_10m[o + bi]);
  if (M && M.hourly && M.hourly.swell_wave_height) {
    const sh = M.hourly.swell_wave_height[o + bi], sd = M.hourly.swell_wave_direction[o + bi], sp = M.hourly.swell_wave_period[o + bi];
    if (sh != null) s += ' · ' + (isTP(spot) ? WW.waterState(sh, sd) : sh.toFixed(1) + ' m ' + dir(sd) + ' swell' + (sp ? ' ' + Math.round(sp) + ' s' : ''));
  }
  return s;
};
WW.tideGuide = function (spot, F, M, d) {
  if (!M || !M.hourly || !M.hourly.sea_level_height_msl) return spot.kind === 'Ocean' ? '–' : 'Flat water';
  const o = d * 24, off = Number(spot.tide_offset) || 0, L = M.hourly.sea_level_height_msl.slice(o, o + 24), [sr, ss] = sun(F, d), out = [];
  for (let h = 1; h < 23; h++) {
    const a = L[h - 1], b = L[h], c = L[h + 1]; if (a == null || b == null || c == null) continue;
    if (h + 1 < sr - 1 || h > ss + 1) continue;
    if ((b <= a && b < c) || (b >= a && b > c)) out.push((b + off).toFixed(2) + 'm @ ' + hhmm(h));
  }
  return out.length ? out.join(' | ') : '–';
};
WW.weather = function (F, d) {
  if (!F || !F.daily) return '–';
  const t = F.daily.temperature_2m_max && F.daily.temperature_2m_max[d], ss = hr(F.daily.sunset && F.daily.sunset[d]);
  return 'Max Temp ' + (t == null ? '–' : t.toFixed(1)) + (ss != null ? ' | Sunset ' + hhmm(ss) : '');
};
WW.days = F => (F && F.daily && F.daily.time) ? F.daily.time : [];

// ---------- live wave buoys off Jurien (UWA, via AODN) ----------
// forecast_cache 'Jurien buoys|buoy' = GeoJSON features (site_name, TIME UTC, significant_wave_height, peak_wave_period, peak_wave_direction)
const BUOY_NAME = { 'Jurien': 'DoT Jurien buoy', 'Jurien Bay Inshore': 'UWA Inshore (26 m)', 'Jurien Bay Offshore': 'UWA Offshore (40 m)', 'Jurien Fad 29': 'UWA FAD 29 (offshore)' };
WW.buoys = function (cache) {
  const c = cache && cache['Jurien buoys|buoy'], fs = c && c.data && c.data.features; if (!fs) return [];
  const by = {};
  fs.forEach(f => { const p = f.properties || {}, t = Date.parse(String(p.TIME || '').replace(/Z?$/, 'Z')); if (!p.site_name || !isFinite(t)) return;
    const b = by[p.site_name] = by[p.site_name] || { site: p.site_name };
    if (p.significant_wave_height != null && (!b.hT || t > b.hT)) { b.hT = t; b.hs = +p.significant_wave_height; b.tp = p.peak_wave_period; b.dir = p.peak_wave_direction; } });
  return Object.values(by).filter(b => b.hs != null && Date.now() - b.hT < 8 * 3600e3)
    .sort((a, b) => Object.keys(BUOY_NAME).indexOf(a.site) - Object.keys(BUOY_NAME).indexOf(b.site));
};
WW.buoyStrip = function (cache) {
  const L = WW.buoys(cache); if (!L.length) return '';
  const tm = t => new Date(t).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Perth' });
  return '<div class="card" style="padding:12px 14px"><div class="small" style="font-weight:700;letter-spacing:.04em">🌊 LIVE WAVE BUOYS · JURIEN BAY (≈40 km N of Hang Over)</div>' +
    L.map(b => '<div class="small" style="margin-top:4px"><b>' + esc(BUOY_NAME[b.site] || b.site) + '</b> ' + b.hs.toFixed(1) + ' m' + (b.tp ? ' · ' + Math.round(b.tp) + ' s' : '') + (b.dir != null ? ' · ' + dir(b.dir) : '') + ' <span class="muted">(' + tm(b.hT) + ')</span></div>').join('') +
    '<div class="small muted" style="margin-top:4px">Measured wave height (swell + wind waves), open ocean – not adjusted for each break. Data: UWA and WA Dept of Transport via AODN.</div></div>';
};

// ---------- live estimate ----------
function parseObs(name, data) {
  if (!data) return [];
  if (data.observations && data.observations.data) {                    // BOM
    return data.observations.data.map(o => {
      const t = String(o.local_date_time_full || '');
      return { t, day: t.slice(0, 8), h: +t.slice(8, 10) + (+t.slice(10, 12)) / 60, kn: o.wind_spd_kt, gust: o.gust_kt, deg: WW.deg(o.wind_dir) };
    }).filter(o => o.kn != null);
  }
  if (Array.isArray(data) && data.length && data[0].icaoId) {          // airport METAR (aviationweather.gov JSON, times UTC) – Plaisance, Mauritius
    const tz = { FIMP: 'Indian/Mauritius' }[data[0].icaoId] || 'UTC';
    return data.slice().sort((a, b) => b.obsTime - a.obsTime).filter(o => o.wspd != null).map(o => {
      const p = WW.localParts(o.obsTime * 1000, tz);
      return { t: p.y + p.m + p.d + p.H + p.M, day: p.y + p.m + p.d, h: +p.H + (+p.M) / 60, kn: +o.wspd, gust: o.wgst != null ? +o.wgst : null, deg: typeof o.wdir === 'number' ? o.wdir : null };
    });
  }
  if (data.wlatest != null || data.wspeed != null) {                     // LMYC (Mark's Point) steelSeries
    const now = WW.localParts(Date.now(), 'Australia/Sydney');
    return [{ t: '', day: now.y + now.m + now.d, h: +now.H + (+now.M) / 60, kn: Number(data.wlatest), gust: Number(data.wgust), deg: Number(data.avgbearing != null ? data.avgbearing : data.bearing) }];
  }
  return [];
}
WW.live = function (spot, cache) {
  const m = LIVE[spot.name]; if (!m) return null;
  const st = cache[m[0] + '|live']; if (!st) return null;
  const obs = parseObs(m[0], st.data); if (!obs.length) return null;
  const f = m[1], o = obs[0];
  return { station: m[0], factor: f, kn: o.kn * f, gust: o.gust != null ? o.gust * f : null, deg: o.deg, h: o.h, day: o.day, raw: o, obs, fetched: st.fetched_at };
};

// ---------- charts ----------
const svgOpen = (w, h, label) => '<svg class="chart" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + esc(label) + '">';
const arrow = (x, y, deg, col, s) => '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ') rotate(' + (((deg || 0) + 180) % 360) + ')"><path d="M0 ' + (-6 * s) + ' L' + (4 * s) + ' ' + (3 * s) + ' L0 ' + s + ' L' + (-4 * s) + ' ' + (3 * s) + ' Z" fill="' + col + '"/></g>';

WW.liveChart = function (spot, F, L) {
  const W = 340, H = 200, nowH = L.h, h0 = 6, h1 = 20;
  const x = h => 28 + (h - h0) / (h1 - h0) * 300, y = k => 160 - Math.min(k, 35) * 4;
  let s = svgOpen(W, H, WW.spotName(spot.name) + ' live wind estimate and forecast');
  [0, 10, 20, 30].forEach(k => { s += '<line x1="22" x2="334" y1="' + y(k) + '" y2="' + y(k) + '" stroke="#E8EAEE"/><text x="14" y="' + (y(k) + 3) + '" font-size="9" fill="#6B7480" text-anchor="middle">' + k + '</text>'; });
  const nx = Math.max(28, Math.min(328, x(nowH)));
  s += '<line x1="' + nx + '" x2="' + nx + '" y1="14" y2="166" stroke="#8A929C" stroke-dasharray="3 3"/><text x="' + nx + '" y="10" font-size="9" font-weight="700" fill="#1B1F24" text-anchor="middle">NOW ' + WW.ampm(nowH) + '</text>';
  if (F && F.hourly) {
    let p = ''; for (let h = Math.floor(nowH); h <= h1; h++) { const k = F.hourly.wind_speed_10m[h]; if (k == null || h < h0) continue; p += (p ? 'L' : 'M') + x(h).toFixed(1) + ' ' + y(k).toFixed(1); }
    s += '<path d="' + p + '" fill="none" stroke="#8C93C9" stroke-width="1.6" stroke-dasharray="4 4"/>';
  }
  const pts = L.obs.filter(o => o.day === L.day && o.h >= h0 && o.h <= h1).map(o => ({ h: o.h, k: o.kn * L.factor })).reverse();
  for (let i = 1; i < pts.length; i++) s += '<line x1="' + x(pts[i - 1].h).toFixed(1) + '" y1="' + y(pts[i - 1].k).toFixed(1) + '" x2="' + x(pts[i].h).toFixed(1) + '" y2="' + y(pts[i].k).toFixed(1) + '" stroke="' + band((pts[i - 1].k + pts[i].k) / 2) + '" stroke-width="2.6" stroke-linecap="round"/>';
  const ny = Math.min(118, Math.max(48, y(L.kn))), col = band(L.kn);
  s += '<circle cx="' + nx + '" cy="' + ny + '" r="31" fill="#fff" stroke="' + col + '" stroke-width="5"/>' + arrow(nx, ny - 21, L.deg, '#1B1F24', 1.4);
  s += '<text x="' + nx + '" y="' + (ny - 8) + '" font-size="9" fill="#1B1F24" text-anchor="middle">' + dir(L.deg) + '</text><text x="' + nx + '" y="' + (ny + 7) + '" font-size="13" font-weight="700" fill="' + col + '" text-anchor="middle">' + r(L.kn) + ' kn</text>';
  if (L.gust != null) s += '<text x="' + nx + '" y="' + (ny + 18) + '" font-size="8" fill="#5B6470" text-anchor="middle">' + r(L.gust) + ' gust</text>';
  for (let h = h0; h <= h1; h += 2) {
    let d = null, fc = h > nowH;
    if (!fc) { const o = L.obs.find(o => o.day === L.day && Math.abs(o.h - h) < 0.5); d = o ? o.deg : null; }
    else if (F && F.hourly) d = F.hourly.wind_direction_10m[h];
    if (d == null) continue;
    s += arrow(x(h), 174, d, fc ? '#9AA1AB' : '#1B1F24', 1) + '<text x="' + x(h).toFixed(1) + '" y="186" font-size="8" fill="#4A525C" text-anchor="middle">' + dir(d) + '</text><text x="' + x(h).toFixed(1) + '" y="196" font-size="8" fill="#6B7480" text-anchor="middle">' + WW.ampm(h) + (fc ? ' fc' : '') + '</text>';
  }
  return s + '</svg>';
};

WW.dayChart = function (spot, F, M, d, rating) {
  const W = 340, H = 226, o = d * 24, bx = h => 20 + h * 13, by = k => 186 - Math.min(k, 36) * 4.6, sy = m => 186 - Math.min(m, 3.5) * (146 / 3.5);
  const [sr, ss] = sun(F, d);
  let s = svgOpen(W, H, WW.spotName(spot.name) + ' hourly wind, swell and tide');
  s += '<rect x="18" y="16" width="' + (sr * 13).toFixed(1) + '" height="170" fill="#EEF0F4"/><rect x="' + bx(ss).toFixed(1) + '" y="16" width="' + Math.max(0, bx(24) - bx(ss) - 2).toFixed(1) + '" height="170" fill="#EEF0F4"/>';
  [0, 10, 20, 30].forEach(k => { s += '<line x1="18" x2="332" y1="' + by(k) + '" y2="' + by(k) + '" stroke="#E4E6EA"/><text x="9" y="' + (by(k) + 3) + '" font-size="8" fill="#6B7480" text-anchor="middle">' + k + '</text>'; });
  const ck = WW.cervKey(spot), gl = ck && CERV[ck].gust && F.hourly.wind_gusts_10m;              // Hang Over / Thirsty / Kooks: bars = local wind (forecast gust), as in Glide
  const Wd = (gl ? F.hourly.wind_gusts_10m : F.hourly.wind_speed_10m).slice(o, o + 24), Dd = F.hourly.wind_direction_10m.slice(o, o + 24);
  // good / OK strip
  Wd.forEach((k, h) => {
    const ds = dirScore(spot, Dd[h]), ws = ck ? cervWind(ck, k) : (k >= 15 ? 2 : k >= 12 ? 1 : 0);
    if (ws >= 1 && ds >= 2 && h + 1 > sr && h < ss) s += '<rect x="' + (bx(h) - 1) + '" y="6" width="13" height="5" fill="' + (ds === 3 && ws >= 2 ? '#3F9D4A' : '#E0A829') + '"/>';
  });
  if (gl) s += '<text x="22" y="26" font-size="7.5" fill="#6B7480">bars = local wind est. (forecast gust)</text>';
  if (M && M.hourly && M.hourly.swell_wave_height) {
    const sw = M.hourly.swell_wave_height.slice(o, o + 24);
    s += '<path d="M' + bx(0) + ' 186 ' + sw.map((m, h) => 'L' + (bx(h) + 5.5) + ' ' + sy(m || 0).toFixed(1)).join(' ') + ' L' + (bx(23) + 11) + ' 186 Z" fill="#A9D8F0" fill-opacity=".75"/>';
  }
  Wd.forEach((k, h) => {
    if (k == null) return; const yy = by(k), c = dirScore(spot, Dd[h]) === 0 ? '#C9CED6' : band(k), tc = (c === '#C9CED6' || c === '#E0A829') ? '#1B1F24' : '#fff';
    s += '<rect x="' + bx(h) + '" y="' + yy.toFixed(1) + '" width="11" height="' + (186 - yy).toFixed(1) + '" rx="1.5" fill="' + c + '"/>';
    if (186 - yy > 11) s += '<text x="' + (bx(h) + 5.5) + '" y="' + (yy + 9).toFixed(1) + '" font-size="7" font-weight="700" fill="' + tc + '" text-anchor="middle">' + Math.round(k) + '</text>';
  });
  if (M && M.hourly && M.hourly.sea_level_height_msl) {
    const sl = M.hourly.sea_level_height_msl.slice(o, o + 24);
    s += '<path d="' + sl.map((v, h) => (h ? 'L' : 'M') + (bx(h) + 5.5) + ' ' + (150 - (v || 0) * 120).toFixed(1)).join(' ') + '" fill="none" stroke="#5A62C4" stroke-width="1.4" stroke-dasharray="4 3"/>';
    s += [0.5, 1, 1.5, 2, 2.5, 3, 3.5].map(m => '<text x="338" y="' + (sy(m) + 3).toFixed(1) + '" font-size="7.5" fill="#3B6E8F" stroke="#fff" stroke-width="2.2" paint-order="stroke" text-anchor="end">' + m + 'm</text>').join('');
  }
  // hourly wind direction under the bars (arrow points where the wind blows to; grey = no-go direction)
  Dd.forEach((g, h) => {
    if (g == null) return; const cx = bx(h) + 5.5, ok = dirScore(spot, g) > 0;
    s += arrow(cx, 194, g, ok ? '#1B1F24' : '#9AA1AB', 0.75) + '<text x="' + cx.toFixed(1) + '" y="205" font-size="5.6" fill="' + (ok ? '#4A525C' : '#9AA1AB') + '" text-anchor="middle">' + dir(g) + '</text>';
  });
  [0, 3, 6, 9, 12, 15, 18, 21].forEach(h => { s += '<text x="' + (bx(h) + 5.5) + '" y="219" font-size="8" fill="#6B7480" text-anchor="middle">' + String(h).padStart(2, '0') + 'h</text>'; });
  return s + '</svg>';
};

WW.legend = '<div class="small muted" style="display:flex;gap:10px;flex-wrap:wrap">' +
  [['#3F9D4A', 'Wind'], ['#A9D8F0', 'Swell'], ['#C9CED6', 'No-go direction'], ['#E0A829', 'OK'], ['#3F9D4A', 'Good']].map(([c, t], i) =>
    '<span style="display:flex;align-items:center;gap:4px"><span style="width:' + (i > 2 ? 10 : 8) + 'px;height:' + (i > 2 ? 4 : 8) + 'px;background:' + c + ';display:inline-block"></span>' + t + '</span>').join('') +
  '<span style="display:flex;align-items:center;gap:4px"><span style="width:10px;border-top:2px dashed #5A62C4;display:inline-block"></span>Tide</span></div>';
})();

// Condition alerts – shared by the app (preview) and the ww-alerts server job. No DOM here.
// alert = { spots[], sport, wind_min, wind_max, dir_mode 'any'|'best'|'good'|'pick', dirs[], swell_min, period_min, min_hours, days_ahead }
// F / M = Open-Meteo wind / marine JSON for the spot (spot time zone, knots). d = day index (0 = today).
(function () {
const WW = window.WW, { dir } = WW;
const GUST = { 'Hang Over': 1, 'Temples': 1, 'Looney Tunes': 1, 'Thirsty Point': 1, 'Kooks': 1 };   // local wind = forecast gust (as the charts)
WW.alertLocal = spot => GUST[spot && spot.name] ? 'gust' : 'mean';

function dirOk(a, spot, deg) {
  if (deg == null) return false;
  const m = a.dir_mode || 'any';
  if (m === 'any') return true;
  if (m === 'pick') return (a.dirs || []).includes(dir(deg));
  const s = WW.dirScore(spot, deg);
  return m === 'best' ? s === 3 : s >= 2;
}

// → best run of hours that meets every condition: { from, to, hours, kn, gust, dir, swell, swellDir, period } or null
WW.alertMatch = function (a, spot, F, M, d) {
  if (!F || !F.hourly) return null;
  const o = d * 24, H = F.hourly, MH = M && M.hourly, gust = WW.alertLocal(spot) === 'gust';
  const need = Math.max(1, a.min_hours || 2), [sr, ss] = WW.sun(F, d);
  const W = (gust && H.wind_gusts_10m ? H.wind_gusts_10m : H.wind_speed_10m), D = H.wind_direction_10m;
  // swell / period only apply to ocean breaks – lakes, the river and Thirsty's flat water never get swell (Kev 1 Jan 2027)
  const flatWater = spot && (spot.kind === 'Lake' || spot.kind === 'River' || (spot.options && (spot.options.flat || spot.options.water)));
  const needSwell = !flatWater && (a.swell_min != null || a.period_min != null);
  const ok = i => {
    const h = i - o, w = W[i];
    if (!(h + 1 > sr && h < ss) || w == null) return false;
    if (a.wind_min != null && Math.round(w) < a.wind_min) return false;
    if (a.wind_max != null && Math.round(w) > a.wind_max) return false;
    if (!dirOk(a, spot, D[i])) return false;
    if (needSwell) {
      if (!MH) return false;
      const sw = MH.swell_wave_height && MH.swell_wave_height[i], pp = MH.swell_wave_period && MH.swell_wave_period[i];
      if (a.swell_min != null && !(sw != null && sw >= a.swell_min)) return false;
      if (a.period_min != null && !(pp != null && pp >= a.period_min)) return false;
    }
    return true;
  };
  let best = null, run = 0;
  for (let h = 0; h <= 24; h++) {
    const yes = h < 24 && ok(o + h);
    if (yes) { run++; continue; }
    if (run >= need && (!best || run > best.hours)) best = { from: h - run, to: h, hours: run };
    run = 0;
  }
  if (!best) return null;
  let kn = 0, gk = 0, mid = o + best.from + Math.floor(best.hours / 2);
  for (let i = o + best.from; i < o + best.to; i++) { kn = Math.max(kn, W[i] || 0); gk = Math.max(gk, (H.wind_gusts_10m || [])[i] || 0); }
  return Object.assign(best, { kn: Math.round(kn), gust: Math.round(gk), local: gust ? 'gust' : 'mean', dir: dir(D[mid]),
    swell: MH && MH.swell_wave_height ? MH.swell_wave_height[mid] : null, swellDir: MH && MH.swell_wave_direction ? dir(MH.swell_wave_direction[mid]) : '',
    period: MH && MH.swell_wave_period ? MH.swell_wave_period[mid] : null });
};

// "13–16h · 24 kn SSW (local) · 2.6 m SW swell 10 s"
WW.alertLine = m => String(m.from).padStart(2, '0') + '–' + String(m.to).padStart(2, '0') + 'h · ' + m.kn + ' kn ' + m.dir + (m.local === 'gust' ? ' (local)' : '') +
  (m.swell != null ? ' · ' + m.swell.toFixed(1) + ' m ' + m.swellDir + ' swell' + (m.period != null ? ' ' + Math.round(m.period) + ' s' : '') : '');

// What an alert says in words, e.g. "22+ kn · spot's best directions · swell 2.5 m+ · 2 h+ · next 3 days"
WW.alertSummary = a => [
  a.wind_min != null || a.wind_max != null ? (a.wind_min != null ? a.wind_min : 0) + (a.wind_max != null ? '–' + a.wind_max : '+') + ' kn' : 'any wind',
  { any: 'any direction', best: 'best directions', good: 'best + good directions', pick: (a.dirs || []).join(' ') || 'no directions' }[a.dir_mode || 'any'],
  a.swell_min != null ? 'swell ' + a.swell_min + ' m+' : '', a.period_min != null ? a.period_min + ' s+' : '',
  (a.min_hours || 2) + ' h+', 'next ' + (a.days_ahead || 3) + ' day' + ((a.days_ahead || 3) === 1 ? '' : 's')
].filter(Boolean).join(' · ');
})();


return window.WW; })();

const APP = 'https://windwarriorapp.github.io/windwarrior/';
const FROM = 'WindWarrior <windwarrior@kuzuri.com.au>';
const esc = WW.esc;
const serviceKey = () => {
  const k = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'); if (k) return k;
  try { const j = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); return j.default || Object.values(j)[0]; } catch (e) { return null; }
};
const localHour = (tz, now) => +new Intl.DateTimeFormat('en-AU', { timeZone: tz, hour: '2-digit', hour12: false }).format(now) % 24;
const niceDay = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortDay = iso => { const d = new Date(iso + 'T12:00:00Z'); return d.toLocaleDateString('en-AU', { weekday: 'short', timeZone: 'UTC' }) + ' ' + d.getUTCDate() + ' ' + d.toLocaleDateString('en-AU', { month: 'short', timeZone: 'UTC' }); };   // "Thu 7 Jan" (Kev 2 Jan 2027)

function page(title, intro, rows, foot) {
  return '<div style="background:#F2EFE6;padding:20px 0;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;border-collapse:collapse">' +
    '<tr><td style="background:#0E2233;padding:16px 20px;color:#F2EFE6"><img src="' + APP + 'assets/email-logo.png" width="44" height="44" alt="" style="vertical-align:middle;border-radius:10px"> <span style="font-size:20px;font-weight:bold;vertical-align:middle;margin-left:8px">' + esc(title) + '</span></td></tr>' +
    '<tr><td style="padding:18px 20px;color:#1B2530;font-size:15px;line-height:1.45"><p style="margin:0 0 12px">' + intro + '</p>' + rows + (foot || '') + '</td></tr>' +
    '<tr><td style="padding:12px 20px;background:#F4F6F8;color:#6B7785;font-size:12px">Forecast from Open-Meteo, checked at 6pm. Change or turn off your alerts in WindWarrior › My profile. <a href="' + APP + '#profile" style="color:#13695F">Manage alerts</a></td></tr></table></div>';
}
const row = (spot, iso, line, extra) => '<div style="border:1px solid #E6E8EC;border-radius:12px;padding:12px 14px;margin:0 0 10px"><div style="font-weight:bold;font-size:16px">' + esc(WW.spotFull(spot)) + ' · ' + esc(niceDay(iso)) + '</div>' +
  '<div style="color:#3A4654;margin-top:3px">' + esc(line) + '</div>' + (extra || '') + '<div style="margin-top:8px"><a href="' + APP + '#spot-' + encodeURIComponent(spot) + '" style="display:inline-block;background:#0E2233;color:#fff;text-decoration:none;padding:8px 14px;border-radius:8px;font-size:14px">See the forecast</a></div></div>';

async function send(to, subject, html, text) {
  const key = Deno.env.get('RESEND_API_KEY'); if (!key) throw new Error('RESEND_API_KEY not set');
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [to], subject, html, text }) });
  if (!r.ok) throw new Error('Resend ' + r.status + ' ' + (await r.text()).slice(0, 200));
}

// ---------- Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID), WebCrypto only ----------
// VAPID_PRIVATE_KEY secret = the JWK JSON Kev pasted (P-256, with x, y, d). Public key is in the app (js/push.js).
const VAPID_SUB = 'mailto:windwarrior@kuzuri.com.au';
const enc = new TextEncoder();
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; a.forEach(x => { o.set(x, i); i += x.length; }); return o; };
async function hmac(key, data) { const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return new Uint8Array(await crypto.subtle.sign('HMAC', k, data)); }
async function hkdf(salt, ikm, info, len) { const prk = await hmac(salt, ikm); return (await hmac(prk, cat(info, new Uint8Array([1])))).slice(0, len); }
let vapidKeys = null;
async function vapid() {
  if (vapidKeys) return vapidKeys;
  const jwk = JSON.parse(Deno.env.get('VAPID_PRIVATE_KEY') || 'null'); if (!jwk || !jwk.d) throw new Error('VAPID_PRIVATE_KEY not set');
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return (vapidKeys = { key, pub: b64u(cat(new Uint8Array([4]), unb64u(jwk.x), unb64u(jwk.y))) });
}
WW.encryptPush = async function (p256dh, authSecret, payload) {
  const ua = unb64u(p256dh), auth = unb64u(authSecret);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(auth, shared, cat(enc.encode('WebPush: info\0'), ua, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const k = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, k, cat(enc.encode(payload), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, 65]), asPub, ct);                 // header: salt | rs 4096 | idlen 65 | keyid
};
async function pushTo(sub, msg) {
  const v = await vapid(), u = new URL(sub.endpoint);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))), claims = b64u(enc.encode(JSON.stringify({ aud: u.origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: VAPID_SUB })));
  const sig = b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, v.key, enc.encode(head + '.' + claims)));
  const body = await WW.encryptPush(sub.p256dh, sub.auth, JSON.stringify(msg));
  const r = await fetch(sub.endpoint, { method: 'POST', body, headers: { Authorization: 'vapid t=' + head + '.' + claims + '.' + sig + ', k=' + v.pub,
    'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal' } });
  return r.status;
}
// push to all of a member's devices: returns how many worked; removes dead subscriptions (404 / 410)
async function pushMember(sb, subs, msg, errors) {
  let ok = 0;
  for (const s of subs) {
    try { const st = await pushTo(s, msg); if (st >= 200 && st < 300) { ok++; await sb.from('push_subs').update({ last_ok: new Date().toISOString() }).eq('id', s.id); }
      else if (st === 404 || st === 410) await sb.from('push_subs').delete().eq('id', s.id); else errors.push('push ' + st); }
    catch (e) { errors.push('push ' + (e.message || e)); }
  }
  return ok;
}

const CORS = { 'Access-Control-Allow-Origin': 'https://windwarriorapp.github.io', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json' }, CORS) });
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return new Response('ok');
  try { return await run(req); } catch (e) { console.error(e); return json({ ok: false, error: String(e.message || e) }, 500); }
});
// "Send me a test" from My profile: signed-in member only, their own devices only
async function testPush(req, sb) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /i, '');
  const { data: u } = await sb.auth.getUser(token); const email = u && u.user && u.user.email;
  if (!email) return json({ ok: false, error: 'Please sign in again' }, 401);
  const { data: mem } = await sb.from('members').select('id,name').ilike('email', email).limit(1).maybeSingle();
  if (!mem) return json({ ok: false, error: 'Not a member' }, 403);
  const { data: subs } = await sb.from('push_subs').select('*').eq('member_id', mem.id);
  if (!subs || !subs.length) return json({ ok: false, error: 'Notifications aren’t on for any of your devices yet' });
  const errors = [], sent = await pushMember(sb, subs, { title: 'WindWarrior 👌🏼', body: 'Test notification – alerts will arrive like this.', url: APP + '#profile', tag: 'ww-test' }, errors);
  return json({ ok: sent > 0, sent, error: sent ? undefined : errors.join('; ') || 'Not delivered' });
}
async function run(req) {
  const sb = createClient(Deno.env.get('SUPABASE_URL'), serviceKey(), { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({}));
  if (body.test) return await testPush(req, sb);
  if (body.notify) return json(await notify(sb));
  const { data: cfg, error: cfgErr } = await sb.from('alert_config').select('*').eq('id', 1).single();
  if (!cfg) throw new Error('alert_config not readable: ' + (cfgErr && cfgErr.message));
  const now = new Date(), force = !!(body.force && cfg.only_to);            // a forced run is only allowed while sending to the test address
  const [{ data: spots }, { data: fc }, { data: alerts }, { data: members }, { data: priv }, { data: subsAll }, { data: sent }] = await Promise.all([
    sb.from('spots').select('*').eq('active', true).order('sort'),
    sb.from('forecast_cache').select('spot,feed,data').in('feed', ['wind', 'marine']),
    sb.from('member_alerts').select('*').eq('active', true),
    sb.from('members').select('id,name,email'),
    sb.from('member_private').select('member_id,crew_alerts'),
    sb.from('push_subs').select('*'),
    sb.from('alert_sent').select('alert_id,spot,day').gte('day', new Date(now.getTime() - 2 * 864e5).toISOString().slice(0, 10))
  ]);
  const C = {}; (fc || []).forEach(x => C[x.spot + '|' + x.feed] = x.data);
  const due = (spots || []).filter(s => force || localHour(s.tz, now) === cfg.send_hour);
  const byName = Object.fromEntries((spots || []).map(s => [s.name, s]));
  const was = new Set((sent || []).map(x => (x.alert_id || 0) + '|' + x.spot + '|' + x.day));
  const allow = to => to && (!cfg.only_to || to.toLowerCase() === cfg.only_to.toLowerCase());
  const out = { at: now.toISOString(), due: due.map(s => s.name), member_emails: 0, crew_emails: 0, member_push: 0, crew_push: 0, errors: [] };
  const subsOf = id => cfg.push_instead_of_email === false ? [] : (subsAll || []).filter(x => x.member_id === id);
  const dueSet = new Set(due.map(s => s.name));
  const dayIdx = (F, tz) => { const t = WW.isoDay(now, tz), i = WW.days(F).indexOf(t); return i < 0 ? 0 : i; };

  // ---- member alerts: one digest per member ----
  const perMember = {};
  for (const a of alerts || []) {
    for (const name of a.spots || []) {
      const s = byName[name]; if (!s || !dueSet.has(name)) continue;
      const F = C[name + '|wind'], M = C[name + '|marine']; if (!F) continue;
      const d0 = dayIdx(F, s.tz), days = WW.days(F);
      for (let d = d0 + 1; d <= d0 + (a.days_ahead || 3) && d < days.length; d++) {
        const m = WW.alertMatch(a, s, F, M, d); if (!m) continue;
        const k = a.id + '|' + name + '|' + days[d], isNew = !was.has(k);
        (perMember[a.member_id] = perMember[a.member_id] || []).push({ a, spot: name, day: days[d], line: WW.alertLine(m), isNew, k });
      }
    }
  }
  for (const [mid, list] of Object.entries(perMember)) {
    const fresh = list.filter(x => x.isNew); if (!fresh.length) continue;
    const mem = (members || []).find(x => x.id === mid); if (!mem || !allow(mem.email)) continue;
    const still = list.filter(x => !x.isNew);
    const first = (mem.name || '').split(' ')[0] || 'there';
    const subj = fresh.length === 1 ? '🌬️ ' + WW.spotName(fresh[0].spot) + ' · ' + shortDay(fresh[0].day) : '🌬️ ' + fresh.length + ' sessions line up for you';
    const rows = fresh.map(x => row(x.spot, x.day, x.line, '<div style="color:#6B7785;font-size:13px;margin-top:2px">' + esc((x.a.name ? x.a.name + ' – ' : '') + WW.alertSummary(x.a)) + '</div>')).join('') +
      (still.length ? '<p style="color:#6B7785;font-size:13px;margin:6px 0 0">Still on from earlier alerts: ' + esc(still.map(x => WW.spotName(x.spot) + ' ' + shortDay(x.day)).join(', ')) + '</p>' : '');
    const text = fresh.map(x => WW.spotFull(x.spot) + ' – ' + niceDay(x.day) + ': ' + x.line).join('\n') + '\n\n' + APP;
    try {
      const pushed = subsOf(mid).length ? await pushMember(sb, subsOf(mid), { title: subj, body: fresh.slice(0, 3).map(x => WW.spotName(x.spot) + ' ' + shortDay(x.day) + ': ' + x.line).join('\n') + (fresh.length > 3 ? '\n+' + (fresh.length - 3) + ' more' : ''),
        url: APP + '#spot-' + encodeURIComponent(fresh[0].spot), tag: 'ww-alert' }, out.errors) : 0;
      if (pushed) out.member_push++;
      else { await send(mem.email, subj, page('Your conditions alert', "G'day " + esc(first) + ', the forecast matches what you asked for:', rows), text); out.member_emails++; }
      await sb.from('alert_sent').insert(fresh.map(x => ({ alert_id: x.a.id, spot: x.spot, day: x.day, line: x.line })));
    } catch (e) { out.errors.push(String(e.message || e)); }
  }

  // ---- crew 5★ alert: every member (unless opted out) ----
  if (cfg.crew_5star) {
    const hits = [];
    for (const s of due) {
      if (s.region !== 'Cervantes') continue;                                   // Kev 1 Jan: crew alert only where the full Predictor rules exist
      const F = C[s.name + '|wind'], M = C[s.name + '|marine']; if (!F) continue;
      const d0 = dayIdx(F, s.tz), days = WW.days(F);
      for (let d = d0 + 1; d <= d0 + 3 && d < days.length; d++) {
        const rt = WW.rate(s, F, d, M); if (!rt || rt.stars < 5) continue;
        if (!was.has('0|' + s.name + '|' + days[d])) hits.push({ spot: s.name, day: days[d], line: WW.rtLine(rt) });
      }
    }
    const ho = due.find(s => s.name === 'Hang Over');
    if (ho) {
      const F = C['Hang Over|wind'], d0 = dayIdx(F, ho.tz), days = WW.days(F);
      for (let d = d0 + 1; d <= d0 + 3 && d < days.length; d++) {
        const dw = WW.downWinder(spots, Object.fromEntries(Object.entries(C).map(([k, v]) => [k, { data: v }])), d);
        if (dw && dw.stars >= 5 && !was.has('0|Down Winder|' + days[d])) hits.push({ spot: 'Down Winder', day: days[d], line: 'Hang Over → Cervantes · ' + dw.why + ' · ' + String(dw.from).padStart(2, '0') + '–' + String(dw.to).padStart(2, '0') + 'h ' + dw.dir });
      }
    }
    if (hits.length) {
      const off = new Set((priv || []).filter(p => p.crew_alerts === false).map(p => p.member_id));
      const subj = '🔥 5👌🏼 ' + (hits.length === 1 ? WW.spotName(hits[0].spot) + ' ' + shortDay(hits[0].day) : hits.length + ' five-star sessions') + ' – WindWarrior crew alert';
      const rows = hits.map(x => x.spot === 'Down Winder' ? row('Hang Over', x.day, '🏁 Down Winder · ' + x.line) : row(x.spot, x.day, '5👌🏼 · ' + x.line)).join('');
      const text = hits.map(x => x.spot + ' – ' + niceDay(x.day) + ': ' + x.line).join('\n') + '\n\n' + APP;
      let okAny = false;
      for (const mem of members || []) {
        if (off.has(mem.id) || !allow(mem.email)) continue;
        try {
          const pushed = subsOf(mem.id).length ? await pushMember(sb, subsOf(mem.id), { title: subj, body: hits.slice(0, 3).map(x => (x.spot === 'Down Winder' ? 'Down Winder' : WW.spotName(x.spot)) + ' ' + shortDay(x.day) + ': ' + x.line).join('\n'),
            url: APP + '#week', tag: 'ww-crew' }, out.errors) : 0;
          if (pushed) out.crew_push++; else { await send(mem.email, subj, page('Crew alert: 5👌🏼', 'The WindWarrior Predictor has a five-star day coming up:', rows), text); out.crew_emails++; }
          okAny = true;
        }
        catch (e) { out.errors.push(String(e.message || e)); }
      }
      if (okAny) await sb.from('alert_sent').insert(hits.map(x => ({ alert_id: null, spot: x.spot, day: x.day, line: x.line })));
    }
  }
  await sb.from('alert_config').update({ last_run: out }).eq('id', 1);
  return json({ ok: true, due: out.due.length });
}

// ===== Crew notifications (Kev 2 Jan 2027): new news posts, new sessions (ridden in the last 48 h), Kings changes =====
// Push only (no email). Each member's switches in member_private; quiet hours 9pm–7am in the member's own time zone
// (their first home break, else Perth) – items wait and go out in the morning; several items for one member go as one push.
const SPORT_NAME = { Windsurf: 'Sail', Foil: 'Foil', Kite: 'Kite', SUP: 'SUP', Surf: 'Surf', ProneFoil: 'Prone foil', WIND: 'Wind', SURF: 'Surf' };
const GROUPS = { WIND: ['Windsurf', 'Foil', 'Kite'], SURF: ['SUP', 'Surf', 'ProneFoil'] };
function seasonOf(now) {                                    // 1 Sep – 30 Apr, Perth calendar (same as the Kings page)
  const p = new Date(now.getTime() + 8 * 3600e3), Y = p.getUTCFullYear(), M = p.getUTCMonth() + 1, sy = M >= 9 ? Y : Y - 1;
  return { key: sy + '/' + String(sy + 1).slice(2), from: sy + '-09-01', to: (sy + 1) + '-04-30' };
}
function boardTitle(b, sp) {
  if (b.titles && b.titles[sp]) return b.titles[sp];
  if (GROUPS[sp]) { const g = SPORT_NAME[sp], t = b.title || ''; return /^The /.test(t) ? 'The ' + g + ' ' + t.slice(4) : t + ' (' + g + ')'; }
  return b.title;
}
// season King points leader of each board for each sport and King of Kings group
function kingLeaders(boards, waves, season) {
  const out = [];
  for (const b of boards || []) {
    if (b.kind === 'Speed') continue;
    const sp = b.sports && b.sports.length ? b.sports : ['Windsurf'];
    const keys = sp.slice(); Object.entries(GROUPS).forEach(([g, list]) => { if (list.some(x => sp.includes(x))) keys.push(g); });
    for (const k of keys) {
      const inK = w => GROUPS[k] ? GROUPS[k].includes(w.sport || 'Windsurf') : (w.sport || 'Windsurf') === k;
      const sess = {};
      (waves || []).filter(w => w.break === b.name && w.wave_date >= season.from && w.wave_date <= season.to && inK(w)).forEach(w => {
        const g = sess[w.session_key] || (sess[w.session_key] = { who: w.rider_name, sc: [] }); g.sc.push(5 + (+w.metres || 0) / 10 + 5 * (+w.turns || 0)); });
      let best = null;
      Object.values(sess).forEach(g => { const pts = g.sc.sort((a, c) => c - a).slice(0, 3).reduce((a, c) => a + c, 0); if (!best || pts > best.pts) best = { who: g.who, pts }; });
      if (best) out.push({ board: b.name, sport: k, leader: best.who, pts: Math.round(best.pts), title: boardTitle(b, k) });
    }
  }
  return out;
}
async function notify(sb) {
  const now = new Date(), res = { queued_kings: 0, pushed: 0, members: 0, waiting_quiet: 0, errors: [] };
  const [{ data: members }, { data: priv }, { data: subsAll }, { data: spots }, { data: boards }, { data: waves }, { data: leaders }] = await Promise.all([
    sb.from('members').select('id,name,email,home_spots'),
    sb.from('member_private').select('member_id,notify_news,notify_sessions,notify_kings,sessions_all_coasts'),
    sb.from('push_subs').select('*'),
    sb.from('spots').select('name,region,tz'),
    sb.from('boards').select('*'),
    sb.from('waves').select('rider_name,break,wave_date,session_key,metres,turns,sport').gte('wave_date', seasonOf(now).from),
    sb.from('king_leaders').select('*').eq('season', seasonOf(now).key)
  ]);
  // --- Kings: queue a 'king' item whenever a board's season leader changes (first run just records the leaders) ---
  const season = seasonOf(now), known = {}; (leaders || []).forEach(l => known[l.board + '|' + l.sport] = l);
  const firstRun = !(leaders || []).length;
  for (const L of kingLeaders(boards, waves, season)) {
    const was = known[L.board + '|' + L.sport];
    if (was && was.leader === L.leader) { if (+was.pts !== L.pts) await sb.from('king_leaders').update({ pts: L.pts, updated_at: now.toISOString() }).eq('board', L.board).eq('sport', L.sport).eq('season', season.key); continue; }
    await sb.from('king_leaders').upsert({ board: L.board, sport: L.sport, season: season.key, leader: L.leader, pts: L.pts, updated_at: now.toISOString() });
    if (!firstRun) { await sb.from('notify_queue').insert({ kind: 'king', payload: { board: L.board, sport: L.sport, title: L.title, label: SPORT_NAME[L.sport] || L.sport, king: L.leader, was: was ? was.leader : null, pts: L.pts } }); res.queued_kings++; }
  }
  // --- deliver everything still open (at most a day old) ---
  const since = new Date(now.getTime() - 24 * 3600e3).toISOString();
  const { data: queue } = await sb.from('notify_queue').select('*').is('done_at', null).order('id').limit(200);
  if (!queue || !queue.length) return res;
  const old = queue.filter(q => q.created_at < since), open = queue.filter(q => q.created_at >= since);
  if (old.length) await sb.from('notify_queue').update({ done_at: now.toISOString() }).in('id', old.map(q => q.id));
  if (!open.length) return res;
  const { data: logs } = await sb.from('notify_log').select('queue_id,member_id').in('queue_id', open.map(q => q.id));
  const got = new Set((logs || []).map(l => l.queue_id + '|' + l.member_id));
  const newsIds = open.filter(q => q.kind === 'news').map(q => q.ref), sesIds = open.filter(q => q.kind === 'session').map(q => q.ref);
  const [{ data: news }, { data: logsS }] = await Promise.all([
    newsIds.length ? sb.from('news').select('id,title,posted_by,poster_email,approved').in('id', newsIds) : { data: [] },
    sesIds.length ? sb.from('session_logs').select('id,member_email,rider_name,location,started_at,sport').in('id', sesIds) : { data: [] }
  ]);
  const spotBy = Object.fromEntries((spots || []).map(s => [s.name, s])), P = Object.fromEntries((priv || []).map(p => [p.member_id, p]));
  // GPS numbers for sessions (the cruncher's track_sessions for the same rider, spot and day)
  const ts = {};
  for (const l of logsS || []) {
    const sp = spotBy[l.location] || { tz: 'Australia/Perth' }, day = WW.isoDay(l.started_at, sp.tz);
    const { data: t } = await sb.from('track_sessions').select('waves,longest_wave_m,top_speed_kn,distance_km').ilike('member_email', l.member_email || '').eq('spot', l.location).eq('session_date', day).limit(3);
    ts[l.id] = (t || []).reduce((a, x) => ({ waves: a.waves + (x.waves || 0), longest: Math.max(a.longest, x.longest_wave_m || 0), top: Math.max(a.top, x.top_speed_kn || 0), km: a.km + (+x.distance_km || 0) }), { waves: 0, longest: 0, top: 0, km: 0 });
  }
  const tzOf = m => { const s = (m.home_spots || []).map(n => spotBy[n]).find(Boolean); return s ? s.tz : 'Australia/Perth'; };
  const coasts = m => new Set((m.home_spots || []).map(n => spotBy[n] && spotBy[n].region).filter(Boolean));
  const quiet = m => { const h = localHour(tzOf(m), now); return h >= 21 || h < 7; };
  const same = (m, name, email) => (email && m.email && m.email.toLowerCase() === String(email).toLowerCase()) || (name && m.name && m.name.trim().toLowerCase() === String(name).trim().toLowerCase());
  const line = (q, m) => {                                                     // what this member sees for this item, or null if not for them
    const p = P[m.id] || {};
    if (q.kind === 'news') {
      const n = (news || []).find(x => x.id === q.ref); if (!n || !n.approved || p.notify_news === false || same(m, n.posted_by, n.poster_email)) return null;
      return { t: '📰 ' + (n.posted_by || 'News'), b: n.title || 'New post', url: APP + '#news' };
    }
    if (q.kind === 'session') {
      const l = (logsS || []).find(x => x.id === q.ref); if (!l || p.notify_sessions === false || same(m, l.rider_name, l.member_email)) return null;
      const sp = spotBy[l.location], c = coasts(m);
      if (!p.sessions_all_coasts && c.size && sp && !c.has(sp.region)) return null;
      const g = ts[l.id] || {}, where = WW.spotName ? WW.spotName(l.location) : l.location, sport = l.sport && l.sport !== 'Windsurf' ? ' (' + (SPORT_NAME[l.sport] || l.sport) + ')' : '';
      const b = g.waves ? g.waves + ' wave' + (g.waves === 1 ? '' : 's') + ' at ' + where + (g.longest ? ' · longest ' + Math.round(g.longest) + ' m' : '') : 'New session at ' + where + (g.top ? ' · top ' + g.top.toFixed(1) + ' kn' : '');
      return { t: '🏄 ' + (l.rider_name || 'Someone') + sport, b, url: APP + '#session-' + l.id };
    }
    if (q.kind === 'king') {
      const k = q.payload || {}; if (p.notify_kings === false) return null;
      const lbl = ['Windsurf', 'WIND', 'SURF'].includes(k.sport) ? '' : ' · ' + k.label;
      if (same(m, k.king)) return { t: '👑 You’re the new ' + k.title + '!', b: (WW.spotName ? WW.spotName(k.board) : k.board) + lbl + ' · ' + k.pts + ' pts', url: APP + '#king-' + encodeURIComponent(k.board) };
      if (k.was && same(m, k.was)) return { t: '⚔️ ' + k.king + ' just took ' + k.title + ' off you', b: (WW.spotName ? WW.spotName(k.board) : k.board) + lbl + ' · ' + k.pts + ' pts – time to go get it back', url: APP + '#king-' + encodeURIComponent(k.board) };
      return { t: '👑 ' + k.king + ' is the new ' + k.title, b: (WW.spotName ? WW.spotName(k.board) : k.board) + lbl + ' · ' + k.pts + ' pts', url: APP + '#king-' + encodeURIComponent(k.board) };
    }
    return null;
  };
  const doneLog = [];
  for (const m of members || []) {
    const subs = (subsAll || []).filter(x => x.member_id === m.id); if (!subs.length) continue;
    const items = open.filter(q => !got.has(q.id + '|' + m.id)).map(q => ({ q, l: line(q, m) }));
    const mine = items.filter(x => x.l);
    items.filter(x => !x.l).forEach(x => doneLog.push({ queue_id: x.q.id, member_id: m.id }));   // not for this member: mark as handled
    if (!mine.length) continue;
    if (quiet(m)) { res.waiting_quiet += mine.length; continue; }
    const msg = mine.length === 1 ? { title: mine[0].l.t, body: mine[0].l.b, url: mine[0].l.url, tag: 'ww-' + mine[0].q.kind }
      : { title: 'WindWarrior · ' + mine.length + ' updates', body: mine.slice(0, 4).map(x => x.l.t + ': ' + x.l.b).join('\n') + (mine.length > 4 ? '\n+' + (mine.length - 4) + ' more' : ''), url: mine.some(x => x.q.kind === 'king') ? APP + '#kings' : mine[0].l.url, tag: 'ww-updates' };
    const ok = await pushMember(sb, subs, msg, res.errors);
    if (ok) { res.pushed++; mine.forEach(x => doneLog.push({ queue_id: x.q.id, member_id: m.id })); }
  }
  if (doneLog.length) await sb.from('notify_log').upsert(doneLog, { onConflict: 'queue_id,member_id', ignoreDuplicates: true });
  // an item is done once every member with a device has it (or it wasn't for them)
  const withSubs = new Set((subsAll || []).map(x => x.member_id)), handled = new Set(doneLog.map(d => d.queue_id + '|' + d.member_id).concat([...got]));
  const finished = open.filter(q => [...withSubs].every(id => handled.has(q.id + '|' + id))).map(q => q.id);
  if (finished.length) await sb.from('notify_queue').update({ done_at: now.toISOString() }).in('id', finished);
  res.members = withSubs.size;
  return res;
}
