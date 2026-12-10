"""Shared loading and per-segment metrics for the Tel Aviv bus speed site."""
import hashlib
import json
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / 'Data'
GTFS_ZIP = DATA_DIR / 'GTFS' / 'israel-public-transportation.zip'
CACHE_DIR = DATA_DIR / 'cache'
FIG_DIR = ROOT / 'Figures_v2'  # the version before 2026-12-02 is in Figures
HOURS = list(range(6, 21))
HOUR_COLS = [f'weekday_{h}' for h in HOURS]
KEY = ['UniqueId', 'direction']
# One month only: direction codes and segment ids are not stable across months, so months cannot be combined.
MONTH_FILE = 'segs_kph_monthly_Sept2026_wm'
MONTH_LABEL = 'September 2026'
# The day whose scheduled trips are counted: a Tuesday inside the GTFS feed. Not 8 December 2026, which is in Hanukkah
# week, when the feed runs about 7% fewer trips than in the weeks after it.
TIMETABLE_DAY = '20261215'
MIN_KPH = 2  # speeds below this count as missing
CHRONIC_KPH = 15  # fastest hour below this: always slow
COLLAPSE_RATIO = 0.5  # slowest hour below this fraction of the fastest hour: collapses at peak
GROUPS = ['Neither', 'Collapses at peak', 'Always slow', 'Always slow and collapses']
STEP_M = 10  # resampling step along route paths and segments
NEAR_M = 25  # a route path step takes the speed of a segment listing that route within this distance
SHORT_GAP_M = 100  # gaps up to this length (mostly junctions) take the speed of the segment before them


def cached(name, make):
    """The result of make(), stored in CACHE_DIR under name. Delete the file to build it again."""
    f = CACHE_DIR / f'{name}.pkl'
    if not f.exists():
        CACHE_DIR.mkdir(exist_ok=True)
        pd.to_pickle(make(), f)
    return pd.read_pickle(f)


def _length_m(coords):
    lon, lat = np.radians(np.array(coords)).T
    a = np.sin(np.diff(lat) / 2) ** 2 + np.cos(lat[:-1]) * np.cos(lat[1:]) * np.sin(np.diff(lon) / 2) ** 2
    return float(6371000 * 2 * np.arcsin(np.sqrt(a)).sum())


def _along(coords, dir_text):
    """The coords ordered so that the line runs toward dir_text (NE, SW, NW or SE)."""
    c = np.asarray(coords)
    toward = np.array([1 if 'E' in dir_text else -1, 1 if 'N' in dir_text else -1])
    return coords if (c[-1] - c[0]) @ toward >= 0 else coords[::-1]


def load_rows():
    """One row per GeoJSON feature of MONTH_FILE."""
    rows = []
    for f in json.loads((DATA_DIR / f'{MONTH_FILE}.geojson').read_text(encoding='utf-8'))['features']:
        c = f['geometry']['coordinates']
        rows.append({**f['properties'], 'coords': c, 'length_m': _length_m(c)})
    rows = pd.DataFrame(rows)
    if rows.groupby(KEY)[HOUR_COLS].nunique(dropna=False).max().max() != 1:
        raise ValueError('Rows of one segment have different speeds')
    return rows


def segment_table(rows):
    """One row per segment, in KEY order. Length and geometry come from the segment's longest piece, routes from all
    its pieces: pieces of one segment can list different routes. Speeds below MIN_KPH count as missing. Segments
    without a valid speed in any hour are left out. Line pieces run in the direction of travel."""
    seg = rows.sort_values('length_m', kind='stable').drop_duplicates(KEY, keep='last').set_index(KEY)
    seg['routeList'] = rows.groupby(KEY).routeList.agg(lambda s: ','.join(sorted({r for x in s.dropna() for r in x.split(',') if r})))
    seg['pieces'] = rows.assign(g=rows.coords.map(json.dumps)).drop_duplicates(KEY + ['g']).groupby(KEY).coords.agg(list)
    speeds = seg[HOUR_COLS]
    t = seg[['t_rechov', 'dir_text', 'routeList', 'length_m', 'coords', 'pieces']].join(speeds.where(speeds >= MIN_KPH))
    empty = t[HOUR_COLS].isna().all(axis=1)
    if empty.any():
        print(f'{MONTH_FILE}: left out {empty.sum()} segments without a valid speed in any hour')
        t = t[~empty].copy()
    t['pieces'] = [[_along(c, d) for c in p] for p, d in zip(t.pieces, t.dir_text)]
    t['routes'] = t.routeList.fillna('').str.split(',').map(lambda r: [x for x in r if x])
    hours = t[HOUR_COLS]
    t['best_kph'], t['worst_kph'] = hours.max(axis=1), hours.min(axis=1)
    t['best_hour'] = hours.idxmax(axis=1).str.removeprefix('weekday_').astype(int)
    t['worst_hour'] = hours.idxmin(axis=1).str.removeprefix('weekday_').astype(int)
    t['ratio'] = t.worst_kph / t.best_kph
    slow, collapse = t.best_kph < CHRONIC_KPH, t.ratio < COLLAPSE_RATIO
    t['group'] = np.select([slow & collapse, slow, collapse], GROUPS[:0:-1], GROUPS[0])
    t['street'] = t.groupby(['t_rechov', 'dir_text']).ngroup()  # one street name in one direction of travel
    return t.sort_index().reset_index()


