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
