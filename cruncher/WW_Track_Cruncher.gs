// ===== WW Track Cruncher – core (shared by Apps Script and the local tests) =====
// Reads GPX / TCX / FIT tracks, works out spot, date, time on water, distance, speeds and run directions.

// Small beach-break waves (East coast): short rides (4 s+ / 25 m+) count, headings taken fix-to-fix, and a ride needs at least one turn
// so a plain run in to the beach doesn't count (Kev 30 Dec, Red Head 13/02/2025).
var BEACH = { win: 1, minS: 5, shortS: 4, shortM: 25, minTurns: 1 };
var WW_SPOTS = [
  // name, region, lat, lon, time zone, options { tide: datum offset m, water: 'lake'|'river' (no swell/tide), r: launch radius km, reef: pass-by km,
  //   face: direction the beach faces out to sea (deg) – enables wave counting, side: -1 / +1 = waves only ridden one way along the shore (-1 = left of straight-in, e.g. north on a W-facing beach) }
  ['Hang Over',   'West', -30.59799, 115.09847, 'Australia/Perth', { tide: 0.57, face: 270, side: -1, angled: true }], // take-off zone from Kev's GPS wave rides (14 rides)
  ['Temples',     'West', -30.60188, 115.09793, 'Australia/Perth', { tide: 0.57, face: 270, side: -1, angled: true }], // take-off zone (7 rides)
  ['Looney Tunes','West', -30.60272, 115.09796, 'Australia/Perth', { tide: 0.57, face: 270, side: -1, angled: true }], // take-off zone (15 rides) – fickle
  ['Thirsty Point','West',-30.50973, 115.05866, 'Australia/Perth', { tide: 0.57, flat: true }], // flat water off the point – no wave counting; speed / gybe stats
  ['Kooks',       'West', -30.52017, 115.04373, 'Australia/Perth', { tide: 0.57, face: 270, pocket: 0.6, outer: true }], // offshore reef reached from Thirsty: own 600 m zone, one wave there makes it a part of the session; outer-reef wave rule
  ['Wedge',       'West', -30.796106, 115.189172, 'Australia/Perth', { tide: 0.57, face: 260 }], // Back Beach (Wedge) – Kev's pin 1 Jan 2027
  ['Wedge Island', 'West', -30.823772, 115.193886, 'Australia/Perth', { tide: 0.57, face: 190 }], // Wedge Island take-off, bay E of the point, faces ~S
  ['Green Head',  'West', -30.0578,  114.9526, 'Australia/Perth', { tide: 0.57, face: 270, outer: true }], // outer reef: waves ridden across the face / in, caught from slow (reefRides)
  ['Red Head',    'East', -33.01777, 151.71427,'Australia/Sydney', { tide: 1.01, face: 140, beach: BEACH }],
  ['Blacksmiths', 'East', -33.07923, 151.65819, 'Australia/Sydney', { tide: 1.01, face: 80, beach: BEACH }],
  ['Toowoon Bay', 'East', -33.361097, 151.503331, 'Australia/Sydney', { tide: 0.93, face: 90, beach: BEACH }], // Kev 1 Jan 2027: on the reef at the point
  ['Muddies',     'East', -31.969228, 152.595597, 'Australia/Sydney', { tide: 1.01, face: 128, beach: BEACH }], // Old Bar – Kev 1 Jan 2027
  ['16 Footers',  'East', -33.03080, 151.65055, 'Australia/Sydney', { water: 'lake' }],
  ['Valentine',   'East', -33.01120, 151.62827, 'Australia/Sydney', { water: 'lake' }],
  ['Croudace Bay','East', -32.98944, 151.63528, 'Australia/Sydney', { water: 'lake' }],
  // Perth (Metro) – pins from Kev 30 Dec 2026
  ['Pinnaroo',    'Perth', -31.80426, 115.72869, 'Australia/Perth', { face: 270 }],
  ['Seal Island', 'Perth', -31.81229, 115.70914, 'Australia/Perth', { reef: 0.6, face: 270 }], // Little Island off Hillarys – offshore, matched when a track passes within 0.6 km
  ['Mettams',     'Perth', -31.86804, 115.75229, 'Australia/Perth', { face: 270 }],
  ['Dutch Inn',   'Perth', -32.00626, 115.75136, 'Australia/Perth', { face: 270 }],
  ['Swan River',  'Perth', -32.0200,  115.8150,  'Australia/Perth', { r: 4.5, water: 'river' }], // Melville Water (Point Walter – Attadale – Melville Beach Rd – Lucky Bay); split when pins supplied
  // Mauritius – Le Morne outer reef (Kev 2 Jan 2027). Reef breaks: outer-reef wave rule; no tide datum yet.
  ['Manawa',       'Mauritius', -20.479797, 57.305239, 'Indian/Mauritius', { face: 215, outer: true }], // SW corner of the reef
  ['Platin Rouge', 'Mauritius', -20.476883, 57.308003, 'Indian/Mauritius', { face: 200, outer: true }], // inner break beside the main pass
  ['One Eye',      'Mauritius', -20.465933, 57.302456, 'Indian/Mauritius', { face: 250, outer: true }]  // long left below Pointe Sud Ouest
];
var ZONE_KM = 1.5;               // a GPS point belongs to the nearest spot within this (splitting one session across spots)
var SPLIT_MIN = 15;
var BREAK_MIN = 5;               // Hang Over / Temples / Looney: 5+ min and a wave caught there makes that break its own part (Kev 1 Jan 2027)              // minutes at a spot for it to count as its own part of the session
var LAUNCH_RADIUS_KM = 3;        // spot nearest the session's launch point (first GPS fix) wins, if within this
var SPOT_RADIUS_KM = 6;
var MOVING_KN = 2;               // 'moving time' (like Strava) = time spent faster than this (kn)
var CUTOFF_MS = Date.UTC(2023, 0, 1) - 8 * 3600e3; // 1 Jan 2023 (Perth midnight, inclusive for both coasts)
var SAIL_SPORTS_FIT = { 32: 'Sailing', 37: 'SUP', 38: 'Surfing', 39: 'Wakeboarding', 43: 'Windsurfing', 44: 'Kitesurfing', 77: 'Wakesurfing', 78: 'Water sport' };
var SAIL_HINT_RE = /windsurf|wind_surf|wind surf|kite|sail|foil|wingfoil|wing_foil/i; // in a file name / activity title
var SAIL_TYPE_RE = /wind|kite|sail|surf|paddl|foil|wing|water/i;

// ---------- helpers ----------
function hav(a, b) { // km
  var R = 6371, r = Math.PI / 180;
  var dLa = (b.lat - a.lat) * r, dLo = (b.lon - a.lon) * r;
  var x = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}
function bearing(a, b) {
  var r = Math.PI / 180, y = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r);
  var x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
var CARD = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
function card(d) { return CARD[Math.round(((d % 360) + 360) % 360 / 22.5) % 16]; }
function tagText(xml, tag) { var m = xml.match(new RegExp('<(?:\\w+:)?' + tag + '[^>]*>([\\s\\S]*?)</(?:\\w+:)?' + tag + '>', 'i')); return m ? m[1].trim() : ''; }

// ---------- parsers ----------
function parseGPX(text) {
  var pts = [], re = /<trkpt\b[^>]*?lat="([-\d.]+)"[^>]*?lon="([-\d.]+)"[^>]*>([\s\S]*?)<\/trkpt>/g, m;
  var re2 = /<trkpt\b[^>]*?lon="([-\d.]+)"[^>]*?lat="([-\d.]+)"[^>]*>([\s\S]*?)<\/trkpt>/g;
  while ((m = re.exec(text))) { var t = tagText(m[3], 'time'); if (t) pts.push({ t: Date.parse(t), lat: +m[1], lon: +m[2] }); }
  if (!pts.length) while ((m = re2.exec(text))) { var t2 = tagText(m[3], 'time'); if (t2) pts.push({ t: Date.parse(t2), lat: +m[2], lon: +m[1] }); }
  var trk = tagText(text, 'trk');
  return { type: tagText(trk, 'type') || '', name: tagText(trk, 'name') || '', points: pts };
}
function parseTCX(text) {
  var pts = [], re = /<Trackpoint>([\s\S]*?)<\/Trackpoint>/g, m;
  while ((m = re.exec(text))) {
    var t = tagText(m[1], 'Time'), la = tagText(m[1], 'LatitudeDegrees'), lo = tagText(m[1], 'LongitudeDegrees');
    if (t && la && lo) pts.push({ t: Date.parse(t), lat: +la, lon: +lo });
  }
  var sp = (text.match(/<Activity[^>]*Sport="([^"]+)"/) || [])[1] || '';
  return { type: sp, name: '', points: pts };
}
function parseFIT(bytes) { // bytes: Uint8Array or number[] (0-255)
  var u = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes.map(function (b) { return b & 255; }));
  var dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  var hsz = u[0], dsz = dv.getUint32(4, true);
  if (String.fromCharCode(u[8], u[9], u[10], u[11]) !== '.FIT') throw new Error('not a FIT file');
  var p = hsz, end = Math.min(hsz + dsz, u.length), defs = {}, pts = [], sport = null, lastTs = 0;
  function rd(off, size, bt, le) {
    var b = bt & 31;
    if (b === 0 || b === 2 || b === 10 || b === 13) return size === 1 ? u[off] : null;
    if (b === 1) return dv.getInt8(off);
    if (b === 3) return dv.getInt16(off, le);
    if (b === 4 || b === 11) return dv.getUint16(off, le);
    if (b === 5) return dv.getInt32(off, le);
    if (b === 6 || b === 12) return dv.getUint32(off, le);
    return null;
  }
  while (p < end) {
    var h = u[p++], lt, ts = null;
    if (h & 0x80) { // compressed timestamp
      lt = (h >> 5) & 3; var off5 = h & 31;
      ts = (lastTs & ~31) + off5; if (off5 < (lastTs & 31)) ts += 32; lastTs = ts;
    } else lt = h & 15;
    if (!(h & 0x80) && (h & 0x40)) { // definition
      var le = u[p + 1] === 0, gm = le ? dv.getUint16(p + 2, true) : dv.getUint16(p + 2, false), nf = u[p + 4]; p += 5;
      var fl = [];
      for (var i = 0; i < nf; i++) { fl.push([u[p], u[p + 1], u[p + 2]]); p += 3; }
      var dev = 0;
      if (h & 0x20) { var nd = u[p++]; for (var j = 0; j < nd; j++) { dev += u[p + 1]; p += 3; } }
      defs[lt] = { gm: gm, le: le, f: fl, dev: dev };
    } else {
      var d = defs[lt]; if (!d) break;
      var rec = {}, q = p;
      for (var k = 0; k < d.f.length; k++) { var f = d.f[k]; rec[f[0]] = rd(q, f[1], f[2], d.le); q += f[1]; }
      p = q + d.dev;
      if (rec[253] != null) lastTs = rec[253];
      if (d.gm === 20) {
        var t = rec[253] != null ? rec[253] : ts;
        var la = rec[0], lo = rec[1];
        if (t != null && la != null && lo != null && la !== 0x7FFFFFFF && lo !== 0x7FFFFFFF)
          pts.push({ t: (t + 631065600) * 1000, lat: la * (180 / 2147483648), lon: lo * (180 / 2147483648) });
      } else if ((d.gm === 18 || d.gm === 12) && rec[5] != null && rec[5] !== 255) sport = rec[5];
    }
  }
  return { type: sport != null ? (SAIL_SPORTS_FIT[sport] || ('sport ' + sport)) : '', sportCode: sport, name: '', points: pts };
}
function parseAny(name, bytesOrText) {
  var n = String(name || '').toLowerCase();
  if (/\.fit$/.test(n)) return parseFIT(bytesOrText);
  var txt = typeof bytesOrText === 'string' ? bytesOrText : null;
  if (/\.tcx$/.test(n)) return parseTCX(txt);
  if (/\.gpx$/.test(n)) return parseGPX(txt);
  return null;
}

