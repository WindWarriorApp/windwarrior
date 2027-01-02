// Spot detail for a day (hourly breakdown, riders today, Log a session here) + track uploads
(function () {
const { esc, r, dir, band } = WW;
const SAILS = ['6.2m', '5.7m', '5.5m', '5.3m', '5.0m', '4.7m', '4.5m', '4.2m', '4.0m'];
const BOARDS = ['115L +', '112L', '110L', '105L', '100L', '98L', '94L', '90L', '88L', '85L', '80L', '75L'];
const TYPES = ['Wave Board | Quad', 'Wave Board | Thruster', 'Wave Board | Old Skool Single', 'FSW | Quad', 'FSW | Thruster', 'Freestyle', 'Slalom', 'Speed Machine'];
const SPORTS = ['Windsurf', 'Foil', 'Kite', 'SUP', 'Surf', 'ProneFoil'];
const SPORT_NAME = { Windsurf: 'Windsurf (sail)', Foil: 'Foil (wing)', Kite: 'Kite', SUP: 'SUP', Surf: 'Surf', ProneFoil: 'Prone foil (tow / prone)' };
const opts = (list, sel) => '<option value=""></option>' + list.map(v => '<option' + (v === sel ? ' selected' : '') + '>' + esc(v) + '</option>').join('');
WW.logOpts = { SAILS, BOARDS, TYPES, SPORTS, opts, SPORT_NAME };

WW.viewDay = async function (app, el, name) {
  const s = app.spots.find(x => x.name === name); if (!s) { el.innerHTML = '<p class="msg err">Spot not found.</p>'; return; }
  const F = (app.fc[s.name + '|wind'] || {}).data, M = (app.fc[s.name + '|marine'] || {}).data;
  if (!F) { el.innerHTML = '<p class="msg">No forecast yet for this spot.</p>'; return; }
  const rt = WW.rate(s, F, 0, M) || {}, nm = WW.spotFull(s.name), [sr, ss] = WW.sun(F, 0), off = Number(s.tide_offset) || 0;
  let h = '<p><a href="#today">‹ Today</a></p><div class="card"><h2 style="font-size:26px">' + esc(nm) + '</h2><div class="muted">' + esc(WW.dayLabel(WW.days(F)[0] || '')) + ' · detailed forecast</div>' +
    '<div class="rating" style="margin-top:4px">' + WW.hands(rt.stars) + ' <span class="small muted">' + rt.stars + ' / 5' + ' · best ' + WW.rtLine(rt) + '</span></div>' +
    WW.legend + WW.dayChart(s, F, M, 0, rt) + '</div>' + (s.region === 'Cervantes' && s.kind === 'Ocean' ? WW.buoyStrip(app.fc) : '');
  // hourly breakdown
  h += '<div class="card"><h3 style="font-size:16px;margin-bottom:6px">Hour by hour</h3><div style="overflow-x:auto"><table class="hours"><thead><tr><th>Time</th><th>Wind</th><th>Dir</th>' + (M ? '<th>Swell</th><th>Tide</th>' : '') + '<th>Temp</th></tr></thead><tbody>';
  for (let i = Math.max(0, Math.floor(sr) - 1); i <= Math.min(23, Math.ceil(ss)); i++) {
    const w = F.hourly.wind_speed_10m[i], g = F.hourly.wind_gusts_10m && F.hourly.wind_gusts_10m[i], d = F.hourly.wind_direction_10m[i], ds = WW.dirScore(s, d);
    const col = ds === 0 ? '#9AA1AB' : band(w);
    h += '<tr' + (rt.from != null && i >= rt.from && i < rt.to ? ' class="best"' : '') + '><td>' + String(i).padStart(2, '0') + ':00</td><td><b style="color:' + col + '">' + r(w) + '</b>' + (g ? '–' + r(g) : '') + ' kn</td><td>' + dir(d) + (ds === 0 ? ' <span class="small muted">no go</span>' : '') + '</td>';
    if (M) { const sh = M.hourly.swell_wave_height && M.hourly.swell_wave_height[i], sd = M.hourly.swell_wave_direction && M.hourly.swell_wave_direction[i], sp = M.hourly.swell_wave_period && M.hourly.swell_wave_period[i], tl = M.hourly.sea_level_height_msl && M.hourly.sea_level_height_msl[i];
      h += '<td>' + (sh != null ? (s.name === 'Thirsty Point' ? WW.waterState(sh, sd).replace(/ \(.*/, '') : sh.toFixed(1) + ' m ' + dir(sd) + (sp ? ' ' + Math.round(sp) + 's' : '')) : '–') + '</td><td>' + (tl != null ? (tl + off).toFixed(2) + ' m' : '–') + '</td>'; }
    h += '<td>' + (F.hourly.temperature_2m ? r(F.hourly.temperature_2m[i]) + '°' : '–') + '</td></tr>';
  }
  h += '</tbody></table></div><p class="small muted" style="margin:6px 0 0">Highlighted rows = the Predictor’s best window. Model data (Open-Meteo).</p></div>';
  // riders today
  const day = WW.isoDay(Date.now(), s.tz);
  const from = new Date(new Date(day + 'T00:00:00Z').getTime() - 14 * 3600e3).toISOString(), to = new Date(new Date(day + 'T23:59:59Z').getTime() + 14 * 3600e3).toISOString();
  const { data: logs } = await app.sb.from('session_logs').select('id,rider_name,started_at,sail_size,rating,source').eq('location', s.name).gte('started_at', from).lte('started_at', to).order('started_at');
  const today = (logs || []).filter(x => WW.isoDay(x.started_at, s.tz) === day);
  h += '<div class="card"><div class="section-title"><h3 style="font-size:16px">Riders here today</h3></div>' + (today.length ? '<div class="list">' + today.map(x => '<a class="item" href="#session-' + x.id + '"><div class="main"><div class="t">' + esc(x.rider_name) + '</div><div class="d">' + WW.localParts(x.started_at, s.tz).H + ':' + WW.localParts(x.started_at, s.tz).M + (x.sail_size ? ' · ' + esc(x.sail_size) : '') + '</div></div>' + (x.rating ? '<span>' + WW.hands(x.rating) + '</span>' : '') + '</a>').join('') + '</div>' : '<p class="muted" style="margin:4px 0">Nobody has logged a session here today yet.</p>') +
    '<p style="margin:12px 0 0;display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="#log-' + encodeURIComponent(s.name) + '">Log a session here</a><a class="btn alt" href="#spot-' + encodeURIComponent(s.name) + '">7 day outlook</a></p></div>';
  el.innerHTML = h;
};

// ---------- Log a session ----------
WW.viewLog = function (app, el, name) {
  const s = app.spots.find(x => x.name === name) || { name, tz: 'Australia/Perth' };
  const p = WW.localParts(Date.now(), s.tz), nowLocal = p.y + '-' + p.m + '-' + p.d + 'T' + p.H + ':' + p.M;
  el.innerHTML = '<p><a href="#day-' + encodeURIComponent(name) + '">‹ ' + esc(WW.spotFull(name)) + '</a></p><div class="card"><h2 style="font-size:22px">Log a session · ' + esc(WW.spotFull(name)) + '</h2>' +
    '<form class="form" id="logForm" style="margin-top:10px">' +
    '<label for="lStart">Started (' + esc(s.tz.split('/')[1]) + ' time)</label><input id="lStart" type="datetime-local" value="' + nowLocal + '" required>' +
    '<label for="lSport">Sport</label><select id="lSport">' + SPORTS.map(v => '<option value="' + v + '"' + (v === app.pref('lastSport', 'Windsurf') ? ' selected' : '') + '>' + SPORT_NAME[v] + '</option>').join('') + '</select>' +
    '<label for="lEnd">Finished (time)</label><input id="lEnd" type="time">' +
    '<label for="lWind">Wind strength you had (kn)</label><input id="lWind" type="number" inputmode="decimal" min="0" max="80">' +
    '<label for="lWave">Wave size in metres</label><input id="lWave" type="number" inputmode="decimal" min="0" max="15" step="0.1">' +
    '<label for="lSail">Sail size (windsurf)</label><select id="lSail">' + opts(SAILS, app.pref('lastSail', '')) + '</select>' +
    '<label for="lBoard">Board size</label><select id="lBoard">' + opts(BOARDS, app.pref('lastBoard', '')) + '</select>' +
    '<label for="lType">Board type</label><select id="lType">' + opts(TYPES, app.pref('lastType', '')) + '</select>' +
    '<label for="lRate">Session rating</label><select id="lRate"><option value=""></option>' + [1, 2, 3, 4, 5].map(n => '<option value="' + n + '">' + '👌🏼'.repeat(n) + '</option>').join('') + '</select>' +
    '<label for="lTop">Top speed from your Garmin/Strava (kn, optional)</label><input id="lTop" type="number" inputmode="decimal" min="0" max="60" step="0.1">' +
    '<label for="lDist">Distance sailed (km, optional)</label><input id="lDist" type="number" inputmode="decimal" min="0" max="300" step="0.1">' +
    '<label for="lFile">Attach your track (GPX / FIT / TCX, optional) · <a href="#upload">how to get it</a></label><input id="lFile" type="file" accept=".gpx,.fit,.tcx,.zip,.gz">' +
    '<label for="lPics">Photos (up to 3, optional)</label><input id="lPics" type="file" accept="image/*" multiple>' +
    '<label for="lCom">Observations</label><textarea id="lCom" rows="4"></textarea>' +
    '<div id="lMsg"></div><button class="btn" type="submit">Save session</button></form></div>';
  document.getElementById('logForm').onsubmit = async e => {
    e.preventDefault();
    const b = e.target.querySelector('button'), msg = document.getElementById('lMsg'); b.disabled = true; b.textContent = 'Saving…';
    try {
      const v = id => document.getElementById(id).value.trim();
      const startLocal = v('lStart'), startUtc = WW.localToUtc(startLocal, s.tz);
      let trackPath = null;
      const file = document.getElementById('lFile').files[0];
      if (file) trackPath = await WW.uploadTrack(app, file, 'Log a session: ' + s.name, v('lSport'));
      const pics = [...document.getElementById('lPics').files].slice(0, 3);
      if (pics.length) b.textContent = 'Uploading photos…';
      const photos = pics.length ? await WW.uploadPhotos(app, pics) : [];
      const F = (app.fc[s.name + '|wind'] || {}).data, M = (app.fc[s.name + '|marine'] || {}).data, rt = F ? WW.rate(s, F, 0, M) : null;
      const row = {
        member_email: app.user.email.toLowerCase(), rider_name: (app.member && app.member.name) || app.user.email, location: s.name, started_at: startUtc,
        session_end: v('lEnd') || null, wind_obs: v('lWind') || null, wave_obs: v('lWave') || null, comments: v('lCom') || null,
        sport: v('lSport') || 'Windsurf', sail_size: v('lSail') || null, board_size: v('lBoard') || null, board_type: v('lType') || null, rating: v('lRate') ? Number(v('lRate')) : null,
        top_speed_kn: v('lTop') ? Number(v('lTop')) : null, distance_km: v('lDist') ? Number(v('lDist')) : null, track_file: trackPath, photos, source: 'App',
        snapshot: F ? { n: s.name, r: WW.hands(rt && rt.stars), s: WW.peak(F, M, 0, s) } : null
      };
      app.setPref('lastSport', row.sport); app.setPref('lastSail', row.sail_size || ''); app.setPref('lastBoard', row.board_size || ''); app.setPref('lastType', row.board_type || '');
      const { data, error } = await app.sb.from('session_logs').insert(row).select('id').single();
      if (error) throw error;
      location.hash = '#session-' + data.id;
    } catch (err) { msg.innerHTML = '<p class="msg err">Couldn’t save: ' + esc(err.message || err) + '</p>'; b.disabled = false; b.textContent = 'Save session'; }
  };
};

// ---------- photos ----------
// Shrink on the phone (longest side 1600 px, JPEG) before upload
WW.resizeImage = async function (file, max = 1600) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) { src = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = URL.createObjectURL(file); }); }
  const w = src.width, h = src.height, k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.82));
};
WW.uploadPhotos = async function (app, files) {
  const out = [];
  for (const f of files) {
    const blob = await WW.resizeImage(f);
    const path = app.user.id + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '_' + out.length) + '.jpg';
    const { error } = await app.sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
    if (error) throw error;
    out.push(path);
  }
  return out;
};
WW.photoUrls = async function (app, paths) {
  if (!paths.length) return {};
  const { data } = await app.sb.storage.from('photos').createSignedUrls(paths, 3600);
  const m = {}; (data || []).forEach(x => { if (x.signedUrl) m[x.path] = x.signedUrl; }); return m;
};

