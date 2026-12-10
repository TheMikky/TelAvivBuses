'use strict';
// Shared code of the Tel Aviv bus speed site: values derived from DATA.SEG, formats, color scales, the map,
// the tooltip and the hour chart. DATA is set by pages.py. Hours are indexes: 0 is the hour that starts at META.firstHour.
const {SEG, META} = DATA;
const N = SEG.name.length, H0 = META.firstHour, NH = SEG.speed[0].length;
const ALL = Array.from({length: N}, (_, i) => i);
const $ = (s, root = document) => root.querySelector(s);
const hh = h => String(H0 + h).padStart(2, '0') + ':00';
const hours = (a, b) => `${hh(a)}–${hh(b)}`;  // b is exclusive
const num = (x, d = 0) => x.toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const he = s => `<span class="he" dir="rtl" lang="he">${esc(s)}</span>`;  // Hebrew text from the data
// Street names: English where street_names.py has one, else the Hebrew in its own right-to-left span.
// streetName for sentences and lists, streetTitle adds the Hebrew in small type for titles and tooltips.
const streetName = s => DATA.NAMES[s] ? esc(DATA.NAMES[s]) : he(s);
const streetTitle = s => DATA.NAMES[s] ? `${esc(DATA.NAMES[s])} <small class="he" dir="rtl" lang="he">${esc(s)}</small>` : he(s);
const ARROW = {NE: '↗', SE: '↘', SW: '↙', NW: '↖'};
const TOWARD = {NE: 'north-east', SE: 'south-east', SW: 'south-west', NW: 'north-west'};
const heading = d => `${ARROW[d]} heading ${TOWARD[d]}`;
const rows = pairs => '<table>' + pairs.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('') + '</table>';

// ---------- derived data ----------
SEG.best = SEG.speed.map(s => Math.max(...s.filter(v => v !== null)));
SEG.bestHour = SEG.speed.map((s, i) => s.indexOf(SEG.best[i]));
SEG.worstHour = SEG.speed.map(s => s.indexOf(Math.min(...s.filter(v => v !== null))));
// Minutes one bus loses on the segment in each hour, against the segment's fastest hour. Then the same for all buses of that hour.
SEG.delay = SEG.speed.map((s, i) => s.map(v => v === null ? null : SEG.len[i] / 1000 * (1 / v - 1 / SEG.best[i]) * 60));
SEG.lost = SEG.delay.map((d, i) => d.map((v, h) => v === null ? null : v * SEG.buses[i][h]));
// A street is one street name in one direction of travel.
const STREETS = [];
SEG.street.forEach((s, i) => (STREETS[s] = STREETS[s] || {name: SEG.name[i], dir: SEG.dir[i], ids: []}).ids.push(i));

// Totals of a set of segments over the hours a to b (b exclusive). When own is true, each segment uses its own
// slowest hour instead. Hours without a speed are left out.
//   kph, bestKph: speed of a bus that crosses the whole set, in these hours and when every segment is at its fastest
//   times: how many times longer the crossing takes than at the fastest
//   extra: minutes one bus loses on the whole set          lost: bus-minutes lost by all scheduled buses
//   buses: scheduled buses per hour on the busiest segment busKph: speed averaged over bus-kilometres
function stats(ids, a, b, own) {
  let km = 0, time = 0, bestTime = 0, lost = 0, extra = 0, len = 0, buses = 0, busKm = 0, busTime = 0;
  for (const i of ids) {
    const lo = own ? SEG.worstHour[i] : a, hi = own ? lo + 1 : b, k = SEG.len[i] / 1000;
    let n = 0, d = 0, bs = 0;
    for (let h = lo; h < hi; h++) {
      const v = SEG.speed[i][h];
      if (v === null) continue;
      n++; km += k; time += k / v; bestTime += k / SEG.best[i]; d += SEG.delay[i][h]; lost += SEG.lost[i][h];
      bs += SEG.buses[i][h]; busKm += k * SEG.buses[i][h]; busTime += k * SEG.buses[i][h] / v;
    }
    if (n) { extra += d / n; len += SEG.len[i]; buses = Math.max(buses, bs / n); }
  }
  if (!km) return null;
  return {kph: km / time, bestKph: km / bestTime, times: time / bestTime, extra, lost, hours: own ? 1 : b - a, len, buses,
    busKph: busTime ? busKm / busTime : null};
}