// ---------- analysis ----------
function analyse(trk) {
  var p = (trk.points || []).filter(function (x) { return isFinite(x.t) && isFinite(x.lat) && isFinite(x.lon) && Math.abs(x.lat) > 0.0001; });
  p.sort(function (a, b) { return a.t - b.t; });
  if (p.length < 20) return null;
  // speeds between points (kn); drop GPS jumps (> 60 kn)
  var seg = [], dist = 0;
  for (var i = 1; i < p.length; i++) {
    var dt = (p[i].t - p[i - 1].t) / 1000; if (dt <= 0) continue;
    var km = hav(p[i - 1], p[i]), kn = km / dt * 3600 / 1.852;
    if (kn > 60 || dt > 120) continue;
    dist += km; seg.push({ t: p[i].t, dt: dt, km: km, kn: kn, brg: km > 0.002 ? bearing(p[i - 1], p[i]) : null });
  }
  if (!seg.length) return null;
  // GPS spikes: a single reading far faster than both neighbours (e.g. 41 kn between two 15 kn fixes) is dropped from speed stats
  seg = seg.filter(function (g, i) { var a = seg[i - 1], b = seg[i + 1]; if (!a || !b) return true; return !(g.kn > Math.max(a.kn, b.kn) * 1.5 + 6); });
  function bestOver(win) { // best average speed over a window of `win` seconds
    var best = 0, j = 0, s = 0, kmSum = 0;
    for (var i = 0; i < seg.length; i++) {
      s += seg[i].dt; kmSum += seg[i].km;
      while (s - seg[j].dt >= win && j < i) { s -= seg[j].dt; kmSum -= seg[j].km; j++; }
      if (s >= win * 0.9) best = Math.max(best, kmSum / s * 3600 / 1.852);
    }
    return best;
  }
  var top2 = bestOver(2), best10 = bestOver(10), sp = speedStats(p, seg);
  // planing time + average planing speed (>= 10 kn), runs, run axis
  var planeS = 0, planeKm = 0, runs = 0, inRun = false, runS = 0, axis = [], moveS = 0;
  for (var k = 0; k < seg.length; k++) {
    var g = seg[k];
    if (g.kn >= MOVING_KN) moveS += g.dt;
    if (g.kn >= 10) { planeS += g.dt; planeKm += g.km; if (!inRun) { inRun = true; runS = 0; } runS += g.dt; if (g.brg != null) axis.push(g.brg); }
    else if (inRun) { if (runS >= 20) runs++; inRun = false; }
  }
  if (inRun && runS >= 20) runs++;
  // dominant run axis (double-angle mean, so out-and-back runs reinforce)
  var sx = 0, sy = 0; axis.forEach(function (b) { sx += Math.cos(2 * b * Math.PI / 180); sy += Math.sin(2 * b * Math.PI / 180); });
  var ax = axis.length ? ((Math.atan2(sy, sx) * 180 / Math.PI / 2) + 360) % 180 : null;
  var axStr = ax == null ? '' : Math.round(ax) + '°/' + Math.round(ax + 180) + '° (' + card(ax) + '–' + card(ax + 180) + ')';
  var windAxis = ax == null ? '' : 'wind ≈ ' + card(ax + 90) + ' or ' + card(ax + 270);
  return {
    start: p[0].t, end: p[p.length - 1].t, mins: Math.round(moveS / 60), elapsedMins: Math.round((p[p.length - 1].t - p[0].t) / 60000),
    km: Math.round(dist * 10) / 10, top: Math.round(top2 * 10) / 10, best10: Math.round(best10 * 10) / 10,
    planeMins: Math.round(planeS / 60), avgPlane: planeS ? Math.round(planeKm / planeS * 3600 / 1.852 * 10) / 10 : 0,
    runs: runs, runAxis: axStr, windAxis: windAxis, first: p[0], points: p,
    best500: sp.best500, bestNm: sp.bestNm, bestHour: sp.bestHour, alpha500: sp.alpha500,
    gybesMade: sp.gybesMade, gybesDropped: sp.gybesDropped, gybeStreak: sp.gybeStreak, longestRunM: sp.longestRunM
  };
}
// GPS-speedsurfing style numbers (knots): best 500 m, nautical mile, hour, alpha 500; gybes made / dropped, best clean-gybe streak, longest planing run (m)
function speedStats(p, seg) {
  function r1(v) { return Math.round(v * 10) / 10; }
  function bestDist(D) { // fastest average over a path distance of D km
    var best = 0, i = 0, km = 0, t = 0;
    for (var j = 0; j < seg.length; j++) { km += seg[j].km; t += seg[j].dt;
      while (i < j && km - seg[i].km >= D) { km -= seg[i].km; t -= seg[i].dt; i++; }
      if (km >= D && t > 0) best = Math.max(best, km / t * 3600 / 1.852); }
    return r1(best);
  }
  function bestTime(T) { var best = 0, i = 0, km = 0, t = 0;
    for (var j = 0; j < seg.length; j++) { km += seg[j].km; t += seg[j].dt;
      while (i < j && t - seg[i].dt >= T) { km -= seg[i].km; t -= seg[i].dt; i++; }
      if (t >= T * 0.98) best = Math.max(best, km / t * 3600 / 1.852); }
    return r1(best);
  }
  // alpha 500: a run of at most 500 m (path) that ends within 50 m of where it started – i.e. out, gybe, back
  var alpha = 0, cum = [0]; for (var c = 1; c < p.length; c++) cum.push(cum[c - 1] + hav(p[c - 1], p[c]));
  for (var a = 0; a < p.length; a += 1) {
    for (var b = a + 1; b < p.length && cum[b] - cum[a] <= 0.5; b++) {
      var L = cum[b] - cum[a], dt = (p[b].t - p[a].t) / 1000;
      if (L >= 0.3 && dt > 0 && hav(p[a], p[b]) <= 0.05) alpha = Math.max(alpha, L / dt * 3600 / 1.852);
    }
  }
  // gybes / tacks: heading turns 120°+ within 20 s coming off a run at 10+ kn. Dropped = nearly stopped (under 2.5 kn) for 5+ s around the turn (fell / waterstart / stopped); otherwise made, however slow.
  var hdg = [], kn = [], tt = [];
  for (var k = 2; k < p.length - 2; k++) { var A = p[k - 2], B = p[k + 2], d = (B.t - A.t) / 1000; if (d <= 0 || d > 20) continue;
    var km2 = hav(A, B); tt.push(p[k].t); kn.push(km2 / d * 3600 / 1.852); hdg.push(km2 > 0.004 ? bearing(A, B) : null); }
  var made = 0, dropped = 0, streak = 0, bestStreak = 0, n = 0;
  while (n < tt.length) {
    if (kn[n] >= 10 && hdg[n] != null) {
      var m = n + 1, found = -1;
      while (m < tt.length && tt[m] - tt[n] <= 20000) { if (hdg[m] != null) { var diff = Math.abs(((hdg[m] - hdg[n] + 540) % 360) - 180); if (diff >= 120) { found = m; break; } } m++; }
      if (found > 0) {
        var slow = 0; for (var q = n + 1; q < tt.length && tt[q] - tt[found] <= 15000; q++) if (kn[q] < 2.5) slow += (tt[q] - tt[q - 1]) / 1000;
        if (slow < 5) { made++; streak++; bestStreak = Math.max(bestStreak, streak); } else { dropped++; streak = 0; }
        var nx = found; while (nx < tt.length && tt[nx] - tt[found] < 5000) nx++; n = nx; continue;
      }
    }
    n++;
  }
  var run = 0, longest = 0; for (var g = 0; g < seg.length; g++) { if (seg[g].kn >= 10) { run += seg[g].km; longest = Math.max(longest, run); } else run = 0; }
  var dur = (p[p.length - 1].t - p[0].t) / 1000;
  var nz = function (v) { return v > 0 ? v : null; };
  return { best500: nz(bestDist(0.5)), bestNm: nz(bestDist(1.852)), bestHour: dur >= 3600 ? nz(bestTime(3600)) : null, alpha500: nz(r1(alpha)),
    gybesMade: made, gybesDropped: dropped, gybeStreak: bestStreak, longestRunM: Math.round(longest * 1000) };
}
function matchSpot(points) {
  var step = Math.max(1, Math.floor(points.length / 300));
  function res(s, d) { return { name: WW_SPOTS[s][0], region: WW_SPOTS[s][1], tz: WW_SPOTS[s][4], km: Math.round(d * 10) / 10 }; }
  function closest(s) { var sp = { lat: WW_SPOTS[s][2], lon: WW_SPOTS[s][3] }, m = 1e9; for (var i = 0; i < points.length; i += step) m = Math.min(m, hav(points[i], sp)); return m; }
  // 1) offshore reef spots (e.g. Seal Island): the track went right past it
  for (var s = 0; s < WW_SPOTS.length; s++) { var o = WW_SPOTS[s][5] || {}; if (o.reef) { var dR = closest(s); if (dR <= o.reef) return res(s, dR); } }
  // 2) launch point: nearest launch spot to the first GPS fix
  var b = null, bd = 1e9, p0 = points[0];
  for (s = 0; s < WW_SPOTS.length; s++) { var o2 = WW_SPOTS[s][5] || {}; if (o2.reef || o2.pocket) continue; var d0 = hav(p0, { lat: WW_SPOTS[s][2], lon: WW_SPOTS[s][3] }); if (d0 <= (o2.r || LAUNCH_RADIUS_KM) && d0 < bd) { bd = d0; b = s; } }
  if (b != null) return res(b, bd);
  // 3) fallback: spot the track passes closest to (within SPOT_RADIUS_KM, or the spot's own radius if larger)
  b = null; bd = 1e9;
  for (s = 0; s < WW_SPOTS.length; s++) { var o3 = WW_SPOTS[s][5] || {}; if (o3.reef || o3.pocket) continue; var d = closest(s); if (d <= Math.max(SPOT_RADIUS_KM, o3.r || 0) && d < bd) { bd = d; b = s; } }
  if (b != null) return res(b, bd);
  return { name: 'Other', region: 'Other', tz: null, km: null };
}
function tzOffsetMin(ms, tz, lon) {
  if (tz === 'Australia/Perth') return 480;
  if (tz === 'Australia/Sydney') { // AEDT first Sun Oct 2am → first Sun Apr 3am
    var d = new Date(ms), y = d.getUTCFullYear();
    function firstSun(yr, mo, hourLocalStd) { var x = new Date(Date.UTC(yr, mo, 1)); var add = (7 - x.getUTCDay()) % 7; return Date.UTC(yr, mo, 1 + add, hourLocalStd) - 600 * 60000; }
    var startDst = firstSun(y, 9, 2), endDst = firstSun(y, 3, 2); // 2am AEST both (3am AEDT = 2am AEST)
    return (ms >= startDst || ms < endDst) ? 660 : 600;
  }
  if (tz === 'Indian/Mauritius') return 240;            // UTC+4, no daylight saving
  if (tz === 'Europe/Oslo') {                              // CET / CEST: last Sun Mar 01:00 UTC → last Sun Oct 01:00 UTC
    var yy = new Date(ms).getUTCFullYear();
    function lastSun(yr, mo) { var x = new Date(Date.UTC(yr, mo + 1, 0)); return Date.UTC(yr, mo, x.getUTCDate() - x.getUTCDay(), 1); }
    return (ms >= lastSun(yy, 2) && ms < lastSun(yy, 9)) ? 120 : 60;
  }
  return Math.round((lon || 0) / 15) * 60; // rough for 'Other'
}
function fmtLocal(ms, off) {
  var d = new Date(ms + off * 60000), z = function (n) { return (n < 10 ? '0' : '') + n; };
  return { date: d.getUTCFullYear() + '-' + z(d.getUTCMonth() + 1) + '-' + z(d.getUTCDate()), time: z(d.getUTCHours()) + ':' + z(d.getUTCMinutes()) };
}
function isSailType(type, sportCode) {
  if (sportCode != null) return SAIL_SPORTS_FIT.hasOwnProperty(sportCode);
  return SAIL_TYPE_RE.test(type || '');
}
// Decide what to do with one parsed activity. Returns a session object or {skip: reason}.
// Wave rides: in towards the beach (within 55° of straight-in), then 8–60 s at 8+ kn along the shore (30–150° off straight-in),
// then back out, stopped or straight in within 25 s (heading straight in ends the ride); max 60 s / 450 m. Long reaches and gybes don't count.
// Turns on a wave: direction changes of the ride heading that swing 30°+ the other way (bottom turn, top turn / cutback …)
function rawRide(points, t0, t1) { return points.filter(function (q) { return q.t >= t0 - 1000 && q.t <= t1 + 1000; }); }
function rideTurns(seq) {
  var hs = []; for (var i = 1; i < seq.length; i++) if (hav(seq[i - 1], seq[i]) > 0.003) hs.push(bearing(seq[i - 1], seq[i])); // raw GPS fixes, fix to fix (Kev 30 Dec: count every bottom turn / off-the-top)
  if (hs.length < 3) return 0;
  var u = [hs[0]]; for (var k = 1; k < hs.length; k++) { var d = ((hs[k] - hs[k - 1] + 540) % 360) - 180; u.push(u[k - 1] + d); } // unwrapped heading
  var lo = u[0], hi = u[0], dir = 0, ext = u[0], turns = 0;
  for (var n = 1; n < u.length; n++) {
    if (dir === 0) { lo = Math.min(lo, u[n]); hi = Math.max(hi, u[n]); if (u[n] - lo >= 30) { dir = 1; ext = u[n]; } else if (hi - u[n] >= 30) { dir = -1; ext = u[n]; } }
    else if (dir === 1) { if (u[n] > ext) ext = u[n]; else if (ext - u[n] >= 30) { turns++; dir = -1; ext = u[n]; } }
    else { if (u[n] < ext) ext = u[n]; else if (u[n] - ext >= 30) { turns++; dir = 1; ext = u[n]; } }
  }
  return turns + (dir !== 0 ? 1 : 0); // first 30°+ swing = 1 turn, every swing back the other way = another
}
function waveRides(points, face, side, wo) {
  if (face == null || !points || points.length < 20) return null;
  wo = wo || {}; var W = wo.win || 3, minS = wo.minS || 8, shortS = wo.shortS || 6, shortM = wo.shortM || 40, minTurns = wo.minTurns || 0;
  var shore = (face + 180) % 360, s = [];
  for (var i = W; i < points.length - W; i++) {
    var a = points[i - W], c = points[i + W], dt = (c.t - a.t) / 1000; if (dt <= 0 || dt > 30) continue;
    var sg = (((bearing(a, c) - shore) % 360) + 540) % 360 - 180;
    s.push({ t: points[i].t, lat: points[i].lat, lon: points[i].lon, kn: hav(a, c) / dt * 3600 / 1.852, rel: Math.abs(sg), sg: sg });
  }
  var aLo = wo.alongMin || 30;
  function along(x) { return x.rel >= aLo && x.rel <= 110 && (side == null || (x.sg < 0 ? -1 : 1) === side); }
  function inb(x) { return x.rel < 55 && x.kn >= 6; }
  function outb(x) { return (x.rel > 120 && x.kn >= 4) || x.kn < 4 || x.rel < 20; } // back out, stopped, or turned straight in to the beach
  var rides = [], i2 = 0;
  while (i2 < s.length) {
    if (s[i2].kn >= 8 && along(s[i2])) {
      var j = i2; while (j + 1 < s.length && s[j + 1].kn >= 6 && s[j + 1].rel >= 20 && s[j + 1].rel <= 120 && (s[j + 1].t - s[j].t) < 15000) j++; // a ride ends when you head straight in
      var dur = (s[j].t - s[i2].t) / 1000, k = i2, inbound = false, e = j + 1, exit = false;
      while (k > 0 && s[i2].t - s[k].t < 25000) { if (inb(s[k])) { inbound = true; break; } k--; }
      while (e < s.length && s[e].t - s[j].t < 25000) { if (outb(s[e])) { exit = true; break; } e++; }
      var mm = 0; for (var qq = i2 + 1; qq <= j; qq++) mm += hav(s[qq - 1], s[qq]) * 1000;
      if ((dur >= minS || (dur >= shortS && mm >= shortM)) && dur <= 60 && inbound && exit) { // short (6–7 s) waves count if they cover 40 m+
        var m = 0; for (var q = i2 + 1; q <= j; q++) m += hav(s[q - 1], s[q]) * 1000;
        if (m <= 450) { var top = 0; for (var q2 = i2; q2 <= j; q2++) top = Math.max(top, s[q2].kn);
          var tn = rideTurns(rawRide(points, s[i2].t, s[j].t)); if (tn >= minTurns) rides.push({ t: s[i2].t, lat: s[i2].lat, lon: s[i2].lon, lat2: s[j].lat, lon2: s[j].lon, s: Math.round(dur), m: Math.round(m), kn: Math.round(m / dur * 1.944 * 10) / 10,
            top: Math.round(Math.max(top, m / dur * 1.944) * 10) / 10, turns: tn, path: encodeTrack(s.slice(i2, j + 1), 30) }); }
      }
      i2 = j + 1;
    } else i2++;
  }
  var lS = 0, lM = 0; rides.forEach(function (r) { lS = Math.max(lS, r.s); lM = Math.max(lM, r.m); });
  return { waves: rides.length, longestS: lS, longestM: lM, rides: rides };
}
// Hang Over / Temples / Looney light-wind style (Kev 1 Jan 2027, 24/11/2026 session): sit or slog on the inside, then catch the wave and
// angle NE with it. Raw fix-to-fix: caught from under 7 kn within 12 s, riding 8+ kn heading north of straight-in (the side the waves peel),
// held at 6+ kn, overall direction 5–95° north of straight-in, 4–30 s, 20–200 m, then kick-out / stop / turn back out within 15 s.
// Runs longer than 30 s / 200 m straight in are the ride back to the beach, not waves. Only adds rides the along-shore rule missed.
function angledRides(points, face) {
  var shore = (face + 180) % 360, s = [], rides = [];
  for (var i = 1; i < points.length; i++) { var dt = (points[i].t - points[i - 1].t) / 1000; if (dt <= 0 || dt > 15) { s.push(null); continue; }
    var sg = (((bearing(points[i - 1], points[i]) - shore) % 360) + 540) % 360 - 180;
    s.push({ t: points[i].t, lat: points[i].lat, lon: points[i].lon, kn: hav(points[i - 1], points[i]) / dt * 3600 / 1.852, sg: sg, d: hav(points[i - 1], points[i]) * 1000, dt: dt }); }
  var k = 0;
  while (k < s.length) {
    var x = s[k]; if (!(x && x.kn >= 8 && x.sg <= -5 && x.sg >= -110)) { k++; continue; }
    var slow = false; for (var b = k - 1; b >= 0 && s[b] && x.t - s[b].t <= 12000; b--) if (s[b].kn < 7) { slow = true; break; }
    var j = k; while (j + 1 < s.length && s[j + 1] && s[j + 1].kn >= 6 && s[j + 1].sg >= -120 && s[j + 1].sg <= 25) j++;
    var m = 0, sx = 0, sy = 0, top = 0; for (var q = k; q <= j; q++) { if (q > k) m += s[q].d; sx += Math.cos(s[q].sg * Math.PI / 180) * s[q].d; sy += Math.sin(s[q].sg * Math.PI / 180) * s[q].d; top = Math.max(top, s[q].kn); }
    var dur = (s[j].t - x.t) / 1000 + x.dt, msg = Math.atan2(sy, sx) * 180 / Math.PI, exit = false;
    for (var e = j + 1; e < s.length && s[e] && s[e].t - s[j].t <= 15000; e++) if (s[e].kn < 5 || s[e].sg > 60 || s[e].sg < -130) { exit = true; break; }
    if (slow && exit && dur >= 4 && m >= 20 && dur <= 30 && m <= 200 && msg <= -5 && msg >= -95) {
      var seg = s.slice(k, j + 1);
      rides.push({ t: x.t, lat: x.lat, lon: x.lon, lat2: s[j].lat, lon2: s[j].lon, s: Math.round(dur), m: Math.round(m), kn: Math.round(m / dur * 1.944 * 10) / 10,
        top: Math.round(Math.max(top, m / dur * 1.944) * 10) / 10, turns: rideTurns(rawRide(points, x.t, s[j].t)), path: encodeTrack(seg, 30), angled: true });
    }
    k = j + 1;
  }
  return rides;
}
// Reef breaks well offshore (Green Head outer reef): a wave = a planing run (9+ kn) that is NOT heading back out to sea (within 80° of
// shoreward, so across the wave face either way or in with it), caught from slow (under 7 kn within 12 s before – sitting/slogging on the
// peak), linked turns allowed (bottom turns / off-the-tops swing the heading), overall direction within 45° of shoreward
// (reaches across the reef in an onshore wind don't count), 6–60 s, 40–600 m, ended by a kick-out / stop
// (under 7 kn) or turning back out within 12 s. The final run in to the beach is longer than 60 s, so it doesn't count.
function reefRides(points, face) {
  if (face == null || !points || points.length < 20) return null;
  var shore = (face + 180) % 360, s = [];
  for (var i = 1; i < points.length - 1; i++) {
    var a = points[i - 1], c = points[i + 1], dt = (c.t - a.t) / 1000; if (dt <= 0 || dt > 20) continue;
    var sg = (((bearing(a, c) - shore) % 360) + 540) % 360 - 180;
    s.push({ t: points[i].t, lat: points[i].lat, lon: points[i].lon, kn: hav(a, c) / dt * 3600 / 1.852, rel: Math.abs(sg) });
  }
  function riding(x) { return x.kn >= 9 && x.rel <= 80; }
  function holding(x) { return x.kn >= 6 && x.rel <= 100; } // a slow / steep turn inside a ride
  var rides = [], i2 = 0;
  while (i2 < s.length) {
    if (!riding(s[i2])) { i2++; continue; }
    var j = i2;
    while (j + 1 < s.length && (s[j + 1].t - s[j].t) < 8000 && (riding(s[j + 1]) || (holding(s[j + 1]) && j + 2 < s.length && riding(s[j + 2])))) j++;
    var dtFix = Math.min(3, i2 > 0 ? (s[i2].t - s[i2 - 1].t) / 1000 : 2), dur = (s[j].t - s[i2].t) / 1000 + dtFix, m = 0, top = 0;   // span + one fix interval
    for (var q = i2 + 1; q <= j; q++) m += hav(s[q - 1], s[q]) * 1000;
    m += s[i2].kn * 1.852 / 3.6 * dtFix;                                                   // distance covered getting to the first fix
    for (var q2 = i2; q2 <= j; q2++) top = Math.max(top, s[q2].kn);
    var caught = false, k = i2 - 1; while (k >= 0 && s[i2].t - s[k].t <= 12000) { if (s[k].kn < 7) { caught = true; break; } k--; }
    var out = false, e = j + 1; while (e < s.length && s[e].t - s[j].t <= 12000) { if (s[e].kn < 7 || s[e].rel > 100) { out = true; break; } e++; }
    var vx = 0, vy = 0; for (var q3 = i2 + 1; q3 <= j; q3++) { var dd = hav(s[q3 - 1], s[q3]), bb = bearing(s[q3 - 1], s[q3]) * Math.PI / 180; vx += dd * Math.cos(bb); vy += dd * Math.sin(bb); }
    var mean = (Math.atan2(vy, vx) * 180 / Math.PI + 360) % 360, mrel = Math.abs((((mean - shore) % 360) + 540) % 360 - 180); // overall direction of the ride
    if (caught && out && mrel <= 45 && dur >= 6 && dur <= 60 && m >= 40 && m <= 600) {
      rides.push({ t: s[i2].t, lat: s[i2].lat, lon: s[i2].lon, lat2: s[j].lat, lon2: s[j].lon, s: Math.round(dur), m: Math.round(m), kn: Math.round(m / dur * 1.944 * 10) / 10,
        top: Math.round(Math.max(top, m / dur * 1.944) * 10) / 10, turns: rideTurns(rawRide(points, s[i2].t, s[j].t)), path: encodeTrack(s.slice(i2, j + 1), 30) });
    }
    i2 = j + 1;
  }
  var lS = 0, lM = 0; rides.forEach(function (r) { lS = Math.max(lS, r.s); lM = Math.max(lM, r.m); });
  return { waves: rides.length, longestS: lS, longestM: lM, rides: rides };
}
// SUP / surf (paddle-powered, 1 Jan 2027): a wave = caught from sitting / paddling (under `catchKn` within 10 s before), then riding at
// `rideKn`+ towards the beach or along it (within 110° of shoreward – never heading back out), 4–60 s, 15–400 m, overall direction within
// 100° of shoreward, ended by a stop / pull-out (under catchKn) or turning back out within 10 s. Paddling out (heading out to sea) never counts.
// tuned on Kev's surf tracks 1 Jan 2027 (rides ≈ 5–9 s at 5.5–9 kn, fixes every ~2 s)
var PADDLE = { Surf: { rideKn: 5, holdKn: 3.8, catchKn: 3.5, minS: 3, minM: 12 }, SUP: { rideKn: 5.5, holdKn: 4.3, catchKn: 4, minS: 3, minM: 15 } };
function paddleRides(points, face, sport) {
  if (face == null || !points || points.length < 20) return null;
  var P = PADDLE[sport] || PADDLE.Surf, shore = (face + 180) % 360, s = [];
  for (var i = 1; i < points.length - 1; i++) {
    var a = points[i - 1], c = points[i + 1], dt = (c.t - a.t) / 1000; if (dt <= 0 || dt > 20) continue;
    var sg = (((bearing(a, c) - shore) % 360) + 540) % 360 - 180;
    s.push({ t: points[i].t, lat: points[i].lat, lon: points[i].lon, kn: hav(a, c) / dt * 3600 / 1.852, rel: Math.abs(sg) });
  }
  function riding(x) { return x.kn >= P.rideKn && x.rel <= 110; }
  function holding(x) { return x.kn >= P.holdKn && x.rel <= 120; }
  var rides = [], i2 = 0;
  while (i2 < s.length) {
    if (!riding(s[i2])) { i2++; continue; }
    var j = i2;
    while (j + 1 < s.length && (s[j + 1].t - s[j].t) < 8000 && (riding(s[j + 1]) || holding(s[j + 1]))) j++;
    var dtFix = Math.min(3, i2 > 0 ? (s[i2].t - s[i2 - 1].t) / 1000 : 2), dur = (s[j].t - s[i2].t) / 1000 + dtFix, m = 0, top = 0;   // span + one fix interval
    for (var q = i2 + 1; q <= j; q++) m += hav(s[q - 1], s[q]) * 1000;
    m += s[i2].kn * 1.852 / 3.6 * dtFix;                                                   // distance covered getting to the first fix
    for (var q2 = i2; q2 <= j; q2++) top = Math.max(top, s[q2].kn);
    var caught = false, k = i2 - 1; while (k >= 0 && s[i2].t - s[k].t <= 10000) { if (s[k].kn < P.catchKn) { caught = true; break; } k--; }
    var out = false, e = j + 1; while (e < s.length && s[e].t - s[j].t <= 10000) { if (s[e].kn < P.catchKn || s[e].rel > 120) { out = true; break; } e++; }
    if (e >= s.length) out = true;
    var vx = 0, vy = 0; for (var q3 = i2 + 1; q3 <= j; q3++) { var dd = hav(s[q3 - 1], s[q3]), bb = bearing(s[q3 - 1], s[q3]) * Math.PI / 180; vx += dd * Math.cos(bb); vy += dd * Math.sin(bb); }
    var mean = (Math.atan2(vy, vx) * 180 / Math.PI + 360) % 360, mrel = Math.abs((((mean - shore) % 360) + 540) % 360 - 180);
    if (caught && out && mrel <= 100 && dur >= P.minS && dur <= 60 && m >= P.minM && m <= 400) {
      rides.push({ t: s[i2].t, lat: s[i2].lat, lon: s[i2].lon, lat2: s[j].lat, lon2: s[j].lon, s: Math.round(dur), m: Math.round(m), kn: Math.round(m / dur * 1.944 * 10) / 10,
        top: Math.round(Math.max(top, m / dur * 1.944) * 10) / 10, turns: rideTurns(rawRide(points, s[i2].t, s[j].t)), path: encodeTrack(s.slice(i2, j + 1), 30) });
    }
    i2 = j + 1;
  }
  var lS = 0, lM = 0; rides.forEach(function (r) { lS = Math.max(lS, r.s); lM = Math.max(lM, r.m); });
  return { waves: rides.length, longestS: lS, longestM: lM, rides: rides };
}
// Sport of an activity: the rider's choice wins; else the watch / Strava type or file name (kite, foil, SUP, surf); else windsurf.
function sportOf(trk, chosen) {
  if (['Windsurf', 'Foil', 'Kite', 'SUP', 'Surf', 'ProneFoil'].indexOf(chosen) >= 0) return chosen;   // Foil = wing foil, ProneFoil = tow / prone foil (Kev 2 Jan 2027)
  if (trk.sportCode === 37) return 'SUP';
  if (trk.sportCode === 38) return 'Surf';
  if (trk.sportCode === 44) return 'Kite';
  var t = String(trk.type || '') + ' ' + String(trk.hint || '');
  if (/kite/i.test(t)) return 'Kite';
  var nm = String(trk.hint || '');                                                    // the activity / file name says more than the watch type
  if (/\b(tow|prone|pump|downwind|dw)[ -]?(in|foil)|foil ?(surf|board)|surf ?foil|tow ?in/i.test(t)) return 'ProneFoil';   // tow / prone / pump / surf foil
  if (/foil/i.test(nm) && !/wind ?foil|windsurf/i.test(nm)) return 'Foil';            // wing foil (a windsurf foil stays Windsurf)
  if (/\bwing[ -]?foil|wingfoil/i.test(String(trk.type || ''))) return 'Foil';
  if (/stand ?up ?paddl|standuppaddl|\bSUP\b|paddleboard/i.test(t)) return 'SUP';
  if (/surf/i.test(t) && !/wind|kite/i.test(t)) return 'Surf';
  return 'Windsurf';
}
// Time spent at each spot: every GPS point goes to the nearest spot within ZONE_KM (reef spots: their pass-by radius).
function zones(points) {
  var by = {}, own = new Array(points.length);
  for (var i = 0; i < points.length; i++) {
    var best = -1, bd = 1e9;
    for (var s = 0; s < WW_SPOTS.length; s++) { var o = WW_SPOTS[s][5] || {}, lim = o.reef || o.pocket || Math.max(ZONE_KM, o.r || 0);
      var d = hav(points[i], { lat: WW_SPOTS[s][2], lon: WW_SPOTS[s][3] }); if (d <= lim && d < bd) { bd = d; best = s; } }
    own[i] = best;
    if (i && best >= 0) { var dt = (points[i].t - points[i - 1].t) / 1000; if (dt > 0 && dt <= 120) by[best] = (by[best] || 0) + dt; }
  }
  return { secs: by, own: own };
}
// Google encoded polyline (5 dp) of the track thinned to ~maxPts points – for drawing session maps.
function encodeTrack(points, maxPts) {
  var step = Math.max(1, Math.ceil(points.length / (maxPts || 400))), out = '', pla = 0, plo = 0;
  function enc(v) { v = v < 0 ? ~(v << 1) : (v << 1); var s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); }
  for (var i = 0; i < points.length; i += step) { var la = Math.round(points[i].lat * 1e5), lo = Math.round(points[i].lon * 1e5); out += enc(la - pla) + enc(lo - plo); pla = la; plo = lo; }
  return out;
}
// "lat,lon,lat2,lon2,secs,metres,encodedPath;…" – encoded paths only use characters 63–126, so , and ; stay safe as separators
function ridesText(rides) { return rides ? rides.map(function (r) { return [r.lat.toFixed(5), r.lon.toFixed(5), r.lat2.toFixed(5), r.lon2.toFixed(5), r.s, r.m, r.path || '', r.turns == null ? '' : r.turns, r.no || ''].join(','); }).join(';') : ''; }
function waveSummary(rides) { if (!rides) return null; var lS = 0, lM = 0; rides.forEach(function (r) { lS = Math.max(lS, r.s); lM = Math.max(lM, r.m); }); return { waves: rides.length, longestS: lS, longestM: lM, rides: ridesText(rides) }; }
function zoneOf(pt) { var best = -1, bd = 1e9; for (var s = 0; s < WW_SPOTS.length; s++) { var o = WW_SPOTS[s][5] || {}, lim = o.reef || o.pocket || Math.max(ZONE_KM, o.r || 0);
  var d = hav(pt, { lat: WW_SPOTS[s][2], lon: WW_SPOTS[s][3] }); if (d <= lim && d < bd) { bd = d; best = s; } } return best; }
