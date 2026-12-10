"""Exploration: candidate findings for a post, one or more per page of the site. Prints tables only."""
import numpy as np
import pandas as pd

import base

d = base.load_all()
t, buses, lost = d['t'], d['buses'], d['lost']
H = {h: k for k, h in enumerate(base.HOURS)}
km = t.length_m.values[:, None] / 1000
speed = t[base.HOUR_COLS].values


def window(a, b):
    """Columns of the hours a to b, b exclusive."""
    return slice(H[a], H[b - 1] + 1)


print('== 1. Morning against afternoon, whole city')
for name, (a, b) in {'07-10': (7, 10), '15-18': (15, 18)}.items():
    w = window(a, b)
    bk, bt = (buses[:, w] * km).sum(), np.nansum(buses[:, w] * km / speed[:, w])
    print(f'{name}: bus passages {buses[:, w].sum():,.0f}, bus-hours lost {np.nansum(lost[:, w]) / 60:.0f}, '
          f'mean speed {bk / bt:.1f} km/h, lost min per bus-km {np.nansum(lost[:, w]) / bk:.2f}')

print('\n== 2. Street-directions: morning (07-10) against afternoon (15-18) loss, top 16 by day')
s = t.assign(am=np.nansum(lost[:, window(7, 10)], 1) / 60, pm=np.nansum(lost[:, window(15, 18)], 1) / 60, day=t.lost_day / 60)
g = s.groupby(['t_rechov', 'dir_text']).agg(day=('day', 'sum'), am=('am', 'sum'), pm=('pm', 'sum'), km=('length_m', lambda x: x.sum() / 1000))
g['pm_over_am'] = g.pm / g.am
print(g.sort_values('day', ascending=False).head(16).round(2).to_string())

print('\n== 3. Loss per km of street, streets of at least 300 m, top 12')
g['per_km'] = g.day / g.km
print(g[g.km >= .3].sort_values('per_km', ascending=False).head(12).round(1).to_string())

print('\n== 4. Busy stretches that are slow even at their fastest hour (fastest < 10 km/h, 500+ buses a day)')
slow = t[(t.best_kph < 10) & (t.buses_day >= 500)].sort_values('buses_day', ascending=False)
print(slow[['t_rechov', 'dir_text', 'UniqueId', 'length_m', 'buses_day', 'n_lines', 'best_kph', 'best_hour', 'worst_kph', 'group']].round(1).head(15).to_string())

print('\n== 5. Loss by road type, and the busiest "jams at rush hour" streets')
print(t.groupby('group').agg(n=('rank', 'size'), km=('length_m', lambda x: x.sum() / 1000), lost_h=('lost_day', lambda x: x.sum() / 60),
                             buses=('buses_day', 'median')).round(1).to_string())
jam = t[t.group == 'Collapses at peak'].groupby(['t_rechov', 'dir_text']).agg(
    n=('rank', 'size'), km=('length_m', lambda x: x.sum() / 1000), lost_h=('lost_day', lambda x: x.sum() / 60),
    best=('best_kph', 'mean'), worst=('worst_kph', 'mean'), worst_hour=('worst_hour', lambda x: x.mode()[0]))
print(jam.sort_values('lost_h', ascending=False).head(10).round(1).to_string())

print('\n== 6. Streets where a bus is slower than walking (5 km/h) in some hour, street mean, 300+ m')
hours_per_km = (t[base.HOUR_COLS].rdiv(t.length_m / 1000, axis=0)).groupby([t.t_rechov, t.dir_text]).sum(min_count=1)
sp = hours_per_km.rdiv(t.groupby(['t_rechov', 'dir_text']).length_m.sum() / 1000, axis=0)
sp.columns = base.HOURS
L = t.groupby(['t_rechov', 'dir_text']).length_m.sum()
sp = sp[L >= 300]
low = sp.min(axis=1).sort_values().head(10)
print(pd.DataFrame({'km': (L[low.index] / 1000).round(2), 'min_kph': low.round(1), 'max_kph': sp.max(axis=1)[low.index].round(1),
                    'worst_hour': sp.idxmin(axis=1)[low.index]}).to_string())

print('\n== 7. Time hidden on always-slow stretches: minutes lost per weekday against a speed of 15 km/h')
pace = (t.length_m.values[:, None] / 1000) * (1 / speed - 1 / base.CHRONIC_KPH) * 60  # minutes per bus, can be negative
hidden = np.nansum(np.clip(pace, 0, None) * buses, axis=1) / 60
x = t.assign(hidden_h=hidden, lost_h=t.lost_day / 60, mean_kph=(t.length_m / 1000) / np.nanmean(t.length_m.values[:, None] / 1000 / speed, axis=1))
print(x.sort_values('hidden_h', ascending=False).head(8)[['t_rechov', 'dir_text', 'UniqueId', 'length_m', 'buses_day', 'n_lines', 'mean_kph', 'lost_h', 'hidden_h', 'group']].round(1).to_string())
print('Begin SW share of the city loss:', round(g.loc[('בגין מנחם', 'SW'), 'day'] / (np.nansum(lost) / 60), 3), 'on km', round(g.loc[('בגין מנחם', 'SW'), 'km'], 2), 'of', round(t.length_m.sum() / 1000, 1))
