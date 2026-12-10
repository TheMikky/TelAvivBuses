'use strict';
// Story video of the site's findings, drawn one frame at a time by video.py. Needs DATA (data.js), common.js,
// TRIPS (trips.js, which video.py takes from the trip planner page), MONTHS (months.js, from months.py) and TRENDS
// (trends.js, from trends.py). The map and the highlighted streets come from DATA, one month; the numbers in the
// captions are for a typical month, from MONTHS and TRENDS. The page has two layers, which video.py records apart:
//   ?layer=map   only the map. mapState(f) gives the key of what the map shows in frame f, applyMap(key) draws it.
//   ?layer=over  only the headers, captions, charts and labels, on a transparent page. overFrame(f, true) leaves out
//                the headers and captions (the video without text).
// ?cut=long or ?cut=short picks the list of scenes. Without a layer, both show, for a look in a normal browser.
const Q = new URLSearchParams(location.search), LAYER = Q.get('layer') || 'all', CUT = Q.get('cut') || 'long';
const LONG = CUT === 'long', FPS = 30, W = 1080, HT = 1350;
const HEAD = LONG ? 1.9 : 1.5;  // seconds a finding's header stays in the middle of the screen before it moves up
const MOVE = LONG ? 2 : 1.4;    // seconds of a camera move
const PULSE = 1.2;              // seconds of one pulse of the glow around a highlighted street
const MAP_VERSION = 1;          // part of every map frame key: raise it after a change to how the map is drawn
const INK = '#16150f', AM_C = '#2a78d6', PM_C = '#e34948', BAR = '#504f4a', NO_DATA = '#a09f98';
document.body.classList.add('layer-' + LAYER);

const clamp01 = x => Math.max(0, Math.min(1, x));
const ease = x => { x = clamp01(x); return x < .5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2; };
const ramp = (u, a, d) => ease((u - a) / d);  // 0 before time a, 1 after a + d
const sum = xs => xs.reduce((a, b) => a + b, 0);
const argmax = xs => xs.indexOf(Math.max(...xs.filter(v => v !== null)));
const argmin = xs => xs.indexOf(Math.min(...xs.filter(v => v !== null)));
const at = clock => clock - H0;  // hour index of a clock hour
const pct = x => num(100 * x) + '%';
const byHour = f => Array.from({length: NH}, (_, h) => f(h));