function sessionFrom(a, spot, trk, w) {
  var off = tzOffsetMin(a.start, spot.tz, a.first.lon), s = fmtLocal(a.start, off), e = fmtLocal(a.end, off);
  return {
    waves: w ? w.waves : null, longestWaveS: w ? w.longestS : null, longestWaveM: w ? w.longestM : null, rideList: w ? w.rides : '', track: encodeTrack(a.points, 400),
    spot: spot.name, region: spot.region, spotKm: spot.km, date: s.date, start: s.time, end: e.time,
    startUtc: new Date(a.start).toISOString(), endUtc: new Date(a.end).toISOString(), mins: a.mins, km: a.km, top: a.top, best10: a.best10,
    planeMins: a.planeMins, avgPlane: a.avgPlane, runs: a.runs, runAxis: a.runAxis, windAxis: a.windAxis,
    best500: a.best500, bestNm: a.bestNm, bestHour: a.bestHour, alpha500: a.alpha500, gybesMade: a.gybesMade, gybesDropped: a.gybesDropped, gybeStreak: a.gybeStreak, longestRunM: a.longestRunM,
    sport: trk.sportName || 'Windsurf', private: a.start < CUTOFF_MS, lat: a.first.lat, lon: a.first.lon
  };
}
// Returns { skip: reason } or { sessions: [ ... ] } – one per spot when a session spends SPLIT_MIN+ minutes at several spots.
function crunch(trk, opts) {
  opts = opts || {};
  var a = analyse(trk); if (!a) return { skip: 'no GPS track' };
  var spot = matchSpot(a.points);
  var typeKnown = !!(trk.type || trk.sportCode != null);
  var sport = sportOf(trk, opts.sport);
  var sail = typeKnown ? isSailType(trk.type, trk.sportCode) : null;
  if (sport === 'SUP' || sport === 'Surf') sail = true;   // rider chose it, or watch / Strava / file name says SUP or surf – paddle speeds won't pass the 12 kn check
  // Many watches record sailing under the wrong profile (e.g. "Run", sport 1). Don't trust that alone:
  if (sail === false && trk.hint && SAIL_HINT_RE.test(trk.hint)) sail = true;                 // file / activity title says windsurf, kite, sail, foil…
  if (sail === false && (trk.sportCode === 0 || trk.sportCode === 1) && a.best10 >= 12) sail = null; // "run"/generic at 12+ kn for 10 s is not running – decide by spot
  if (sail === false) return { skip: 'not a sailing activity (' + trk.type + ')' };
  if (spot.name === 'Other' && sail !== true) return { skip: 'not at a WW spot and not tagged as sailing' };
  if (a.start < CUTOFF_MS && !opts.allowOld) return { skip: 'before 2023' };
  var z = zones(a.points);
  function opt(k) { return WW_SPOTS[k][5] || {}; }
  // waves: found on the whole track using the wave face of the most-visited wave spot, then credited to the take-off zone.
  // Flat-water spots (Thirsty) never get waves; a 'pocket' reef (Kooks) becomes its own part of the session as soon as one wave is caught there.
  var byTime = Object.keys(z.secs).sort(function (x, y) { return z.secs[y] - z.secs[x]; });
  var waveK = byTime.filter(function (k) { return opt(+k).face != null && !opt(+k).flat; })[0];
  var ms = spotByName(spot.name), mso = ms ? (ms[5] || {}) : {};
  var face = waveK != null ? opt(+waveK).face : (mso.flat ? null : mso.face), side = waveK != null ? opt(+waveK).side : mso.side;
  var wo = waveK != null ? opt(+waveK) : mso;
  var all = sport !== 'Windsurf' ? paddleRides(a.points, face, sport) : wo.outer ? reefRides(a.points, face) : waveRides(a.points, face, side, wo.beach), rides = [];
  if (all && sport === 'Windsurf' && wo.angled) {                                           // add angled rides the along-shore rule missed
    angledRides(a.points, face).forEach(function (r) { if (!all.rides.some(function (c) { return Math.abs(c.t - r.t) < 15000; })) all.rides.push(r); });
    all.rides.sort(function (x, y) { return x.t - y.t; }); all.waves = all.rides.length;
  }
  trk.sportName = sport;
  if (sport !== 'Windsurf') a.mins = a.elapsedMins;                                        // surfers sit a lot – show time on the water, not moving time
  if (all) all.rides.forEach(function (r) { r.zone = zoneOf(r); if (r.zone >= 0 ? !opt(r.zone).flat : !mso.flat) rides.push(r); });
  var parts = byTime.filter(function (k) { var caught = rides.some(function (r) { return r.zone === +k; });
    return z.secs[k] >= SPLIT_MIN * 60 || (opt(+k).pocket && caught) || (opt(+k).angled && caught && z.secs[k] >= BREAK_MIN * 60); });
  var off = tzOffsetMin(a.start, (parts.length ? WW_SPOTS[+parts[0]][4] : spot.tz), a.first.lon);
  rides.forEach(function (r, i) { r.no = i + 1; r.breakName = r.zone >= 0 ? WW_SPOTS[r.zone][0] : null; var d = new Date(r.t + off * 60000), zz = function (n) { return (n < 10 ? '0' : '') + n; };
    r.local = fmtLocal(r.t, off).date + 'T' + zz(d.getUTCHours()) + ':' + zz(d.getUTCMinutes()) + ':' + zz(d.getUTCSeconds()); });
  function spotObj(k) { var S = WW_SPOTS[k]; return { name: S[0], region: S[1], tz: S[4], km: 0 }; }
  if (parts.length <= 1) {
    var one = sessionFrom(a, parts.length ? spotObj(+parts[0]) : spot, trk, all ? waveSummary(rides) : null);
    one.group = one.startUtc; one.part = ''; one.rideObjs = rides; return { sessions: [one] };
  }
  var group = new Date(a.start).toISOString(), names = parts.map(function (k) { return WW_SPOTS[k][0]; }), out = [];
  parts.forEach(function (k, n) {
    var pts = a.points.filter(function (p, i) { return z.own[i] === +k; });
    var mine = rides.filter(function (r) { return r.zone === +k; });
    var b = analyse({ points: pts }); if (!b) return;
    var s = sessionFrom(b, spotObj(+k), trk, all ? waveSummary(mine) : null); s.group = group; s.rideObjs = mine;
    s.part = 'Part ' + (n + 1) + ' of ' + parts.length + ' – same session as ' + names.filter(function (x, j) { return j !== n; }).join(', ');
    out.push(s);
  });
  return { sessions: out.length ? out : [sessionFrom(a, spot, trk)] };
}
// ---------- conditions (Open-Meteo hourly → session summary) ----------
function spotByName(n) { for (var i = 0; i < WW_SPOTS.length; i++) if (WW_SPOTS[i][0] === n) return WW_SPOTS[i]; return null; }
function circMean(arr) { var x = 0, y = 0; arr.forEach(function (d) { x += Math.cos(d * Math.PI / 180); y += Math.sin(d * Math.PI / 180); }); return arr.length ? (Math.atan2(y, x) * 180 / Math.PI + 360) % 360 : null; }
function r1(v) { return Math.round(v * 10) / 10; }
// w, m = Open-Meteo JSON (timezone=GMT); startMs/endMs session; opts = spot options. Returns column values + summary text.
function summariseConditions(w, m, startMs, endMs, opts) {
  opts = opts || {};
  function idx(j) { var out = []; if (!j || !j.hourly) return out; var t = j.hourly.time;
    for (var i = 0; i < t.length; i++) { var ms = Date.parse(t[i] + ':00Z'); if (ms + 3600e3 > startMs && ms <= endMs) out.push(i); }
    if (!out.length) { var best = -1, bd = 1e15; for (var k = 0; k < t.length; k++) { var d = Math.abs(Date.parse(t[k] + ':00Z') - startMs); if (d < bd) { bd = d; best = k; } } if (best >= 0) out.push(best); }
    return out; }
  function vals(j, key, ix) { return ix.map(function (i) { return j.hourly[key] ? j.hourly[key][i] : null; }).filter(function (v) { return v !== null && v !== undefined; }); }
  function avg(a) { return a.length ? a.reduce(function (s, v) { return s + v; }, 0) / a.length : null; }
  var o = {}, parts = [], wi = idx(w);
  var ws = vals(w, 'wind_speed_10m', wi), wg = vals(w, 'wind_gusts_10m', wi), wd = vals(w, 'wind_direction_10m', wi), tt = vals(w, 'temperature_2m', wi);
  if (ws.length) { o.windKn = r1(avg(ws)); o.gustKn = wg.length ? r1(Math.max.apply(null, wg)) : null; var d = circMean(wd);
    o.windDir = d == null ? '' : card(d) + ' ' + Math.round(d) + '°'; parts.push((d == null ? '' : card(d) + ' ') + Math.round(o.windKn) + ' kn' + (o.gustKn != null ? ', gust ' + Math.round(o.gustKn) : '')); }
  if (opts.water) { parts.push('flat water'); o.tide = ''; }
  else {
    var mi = idx(m), sh = vals(m, 'swell_wave_height', mi), sd = vals(m, 'swell_wave_direction', mi), sp = vals(m, 'swell_wave_period', mi), wh = vals(m, 'wave_height', mi);
    if (sh.length) { o.swellM = r1(avg(sh)); var s = circMean(sd); o.swellDir = s == null ? '' : card(s) + ' ' + Math.round(s) + '°'; o.swellS = sp.length ? r1(avg(sp)) : null;
      parts.push('swell ' + o.swellM + ' m' + (s == null ? '' : ' ' + card(s)) + (o.swellS ? ' ' + Math.round(o.swellS) + ' s' : '') + (wh.length ? ' (waves ' + r1(avg(wh)) + ' m)' : '')); }
    var sl = mi.map(function (i) { return m.hourly.sea_level_height_msl ? m.hourly.sea_level_height_msl[i] : null; }).filter(function (v) { return v !== null && v !== undefined; });
    if (sl.length) { var off = opts.tide != null ? opts.tide : 0, a = sl[0] + off, b = sl[sl.length - 1] + off, tr = b - a > 0.05 ? 'rising' : (a - b > 0.05 ? 'falling' : 'slack');
      o.tide = r1(a).toFixed(1) + ' → ' + r1(b).toFixed(1) + ' m ' + tr + (opts.tide == null ? ' (vs MSL)' : ''); parts.push('tide ' + o.tide); }
    else { o.tide = 'n/a'; }
  }
  if (tt.length) { o.tempC = r1(avg(tt)); parts.push(Math.round(o.tempC) + '°C'); }
  o.conditions = parts.length ? parts.join(' · ') + ' (model)' : 'n/a';
  return o;
}


