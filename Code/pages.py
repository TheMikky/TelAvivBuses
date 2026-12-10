"""Assembles the pages of the Tel Aviv bus speed site. Each page is a small HTML file in FIG_DIR. The code, style
and data that pages share go to FIG_DIR/assets once, so that a browser loads them once for the whole site."""
import hashlib
import html
import json
from pathlib import Path
from urllib.parse import quote

import numpy as np
import pandas as pd

import base
from street_names import STREET_EN

WEB = Path(__file__).parent / 'web'
# File name without extension, and the label in the navigation bar.
PAGES = [('index', 'Overview'), ('delay_map', 'Where time is lost'), ('road_types', 'Slow road or traffic jam?'),
         ('rush_hours', 'Hour by hour'), ('trip_planner', 'When should I leave?')]
# Text for search results and link previews. {{key}} is filled in from META.
DESCRIPTIONS = {
    'index': "Every weekday, Tel Aviv's buses lose about {{lostDay}} bus-hours to slowdowns, against each road's own fastest hour. "
             'Interactive maps of where, when, and why, from the municipality\'s bus speed data ({{month}}) and the national bus timetable.',
    'delay_map': 'Map of where Tel Aviv buses lose time, for any hours of a weekday. Color shows the delay, thickness the number of buses.',
    'road_types': 'Is a Tel Aviv bus road slow all day, or only at rush hour? Every stretch of road sorted into four types.',
    'rush_hours': 'The 30 Tel Aviv streets where buses lose the most time, hour by hour through a weekday.',
    'trip_planner': 'Pick two points on a Tel Aviv bus route and see the ride time for every departure hour of a weekday.',
}
SITE_URL = 'https://themikky.github.io/TelAvivBuses/'  # address where the site is published, ending in "/". Link previews (LinkedIn) need it for the image.
PREVIEW = 'preview.png'  # link preview image in FIG_DIR, 1200 x 630, made by preview_image.py
FAVICON = ('data:image/svg+xml,' + quote('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" '
           'fill="#16150f"/><path d="M6 24l8-9 5 4 7-11" fill="none" stroke="#f29b38" stroke-width="4" stroke-linecap="round" '
           'stroke-linejoin="round"/></svg>'))
SNAP_M = 150  # a line serves A or B when its path passes within this distance
SNAP_EVERY = 5  # path points sent to the browser, in STEP_M steps
TIERS = [0.95, 0.85]  # measured share for a solid result, and for a rough one; below that, no result
GOOD_RATIO = 1.1  # departure hours within 10% of the line's fastest trip count as good
MERGE_MIN = 0.5  # results in the same tier whose travel times differ by less than this at every hour are shown as one
FLAT_MIN = 2  # when the slowest departure is less than this many minutes slower than the fastest, departure time barely matters
# Example trips for the planner: label, A and B as lon/lat. The first one is shown when the page opens.
TRIPS = [('Yigal Alon, southbound', [34.7984, 32.07887], [34.79164, 32.05417]),
         ('HaYarkon, northbound along the sea', [34.76312, 32.06668], [34.77455, 32.09622]),
         ('Namir Road, city centre to the north', [34.79179, 32.07792], [34.7948, 32.12472]),
         ('Central Bus Station to Kaplan', [34.78301, 32.0552], [34.78948, 32.07341])]


def site_data(t, buses, no_trips):
    """The segment data that every page embeds, as columns in the row order of t. no_trips is the share of the
    listed bus routes without a trip on the timetable day."""
    lon, lat = np.vstack([c for pieces in t.pieces for c in pieces]).T
    day = pd.Timestamp(base.TIMETABLE_DAY)
    seg = {'name': t.t_rechov.tolist(), 'dir': t.dir_text.tolist(), 'id': (t.UniqueId + '/' + t.direction).tolist(),
           'street': t.street.tolist(), 'len': t.length_m.round(1).tolist(), 'lines': t.n_lines.tolist(),
           'group': t.group.map(base.GROUPS.index).tolist(), 'buses': buses.astype(int).tolist(),
           'geom': [[np.round(c, 5).tolist() for c in pieces] for pieces in t.pieces],
           'speed': [[None if np.isnan(v) else round(v, 2) for v in row] for row in t[base.HOUR_COLS].values]}
    meta = {'month': base.MONTH_LABEL, 'day': f'{day:%A} {day.day} {day:%B %Y}', 'firstHour': base.HOURS[0],
            'bounds': [[lon.min(), lat.min()], [lon.max(), lat.max()]], 'chronicKph': base.CHRONIC_KPH,
            'collapseRatio': base.COLLAPSE_RATIO, 'noTrips': round(100 * no_trips),
            'lostDay': f'{round(t.lost_day.sum() / 600) * 10:,}'}
    unknown = set(STREET_EN) - set(t.t_rechov)
    if unknown:
        raise ValueError(f'English names for streets that are not in the data: {sorted(unknown)}')
    return {'SEG': seg, 'META': meta, 'NAMES': {n: STREET_EN[n] for n in sorted(set(t.t_rechov)) if n in STREET_EN}}


