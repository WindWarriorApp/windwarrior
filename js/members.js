// Member profiles (1 Jan 2027): avatars (initials when there's no image), public profile cards, "My profile" editor.
// Public to members: name, avatar, blurb, home breaks, sports, quiver, stats. Private (member_private, own only): weight band, lowest wind.
(function () {
const { esc } = WW;
const SPORT_LABEL = { Windsurf: 'Sail', SUP: 'SUP', Surf: 'Surf' };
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
WW.viewMember = async function (app, el, id) {
  const M = await WW.loadMembers(app), m = M.byId[id];
  if (!m) { el.innerHTML = '<p class="msg err">Member not found.</p>'; return; }
  const [logs, waves, crowns] = await Promise.all([
    app.sb.from('session_logs').select('id', { count: 'exact', head: true }).eq('rider_name', m.name),
    app.sb.from('waves').select('wave_key', { count: 'exact', head: true }).eq('rider_name', m.name),
    WW.kingsCrowns ? WW.kingsCrowns(app) : {}
  ]);
  const myCrowns = (crowns[(m.name || '').trim().toLowerCase()] || []);
  let h = '<p><a href="javascript:history.back()">‹ Back</a></p><div class="card"><div style="display:flex;align-items:center;gap:14px;margin-bottom:10px">' + WW.avatarHTML(m, 72, myCrowns.length > 0) +
    '<div><h2 style="font-size:22px;margin:0">' + esc(m.name || '') + '</h2><div class="small muted">' +
    esc([(m.home_spots || []).length ? 'Home break: ' + m.home_spots.map(WW.spotName).join(', ') : '', (m.sports || []).map(s => SPORT_LABEL[s] || s).join(' + ')].filter(Boolean).join(' · ')) + '</div></div></div>';
  if (m.blurb) h += '<p style="white-space:pre-line">' + esc(m.blurb) + '</p>';
  const q = Array.isArray(m.quiver) ? m.quiver : [];
  if (q.length) h += '<h3 style="font-size:15px;margin:12px 0 6px">Quiver</h3><div class="chips" style="margin-bottom:6px">' + q.map(x => '<span class="tag">' + esc(((QUIVER_KINDS.find(k => k[0] === x.kind) || [, ''])[1].replace(/ \(.*\)/, '')) + ' ' + (x.size || '')) + '</span>').join('') + '</div>';
  h += '<div class="stats3"><div><span>Sessions</span><b>' + (logs.count || 0) + '</b></div><div><span>Waves</span><b>' + (waves.count || 0) + '</b></div><div><span>Crowns</span><b>' + myCrowns.length + '</b></div></div>';
  if (myCrowns.length) h += '<p class="small muted" style="margin-top:8px">👑 ' + esc(myCrowns.join(' · ')) + ' (this season)</p>';
  if (app.member && app.member.id === m.id) h += '<p style="margin-top:12px"><a class="btn alt" href="#profile">Edit my profile</a></p>';
  else if (app.member && app.member.role === 'admin') h += '<div class="privbox"><b>Admin</b><label for="admAv">Set ' + esc(m.name) + '’s avatar</label><input id="admAv" type="file" accept="image/*"><div id="admMsg"></div></div>';
  el.innerHTML = h + '</div>';
  const inp = el.querySelector('#admAv');
  if (inp) inp.onchange = async e => {
    const f = e.target.files[0], msg = el.querySelector('#admMsg'); if (!f) return;
    msg.innerHTML = '<p class="msg">Uploading…</p>';
    try { await setAvatar(app, m, f); await WW.viewMember(app, el, id); } catch (x) { msg.innerHTML = '<p class="msg err">' + esc(x.message || x) + '</p>'; }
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
  el.innerHTML = '<div class="card"><div style="display:flex;align-items:center;gap:14px">' + '<span id="avBox">' + WW.avatarHTML(me, 72) + '</span>' +
    '<div><h2 style="font-size:22px;margin:0">' + esc(me.name || '') + '</h2><p class="muted small" style="margin:2px 0 0">' + esc(app.user.email) + (me.role === 'admin' ? ' · admin' : '') + ' – your email is not shown to other members</p></div></div>' +
    '<label for="avFile">Avatar / photo</label><input id="avFile" type="file" accept="image/*"><div id="avMsg"></div>' +
    '<label for="pBlurb">About you (shown to members, 300 characters)</label><textarea id="pBlurb" rows="3" maxlength="300">' + esc(me.blurb || '') + '</textarea>' +
    '<label>Home breaks</label><div class="chips" id="pHome">' + spots.map(s => '<button type="button" class="chip' + (home.has(s) ? ' on' : '') + '" data-v="' + esc(s) + '">' + esc(WW.spotName(s)) + '</button>').join('') + '</div>' +
    '<label>Sports</label><div class="chips" id="pSports">' + ['Windsurf', 'SUP', 'Surf'].map(s => '<button type="button" class="chip' + (sports.has(s) ? ' on' : '') + '" data-v="' + s + '">' + SPORT_LABEL[s] + '</button>').join('') + '</div>' +
    '<label>Quiver</label><div id="pQuiver">' + q.map(qRow).join('') + '</div><button type="button" class="btn alt" id="qAdd">+ Add gear</button>' +
    '<div class="privbox"><b>Private – only you can see these</b><p class="small muted" style="margin:2px 0 8px">Used later to tailor ratings and sail suggestions to you.</p>' +
    '<label for="pWeight">Weight band (kg)</label><select id="pWeight"><option value="">Not set</option>' + WEIGHT.map(w => '<option' + (P.weight_band === w ? ' selected' : '') + '>' + w + '</option>').join('') + '</select>' +
    '<label for="pMin">Lowest wind you’ll go out in (kn)</label><input id="pMin" type="number" min="5" max="40" step="1" value="' + (P.min_wind_kn || '') + '"></div>' +
    '<div id="pMsg"></div><button class="btn" id="pSave">Save profile</button> <a class="btn alt" href="#member-' + me.id + '">See my profile card</a></div>' +
    '<div class="card"><label>Home coast</label>' + regionChips() + '<p class="small muted">Your coast is remembered on this device.</p><button class="btn alt" id="so2">Sign out</button></div>';
  el.querySelectorAll('#pHome .chip, #pSports .chip').forEach(b => b.onclick = () => b.classList.toggle('on'));
  const qBox = el.querySelector('#pQuiver');
  const bindQ = () => qBox.querySelectorAll('.qdel').forEach(b => b.onclick = () => b.closest('.qrow').remove());
  bindQ();
  el.querySelector('#qAdd').onclick = () => { qBox.insertAdjacentHTML('beforeend', qRow({ kind: 'sail' }, qBox.children.length)); bindQ(); };
  el.querySelector('#so2').onclick = signOut;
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
    const pv = { member_id: me.id, weight_band: el.querySelector('#pWeight').value || null, min_wind_kn: mn >= 5 && mn <= 40 ? mn : null, updated_at: new Date().toISOString() };
    const [r1, r2] = await Promise.all([app.sb.from('members').update(upd).eq('id', me.id), app.sb.from('member_private').upsert(pv)]);
    b.disabled = false;
    const err = r1.error || r2.error;
    msg.innerHTML = err ? '<p class="msg err">' + esc(err.message) + '</p>' : '<p class="msg ok">Profile saved.</p>';
    if (!err) await WW.loadMembers(app, true);
  };
};
})();
