"""The video's speed findings over every month with speed data, April 2024 to September 2026, each month on its own.
Speeds only: bus counts need a timetable of the same time, and only the current one (base.TIMETABLE_DAY) is at hand,
so the claims in bus-hours stay with months.py (2026).
Months left out:
- war months (WAR), when streets were nearly empty. Both stand out in the data: the smallest gap between afternoon and
  morning, the least always-slow road and the fastest city at its slowest hour.
- months with more than MAX_MISSING of their hourly speeds missing (October to December 2025): 7 to 14% missing,
  against 1 to 3% in the other months, and hour-to-hour jumps about 70% larger. Noisy hours make a stretch's fastest
  hour too fast and its slowest too slow, which is just what the road types measure.
Streets are one street name in one direction, which is stable across months. A single stretch is matched across months
by its start and end points (months.same_stretch).
Prints the tables and writes VIDEO_DIR/trends.js (const TRENDS) for web/video.js.
Usage: python trends.py, after main.py and months.py. The first run reads every month's GeoJSON once (Data/cache)."""
import contextlib
import io
import json
import re

import numpy as np
import pandas as pd
from scipy.spatial import cKDTree

import base
import months
import pages

H = months.H
AM, PM = months.AM, months.PM
WAR = {'2025-06': 'Israel–Iran war', '2026-03': 'war'}
MAX_MISSING = .05  # a month with a larger share of its hourly speeds missing is left out
MIN_STREET_M = 300  # shorter streets (one direction) are left out of the street counts and the scan
EARLY, LATE = ('2024-04', '2025-03'), ('2025-10', '2026-09')  # the first and the last year of data, for the scan
CHANGE, BEYOND = .1, 5 / 6  # a street changed: its median all-day speed moved by CHANGE or more from the first year to
# the last, and at least BEYOND of the last year's months are outside the whole range of the first year's
MAX_LEN_SPREAD = .5  # streets whose length changes more than this between months (other segments) are left out of the scan
MOST = .9  # "nearly every month": a street slower in the morning (or the afternoon) in at least this share of the months
SLOW_MIN_M = 150  # the always-slow example is at least this long: short stretches are mostly junctions. It must be always
# slow, with no rush-hour dip, in every month in which it can be matched, and be matched in at least MOST of the months
BEGIN, CARL = months.BEGIN, months.CARL
NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
label = lambda k: f'{NAMES[int(k[5:]) - 1]} {k[:4]}'


def files():
    """(yyyy-mm, file stem) of every monthly speed file, in time order."""
    out = []
    for f in base.DATA_DIR.glob('segs_kph_monthly_*.geojson'):
        m, y = re.match(r'segs_kph_monthly_([A-Za-z]+)(\d{4})', f.stem).groups()
        out.append((f'{y}-{NAMES.index(m[:3].title()) + 1:02d}', f.stem))
    return sorted(out)


def table(stem):
    def make():
        base.MONTH_FILE = stem
        with contextlib.redirect_stdout(io.StringIO()):
            return base.segment_table(base.load_rows())
    return base.cached(f'segs_{stem}', make)


def hm(L, v):
    """Length-weighted harmonic mean speed, total km over total hours, over the finite values of v (stretches x hours)."""
    v = np.asarray(v, dtype=float)
    v = v[:, None] if v.ndim == 1 else v
    ok = np.isfinite(v)
    LL = np.broadcast_to(L[:, None], v.shape)
    return LL[ok].sum() / (LL[ok] / v[ok]).sum() if ok.any() else np.nan


def window(L, v):
    """Speed over a window of hours, on the stretches with a speed in every hour of it."""
    ok = np.isfinite(v).all(1)
    return hm(L[ok], v[ok]) if ok.any() else np.nan


