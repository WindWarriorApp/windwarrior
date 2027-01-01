#!/bin/sh
# Rebuild ww-alerts.js (served from GitHub Pages) from the app's shared code, then bump ?v= in the deployed stub:
#   import 'https://windwarriorapp.github.io/windwarrior/supabase/functions/ww-alerts/ww-alerts.js?v=N';
# Re-deploy ww-alerts (Supabase › Edge Functions) whenever util.js, forecast.js, alerts-core.js or main.src.ts change.
cd "$(dirname "$0")"
python3 - <<'PY'
src=open('main.src.ts').read().replace("// @ts-nocheck\n","").replace("npm:@supabase/supabase-js@2","https://esm.sh/@supabase/supabase-js@2.49.4")
lib=''.join(open('../../../js/'+f).read()+'\n' for f in ['util.js','forecast.js','alerts-core.js'])
open('ww-alerts.js','w').write(src.replace('/*__WWLIB__*/',lib))
PY
rm -f index.ts
