# WW Track Cruncher (Google Apps Script)

Every 5 minutes it picks up uploads marked "Waiting" in Supabase, crunches them and writes
track_sessions, waves, GPS session_logs, upload_results and the upload status.

Setup (once):
1. Supabase → Project Settings → API Keys → Secret keys → create one named `cruncher`.
2. Apps Script project → Project Settings → Script properties → `SUPABASE_SECRET` = that key.
   The key never goes in this file, the app or GitHub.
3. Paste `WW_Track_Cruncher.gs` over the old code, save.
4. Run `selfTest` (reads only), then `setupTriggers`.
5. Old properties GLIDE_TOKEN and SHARED_KEY can be deleted; the old web-app deployment is no longer used.