// ---------- color scales: the same six steps everywhere, grey for "fine" up to dark red for "worst" ----------
const RAMP = ['#d6d5ce', '#f1c842', '#f29b38', '#e6632c', '#cb2d2b', '#84102a'];
const RAMP_DARK_TEXT = [true, true, true, false, false, false];
const MODES = {
  lost: {name: 'Time lost', edges: [1, 3, 6, 12, 25], up: true, value: s => s.lost / s.hours / (s.len / 100),
    unit: 'bus-minutes lost per hour, on each 100 m of road', ends: ['little time lost', 'most time lost']},
  times: {name: 'Slowdown', edges: [1.1, 1.25, 1.5, 2, 2.5], up: true, value: s => s.times, pre: '×',
    unit: 'how many times longer the stretch takes than at its fastest hour', ends: ['as fast as it gets', 'much slower']},
  speed: {name: 'Speed', edges: [20, 15, 12, 9, 6], up: false, value: s => s.kph,
    unit: 'average bus speed in km/h', ends: ['moving', 'walking pace']},
};
const binOf = (m, v) => m.edges.filter(e => m.up ? v >= e : v < e).length;
const binLabels = m => {
  const e = m.edges, p = m.pre || '', last = e.length - 1;
  return m.up ? [`under ${p}${e[0]}`, ...e.slice(1).map((x, k) => `${p}${e[k]}–${x}`), `${p}${e[last]}+`]
    : [`${e[0]}+`, ...e.slice(1).map((x, k) => `${x}–${e[k]}`), `under ${e[last]}`];
};
const speedColor = v => RAMP[binOf(MODES.speed, v)];
const widthOf = busesPerHour => 1.3 + 7 * Math.sqrt(Math.min(busesPerHour, 320) / 320);
function scaleLegend(m) {
  return `<div class="swatches">${RAMP.map(c => `<i style="background:${c}"></i>`).join('')}</div>` +
    `<div class="swatches labels">${binLabels(m).map(l => `<span>${l}</span>`).join('')}</div>`;
}

// ---------- tooltip ----------
const Tip = {
  show(html, x, y) {
    const t = $('#tip');
    t.innerHTML = html;
    t.hidden = false;
    const r = t.getBoundingClientRect();
    t.style.left = Math.max(6, Math.min(x + 14, innerWidth - r.width - 6)) + 'px';
    t.style.top = (y + 16 + r.height > innerHeight - 6 ? Math.max(6, y - r.height - 12) : y + 16) + 'px';
  },
  hide() { $('#tip').hidden = true; },
};

// ---------- map ----------
// Background map: OpenFreeMap vector tiles, drawn in quiet greys so that only the bus data has color.
// The street-name layer stays above the bus lines. The RTL plugin makes Hebrew labels read right-to-left.
const RTL_PLUGIN = 'https://cdn.jsdelivr.net/npm/@mapbox/mapbox-gl-rtl-text@0.2.3/mapbox-gl-rtl-text.min.js';
const BASE = {land: '#f3f2ee', water: '#cddbe5', green: '#e2ead9', building: '#eae8e1', road: '#ffffff', rail: '#dad7ce',
  text: '#7b7972', text2: '#45443f', halo: 'rgba(243,242,238,.92)', casing: 'rgba(22,21,15,.3)', ink: '#16150f'};