// ---------- the numbers ----------
// Two sources, each month computed on its own, and the captions quote their medians ("a typical month"):
//   TRENDS (trends.py): speeds, every usable month from April 2024 to September 2026. War months and months with
//            incomplete data are left out. Speeds need no bus counts, so they hold for the whole period.
//   MONTHS (months.py): bus-hours, 2026 only. Bus counts come from one timetable of December 2026, which older
//            months do not match.
// The map shows DATA, one month (MONTHS.ref). Each claim stops the video with an error when it no longer holds.
const MON = MONTHS.months, PER = MON.map(k => MONTHS.per[k]), NM = MON.length;
const dayText = d => new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6)).toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'}).replace(/,/g, '');
if (dayText(MONTHS.day) !== META.day) throw new Error(`MONTHS is for ${dayText(MONTHS.day)} and DATA for ${META.day}: run months.py and main.py`);
const median = xs => { const s = xs.filter(v => v !== null && v !== undefined).sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const med = f => median(PER.map(f));
const medHour = f => byHour(h => median(PER.map(m => f(m)[h])));
const TM = TRENDS.months, TPER = TM.map(k => TRENDS.per[k]), NT = TM.length, TL = TRENDS.labels;
const tmed = f => median(TPER.map(f)), tlo = f => Math.min(...TPER.map(f)), thi = f => Math.max(...TPER.map(f)), tevery = f => TPER.every(f);
const MAP_MONTH = META.month.slice(0, 3) + META.month.slice(-5);  // 'Sep 2026'
const minOf = xs => Math.min(...xs.filter(v => v !== null));

// Bus-hours, 2026
const LOST_DAY = Math.round(med(m => m.lostDay) / 50) * 50;
const lostH = medHour(m => m.lostH);  // bus-hours lost in the whole city in each hour, typical month of 2026
const WORST = argmax(lostH), AMPEAK = argmax(lostH.slice(0, at(12)));
const WORST_IN = PER.filter(m => m.worst === H0 + WORST).length;  // months of 2026 whose worst hour is WORST
const AMW = [at(7), at(10)], PMW = [at(15), at(18)];
const FEWER = med(m => m.fewer);  // fewer buses scheduled 15:00-18:00 than 07:00-10:00

// Finding 1, speeds over the whole period
const CITY = {kph: byHour(h => tmed(m => m.cityKph[h])), am: tmed(m => m.am), pm: tmed(m => m.pm)};
const slowerBy = m => 1 - m.pm / m.am;
if (!tevery(m => m.pm < m.am)) throw new Error('In some month buses are not slower in the afternoon than in the morning');
if (!tevery(m => m.slowestHour >= 15 && m.slowestHour <= 17)) throw new Error('In some month the city is slowest outside 15:00-17:00');
function street(name, dir) {
  const st = STREETS.find(s => s && s.name === name && s.dir === dir);
  if (!st) throw new Error(`No street ${name} ${dir} in the data`);
  return {...st};
}
const BEGIN = {...street('בגין מנחם', 'SW'), am: tmed(m => m.begin.am), pm: tmed(m => m.begin.pm), byHour: byHour(h => tmed(m => m.begin.byHour[h])),
  lost: med(m => m.begin.ratio)};  // lost: bus time lost 15:00-18:00 against 07:00-10:00, 2026
if (!tevery(m => m.begin.pm < m.begin.am)) throw new Error('Begin Rd is not slower in the afternoon in every month');
const MOST = Math.round(TRENDS.most * 10);  // "in at least MOST of 10 months"
const EXCEPT = TRENDS.except.filter(e => e.name === 'החרש').map(e => ({...e, ...street(e.name, e.dir)}));
if (EXCEPT.length !== 2) throw new Error('HaHarash is no longer slower in the morning in nearly every month, in both directions');
if (TRENDS.pmMost < 10 * TRENDS.amMost) throw new Error('Streets slower in the afternoon no longer far outnumber those slower in the morning');

// Finding 2, the scan
const CHANGED = [...TRENDS.slower, ...TRENDS.faster].map(r => ({...r, ...street(r.name, r.dir)}));
const CARL = street('קרליבך', 'NW');
if (!TRENDS.slower.some(r => r.name === CARL.name && r.dir === CARL.dir)) throw new Error('Carlebach is no longer among the streets that got slower');
CARL.len = sum(CARL.ids.map(i => SEG.len[i]));
CARL.day = TPER.map(m => m.carl.day);
CARL.slowest = TPER.map(m => minOf(m.carl.byHour));
CARL.before = CARL.day.filter((_, k) => TM[k] < '2026');  // every month before 2026
const EINSTEIN = CHANGED.filter(r => r.name === 'אינשטיין');

// Finding 3, road types and the always-slow example
const SLOW_LEN = {med: tmed(m => m.slowLen), lo: tlo(m => m.slowLen), hi: thi(m => m.slowLen)}, JAM_LEN = tmed(m => m.groups[1]);
const TOTAL_LEN = sum(SEG.len), lenOf = ids => sum(ids.map(i => SEG.len[i])) / TOTAL_LEN;
const BY_GROUP = GROUPS.map((_, g) => ALL.filter(i => SEG.group[i] === g));
const SLOWI = SEG.id.indexOf(TRENDS.slow.id);  // the always-slow example that trends.py picked
if (SLOWI < 0) throw new Error(`Stretch ${TRENDS.slow.id} is not in the data`);
const SLOWP = TRENDS.slow.per, SLOW_OK = SLOWP.filter(p => p);
const SLOW_EX = {kph: median(SLOW_OK.map(p => p.hmean)), best: Math.max(...SLOW_OK.map(p => p.best)), ratio: Math.min(...SLOW_OK.map(p => p.worst / p.best)), n: SLOW_OK.length};

// The use case: the example trips, each month's speeds on the reference month's route. The map shows TRIPS.
TRIPS.forEach((tr, n) => {
  const mt = TRENDS.trips[n];
  if (mt.label !== tr.label) throw new Error('TRIPS and TRENDS.trips are in a different order');
  const per = TM.map(k => mt.per[k].minutes).filter(m => m);
  tr.minutes = byHour(h => median(per.map(m => m[h])));
  const ok = tr.minutes.filter(v => v !== null);
  tr.best = Math.min(...ok); tr.bestH = tr.minutes.indexOf(tr.best);
  tr.worstPer = per.map(m => Math.max(...m.filter(v => v !== null)));
  tr.worstH = tr.minutes.indexOf(Math.max(...ok));
  tr.spread = median(per.map(m => { const v = m.filter(x => x !== null); return Math.max(...v) - Math.min(...v); }));
  tr.nMonths = per.length;
  tr.short = tr.label.split(',')[0].replace('Central Bus Station to ', 'Central Stn → ').replace(' Road', '');
});
const TRIP = [...TRIPS].sort((a, b) => b.spread - a.spread)[0];
const SETS = {begin: BEGIN.ids, except: EXCEPT.flatMap(e => e.ids), changed: CHANGED.flatMap(r => r.ids),
  slower: CHANGED.filter(r => r.change < 0).flatMap(r => r.ids), carl: CARL.ids, slow: [SLOWI]};

// Under a chart, in the long cut only (or always, with always): a bar per month, because a typical month hides how
// much the months differ. Gaps are months in which the value is missing.
function spark(title, vals, fmt, color = BAR, always = false) {
  if (!LONG && !always) return '';
  const ok = vals.filter(v => v !== null && v !== undefined), top = Math.max(...ok);
  const bars = vals.map((v, k) => v === null || v === undefined ? '<i class="gap"></i>' :
    `<i style="height:${(100 * v / top).toFixed(1)}%;background:${typeof color === 'function' ? color(k, v) : color}"></i>`).join('');
  return `<div class="mstrip"><div class="mhead">${title}</div><div class="spark">${bars}</div>` +
    `<div class="sparkx"><span>${TL[0]}</span><span>${fmt(Math.min(...ok))} to ${fmt(Math.max(...ok))}</span><span>${TL[NT - 1]}</span></div></div>`;
}
// A row of labelled cells, in the long cut only.
const cells = (title, items) => !LONG ? '' : `<div class="mstrip"><div class="mhead">${title}</div><div class="mcells" style="grid-template-columns:repeat(${items.length},1fr)">` +
  items.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('') + '</div></div>';

// ---------- map ----------
const EMPTY = {version: 8, sources: {}, layers: []};
const FC0 = {type: 'FeatureCollection', features: []};
const rtl = LAYER === 'over' ? null : maplibregl.setRTLTextPlugin(RTL_PLUGIN, false);
const map = new maplibregl.Map({container: 'map', style: LAYER === 'over' ? EMPTY : {...basemap(), transition: {duration: 0, delay: 0}},
  bounds: META.bounds, interactive: false, attributionControl: false, fadeDuration: 0, preserveDrawingBuffer: true});
let fc;

// Segment colors for a map look: 'lost:h' and 'speed:h' as on the pages, 'group' by road type, 'grey' as in the trip planner.
const LOOKS = {};
function look(key) {
  if (LOOKS[key]) return LOOKS[key];
  const [mode, hs] = key.split(':'), h = +hs;
  return LOOKS[key] = ALL.map(i => {
    if (mode === 'grey') return {c: '#c4c3bc', w: 1.4, k: 0};
    if (mode === 'group') return {c: GROUPS[SEG.group[i]].color, w: widthOf(busesDay[i] / NH), k: SEG.group[i]};
    const s = stats([i], h, h + 1);
    if (!s) return {c: '#e8e7e2', w: 1.2, k: -1};
    const bin = mode === 'lost' ? binOf(MODES.lost, MODES.lost.value(s)) : binOf(MODES.speed, s.kph);
    return {c: RAMP[bin], w: widthOf(s.buses), k: bin * 1000 + Math.min(999, s.buses)};
  });
}

// The drawn part of a trip's route: one dark casing, and on it runs of the same color by bus speed in hour h.
function tripData(tr, upto, h) {
  const n = tr.xy.length - 1, end = upto * n, pts = [], runs = [];
  for (let k = 0; k < n && k < end; k++) {
    const a = tr.xy[k], b = tr.xy[k + 1], f = Math.min(1, end - k), q = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    const v = tr.seg[k] >= 0 ? SEG.speed[tr.seg[k]][h] : null, c = v ? speedColor(v) : NO_DATA;
    if (!pts.length) pts.push(a);
    pts.push(q);
    if (runs.length && runs[runs.length - 1].c === c) runs[runs.length - 1].xy.push(q); else runs.push({c, xy: [a, q]});
  }
  if (pts.length < 2) return FC0;
  return {type: 'FeatureCollection', features: [{type: 'Feature', properties: {c: INK, k: 0}, geometry: {type: 'LineString', coordinates: pts}},
    ...runs.map(r => ({type: 'Feature', properties: {c: r.c, k: 1}, geometry: {type: 'LineString', coordinates: r.xy}}))]};
}

let drawn = {};
// Draws the map state of a key from mapState and waits until the map has finished drawing it.
function applyMap(s) {
  map.jumpTo({center: s.cam.c, zoom: s.cam.z});
  if (s.paint !== drawn.paint) paintSegments(map, fc, i => look(s.paint)[i]);
  const o = 1 - .7 * s.dim;
  for (const id of ['seg-line', 'seg-casing']) map.setPaintProperty(id, 'line-opacity', o);
  // A new filter makes MapLibre lay out the segments again, which is slow: set filters only when they change.
  if (s.hot !== drawn.hot) light(map, 'seg-hot', s.hot ? SETS[s.hot] : []);
  const glowSet = s.glow && s.glow.set, drawnGlow = drawn.glow && drawn.glow.set;
  if (glowSet !== drawnGlow) map.setFilter('glow', ['in', ['id'], ['literal', glowSet ? SETS[glowSet] : []]]);
  if (s.glow) {
    map.setPaintProperty('glow', 'line-color', s.glow.color);
    map.setPaintProperty('glow', 'line-width', 8 + 40 * s.glow.p);
    map.setPaintProperty('glow', 'line-opacity', .6 * (1 - s.glow.p));
  }
  if (JSON.stringify(s.trip) !== JSON.stringify(drawn.trip)) map.getSource('trip').setData(s.trip ? tripData(TRIPS[s.trip.n], s.trip.upto, s.trip.h) : FC0);
  drawn = s;
  // Resolves with nothing: the idle event holds the whole map, which Playwright would copy to Python on every frame.
  return new Promise(r => { map.once('idle', () => r()); map.triggerRepaint(); });
}

// ---------- camera ----------
const pointsOf = ids => ids.flatMap(i => SEG.geom[i].flat());
const PAD = {top: 390, bottom: 480, left: 90, right: 90};
function camOf(points, maxZoom = 16, padding = PAD) {
  const b = new maplibregl.LngLatBounds();
  for (const p of points) b.extend(p);
  const c = map.cameraForBounds(b, {padding, maxZoom});
  return {c: maplibregl.LngLat.convert(c.center).toArray(), z: c.zoom};
}
const cityCam = () => camOf([META.bounds[0], META.bounds[1]], 16, {top: 350, bottom: 420, left: 40, right: 40});
// The point of a set of segments nearest to the middle of their bounds, for labels.
function anchor(ids) {
  const pts = pointsOf(ids), lo = [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1]))], hi = [Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
  const mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
  return pts.reduce((b, p) => Math.hypot(p[0] - mid[0], p[1] - mid[1]) < Math.hypot(b[0] - mid[0], b[1] - mid[1]) ? p : b);
}

