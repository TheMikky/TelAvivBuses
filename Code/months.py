"""The video's findings for every month of 2026 with speed data, each month on its own, and their medians.
Prints the tables and writes VIDEO_DIR/months.js (const MONTHS) for web/video.js.

Months cannot be merged into one table: segment ids and direction codes change between months. So each month runs
through base.load_all on its own, with the same timetable day, and only results are compared: city totals, streets
(one street name in one direction, which is stable) and, for the one stretch the video shows, the stretch of each
month with the same start and end points.
March 2026 is left out: its speeds barely dip at rush hour (median speed 14.6 to 16.8 km/h in every hour) and only
10% of the road is always slow, against 20 to 28% in the other months. Until it is clear what happened that month,
it is not a typical month. There are no files for January, August, October and November 2026.
Usage: python months.py. The first run reads the GTFS feed once for each month (a few minutes each), later runs use
Data/cache."""
import json

import numpy as np
import pandas as pd

import base
import pages

MONTHS = {'Feb': 'segs_kph_monthly_Feb2026_wm', 'Apr': 'segs_kph_monthly_Apr2026_wm', 'May': 'segs_kph_monthly_May2026_wm',
          'Jun': 'segs_kph_monthly_Jun2026_wm', 'Jul': 'segs_kph_monthly_Jul2026_wm', 'Sep': 'segs_kph_monthly_Sept2026_wm'}
REF = 'Sep'  # the month the site and the video's map show
H = {h: k for k, h in enumerate(base.HOURS)}
AM, PM = slice(H[7], H[10]), slice(H[15], H[18])
TOP_HOUR = 16  # the hour of the "10 worst streets" finding
BEGIN, HAMASGER, ROKACH, CARL = ('בגין מנחם', 'SW'), ('המסגר', 'NE'), 'רוקח ישראל', ('קרליבך', 'NW')
HAHARASH = [('החרש', 'SW'), ('החרש', 'NE')]
SHOWN = {BEGIN, HAMASGER, CARL, *HAHARASH}  # streets of other findings: the always-slow example is on another street
MATCH_M = 30  # a stretch of another month is the same stretch when its start and end points are this close
SLOW_MIN_BUSES = 500  # candidates for the always-slow example: buses a day on the stretch in the reference month


def ends(t):
    """Start and end points in metres of each segment's longest piece, in the direction of travel."""
    se = [base.to_m([c[0], c[-1]]) for c in (base._along(c, d) for c, d in zip(t.coords, t.dir_text))]
    return np.array([s[0] for s in se]), np.array([s[1] for s in se])


def kph(t, ids, h):
    """Speed of a bus that crosses the segments ids in hour h, as stats().kph in common.js."""
    km, v = t.length_m.values[ids] / 1000, t[base.HOUR_COLS].values[ids, h]
    ok = np.isfinite(v)
    return km[ok].sum() / (km[ok] / v[ok]).sum() if ok.any() else None


def ride(v):
    """Minutes for each departure hour of a ride over steps of base.STEP_M with speeds v (steps x hours). The clock
    moves on as the bus goes, so a step takes the speed of the hour the bus is in. A step without a speed takes the
    average pace of the steps with one in that hour."""
    n = np.isfinite(v).sum(0)
    mean = np.where(n > 0, np.nansum(1 / v, 0) / np.maximum(n, 1), np.nan)
    minutes = []
    for h in range(len(base.HOURS)):
        clock = h
        for k in range(len(v)):
            now = min(int(clock), len(base.HOURS) - 1)
            pace = 1 / v[k, now] if np.isfinite(v[k, now]) else mean[now]
            if not np.isfinite(pace):
                clock = None
                break
            clock += base.STEP_M / 1000 * pace
        minutes.append(None if clock is None else (clock - h) * 60)
    return minutes