// ===== WW Track Cruncher – Apps Script service (Supabase edition, Jan 2027) =====
// Every 5 minutes it looks for uploads marked "Waiting" in Supabase (table track_uploads), downloads each file from the
// private Storage bucket "tracks", crunches every sailing activity (sessions, spot split, waves, speeds, gybes, conditions)
// and writes the results to Supabase: track_sessions, waves, session_logs (GPS rows), upload_results, and the upload's status.
// SETUP (Kev, once): Project Settings → Script properties → SUPABASE_SECRET = the "cruncher" secret key from
// Supabase → Project Settings → API Keys → Secret keys. Then run selfTest, then setupTriggers.

var SB_URL = 'https://xlvhhgsgritqgpokpnjy.supabase.co';
var ADMIN_EMAILS = []; // filled from members (role = admin) on each run
var TIME_BUDGET_MS = 4.5 * 60 * 1000;

// ---------- Supabase REST helpers ----------
function sbKey() {
  var k = PropertiesService.getScriptProperties().getProperty('SUPABASE_SECRET');
  if (!k) throw new Error('Script property SUPABASE_SECRET is not set');
  return k;
}
function sb(method, path, body, prefer) {
  var opt = { method: method, muteHttpExceptions: true, headers: { apikey: sbKey() } };
  if (prefer) opt.headers.Prefer = prefer;
  if (Array.isArray(body) && body.length > 1) {                                  // a bulk insert needs every row to have the same keys (PGRST102)
    body = JSON.parse(JSON.stringify(body)); var keys = {};
    body.forEach(function (o) { Object.keys(o).forEach(function (k) { keys[k] = 1; }); });
    body.forEach(function (o) { Object.keys(keys).forEach(function (k) { if (!(k in o)) o[k] = null; }); });
  }
  if (body !== undefined) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(body); }
  var r = UrlFetchApp.fetch(SB_URL + path, opt), code = r.getResponseCode(), txt = r.getContentText();
  if (code >= 300) throw new Error('Supabase ' + method + ' ' + path.split('?')[0] + ' ' + code + ': ' + txt.slice(0, 200));
  return txt ? JSON.parse(txt) : null;
}
function q(v) { return encodeURIComponent(v); }
function insertRows(table, rows, onConflict) {
  for (var i = 0; i < rows.length; i += 100)
    sb('post', '/rest/v1/' + table + (onConflict ? '?on_conflict=' + onConflict : ''), rows.slice(i, i + 100), 'return=minimal' + (onConflict ? ',resolution=ignore-duplicates' : ''));
}
function storagePath(ref) { return String(ref).replace(/^storage:tracks\//, ''); }
function encPath(p) { return p.split('/').map(encodeURIComponent).join('/'); }
function downloadTrack(ref) {
  var p = storagePath(ref);
  var r = UrlFetchApp.fetch(SB_URL + '/storage/v1/object/tracks/' + encPath(p), { muteHttpExceptions: true, headers: { apikey: sbKey() } });
  if (r.getResponseCode() >= 300) throw new Error('Track file not found (' + r.getResponseCode() + ')');
  var b = r.getBlob(); b.setName(baseName(p).replace(/^[0-9a-f-]{36}_/, '')); return b;
}
function deleteTrack(ref) {
  try { UrlFetchApp.fetch(SB_URL + '/storage/v1/object/tracks', { method: 'delete', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: sbKey() }, payload: JSON.stringify({ prefixes: [storagePath(ref)] }) }); } catch (x) {}
}

// ---------- queue ----------
function pollUploads() { checkUploads(); }
function checkUploads() {
  var lock = LockService.getScriptLock(); if (!lock.tryLock(5000)) return;
  var t0 = Date.now();
  try {
    ADMIN_EMAILS = (sb('get', '/rest/v1/members?select=email&role=eq.admin') || []).map(function (m) { return String(m.email).toLowerCase(); });
    var ups = sb('get', '/rest/v1/track_uploads?select=*&status=ilike.' + q('waiting*') + '&order=uploaded_at.asc&limit=20');
    for (var i = 0; i < ups.length && Date.now() - t0 < TIME_BUDGET_MS; i++) {
      var u = ups[i];
      if (!/^storage:/.test(u.track_file || '')) { setUpload({ id: u.upload_id, rider: u.member_email }, 'Failed', 'File is not in WindWarrior storage'); continue; }
      var uploader = String(u.uploaded_by || u.member_email || '').toLowerCase(), behalf = String(u.on_behalf_of || '').toLowerCase().trim();
      var rider = (behalf && ADMIN_EMAILS.indexOf(uploader) >= 0) ? behalf : String(u.member_email || uploader).toLowerCase();
      var job = { id: u.upload_id, ref: u.track_file, rider: rider, riderName: u.rider_name || '', uploader: uploader, sport: u.sport || null, added: 0, skipped: {}, spots: {} };
      var logs = sb('get', '/rest/v1/session_logs?select=id,top_speed_kn,distance_km,location,sport&track_file=eq.' + q(u.track_file));
      if (logs && logs.length) { job.log = logs[0]; if (!job.sport) job.sport = logs[0].sport || null; }
      setUpload(job, 'Processing', 'Crunching…');
      processJob(job, t0);
    }
    var today = Utilities.formatDate(new Date(), 'Australia/Perth', 'yyyy-MM-dd'), props = PropertiesService.getScriptProperties();
    if (props.getProperty('BACKFILL_DAY') !== today && Date.now() - t0 < TIME_BUDGET_MS) {
      try { backfillConditions(40, t0); props.setProperty('BACKFILL_DAY', today); } catch (x) {}
    }
  } finally { lock.releaseLock(); }
}

function processJob(job, t0) {
  try {
    var blob = downloadTrack(job.ref), files = expand(blob, blob.getName()), types = stravaTypes(files);
    var admin = ADMIN_EMAILS.indexOf(job.uploader) >= 0, ownOld = admin && job.uploader === job.rider;
    var rows = [], waveRows = [], logRows = [];
    for (var i = 0; i < files.length; i++) {
      if (Date.now() - t0 > TIME_BUDGET_MS * 1.25) { job.skipped['not finished in time (upload again in smaller parts)'] = files.length - i; break; }
      var f = files[i], trk = null;
      try {
        var nm = f.name.replace(/\.gz$/i, '');
        trk = /\.fit$/i.test(nm) ? parseFIT(f.blob.getBytes()) : (/\.(gpx|tcx)$/i.test(nm) ? parseAny(nm, f.blob.getDataAsString()) : null);
      } catch (x) { trk = null; }
      if (!trk) continue;
      var st = types[baseName(f.name)]; if (st) { trk.type = st; trk.sportCode = null; }
      trk.hint = baseName(f.name) + ' ' + (trk.name || '') + (files.length === 1 ? ' ' + blob.getName() : '');
      var res = crunch(trk, { allowOld: ownOld, sport: job.sport });
      if (res.skip) { job.skipped[res.skip] = (job.skipped[res.skip] || 0) + 1; continue; }
      for (var p = 0; p < res.sessions.length; p++) {
        var s = res.sessions[p];
        if (job.log && !job.first) job.first = { spot: s.spot, top: s.top, km: s.km };
        if (seen(job, s.startUtc)) { job.skipped['already uploaded'] = (job.skipped['already uploaded'] || 0) + 1; continue; }
        s.rider = job.rider; s.riderName = job.riderName; s.source = baseName(f.name); s.uploadId = job.id;
        s.key = job.rider + '|' + s.date + '|' + s.spot;
        try { var cd = fetchConditions(s); Object.keys(cd).forEach(function (k) { s[k] = cd[k]; }); } catch (x) {}
        s.start = s.date + 'T' + s.start + ':00'; s.end = s.date + 'T' + s.end + ':00';
        (s.rideObjs || []).forEach(function (r) { waveRows.push({ wave_key: job.rider + '|' + new Date(r.t).toISOString(), member_email: job.rider, rider_name: job.riderName,
          session_group: s.group, session_key: s.key, spot: s.spot, sport: s.sport || 'Windsurf', 'break': r.breakName || s.spot, wave_date: s.date, wave_no: r.no, start_local: r.local, secs: r.s, metres: r.m,
          avg_kn: r.kn, top_kn: r.top, turns: r.turns, lat: r.lat, lon: r.lon, lat2: r.lat2, lon2: r.lon2, path_polyline: r.path }); });
        rows.push(sessionRow(s)); job.added++; job.spots[s.spot] = (job.spots[s.spot] || 0) + 1;
        if (p === 0 && !job.log && !s.private && s.spot !== 'Other') logRows.push({ rider: job.rider, riderName: job.riderName, spot: s.spot, start: s.startUtc, end: s.end.slice(11, 16), sport: s.sport || 'Windsurf',
          spots: res.sessions.map(function (x) { return x.spot; }) });
      }
      if (rows.length >= 50) { insertRows('track_sessions', rows, 'session_key,start_utc'); rows.length = 0; }
      if (waveRows.length >= 100) { insertRows('waves', waveRows, 'wave_key'); waveRows.length = 0; }
    }
    insertRows('track_sessions', rows, 'session_key,start_utc'); insertRows('waves', waveRows, 'wave_key'); flushLogs(logRows);
    if (job.log) fillLog(job);
    setUpload(job, 'Done', summary(job));
    if (files.length > 1) deleteTrack(job.ref); // archive zips are not kept once crunched
  } catch (err) { setUpload(job, 'Failed', String(err.message || err).slice(0, 300)); }
}

// cruncher session → track_sessions row
function sessionRow(s) {
  var m = { rider: 'member_email', riderName: 'rider_name', spot: 'spot', region: 'region', date: 'session_date', start: 'start_local', end: 'end_local',
    startUtc: 'start_utc', mins: 'minutes', km: 'distance_km', top: 'top_speed_kn', best10: 'best_10s_kn', planeMins: 'planing_minutes', avgPlane: 'avg_planing_kn',
    runs: 'runs', runAxis: 'run_axis', windAxis: 'wind_axis', sport: 'sport', private: 'private', source: 'source_file', uploadId: 'upload_id', key: 'session_key',
    conditions: 'conditions', tide: 'tide', windDir: 'wind_dir', swellDir: 'swell_dir', windKn: 'wind_kn', gustKn: 'gust_kn', swellM: 'swell_m', swellS: 'swell_s', tempC: 'temp_c',
    group: 'session_group', part: 'part', waves: 'waves', longestWaveS: 'longest_wave_s', longestWaveM: 'longest_wave_m', track: 'track_polyline', rideList: 'wave_rides',
    best500: 'best_500m_kn', bestNm: 'best_nm_kn', bestHour: 'best_hour_kn', alpha500: 'alpha_500_kn', gybesMade: 'gybes_made', gybesDropped: 'gybes_dropped',
    gybeStreak: 'gybe_streak', longestRunM: 'longest_run_m' };
  var ints = { runs: 1, waves: 1, gybesMade: 1, gybesDropped: 1, gybeStreak: 1 }, row = {};
  Object.keys(m).forEach(function (k) {
    var v = s[k]; if (v === undefined || v === null || v === '') return;
    if (k === 'private') v = !!v; else if (ints[k]) v = Math.round(Number(v));
    row[m[k]] = v;
  });
  return row;
}

// Session logged with "Log a session here" and a track attached: fill only the blanks the rider left (never overwrite).
function fillLog(job) {
  if (!job.first) return;
  var L = job.log, v = {};
  if (L.top_speed_kn == null && job.first.top) v.top_speed_kn = job.first.top;
  if (L.distance_km == null && job.first.km) v.distance_km = job.first.km;
  if (!L.location && job.first.spot !== 'Other') v.location = job.first.spot;
  if (Object.keys(v).length) sb('patch', '/rest/v1/session_logs?id=eq.' + L.id, v, 'return=minimal');
}
// GPS sessions nobody has logged by hand get a session_logs row (source GPS) so they show on the Sessions tab.
// Skipped when the rider already has a log at that spot within 14 h of the start (hand log wins; no duplicates).
function flushLogs(rows) {
  if (!rows.length) return;
  var out = [];
  rows.forEach(function (g) {
    var t = Date.parse(g.start), sp = g.spots || [g.spot];
    var from = new Date(t - 14 * 3600e3).toISOString(), to = new Date(t + 14 * 3600e3).toISOString();
    var have = sb('get', '/rest/v1/session_logs?select=location&member_email=eq.' + q(g.rider) + '&started_at=gte.' + q(from) + '&started_at=lte.' + q(to)) || [];
    if (have.some(function (h) { return sp.indexOf(h.location) >= 0; }) || out.some(function (o) { return o.member_email === g.rider && sp.indexOf(o.location) >= 0 && Math.abs(Date.parse(o.started_at) - t) < 14 * 3600e3; })) return;
    out.push({ member_email: g.rider, rider_name: g.riderName || '', location: g.spot, started_at: new Date(t).toISOString(), session_end: g.end, source: 'GPS', sport: g.sport || 'Windsurf' });
  });
  insertRows('session_logs', out);
}
function setUpload(job, status, result) {
  try {
    sb('post', '/rest/v1/upload_results', [{ upload_id: job.id, member_email: job.rider, status: status, result: result, updated_at: new Date().toISOString() }], 'return=minimal');
    sb('patch', '/rest/v1/track_uploads?upload_id=eq.' + q(job.id), { status: status + ' – ' + result }, 'return=minimal');
  } catch (x) { Logger.log('status update failed: ' + x); }
}
function summary(job) {
  var sp = Object.keys(job.spots).map(function (k) { return job.spots[k] > 1 ? k + ' ×' + job.spots[k] : k; }).join(', ');
  var sk = Object.keys(job.skipped).map(function (k) { return job.skipped[k] + ' ' + k; }).join('; ');
  return job.added + ' session' + (job.added === 1 ? '' : 's') + ' added' + (sp ? ': ' + sp : '') + (sk ? '. Skipped: ' + sk : '') + '.';
}
// Same rider, same start minute = already in the database
function seen(job, startUtc) {
  var rider = job.rider, id = String(startUtc).slice(0, 16); job.seen = job.seen || {};
  if (job.seen[id]) return true; job.seen[id] = 1;
  var t = Date.parse(startUtc), a = new Date(t - 60e3).toISOString(), b = new Date(t + 60e3).toISOString();
  var r = sb('get', '/rest/v1/track_sessions?select=id&member_email=eq.' + q(rider) + '&start_utc=gte.' + q(a) + '&start_utc=lte.' + q(b) + '&limit=1');
  return !!(r && r.length);
}

// ---------- files: unzip (nested), gunzip ----------
function expand(blob, name) {
  name = name || blob.getName() || '';
  var bytes = blob.getBytes(), outArr = [];
  var isZip = bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4B;
  var isGz = bytes.length > 2 && (bytes[0] & 255) === 0x1f && (bytes[1] & 255) === 0x8b;
  if (isZip) {
    blob.setContentType('application/zip');
    Utilities.unzip(blob).forEach(function (b) { outArr = outArr.concat(expand(b, b.getName())); });
  } else if (isGz) {
    var g = Utilities.ungzip(blob.setContentType('application/x-gzip')); g.setName(name.replace(/\.gz$/i, ''));
    outArr.push({ name: name.replace(/\.gz$/i, ''), blob: g });
  } else outArr.push({ name: name, blob: blob });
  return outArr;
}
function baseName(n) { return String(n).split('/').pop(); }
function stravaTypes(files) { // Strava archive: activities.csv → filename → Activity Type
  var map = {}, csv = files.filter(function (f) { return /activities\.csv$/i.test(f.name); })[0];
  if (!csv) return map;
  var rows = Utilities.parseCsv(csv.blob.getDataAsString()), h = rows[0] || [];
  var iT = h.indexOf('Activity Type'), iF = h.indexOf('Filename');
  if (iT < 0 || iF < 0) return map;
  for (var r = 1; r < rows.length; r++) if (rows[r][iF]) map[baseName(rows[r][iF]).replace(/\.gz$/i, '')] = rows[r][iT];
  return map;
}

// ---------- conditions (Open-Meteo historical forecast + marine) ----------
function fetchConditions(s) {
  var S = spotByName(s.spot), o = S ? (S[5] || {}) : {}, lat = S ? S[2] : s.lat, lon = S ? S[3] : s.lon;
  if (lat == null || lon == null || !s.startUtc) return {};
  var st = Date.parse(s.startUtc), en = s.endUtc ? Date.parse(s.endUtc) : st + 3600e3;
  var d1 = new Date(st).toISOString().slice(0, 10), d2 = new Date(en).toISOString().slice(0, 10);
  var base = '?latitude=' + lat + '&longitude=' + lon + '&start_date=' + d1 + '&end_date=' + d2 + '&timezone=GMT';
  var w = getJson('https://historical-forecast-api.open-meteo.com/v1/forecast' + base +
    '&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m,temperature_2m&wind_speed_unit=kn&cell_selection=' + (o.water ? 'nearest' : (S ? 'sea' : 'nearest')));
  var m = o.water ? null : getJson('https://marine-api.open-meteo.com/v1/marine' + base +
    '&hourly=wave_height,swell_wave_height,swell_wave_direction,swell_wave_period,sea_level_height_msl&cell_selection=sea');
  var out = summariseConditions(w, m, st, en, o);
  if (out.windKn == null) out.conditions = '';
  return out;
}
function getJson(url) {
  var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (r.getResponseCode() >= 300) return null;
  try { return JSON.parse(r.getContentText()); } catch (x) { return null; }
}
// Sessions with no conditions yet – a few filled each day.
function backfillConditions(maxRows, t0) {
  var rows = sb('get', '/rest/v1/track_sessions?select=id,spot,start_utc,start_local,end_local&conditions=is.null&start_utc=not.is.null&limit=' + maxRows) || [], n = 0;
  var cols = { conditions: 'conditions', tide: 'tide', windDir: 'wind_dir', swellDir: 'swell_dir', windKn: 'wind_kn', gustKn: 'gust_kn', swellM: 'swell_m', swellS: 'swell_s', tempC: 'temp_c' };
  rows.forEach(function (r) {
    if (t0 && Date.now() - t0 > TIME_BUDGET_MS) return;
    var st = Date.parse(r.start_utc), a = Date.parse(r.start_local), b = Date.parse(r.end_local);
    var dur = (isFinite(a) && isFinite(b)) ? (b - a + (b < a ? 864e5 : 0)) : 3600e3;
    var cd; try { cd = fetchConditions({ spot: r.spot, startUtc: new Date(st).toISOString(), endUtc: new Date(st + dur).toISOString() }); } catch (x) { return; }
    if (!cd.conditions) return;
    var v = {}; Object.keys(cols).forEach(function (k) { if (cd[k] !== null && cd[k] !== undefined) v[cols[k]] = cd[k]; });
    sb('patch', '/rest/v1/track_sessions?id=eq.' + r.id, v, 'return=minimal'); n++;
  });
  return n;
}

// ---------- setup ----------
// Run once: removes old Glide-era timers and starts the 5-minute check of the Supabase upload queue.
function setupTriggers() {
  var n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) { if (['pollUploads', 'wake', 'runQueue'].indexOf(t.getHandlerFunction()) >= 0) { ScriptApp.deleteTrigger(t); n++; } });
  ScriptApp.newTrigger('pollUploads').timeBased().everyMinutes(5).create();
  Logger.log(n + ' old timer(s) removed. The cruncher now checks Supabase for new uploads every 5 minutes.');
}
// Run once from the editor to check the setup. Reads only – changes nothing.
function selfTest() {
  var ok = !!PropertiesService.getScriptProperties().getProperty('SUPABASE_SECRET');
  Logger.log('SUPABASE_SECRET set: ' + ok);
  if (!ok) return;
  var spots = sb('get', '/rest/v1/spots?select=name'), waiting = sb('get', '/rest/v1/track_uploads?select=upload_id&status=ilike.' + q('waiting*'));
  var b = UrlFetchApp.fetch(SB_URL + '/storage/v1/bucket/tracks', { muteHttpExceptions: true, headers: { apikey: sbKey() } });
  Logger.log('Connected to Supabase. Spots: ' + spots.length + ' · uploads waiting: ' + waiting.length + ' · track storage: ' + (b.getResponseCode() === 200 ? 'OK' : 'error ' + b.getResponseCode()));
  Logger.log('Cruncher spots: ' + WW_SPOTS.length + ' · cut-off ' + new Date(CUTOFF_MS).toISOString());
}