// Camera between a and b at k in [0, 1], on the zoom-out-and-in path of MapLibre's flyTo (van Wijk and Nuij).
function fly(a, b, k) {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const ws = 512 * 2 ** a.z, A = maplibregl.MercatorCoordinate.fromLngLat(a.c), B = maplibregl.MercatorCoordinate.fromLngLat(b.c);
  const dx = (B.x - A.x) * ws, dy = (B.y - A.y) * ws, u1 = Math.hypot(dx, dy), rho = 1.42, rho2 = rho * rho;
  const w0 = Math.max(W, HT), w1 = w0 / 2 ** (b.z - a.z);
  let z = a.z + (b.z - a.z) * k, f = k;
  if (u1 > 1e-3) {
    const r = i => { const q = (w1 * w1 - w0 * w0 + (i ? -1 : 1) * rho2 * rho2 * u1 * u1) / (2 * (i ? w1 : w0) * rho2 * u1); return Math.log(Math.sqrt(q * q + 1) - q); };
    const r0 = r(0), s = k * (r(1) - r0) / rho;
    z = a.z + Math.log2(Math.cosh(r0 + rho * s) / Math.cosh(r0));
    f = w0 * ((Math.cosh(r0) * Math.tanh(r0 + rho * s) - Math.sinh(r0)) / rho2) / u1;
  }
  return {c: new maplibregl.MercatorCoordinate(A.x + (B.x - A.x) * f, A.y + (B.y - A.y) * f).toLngLat().toArray(), z};
}
const sameCam = (a, b) => Math.abs(a.z - b.z) < 1e-6 && Math.abs(a.c[0] - b.c[0]) < 1e-9 && Math.abs(a.c[1] - b.c[1]) < 1e-9;