def month(t):
    sp, L = t[base.HOUR_COLS].values, t.length_m.values
    out = {'missing': float(np.isnan(sp).mean()), 'cityKph': [hm(L, sp[:, h]) for h in range(len(base.HOURS))],
           'am': window(L, sp[:, AM]), 'pm': window(L, sp[:, PM]),
           'slowLen': L[t.best_kph < base.CHRONIC_KPH].sum() / L.sum(), 'groups': [L[t.group == g].sum() / L.sum() for g in base.GROUPS]}
    out['slowestHour'] = base.HOURS[int(np.nanargmin(out['cityKph']))]
    out['streets'] = {key: {'len': L[idx].sum(), 'am': window(L[idx], sp[idx][:, AM]), 'pm': window(L[idx], sp[idx][:, PM]),
                            'day': hm(L[idx], sp[idx]), 'byHour': [hm(L[idx], sp[idx][:, h]) for h in range(len(base.HOURS))]}
                      for key, idx in t.groupby(['t_rechov', 'dir_text']).indices.items()}
    return out


def matcher(ref, other):
    """For positions of ref: the position in other of the same stretch (start and end points), or None."""
    (a0, a1), (b0, b1) = months.ends(ref), months.ends(other)
    dirs = other.dir_text.values

    def find(i):
        d = np.hypot(*(b0 - a0[i]).T) + np.hypot(*(b1 - a1[i]).T)
        d[dirs != ref.dir_text.values[i]] = np.inf
        j = int(np.argmin(d))
        return j if d[j] <= 2 * months.MATCH_M else None
    return find