// spot-local "YYYY-MM-DDTHH:MM" → UTC ISO
WW.localToUtc = function (local, tz) {
  const guess = new Date(local + ':00Z');
  const p = WW.localParts(guess, tz), asLocal = Date.UTC(+p.y, +p.m - 1, +p.d, +p.H, +p.M);
  return new Date(guess.getTime() - (asLocal - guess.getTime())).toISOString();
};

// Upload a track file to the member's private folder and queue it for the cruncher
WW.uploadTrack = async function (app, file, note, sport) {
  if (file.size > 50 * 1024 * 1024) throw new Error(file.name + ' is over 50 MB');
  const id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()));
  const path = app.user.id + '/' + id + '_' + file.name.replace(/[^\w.\-() ]+/g, '_');
  const up = await app.sb.storage.from('tracks').upload(path, file, { upsert: false, contentType: file.type || 'application/octet-stream' });
  if (up.error) throw up.error;
  const me = app.user.email.toLowerCase();
  const { error } = await app.sb.from('track_uploads').insert({ upload_id: id, member_email: me, rider_name: (app.member && app.member.name) || me, track_file: 'storage:tracks/' + path, uploaded_by: me, uploaded_at: new Date().toISOString(), sport: sport || null, status: 'Waiting – will be crunched soon' + (note ? ' (' + note + ')' : '') });
  if (error) throw error;
  return 'storage:tracks/' + path;
};