// ---------- legends and charts ----------
const swatches = (cs, from, to) => `<span class="vends">${from}</span><span class="vsw">${cs.map(c => `<i style="background:${c}"></i>`).join('')}</span><span class="vends">${to}</span>`;
function legend(paint, tripHour) {
  const [mode, h] = paint.split(':');
  if (mode === 'lost') return `<b>Map color, ${MAP_MONTH}:</b> bus time lost at ${hh(+h)} ${swatches(RAMP, 'little', 'most')} <span class="vends">Thicker: more buses</span>`;
  if (mode === 'speed') return `<b>Map color, ${MAP_MONTH}:</b> bus speed at ${hh(+h)} ${swatches(RAMP, 'moving', 'walking pace')}`;
  if (mode === 'group') return GROUPS.map(g => `<span class="vchip"><i style="background:${g.color}"></i>${g.name}</span>`).join('');
  return `<b>Route color:</b> bus speed leaving at ${hh(tripHour)} ${swatches(RAMP, 'moving', 'walking pace')}`;
}
const chip = (c, text) => `<span class="vchip"><i style="background:${c}"></i>${text}</span>`;
const windowColor = h => h >= AMW[0] && h < AMW[1] ? AM_C : h >= PMW[0] && h < PMW[1] ? PM_C : '#c9c8c1';
const hbar = (label, share, c, value) => `<div class="hbar"><span>${label}</span><span class="track"><i style="width:${100 * share}%;background:${c}"></i></span><b>${value}</b></div>`;
const CHART = {width: 456, height: 92};

// ---------- scenes ----------
// chapter: index in CHAPTERS. hold: seconds after the scene is ready (camera arrived, header up), [long, short].
// cam(): camera. map(c): what the map shows. text: caption. panel(c): the card at the bottom. marks(c): pings and labels.
// c is {u: seconds into the scene, ready: when the camera has arrived and the header is up, d: length of the scene}.
const CHAPTERS = [
  {kicker: `Tel Aviv · bus speed data · weekdays, ${TL[0]} – ${TL[NT - 1]}`, title: `Every weekday, Tel Aviv's buses lose about ${num(LOST_DAY)} bus-hours to slowdowns`},
  {kicker: 'Finding 1 of 3', title: 'The afternoon is the real rush hour'},
  {kicker: 'Finding 2 of 3', title: 'In two and a half years, a few roads changed a lot'},
  {kicker: 'Finding 3 of 3', title: 'Some roads never jam. They are always slow'},
  {kicker: 'A use case, not a rule', title: 'On some routes, when you leave matters'},
  {kicker: 'Tel Aviv bus speeds', title: 'Every street, every hour of the weekday'},
];
if (SLOW_LEN.med < .2 || SLOW_LEN.med > .3) throw new Error('"About a quarter of the road is always slow" no longer holds');
if (SLOW_EX.best >= META.chronicKph || SLOW_EX.ratio < META.collapseRatio) throw new Error('The always-slow example is not always slow, or dips at rush hour');
const pulse = (c, set, color = INK) => c.u < c.ready ? null : {set, color, p: Math.floor(((c.u - c.ready) / PULSE % 1) * 18) / 18};
const SWEEP_STEP = LONG ? .34 : .22;  // seconds per hour in the hour-by-hour sweep
const sweepHour = c => Math.max(0, Math.min(WORST, Math.floor((c.u - c.ready) / SWEEP_STEP)));
const cityChart = (upto, color) => ({values: lostH.map((v, h) => h <= upto ? v : null), max: Math.max(...lostH), color, ...CHART});
const label = (ids, html) => ({at: anchor(ids), html});
const CITY_TITLE = 'Bus time lost in each hour, whole city <small>bus-hours, typical month of 2026</small>';
const MORE = LONG ? 1.2 : 0;  // extra seconds to read the row of months
const bound = d => `${TOWARD[d]}-bound`;
const kmh = (v, d = 1) => num(v, d);
const per = x => (x > 0 ? '+' : '−') + num(Math.abs(100 * x)) + '%';
// The trip scene keeps the whole route above the panel, which the row of trips makes taller in the long cut.
const tripCam = tr => camOf(tr.xy, 15, {...PAD, bottom: LONG ? 620 : PAD.bottom});
const war = Object.keys(TRENDS.war);

