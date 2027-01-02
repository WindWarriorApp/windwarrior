// Kings leaderboards. King points: each wave 5 + metres/10 + 5 per turn; a session scores its best 3 waves.
// Season = 1 Sep – 30 Apr (Perth calendar); each rider shown once (their best), top 5; private sessions excluded.
(function () {
const { esc, r } = WW;

function period(p) {
  const now = new Date(Date.now() + 8 * 3600e3), Y = now.getUTCFullYear(), M = now.getUTCMonth() + 1;
  if (p === 'season') { const sy = M >= 9 ? Y : Y - 1; return { from: sy + '-09-01', to: (sy + 1) + '-04-30', label: 'Season ' + sy + '/' + String(sy + 1).slice(2) + (M >= 5 && M <= 8 ? ' (last season)' : '') }; }
  if (p === 'month') { const mm = String(M).padStart(2, '0'); return { from: Y + '-' + mm + '-01', to: Y + '-' + mm + '-31', label: now.toLocaleString('en-AU', { month: 'long', timeZone: 'UTC' }) + ' ' + Y }; }
  return { from: '2023-01-01', to: '9999-12-31', label: 'All-time' };
}

function top5(rows) {
  const best = {};
  rows.forEach(x => { if (x.v > 0 && (!best[x.who] || x.v > best[x.who].v)) best[x.who] = x; });
  return Object.values(best).sort((a, b) => b.v - a.v).slice(0, 5);
}

function compute(board, W, S, p) {
  const { from, to } = period(p), inP = d => d && d >= from && d <= to, out = [];
  let lead = '', leader = '';
  if (board.kind !== 'Speed') {
    const waves = W.filter(w => w.break === board.name && inP(w.wave_date));
    const sess = {};
    waves.forEach(w => { const k = w.session_key; const g = sess[k] || (sess[k] = { who: w.rider_name, d: w.wave_date, n: 0, sc: [], top: -1, key: null }); g.n++; const sc = 5 + (+w.metres || 0) / 10 + 5 * (+w.turns || 0); g.sc.push(sc); if (sc > g.top) { g.top = sc; g.key = w.wave_key; } });
    const G = Object.values(sess); G.forEach(g => { g.pts = g.sc.sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0); });
    out.push(['👑 King points (best 3 waves)', top5(G.map(g => ({ who: g.who, v: Math.round(g.pts), d: g.d, txt: Math.round(g.pts) + ' pts · best ' + Math.min(3, g.n) + ' of ' + g.n + ' wave' + (g.n === 1 ? '' : 's'), wk: g.key })))]);
    out.push(['🌊 Most waves in a session', top5(G.map(g => ({ who: g.who, v: g.n, d: g.d, txt: g.n + ' wave' + (g.n === 1 ? '' : 's'), wk: g.key })))]);
    out.push(['📏 Longest wave', top5(waves.map(w => ({ who: w.rider_name, v: +w.metres || 0, d: w.wave_date, txt: r(w.metres) + ' m (' + r(w.secs) + ' s)', wk: w.wave_key })))]);
    out.push(['🔄 Most turns on a wave', top5(waves.map(w => ({ who: w.rider_name, v: +w.turns || 0, d: w.wave_date, txt: (w.turns || 0) + ' turn' + (w.turns === 1 ? '' : 's') + ' (' + r(w.metres) + ' m)', wk: w.wave_key })))]);
    const k = G.sort((a, b) => b.pts - a.pts)[0]; if (k) { lead = '👑 ' + k.who + ' · ' + Math.round(k.pts) + ' pts'; leader = k.who; }
  } else {
    const ss = S.filter(x => x.spot === board.name && !x.private && inP(x.session_date)), kn = v => (+v).toFixed(1) + ' kn';
    const B = (t, f, fmt) => out.push([t, top5(ss.map(x => ({ who: x.rider_name, v: +x[f] || 0, d: x.session_date, txt: fmt(x[f]) })))]);
    B('⚡ Best 500 m', 'best_500m_kn', kn); B('🧭 Nautical mile', 'best_nm_kn', kn); B('⏱️ Best hour', 'best_hour_kn', kn);
    B('🔁 Alpha 500', 'alpha_500_kn', kn); B('🌀 Clean-gybe streak', 'gybe_streak', v => v + ' clean gybes'); B('🏁 Longest run', 'longest_run_m', v => r(v) + ' m');
    const k = ss.slice().sort((a, b) => (b.best_500m_kn || 0) - (a.best_500m_kn || 0))[0]; if (k && k.best_500m_kn) { lead = '⚡ ' + k.rider_name + ' · 500 m ' + kn(k.best_500m_kn); leader = k.rider_name; }
  }
  return { out, lead, leader };
}

async function load(app) {
  if (app.cache.kings) return app.cache.kings;
  const [b, w, s] = await Promise.all([
    app.sb.from('boards').select('*').order('sort'),
    app.sb.from('waves').select('wave_key,rider_name,break,wave_date,session_key,metres,secs,turns,sport').gte('wave_date', '2023-01-01'),
    app.sb.from('track_sessions').select('rider_name,spot,session_date,private,sport,best_500m_kn,best_nm_kn,best_hour_kn,alpha_500_kn,gybe_streak,longest_run_m')
  ]);
  return (app.cache.kings = { boards: b.data || [], W: w.data || [], S: s.data || [] });
}

// Each sport gets its own boards (speed boards are windsurf only), plus two King of Kings groups (Kev 2 Jan 2027):
// Wind = Sail + Foil (wing) + Kite, Surf = SUP + Surf + Prone foil – every craft in the group ranked together.
const SPORT_LABEL = { Windsurf: 'Sail', Foil: 'Foil', Kite: 'Kite', SUP: 'SUP', Surf: 'Surf', ProneFoil: 'Prone foil', WIND: '👑 Wind', SURF: '👑 Surf' };
const GROUP = { WIND: ['Windsurf', 'Foil', 'Kite'], SURF: ['SUP', 'Surf', 'ProneFoil'] };
const SPORTS = ['Windsurf', 'Foil', 'Kite', 'SUP', 'Surf', 'ProneFoil'];
const isGroup = sp => !!GROUP[sp];
// King of Kings titles (Kev 2 Jan 2027): "The High Priest" → "The Wind High Priest"; others get a tag: "King of the Kooks (Wind)". boards.titles.WIND / .SURF override.
const groupTitle = (b, sp) => { const g = sp === 'WIND' ? 'Wind' : 'Surf', t = b.title || ''; return /^The /.test(t) ? 'The ' + g + ' ' + t.slice(4) : t + ' (' + g + ')'; };
const titleOf = (b, sp) => (b.titles && b.titles[sp]) || (isGroup(sp) ? groupTitle(b, sp) : b.title);
const sportsOf = b => (b.sports && b.sports.length ? b.sports : ['Windsurf']).slice().sort((x, y) => SPORTS.indexOf(x) - SPORTS.indexOf(y));
const runs = (b, sp) => isGroup(sp) ? GROUP[sp].some(s => sportsOf(b).includes(s)) : sportsOf(b).includes(sp);
const sportChips = (sp, list) => '<div class="chips" role="group" aria-label="Sport">' + (list || ['WIND', 'SURF'].concat(SPORTS)).map(k => '<button class="chip' + (sp === k ? ' on' : '') + '" data-pref="kingSport" data-val="' + k + '">' + SPORT_LABEL[k] + '</button>').join('') + '</div>';
const bySport = (rows, sp) => rows.filter(x => isGroup(sp) ? GROUP[sp].includes(x.sport || 'Windsurf') : (x.sport || 'Windsurf') === sp);
// Season crowns for profile cards: {riderLower: ['Title (Sport)', ...]} – the King points leader of each board
WW.kingsCrowns = async function (app) {
  const all = await load(app), res = {};
  SPORTS.forEach(sp => {
    const W = bySport(all.W, sp), S = bySport(all.S, sp);
    all.boards.filter(b => sportsOf(b).includes(sp) && b.kind !== 'Speed').forEach(b => {
      const top = compute(b, W, S, 'season').out[0][1][0]; if (!top) return;
      const k = (top.who || '').trim().toLowerCase(); (res[k] = res[k] || []).push(titleOf(b, sp) + (sp !== 'Windsurf' ? ' (' + SPORT_LABEL[sp] + ')' : ''));
    });
  });
  return res;
};
const who = (app, name, size, gold) => {
  const m = WW.memberByName ? WW.memberByName(app, name) : null;
  const av = WW.avatarHTML ? WW.avatarHTML(m || { name }, size, gold) : '';
  return { av, href: m ? '#member-' + m.id : null };
};
WW.viewKings = async function (app, el) {
  if (WW.loadMembers) await WW.loadMembers(app);
  const all = await load(app), sp = app.pref('kingSport', 'Windsurf'), W = bySport(all.W, sp), S = bySport(all.S, sp);
  const boards = all.boards.filter(b => runs(b, sp) && (sp === 'Windsurf' || sp === 'WIND' || b.kind !== 'Speed'));
  let h = '<div class="kings-hero"><h2>' + (isGroup(sp) ? 'King of Kings · ' + (sp === 'WIND' ? 'Wind' : 'Surf') : 'Kings of the breaks') + '</h2><p>' + (isGroup(sp) ? 'Every craft ranked together: ' + GROUP[sp].map(s => SPORT_LABEL[s]).join(', ') + '. ' : '') + 'King points: every wave scores 5 + 1 per 10 m + 5 per turn. A session counts its best 3 waves. Season runs September to April.</p></div>' + sportChips(sp);
  h += boards.map(b => {
    const { lead, leader } = compute(b, W, S, 'all');
    const av = leader ? who(app, leader, 36, true).av : '';
    return '<a class="k-item" href="#king-' + encodeURIComponent(b.name) + '" style="display:flex;align-items:center;gap:12px"><div style="flex:1;min-width:0"><div class="t">' + esc(titleOf(b, sp)) + '</div><div class="d">' + esc(WW.spotName(b.name)) + ' · ' + esc(WW.spotArea(b.name, b.region)) + '</div><div class="lead">' + esc(lead || 'Open – no sessions yet') + '</div></div>' + av + '</a>';
  }).join('');
  el.innerHTML = h;
};

WW.viewKing = async function (app, el, name) {
  if (WW.loadMembers) await WW.loadMembers(app);
  const all = await load(app), boards = all.boards, b0 = boards.find(x => x.name === name);
  const ok = b0 ? ['WIND', 'SURF'].filter(g => runs(b0, g) && (g === 'WIND' || b0.kind !== 'Speed')).concat(sportsOf(b0)) : ['Windsurf'];
  const sp = ok.includes(app.pref('kingSport', 'Windsurf')) ? app.pref('kingSport', 'Windsurf') : ok[0], W = bySport(all.W, sp), S = bySport(all.S, sp);
  const b = boards.find(x => x.name === name); if (!b) { el.innerHTML = '<p class="msg err">Board not found.</p>'; return; }
  const p = app.pref('kingPeriod', 'season'), { out } = compute(b, W, S, p);
  const medal = i => '<span class="m' + (i === 1 ? ' s' : i === 2 ? ' b' : i > 2 ? ' o' : '') + '">' + (i + 1) + '</span>';
  let h = '<p><a href="#kings">‹ Kings</a></p><div class="kings-hero"><div class="small" style="letter-spacing:.1em;text-transform:uppercase;color:#9DB4C4">' + esc(WW.spotFull(b.name)) + '</div><h2>' + esc(titleOf(b, sp)) + (sp !== 'Windsurf' && !isGroup(sp) ? ' · ' + SPORT_LABEL[sp] : '') + '</h2>' + (isGroup(sp) ? '<div class="small" style="color:#E9B949;font-weight:700">👑 King of Kings · ' + (sp === 'WIND' ? 'Wind' : 'Surf') + ' – ' + GROUP[sp].map(s => SPORT_LABEL[s]).join(' + ') + '</div>' : '') + '</div>' + (ok.length > 1 ? sportChips(sp, ok) : '');
  h += '<div class="chips" role="group" aria-label="Period">' + [['season', 'This season'], ['month', 'This month'], ['all', 'All-time']].map(([k, t]) => '<button class="chip' + (p === k ? ' on' : '') + '" data-pref="kingPeriod" data-val="' + k + '">' + t + '</button>').join('') + '</div>';
  h += '<p class="small muted" style="margin:-6px 0 12px">' + esc(period(p).label) + '</p>';
  h += out.map(([t, rows]) => '<div class="board"><h3>' + t + '</h3>' + (rows.length ? rows.map((x, i) => { const u = who(app, x.who, 34, i === 0), href = x.wk ? '#wave-' + encodeURIComponent(x.wk) : u.href, tag = href ? 'a' : 'div';
      return '<' + tag + ' class="place"' + (href ? ' href="' + href + '" style="color:inherit;text-decoration:none"' : '') + '>' + medal(i) + u.av + '<div class="w"><b>' + esc(x.who) + '</b><div class="small muted">' + esc(x.txt) + ' · ' + WW.dmyIso(x.d) + '</div></div></' + tag + '>'; }).join('') : '') +
    Array.from({ length: Math.max(0, 5 - rows.length) }, (_, j) => '<div class="place">' + medal(rows.length + j) + '<div class="w muted">Open</div></div>').join('') + '</div>').join('');
  el.innerHTML = h;
};
})();
