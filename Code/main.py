"""Load the Tel Aviv bus speed data once and write every page of the site to the Figures folder.
The GTFS timetable is read once and cached in Data/cache. Delete the cache file after a change of month or timetable day."""
import sys

import numpy as np

import base
import pages

d = base.load_all()
t, lost = d['t'], d['lost']
data = pages.site_data(t, d['buses'], d['no_trips'])
base.FIG_DIR.mkdir(exist_ok=True)
names = sys.argv[1:] or [name for name, _ in pages.PAGES]  # page names as arguments write only those pages
pages.write_site(data, pages.planner_data(d['routes'], d['paths']), names)

print(f'Bus-hours lost per weekday: {np.nansum(lost) / 60:.1f}. Listed routes without a trip on {base.TIMETABLE_DAY}: {d["no_trips"]:.1%}')
print('By hour:', dict(zip(base.HOURS, (np.nansum(lost, axis=0) / 60).round(1))))
streets = t.groupby(['t_rechov', 'dir_text']).agg(bus_hours_lost=('lost_day', lambda s: s.sum() / 60), km=('length_m', lambda s: s.sum() / 1000),
                                                 segments=('lost_day', 'size'), buses_day=('buses_day', 'max'))
print(streets.sort_values('bus_hours_lost', ascending=False).head(10).round(1).to_string())
print(t.group.value_counts().to_string())
