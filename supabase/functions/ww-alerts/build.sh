#!/bin/sh
# Rebuild index.ts from the app's shared code. Re-deploy ww-alerts whenever util.js, forecast.js or alerts-core.js change.
cd "$(dirname "$0")"
python3 - <<'PY'
src=open('main.src.ts').read()
lib=''.join(open('../../../js/'+f).read()+'\n' for f in ['util.js','forecast.js','alerts-core.js'])
open('index.ts','w').write(src.replace('/*__WWLIB__*/',lib))
PY
