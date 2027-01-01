// Push notifications (Kev, 1 Jan 2027): turn on / test / turn off per device, in My profile.
// Android: Chrome straight away. iPhone / iPad: iOS 16.4+, only when opened from the Home Screen icon.
(function () {
const { esc } = WW;
const VAPID_PUBLIC = 'BN_8M1n81H0r8ypB4hhCPLy__zpOHcHv72EaRF4DZG8Gwy15hHUZJdPbY4af72eafcXHsqWpEzIPaPTnXZCJZA8';
const FN = () => WW_CONFIG.supabaseUrl + '/functions/v1/ww-alerts';
const b64u = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const deviceName = () => { const u = navigator.userAgent; return (/iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : 'Browser') + (/CriOS|Chrome/.test(u) ? ' · Chrome' : /Safari/.test(u) ? ' · Safari' : /Firefox/.test(u) ? ' · Firefox' : ''); };

WW.swReady = () => supported() ? navigator.serviceWorker.register('sw.js', { scope: './' }).then(() => navigator.serviceWorker.ready) : Promise.reject(new Error('not supported'));

async function current() { if (!supported()) return null; const r = await navigator.serviceWorker.getRegistration('./'); return r ? r.pushManager.getSubscription() : null; }

WW.viewPushCard = async function (app, box) {
  const render = async (note) => {
    const sub = await current().catch(() => null), { data: mine } = await app.sb.from('push_subs').select('id,device,endpoint').order('id');
    const here = sub && (mine || []).some(x => x.endpoint === sub.endpoint), others = (mine || []).filter(x => !sub || x.endpoint !== sub.endpoint);
    let h = '<h2 style="font-size:20px;margin:0 0 4px">Notifications</h2><p class="small muted" style="margin:0 0 10px">Alerts come as a notification on your phone instead of an email. If you haven’t turned them on, you still get the email.</p>';
    if (!supported() || (isIOS() && !standalone())) {
      h += '<div class="privbox">' + (isIOS() ? '<b>On iPhone, add WindWarrior to your Home Screen first.</b><p class="small" style="margin:4px 0 0">In Safari tap Share → <b>Add to Home Screen</b>, open WindWarrior from the new icon, then come back here to turn notifications on. (Needs iOS 16.4 or later.)</p>'
        : '<b>This browser can’t show notifications.</b><p class="small" style="margin:4px 0 0">Open WindWarrior in Chrome on Android, or from the Home Screen icon on iPhone.</p>') + '</div>';
    } else if (Notification.permission === 'denied') {
      h += '<div class="privbox"><b>Notifications are blocked for WindWarrior on this device.</b><p class="small" style="margin:4px 0 0">Allow them in your phone’s settings for this app (or the site settings in Chrome), then come back here.</p></div>';
    } else if (here) {
      h += '<p class="msg ok">✅ Notifications are on for this device.</p><p style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn alt" id="pTest" type="button">Send me a test</button><button class="btn alt" id="pOff" type="button">Turn off on this device</button></p>';
    } else {
      h += '<p><button class="btn" id="pOn" type="button">Turn on notifications</button></p>';
    }
    if (others.length) h += '<p class="small muted">Also on: ' + esc(others.map(x => x.device || 'another device').join(', ')) + '</p>';
    box.innerHTML = h + '<div id="pMsg2">' + (note || '') + '</div>';
    const on = box.querySelector('#pOn'), off = box.querySelector('#pOff'), test = box.querySelector('#pTest'), msg = t => box.querySelector('#pMsg2').innerHTML = t;
    if (on) on.onclick = async () => {
      on.disabled = true; msg('<p class="msg">Asking your phone…</p>');
      try {
        const perm = await Notification.requestPermission(); if (perm !== 'granted') throw new Error('Notifications weren’t allowed');
        const reg = await WW.swReady();
        const s = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(VAPID_PUBLIC) });
        const j = s.toJSON(), { error } = await app.sb.rpc('ww_push_save', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_device: deviceName() });
        if (error) throw error;
        render('<p class="msg ok">Done – tap “Send me a test” to check.</p>');
      } catch (e) { on.disabled = false; msg('<p class="msg err">' + esc(e.message || e) + '</p>'); }
    };
    if (off) off.onclick = async () => {
      off.disabled = true;
      try { const s = await current(); if (s) { await app.sb.from('push_subs').delete().eq('endpoint', s.endpoint); await s.unsubscribe(); } render('<p class="msg">Notifications are off for this device – alerts will come by email.</p>'); }
      catch (e) { off.disabled = false; msg('<p class="msg err">' + esc(e.message || e) + '</p>'); }
    };
    if (test) test.onclick = async () => {
      test.disabled = true; msg('<p class="msg">Sending…</p>');
      try {
        const { data: { session } } = await app.sb.auth.getSession();
        const r = await fetch(FN(), { method: 'POST', headers: { 'Content-Type': 'text/plain', 'Authorization': 'Bearer ' + session.access_token }, body: JSON.stringify({ test: true }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.error || ('Send failed (' + r.status + ')'));
        msg('<p class="msg ok">Sent to ' + j.sent + ' device' + (j.sent === 1 ? '' : 's') + ' – it should pop up in a few seconds.</p>');
      } catch (e) { msg('<p class="msg err">' + esc(e.message || e) + '</p>'); }
      test.disabled = false;
    };
  };
  await render();
};
// keep the service worker registered on every visit (so a granted subscription stays live)
if (supported()) window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {}); });
})();