def plan(t, routes, paths, A, B, steps=False):
    """The first result of the trip planner (plan in web/trip_planner.js) from A to B: minutes for each departure
    hour, line numbers and length; with steps, also the segment and the point of each step."""
    speed = t[base.HOUR_COLS].values
    groups = {}
    for r, p in paths.items():
        xy = p['xy'][::pages.SNAP_EVERY]
        dist = lambda q: np.hypot((xy[:, 0] - q[0]) * 111320 * np.cos(np.radians(32.08)), (xy[:, 1] - q[1]) * 110540)
        da, db = dist(A), dist(B)
        ka, kb = int(np.argmin(da)), int(np.argmin(db))
        if da[ka] > pages.SNAP_M or db[kb] > pages.SNAP_M or kb <= ka:
            continue
        seg = p['seg'][ka * pages.SNAP_EVERY: kb * pages.SNAP_EVERY + 1]
        kind = p['kind'][ka * pages.SNAP_EVERY: kb * pages.SNAP_EVERY + 1]
        v = np.where(seg[:, None] >= 0, speed[np.maximum(seg, 0)], np.nan)  # steps x hours
        minutes = ride(v)
        if all(m is None for m in minutes):
            continue
        key = tuple(s for i, s in enumerate(seg) if i == 0 or s != seg[i - 1])
        g = groups.setdefault(key, {'minutes': minutes, 'share': (kind == 0).mean(), 'km': len(seg) * base.STEP_M / 1000, 'lines': [], 'seg': seg,
                                         'xy': p['xy'][ka * pages.SNAP_EVERY: kb * pages.SNAP_EVERY + 1]})
        g['lines'].append(routes.loc[r].route_short_name)
    close = lambda a, b: all((x is None) == (y is None) and (x is None or abs(x - y) < pages.MERGE_MIN) for x, y in zip(a['minutes'], b['minutes']))
    solid = lambda g: g['share'] >= pages.TIERS[0]
    options = []
    for g in sorted(groups.values(), key=lambda g: -g['share']):
        if g['share'] < pages.TIERS[1]:
            continue
        o = next((o for o in options if solid(o[0]) == solid(g) and all(close(x, g) for x in o)), None)
        o.append(g) if o else options.append([g])
    names = lambda o: {n for g in o for n in g['lines']}
    o = sorted(options, key=lambda o: (not solid(o[0]), -len(names(o))))[0]
    out = {'minutes': o[0]['minutes'], 'km': o[0]['km'], 'names': sorted(names(o), key=lambda n: (int(''.join(c for c in n if c.isdigit()) or 0), n))}
    if steps:  # the segment (position in t) and the lon/lat of each step, for trends.py
        out['seg'], out['xy'] = o[0]['seg'], o[0]['xy']
    return out


def month(file):
    base.MONTH_FILE = file
    d = base.load_all()
    t, buses, lost = d['t'], d['buses'], d['lost']
    raw = base.load_rows().drop_duplicates(base.KEY).set_index(base.KEY)[base.HOUR_COLS].astype(float)
    lostH = np.nansum(lost, 0) / 60
    worst, ampeak = int(np.argmax(lostH)), int(np.argmax(lostH[:H[12]]))
    speed = t[base.HOUR_COLS].values
    st = t.assign(am=np.nansum(lost[:, AM], 1) / 60, pm=np.nansum(lost[:, PM], 1) / 60, day=t.lost_day / 60,
                  top=np.nansum(lost[:, [H[TOP_HOUR]]], 1) / 60, toplen=np.where(np.isfinite(speed[:, H[TOP_HOUR]]), t.length_m, 0))
    s = st.groupby(['t_rechov', 'dir_text'])[['am', 'pm', 'day', 'top', 'toplen', 'length_m']].sum()
    ids = st.groupby(['t_rechov', 'dir_text']).indices
    morning = s[s.am > s.pm].assign(gap=lambda x: x.am - x.pm).sort_values('gap', ascending=False)
    top = s[s.toplen > 0].sort_values('top', ascending=False).head(10)
    topday = s.sort_values('day', ascending=False).head(10)
    L = t.length_m.sum()
    street = lambda k: {'am': s.loc[k].am, 'pm': s.loc[k].pm, 'ratio': s.loc[k].pm / s.loc[k].am,
                        'byHour': (np.nansum(lost[ids[k]], 0) / 60).tolist()}
    c = ids[CARL]
    carl_kph = [kph(t, c, h) for h in range(len(base.HOURS))]
    return {
        't': t, 'buses': buses, 'raw': raw, 'routes': d['routes'], 'paths': d['paths'],
        'noTrips': d['no_trips'], 'lostDay': lostH.sum(), 'lostH': lostH.tolist(), 'worst': base.HOURS[worst], 'amPeak': base.HOURS[ampeak],
        'fewer': 1 - buses[:, PM].sum() / buses[:, AM].sum(), 'am': np.nansum(lost[:, AM]) / 60, 'pm': np.nansum(lost[:, PM]) / 60,
        'begin': street(BEGIN), 'hamasger': street(HAMASGER), 'haharash': [street(k) for k in HAHARASH],
        'rokachNE': street((ROKACH, 'NE'))['ratio'], 'rokachSW': street((ROKACH, 'SW'))['ratio'],
        'morningStreets': len(morning), 'streets': len(s), 'hamasgerRank': list(morning.index).index(HAMASGER) + 1 if HAMASGER in morning.index else None,
        'morningTop': [f'{n} {dd}' for n, dd in morning.index[:3]],
        'topLen': top.toplen.sum() / s.toplen.sum(), 'topLost': top.top.sum() / s.top.sum(),
        'topDayLen': topday.length_m.sum() / s.length_m.sum(), 'topDayLost': topday.day.sum() / s.day.sum(),
        'carl': {'len': t.length_m.values[c].sum(), 'lost': s.loc[CARL].day, 'kph': carl_kph,
                 'worst': base.HOURS[int(np.nanargmin([np.nan if v is None else v for v in carl_kph]))]},
        'slowLen': t.length_m[t.best_kph < base.CHRONIC_KPH].sum() / L, 'slowN': int((t.best_kph < base.CHRONIC_KPH).sum()),
        'groups': [t.length_m[t.group == g].sum() / L for g in base.GROUPS],
    }


