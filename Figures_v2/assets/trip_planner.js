// Trip planner. For every bus line whose path passes near A and later near B, walks the path between them in
// steps of PLAN.stepM and adds up the ride time for each departure hour. The clock carries forward, so a ride
// that runs past the hour uses the next hour's speeds. Needs DATA.ROUTES and DATA.PLAN from pages.planner_data.
const {ROUTES, PLAN} = DATA;
// Path points come as lon, lat steps in units of 1e-5 degrees (pages.planner_data). Turn them into lon/lat pairs.
for (const r of ROUTES) {
  const xy = [];
  for (let k = 0, x = 0, y = 0; k < r.xy.length; k += 2) { x += r.xy[k]; y += r.xy[k + 1]; xy.push([x / 1e5, y / 1e5]); }
  r.xy = xy;
}
const NO_DATA = '#a09f98';
const state = {A: PLAN.trips[0][1], B: PLAN.trips[0][2], options: [], pick: 0, hour: null};
const map = makeMap($('#map'), {padding: 30});
const pins = {};
let fc;

const distM = (p, q) => Math.hypot((p[0] - q[0]) * 111320 * Math.cos(32.08 * Math.PI / 180), (p[1] - q[1]) * 110540);
const pct = x => num(100 * x) + '%';
const range = (xs, f) => { const lo = f(Math.min(...xs)), hi = f(Math.max(...xs)); return lo === hi ? lo : lo + '–' + hi; };

function nearest(xy, p) {
  let best = -1, bd = Infinity;
  xy.forEach((q, k) => { const d = distM(p, q); if (d < bd) { bd = d; best = k; } });
  return bd <= PLAN.snapM ? best : -1;
}

function steps(route) {
  if (!route.steps) {
    route.steps = [];
    for (const [seg, kind, n] of route.runs) for (let k = 0; k < n; k++) route.steps.push([seg, kind]);
  }
  return route.steps;
}

// One line between path points ka and kb. share: measured, junction gaps, long gaps. minutes: ride time for each
// departure hour. Long gaps, and hours without a speed on a segment, use the trip's mean pace over its steps with data.
function trip(route, ka, kb) {
  const st = steps(route).slice(ka * PLAN.snapEvery, kb * PLAN.snapEvery + 1), share = [0, 0, 0];
  st.forEach(([, kind]) => share[kind]++);
  const mean = Array.from({length: NH}, (_, h) => {
    let s = 0, n = 0;
    for (const [seg] of st) if (seg >= 0 && SEG.speed[seg][h]) { s += 1 / SEG.speed[seg][h]; n++; }
    return n ? s / n : null;
  });
  const minutes = Array.from({length: NH}, (_, h) => {
    let clock = h;
    for (const [seg] of st) {
      const now = Math.min(Math.floor(clock), NH - 1), pace = seg >= 0 && SEG.speed[seg][now] ? 1 / SEG.speed[seg][now] : mean[now];
      if (pace === null) return null;
      clock += PLAN.stepM / 1000 * pace;
    }
    return (clock - h) * 60;
  });
  const segs = st.map(([seg]) => seg).filter((s, k, a) => k === 0 || s !== a[k - 1]).join();
  return {share: share.map(n => n / st.length), minutes, km: st.length * PLAN.stepM / 1000, segs};
}

// Lines with the same segments between A and B form one path. Paths in the same tier whose ride times differ by
// less than PLAN.mergeMin at every hour form one option. Returns the options and the line numbers with too little data.
function plan(A, B) {
  const paths = new Map();
  for (const r of ROUTES) {
    const ka = nearest(r.xy, A), kb = ka < 0 ? -1 : nearest(r.xy, B);
    if (ka < 0 || kb <= ka) continue;
    const f = trip(r, ka, kb);
    if (f.minutes.every(v => v === null)) continue;
    if (!paths.has(f.segs)) paths.set(f.segs, {...f, route: r, ka, kb, lines: []});
    paths.get(f.segs).lines.push(r);
  }
  const all = [...paths.values()].sort((a, b) => b.share[0] - a.share[0]);
  const solid = g => g.share[0] >= PLAN.tiers[0];
  const close = (a, b) => a.minutes.every((v, k) => v === null ? b.minutes[k] === null : b.minutes[k] !== null && Math.abs(v - b.minutes[k]) < PLAN.mergeMin);
  const options = [];
  for (const g of all.filter(g => g.share[0] >= PLAN.tiers[1])) {
    const o = options.find(o => solid(o[0]) === solid(g) && o.every(x => close(x, g)));
    if (o) o.push(g); else options.push([g]);
  }
  const names = gs => [...new Set(gs.flatMap(g => g.lines.map(r => r.name)))].sort((a, b) => parseInt(a) - parseInt(b) || a.localeCompare(b));
  return {
    options: options.map(o => ({paths: o, minutes: o[0].minutes, rough: !solid(o[0]), names: names(o)}))
      .sort((a, b) => a.rough - b.rough || b.names.length - a.names.length),
    tooLittle: names(all.filter(g => g.share[0] < PLAN.tiers[1])),
  };
}