def clean(x):
    """x with NaN as None and numpy numbers as Python numbers, for JSON."""
    if isinstance(x, dict):
        return {k: clean(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [clean(v) for v in x]
    if isinstance(x, (float, np.floating)):
        return None if not np.isfinite(x) else float(x)
    if isinstance(x, np.integer):
        return int(x)
    return x


def main():
    pr = lambda *a: print(*a, flush=True)
    pd.set_option('display.width', 250)
    T = {k: table(s) for k, s in files()}
    M = {k: month(t) for k, t in T.items()}
    noisy = {k for k, m in M.items() if m['missing'] > MAX_MISSING and k not in WAR}
    use = [k for k in M if k not in WAR and k not in noisy]
    pr(f'{len(M)} months, {M and list(M)[0]} to {list(M)[-1]}. Left out: war {sorted(WAR)}, noisy {sorted(noisy)}. Used: {len(use)}')

    city = pd.DataFrame({k: {'missing': m['missing'], 'am kph': m['am'], 'pm kph': m['pm'], 'pm slower': 1 - m['pm'] / m['am'],
                             'slowest hour': m['slowestHour'], 'always slow': m['slowLen'], 'jams only': m['groups'][1],
                             'out': 'war' if k in WAR else 'noisy' if k in noisy else ''} for k, m in M.items()}).T
    pr(city.to_string())
    U = {k: M[k] for k in use}

    # Finding 1: the afternoon against the morning, in speed
    begin = {k: m['streets'][BEGIN] for k, m in U.items()}
    pr(f"\nAfternoon slower than morning in {sum(m['pm'] < m['am'] for m in U.values())} of {len(U)} months, by "
       f"{min(1 - m['pm'] / m['am'] for m in U.values()):.1%} to {max(1 - m['pm'] / m['am'] for m in U.values()):.1%}")
    pr('City slowest hour:', pd.Series([m['slowestHour'] for m in U.values()]).value_counts().to_dict())
    pr(f"Begin SW: pm slower in {sum(b['pm'] < b['am'] for b in begin.values())} of {len(begin)}; am {np.median([b['am'] for b in begin.values()]):.1f}, "
       f"pm {np.median([b['pm'] for b in begin.values()]):.1f}; pm/am {min(b['pm'] / b['am'] for b in begin.values()):.2f}–{max(b['pm'] / b['am'] for b in begin.values()):.2f}")

    # Streets slower in the morning (speed): share per month, and the streets that are in every month
    longs = lambda m: {s: v for s, v in m['streets'].items() if v['len'] >= MIN_STREET_M and np.isfinite(v['am']) and np.isfinite(v['pm'])}
    share = {k: np.mean([v['am'] < v['pm'] for v in longs(m).values()]) for k, m in U.items()}
    tally = {}  # street: [months slower in the morning, months with both speeds]
    for m in U.values():
        for s, v in longs(m).items():
            c = tally.setdefault(s, [0, 0]); c[0] += v['am'] < v['pm']; c[1] += 1
    tally = {s: c for s, c in tally.items() if c[1] >= MOST * len(use)}  # streets with both speeds in nearly every month
    am_most = [s for s, (a, n) in tally.items() if a >= MOST * n]
    pm_most = [s for s, (a, n) in tally.items() if n - a >= MOST * n]
    pm_all = [s for s, (a, n) in tally.items() if a == 0]
    exc = sorted(({'street': s, 'months': tally[s][0], 'of': tally[s][1], 'len': np.median([U[k]['streets'][s]['len'] for k in use]),
                   'am': np.median([U[k]['streets'][s]['am'] for k in use if s in U[k]['streets']]),
                   'pm': np.median([U[k]['streets'][s]['pm'] for k in use if s in U[k]['streets']])} for s in am_most),
                 key=lambda e: (-e['months'] / e['of'], -e['len']))
    pr(f"\nStreets of {MIN_STREET_M} m or more slower in the morning: {min(share.values()):.0%}–{max(share.values()):.0%} by month, "
       f"median {np.median(list(share.values())):.0%}. Of {len(tally)} streets: slower in the morning in {MOST:.0%}+ of months: {len(am_most)}; "
       f"in the afternoon: {len(pm_most)}; in the afternoon in every month: {len(pm_all)}")
    pr(pd.DataFrame(exc).round(1).to_string())

    # Finding 2: the scan
    early = [k for k in use if EARLY[0] <= k <= EARLY[1]]
    late = [k for k in use if LATE[0] <= k <= LATE[1]]
    keys = set.intersection(*(set(U[k]['streets']) for k in use))
    rows = []
    for s in keys:
        lens = np.array([U[k]['streets'][s]['len'] for k in use])
        if np.median(lens) < MIN_STREET_M:
            continue
        e = np.array([U[k]['streets'][s]['day'] for k in early])
        l = np.array([U[k]['streets'][s]['day'] for k in late])
        rows.append({'name': s[0], 'dir': s[1], 'm': float(np.median(lens)), 'lenSpread': float((lens.max() - lens.min()) / np.median(lens)),
                     'early': float(np.median(e)), 'late': float(np.median(l)), 'change': float(np.median(l) / np.median(e) - 1),
                     'below': float(np.mean(l < e.min())), 'above': float(np.mean(l > e.max())),
                     'series': [float(U[k]['streets'][s]['day']) for k in use]})
    scan = pd.DataFrame(rows).sort_values('change')
    ok = scan.lenSpread <= MAX_LEN_SPREAD
    slower = scan[ok & (scan.change <= -CHANGE) & (scan.below >= BEYOND - 1e-9)]
    faster = scan[ok & (scan.change >= CHANGE) & (scan.above >= BEYOND - 1e-9)]
    pr(f'\nScan: {len(scan)} streets of {MIN_STREET_M} m or more in all {len(use)} months ({ok.sum()} with a stable length). '
       f'First year {early[0]}..{early[-1]} ({len(early)} months), last year {late[0]}..{late[-1]} ({len(late)} months).')
    pr('Change of all-day speed, quantiles:', scan.change.quantile([.05, .25, .5, .75, .95]).round(3).to_dict())
    cols = ['name', 'dir', 'm', 'lenSpread', 'early', 'late', 'change', 'below', 'above']
    pr(f'Slower ({len(slower)}):'); pr(slower[cols].round(2).to_string())
    pr(f'Faster ({len(faster)}):'); pr(faster[cols].round(2).to_string())
    pr('Near misses:'); pr(scan[~scan.index.isin(slower.index) & ~scan.index.isin(faster.index) & (scan.change.abs() >= CHANGE)][cols].round(2).to_string())

    carl = {k: U[k]['streets'][CARL] for k in use}
    carl_rows = {label(k): {'m': c['len'], 'all day': c['day'], 'slowest hour': np.nanmin(c['byHour'])} for k, c in carl.items()}
    pr('\nCarlebach NW:'); pr(pd.DataFrame(carl_rows).T.round(1).T.to_string())

    # Finding 3: road types, and the always-slow example matched in every month
    pr(f"\nAlways slow (fastest hour < {base.CHRONIC_KPH} km/h): {min(m['slowLen'] for m in U.values()):.0%}–{max(m['slowLen'] for m in U.values()):.0%}, "
       f"median {np.median([m['slowLen'] for m in U.values()]):.0%}. Jams only (slowest hour < {base.COLLAPSE_RATIO} x fastest): "
       f"{min(m['groups'][1] for m in U.values()):.0%}–{max(m['groups'][1] for m in U.values()):.0%}, median {np.median([m['groups'][1] for m in U.values()]):.0%}")
    ref = months.month(months.MONTHS[months.REF])
    rt, rb = ref['t'], ref['buses'].sum(1)
    find = {k: matcher(rt, T[k]) for k in use}
    shown = {BEGIN, CARL} | {e['street'] for e in exc} | set(zip(slower.name, slower.dir)) | set(zip(faster.name, faster.dir)) | set(zip(slower.name, slower.dir)) | set(zip(faster.name, faster.dir))
    cand = []
    for i in np.flatnonzero((rt.best_kph < base.CHRONIC_KPH).values & (rb >= months.SLOW_MIN_BUSES) & (rt.length_m >= SLOW_MIN_M).values):
        if (rt.t_rechov[i], rt.dir_text[i]) in shown:
            continue
        per = {}
        for k in use:
            j = find[k](i)
            if j is None:
                continue
            v = T[k][base.HOUR_COLS].values[j]
            per[k] = {'best': float(np.nanmax(v)), 'worst': float(np.nanmin(v)), 'hmean': float(np.isfinite(v).sum() / np.nansum(1 / v))}
        good = len(per) >= MOST * len(use) and all(p['best'] < base.CHRONIC_KPH and p['worst'] / p['best'] >= base.COLLAPSE_RATIO for p in per.values())
        cand.append({'i': int(i), 'name': rt.t_rechov[i], 'dir': rt.dir_text[i], 'm': round(rt.length_m[i]), 'buses': int(rb[i]),
                     'months': len(per), 'good': good, 'per': per})
    cand.sort(key=lambda c: (not c['good'], -c['buses']))
    pr('\nAlways-slow candidates:'); pr(pd.DataFrame(cand).drop(columns=['per']).head(10).to_string())
    slow = cand[0]
    if not slow['good']:
        raise ValueError('No busy stretch is always slow in every month in which it can be matched')
    slow_id = f"{rt.UniqueId[slow['i']]}/{rt.direction[slow['i']]}"
    pr(f"Chosen: {slow['name']} {slow['dir']} {slow_id}: fastest hour {min(p['best'] for p in slow['per'].values()):.1f}–"
       f"{max(p['best'] for p in slow['per'].values()):.1f}, average {np.median([p['hmean'] for p in slow['per'].values()]):.1f}")

    # Finding 4: the example trips, on the reference month's route, with each month's speeds on the same stretches
    # A step takes the speed of the month's nearest stretch with the same direction within base.NEAR_M, so it does not
    # matter how a month cuts the road into stretches.
    trees = {}
    for k in use:
        t = T[k]
        pts = [(base.resample(base.to_m(c)), i) for i, c in enumerate(t.coords)]
        trees[k] = {}
        for d in set(t.dir_text):
            sel = [(p, i) for p, i in pts if t.dir_text.values[i] == d]
            trees[k][d] = (cKDTree(np.vstack([p for p, _ in sel])), np.concatenate([np.full(len(p), i) for p, i in sel]))
    trips = []
    for name, A, B in pages.TRIPS:
        p = months.plan(rt, ref['routes'], ref['paths'], A, B, steps=True)
        seg, xy = p['seg'], base.to_m(p['xy'])
        per = {}
        for k in use:
            js = np.full(len(seg), -1)
            for d in set(rt.dir_text.values[seg[seg >= 0]]):
                at = np.flatnonzero((seg >= 0) & (rt.dir_text.values[np.maximum(seg, 0)] == d))
                if d not in trees[k]:
                    continue
                tree, owner = trees[k][d]
                dist, n = tree.query(xy[at], distance_upper_bound=base.NEAR_M)
                js[at] = np.where(np.isfinite(dist), owner[np.minimum(n, len(owner) - 1)], -1)
            v = np.where(js[:, None] >= 0, T[k][base.HOUR_COLS].values[np.maximum(js, 0)], np.nan)
            cover = np.isfinite(v).mean()
            per[k] = {'minutes': months.ride(v) if cover >= pages.TIERS[1] else None, 'cover': float(cover)}
        trips.append({'label': name, 'km': p['km'], 'names': p['names'], 'per': per})
    rows = {}
    for tr in trips:
        ok_m = [x['minutes'] for x in tr['per'].values() if x['minutes']]
        lo_ = [min(v for v in m if v) for m in ok_m]
        hi_ = [max(v for v in m if v) for m in ok_m]
        rows[tr['label']] = {'months': len(ok_m), 'cover min': min(x['cover'] for x in tr['per'].values()),
                             'fastest': f'{min(lo_):.1f}–{max(lo_):.1f}', 'slowest': f'{min(hi_):.1f}–{max(hi_):.1f}',
                             'spread median': np.median(np.array(hi_) - np.array(lo_)), 'spread range': f'{min(np.array(hi_) - np.array(lo_)):.1f}–{max(np.array(hi_) - np.array(lo_)):.1f}'}
    pr('\nTrips, minutes:'); pr(pd.DataFrame(rows).T.to_string())

    out = {'months': use, 'labels': [label(k) for k in use], 'war': {label(k): v for k, v in WAR.items()}, 'noisy': [label(k) for k in sorted(noisy)],
           'maxMissing': MAX_MISSING, 'missingOut': [min(M[k]['missing'] for k in noisy), max(M[k]['missing'] for k in noisy)],
           'missingIn': [min(M[k]['missing'] for k in use), max(M[k]['missing'] for k in use)], 'minStreetM': MIN_STREET_M, 'early': [label(early[0]), label(early[-1])], 'late': [label(late[0]), label(late[-1])], 'iqr': scan.change.quantile([.25, .75]).tolist(),
           'nEarly': len(early), 'nLate': len(late), 'change': CHANGE, 'beyond': BEYOND, 'scanned': int(ok.sum()),
           'per': {k: {'am': m['am'], 'pm': m['pm'], 'cityKph': m['cityKph'], 'slowestHour': m['slowestHour'], 'slowLen': m['slowLen'],
                       'groups': m['groups'], 'morningShare': share[k], 'begin': begin[k], 'carl': carl[k]} for k, m in U.items()},
           'streetsMost': len(tally), 'amMost': len(am_most), 'pmMost': len(pm_most), 'pmAll': len(pm_all), 'most': MOST,
           'except': [{'name': e['street'][0], 'dir': e['street'][1], 'am': e['am'], 'pm': e['pm'], 'months': e['months'], 'of': e['of'],
                       } for e in exc],
           'slower': slower.drop(columns='lenSpread').to_dict('records'), 'faster': faster.drop(columns='lenSpread').to_dict('records'),
           'slow': {'id': slow_id, 'per': [slow['per'].get(k) for k in use]},
           'trips': trips}
    (base.ROOT / 'Video' / 'trends.js').write_text(
        f'const TRENDS = {json.dumps(clean(out), ensure_ascii=False, allow_nan=False)};\n', encoding='utf-8')
    pr('\nWrote Video/trends.js')


if __name__ == '__main__':
    main()
