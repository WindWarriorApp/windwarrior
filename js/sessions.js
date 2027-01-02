// Sessions: list (Mine / Everyone), session page with GPS map, waves and stats
(function () {
const { esc, r, f1 } = WW;

// Satellite map backdrops (bounds N,S,W,E from the Glide Spot Maps table)
WW.mapFor = function (spot, maps) {
  const m = maps.find(x => x.spot === spot); if (!m || !m.bounds) return null;
  const [n, s, w, e] = m.bounds.split(',').map(Number);
  return { n, s, w, e, img: 'assets/maps/' + WW.slug(spot) + '.jpg' };
};

// Draw route + waves. Zooms to the waves (1.6× their spread, at least ~450 m).
WW.sessionMap = function (ts, waves, map, focus) {
  const tracks = WW.decode(ts && ts.track_polyline);
  const rides = waves.map(w => ({ w, pts: WW.decode(w.path_polyline)[0] || [] })).filter(x => x.pts.length > 1);
  const all = (focus ? rides.filter(x => x.w.wave_key === focus.wave_key) : rides).flatMap(x => x.pts);
  const base = all.length ? all : tracks.flat();
  if (!base.length) return '';
  let n = Math.max(...base.map(p => p[0])), s = Math.min(...base.map(p => p[0])), e = Math.max(...base.map(p => p[1])), w = Math.min(...base.map(p => p[1]));
  const lat0 = (n + s) / 2, kx = Math.cos(lat0 * Math.PI / 180) * 111320, ky = 110540;
  const minM = focus ? 260 : 450;
  let cw = Math.max((e - w) * kx * 1.6, minM), ch = Math.max((n - s) * ky * 1.6, minM * 0.7);
  if (cw / ch < 1.3) cw = ch * 1.3; else ch = cw / 1.3;
  const cx = (e + w) / 2, cy = (n + s) / 2;
  w = cx - cw / 2 / kx; e = cx + cw / 2 / kx; n = cy + ch / 2 / ky; s = cy - ch / 2 / ky;
  const VW = 600, VH = Math.round(600 / 1.3);
  const X = lon => ((lon - w) / (e - w) * VW).toFixed(1), Y = lat => ((n - lat) / (n - s) * VH).toFixed(1);
  let svg = '<svg class="chart" viewBox="0 0 ' + VW + ' ' + VH + '" role="img" aria-label="Session map with wave rides">';
  svg += '<rect width="' + VW + '" height="' + VH + '" fill="#24384a"/>';
  if (map) svg += '<image href="' + map.img + '" x="' + X(map.w) + '" y="' + Y(map.n) + '" width="' + (X(map.e) - X(map.w)).toFixed(1) + '" height="' + (Y(map.s) - Y(map.n)).toFixed(1) + '" preserveAspectRatio="none"/>';
  tracks.forEach(t => { svg += '<polyline points="' + t.map(p => X(p[1]) + ',' + Y(p[0])).join(' ') + '" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="3" stroke-linejoin="round"/>'; });
  rides.forEach(({ w: wv, pts }) => {
    const c = WW.WAVE_COLOURS[(wv.wave_no - 1) % 10], dim = focus && focus.wave_key !== wv.wave_key;
    svg += '<polyline points="' + pts.map(p => X(p[1]) + ',' + Y(p[0])).join(' ') + '" fill="none" stroke="' + c + '" stroke-width="' + (dim ? 2 : 5) + '" stroke-opacity="' + (dim ? .35 : 1) + '" stroke-linecap="round" stroke-linejoin="round"/>';
    if (!dim) {
      const a = pts[0], b = pts[pts.length - 1], p2 = pts[pts.length - 2];
      const ang = Math.atan2(Y(b[0]) - Y(p2[0]), X(b[1]) - X(p2[1])) * 180 / Math.PI;
      svg += '<g transform="translate(' + X(b[1]) + ',' + Y(b[0]) + ') rotate(' + ang.toFixed(0) + ')"><path d="M0 0 L-12 -6 L-12 6 Z" fill="' + c + '"/></g>';
      svg += '<circle cx="' + X(a[1]) + '" cy="' + Y(a[0]) + '" r="10" fill="' + c + '" stroke="#fff" stroke-width="2"/><text x="' + X(a[1]) + '" y="' + (+Y(a[0]) + 4) + '" font-size="11" font-weight="700" fill="#fff" text-anchor="middle">' + wv.wave_no + '</text>';
    }
  });
  // 50 m / 100 m scale bar
  const sc = focus ? 50 : 100, px = sc * kx / kx / ((e - w) * kx) * VW;
  svg += '<rect x="14" y="' + (VH - 30) + '" width="' + (px + 50) + '" height="20" rx="4" fill="rgba(0,0,0,.55)"/><line x1="20" x2="' + (20 + px) + '" y1="' + (VH - 20) + '" y2="' + (VH - 20) + '" stroke="#fff" stroke-width="3"/><text x="' + (26 + px) + '" y="' + (VH - 16) + '" font-size="11" fill="#fff">' + sc + ' m</text>';
  return svg + '</svg>';
};

WW.viewSessions = async function (app, el) {
  const me = app.user.email.toLowerCase();
  const view = app.pref('sessView', 'mine'), spot = app.pref('sessSpot', ''), sport = app.pref('sessSport', '');
  let q = app.sb.from('session_logs').select('id,member_email,rider_name,location,started_at,rating,source,sail_size,wind_obs,wave_obs,photos,sport').order('started_at', { ascending: false }).limit(300);
  if (view === 'mine') q = q.eq('member_email', me);
  if (spot) q = q.eq('location', spot);
  if (sport) q = q.eq('sport', sport);
  const { data, error } = await q;
  if (error) { el.innerHTML = '<p class="msg err">' + esc(error.message) + '</p>'; return; }
  const thumbs = await WW.photoUrls(app, data.filter(x => x.photos && x.photos.length).map(x => x.photos[0]));
  const spots = [...new Set(app.spots.map(s => s.name))];
  let h = '<p style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px"><a class="btn" href="#upload">Upload GPS tracks</a><a class="btn alt" href="#today">Log a session (pick a spot)</a></p><div class="chips" role="group" aria-label="Show">' + [['mine', 'Mine'], ['all', 'Everyone']].map(([k, t]) =>
    '<button class="chip' + (view === k ? ' on' : '') + '" data-pref="sessView" data-val="' + k + '">' + t + '</button>').join('') + '</div>';
  h += '<div class="chips" role="group" aria-label="Sport">' + [['', 'All sports'], ['Windsurf', 'Windsurf'], ['Foil', 'Foil'], ['Kite', 'Kite'], ['SUP', 'SUP'], ['Surf', 'Surf'], ['ProneFoil', 'Prone foil']].map(([k, t]) =>
    '<button class="chip' + (sport === k ? ' on' : '') + '" data-pref="sessSport" data-val="' + k + '">' + t + '</button>').join('') + '</div>';
  h += '<label for="spotSel" class="small">Spot</label><select id="spotSel" style="margin:4px 0 14px"><option value="">All spots</option>' +
    spots.map(s => '<option' + (s === spot ? ' selected' : '') + ' value="' + esc(s) + '">' + esc(WW.spotFull(s)) + '</option>').join('') + '</select>';
  h += '<div class="list">' + (data.length ? data.map(x => {
    const sp = app.spots.find(s => s.name === x.location), tz = sp ? sp.tz : 'Australia/Perth';
    const th = x.photos && x.photos.length && thumbs[x.photos[0]];
    return '<a class="item" href="#session-' + x.id + '">' + (th ? '<img src="' + esc(th) + '" alt="" style="width:52px;height:52px;object-fit:cover;border-radius:10px;flex:none">' : '') + '<div class="main"><div class="t">' + esc(WW.spotFull(x.location || 'Other')) + ' ' + (x.rating ? '<span class="muted">' + WW.hands(x.rating) + '</span>' : '') + '</div>' +
      '<div class="d">' + esc(x.rider_name || '') + ' · ' + (x.started_at ? WW.dmy(x.started_at, tz) : '') + (x.sail_size ? ' · ' + esc(x.sail_size) : '') + '</div></div>' +
      (x.sport && x.sport !== 'Windsurf' ? '<span class="badge">' + esc(x.sport) + '</span>' : '') + (x.source === 'GPS' ? '<span class="badge">GPS</span>' : '') + '</a>';
  }).join('') : '<p class="empty">No sessions yet.</p>') + '</div>';
  el.innerHTML = h;
  el.querySelector('#spotSel').onchange = e => { app.setPref('sessSpot', e.target.value); app.render(); };
};

async function loadGps(app, log) {
  const sp = app.spots.find(s => s.name === log.location), tz = sp ? sp.tz : 'Australia/Perth';
  const day = WW.isoDay(log.started_at, tz);
  const { data: ts } = await app.sb.from('track_sessions').select('*').eq('member_email', log.member_email).eq('session_date', day).eq('spot', log.location).order('start_utc').limit(1);
  const t = ts && ts[0]; if (!t) return { t: null, waves: [] };
  const { data: waves } = await app.sb.from('waves').select('*').eq('session_group', t.session_group).eq('member_email', log.member_email).order('wave_no');
  return { t, waves: waves || [] };
}

WW.viewSession = async function (app, el, id) {
  const { data: log, error } = await app.sb.from('session_logs').select('*').eq('id', id).single();
  if (error || !log) { el.innerHTML = '<p class="msg err">Session not found.</p>'; return; }
  const sp = app.spots.find(s => s.name === log.location) || {}, tz = sp.tz || 'Australia/Perth';
  const { t, waves } = await loadGps(app, log);
  app.cache.lastWaves = { log, t, waves };
  let h = '<p><a href="#sessions">‹ Sessions</a></p><div class="card"><h2 style="font-size:24px">' + esc(WW.spotFull(log.location || 'Other')) + '</h2>';
  h += '<div class="muted">' + esc(log.rider_name || '') + ' · ' + WW.dmy(log.started_at, tz) + ' · ' + WW.localParts(log.started_at, tz).H + ':' + WW.localParts(log.started_at, tz).M + (log.session_end ? '–' + esc(log.session_end) : '') + '</div>';
  if (log.rating) h += '<div class="rating" style="margin-top:4px">' + WW.hands(log.rating) + '</div>';
  if (t && t.conditions) h += '<p class="small muted" style="margin:10px 0 0">' + esc(t.conditions) + '</p>';
  else if (log.snapshot && log.snapshot.s) h += '<p class="small muted" style="margin:10px 0 0">Forecast: ' + esc(log.snapshot.s) + '</p>';
  if (t) {
    const map = WW.mapFor(t.spot, app.maps);
    h += '<div class="map-wrap" style="margin-top:12px">' + WW.sessionMap(t, waves, map) + '</div>';
    if (waves.length) h += '<div class="legend">' + waves.map(w => '<span><i style="background:' + WW.WAVE_COLOURS[(w.wave_no - 1) % 10] + '"></i>#' + w.wave_no + ' ' + r(w.secs) + ' s · ' + r(w.metres) + ' m · ' + (w.turns || 0) + ' turns</span>').join('') + '</div>';
    h += '<div class="nums">' + [[t.waves || 0, 'Waves'], [f1(t.distance_km) + ' km', 'Distance'], [Math.floor((t.minutes || 0) / 60) + 'h ' + String(Math.round((t.minutes || 0) % 60)).padStart(2, '0'), 'On the water'], [f1(t.top_speed_kn) + ' kn', 'Top speed'], [f1(t.best_10s_kn) + ' kn', 'Best 10 s']]
      .map(([v, l]) => '<div class="num"><b>' + v + '</b><span>' + l + '</span></div>').join('') + '</div>';
    if (t.part) h += '<p class="small muted">' + esc(t.part) + '</p>';
  }
  h += '<div>' + [['Wind (obs)', log.wind_obs ? log.wind_obs + ' kn' : ''], ['Waves (obs)', log.wave_obs ? log.wave_obs + ' m' : ''], ['Sail', log.sail_size], ['Board', [log.board_size, log.board_type].filter(Boolean).join(' · ')], ['Top speed (logged)', log.top_speed_kn ? log.top_speed_kn + ' kn' : ''], ['Distance (logged)', log.distance_km ? log.distance_km + ' km' : '']]
    .filter(x => x[1]).map(([a, b]) => '<div class="row"><span>' + a + '</span><span>' + esc(b) + '</span></div>').join('') + '</div>';
  if (log.comments) h += '<p style="white-space:pre-line">' + esc(log.comments) + '</p>';
  const mine = (log.member_email || '').toLowerCase() === app.user.email.toLowerCase(), pics = log.photos || [];
  if (pics.length || mine) {
    const urls = await WW.photoUrls(app, pics);
    h += '<div class="pics">' + pics.map(p => '<figure><a href="' + esc(urls[p] || '#') + '" target="_blank" rel="noopener"><img src="' + esc(urls[p] || '') + '" alt="Session photo by ' + esc(log.rider_name || '') + '"></a>' + (mine ? '<button class="btn alt small-btn" data-delpic="' + esc(p) + '">Remove</button>' : '') + '</figure>').join('') + '</div>';
    if (mine && pics.length < 3) h += '<label for="addPics" class="small">Add photos (up to ' + (3 - pics.length) + ' more)</label><input id="addPics" type="file" accept="image/*" multiple><div id="picMsg"></div>';
  }
  const admin = WW.isAdmin(app);
  if (mine || admin) h += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><a class="btn alt" href="#edit-' + log.id + '">Edit session</a><button class="btn alt" id="delSess" type="button">Delete session</button></div><div id="delBox"></div>';
  h += '</div>';
  if (waves.length) h += '<h3 class="day-head">WAVES</h3><div class="list">' + waves.map(w => '<a class="item" href="#wave-' + encodeURIComponent(w.wave_key) + '"><span class="place"><span class="m" style="background:' + WW.WAVE_COLOURS[(w.wave_no - 1) % 10] + ';color:#fff">' + w.wave_no + '</span></span><div class="main"><div class="t">#' + w.wave_no + ' · ' + esc(WW.spotFull(w.break || w.spot)) + '</div><div class="d">' + r(w.secs) + ' s · ' + r(w.metres) + ' m · ' + f1(w.avg_kn) + ' kn avg · ' + (w.turns || 0) + ' turns</div></div></a>').join('') + '</div>';
  if (t && t.spot === 'Thirsty Point' && (t.best_500m_kn || t.gybes_made)) {
    h += '<div class="card"><h3>Speed &amp; gybes</h3><div class="nums">' + [[f1(t.best_500m_kn), 'Best 500 m (kn)'], [f1(t.best_nm_kn), 'Nautical mile (kn)'], [f1(t.best_hour_kn), 'Best hour (kn)'], [f1(t.alpha_500_kn), 'Alpha 500 (kn)'], [t.gybes_made || 0, 'Gybes made'], [t.gybes_dropped || 0, 'Gybes dropped'], [t.gybe_streak || 0, 'Clean-gybe streak'], [r(t.longest_run_m) + ' m', 'Longest run']]
      .map(([v, l]) => '<div class="num"><b>' + v + '</b><span>' + l + '</span></div>').join('') + '</div></div>';
  }
  el.innerHTML = h;
  const del = el.querySelector('#delSess');
  if (del) del.onclick = () => {
    const box = el.querySelector('#delBox'); del.hidden = true;
    box.innerHTML = '<div class="privbox" style="margin-top:10px"><b>Delete this session?</b><p class="small" style="margin:4px 0 8px">This can\u2019t be undone' + (pics.length ? ' – its photos are deleted too' : '') + '.</p>' +
      (t ? '<label style="display:flex;gap:8px;align-items:center;margin:0 0 10px"><input type="checkbox" id="delTrack" checked style="width:auto;min-height:0"> Also delete the GPS track' + (waves.length ? ' and its ' + waves.length + ' wave' + (waves.length === 1 ? '' : 's') + ' (they leave the Kings boards)' : '') + '</label>' : '') +
      '<div id="delMsg"></div><div style="display:flex;gap:8px"><button class="btn" id="delYes" type="button" style="background:#B3261E">Yes, delete</button><button class="btn alt" id="delNo" type="button">Cancel</button></div></div>';
    box.querySelector('#delNo').onclick = () => { box.innerHTML = ''; del.hidden = false; };
    box.querySelector('#delYes').onclick = async () => {
      const b = box.querySelector('#delYes'), msg = box.querySelector('#delMsg'); b.disabled = true; b.textContent = 'Deleting…';
      try {
        if (pics.length) await app.sb.storage.from('photos').remove(pics);
        const { data, error } = await app.sb.rpc('ww_delete_session', { p_log: log.id, p_track: !!(box.querySelector('#delTrack') && box.querySelector('#delTrack').checked) });
        if (error) throw error;
        app.cache = {}; location.hash = '#sessions';
      } catch (e) { b.disabled = false; b.textContent = 'Yes, delete'; msg.innerHTML = '<p class="msg err">' + esc(e.message || e) + '</p>'; }
    };
  };
  const add = el.querySelector('#addPics');
  if (add) add.onchange = async () => {
    const msg = el.querySelector('#picMsg'); msg.innerHTML = '<p class="msg">Uploading…</p>';
    try {
      const paths = await WW.uploadPhotos(app, [...add.files].slice(0, 3 - (log.photos || []).length));
      const { error } = await app.sb.from('session_logs').update({ photos: (log.photos || []).concat(paths) }).eq('id', log.id);
      if (error) throw error; app.render();
    } catch (e) { msg.innerHTML = '<p class="msg err">' + esc(e.message || e) + '</p>'; }
  };
  el.querySelectorAll('[data-delpic]').forEach(b => b.onclick = async () => {
    const p = b.dataset.delpic; b.disabled = true;
    const { error } = await app.sb.from('session_logs').update({ photos: (log.photos || []).filter(x => x !== p) }).eq('id', log.id);
    if (!error) await app.sb.storage.from('photos').remove([p]);
    app.render();
  });
};

// Edit a session (own, or any as admin). A session with a GPS track keeps its spot, start and sport from the track.
WW.viewEditLog = async function (app, el, id) {
  const { data: log } = await app.sb.from('session_logs').select('*').eq('id', id).single();
  if (!log) { el.innerHTML = '<p class="msg err">Session not found.</p>'; return; }
  const mine = (log.member_email || '').toLowerCase() === app.user.email.toLowerCase(), admin = WW.isAdmin(app);
  if (!mine && !admin) { el.innerHTML = '<p class="msg err">You can only edit your own sessions.</p>'; return; }
  const { t } = await loadGps(app, log), gps = !!t || log.source === 'GPS';
  const sp = app.spots.find(s => s.name === log.location) || { tz: 'Australia/Perth' }, p = WW.localParts(log.started_at, sp.tz);
  const startLocal = p.y + '-' + p.m + '-' + p.d + 'T' + p.H + ':' + p.M, O = WW.logOpts, v0 = x => x == null ? '' : esc(String(x));
  el.innerHTML = '<p><a href="#session-' + log.id + '">‹ Back to the session</a></p><div class="card"><h2 style="font-size:22px">Edit session · ' + esc(WW.spotFull(log.location || 'Other')) + '</h2>' +
    (gps ? '<p class="small muted">Spot, start time and sport come from the GPS track, so they can\u2019t be changed here.</p>' : '') + '<form class="form" id="eForm" style="margin-top:10px">' +
    (gps ? '' : '<label for="eSpot">Spot</label><select id="eSpot">' + app.spots.map(s => '<option value="' + esc(s.name) + '"' + (s.name === log.location ? ' selected' : '') + '>' + esc(WW.spotFull(s.name)) + '</option>').join('') + '</select>' +
      '<label for="eStart">Started (local time)</label><input id="eStart" type="datetime-local" value="' + startLocal + '" required>' +
      '<label for="eSport">Sport</label><select id="eSport">' + O.SPORTS.map(x => '<option value="' + x + '"' + (x === (log.sport || 'Windsurf') ? ' selected' : '') + '>' + ((O.SPORT_NAME || {})[x] || x) + '</option>').join('') + '</select>') +
    '<label for="eEnd">Finished (time)</label><input id="eEnd" type="time" value="' + v0(log.session_end) + '">' +
    '<label for="eWind">Wind strength you had (kn)</label><input id="eWind" type="number" inputmode="decimal" min="0" max="80" value="' + v0(log.wind_obs) + '">' +
    '<label for="eWave">Wave size in metres</label><input id="eWave" type="number" inputmode="decimal" min="0" max="15" step="0.1" value="' + v0(log.wave_obs) + '">' +
    '<label for="eSail">Sail size (windsurf)</label><select id="eSail">' + O.opts(O.SAILS.includes(log.sail_size) || !log.sail_size ? O.SAILS : O.SAILS.concat([log.sail_size]), log.sail_size) + '</select>' +
    '<label for="eBoard">Board size</label><select id="eBoard">' + O.opts(O.BOARDS.includes(log.board_size) || !log.board_size ? O.BOARDS : O.BOARDS.concat([log.board_size]), log.board_size) + '</select>' +
    '<label for="eType">Board type</label><select id="eType">' + O.opts(O.TYPES.includes(log.board_type) || !log.board_type ? O.TYPES : O.TYPES.concat([log.board_type]), log.board_type) + '</select>' +
    '<label for="eRate">Session rating</label><select id="eRate"><option value=""></option>' + [1, 2, 3, 4, 5].map(n => '<option value="' + n + '"' + (+log.rating === n ? ' selected' : '') + '>' + '👌🏼'.repeat(n) + '</option>').join('') + '</select>' +
    (gps ? '' : '<label for="eTop">Top speed (kn, optional)</label><input id="eTop" type="number" inputmode="decimal" min="0" max="60" step="0.1" value="' + v0(log.top_speed_kn) + '">' +
      '<label for="eDist">Distance (km, optional)</label><input id="eDist" type="number" inputmode="decimal" min="0" max="300" step="0.1" value="' + v0(log.distance_km) + '">') +
    '<label for="eCom">Observations</label><textarea id="eCom" rows="4">' + v0(log.comments) + '</textarea>' +
    '<div id="eMsg"></div><button class="btn" type="submit">Save changes</button> <a class="btn alt" href="#session-' + log.id + '">Cancel</a></form></div>';
  el.querySelector('#eForm').onsubmit = async e => {
    e.preventDefault();
    const b = e.target.querySelector('button'), msg = el.querySelector('#eMsg'), val = k => { const x = el.querySelector('#' + k); return x ? x.value.trim() : undefined; };
    const num = k => { const x = val(k); return x === undefined ? undefined : x === '' ? null : Number(x); };
    const upd = { session_end: val('eEnd') || null, wind_obs: val('eWind') || null, wave_obs: val('eWave') || null, sail_size: val('eSail') || null, board_size: val('eBoard') || null,
      board_type: val('eType') || null, rating: val('eRate') ? Number(val('eRate')) : null, comments: val('eCom') || null };
    if (!gps) { const spot = app.spots.find(s => s.name === val('eSpot')) || sp; Object.assign(upd, { location: val('eSpot'), started_at: WW.localToUtc(val('eStart'), spot.tz), sport: val('eSport'), top_speed_kn: num('eTop'), distance_km: num('eDist') }); }
    b.disabled = true; b.textContent = 'Saving…';
    const { error } = await app.sb.from('session_logs').update(upd).eq('id', log.id);
    if (error) { b.disabled = false; b.textContent = 'Save changes'; msg.innerHTML = '<p class="msg err">' + esc(error.message) + '</p>'; return; }
    app.cache = {}; location.hash = '#session-' + log.id;
  };
};
WW.viewWave = async function (app, el, key) {
  const { data: w } = await app.sb.from('waves').select('*').eq('wave_key', key).single();
  if (!w) { el.innerHTML = '<p class="msg err">Wave not found.</p>'; return; }
  const { data: all } = await app.sb.from('waves').select('*').eq('session_group', w.session_group).eq('member_email', w.member_email).order('wave_no');
  const { data: ts } = await app.sb.from('track_sessions').select('track_polyline,spot,conditions,start_local,end_local,minutes,waves').eq('session_group', w.session_group).eq('member_email', w.member_email).limit(1);
  const t = ts && ts[0], map = WW.mapFor(w.spot, app.maps);
  el.innerHTML = '<p><a href="javascript:history.back()">‹ Back</a></p><div class="card"><h2 style="font-size:22px">#' + w.wave_no + ' · ' + esc(WW.spotFull(w.break || w.spot)) + '</h2><div class="muted">' + esc(w.rider_name) + ' · ' + WW.dmyIso(w.wave_date) + ' · ' + String(w.start_local || '').slice(11, 16) + '</div>' +
    (t && t.conditions ? '<p class="small" style="margin:8px 0 0;color:#3A4654">🌬️ ' + esc(t.conditions) + '</p>' : '') +
    '<div class="map-wrap" style="margin-top:12px">' + WW.sessionMap(t, all || [w], map, w) + '</div>' +
    '<div class="nums">' + [[r(w.secs) + ' s', 'Ride'], [r(w.metres) + ' m', 'Distance'], [f1(w.avg_kn) + ' kn', 'Average'], [f1(w.top_kn) + ' kn', 'Top'], [w.turns || 0, 'Turns']].map(([v, l]) => '<div class="num"><b>' + v + '</b><span>' + l + '</span></div>').join('') + '</div>' +
    (t ? '<p class="small muted" style="margin:10px 0 0">Session: ' + esc(String(t.start_local || '').slice(11, 16) + (t.end_local ? '–' + String(t.end_local).slice(11, 16) : '')) + (t.minutes ? ' · ' + t.minutes + ' min' : '') + (t.waves ? ' · ' + t.waves + ' waves' : '') + '</p>' : '') +
    '</div><div id="waveRider"></div>';
  // the rider's profile card under the wave (Kev, 1 Jan 2027)
  if (WW.loadMembers && WW.viewMember) {
    await WW.loadMembers(app); const m = WW.memberByName(app, w.rider_name);
    if (m) await WW.viewMember(app, el.querySelector('#waveRider'), m.id, { embed: true });
  }
};
})();
