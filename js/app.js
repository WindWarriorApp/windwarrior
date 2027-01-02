// WindWarrior app shell: sign-in, routing and the Home / Today / 7 Day / News / Profile screens
(function () {
const { esc } = WW;
const C = window.WW_CONFIG;
const sb = supabase.createClient(C.supabaseUrl, C.supabaseKey, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'implicit' } });
const REGIONS = ['Cervantes', 'Newcastle', 'Perth', 'Mauritius', 'Norway'];
const REGION_LABEL = { Cervantes: 'Cervantes', Newcastle: 'Newcastle', Perth: 'Perth Metro', Mauritius: 'Mauritius', Norway: 'Norway' };
const SOON = r => !app.spots.some(s => s.region === r) ? '<p class="empty">' + esc(REGION_LABEL[r] || r) + ' spots are coming soon.</p>' : null;   // a coast with no spots yet (Norway, 2 Jan 2027)
const OLD_REGION = { West: 'Cervantes', East: 'Newcastle' };

const AREA_OR = s => WW.spotArea(s.name, REGION_LABEL[s.region] || s.region);
const app = window.WWApp = {
  sb, user: null, member: null, spots: [], maps: [], fc: {}, cache: {},
  pref(k, d) { try { return localStorage.getItem('ww_' + k) || d; } catch (e) { return d; } },
  setPref(k, v) { try { localStorage.setItem('ww_' + k, v); } catch (e) {} },
  region() { const m = this.member || {}; return this.pref('region', OLD_REGION[m.view_region] || OLD_REGION[m.home_region] || m.home_region || 'Cervantes'); },
  render
};
const view = document.getElementById('view'), titleEl = document.getElementById('title'), tabs = document.getElementById('tabs');

// ---------- data ----------
async function loadCore() {
  const [s, m, f] = await Promise.all([
    sb.from('spots').select('*').eq('active', true).order('sort'),
    sb.from('spot_maps').select('*'),
    sb.from('forecast_cache').select('spot,feed,fetched_at,data')
  ]);
  app.spots = s.data || []; app.maps = m.data || [];
  app.fc = {}; (f.data || []).forEach(x => app.fc[x.spot + '|' + x.feed] = x);
  app.loadedAt = Date.now();
}
const F = n => (app.fc[n + '|wind'] || {}).data, Mr = n => (app.fc[n + '|marine'] || {}).data;

// ---------- screens ----------
function regionChips() {
  const r = app.region();
  return '<div class="chips" role="group" aria-label="Coast">' + REGIONS.map(k => '<button class="chip' + (r === k ? ' on' : '') + '" data-pref="region" data-val="' + k + '">' + REGION_LABEL[k] + '</button>').join('') + '</div>';
}