// Words for the departure hours within PLAN.goodRatio of the fastest ride.
function answer(m) {
  const ok = m.filter(v => v !== null), best = Math.min(...ok), worst = Math.max(...ok), slowest = m.indexOf(worst);
  if (worst - best < PLAN.flatMin) {
    return {head: 'Leave whenever you like.', sub: `The ride takes ${range([best, worst], v => num(v))} minutes at any hour between ${hh(0)} and ${hh(NH)}.`, good: null};
  }
  const good = m.map(v => v !== null && v <= best * PLAN.goodRatio), runs = [];
  good.forEach((g, h) => { if (g) { const last = runs[runs.length - 1]; if (last && last[1] === h) last[1] = h + 1; else runs.push([h, h + 1]); } });
  const words = runs.map(([a, b]) => a === 0 ? `before ${hh(b)}` : b === NH ? `after ${hh(a)}` : `between ${hh(a)} and ${hh(b)}`);
  const longest = Math.max(...m.filter((v, h) => good[h]));
  return {head: `Leave ${words.join(', or ')}.`, good,
    sub: `Then the ride takes ${range([best, longest], v => num(v))} minutes. Leaving at ${hh(slowest)} it takes ${num(worst)} minutes, ${num(worst - best)} more.`};
}

function nearText(p) {
  if (!p) return null;
  let best = -1, bd = 300;
  ALL.forEach(i => { const g = SEG.geom[i][0], d = distM(p, g[g.length >> 1]); if (d < bd) { bd = d; best = i; } });
  return best < 0 ? 'A point away from the measured bus roads' : `Near ${streetName(SEG.name[best])}`;
}

// The route of the chosen option, colored by bus speed in the hour on show. Other options are thin grey lines.
function drawTrip() {
  const features = [], o = state.options[state.pick];
  state.options.forEach((opt, n) => opt.paths.forEach(g => {
    const xy = g.route.xy.slice(g.ka, g.kb + 1), st = steps(g.route);
    if (opt !== o) return features.push({type: 'Feature', properties: {c: '#77766f', w: 2.5, k: 0}, geometry: {type: 'LineString', coordinates: xy}});
    for (let k = 0; k < xy.length - 1; k++) {
      const seg = st[(g.ka + k) * PLAN.snapEvery][0], v = seg >= 0 ? SEG.speed[seg][shownHour()] : null;
      features.push({type: 'Feature', properties: {c: v ? speedColor(v) : NO_DATA, w: 6.5, k: 1}, geometry: {type: 'LineString', coordinates: [xy[k], xy[k + 1]]}});
    }
  }));
  map.getSource('trip').setData({type: 'FeatureCollection', features});
}
const shownHour = () => state.hour !== null ? state.hour : state.options.length ? state.options[state.pick].minutes.indexOf(Math.max(...state.options[state.pick].minutes)) : 0;

function legend() {
  const has = state.options.length > 0;
  $('#legend').innerHTML = (has ? `<h3>Route color · <b>bus speed, leaving at ${hh(shownHour())}</b></h3><div class="what">average bus speed in km/h on each part of the route. ` +
    `Point at a bar of the chart to see another hour.</div>${scaleLegend(MODES.speed)}` : '') +
    `<div class="${has ? 'foot' : ''}" style="${has ? '' : 'color:var(--ink2)'}">Thin grey lines: roads with measured bus speeds. ` +
    `${has ? 'Grey parts of the route: no measurement there.' : 'A trip works best along them.'}</div>`;
}