function basemap() {
  const tiles = {source: 'ofm'};
  const road = (id, classes, w0, w1, minzoom) => ({id, type: 'line', ...tiles, 'source-layer': 'transportation', minzoom,
    filter: ['in', ['get', 'class'], ['literal', classes]], layout: {'line-cap': 'round', 'line-join': 'round'},
    paint: {'line-color': BASE.road, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 11, w0, 17, w1]}});
  const label = (id, layer, minzoom, color, size, layout, filter) => ({id, type: 'symbol', ...tiles, 'source-layer': layer, minzoom,
    ...(filter ? {filter} : {}), layout: {'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': size, ...layout},
    paint: {'text-color': color, 'text-halo-color': BASE.halo, 'text-halo-width': 1.5}});
  return {version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {ofm: {type: 'vector', url: 'https://tiles.openfreemap.org/planet'}},
    layers: [
      {id: 'land', type: 'background', paint: {'background-color': BASE.land}},
      {id: 'park', type: 'fill', ...tiles, 'source-layer': 'park', paint: {'fill-color': BASE.green}},
      {id: 'wood', type: 'fill', ...tiles, 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass']]],
        paint: {'fill-color': BASE.green, 'fill-opacity': .6}},
      {id: 'water', type: 'fill', ...tiles, 'source-layer': 'water', paint: {'fill-color': BASE.water}},
      {id: 'river', type: 'line', ...tiles, 'source-layer': 'waterway', paint: {'line-color': BASE.water, 'line-width': 1.5}},
      {id: 'building', type: 'fill', ...tiles, 'source-layer': 'building', minzoom: 14.5, paint: {'fill-color': BASE.building}},
      {id: 'rail', type: 'line', ...tiles, 'source-layer': 'transportation', filter: ['==', ['get', 'class'], 'rail'],
        paint: {'line-color': BASE.rail, 'line-width': 1}},
      road('road-minor', ['minor', 'service', 'tertiary'], .4, 7, 12),
      road('road-major', ['motorway', 'trunk', 'primary', 'secondary'], 1, 13, 0),
      label('lbl-road', 'transportation_name', 13.2, BASE.text2, ['interpolate', ['linear'], ['zoom'], 13, 10.5, 17, 13.5], {'symbol-placement': 'line'}),
      label('lbl-place', 'place', 0, BASE.text, ['match', ['get', 'class'], ['city', 'town'], 14, 11.5], {'text-max-width': 7},
        ['in', ['get', 'class'], ['literal', ['city', 'town', 'suburb', 'quarter', 'neighbourhood']]]),
    ]};
}

function makeMap(el, o = {}) {
  if (!makeMap.rtl) { maplibregl.setRTLTextPlugin(RTL_PLUGIN, true); makeMap.rtl = true; }
  const map = new maplibregl.Map({container: el, style: basemap(), bounds: META.bounds, fitBoundsOptions: {padding: o.padding || 40},
    minZoom: 10, maxZoom: 17.5, dragRotate: false, pitchWithRotate: false, attributionControl: false, interactive: o.interactive !== false});
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.AttributionControl({compact: false}), 'bottom-right');
  if (o.interactive !== false) map.addControl(new maplibregl.NavigationControl({showCompass: false}), 'bottom-right');
  return map;
}

// Line widths and offsets are set for zoom 13 and grow with the zoom.
const atZoom = v => ['interpolate', ['linear'], ['zoom'], 10, ['*', .55, v], 13, v, 16.5, ['*', 2.6, v]];

