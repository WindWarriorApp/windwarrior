// @ts-nocheck
// ww-alerts – WindWarrior condition alerts (Supabase Edge Function). Built by build.sh into index.ts with the app's
// own util.js + forecast.js + alerts-core.js inlined (so ratings and matching are exactly what the app shows).
// Called hourly by pg_cron (job ww-alerts, :25). Sends only when it is alert_config.send_hour (18) in a spot's time zone.
// Safe to call by anyone: nothing is sent twice (alert_sent), no data is returned.
// Secrets: RESEND_API_KEY (Kev enters it in Edge Functions › Secrets). SUPABASE_URL / service key are provided by Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2';

const WW = (() => { const window = {};
/*__WWLIB__*/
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
