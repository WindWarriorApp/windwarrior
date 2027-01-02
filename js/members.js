// Member profiles (1 Jan 2027): avatars (initials when there's no image), public profile cards, "My profile" editor.
// Public to members: name, avatar, blurb, home breaks, sports, quiver, stats. Private (member_private, own only): weight band, lowest wind.
(function () {
const { esc } = WW;
const SPORT_LABEL = { Windsurf: 'Sail', Kite: 'Kite', Foil: 'Foil', SUP: 'SUP', Surf: 'Surf', ProneFoil: 'Prone foil' };
const QUIVER_KINDS = [['sail', 'Sail (m²)'], ['board', 'Windsurf board (L)'], ['sup', 'SUP board'], ['surf', 'Surfboard'], ['other', 'Other']];
const WEIGHT = ['under 75', '75-90', 'over 90'];
const TINTS = [['#E1F5EE', '#085041'], ['#FAECE7', '#712B13'], ['#EEEDFE', '#3C3489'], ['#E6F1FB', '#0C447C'], ['#FBEAF0', '#72243E'], ['#EAF3DE', '#27500A']];

// ---------- data ----------
WW.loadMembers = async function (app, force) {
  if (app.members && !force && Date.now() - app.members.at < 5 * 60e3) return app.members;
  const { data } = await app.sb.from('members').select('id,name,avatar_url,blurb,home_spots,sports,quiver,role').order('name');
  const list = data || [], paths = list.map(m => /^storage:avatars\//.test(m.avatar_url || '') ? m.avatar_url.slice(16) : null).filter(Boolean);
  const urls = {};
  if (paths.length) {
    const { data: s } = await app.sb.storage.from('avatars').createSignedUrls(paths, 6 * 3600);
    (s || []).forEach(x => { if (x.signedUrl) urls[x.path] = x.signedUrl; });
  }
  list.forEach(m => { const p = /^storage:avatars\//.test(m.avatar_url || '') ? m.avatar_url.slice(16) : null; m.img = p ? urls[p] : null; });
  const byName = {};
  list.forEach(m => { const k = (m.name || '').trim().toLowerCase(); if (k && (!byName[k] || (!byName[k].img && m.img))) byName[k] = m; });
  app.members = { at: Date.now(), list, byName, byId: Object.fromEntries(list.map(m => [m.id, m])) };
  return app.members;
};
WW.memberByName = (app, name) => app.members && app.members.byName[(name || '').trim().toLowerCase()] || null;

// ---------- avatar ----------
function initials(name) {
  const w = String(name || '?').replace(/[^A-Za-z0-9 ]/g, '').trim().split(/\s+/).filter(Boolean);
  return ((w[0] || '?')[0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
}
function tint(name) { let h = 0; for (const c of String(name || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return TINTS[h % TINTS.length]; }
// m = member (or {name}); size px; gold = king ring
WW.avatarHTML = function (m, size, gold) {
  size = size || 40; const name = (m && m.name) || '?', ring = gold ? 'box-shadow:0 0 0 2px #fff,0 0 0 4px #E9B949;' : '';
  const base = 'width:' + size + 'px;height:' + size + 'px;border-radius:50%;flex:none;' + ring;
  if (m && m.img) return '<img src="' + esc(m.img) + '" alt="" style="' + base + 'object-fit:cover;background:#EEF0F4">';
  const [bg, fg] = tint(name);
  return '<span aria-hidden="true" style="' + base + 'display:inline-flex;align-items:center;justify-content:center;background:' + bg + ';color:' + fg + ';font-weight:700;font-size:' + Math.round(size * 0.38) + 'px">' + esc(initials(name)) + '</span>';
};

// ---------- public profile ----------
WW.viewMember = async function (app, el, id, opts) {
  opts = opts || {};
  const M = await WW.loadMembers(app), m = M.byId[id];
  if (!m) { el.innerHTML = '<p class="msg err">Member not found.</p>'; return; }
  const [logs, waves, crowns] = await Promise.all([
    app.sb.from('session_logs').select('id', { count: 'exact', head: true }).eq('rider_name', m.name),
    app.sb.from('waves').select('wave_key', { count: 'exact', head: true }).eq('rider_name', m.name),
    WW.kingsCrowns ? WW.kingsCrowns(app) : {}
  ]);
  const myCrowns = (crowns[(m.name || '').trim().toLowerCase()] || []);
  let h = (opts.embed ? '<h3 class="day-head">RIDER</h3>' : '<p><a href="javascript:history.back()">‹ Back</a></p>') + '<div class="card"><div class="who-row" style="margin-bottom:10px"><span class="av-box">' + WW.avatarHTML(m, 72, myCrowns.length > 0) + '</span>' +
    '<div class="who-text"><h2 style="font-size:22px;margin:0">' + esc(m.name || '') + '</h2><div class="small muted">' +
    esc([(m.home_spots || []).length ? 'Home break: ' + m.home_spots.map(WW.spotName).join(', ') : '', (m.sports || []).map(s => SPORT_LABEL[s] || s).join(' + ')].filter(Boolean).join(' · ')) + '</div></div></div>';
  if (m.blurb) h += '<p style="white-space:pre-line">' + esc(m.blurb) + '</p>';
  const q = Array.isArray(m.quiver) ? m.quiver : [];
  if (q.length) h += '<h3 style="font-size:15px;margin:12px 0 6px">Quiver</h3><div class="chips" style="margin-bottom:6px">' + q.map(x => '<span class="tag">' + esc(((QUIVER_KINDS.find(k => k[0] === x.kind) || [, ''])[1].replace(/ \(.*\)/, '')) + ' ' + (x.size || '')) + '</span>').join('') + '</div>';
  h += '<div class="stats3"><div><span>Sessions</span><b>' + (logs.count || 0) + '</b></div><div><span>Waves</span><b>' + (waves.count || 0) + '</b></div><div><span>Crowns</span><b>' + myCrowns.length + '</b></div></div>';
  if (myCrowns.length) h += '<p class="small muted" style="margin-top:8px">👑 ' + esc(myCrowns.join(' · ')) + ' (this season)</p>';
  if (app.member && app.member.id === m.id) h += '<p style="margin-top:12px"><a class="btn alt" href="#profile">Edit my profile</a></p>';
  else if (WW.isAdmin(app)) h += '<div class="privbox"><b>Admin</b><p style="margin:6px 0"><a class="btn alt" href="#memberedit-' + m.id + '">Edit ' + esc(m.name) + '’s profile</a></p>' + (WW.isSuper(app) ? '<p style="margin:6px 0"><button type="button" class="btn alt" id="admRole" data-to="' + (m.role === 'admin' ? 'member' : 'admin') + '">' + (m.role === 'admin' ? 'Remove admin' : 'Make ' + esc(m.name) + ' an admin') + '</button></p>' : '') + '<label for="admAv">Set ' + esc(m.name) + '’s avatar</label><input id="admAv" type="file" accept="image/*"><div id="admMsg"></div></div>';
  el.innerHTML = h + '</div>';
  const inp = el.querySelector('#admAv');
  if (inp) inp.onchange = async e => {
    const f = e.target.files[0], msg = el.querySelector('#admMsg'); if (!f) return;
    msg.innerHTML = '<p class="msg">Uploading…</p>';
    try { await setAvatar(app, m, f); await WW.viewMember(app, el, id); } catch (x) { msg.innerHTML = '<p class="msg err">' + esc(x.message || x) + '</p>'; }
  };
  const rb = el.querySelector('#admRole');   // super admin only: tap twice to change
  if (rb) rb.onclick = async () => {
    if (!rb.dataset.sure) { rb.dataset.sure = '1'; rb.textContent = 'Tap again to confirm'; return; }
    const msg = el.querySelector('#admMsg'); rb.disabled = true;
    const { error } = await app.sb.rpc('ww_set_role', { p_member: m.id, p_role: rb.dataset.to });
    if (error) { msg.innerHTML = '<p class="msg err">' + esc(error.message) + '</p>'; rb.disabled = false; return; }
    await WW.loadMembers(app, true); await WW.viewMember(app, el, id);
  };
};

// ---------- my profile (editor) ----------
async function resizeAvatar(file) {
  let src; try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) { src = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = URL.createObjectURL(file); }); }
  const S = 512, c = document.createElement('canvas'); c.width = S; c.height = S; const g = c.getContext('2d');
  const s = Math.min(src.width, src.height); g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
  g.drawImage(src, (src.width - s) / 2, (src.height - s) / 2, s, s, 0, 0, S, S);
  return await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.86));
}
WW.viewMemberEdit = async function (app, el, id) {
  if (!WW.isAdmin(app)) { el.innerHTML = '<p class="msg err">Only an admin can edit other members’ profiles.</p>'; return; }
  const M = await WW.loadMembers(app, true), m = M.byId[id];
  if (!m) { el.innerHTML = '<p class="msg err">Member not found.</p>'; return; }
  const q = Array.isArray(m.quiver) ? m.quiver : [], home = new Set(m.home_spots || []), sports = new Set(m.sports || ['Windsurf']);
  const qRow = x => '<div class="qrow"><select class="qk">' + QUIVER_KINDS.map(([k, t]) => '<option value="' + k + '"' + (x.kind === k ? ' selected' : '') + '>' + t + '</option>').join('') +
    '</select><input class="qs" value="' + esc(x.size || '') + '" placeholder="e.g. 4.7 or 86" maxlength="20"><button type="button" class="btn alt small-btn qdel" aria-label="Remove">✕</button></div>';
  el.innerHTML = '<p><a href="#member-' + m.id + '">‹ ' + esc(m.name) + '’s profile</a></p><div class="card"><div class="who-row"><span class="av-box">' + WW.avatarHTML(m, 56) + '</span>' +
    '<div class="who-text"><h2 style="font-size:22px;margin:0">Edit ' + esc(m.name) + '</h2><p class="small muted" style="margin:2px 0 0">Admin edit – their private details (weight, lowest wind) and alerts stay with them.</p></div></div>' +
    '<label for="aBlurb">About (shown to members, 300 characters)</label><textarea id="aBlurb" rows="3" maxlength="300">' + esc(m.blurb || '') + '</textarea>' +
    '<label>Home breaks</label><div class="chips" id="aHome">' + app.spots.map(s => '<button type="button" class="chip' + (home.has(s.name) ? ' on' : '') + '" data-v="' + esc(s.name) + '">' + esc(WW.spotName(s.name)) + '</button>').join('') + '</div>' +
    '<label>Sports</label><div class="chips" id="aSports">' + ['Windsurf', 'Kite', 'Foil', 'SUP', 'Surf', 'ProneFoil'].map(x => '<button type="button" class="chip' + (sports.has(x) ? ' on' : '') + '" data-v="' + x + '">' + SPORT_LABEL[x] + '</button>').join('') + '</div>' +
    '<label>Quiver</label><div id="aQuiver">' + q.map(qRow).join('') + '</div><button type="button" class="btn alt" id="aqAdd">+ Add gear</button>' +
    '<div id="aMsg"></div><p style="margin-top:12px"><button class="btn" id="aSave">Save</button> <a class="btn alt" href="#member-' + m.id + '">Cancel</a></p></div>';
  el.querySelectorAll('#aHome .chip, #aSports .chip').forEach(b => b.onclick = () => b.classList.toggle('on'));
  const box = el.querySelector('#aQuiver'), bind = () => box.querySelectorAll('.qdel').forEach(b => b.onclick = () => b.closest('.qrow').remove()); bind();
  el.querySelector('#aqAdd').onclick = () => { box.insertAdjacentHTML('beforeend', qRow({ kind: 'sail' })); bind(); };
  el.querySelector('#aSave').onclick = async () => {
    const b = el.querySelector('#aSave'), msg = el.querySelector('#aMsg'); b.disabled = true;
    const upd = { blurb: el.querySelector('#aBlurb').value.trim() || null, home_spots: [...el.querySelectorAll('#aHome .chip.on')].map(x => x.dataset.v),
      sports: [...el.querySelectorAll('#aSports .chip.on')].map(x => x.dataset.v),
      quiver: [...box.querySelectorAll('.qrow')].map(r => ({ kind: r.querySelector('.qk').value, size: r.querySelector('.qs').value.trim() })).filter(x => x.size) };
    const { data, error } = await app.sb.from('members').update(upd).eq('id', m.id).select('id');
    b.disabled = false;
    if (error || !data || !data.length) { msg.innerHTML = '<p class="msg err">' + esc(error ? error.message : 'Not saved – no permission') + '</p>'; return; }
    await WW.loadMembers(app, true); location.hash = '#member-' + m.id;
  };
};
async function setAvatar(app, m, file) {
  const blob = await resizeAvatar(file), path = m.id + '/avatar-' + Date.now() + '.jpg';
  const up = await app.sb.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg' }); if (up.error) throw up.error;
  const old = /^storage:avatars\//.test(m.avatar_url || '') ? m.avatar_url.slice(16) : null;
  const { error } = await app.sb.from('members').update({ avatar_url: 'storage:avatars/' + path }).eq('id', m.id); if (error) throw error;
  if (old) await app.sb.storage.from('avatars').remove([old]);
  return await WW.loadMembers(app, true);
}
WW.viewProfileEdit = async function (app, el, regionChips, signOut) {
  const M = await WW.loadMembers(app, true), me = app.member && M.byId[app.member.id];
  if (!me) { el.innerHTML = '<p class="msg err">Your member record wasn’t found.</p>'; return; }
  const { data: priv } = await app.sb.from('member_private').select('*').eq('member_id', me.id).maybeSingle();
  const P = priv || {}, q = Array.isArray(me.quiver) ? me.quiver.slice() : [];
  const spots = app.spots.map(s => s.name), home = new Set(me.home_spots || []), sports = new Set(me.sports || ['Windsurf']);
  const qRow = (x, i) => '<div class="qrow" data-i="' + i + '"><select class="qk">' + QUIVER_KINDS.map(([k, t]) => '<option value="' + k + '"' + (x.kind === k ? ' selected' : '') + '>' + t + '</option>').join('') +
    '</select><input class="qs" value="' + esc(x.size || '') + '" placeholder="e.g. 4.7 or 86" maxlength="20"><button type="button" class="btn alt small-btn qdel" aria-label="Remove">✕</button></div>';
  el.innerHTML = '<div class="card"><div class="who-row">' + '<span id="avBox" class="av-box">' + WW.avatarHTML(me, 72) + '</span>' +
    '<div class="who-text"><h2 style="font-size:22px;margin:0">' + esc(me.name || '') + '</h2><p class="muted small" style="margin:2px 0 0">' + esc(app.user.email) + (me.role === 'super' ? ' · super admin' : me.role === 'admin' ? ' · admin' : '') + ' – your email is not shown to other members</p></div></div>' +
    '<label for="avFile">Avatar / photo</label><input id="avFile" type="file" accept="image/*"><div id="avMsg"></div>' +
    '<label for="pBlurb">About you (shown to members, 300 characters)</label><textarea id="pBlurb" rows="3" maxlength="300">' + esc(me.blurb || '') + '</textarea>' +
    '<label>Home breaks</label><div class="chips" id="pHome">' + spots.map(s => '<button type="button" class="chip' + (home.has(s) ? ' on' : '') + '" data-v="' + esc(s) + '">' + esc(WW.spotName(s)) + '</button>').join('') + '</div>' +
    '<label>Sports</label><div class="chips" id="pSports">' + ['Windsurf', 'Kite', 'Foil', 'SUP', 'Surf', 'ProneFoil'].map(s => '<button type="button" class="chip' + (sports.has(s) ? ' on' : '') + '" data-v="' + s + '">' + SPORT_LABEL[s] + '</button>').join('') + '</div>' +
    '<label>Quiver</label><div id="pQuiver">' + q.map(qRow).join('') + '</div><button type="button" class="btn alt" id="qAdd">+ Add gear</button>' +
    '<div class="privbox"><b>Private – only you can see these</b><p class="small muted" style="margin:2px 0 8px">Used later to tailor ratings and sail suggestions to you.</p>' +
    '<label for="pWeight">Weight band (kg)</label><select id="pWeight"><option value="">Not set</option>' + WEIGHT.map(w => '<option' + (P.weight_band === w ? ' selected' : '') + '>' + w + '</option>').join('') + '</select>' +
    '<label for="pMin">Lowest wind you’ll go out in (kn)</label><input id="pMin" type="number" min="5" max="40" step="1" value="' + (P.min_wind_kn || '') + '"></div>' +
    '<label style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" id="pCrew"' + (P.crew_alerts === false ? '' : ' checked') + ' style="width:auto;min-height:0"> Email me the crew alert when any spot is forecast 5👌🏼</label>' +
    '<div class="privbox" style="margin-top:12px"><b>Crew notifications</b><p class="small muted" style="margin:2px 0 6px">Sent to your phone when notifications are on (below). Nothing between 9pm and 7am – it waits for the morning.</p>' +
    [['nNews', 'notify_news', '📰 New news posts'], ['nSess', 'notify_sessions', '🏄 New sessions from the crew (ridden in the last 48 h, your home coast)'], ['nAll', 'sessions_all_coasts', '   …sessions from every coast, not just mine'], ['nKings', 'notify_kings', '👑 Kings changes – new kings, and when someone takes your crown']]
      .map(([id, k, t]) => '<label style="display:flex;gap:8px;align-items:center;margin:6px 0' + (id === 'nAll' ? ';padding-left:22px' : '') + '"><input type="checkbox" id="' + id + '"' + ((k === 'sessions_all_coasts' ? P[k] === true : P[k] !== false) ? ' checked' : '') + ' style="width:auto;min-height:0"> ' + t.trim() + '</label>').join('') + '</div>' +
    '<div id="pMsg"></div><button class="btn" id="pSave">Save profile</button> <a class="btn alt" href="#member-' + me.id + '">See my profile card</a></div>' +
    '<div class="card" id="pushBox"></div><div class="card" id="alBox"></div>' +
    '<div class="card"><label>Home coast</label>' + regionChips() + '<p class="small muted">Your coast is remembered on this device.</p><button class="btn alt" id="so2">Sign out</button></div>';
  el.querySelectorAll('#pHome .chip, #pSports .chip').forEach(b => b.onclick = () => b.classList.toggle('on'));
  const qBox = el.querySelector('#pQuiver');
  const bindQ = () => qBox.querySelectorAll('.qdel').forEach(b => b.onclick = () => b.closest('.qrow').remove());
  bindQ();
  el.querySelector('#qAdd').onclick = () => { qBox.insertAdjacentHTML('beforeend', qRow({ kind: 'sail' }, qBox.children.length)); bindQ(); };
  el.querySelector('#so2').onclick = signOut;
  if (WW.viewAlerts) WW.viewAlerts(app, el.querySelector('#alBox'), me);
  if (WW.viewPushCard) WW.viewPushCard(app, el.querySelector('#pushBox'));
  el.querySelector('#avFile').onchange = async e => {
    const f = e.target.files[0], msg = el.querySelector('#avMsg'); if (!f) return;
    msg.innerHTML = '<p class="msg">Uploading…</p>';
    try {
      const M2 = await setAvatar(app, me, f); el.querySelector('#avBox').innerHTML = WW.avatarHTML(M2.byId[me.id], 72);
      msg.innerHTML = '<p class="msg ok">Avatar updated.</p>';
    } catch (x) { msg.innerHTML = '<p class="msg err">' + esc(x.message || x) + '</p>'; }
  };
  el.querySelector('#pSave').onclick = async () => {
    const msg = el.querySelector('#pMsg'), b = el.querySelector('#pSave'); b.disabled = true;
    const quiver = [...qBox.querySelectorAll('.qrow')].map(r => ({ kind: r.querySelector('.qk').value, size: r.querySelector('.qs').value.trim() })).filter(x => x.size);
    const upd = { blurb: el.querySelector('#pBlurb').value.trim() || null, home_spots: [...el.querySelectorAll('#pHome .chip.on')].map(x => x.dataset.v),
      sports: [...el.querySelectorAll('#pSports .chip.on')].map(x => x.dataset.v), quiver };
    const mn = parseInt(el.querySelector('#pMin').value, 10);
    const pv = { member_id: me.id, weight_band: el.querySelector('#pWeight').value || null, min_wind_kn: mn >= 5 && mn <= 40 ? mn : null, crew_alerts: el.querySelector('#pCrew').checked, notify_news: el.querySelector('#nNews').checked, notify_sessions: el.querySelector('#nSess').checked, sessions_all_coasts: el.querySelector('#nAll').checked, notify_kings: el.querySelector('#nKings').checked, updated_at: new Date().toISOString() };
    const [r1, r2] = await Promise.all([app.sb.from('members').update(upd).eq('id', me.id), app.sb.from('member_private').upsert(pv)]);
    b.disabled = false;
    const err = r1.error || r2.error;
    msg.innerHTML = err ? '<p class="msg err">' + esc(err.message) + '</p>' : '<p class="msg ok">Profile saved.</p>';
    if (!err) await WW.loadMembers(app, true);
  };
};
})();

// ---------- My alerts (condition alerts, emailed at 6pm spot time by the ww-alerts job) ----------
(function () {
const { esc } = WW, C16 = WW.CARD, SPORT = { Windsurf: 'Sail', SUP: 'SUP', Surf: 'Surf' };
const num = v => { const n = parseFloat(v); return isNaN(n) ? null : n; };
function preview(app, a) {
  const hits = [];
  (a.spots || []).forEach(name => {
    const s = app.spots.find(x => x.name === name), F = app.fc[name + '|wind'] && app.fc[name + '|wind'].data, M = app.fc[name + '|marine'] && app.fc[name + '|marine'].data;
    if (!s || !F) return;
    const days = WW.days(F), d0 = Math.max(0, days.indexOf(WW.isoDay(new Date(), s.tz)));
    for (let d = d0 + 1; d <= d0 + (a.days_ahead || 3) && d < days.length; d++) { const m = WW.alertMatch(a, s, F, M, d); if (m) hits.push(WW.spotName(name) + ' ' + WW.dayLabel(days[d]) + ': ' + WW.alertLine(m)); }
  });
  return hits;
}
WW.viewAlerts = async function (app, box, me) {
  const { data } = await app.sb.from('member_alerts').select('*').eq('member_id', me.id).order('id');
  const list = data || [];
  const item = a => {
    const hits = preview(app, a);
    return '<div class="board" style="margin-bottom:8px"><div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start"><div><b>' + esc(a.name || (a.spots || []).map(WW.spotName).join(', ')) + '</b>' + (a.active ? '' : ' <span class="tag">off</span>') +
      '<div class="small muted">' + esc(SPORT[a.sport] + ' · ' + (a.name ? (a.spots || []).map(WW.spotName).join(', ') + ' · ' : '') + WW.alertSummary(a)) + '</div></div>' +
      '<button class="btn alt small-btn" data-edit="' + a.id + '">Edit</button></div>' +
      '<div class="small" style="margin-top:6px;color:' + (hits.length ? '#13695F' : '#6B7785') + '">' + (hits.length ? '✅ On now: ' + esc(hits.join(' · ')) : 'Nothing lines up in the current forecast') + '</div></div>';
  };
  box.innerHTML = '<h2 style="font-size:20px;margin:0 0 4px">My alerts</h2><p class="small muted" style="margin:0 0 10px">Set the conditions you want. At 6pm (spot time) we check the forecast and let you know when a spot lines up (a notification if you’ve turned them on, otherwise an email) – once per spot and day.</p>' +
    (list.length ? list.map(item).join('') : '<p class="empty">No alerts yet.</p>') + '<div id="alForm"></div><button class="btn" id="alAdd">+ New alert</button>';
  box.querySelector('#alAdd').onclick = () => form({});
  box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => form(list.find(x => x.id === +b.dataset.edit)));

  function form(a) {
    const f = box.querySelector('#alForm'); box.querySelector('#alAdd').hidden = true;
    const sel = new Set(a.spots || []), pick = new Set(a.dirs || []), mode = a.dir_mode || 'best';
    const reg = app.region(), spots = app.spots.slice().sort((x, y) => (x.region === reg ? 0 : 1) - (y.region === reg ? 0 : 1));
    f.innerHTML = '<div class="board"><h3>' + (a.id ? 'Edit alert' : 'New alert') + '</h3>' +
      '<label for="alName">Name (optional)</label><input id="alName" maxlength="60" value="' + esc(a.name || '') + '" placeholder="e.g. Hang Over wave day">' +
      '<label>Spots</label><div class="chips" id="alSpots">' + spots.map(s => '<button type="button" class="chip' + (sel.has(s.name) ? ' on' : '') + '" data-v="' + esc(s.name) + '">' + esc(WW.spotName(s.name)) + '</button>').join('') + '</div>' +
      '<label>Sport</label><div class="chips" id="alSport">' + Object.keys(SPORT).map(k => '<button type="button" class="chip' + ((a.sport || 'Windsurf') === k ? ' on' : '') + '" data-v="' + k + '">' + SPORT[k] + '</button>').join('') + '</div>' +
      '<div style="display:flex;gap:10px"><div style="flex:1"><label for="alWmin">Wind at least (kn)</label><input id="alWmin" type="number" min="0" max="60" value="' + (a.wind_min != null ? a.wind_min : (a.id ? '' : 20)) + '"></div><div style="flex:1"><label for="alWmax">No more than (kn)</label><input id="alWmax" type="number" min="0" max="60" value="' + (a.wind_max != null ? a.wind_max : '') + '" placeholder="no limit"></div></div>' +
      '<p class="small muted" style="margin:4px 0 0">At Hang Over, Temples, Looney Tunes, Thirsty and Kooks this is the local wind (forecast gust), the same as the charts.</p>' +
      '<label>Wind direction</label><div class="chips" id="alMode">' + [['best', 'Spot’s best'], ['good', 'Best + good'], ['pick', 'Pick directions'], ['any', 'Any']].map(([k, t]) => '<button type="button" class="chip' + (mode === k ? ' on' : '') + '" data-v="' + k + '">' + t + '</button>').join('') + '</div>' +
      '<div class="chips" id="alDirs"' + (mode === 'pick' ? '' : ' hidden') + '>' + C16.map(c => '<button type="button" class="chip' + (pick.has(c) ? ' on' : '') + '" data-v="' + c + '" style="min-width:52px;padding:0 8px">' + c + '</button>').join('') + '</div>' +
      '<p class="small muted" style="margin:10px 0 0">Swell settings only apply to ocean breaks – lakes, the river and Thirsty Point are checked on wind and direction only.</p>' + '<div style="display:flex;gap:10px"><div style="flex:1"><label for="alSw">Swell at least (m)</label><input id="alSw" type="number" min="0" max="10" step="0.1" value="' + (a.swell_min != null ? a.swell_min : '') + '" placeholder="any"></div><div style="flex:1"><label for="alPer">Period at least (s)</label><input id="alPer" type="number" min="0" max="25" step="1" value="' + (a.period_min != null ? a.period_min : '') + '" placeholder="any"></div></div>' +
      '<div style="display:flex;gap:10px"><div style="flex:1"><label for="alHrs">For at least (hours, daylight)</label><select id="alHrs">' + [1, 2, 3, 4, 5, 6].map(n => '<option' + ((a.min_hours || 2) === n ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></div>' +
      '<div style="flex:1"><label for="alDays">Look ahead (days)</label><select id="alDays">' + [1, 2, 3, 4, 5, 6].map(n => '<option value="' + n + '"' + ((a.days_ahead || 3) === n ? ' selected' : '') + '>' + (n === 1 ? 'Tomorrow only' : 'Next ' + n + ' days') + '</option>').join('') + '</select></div></div>' +
      '<label style="display:flex;gap:8px;align-items:center;margin-top:12px"><input type="checkbox" id="alOn"' + (a.active === false ? '' : ' checked') + ' style="width:auto;min-height:0"> Alert is on</label>' +
      '<div id="alMsg"></div><div id="alPrev" class="small" style="margin:8px 0"></div><p style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="alSave">Save alert</button><button class="btn alt" id="alCancel" type="button">Cancel</button>' + (a.id ? '<button class="btn alt" id="alDel" type="button">Delete</button>' : '') + '</p></div>';
    const chipsToggle = (id, single) => f.querySelectorAll('#' + id + ' .chip').forEach(b => b.onclick = () => {
      if (single) f.querySelectorAll('#' + id + ' .chip').forEach(x => x.classList.toggle('on', x === b)); else b.classList.toggle('on');
      if (id === 'alMode') f.querySelector('#alDirs').hidden = b.dataset.v !== 'pick';
      showPrev();
    });
    chipsToggle('alSpots'); chipsToggle('alSport', true); chipsToggle('alMode', true); chipsToggle('alDirs');
    const read = () => ({
      member_id: me.id, name: f.querySelector('#alName').value.trim() || null,
      spots: [...f.querySelectorAll('#alSpots .chip.on')].map(x => x.dataset.v), sport: (f.querySelector('#alSport .chip.on') || {}).dataset?.v || 'Windsurf',
      wind_min: num(f.querySelector('#alWmin').value), wind_max: num(f.querySelector('#alWmax').value),
      dir_mode: (f.querySelector('#alMode .chip.on') || {}).dataset?.v || 'best', dirs: [...f.querySelectorAll('#alDirs .chip.on')].map(x => x.dataset.v),
      swell_min: num(f.querySelector('#alSw').value), period_min: num(f.querySelector('#alPer').value),
      min_hours: +f.querySelector('#alHrs').value, days_ahead: +f.querySelector('#alDays').value, active: f.querySelector('#alOn').checked, updated_at: new Date().toISOString()
    });
    const showPrev = () => { const h = preview(app, read()); f.querySelector('#alPrev').innerHTML = h.length ? '<span style="color:#13695F">✅ With the current forecast this would alert: ' + esc(h.join(' · ')) + '</span>' : '<span class="muted">Nothing lines up in the current forecast.</span>'; };
    f.querySelectorAll('input,select').forEach(x => x.oninput = showPrev); showPrev();
    f.querySelector('#alCancel').onclick = () => WW.viewAlerts(app, box, me);
    if (a.id) f.querySelector('#alDel').onclick = async () => { await app.sb.from('member_alerts').delete().eq('id', a.id); WW.viewAlerts(app, box, me); };
    f.querySelector('#alSave').onclick = async () => {
      const v = read(), msg = f.querySelector('#alMsg');
      if (!v.spots.length) { msg.innerHTML = '<p class="msg err">Pick at least one spot.</p>'; return; }
      if (v.dir_mode === 'pick' && !v.dirs.length) { msg.innerHTML = '<p class="msg err">Pick at least one direction.</p>'; return; }
      if (v.wind_min != null && v.wind_max != null && v.wind_max < v.wind_min) { msg.innerHTML = '<p class="msg err">The wind maximum is below the minimum.</p>'; return; }
      const r = a.id ? await app.sb.from('member_alerts').update(v).eq('id', a.id) : await app.sb.from('member_alerts').insert(v);
      if (r.error) { msg.innerHTML = '<p class="msg err">' + esc(r.error.message) + '</p>'; return; }
      WW.viewAlerts(app, box, me);
    };
  }
};
})();