const SCENES = {
  intro: {chapter: 0, hold: [4.2, 2.4], cam: cityCam, map: () => ({paint: `lost:${WORST}`}),
    text: `In 2026, against each road at its own fastest hour of a typical weekday that month, usually 06:00. ` +
      `Three findings and a use case from ${NT} months of the city's bus speed data.`, panel: () => ({})},
  sweep: {chapter: 1, hold: [(WORST + 1) * SWEEP_STEP + .4, (WORST + 1) * SWEEP_STEP + .2], cam: cityCam,
    map: c => ({paint: `lost:${sweepHour(c)}`}), text: 'Bus time lost across the city, hour by hour, 2026.', key: 'city',
    panel: c => ({title: CITY_TITLE, clock: hh(sweepHour(c)), chart: cityChart(sweepHour(c), h => h === sweepHour(c) ? RAMP[4] : BAR)})},
  peak: {chapter: 1, hold: [4, 0], cam: cityCam, map: () => ({paint: `lost:${WORST}`}), key: 'city',
    text: `The worst hour is <b>${hh(WORST)}</b> in ${WORST_IN} of ${NM} months of 2026: ${num(lostH[WORST])} bus-hours, against ${num(lostH[AMPEAK])} at ${hh(AMPEAK)}. ` +
      `By speed alone, the city is slowest between 15:00 and 17:00 in all ${NT} months.`,
    panel: () => ({title: CITY_TITLE, clock: hh(WORST), chart: cityChart(NH, h => h === WORST ? RAMP[4] : h === AMPEAK ? AM_C : BAR)})},
  ampm: {chapter: 1, hold: [4.4 + MORE, 3], cam: cityCam, map: () => ({paint: `speed:${WORST}`}),
    text: `From 15:00 to 18:00, buses are <b>slower than from 07:00 to 10:00 in all ${NT} months</b>, ${TL[0]} to ${TL[NT - 1]}. ` +
      `That is with ${pct(FEWER)} fewer buses scheduled then.`,
    panel: () => ({title: `Bus speed in each hour, whole city <small>km/h, median of ${NT} months</small>`, chart: {values: CITY.kph, color: windowColor, ...CHART},
      html: spark('Afternoon slower than morning, each month', TPER.map(slowerBy), pct, PM_C),
      legend: chip(AM_C, `07:00–10:00: ${kmh(CITY.am)} km/h`) + chip(PM_C, `15:00–18:00: ${kmh(CITY.pm)} km/h`)})},
  begin: {chapter: 1, hold: [4 + MORE, 2.8], cam: () => camOf(pointsOf(BEGIN.ids), 15.5),
    map: c => ({paint: `speed:${WORST}`, dim: ramp(c.u, c.ready - .6, .6), hot: 'begin', glow: pulse(c, 'begin')}),
    text: `${streetName(BEGIN.name)}, ${bound(BEGIN.dir)}: about <b>${kmh(BEGIN.am, 0)} km/h in the morning, ${kmh(BEGIN.pm, 0)} in the afternoon</b>, ` +
      `slower in the afternoon in all ${NT} months. In 2026 that cost ${num(BEGIN.lost, 1)}× more bus time.`,
    panel: () => ({title: `${streetName(BEGIN.name)} ${ARROW[BEGIN.dir]}: bus speed in each hour <small>km/h, median of ${NT} months</small>`,
      chart: {values: BEGIN.byHour, color: windowColor, ...CHART},
      html: spark('Afternoon slower than morning, each month', TPER.map(m => slowerBy(m.begin)), pct, PM_C),
      legend: chip(AM_C, `07:00–10:00: ${kmh(BEGIN.am)}`) + chip(PM_C, `15:00–18:00: ${kmh(BEGIN.pm)}`)}),
    marks: () => [label(BEGIN.ids, `${streetName(BEGIN.name)} ${ARROW[BEGIN.dir]}`)]},
  except: {chapter: 1, hold: [4.4, 0], cam: () => camOf(pointsOf(SETS.except), 15.5),
    map: c => ({paint: `speed:${AMPEAK}`, dim: ramp(c.u, c.ready - .6, .6), hot: 'except', glow: pulse(c, 'except', AM_C)}),
    text: `Street by street, <b>${TRENDS.pmMost} of ${TRENDS.streetsMost} streets</b> are slower in the afternoon in at least ${MOST} of 10 months. ` +
      `Only <b>${TRENDS.amMost}</b> are slower in the morning that often, like ${streetName(EXCEPT[0].name)}, both ways.`,
    panel: () => {
      const n = TRENDS.streetsMost, max = Math.max(...EXCEPT.flatMap(e => [e.am, e.pm]));
      return {title: `Streets slower in one rush hour in ${MOST}+ of 10 months <small>of ${n} streets, 300 m or more</small>`,
        legend: chip(AM_C, 'morning, 07:00–10:00') + chip(PM_C, 'afternoon, 15:00–18:00'),
        html: hbar('Slower in the afternoon', TRENDS.pmMost / n, PM_C, TRENDS.pmMost) + hbar('Slower in the morning', TRENDS.amMost / n, AM_C, TRENDS.amMost) +
          `<div class="mhead sub">${streetName(EXCEPT[0].name)}: bus speed, km/h</div>` +
          EXCEPT.map(e => `<div class="pair"><span>${ARROW[e.dir]} ${e.months} of ${e.of} months</span><div>` +
            hbar('', e.am / max, AM_C, kmh(e.am)) + hbar('', e.pm / max, PM_C, kmh(e.pm)) + '</div></div>').join('')};
    },
    marks: () => [label(SETS.except, streetName(EXCEPT[0].name))]},
  change: {chapter: 2, hold: [4.6 + MORE, 0], cam: cityCam,
    map: c => ({paint: 'grey', hot: 'changed', glow: pulse(c, 'slower', PM_C)}),
    text: `Each street's all-day bus speed, its first year of data against its last: half stayed within ${per(TRENDS.iqr[0])} and ${per(TRENDS.iqr[1])}. ` +
      `<b>${TRENDS.slower.length} got slower and ${TRENDS.faster.length} faster</b>, by ${pct(TRENDS.change)} or more, and stayed that way.`,
    panel: () => {
      const row = r => `<div class="chg"><span>${streetName(r.name)} ${ARROW[r.dir]}</span><b>${kmh(r.early)} → ${kmh(r.late)}</b><em style="color:${r.change < 0 ? PM_C : AM_C}">${per(r.change)}</em></div>`;
      return {title: `All-day bus speed, km/h <small>${TRENDS.early.join('–')} against ${TRENDS.late.join('–')}</small>`, legend: '',
        html: `<div class="chgs"><div><div class="mhead">Slower</div>${TRENDS.slower.map(row).join('')}</div>` +
          `<div><div class="mhead">Faster</div>${TRENDS.faster.map(row).join('')}</div></div>`};
    },
    marks: () => [label(CARL.ids, `${streetName(CARL.name)} ${ARROW[CARL.dir]}`), label(EINSTEIN.flatMap(r => r.ids), streetName(EINSTEIN[0].name))]},
  carl: {chapter: 2, hold: [4.6, 3.4], cam: () => camOf(pointsOf(CARL.ids), 16),
    map: c => ({paint: `speed:${WORST}`, dim: ramp(c.u, c.ready - .6, .6), hot: 'carl', glow: pulse(c, 'carl')}),
    text: `${streetName(CARL.name)}, ${bound(CARL.dir)}: ${kmh(minOf(CARL.before))} to ${kmh(Math.max(...CARL.before))} km/h all day in every month before 2026, ` +
      `<b>${kmh(CARL.day[NT - 1])} in ${TL[NT - 1]}</b>. At its slowest hour now, ${kmh(CARL.slowest[NT - 1])} km/h: walking pace.`,
    panel: () => ({title: `${streetName(CARL.name)} ${ARROW[CARL.dir]}, ${num(Math.round(CARL.len / 10) * 10)} m: all-day bus speed, each month <small>km/h</small>`, legend: '',
      html: spark('', CARL.day, v => kmh(v), (k, v) => v < minOf(CARL.before) ? PM_C : BAR, true)})},
  groups: {chapter: 3, hold: [5 + MORE, 0], cam: cityCam, map: () => ({paint: 'group'}),
    text: `Blue and red: <b>about a quarter of the road</b> (${pct(SLOW_LEN.lo)} to ${pct(SLOW_LEN.hi)}, by month) never gets above ${META.chronicKph} km/h, even at its fastest hour. ` +
      `Yellow: roads whose slowest hour is under half their fastest, about ${pct(JAM_LEN)}. Both lines are our cutoffs.`,
    panel: () => ({title: `Bus roads by type <small>share of the road length, ${MAP_MONTH}</small>`, legend: '',
      html: GROUPS.map((g, k) => hbar(g.name, lenOf(BY_GROUP[k]), g.color, pct(lenOf(BY_GROUP[k])))).join('') +
        spark(`Always slow (blue and red), each month`, TPER.map(m => m.slowLen), pct, GROUPS[2].color)})},
  slow: {chapter: 3, hold: [4.6 + MORE, 3.4], cam: () => camOf(pointsOf([SLOWI]), 16.3),
    map: c => ({paint: 'group', dim: ramp(c.u, c.ready - .6, .6) * .7, hot: 'slow', glow: pulse(c, 'slow')}),
    text: `${streetName(SEG.name[SLOWI])}, ${bound(SEG.dir[SLOWI])}: <b>${num(busesDay[SLOWI])} buses a day</b> on ${SEG.lines[SLOWI]} lines, at about <b>${kmh(SLOW_EX.kph, 0)} km/h</b>. ` +
      `Never above ${kmh(SLOW_EX.best)} in ${SLOW_EX.n} months. No rush-hour dip: the delay is there all day.`,
    panel: () => ({title: `${num(SEG.len[SLOWI])} m of ${streetName(SEG.name[SLOWI])} ${ARROW[SEG.dir[SLOWI]]}: bus speed in each hour <small>km/h, ${MAP_MONTH}</small>`,
      chart: {values: SEG.speed[SLOWI], color: GROUPS[SEG.group[SLOWI]].color, ref: {v: META.chronicKph, label: `${META.chronicKph} km/h`}, ...CHART},
      html: spark('Its fastest hour, each month <small>km/h</small>', SLOWP.map(p => p && p.best), v => kmh(v), GROUPS[2].color)}),
    marks: () => [{...label([SLOWI], streetName(SEG.name[SLOWI])), ping: true}]},
  trip: {chapter: 4, hold: [5.2 + MORE, 3.6], cam: () => tripCam(TRIP),
    map: c => ({paint: 'grey', trip: {n: TRIPS.indexOf(TRIP), upto: Math.round(ramp(c.u, c.ready - .4, 1.6) * 1000) / 1000, h: TRIP.worstH}}),
    text: `${esc(TRIP.label)}, ${num(TRIP.km, 1)} km: about <b>${num(TRIP.best)} minutes</b> leaving at ${hh(TRIP.bestH)}, ` +
      `<b>${num(minOf(TRIP.worstPer))} to ${num(Math.max(...TRIP.worstPer))}</b> at the worst hour, by month. Ride time only, no waiting.`,
    panel: () => tripPanel(TRIP, cells('Extra minutes at the worst hour, the 4 trips we checked <small>typical month</small>',
      TRIPS.map(tr => [esc(tr.short), `+${num(tr.spread)}`]))),
    marks: c => tripPins(TRIP, c)},
  end: {chapter: 5, hold: [4.4, 2.8], cam: cityCam, map: () => ({paint: `lost:${WORST}`}),
    text: 'Interactive maps of where, when and why: link in the post.',
    panel: () => ({title: 'Sources', legend: '', html: `<p class="src">Bus speeds: Tel Aviv-Yafo Municipality, by stretch of road and weekday hour, ${NT} months from ` +
      `${TL[0]} to ${TL[NT - 1]}, each month on its own. Left out: ${war.join(' and ')} (war), ${TRENDS.noisy[0]} to ${TRENDS.noisy[TRENDS.noisy.length - 1]} (incomplete data: ${pct(TRENDS.missingOut[0])} to ${pct(TRENDS.missingOut[1])} of hourly speeds missing, against ${pct(TRENDS.missingIn[0])} to ${pct(TRENDS.missingIn[1])} in the months used). ` +
      `The map shows ${META.month}. Bus-hours, 2026 only: Israel's GTFS timetable, ${META.day}; buses scheduled, not counted. No passenger numbers.</p>`})},
};
function tripPanel(tr, html) {
  return {title: `Ride time by departure hour <small>minutes, median of ${tr.nMonths} months · lines ${esc(tr.names.slice(0, 3).join(', '))}${tr.names.length > 3 ? ' and more' : ''}</small>`,
    chart: {values: tr.minutes, color: h => RAMP[binOf(MODES.times, tr.minutes[h] / tr.best)], ...CHART}, html, tripHour: tr.worstH};
}
const tripPins = (tr, c) => c.u < c.ready - .4 ? [] : [{at: tr.xy[0], pin: 'A'}, {at: tr.xy[tr.xy.length - 1], pin: 'B'}];