function spotCard(s, d) {
  const f = F(s.name), m = Mr(s.name); if (!f) return '';
  const rt = WW.rate(s, f, d, m) || {}, L = d === 0 ? WW.live(s, app.fc) : null, nm = WW.spotName(s.name);
  let h = '<article class="card" id="card-' + encodeURIComponent(s.name) + '"><div class="spot-head"><img src="assets/logo-sm.png" alt=""><div>';
  if (L) h += '<div class="est">EST. ' + WW.r(L.kn) + ' KN ' + WW.dir(L.deg) + (L.gust != null ? ' · ' + WW.r(L.gust) + ' GUST' : '') + ' (' + WW.ampm(L.h).toUpperCase() + ')</div>';
  h += '<h2 class="spot-name">' + esc(nm) + '</h2><div class="small muted">' + esc(AREA_OR(s)) + (s.kind && s.kind !== 'Ocean' ? ' · ' + esc(s.kind.toLowerCase()) : '') + '</div>';
  h += '<div class="rating" aria-label="Predictor rating ' + rt.stars + ' out of 5">' + WW.hands(rt.stars) + '</div></div></div>';
  if (L) {
    const fcNow = f.hourly.wind_speed_10m[Math.floor(L.h)];
    h += '<div class="section-title"><h3>' + esc(nm) + ' · Live wind (est.)</h3></div><div class="small muted">' + esc(L.station) + ' × ' + L.factor.toFixed(2) + (L.factor !== 1 ? ' (provisional)' : '') + ' · solid est., dashed forecast</div>' + WW.liveChart(s, f, L);
    h += '<div class="tiles"><div class="tile">' + esc(L.station) + ' · ' + WW.ampm(L.h) + '<b>' + WW.r(L.raw.kn) + ' kn ' + WW.dir(L.deg) + (L.raw.gust != null ? ' · ' + WW.r(L.raw.gust) + ' gust' : '') + '</b></div><div class="tile">Spot factor<b>× ' + L.factor.toFixed(2) + '</b></div><div class="tile">vs forecast<b>' + (fcNow != null ? (L.kn - fcNow >= 0 ? '+' : '−') + Math.abs(Math.round(L.kn - fcNow)) + ' kn (fc ' + Math.round(fcNow) + ')' : '–') + '</b></div></div>';
  }
  h += '<div style="margin-top:8px">' + [['Peak Conditions', WW.peak(f, m, d, s)], ['Break Guide', rt.from != null ? nm + ' ' + String(rt.from).padStart(2, '0') + '–' + String(rt.to).padStart(2, '0') + 'h' : 'No window'], ['Tide Guide', WW.tideGuide(s, f, m, d)], ['Weather Guide', WW.weather(f, d)]]
    .map(([a, b]) => '<div class="row"><span>' + a + '</span><span>' + esc(b) + '</span></div>').join('') + '</div>';
  h += '<div class="section-title"><h3>' + esc(nm) + '</h3><span class="good">Rating ' + rt.stars + ' / 5</span></div><div class="small muted">' + esc(WW.dayLabel(WW.days(f)[d] || '')) + ' · best ' + WW.rtLine(rt) + '</div>' + WW.legend + WW.dayChart(s, f, m, d, rt);
  if (d === 0) h += '<p style="margin:10px 0 0;display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="#day-' + encodeURIComponent(s.name) + '">View detailed forecast</a><a class="btn alt" href="#log-' + encodeURIComponent(s.name) + '">Log a session here</a></p></article>';
  else h += '<p style="margin:10px 0 0"><a class="btn alt" href="#spot-' + encodeURIComponent(s.name) + '">7 day outlook</a></p></article>';
  return h;
}

function viewToday(focus) {
  const r = app.region(), list = app.spots.filter(s => s.region === r && F(s.name));
  const upd = Object.values(app.fc).filter(x => x.feed === 'wind').map(x => x.fetched_at).sort().pop();
  view.innerHTML = regionChips() + (r === 'Cervantes' ? WW.buoyStrip(app.fc) : '') + (list.length ? list.map(s => spotCard(s, 0)).join('') : SOON(r) || '<p class="empty">Forecasts are loading – try again in a minute.</p>') +
    (upd ? '<p class="small muted" style="text-align:center">Forecast updated ' + new Date(upd).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }) + ' · model data, Open-Meteo · live gauges, BOM</p>' : '');
  const c = focus && document.getElementById('card-' + encodeURIComponent(focus));   // #today-<spot>: jump to that spot's card
  if (c) requestAnimationFrame(() => { c.scrollIntoView({ block: 'start' }); c.classList.add('focus'); setTimeout(() => c.classList.remove('focus'), 2500); });
}

