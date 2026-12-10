"""Exploration: how much of each bus route's path through the measured area has speed data for that route.
Uses base.route_paths: each route's GTFS shape between its first and last point with its own speed data."""
import numpy as np
import pandas as pd

import base

rows = base.load_rows()
t = base.segment_table(rows)
route_ids = {r for routes in t.routes for r in routes}
routes, _ = base.cached(f'gtfs_{base.MONTH_FILE}_{base.TIMETABLE_DAY}', lambda: base.load_gtfs(route_ids))
paths = base.route_paths(t, rows, routes)
o = pd.DataFrame([{'route_id': r, 'span_km': len(p['kind']) * base.STEP_M / 1000,
                   **{name: np.mean(p['kind'] == k) for k, name in enumerate(['measured', 'short_gap', 'long_gap'])}}
                  for r, p in paths.items()])
print(f'routes with a GTFS shape: {len(routes)}, with own speed data along the shape: {len(o)}')
print('measured share quantiles:', o.measured.quantile([.1, .25, .5, .75, .9]).round(2).to_dict())
print('share of routes measured >= 0.95 / 0.85:', [round((o.measured >= c).mean(), 2) for c in (.95, .85)])
w = o.span_km / o.span_km.sum()
print('length-weighted shares:', {c: round((o[c] * w).sum(), 3) for c in ['measured', 'short_gap', 'long_gap']})