def to_m(lonlat):
    """Lon/lat to local metres around Tel Aviv."""
    lonlat = np.asarray(lonlat, dtype=float)
    return np.c_[(lonlat[:, 0] - 34.78) * 111320 * np.cos(np.radians(32.08)), (lonlat[:, 1] - 32.08) * 110540]


def from_m(xy):
    return np.c_[xy[:, 0] / (111320 * np.cos(np.radians(32.08))) + 34.78, xy[:, 1] / 110540 + 32.08]


def resample(xy, step=STEP_M):
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]
    s = np.arange(0, d[-1] + step, step)
    return np.c_[np.interp(s, d, xy[:, 0]), np.interp(s, d, xy[:, 1])]


def load_gtfs(route_ids):
    """GTFS data for the given route ids. Returns the routes, with agency name and the lon/lat points of each
    route's most common shape, and the stop times of their trips that run on TIMETABLE_DAY: trip, route,
    distance along the shape in metres and departure time in seconds after midnight."""
    z = zipfile.ZipFile(GTFS_ZIP)
    routes = pd.read_csv(z.open('routes.txt'), dtype=str).set_index('route_id')
    agency = pd.read_csv(z.open('agency.txt'), dtype=str).set_index('agency_id').agency_name
    trips = pd.read_csv(z.open('trips.txt'), usecols=['route_id', 'service_id', 'trip_id', 'shape_id'], dtype=str).dropna()
    trips = trips[trips.route_id.isin(route_ids)]
    shape_of = trips.groupby('route_id').shape_id.agg(lambda s: s.value_counts().index[0])
    pts = pd.concat(c[c.shape_id.isin(set(shape_of))] for c in pd.read_csv(
        z.open('shapes.txt'), dtype={'shape_id': str}, chunksize=2_000_000))
    by_shape = {k: g.sort_values('shape_pt_sequence')[['shape_pt_lon', 'shape_pt_lat']].values for k, g in pts.groupby('shape_id')}
    routes = routes.loc[shape_of.index]
    routes['agency'] = routes.agency_id.map(agency)
    routes['shape'] = shape_of.map(by_shape)

    cal = pd.read_csv(z.open('calendar.txt'), dtype=str).set_index('service_id')
    weekday = pd.Timestamp(TIMETABLE_DAY).day_name().lower()
    running = cal.index[(cal[weekday] == '1') & (cal.start_date <= TIMETABLE_DAY) & (cal.end_date >= TIMETABLE_DAY)]
    route_of = trips[trips.service_id.isin(running)].set_index('trip_id').route_id
    st = pd.concat(c[c.trip_id.isin(route_of.index)] for c in pd.read_csv(
        z.open('stop_times.txt'), usecols=['trip_id', 'departure_time', 'shape_dist_traveled'],
        dtype={'trip_id': str, 'departure_time': str}, chunksize=2_000_000))
    hms = st.departure_time.str.split(':', expand=True).astype(int)
    stop_times = pd.DataFrame({'trip_id': st.trip_id, 'route_id': st.trip_id.map(route_of),
                               'dist': st.shape_dist_traveled, 'sec': hms[0] * 3600 + hms[1] * 60 + hms[2]})
    return routes, stop_times