function viewWeek() {
  const r = app.region(), list = app.spots.filter(s => s.region === r && F(s.name));
  if (!list.length) { view.innerHTML = regionChips() + (SOON(r) || '<p class="empty">No forecasts yet.</p>'); return; }
  const days = WW.days(F(list[0].name));
  let h = regionChips();
  days.forEach((day, d) => {
    const rated = list.map(s => ({ s, rt: WW.rate(s, F(s.name), d, Mr(s.name)) || { stars: 0 } }));
    const dw = r === 'Cervantes' ? WW.downWinder(app.spots, app.fc, d) : null;
    if (dw) rated.push({ dw, s: { name: 'Hang Over' }, rt: Object.assign({}, dw, { stars: dw.stars - 0.01 }) });   // ties go to the spot
    rated.sort((a, b) => a.dw || b.dw ? (b.rt.stars - a.rt.stars || (b.rt.kn || 0) - (a.rt.kn || 0)) : WW.pickCmp(a, b));
    h += '<h3 class="day-head">' + esc(WW.dayLabel(day)) + (d === 0 ? ' · TODAY' : '') + '</h3><div class="list">' + rated.map(({ s, rt, dw }, i) => dw ?
      '<a class="item" href="#spot-' + encodeURIComponent('Hang Over') + '"><div class="main"><div class="t">' + (i === 0 ? '🏆 ' : '') + 'Down Winder (Hang Over → Thirsty)</div><div class="d">' + esc(dw.why + ' · ' + dw.dir) + '</div></div><div class="rating" style="font-size:15px;text-align:right">' + WW.hands(dw.stars) + '<div class="small muted">' + dw.from + '–' + dw.to + 'h</div></div></a>' :
      '<a class="item" href="#spot-' + encodeURIComponent(s.name) + '"><div class="main"><div class="t">' + (i === 0 && rt.stars > 0 ? '🏆 ' : '') + esc(WW.spotFull(s.name)) + '</div><div class="d">' + esc(WW.peak(F(s.name), Mr(s.name), d, s)) + '</div></div><div class="rating" style="font-size:15px;text-align:right">' + WW.hands(rt.stars) + '<div class="small muted">' + (rt.from != null ? rt.from + '–' + rt.to + 'h' : '') + '</div></div></a>').join('') + '</div>';
  });
  view.innerHTML = h;
}

async function viewSpot(name) {
  const s = app.spots.find(x => x.name === name); if (!s) { view.innerHTML = '<p class="msg err">Spot not found.</p>'; return; }
  const f = F(s.name), m = Mr(s.name);
  let h = '<p><a href="#week">‹ 7 Day</a></p><h2 style="font-size:26px;margin:0 0 4px">' + esc(WW.spotFull(s.name)) + '</h2><p class="muted" style="margin:0 0 12px">7 day outlook</p>';
  const { data: g } = await sb.from('location_guides').select('*').eq('spot', s.name).maybeSingle();
  if (g) h += '<div class="card">' + [['What it does', g.what_it_does], ['What it needs', g.what_it_needs], ['What to bring', g.what_to_bring]].filter(x => x[1]).map(([a, b]) => '<h3 style="font-size:13px;color:var(--mut);margin:8px 0 2px">' + a.toUpperCase() + '</h3><p style="margin:0">' + esc(b) + '</p>').join('') + '</div>';
  if (s.rules_notes) h += '<p class="small muted">' + esc(s.rules_notes) + '</p>';
  if (f) WW.days(f).forEach((day, d) => {
    const rt = WW.rate(s, f, d, m) || {};
    h += '<div class="card"><div class="section-title"><h3>' + esc(WW.dayLabel(day)) + '</h3><span class="good">' + WW.hands(rt.stars) + ' ' + rt.stars + ' / 5</span></div>' + WW.dayChart(s, f, m, d, rt) +
      [['Peak', WW.peak(f, m, d, s)], ['Best window', WW.rtLine(rt)], ['Tide', WW.tideGuide(s, f, m, d)], ['Weather', WW.weather(f, d)]]
        .map(([a, b]) => '<div class="row"><span>' + a + '</span><span>' + esc(b) + '</span></div>').join('') + '</div>';
  });
  view.innerHTML = h;
}

