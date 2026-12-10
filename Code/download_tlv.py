import http.client
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

BASE = 'https://gisn.tel-aviv.gov.il/ArcGIS/rest/services'
OUT = Path(sys.argv[1])


def get(url, **params):
    params['f'] = params.get('f', 'json')
    for attempt in range(3):
        try:
            with urllib.request.urlopen(f'{url}?{urllib.parse.urlencode(params)}', timeout=120) as r:
                d = json.load(r)
            break
        except (http.client.IncompleteRead, TimeoutError):
            if attempt == 2:
                raise
    if 'error' in d:
        raise RuntimeError(f'{url}: {d["error"]}')
    return d


OUT.mkdir(parents=True, exist_ok=True)
for svc in get(f'{BASE}/OpenData')['services']:
    url = f'{BASE}/{svc["name"]}/{svc["type"]}'
    name = svc['name'].split('/')[-1]
    if (OUT / f'{name}.geojson').exists():
        continue
    layers = get(url)['layers']
    if len(layers) != 1:
        raise RuntimeError(f'{name}: expected 1 layer, found {len(layers)}')
    lyr = layers[0]
    meta = get(f'{url}/{lyr["id"]}')
    n = get(f'{url}/{lyr["id"]}/query', where='1=1', returnCountOnly='true')['count']
    page = min(meta['maxRecordCount'], 500)
    feats = []
    while len(feats) < n:
        d = get(f'{url}/{lyr["id"]}/query', where='1=1', outFields='*', outSR=4326,
                orderByFields=meta['objectIdField'] if 'objectIdField' in meta else 'OBJECTID',
                resultOffset=len(feats), resultRecordCount=page, f='geojson')
        if not d['features']:
            raise RuntimeError(f'{name}: empty page at offset {len(feats)} of {n}')
        feats += d['features']
    if len(feats) != n:
        raise RuntimeError(f'{name}: got {len(feats)} features, expected {n}')
    (OUT / f'{name}.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': feats}, ensure_ascii=False))
    (OUT / f'{name}_layer_meta.json').write_text(json.dumps(meta, ensure_ascii=False, indent=1))
    print(name, n, flush=True)