// ---------- Upload tracks ----------
WW.howTo = '<details class="how" open><summary>One session: Strava</summary><img src="assets/strava_howto.jpg" alt="Strava activity page with the three-dots menu open and Export Original highlighted" style="width:100%;border-radius:12px;margin:8px 0">' +
  '<ol><li>Open <b>strava.com</b> in your phone’s browser (Safari or Chrome), not the Strava app, and tap your session’s title.</li><li>Tap the <b>•••</b> menu → <b>Export Original</b> (best: the watch’s FIT file) or <b>Export GPX</b>. It saves to Downloads / Files.</li><li>Back here, tap <b>Track files</b> below and pick the file.</li></ol></details>' +
  '<details class="how"><summary>One session: Garmin Connect</summary><ol><li>Open <b>connect.garmin.com</b> in your browser and open the activity.</li><li>Tap the <b>gear</b> (settings) icon → <b>Export Original</b> (a .zip holding the FIT file, upload it as is) or <b>Export to GPX</b>.</li><li>Pick the file below.</li></ol></details>' +
  '<details class="how"><summary>Your whole history (archive)</summary><p><b>Strava:</b> on strava.com go to <b>Settings → My Account → Download or Delete Your Account → Get Started → Request Your Archive</b>. Strava emails a download link (usually within a few hours). Upload that zip here as it is.</p><p><b>Garmin:</b> in your Garmin account go to <b>Data Management → Export Your Data → Request Data Export</b>. Garmin emails a link, which can take a few days. Upload the zip here.</p><p class="small muted">Files up to 50 MB each. Only sailing sessions from 1 Jan 2023 are kept; runs, rides and anything away from a WindWarrior spot are ignored, and archive zips are not kept once crunched.</p></details>' +
  '<details class="how"><summary>What happens next</summary><p>Each file is queued and crunched within a few minutes. Your sessions then appear in <b>Sessions</b> with the map, waves, speeds and conditions, and count on the <b>Kings</b> boards. If you already logged that session by hand, the track is attached to your log instead of adding a second one.</p></details>';