function viewHome() {
  const r = app.region(), best = app.spots.filter(s => s.region === r && F(s.name)).map(s => ({ s, rt: WW.rate(s, F(s.name), 0, Mr(s.name)) || { stars: 0 } })).sort(WW.pickCmp)[0];
  let h = '<div class="home-hero"><img src="assets/crew.png" alt="WindWarrior crew on the water at Green Head">' +
    '<div class="brand"><img src="assets/logo-sm.png" alt="WindWarrior logo"><div><div class="app-name">WindWarrior</div><div class="app-sub">Forecast Tracker</div></div></div>' +
    '<div class="blurb"><b style="color:#fff">G’day ' + esc((app.member && app.member.name) || '') + ',</b> Welcome to the new look WindWarrior App, a purpose built members only Forecasts and Conditions Predictor that now features live wind, your GPS sessions and Leaderboard for every break.</div></div>';
  h += regionChips();
  if (best) h += '<a class="item" href="#today-' + encodeURIComponent(best.s.name) + '"><div class="main"><div class="t">Best today: ' + esc(WW.spotFull(best.s.name)) + '</div><div class="d">' + esc(WW.peak(F(best.s.name), Mr(best.s.name), 0, best.s)) + '</div></div><div class="rating">' + WW.hands(best.rt.stars) + '</div></a>';
  h += '<div class="list" style="margin-top:8px">' + [['#today', "Today's forecasts", 'Live wind, Predictor rating and guides for every spot'], ['#week', '7 day outlook', 'The best spot each day'], ['#sessions', 'Sessions', 'Your sessions and the crew’s, with GPS wave maps'], ['#kings', 'Kings', 'Leaderboards for every break']]
    .map(([u, t, d]) => '<a class="item" href="' + u + '"><div class="main"><div class="t">' + t + '</div><div class="d">' + d + '</div></div><span aria-hidden="true">›</span></a>').join('') + '</div>';
  view.innerHTML = h;
}

async function viewNews() {
  const { data } = await sb.from('news').select('id,title,body,posted_by,photo_url,posted_at').eq('approved', true).order('posted_at', { ascending: false, nullsFirst: false });
  app.news = data || [];
  await WW.loadMembers(app); const who = n => WW.memberByName(app, n.posted_by) || { name: n.posted_by };
  // photo_url: old Glide link (copy in assets/news) or "sb:<path>[|sb:<path>]" = private 'photos' bucket, members only
  const paths = (data || []).flatMap(n => String(n.photo_url || '').split('|').filter(x => x.startsWith('sb:')).map(x => x.slice(3)));
  const signed = {};
  if (paths.length) { const { data: u } = await sb.storage.from('photos').createSignedUrls(paths, 6 * 3600); (u || []).forEach(x => { if (x.signedUrl) signed[x.path] = x.signedUrl; }); }
  const pics = n => String(n.photo_url || '').split('|').filter(Boolean).map(x => x.startsWith('sb:') ? signed[x.slice(3)] : 'assets/news/' + x.split('/').pop()).filter(Boolean)
    .map(src => '<img src="' + esc(src) + '" alt="' + esc(n.title) + '" style="width:100%;border-radius:12px;margin-top:10px" onerror="this.remove()">');
  // a line "[[photo]]" in the body places the next photo there; any photos left over go above the text
  const post = n => {
    const im = pics(n), parts = String(n.body || '').split(/\n?\[\[photo\]\]\n?/);
    const k = Math.min(parts.length - 1, im.length), top = im.slice(0, im.length - k), inl = im.slice(im.length - k);
    return top.join('') + parts.map((t, i) => (t ? '<p style="white-space:pre-line">' + esc(t) + '</p>' : '') + (inl[i] || '')).join('');
  };
  const canEdit = n => WW.isAdmin(app) || (app.member && n.posted_by === app.member.name);
  view.innerHTML = '<p style="margin:0 0 12px"><a class="btn" href="#newpost">+ New post</a></p>' +
    (data && data.length ? data.map(n => '<article class="card"><h2 style="font-size:20px">' + esc(n.title) + '</h2><div class="small muted" style="display:flex;align-items:center;gap:8px">' + WW.avatarHTML(who(n), 28) + '<span>' + esc(n.posted_by || '') + (n.posted_at ? ' · ' + WW.dmy(n.posted_at, 'Australia/Perth') : '') + '</span></div>' + post(n) +
      (canEdit(n) ? '<p class="small" style="margin:10px 0 0;display:flex;gap:14px"><a href="#newpost-' + n.id + '">Edit</a><a href="#" data-hide="' + n.id + '">Remove</a></p>' : '') + '</article>').join('') : '<p class="empty">No news yet.</p>');
  view.querySelectorAll('[data-hide]').forEach(b => b.onclick = async e => {   // tap twice: no browser dialogs
    e.preventDefault();
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to remove'; return; }
    const { error } = await sb.rpc('ww_news_hide', { p_id: +b.dataset.hide });
    if (error) { b.textContent = error.message; return; }
    viewNews();
  });
}