// Adds all segments to the map, under the street names. Each segment is one feature whose id is its index.
// Lines are shifted to the right of the direction of travel, so the two directions of a street lie side by side.
// Returns the feature collection, for paintSegments.
function addSegments(map) {
  const fc = {type: 'FeatureCollection', features: SEG.geom.map((g, i) => ({type: 'Feature', id: i,
    properties: {c: RAMP[0], w: 2, o: 1.9, k: 0}, geometry: {type: 'MultiLineString', coordinates: g}}))};
  map.addSource('seg', {type: 'geojson', data: fc});
  const none = ['==', ['id'], -1];
  const line = (id, paint, filter) => map.addLayer({id, type: 'line', source: 'seg', ...(filter ? {filter} : {}),
    layout: {'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['get', 'k']},
    paint: {'line-offset': atZoom(['get', 'o']), ...paint}}, 'lbl-road');
  // A lit segment is drawn again on top of all others, with a dark ring of the given width around it.
  const lit = (id, ring) => {
    line(id + '-ring', {'line-color': BASE.ink, 'line-width': atZoom(['+', ['get', 'w'], 2 * ring])}, none);
    line(id, {'line-color': ['get', 'c'], 'line-width': atZoom(['get', 'w'])}, none);
  };
  line('seg-casing', {'line-color': BASE.casing, 'line-width': atZoom(['+', ['get', 'w'], 1.4])});
  line('seg-line', {'line-color': ['get', 'c'], 'line-width': atZoom(['get', 'w'])});
  lit('seg-hot', 1.2);   // a street lit from a list
  lit('seg-sel', 2);     // the selection
  lit('seg-hover', 1.6); // the segment under the pointer
  return fc;
}

// look(i) gives a segment's color c, width w at zoom 13 and draw order k (higher is drawn on top).
function paintSegments(map, fc, look) {
  fc.features.forEach((f, i) => {
    const p = look(i);
    Object.assign(f.properties, p, {o: p.w / 2 + .9});
  });
  map.getSource('seg').setData(fc);
}

// Lights the segments with these ids in one of the layers seg-hot, seg-sel or seg-hover.
function light(map, layer, ids) {
  for (const id of [layer + '-ring', layer]) map.setFilter(id, ['in', ['id'], ['literal', ids]]);
}

// padding makes room for the cards on the map. Narrow screens use a small even padding, as the cards move off the map.
function fitTo(map, ids, padding) {
  if (innerWidth <= 980) padding = 40;
  const b = new maplibregl.LngLatBounds();
  for (const i of ids) for (const piece of SEG.geom[i]) for (const p of piece) b.extend(p);
  map.fitBounds(b, {padding, maxZoom: 15.5, duration: 700});
}

// Hover and click on segments. tip(i) gives the tooltip html, click(i) gets -1 for a click on empty map.
function onSegments(map, {tip, click, hover}) {
  let cur = -1;
  const pick = p => {
    let f = map.queryRenderedFeatures(p, {layers: ['seg-line']});
    if (!f.length) f = map.queryRenderedFeatures([[p.x - 5, p.y - 5], [p.x + 5, p.y + 5]], {layers: ['seg-line']});
    return f.length ? f[0].id : -1;
  };
  const set = i => {
    if (i === cur) return;
    cur = i;
    light(map, 'seg-hover', i < 0 ? [] : [i]);
    map.getCanvas().style.cursor = i < 0 ? '' : 'pointer';
    if (hover) hover(i);
  };
  map.on('mousemove', e => {
    const i = pick(e.point);
    set(i);
    if (i < 0) Tip.hide(); else Tip.show(tip(i), e.originalEvent.clientX, e.originalEvent.clientY);
  });
  map.on('mouseout', () => { set(-1); Tip.hide(); });
  if (click) map.on('click', e => click(pick(e.point), e));
}

// ---------- hour chart ----------
const svgEl = (tag, attrs, parent) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
};

function ticks(max, n = 3) {
  if (!(max > 0)) return {top: 1, at: [0, 1]};
  const raw = max / n, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find(s => s * p >= raw) * p;
  const at = [];
  for (let k = 0; k * step < max + step - 1e-9; k++) at.push(+(k * step).toPrecision(6));
  return {top: at[at.length - 1], at};
}