WW.viewUpload = async function (app, el) {
  const me = app.user.email.toLowerCase();
  const { data } = await app.sb.from('track_uploads').select('upload_id,track_file,uploaded_at,status').eq('uploaded_by', me).order('uploaded_at', { ascending: false }).limit(50);
  el.innerHTML = '<p><a href="#sessions">‹ Sessions</a></p><div class="card"><h2 style="font-size:22px">Upload GPS tracks</h2>' +
    '<p class="muted">Upload one session, or your whole history in one go. The cruncher finds each sailing session, works out the spot, and counts your waves, speeds and gybes.</p>' + WW.howTo +
    '<form class="form" id="upForm"><label for="upSport">Sport</label><select id="upSport"><option value="">From the watch / file name (windsurf unless it says foil, kite, SUP or surf)</option>' + SPORTS.map(v => '<option value="' + v + '"' + (v === app.pref('upSport', '') ? ' selected' : '') + '>' + SPORT_NAME[v] + '</option>').join('') + '</select><label for="upFiles">Track files</label><input id="upFiles" type="file" multiple accept=".gpx,.fit,.tcx,.zip,.gz" required><div id="upMsg"></div><button class="btn" type="submit">Upload</button></form></div>' +
    '<h3 class="day-head">MY UPLOADS</h3><div class="list">' + ((data || []).length ? data.map(u => '<div class="item"><div class="main"><div class="t">' + esc(String(u.track_file || '').split('/').pop().replace(/^[0-9a-f-]{36}_/, '')) + '</div><div class="d">' + esc(u.status || '') + '</div></div><span class="small muted">' + (u.uploaded_at ? WW.dmy(u.uploaded_at, 'Australia/Perth') : '') + '</span></div>').join('') : '<p class="empty">No uploads yet.</p>') + '</div>';
  document.getElementById('upForm').onsubmit = async e => {
    e.preventDefault();
    const files = [...document.getElementById('upFiles').files], b = e.target.querySelector('button'), msg = document.getElementById('upMsg');
    b.disabled = true;
    try {
      for (let i = 0; i < files.length; i++) { b.textContent = 'Uploading ' + (i + 1) + ' of ' + files.length + '…'; await WW.uploadTrack(app, files[i], null, document.getElementById('upSport').value); }
      app.setPref('upSport', document.getElementById('upSport').value);
      app.render();
    } catch (err) { msg.innerHTML = '<p class="msg err">Upload stopped: ' + esc(err.message || err) + '</p>'; b.disabled = false; b.textContent = 'Upload'; }
  };
};
})();