const CUTS = {long: ['intro', 'sweep', 'peak', 'ampm', 'begin', 'except', 'change', 'carl', 'groups', 'slow', 'trip', 'end'],
  short: ['intro', 'sweep', 'ampm', 'begin', 'carl', 'slow', 'trip', 'end']};
const LIST = CUTS[CUT].map(name => ({name, ...SCENES[name]}));
let FRAMES;

// Times of the scenes. Needs the map, for the cameras.
function timeline() {
  let t = 0;
  LIST.forEach((s, k) => {
    s.camv = s.cam();
    s.prev = LIST[k - 1];
    s.next = LIST[k + 1];
    s.first = !s.prev || s.prev.chapter !== s.chapter;
    s.moved = !!s.prev && !sameCam(s.prev.camv, s.camv);
    s.start = s.first ? HEAD * .35 : 0;  // the camera starts to move while the header is still in the middle
    s.ready = Math.max(s.first ? HEAD : 0, s.moved ? s.start + MOVE : 0);
    s.d = s.ready + s.hold[LONG ? 0 : 1];
    s.t0 = t;
    t += s.d;
  });
  LIST.forEach(s => {
    s.ct0 = LIST.find(x => x.chapter === s.chapter).t0;
    const last = LIST.findLast(x => x.chapter === s.chapter);
    s.ct1 = last.t0 + last.d;
  });
  FRAMES = Math.round(t * FPS);
}
const sceneAt = t => LIST.findLast(s => s.t0 <= t + 1e-9);
function ctx(f) {
  const t = f / FPS, s = sceneAt(t);
  return {t, s, c: {u: t - s.t0, ready: s.ready, d: s.d}};
}