function result() {
  const {A, B, options} = state, box = $('#result');
  $('#a_text').innerHTML = nearText(A) || 'Click the map to set the start';
  $('#b_text').innerHTML = nearText(B) || (A ? 'Click the map to set the end' : 'Then set the end');
  $('#hint').hidden = !!(A && B);
  $('#hint').textContent = A ? 'Now click the end of the trip (B)' : 'Click the start of the trip (A)';
  $('#lines_box').hidden = !options.length;
  if (!A || !B) return box.innerHTML = '<h2>The answer</h2><p class="note" style="margin:0">Set both points to see the ride time for each hour.</p>';
  if (!options.length) {
    return box.innerHTML = '<h2>The answer</h2><div class="answer">No bus line makes this trip.<small>No line with enough speed data passes near A and then near B. ' +
      'The direction matters: try to swap A and B, or move the pins onto a thin grey line.</small></div>';
  }
  const o = options[state.pick], a = answer(o.minutes), best = Math.min(...o.minutes.filter(v => v !== null));
  const share = k => range(o.paths.map(g => g.share[k]), pct), measured = Math.min(...o.paths.map(g => g.share[0]));
  box.innerHTML = `<h2>The answer <em>· ${o.names.length === 1 ? 'line' : 'lines'} ${esc(o.names.slice(0, 6).join(', '))}${o.names.length > 6 ? ' and ' + (o.names.length - 6) + ' more' : ''}</em></h2>` +
    `<div class="answer">${a.head}${o.rough ? '<span class="tag-rough">rough</span>' : ''}<small>${a.sub}</small></div>` +
    '<div class="chart-title">Ride time for each departure hour <small>minutes</small></div><div id="c_trip"></div>' +
    '<p class="small">Bar color: how much longer than the fastest departure. Grey is within 10%. Point at a bar to color the route for that hour.</p>' +
    `<div class="chart-title">How much of the route has measured speeds? <small>${range(o.paths.map(g => g.km), v => num(v, 1))} km</small></div>` +
    `<div class="meter"><i style="width:${100 * measured}%;background:var(--ink2)"></i><i style="flex:1;background:var(--hair2)"></i></div>` +
    `<p class="small" style="margin-top:5px">${share(0)} measured · ${share(1)} junctions · ${share(2)} estimated` +
    `${o.rough ? '. Under 95% measured, so read the minutes as a rough figure.' : ''}</p>`;
  hourBars($('#c_trip'), {values: o.minutes, color: h => RAMP[binOf(MODES.times, o.minutes[h] / best)], height: 132,
    hover: h => { if (h !== state.hour) { state.hour = h; drawTrip(); legend(); } },
    tip: h => `<div class="t">Leaving ${hours(h, h + 1)}</div>` + (o.minutes[h] === null ? 'No speed data for this hour' :
      rows([['Ride time', `${num(o.minutes[h], 1)} min`], ['Compared with the fastest', `+${num(o.minutes[h] - best, 1)} min <small>×${num(o.minutes[h] / best, 2)}</small>`]]))});
  $('#options').innerHTML = options.map((x, n) => {
    const ok = x.minutes.filter(v => v !== null), to = [...new Set(x.paths.flatMap(g => g.lines.map(r => r.to)))];
    return `<button class="option${n === state.pick ? ' on' : ''}" data-n="${n}" title="${esc(x.names.join(', '))}">` +
      `<span class="lines">${x.names.length === 1 ? 'Line' : 'Lines'} ${esc(x.names.slice(0, 9).join(', '))}${x.names.length > 9 ? ' +' + (x.names.length - 9) : ''}` +
      `${x.rough ? '<span class="tag-rough">rough</span>' : ''}</span><span class="t">${range(ok, v => num(v))} min</span>` +
      `<span class="m">${range(x.paths.map(g => g.km), v => num(v, 1))} km · ${range(x.paths.map(g => g.share[0]), pct)} measured · toward ${he(to[0])}${to.length > 1 ? ' and ' + (to.length - 1) + ' more' : ''}</span></button>`;
  }).join('');
  const hidden = state.tooLittle;
  $('#too_little').textContent = hidden.length ? `Not shown, because under 85% of their route has measured speeds: ${hidden.length === 1 ? 'line' : 'lines'} ${hidden.join(', ')}.` : '';
}