// One bar for each hour of the day. o: values (null for no data), color (a string or a function of the hour),
// width and height of the drawing, sel [a, b) hours to mark, dim to fade the bars outside sel, ref {v, label} for a
// reference line, tip(h) tooltip html, hover(h) called with the hour under the pointer or null, pick(a, b) for a chart
// that selects hours by click and drag. Returns {select(a, b)}.
function hourBars(el, o) {
  const W = o.width || 364, H = o.height || 118, m = {l: 30, r: 4, t: o.ref ? 15 : 8, b: 18};
  const t = ticks(Math.max(o.max || 0, o.ref ? o.ref.v : 0, ...o.values.map(v => v || 0)));
  const band = (W - m.l - m.r) / NH, bw = Math.min(24, band - 2), y = v => m.t + (H - m.t - m.b) * (1 - v / t.top);
  const svg = svgEl('svg', {class: 'chart' + (o.pick ? ' pick' : ''), viewBox: `0 0 ${W} ${H}`});
  for (const v of t.at) {
    svgEl('line', {class: v ? 'grid' : 'base', x1: m.l, x2: W - m.r, y1: y(v), y2: y(v)}, svg);
    svgEl('text', {x: m.l - 6, y: y(v) + 3.5, 'text-anchor': 'end'}, svg).textContent = num(v, v % 1 ? 1 : 0);
  }
  const chosen = svgEl('rect', {y: m.t - 4, height: H - m.t - m.b + 4, rx: 3, visibility: 'hidden', style: 'fill:rgba(22,21,15,.07)'}, svg);
  const hover = svgEl('rect', {class: 'hit', y: m.t - 4, width: band, height: H - m.t - m.b + 4, visibility: 'hidden', style: 'fill:rgba(22,21,15,.06)'}, svg);
  const bars = o.values.map((v, h) => {
    if (v === null) return null;
    const x = m.l + band * h + (band - bw) / 2, top = y(v), r = Math.min(3.5, (y(0) - top) / 2, bw / 2);
    return svgEl('path', {fill: typeof o.color === 'function' ? o.color(h) : o.color,
      d: `M${x},${y(0)}V${top + r}Q${x},${top} ${x + r},${top}H${x + bw - r}Q${x + bw},${top} ${x + bw},${top + r}V${y(0)}Z`}, svg);
  });
  for (let h = 0; h < NH; h += 2) svgEl('text', {x: m.l + band * (h + .5), y: H - 5, 'text-anchor': 'middle'}, svg).textContent = String(H0 + h).padStart(2, '0');
  if (o.ref) {
    svgEl('line', {class: 'ref', x1: m.l, x2: W - m.r, y1: y(o.ref.v), y2: y(o.ref.v)}, svg);
    svgEl('text', {class: 'strong', x: W - m.r, y: y(o.ref.v) - 4, 'text-anchor': 'end'}, svg).textContent = o.ref.label;
  }
  const mark = svgEl('line', {class: 'sel', y1: H - m.b + 2.5, y2: H - m.b + 2.5, visibility: 'hidden'}, svg);
  const select = (a, b) => {
    if (o.dim) bars.forEach((p, h) => p && p.classList.toggle('dim', a !== null && (h < a || h >= b)));
    for (const e of [mark, chosen]) e.setAttribute('visibility', a === null ? 'hidden' : 'visible');
    if (a === null) return;
    mark.setAttribute('x1', m.l + band * a + 3);
    mark.setAttribute('x2', m.l + band * b - 3);
    chosen.setAttribute('x', m.l + band * a);
    chosen.setAttribute('width', band * (b - a));
  };
  if (o.sel) select(...o.sel);
  const hourAt = e => {
    const r = svg.getBoundingClientRect();
    return Math.max(0, Math.min(NH - 1, Math.floor(((e.clientX - r.left) * W / r.width - m.l) / band)));
  };
  let from = null;
  svg.addEventListener('pointermove', e => {
    const h = hourAt(e);
    hover.setAttribute('x', m.l + band * h);
    hover.setAttribute('visibility', 'visible');
    if (from !== null) o.pick(Math.min(from, h), Math.max(from, h) + 1);
    if (o.tip) Tip.show(o.tip(h), e.clientX, e.clientY);
    if (o.hover) o.hover(h);
  });
  svg.addEventListener('pointerleave', () => { hover.setAttribute('visibility', 'hidden'); Tip.hide(); if (o.hover) o.hover(null); });
  if (o.pick) {
    svg.addEventListener('pointerdown', e => { from = hourAt(e); svg.setPointerCapture(e.pointerId); o.pick(from, from + 1); });
    svg.addEventListener('pointerup', () => { from = null; });
    svg.addEventListener('pointercancel', () => { from = null; });
  }
  el.replaceChildren(svg);
  return {select};
}

// ---------- road types, in the order of base.GROUPS ----------
const GROUPS = [
  {name: 'Keeps moving', color: '#c9c8c1', what: `Reaches ${META.chronicKph} km/h or more at its fastest hour, and never drops below half of that.`},
  {name: 'Jams at rush hour', color: '#eda100', what: 'Fine when the road is free. At its slowest hour it drops below half of that speed. Traffic is the cause. A bus lane or priority at signals helps here.'},
  {name: 'Always slow', color: '#2a78d6', what: `Under ${META.chronicKph} km/h even at its fastest hour. Traffic is not the cause. Look at the road itself: stops, signals, turns, narrow lanes.`},
  {name: 'Slow, and jams too', color: '#e34948', what: `Under ${META.chronicKph} km/h at its fastest hour, and less than half of that at its slowest. Both problems at once.`},
];
const busesDay = SEG.buses.map(b => b.reduce((x, y) => x + y, 0));
const lostDay = SEG.lost.map(l => l.reduce((x, y) => x + (y || 0), 0));