// What the map shows in frame f, rounded so that frames that look the same have the same key.
function mapState(f) {
  const {s, c} = ctx(f), cam = fly(s.prev ? s.prev.camv : s.camv, s.camv, s.moved ? ease((c.u - s.start) / MOVE) : 1);
  const m = {paint: 'grey', dim: 0, hot: null, glow: null, trip: null, ...s.map(c)};
  return {v: MAP_VERSION, cam: {c: cam.c.map(x => +x.toFixed(7)), z: +cam.z.toFixed(4)}, paint: m.paint, dim: Math.round(m.dim * 20) / 20,
    hot: m.hot, glow: m.glow, trip: m.trip};
}

// ---------- text and graphics ----------
function overFrame(f, notext) {
  const {t, s, c} = ctx(f), m = mapState(f);
  map.jumpTo({center: m.cam.c, zoom: m.cam.z});
  document.body.classList.toggle('notext', !!notext);
  header(s, c, t);
  graphics(s, c, m);
}

function header(s, c, t) {
  const ch = CHAPTERS[s.chapter], tc = t - s.ct0, big = 1 - ramp(tc, HEAD - .55, .55);
  $('#kicker').textContent = ch.kicker;
  $('#title').textContent = ch.title.replace(/-/g, '\u2011');  // a hyphen that does not break the line
  const cap = $('#caption');
  cap.innerHTML = s.text;
  cap.style.display = big > 0 ? 'none' : '';
  const capIn = s.first ? ramp(tc, HEAD, .4) : s.prev.text === s.text ? 1 : ramp(c.u, .05, .4);
  const capOut = s.next && s.next.chapter === s.chapter && s.next.text !== s.text ? 1 - ramp(c.u, s.d - .3, .3) : 1;
  cap.style.opacity = capIn * capOut;
  const card = $('#head'), h = card.offsetHeight, scale = 1 + .1 * big, rest = 36, mid = (HT - h * scale) / 2;
  const shown = ramp(tc, 0, .3) * (s.ct1 < LIST[LIST.length - 1].t0 + LIST[LIST.length - 1].d - 1e-6 ? 1 - ramp(tc, s.ct1 - s.ct0 - .3, .3) : 1);
  card.style.transform = `translateY(${rest + (mid - rest) * big}px) scale(${scale})`;
  card.style.opacity = shown;
  $('#scrim').style.opacity = .45 * big * shown;
}