// "Last seen" check-in (Kev 2 Jan 2027): when the app opens or comes back on screen, at most every 10 min per device.
// Records only the time and the kind of device (e.g. "iPhone · Home Screen"); admins see it on Member activity.
function deviceLabel() {
  const ua = navigator.userAgent, home = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Computer';
  const br = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'browser';
  return os + ' · ' + (home ? 'Home Screen' : br);
}
function seen() {
  if (!app.member) return;
  let last = 0; try { last = +localStorage.getItem('wwSeenAt') || 0; } catch (e) {}
  if (Date.now() - last < 10 * 60e3) return;
  try { localStorage.setItem('wwSeenAt', String(Date.now())); } catch (e) {}
  sb.rpc('ww_seen', { p_device: deviceLabel() }).then(() => {}, () => {});
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') seen(); });

// Admin: who has signed in and what they've done (rpc ww_member_activity – admins only, checked in the database too)
async function viewActivity() {
  if (!WW.isAdmin(app)) { view.innerHTML = '<p class="msg err">Admins only.</p>'; return; }
  const { data, error } = await sb.rpc('ww_member_activity');
  if (error) { view.innerHTML = '<p class="msg err">' + esc(error.message) + '</p>'; return; }
  await WW.loadMembers(app);
  const when = t => t ? new Date(t).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '–';
  const ago = t => { if (!t) return ''; const h = (Date.now() - new Date(t)) / 36e5; return h < 1 ? 'just now' : h < 24 ? Math.round(h) + ' h ago' : Math.round(h / 24) + ' d ago'; };
  const rows = (data || []).slice().sort((x, y) => (new Date(y.last_seen || y.last_sign_in || 0)) - (new Date(x.last_seen || x.last_sign_in || 0)) || String(x.name).localeCompare(y.name));
  const inN = rows.filter(r => r.last_sign_in).length, pushN = rows.filter(r => r.devices).length, wk = rows.filter(r => r.days_7).length;
  view.innerHTML = '<div class="card"><h2 style="font-size:20px;margin-top:0">Member activity</h2><p class="small muted" style="margin:0">' + inN + ' of ' + rows.length + ' members have signed in · ' + wk + ' active in the last 7 days · ' + pushN + ' with notifications on. Admins only.</p><p class="small muted" style="margin:6px 0 0">“Last seen” started 2 Jan 2027 – earlier visits aren’t counted.</p></div>' +
    rows.map(r => { const m = (app.members && app.members.byId[r.member_id]) || { name: r.name };
      const bits = [r.sessions ? r.sessions + ' session' + (r.sessions === 1 ? '' : 's') + (r.gps_sessions ? ' (' + r.gps_sessions + ' GPS)' : '') : null, r.uploads ? r.uploads + ' upload' + (r.uploads === 1 ? '' : 's') + ' · last ' + when(r.last_upload) : null,
        r.news_posts ? r.news_posts + ' news post' + (r.news_posts === 1 ? '' : 's') : null, r.alerts ? r.alerts + ' alert' + (r.alerts === 1 ? '' : 's') + ' set' : null, r.devices ? '🔔 ' + esc(r.device_list || 'notifications on') : null, r.profile_done ? 'profile started' : null].filter(Boolean);
      return '<a class="card" href="#member-' + r.member_id + '" style="display:flex;gap:12px;align-items:flex-start;color:inherit;text-decoration:none">' + WW.avatarHTML(m, 40) +
        '<div style="flex:1;min-width:0"><b>' + esc(r.name || '') + '</b>' + (r.role && r.role !== 'member' ? ' <span class="small muted">· ' + (r.role === 'super' ? 'super admin' : 'admin') + '</span>' : '') +
        (r.last_seen ? '<div class="small">👀 Last seen ' + when(r.last_seen) + ' <span class="muted">(' + ago(r.last_seen) + (r.seen_device ? ' · ' + esc(r.seen_device) : '') + ')</span></div>' +
          '<div class="small muted">Active ' + r.days_7 + ' of the last 7 days · ' + r.days_30 + ' of 30</div>' : '') +
        '<div class="small' + (r.last_seen ? ' muted' : '') + '">' + (r.last_sign_in ? 'Last signed in ' + when(r.last_sign_in) + (r.last_seen ? '' : ' <span class="muted">(' + ago(r.last_sign_in) + ')</span>') : '<span class="muted">Not signed in yet</span>') + '</div>' +
        (r.first_sign_in && r.first_sign_in !== r.last_sign_in ? '<div class="small muted">First sign-in ' + when(r.first_sign_in) + '</div>' : '') +
        (bits.length ? '<div class="small muted" style="margin-top:4px">' + bits.join(' · ') + '</div>' : '') + '</div></a>'; }).join('');
}

// New post, or edit one (#newpost-<id>). Goes live straight away.
async function viewNewsEdit(id) {
  const n = id ? ((app.news || []).find(x => x.id === +id) || (await sb.from('news').select('id,title,body,posted_by,photo_url').eq('id', +id).maybeSingle()).data) : null;
  if (id && !n) { view.innerHTML = '<p class="msg err">Post not found.</p>'; return; }
  const had = n && n.photo_url ? n.photo_url.split('|').filter(Boolean) : [];
  view.innerHTML = '<div class="card"><h2 style="font-size:20px;margin-top:0">' + (n ? 'Edit post' : 'New post') + '</h2><form class="form" id="npForm">' +
    '<label for="npTitle">Title</label><input id="npTitle" maxlength="120" required value="' + esc(n ? n.title || '' : '') + '">' +
    '<label for="npBody">Post</label><textarea id="npBody" rows="8" maxlength="4000">' + esc(n ? n.body || '' : '') + '</textarea>' +
    (had.length ? '<label style="display:flex;gap:8px;align-items:center;font-weight:400"><input type="checkbox" id="npKeep" checked style="width:auto"> Keep the ' + had.length + ' photo' + (had.length > 1 ? 's' : '') + ' already on this post</label>' : '') +
    '<label for="npPics">' + (had.length ? 'Add photos' : 'Photos') + ' (up to 3, optional)</label><input id="npPics" type="file" accept="image/*" multiple>' +
    '<p class="small muted">Photos show above the text. To place one inside it, put [[photo]] on its own line.</p>' +
    '<div id="npMsg"></div><button class="btn" type="submit">' + (n ? 'Save' : 'Post to News') + '</button> <a class="btn alt" href="#news">Cancel</a></form></div>';
  document.getElementById('npForm').onsubmit = async e => {
    e.preventDefault();
    const msg = document.getElementById('npMsg'), btn = e.target.querySelector('button[type=submit]'), files = [...document.getElementById('npPics').files];
    if (files.length > 3) { msg.innerHTML = '<p class="msg err">Up to 3 photos, please.</p>'; return; }
    btn.disabled = true; msg.innerHTML = '<p class="msg">' + (files.length ? 'Uploading photos…' : 'Saving…') + '</p>';
    try {
      const keep = had.length && document.getElementById('npKeep').checked ? had : [];
      const up = files.length ? (await WW.uploadPhotos(app, files)).map(p => 'sb:' + p) : [];
      const { error } = await sb.rpc('ww_news_save', { p_id: n ? n.id : null, p_title: document.getElementById('npTitle').value, p_body: document.getElementById('npBody').value, p_photos: keep.concat(up).join('|') });
      if (error) throw error;
      location.hash = '#news';
    } catch (x) { msg.innerHTML = '<p class="msg err">' + esc(x.message || x) + '</p>'; btn.disabled = false; }
  };
}

function viewProfile() { return WW.viewProfileEdit(app, view, regionChips, signOut); }

function viewAbout() {
  view.innerHTML = '<div class="card"><img src="assets/logo-sm.png" alt="WindWarrior logo" style="width:120px"><h2>WindWarrior Forecaster</h2><p>A members-only platform with marine forecast and current-condition information for key wave sailing, SUP, foiling and surfing spots.</p><p>The WindWarrior Predictor combines forecast wind, direction, swell, period and tide with local knowledge of what makes each spot light up. Five 👌🏼 means everything lines up.</p><p class="small muted">Forecast model: Open-Meteo. Live gauges: Bureau of Meteorology and LMYC. Cervantes ratings currently use the interim engine (direction + wind); the full Cervantes Predictor rules are being ported from the old app.</p></div>';
}

// ---------- sign-in ----------
function viewSignIn(msg) {
  tabs.hidden = true; titleEl.textContent = 'WindWarrior';
  view.innerHTML = '<div class="signin"><img src="assets/logo-sm.png" alt="WindWarrior logo"><h2 style="margin:10px 0 4px">Members sign in</h2><p class="muted">Enter the email you use for WindWarrior. We’ll email you a sign-in link and a 6-digit code.</p>' +
    (msg ? '<p class="msg' + (msg.err ? ' err' : ' ok') + '">' + esc(msg.text) + '</p>' : '') +
    '<form class="form" id="f1"><label for="em">Email</label><input id="em" type="email" autocomplete="email" required><button class="btn" type="submit">Email me a sign-in code</button></form>' +
    '<form class="form" id="f2" hidden style="margin-top:16px"><p class="msg ok">Email sent from WindWarrior (windwarrior@kuzuri.com.au). Type the 6-digit code below – or tap the link in the email. On iPhone, if you added WindWarrior to your Home Screen, use the code. (Check junk mail if it hasn’t arrived in a couple of minutes.)</p><div id="codeMsg"></div><label for="code">6-digit code</label><input id="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}"><button class="btn" type="submit">Sign in</button><button class="btn alt" type="button" id="back">Use a different email</button></form></div>';
  const f1 = document.getElementById('f1'), f2 = document.getElementById('f2');
  let email = '';
  f1.onsubmit = async e => {
    e.preventDefault(); email = document.getElementById('em').value.trim().toLowerCase();
    const b = f1.querySelector('button'); b.disabled = true; b.textContent = 'Sending…';
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
    b.disabled = false; b.textContent = 'Email me a sign-in code';
    if (error) { viewSignIn({ err: 1, text: error.message }); return; }
    f1.hidden = true; f2.hidden = false; document.getElementById('code').focus();
  };
  f2.onsubmit = async e => {
    e.preventDefault(); const token = document.getElementById('code').value.trim();
    const { error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
    if (error) document.getElementById('codeMsg').innerHTML = '<p class="msg err">That code didn’t work (' + esc(error.message) + '). Check it, or ask for a new email.</p>';
  };
  document.getElementById('back').onclick = () => viewSignIn();
}

async function signOut() { await sb.auth.signOut(); app.user = null; app.member = null; document.getElementById('drawer').hidden = true; viewSignIn({ text: 'Signed out.' }); }

// ---------- router ----------
const TITLES = { activity: 'Member activity', upload: 'Upload tracks', home: 'WindWarrior', today: "Today's Forecasts", week: '7 Day Predictor', sessions: 'Sessions', kings: 'Kings', news: 'News', profile: 'My profile', about: 'About' };
async function render() {
  if (!app.user) return viewSignIn();
  if (!app.member) {
    tabs.hidden = true;
    view.innerHTML = '<div class="signin"><img src="assets/logo-sm.png" alt=""><h2>Not a member yet</h2><p class="muted">' + esc(app.user.email) + ' isn’t on the WindWarrior members list. Ask Kev to add you, then sign in again.</p><button class="btn alt" id="so3">Sign out</button></div>';
    document.getElementById('so3').onclick = signOut; return;
  }
  const al = document.getElementById('admLink'); if (al) al.hidden = !WW.isAdmin(app);
  seen();
  tabs.hidden = false;
  if (!app.loadedAt || Date.now() - app.loadedAt > 10 * 60e3) { view.innerHTML = '<p class="loading">Loading forecasts…</p>'; await loadCore(); }
  const h = decodeURIComponent(location.hash.slice(1)) || 'home';
  const [k, ...rest] = h.split('-'), arg = rest.join('-');
  const tab = { spot: 'week', session: 'sessions', wave: 'sessions', edit: 'sessions', king: 'kings', member: 'kings', memberedit: 'kings', day: 'today', log: 'today', upload: 'sessions', newpost: 'news', activity: 'home' }[k] || k;
  tabs.querySelectorAll('a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
  titleEl.textContent = TITLES[tab] || 'WindWarrior';
  try {
    if (k === 'today') viewToday(arg);
    else if (k === 'week') viewWeek();
    else if (k === 'spot') await viewSpot(arg);
    else if (k === 'day') await WW.viewDay(app, view, arg);
    else if (k === 'log') WW.viewLog(app, view, arg);
    else if (k === 'edit') await WW.viewEditLog(app, view, arg);
    else if (k === 'upload') await WW.viewUpload(app, view);
    else if (k === 'sessions') await WW.viewSessions(app, view);
    else if (k === 'session') await WW.viewSession(app, view, arg);
    else if (k === 'wave') await WW.viewWave(app, view, arg);
    else if (k === 'kings') await WW.viewKings(app, view);
    else if (k === 'king') await WW.viewKing(app, view, arg);
    else if (k === 'news') await viewNews();
    else if (k === 'newpost') await viewNewsEdit(arg);
    else if (k === 'activity') await viewActivity();
    else if (k === 'profile') await viewProfile();
    else if (k === 'member') await WW.viewMember(app, view, arg);
    else if (k === 'memberedit') await WW.viewMemberEdit(app, view, arg);
    else if (k === 'about') viewAbout();
    else viewHome();
  } catch (e) { console.error(e); view.innerHTML = '<p class="msg err">Something went wrong: ' + esc(e.message) + '</p>'; }
}

async function onAuth(session) {
  app.user = session ? session.user : null; app.member = null;
  if (app.user) {
    const { data } = await sb.from('members').select('*').eq('email', app.user.email.toLowerCase()).maybeSingle();
    app.member = data || null;
  }
  render();
}

// ---------- events ----------
document.addEventListener('click', e => {
  const b = e.target.closest('[data-pref]');
  if (b) { app.setPref(b.dataset.pref, b.dataset.val); render(); }
});
window.addEventListener('hashchange', () => { document.getElementById('drawer').hidden = true; render(); window.scrollTo(0, 0); });
document.getElementById('menuBtn').onclick = () => { const d = document.getElementById('drawer'); d.hidden = !d.hidden; };
document.getElementById('drawer').onclick = e => { if (e.target.id === 'drawer') e.target.hidden = true; };
document.getElementById('signOut').onclick = signOut;
let last;
sb.auth.onAuthStateChange((ev, session) => { const id = session ? session.user.id : null; if (id === last && ev !== 'SIGNED_IN') return; last = id; setTimeout(() => onAuth(session), 0); });
})();