def same_stretch(ref, i, other):
    """Position in the table other of the stretch with the start and end points of stretch i of ref, or None."""
    (a0, a1), (b0, b1) = ends(ref), ends(other)
    d = np.hypot(*(b0 - a0[i]).T) + np.hypot(*(b1 - a1[i]).T)
    d[other.dir_text.values != ref.dir_text.values[i]] = np.inf
    j = int(np.argmin(d))
    return j if d[j] <= 2 * MATCH_M else None


def stretch(m, j):
    """One stretch of a month: hourly speeds, raw speeds below MIN_KPH, fastest and slowest hour, harmonic mean."""
    t = m['t']
    v = t[base.HOUR_COLS].values[j]
    raw = m['raw'].loc[tuple(t.loc[j, base.KEY])].values
    ok = np.isfinite(v)
    return {'id': f'{t.UniqueId[j]}/{t.direction[j]}', 'kph': [None if not o else x for o, x in zip(ok, v)],
            'dropped': [base.HOURS[h] for h, x in enumerate(raw) if 0 < x < base.MIN_KPH], 'best': np.nanmax(v), 'worst': np.nanmin(v),
            'ratio': np.nanmin(v) / np.nanmax(v), 'hmean': ok.sum() / (1 / v[ok]).sum(), 'buses': m['buses'][j].sum(), 'lines': int(t.n_lines[j])}