function graphics(s, c, m) {
  const p = s.panel ? s.panel(c) : null, cont = x => s.key && x && x.key === s.key;
  let html = '';
  if (p) {
    const fade = (cont(s.prev) ? 1 : ramp(c.u, c.ready - .3, .45)) * (cont(s.next) ? 1 : 1 - ramp(c.u, s.d - .3, .3));
    html += `<div id="panel" style="opacity:${fade}">` + (p.title ? `<div class="ptitle"><span>${p.title}</span>${p.clock ? `<b class="clock">${p.clock}</b>` : ''}</div>` : '') +
      (p.chart ? '<div id="chart"></div>' : '') + (p.html || '') +
      ((p.legend ?? legend(m.paint, p.tripHour)) ? `<div class="vlegend">${p.legend ?? legend(m.paint, p.tripHour)}</div>` : '') + '</div>';
  }
  const fadeMarks = ramp(c.u, c.ready - .2, .35) * (1 - ramp(c.u, s.d - .3, .3));
  for (const k of (s.marks ? s.marks(c) : [])) {
    const q = map.project(k.at), x = Math.max(150, Math.min(W - 150, q.x));
    if (k.pin) { html += `<div class="pinv${k.pin === 'B' ? ' b' : ''}" style="left:${q.x}px;top:${q.y}px">${k.pin}</div>`; continue; }
    if (k.ping) {
      const ph = ((c.u - c.ready) / PULSE % 1 + 1) % 1;
      html += `<div class="ping" style="left:${q.x}px;top:${q.y}px;opacity:${fadeMarks}"><i class="dot"></i>` +
        `<i class="ring" style="width:${30 + 140 * ph}px;height:${30 + 140 * ph}px;opacity:${1 - ph}"></i></div>`;
    }
    html += `<div class="label" style="left:${x}px;top:${q.y}px;opacity:${fadeMarks}">${k.html}</div>`;
  }
  html += '<div class="attr">Map: OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors</div>';
  $('#gfx').innerHTML = html;
  if (p && p.chart) hourBars($('#chart'), p.chart);
}

const READY = new Promise(r => map.once('load', r)).then(async () => {
  if (LAYER !== 'over') {
    await rtl;
    fc = addSegments(map);
    map.addLayer({id: 'glow', type: 'line', source: 'seg', filter: ['==', ['id'], -1], layout: {'line-cap': 'round', 'line-join': 'round'},
      paint: {'line-offset': atZoom(['get', 'o']), 'line-color': INK, 'line-width': 8, 'line-blur': 7, 'line-opacity': 0}}, 'seg-hot-ring');
    map.addSource('trip', {type: 'geojson', data: FC0});
    for (const [id, w] of [['trip-casing', 14], ['trip-line', 9]]) {
      map.addLayer({id, type: 'line', source: 'trip', filter: ['==', ['get', 'k'], id === 'trip-casing' ? 0 : 1],
        layout: {'line-cap': 'round', 'line-join': 'round'}, paint: {'line-color': ['get', 'c'], 'line-width': w}}, 'lbl-road');
    }
  }
  await Promise.all([400, 500, 650, 800].map(w => document.fonts.load(`${w} 30px Inter`)));
  timeline();
  if (LAYER === 'all') { await applyMap(mapState(0)); overFrame(0); }
  return FRAMES;
});