def planner_data(routes, paths):
    """What the trip planner needs for each bus route: line number, operator, destination, the path points and,
    run-length encoded, the segment and kind of every path step. The path points are in units of 1e-5 degrees
    (about 1 m), as one flat list of lon, lat steps from the previous point; the first step is from 0, 0."""
    out = []
    for r, p in paths.items():
        change = np.flatnonzero(np.diff(np.r_[-9, p['seg']]) | np.diff(np.r_[-9, p['kind']]))
        runs = [[int(p['seg'][a]), int(p['kind'][a]), int(b - a)] for a, b in zip(change, np.r_[change[1:], len(p['seg'])])]
        info = routes.loc[r]
        out.append({'name': info.route_short_name, 'agency': info.agency,
                    'to': info.route_long_name.split('<->')[1].rsplit('-', 1)[0],
                    'xy': np.diff(np.round(p['xy'][::SNAP_EVERY] * 1e5).astype(int), axis=0, prepend=[[0, 0]]).ravel().tolist(),
                    'runs': runs})
    plan = dict(stepM=base.STEP_M, snapEvery=SNAP_EVERY, snapM=SNAP_M, tiers=TIERS, goodRatio=GOOD_RATIO,
                mergeMin=MERGE_MIN, flatMin=FLAT_MIN, trips=TRIPS)
    return {'ROUTES': out, 'PLAN': plan}


def fill(text, meta):
    """text with each {{key}} replaced by meta[key]."""
    for key, value in meta.items():
        text = text.replace('{{' + key + '}}', str(value))
    return text


def asset(name, text):
    """Writes FIG_DIR/assets/name and returns its address for a page. The address changes with the content, so a
    browser never keeps an old copy."""
    (base.FIG_DIR / 'assets').mkdir(exist_ok=True)
    (base.FIG_DIR / 'assets' / name).write_text(text, encoding='utf-8')
    return f'assets/{name}?v={hashlib.sha1(text.encode()).hexdigest()[:10]}'


def script(name, value):
    """JavaScript that sets the global DATA, or adds to it."""
    payload = json.dumps(value, ensure_ascii=False, separators=(',', ':'))
    return f'const DATA = {payload};\n' if name == 'data' else f'Object.assign(DATA, {payload});\n'


def write_site(data, planner, names):
    """Writes the shared assets and the pages in names. data goes to every page, planner only to the trip planner."""
    meta = data['META']
    shared = {'css': [asset('maplibre-gl.css', read_web('vendor/maplibre-gl.css')), asset('site.css', read_web('site.css'))],
              'js': [asset('maplibre-gl.js', read_web('vendor/maplibre-gl.js')), asset('data.js', script('data', data)),
                     asset('common.js', read_web('common.js'))]}
    planner_js = asset('planner.js', script('planner', planner))
    for name in names:
        js = shared['js'] + ([planner_js] if name == 'trip_planner' else []) + [asset(f'{name}.js', read_web(f'{name}.js'))]
        write_page(name, meta, shared['css'], js)


def write_page(name, meta, css, js):
    """Writes FIG_DIR/name.html from web/name.html, linking the given style sheets and scripts."""
    nav = ''.join(f'<a href="{n}.html"{" class=on" if n == name else ""}>{label}</a>' for n, label in PAGES)
    title = 'Tel Aviv bus speeds' if name == 'index' else f'{dict(PAGES)[name]} · Tel Aviv bus speeds'
    desc = html.escape(fill(DESCRIPTIONS[name], meta))
    image = f'{SITE_URL}{PREVIEW}' if (base.FIG_DIR / PREVIEW).exists() else None
    tags = [('og:type', 'website'), ('og:site_name', 'Tel Aviv bus speeds'), ('og:title', title), ('og:description', desc)]
    tags += [('og:url', f'{SITE_URL}{name}.html')] if SITE_URL else []
    tags += [('og:image', image), ('og:image:width', '1200'), ('og:image:height', '630'),
             ('og:image:alt', 'Map of Tel Aviv bus roads colored by time lost at 16:00, the worst hour')] if image else []
    head = ''.join(f'<meta property="{k}" content="{v}">' for k, v in tags)
    head += f'<meta name="twitter:card" content="{"summary_large_image" if image else "summary"}">'
    page = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title><meta name="description" content="{desc}">{head}
<link rel="icon" href="{FAVICON}">
{''.join(f'<link rel="stylesheet" href="{c}">' for c in css)}</head>
<body class="{name}">
<header class="top"><a class="brand" href="index.html">Tel Aviv bus speeds <small>weekdays, {meta['month']}</small></a><nav>{nav}</nav></header>
{fill(read_web(f'{name}.html'), meta)}
<div id="tip" class="tip" hidden></div>
{''.join(f'<script src="{j}"></script>' for j in js)}
</body></html>'''
    (base.FIG_DIR / f'{name}.html').write_text(page, encoding='utf-8')


def read_web(f):
    """Text of a file in the web folder."""
    return (WEB / f).read_text()