def main():
    R = {k: month(f) for k, f in MONTHS.items()}
    ref = R[REF]['t']
    pct = lambda x: f'{100 * x:.0f}%'

    print(f'\nTimetable day {base.TIMETABLE_DAY}. Months: {", ".join(R)}. Medians and ranges over the months.\n')
    rows = {k: {'bus-h a day': f"{m['lostDay']:,.0f}", 'worst hour': f"{m['worst']}:00 ({m['lostH'][H[m['worst']]]:.0f})",
                'morning peak': f"{m['amPeak']}:00 ({m['lostH'][H[m['amPeak']]]:.0f})", 'fewer buses 15-18': pct(m['fewer']),
                'more time 15-18': f"+{100 * (m['pm'] / m['am'] - 1):.0f}%", 'Begin SW pm/am': f"{m['begin']['ratio']:.2f}",
                'HaMasger NE pm/am': f"{m['hamasger']['ratio']:.2f}", 'HaHarash SW/NE pm/am': '/'.join(f"{x['ratio']:.2f}" for x in m['haharash']), 'HaMasger rank': m['hamasgerRank'],
                'Rokach NE/SW pm/am': f"{m['rokachNE']:.2f}/{m['rokachSW']:.2f}", 'streets worse am': f"{m['morningStreets']}/{m['streets']}",
                f'top10 at {TOP_HOUR}: len/lost': f"{pct(m['topLen'])}/{pct(m['topLost'])}", 'top10 day: len/lost': f"{pct(m['topDayLen'])}/{pct(m['topDayLost'])}",
                'Carlebach NW bus-h, worst kph': f"{m['carl']['lost']:.1f}, {min(v for v in m['carl']['kph'] if v):.1f} at {m['carl']['worst']}",
                'always slow: n, len': f"{m['slowN']}, {pct(m['slowLen'])}", 'jams only len': pct(m['groups'][1]),
                'routes without trips': pct(m['noTrips'])} for k, m in R.items()}
    print(pd.DataFrame(rows).to_string())
    print('\nBus-hours lost by hour:')
    print(pd.DataFrame({k: np.round(m['lostH']).astype(int) for k, m in R.items()}, index=[f'{h}:00' for h in base.HOURS]).T.to_string())
    print('\nStreets that lose the most more in the morning:', {k: m['morningTop'] for k, m in R.items()})

    # The always-slow example: a busy stretch of the reference month that is slow at its fastest hour and has no rush-hour
    # dip in every month, and no hour dropped for being under MIN_KPH.
    cand = []
    for i in np.flatnonzero((ref.best_kph < base.CHRONIC_KPH).values & (R[REF]['buses'].sum(1) >= SLOW_MIN_BUSES)):
        if (ref.t_rechov[i], ref.dir_text[i]) in SHOWN:
            continue
        per = {}
        for k, m in R.items():
            j = i if k == REF else same_stretch(ref, i, m['t'])
            if j is not None:
                per[k] = stretch(m, j)
        ok = len(per) == len(R) and all(p['best'] < base.CHRONIC_KPH and p['ratio'] >= base.COLLAPSE_RATIO and not p['dropped'] for p in per.values())
        cand.append({'i': i, 'name': ref.t_rechov[i], 'dir': ref.dir_text[i], 'm': round(ref.length_m[i]), 'buses': per[REF]['buses'],
                     'months': len(per), 'fastest': f"{min(p['best'] for p in per.values()):.1f}–{max(p['best'] for p in per.values()):.1f}",
                     'min ratio': round(min(p['ratio'] for p in per.values()), 2), 'dropped': sum(len(p['dropped']) for p in per.values()),
                     'ok': ok, 'per': per})
    cand.sort(key=lambda c: (not c['ok'], -c['buses']))
    print('\nAlways-slow candidates (busiest first; ok = matched in every month, always slow, no rush-hour dip, no hour dropped):')
    print(pd.DataFrame(cand).drop(columns=['i', 'per']).head(12).to_string())
    slow = cand[0]
    if not slow['ok']:
        raise ValueError('No stretch is always slow in every month')
    print(f"\nChosen: {slow['name']} {slow['dir']} {slow['per'][REF]['id']}")
    print(pd.DataFrame({k: {'id': p['id'], 'hmean kph': round(p['hmean'], 1), 'fastest': p['best'], 'slowest': p['worst'],
                            'ratio': round(p['ratio'], 2), 'buses': p['buses'], 'lines': p['lines']} for k, p in slow['per'].items()}).to_string())

    trips = []
    for label, A, B in pages.TRIPS:
        per = {k: plan(m['t'], m['routes'], m['paths'], A, B) for k, m in R.items()}
        trips.append({'label': label, 'per': per})
    print('\nExample trips, minutes: fastest (hour) – slowest (hour)')
    print(pd.DataFrame({tr['label']: {k: f"{min(v for v in p['minutes'] if v):.1f} ({base.HOURS[p['minutes'].index(min(v for v in p['minutes'] if v))]}) – "
                                         f"{max(v for v in p['minutes'] if v):.1f} ({base.HOURS[p['minutes'].index(max(v for v in p['minutes'] if v))]})"
                                      for k, p in tr['per'].items()} for tr in trips}).T.to_string())

    keep = lambda m: {k: v for k, v in m.items() if k not in ('t', 'buses', 'raw', 'routes', 'paths')}
    out = {'months': list(R), 'ref': REF, 'day': base.TIMETABLE_DAY, 'topHour': TOP_HOUR,
           'per': {k: keep(m) for k, m in R.items()},
           'slow': {'id': slow['per'][REF]['id'], 'per': slow['per']},
           'trips': [{'label': tr['label'], 'per': tr['per']} for tr in trips]}
    (base.ROOT / 'Video').mkdir(exist_ok=True)
    (base.ROOT / 'Video' / 'months.js').write_text(
        f'const MONTHS = {json.dumps(out, ensure_ascii=False, default=float, allow_nan=False)};\n', encoding='utf-8')
    print('\nWrote Video/months.js')


if __name__ == '__main__':
    main()
