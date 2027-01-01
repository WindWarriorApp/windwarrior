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
    const subj = fresh.length === 1 ? '🌬️ ' + WW.spotName(fresh[0].spot) + ' lines up ' + niceDay(fresh[0].day).split(' ')[0] : '🌬️ ' + fresh.length + ' sessions line up for you';
    const rows = fresh.map(x => row(x.spot, x.day, x.line, '<div style="color:#6B7785;font-size:13px;margin-top:2px">' + esc((x.a.name ? x.a.name + ' – ' : '') + WW.alertSummary(x.a)) + '</div>')).join('') +
      (still.length ? '<p style="color:#6B7785;font-size:13px;margin:6px 0 0">Still on from earlier alerts: ' + esc(still.map(x => WW.spotName(x.spot) + ' ' + niceDay(x.day).split(' ')[0]).join(', ')) + '</p>' : '');
    const text = fresh.map(x => WW.spotFull(x.spot) + ' – ' + niceDay(x.day) + ': ' + x.line).join('\n') + '\n\n' + APP;
    try {
      const pushed = subsOf(mid).length ? await pushMember(sb, subsOf(mid), { title: subj, body: fresh.slice(0, 3).map(x => WW.spotName(x.spot) + ' ' + niceDay(x.day).split(' ')[0] + ': ' + x.line).join('\n') + (fresh.length > 3 ? '\n+' + (fresh.length - 3) + ' more' : ''),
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
      const subj = '🔥 5👌🏼 ' + (hits.length === 1 ? WW.spotName(hits[0].spot) + ' ' + niceDay(hits[0].day).split(' ')[0] : hits.length + ' five-star sessions') + ' – WindWarrior crew alert';
      const rows = hits.map(x => x.spot === 'Down Winder' ? row('Hang Over', x.day, '🏁 Down Winder · ' + x.line) : row(x.spot, x.day, '5👌🏼 · ' + x.line)).join('');
      const text = hits.map(x => x.spot + ' – ' + niceDay(x.day) + ': ' + x.line).join('\n') + '\n\n' + APP;
      let okAny = false;
      for (const mem of members || []) {
        if (off.has(mem.id) || !allow(mem.email)) continue;
        try {
          const pushed = subsOf(mem.id).length ? await pushMember(sb, subsOf(mem.id), { title: subj, body: hits.slice(0, 3).map(x => (x.spot === 'Down Winder' ? 'Down Winder' : WW.spotName(x.spot)) + ' ' + niceDay(x.day).split(' ')[0] + ': ' + x.line).join('\n'),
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