function update() {
  const {A, B} = state;
  Object.assign(state, A && B ? plan(A, B) : {options: [], tooLittle: []}, {pick: 0, hour: null});
  for (const [k, p] of [['A', A], ['B', B]]) {
    if (p) pins[k].setLngLat(p).addTo(map); else pins[k].remove();
  }
  for (const c of $('#trips').children) if (c.dataset.t) c.classList.toggle('on', A === PLAN.trips[c.dataset.t][1] && B === PLAN.trips[c.dataset.t][2]);
  refresh();
}
function refresh() { result(); legend(); if (map.getSource('trip')) drawTrip(); }

// Takeaway: the example trips where the departure hour matters most and least, by the spread of the ride time.
(() => {
  const ex = PLAN.trips.map(([label, A, B]) => {
    const o = plan(A, B).options[0], m = o ? o.minutes : [], ok = m.filter(v => v !== null);
    return o && {label, m, best: Math.min(...ok), worst: Math.max(...ok)};
  }).filter(Boolean).sort((a, b) => (b.worst - b.best) - (a.worst - a.best));
  const hi = ex[0], lo = ex[ex.length - 1];
  $('#takeaway').innerHTML = `On some trips the hour matters, on others it does not. ${esc(hi.label)}: ${num(hi.best)} minutes leaving at ` +
    `${hh(hi.m.indexOf(hi.best))}, ${num(hi.worst)} leaving at ${hh(hi.m.indexOf(hi.worst))}. ${esc(lo.label)}: ${range([lo.best, lo.worst], v => num(v))} minutes at any hour.`;
})();
for (const k of ['A', 'B']) {
  const el = document.createElement('div');
  el.className = 'pin' + (k === 'B' ? ' b' : '');
  el.textContent = k;
  pins[k] = new maplibregl.Marker({element: el, draggable: true}).on('dragend', () => { state[k] = pins[k].getLngLat().toArray(); update(); });
}
$('#trips').innerHTML = PLAN.trips.map((t, n) => `<button class="chip" data-t="${n}">${esc(t[0])}</button>`).join('') +
  '<button class="chip" data-do="swap">⇄ Swap A and B</button><button class="chip" data-do="clear">Clear</button>';
$('#trips').addEventListener('click', e => {
  const d = e.target.dataset;
  if (d.t) { state.A = PLAN.trips[d.t][1]; state.B = PLAN.trips[d.t][2]; fitPins(); }
  else if (d.do === 'swap') [state.A, state.B] = [state.B, state.A];
  else if (d.do === 'clear') state.A = state.B = null;
  else return;
  update();
});
$('#options').addEventListener('click', e => {
  const b = e.target.closest('.option');
  if (!b) return;
  state.pick = +b.dataset.n;
  state.hour = null;
  refresh();
});
function fitPins() {
  map.fitBounds(new maplibregl.LngLatBounds(state.A, state.A).extend(state.B), {padding: innerWidth > 980 ? {top: 120, bottom: 120, left: 380, right: 120} : 50, maxZoom: 15, duration: 700});
}

map.once('style.load', () => {
  fc = addSegments(map);
  paintSegments(map, fc, () => ({c: '#c4c3bc', w: 1.4, k: 0}));
  map.addSource('trip', {type: 'geojson', data: {type: 'FeatureCollection', features: []}});
  const line = (id, paint) => map.addLayer({id, type: 'line', source: 'trip', layout: {'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['get', 'k']}, paint}, 'lbl-road');
  line('trip-casing', {'line-color': BASE.ink, 'line-width': ['+', ['get', 'w'], 2.5]});
  line('trip-line', {'line-color': ['get', 'c'], 'line-width': ['get', 'w']});
  // A click sets A, then B. With both set, a click starts a new trip.
  map.on('click', e => {
    const p = e.lngLat.toArray();
    if (!state.A || state.B) Object.assign(state, {A: p, B: null}); else state.B = p;
    update();
  });
  update();
  fitPins();
});
result();
legend();