def route_paths(t, rows, routes):
    """For each GTFS route listed in the month: its path at STEP_M steps from the first to the last point with
    its own speed data, the position in t of the segment that gives each step its speed, each step's kind
    (0 measured, 1 short gap filled from the segment before it, 2 long gap with segment -1), the shape step
    at which the path starts and the shape length in metres."""
    pos = pd.Series(t.index, index=pd.MultiIndex.from_frame(t[KEY]))
    own = {}
    for key, rl, c in zip(rows[KEY].itertuples(index=False, name=None), rows.routeList.fillna(''), rows.coords):
        if key not in pos:  # a segment left out by segment_table
            continue
        pts = resample(to_m(c))
        for r in filter(None, rl.split(',')):
            own.setdefault(r, []).append((pts, pos[key]))
    paths = {}
    for r, shape in routes['shape'].items():
        xy = resample(to_m(shape))
        shape_m = (len(xy) - 1) * STEP_M
        pts, seg = np.vstack([p for p, _ in own[r]]), np.concatenate([np.full(len(p), i) for p, i in own[r]])
        d, k = cKDTree(pts).query(xy, distance_upper_bound=NEAR_M)
        step_seg = np.where(np.isfinite(d), seg[np.minimum(k, len(seg) - 1)], -1)
        if (step_seg < 0).all():
            continue
        i, j = np.flatnonzero(step_seg >= 0)[[0, -1]]
        step_seg, xy = step_seg[i:j + 1], xy[i:j + 1]
        kind = np.where(step_seg >= 0, 0, 2)
        edges = np.flatnonzero(np.diff(np.r_[0, step_seg < 0, 0]))
        for a, b in zip(edges[::2], edges[1::2]):
            if (b - a) * STEP_M <= SHORT_GAP_M:
                step_seg[a:b], kind[a:b] = step_seg[a - 1], 1
        paths[r] = {'xy': from_m(xy), 'seg': step_seg, 'kind': kind, 'start': i, 'shape_m': shape_m}
    return paths


def scheduled_buses(t, paths, stop_times):
    """Scheduled buses that pass each segment of t in each hour of HOURS on TIMETABLE_DAY, as a segments x hours
    array. A trip passes the segments that list its route. Its passing time is read from its stop times at the
    distance along the route's shape of the path step nearest to the segment."""
    listing = {}
    for i, rl in enumerate(t.routes):
        for r in rl:
            listing.setdefault(r, []).append(i)
    mid = to_m([c[len(c) // 2] for c in t.coords])
    buses = np.zeros((len(t), len(HOURS)))
    scale = []
    for r, g in stop_times.groupby('route_id'):
        if r not in paths:
            continue
        p, segs = paths[r], np.array(listing[r])
        dist = (p['start'] + cKDTree(to_m(p['xy'])).query(mid[segs])[1]) * STEP_M
        scale.append(g.dist.max() / p['shape_m'])
        for _, trip in g.groupby('trip_id'):
            trip = trip.sort_values('dist')
            hour = (np.interp(dist, trip.dist, trip.sec) // 3600).astype(int) - HOURS[0]
            inside = (hour >= 0) & (hour < len(HOURS))
            np.add.at(buses, (segs[inside], hour[inside]), 1)
    if abs(np.median(scale) - 1) > 0.05:
        raise ValueError(f'Stop distances do not match shape lengths: median ratio {np.median(scale):.2f}')
    return buses


def add_traffic(t, buses, routes):
    """Adds the bus counts and the time lost against each segment's fastest hour. Returns the table and two
    segments x hours arrays: minutes lost per bus, and bus-minutes lost (minutes lost per bus x buses)."""
    speeds = t[HOUR_COLS].values
    delay = t.length_m.values[:, None] / 1000 * (1 / speeds - 1 / t.best_kph.values[:, None]) * 60
    lost = buses * delay
    line = routes.agency + ' ' + routes.route_short_name
    t = t.assign(buses_day=buses.sum(axis=1), lost_day=np.nansum(lost, axis=1),
                 n_lines=[line.reindex(r).nunique() for r in t.routes])
    t['rank'] = t.lost_day.rank(ascending=False, method='first').astype(int)
    return t, delay, lost


def load_all():
    """Everything the pages need, loaded once: the segment table with traffic columns, the bus counts and the
    bus-minutes lost (segments x hours), the GTFS routes and their paths, and the share of the listed routes
    without a trip on TIMETABLE_DAY."""
    rows = load_rows()
    t = segment_table(rows)
    route_ids = {r for routes in t.routes for r in routes}
    tag = hashlib.sha1(','.join(sorted(route_ids)).encode()).hexdigest()[:8]  # a new cache file when the route set changes
    routes, stop_times = cached(f'gtfs_{MONTH_FILE}_{TIMETABLE_DAY}_{tag}', lambda: load_gtfs(route_ids))
    paths = route_paths(t, rows, routes)
    buses = scheduled_buses(t, paths, stop_times)
    t, delay, lost = add_traffic(t, buses, routes)
    no_trips = 1 - len(set(stop_times.route_id) & set(paths)) / len(route_ids)
    return {'t': t, 'buses': buses, 'lost': lost, 'routes': routes, 'paths': paths, 'no_trips': no_trips}
