# Tel Aviv bus speeds

Where and when Tel Aviv's buses lose time. **Interactive maps: https://themikky.github.io/TelAvivBuses/**

For every stretch of bus road and every weekday hour from 06:00 to 20:00, the site shows:
- how fast buses move;
- how much bus time is lost;
- which roads are slow all day and which only jam at rush hour;
- how long a ride takes, depending on when you leave.

## Data sources

- **Bus speeds:** Tel Aviv-Yafo Municipality open GIS data (`gisn.tel-aviv.gov.il`, OpenData services). It gives one speed per stretch of road, weekday hour and month. The site shows September 2026; the video's speed findings use April 2024 to September 2026. [`Code/download_tlv.py`](Code/download_tlv.py) downloads the layers.
- **Bus timetable:** the Israel Ministry of Transport's public GTFS feed (`israel-public-transportation.zip`, from `gtfs.mot.gov.il`). It is used to count the scheduled buses on each stretch in each hour of one ordinary Tuesday, 15 December 2026.
- **Map:** OpenFreeMap tiles, © OpenMapTiles, © OpenStreetMap contributors; drawn with MapLibre GL JS.

The raw data and the videos are not in this repository. The site in [`Figures_v2`](Figures_v2) holds only the numbers it shows.

## How the numbers are made

- **Time lost**, per stretch and hour:
  `minutes lost = buses × km × (1/speed − 1/fastest-hour speed) × 60`.
  "Fastest hour" is the stretch's best hour on a typical weekday of that month, usually 06:00. So "lost" means compared with the same road at its best hour, not with an empty road or the speed limit.
- **Months:** each month is computed on its own, and "a typical month" is the median of the months.
- **Months left out:**
  - June 2025 and March 2026, because of war: the streets were nearly empty.
  - October to December 2025, because of incomplete data: 7–14% of hourly speeds are missing in those months, against 1–3% in the others.
- **Bus counts are for 2026 only:** they are scheduled, not tracked, and only the current timetable is available. Speed patterns use all the months.
- **Streets:** a "street" is one street name in one direction.
- **No passenger numbers:** a nearly empty bus counts the same as a full one.
- **Our own cutoffs:**
  - "Always slow" means under 15 km/h even at the fastest hour.
  - "Jams at rush hour" means the slowest hour is under half the fastest.
  - Speeds under 2 km/h count as missing.

## Run it

Python 3 with the packages in [`requirements.txt`](requirements.txt). On Windows, set `PYTHONUTF8=1`.

1. Download the speed layers into `Data/` with `python Code/download_tlv.py Data`. Put the GTFS zip in `Data/GTFS/`.
2. `python Code/main.py` builds the site into `Figures_v2/`.
3. For the video, also run `python Code/months.py`, then `python Code/trends.py`, then `python Code/video.py`. The video also needs ffmpeg and `playwright install chromium`.

Every push that changes `Figures_v2/` publishes the site through GitHub Actions ([`.github/workflows/pages.yml`](.github/workflows/pages.yml)).
