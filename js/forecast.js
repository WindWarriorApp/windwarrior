// Forecasts: WindWarrior Predictor rating, guides, live wind estimate and charts.
// F = Open-Meteo forecast JSON (spot time zone, knots), M = Open-Meteo marine JSON, obs = gauge reading list.
(function () {
const { dir, band, esc, r, hhmm, hr } = WW;

// Live gauge per spot: station name in live_stations + factor (provisional until calibrated)
const LIVE = {
  'Hang Over': ['Lancelin (Defence)', 1.35], 'Temples': ['Lancelin (Defence)', 1.35], 'Looney Tunes': ['Lancelin (Defence)', 1.35],
  'Thirsty Point': ['Lancelin (Defence)', 1.35], 'Kooks': ['Lancelin (Defence)', 1.35], 'Green Head': ['Lancelin (Defence)', 1.35],
  'Wedge': ['Lancelin (Defence)', 1.0], 'Wedge Island': ['Lancelin (Defence)', 1.0],
  'Red Head': ['Nobbys', 0.88], 'Blacksmiths': ['Nobbys', 0.88], 'Toowoon Bay': ['Norah Head', 1.0], 'Muddies': ['Taree Airport', 1.0],   // BOM Taree Airport AWS, ~12 km inland of Old Bar – estimate only (coastal sea breeze reads higher at the beach)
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
    // The club feed has only the current reading. Since 2 Jan 2027 the database keeps each reading in data.hist
    // (newest first, last 30 h) so the live chart can draw today's trace like the BOM stations.
    const pt = (ms, kn, g, d) => { const p = WW.localParts(ms, 'Australia/Sydney'); return { t: p.y + p.m + p.d + p.H + p.M, day: p.y + p.m + p.d, h: +p.H + (+p.M) / 60, kn: Number(kn), gust: g != null && g !== '' ? Number(g) : null, deg: d != null && d !== '' ? Number(d) : null }; };
    const cur = pt(Date.now(), data.wlatest, data.wgust, data.avgbearing != null ? data.avgbearing : data.bearing);
    const hist = Array.isArray(data.hist) ? data.hist.map(e => pt(new Date(e.t).getTime(), e.kn, e.g, e.d)).filter(o => isFinite(o.kn)) : [];
    return hist.length ? hist : [cur];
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
