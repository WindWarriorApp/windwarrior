// Small helpers shared by every screen
const WW = window.WW = {};
WW.CARD = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
WW.dir = d => d == null || isNaN(d) ? '' : WW.CARD[Math.round(((d % 360) + 360) % 360 / 22.5) % 16];
WW.deg = s => { const i = WW.CARD.indexOf(String(s || '').toUpperCase()); return i < 0 ? null : i * 22.5; };
WW.band = k => k < 12 ? '#D64541' : k < 18 ? '#E0A829' : k < 29 ? '#3F9D4A' : '#8E4A2E';
WW.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
WW.r = v => v == null || isNaN(v) ? '–' : Math.round(v);
WW.f1 = v => v == null || isNaN(v) ? '–' : Number(v).toFixed(1);
WW.slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
WW.isAdmin = app => !!(app && app.member && ['admin', 'super'].includes(app.member.role));   // super = Kev (also manages admins)
WW.isSuper = app => !!(app && app.member && app.member.role === 'super');
WW.hands = v => { v = Number(v); if (isNaN(v)) return ''; if (v <= 0) return '🚫'; const f = Math.floor(v); return '👌🏼'.repeat(f) + (v - f >= 0.5 ? '.5' : ''); };
WW.hr = t => { const m = String(t || '').match(/T(\d\d):(\d\d)/); return m ? +m[1] + (+m[2]) / 60 : null; };
WW.hhmm = h => String(Math.floor(h)).padStart(2, '0') + String(Math.round((h % 1) * 60)).padStart(2, '0');
WW.ampm = h => { const H = Math.floor(h), m = Math.round((h - H) * 60); return (H % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (H < 12 ? 'am' : 'pm'); };
// Dates in a spot's own time zone
WW.localParts = (date, tz) => {
  const p = new Intl.DateTimeFormat('en-AU', { timeZone: tz || 'Australia/Perth', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(date));
  const o = {}; p.forEach(x => o[x.type] = x.value); return { y: o.year, m: o.month, d: o.day, H: o.hour === '24' ? '00' : o.hour, M: o.minute };
};
WW.dmy = (date, tz) => { const p = WW.localParts(date, tz); return p.d + '/' + p.m + '/' + p.y; };
WW.isoDay = (date, tz) => { const p = WW.localParts(date, tz); return p.y + '-' + p.m + '-' + p.d; };
WW.dmyIso = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '';
WW.dayLabel = iso => { const d = new Date(iso + 'T12:00:00Z'); return d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).toUpperCase(); };
// Google encoded polyline → [[lat, lon], …]; several tracks may be joined with spaces
WW.decode = str => {
  const out = [];
  String(str || '').split(' ').filter(Boolean).forEach(seg => {
    let i = 0, lat = 0, lon = 0; const pts = [];
    while (i < seg.length) {
      let b, s = 0, r = 0; do { b = seg.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32 && i < seg.length);
      lat += (r & 1) ? ~(r >> 1) : (r >> 1);
      s = 0; r = 0; do { b = seg.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32 && i < seg.length);
      lon += (r & 1) ? ~(r >> 1) : (r >> 1);
      pts.push([lat / 1e5, lon / 1e5]);
    }
    out.push(pts);
  });
  return out;
};
WW.WAVE_COLOURS = ['#2563eb','#f97316','#16a34a','#dc2626','#9333ea','#92400e','#db2777','#0891b2','#65a30d','#475569'];
