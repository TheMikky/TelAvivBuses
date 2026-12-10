// Delay map: where buses lose time in the hours the reader picks.
const NOTES = {
  lost: '<b>Time lost</b> = the extra minutes each bus needs, compared with the same road at its fastest hour, added up over every scheduled bus. It shows where the most bus time disappears.',
  times: '<b>Slowdown</b> compares each road with itself. ×2 means a bus needs twice as long to cross the stretch as it does at the road\'s fastest hour.',
  speed: '<b>Speed</b> is the plain average speed of buses on the stretch. A brisk walk is 6 km/h. An easy bicycle ride is 15 km/h.',
};
const BAR = '#504f4a';
const cityLost = Array.from({length: NH}, (_, h) => stats(ALL, h, h + 1).lost / 60);  // bus-hours in each hour
const citySpeed = Array.from({length: NH}, (_, h) => stats(ALL, h, h + 1).busKph);
const peakIn = (a, b) => cityLost.indexOf(Math.max(...cityLost.slice(a, b)));
const NOON = 12 - H0, AM = peakIn(0, NOON), PM = peakIn(NOON, NH), FASTEST = citySpeed.indexOf(Math.max(...citySpeed));
const state = {a: PM, b: PM + 1, own: false, mode: 'lost', sel: null, timer: null};
const mins = m => m < 1 ? `${Math.round(m * 60)} s` : `${num(m, 1)} min`;
const lostText = m => m >= 120 ? `${num(m / 60, m >= 6000 ? 0 : 1)} bus-hours` : `${num(m)} bus-min`;
const whenText = () => state.own ? 'each road at its own slowest hour' : hours(state.a, state.b);

const map = makeMap($('#map'), {padding: {top: 30, bottom: 30, left: 30, right: 30}});
let fc, stat = [], ranked = [], badges = [];
const timeline = hourBars($('#timeline'), {values: cityLost, color: BAR, height: 124, sel: [state.a, state.b], dim: true,
  pick: (a, b) => { stop(); Object.assign(state, {a, b, own: false}); update(); },
  tip: h => `<div class="t">${hours(h, h + 1)}</div>` + rows([['Bus time lost, whole city', `${num(cityLost[h])} bus-hours`],
    ['Average bus speed', `${num(citySpeed[h], 1)} km/h`]]) + '<div class="foot">Click to show this hour</div>'});

function controls() {
  $('#mode').innerHTML = Object.entries(MODES).map(([k, m]) => `<button data-mode="${k}">${m.name}</button>`).join('');
  $('#mode').addEventListener('click', e => {
    if (!e.target.dataset.mode) return;
    state.mode = e.target.dataset.mode;
    update();
  });
  const presets = [['play', '▶ Play the day'], ['am', `Morning peak ${hh(AM)}`], ['pm', `Afternoon peak ${hh(PM)}`], ['day', 'Whole day'],
    ['own', 'Each road at its slowest hour']];
  $('#presets').innerHTML = presets.map(([k, label]) => `<button class="chip${k === 'play' ? ' play' : ''}" data-p="${k}">${label}</button>`).join('');
  $('#presets').addEventListener('click', e => {
    const p = e.target.dataset.p;
    if (!p) return;
    if (p === 'play') return state.timer ? stop() : play();
    stop();
    Object.assign(state, {am: {a: AM, b: AM + 1, own: false}, pm: {a: PM, b: PM + 1, own: false}, day: {a: 0, b: NH, own: false}, own: {own: true}}[p]);
    update();
  });
}

// Play moves the chosen window through the day, one hour at a time.
function play() {
  const step = () => {
    const length = state.own ? 1 : state.b - state.a, a = state.own || state.b >= NH ? 0 : state.a + 1;
    Object.assign(state, {a, b: a + length, own: false});
    update();
  };
  if (state.own || state.b - state.a === NH) Object.assign(state, {a: NH - 1, b: NH, own: false});
  step();
  state.timer = setInterval(step, 1300);
  chips();
}
function stop() { clearInterval(state.timer); state.timer = null; chips(); }

function chips() {
  const {a, b, own, timer} = state;
  const on = {play: !!timer, am: !own && a === AM && b === AM + 1, pm: !own && a === PM && b === PM + 1, day: !own && a === 0 && b === NH, own};
  for (const c of $('#presets').children) {
    c.classList.toggle('on', on[c.dataset.p]);
    if (c.dataset.p === 'play') c.textContent = timer ? '❚❚ Pause' : '▶ Play the day';
  }
}

function legend() {
  const m = MODES[state.mode];
  $('#legend').innerHTML = `<h3>Color · <b>${m.name}</b></h3><div class="what">${m.unit}</div>${scaleLegend(m)}` +
    `<div class="ends"><span>${m.ends[0]}</span><span>${m.ends[1]}</span></div>` +
    '<h3>Thickness · <b>scheduled buses per hour</b></h3><div class="widths">' +
    [10, 60, 300].map(n => `<span><i style="height:${widthOf(n).toFixed(1)}px"></i>${n}</span>`).join('') + '</div>' +
    '<div class="foot">The two directions of a street lie side by side. Click a road to see its whole day.</div>';
}

function segTip(i) {
  const s = stat[i], w = SEG.worstHour[i];
  const head = `<div class="t">${streetTitle(SEG.name[i])} ${ARROW[SEG.dir[i]]}</div><div class="d">${num(SEG.len[i])} m stretch, ${TOWARD[SEG.dir[i]]}-bound · ` +
    `${state.own ? 'its slowest hour, ' + hours(w, w + 1) : hours(state.a, state.b)}</div>`;
  if (!s) return head + 'No speed was measured here in these hours.';
  return head + rows([['Bus speed', `${num(s.kph, 1)} km/h <small>fastest ${num(SEG.best[i], 1)}</small>`],
    ['Extra time per bus', `+${mins(s.extra)} <small>×${num(s.times, 2)}</small>`],
    ['Scheduled buses', `${num(s.buses)} per hour <small>${SEG.lines[i]} lines</small>`],
    ['Time lost', `${lostText(s.lost)}${s.hours > 1 ? ' <small>in ' + s.hours + ' h</small>' : ''}`]]) + '<div class="foot">Click for the whole day</div>';
}

function kpis() {
  const city = stats(ALL, state.a, state.b, state.own), top = ranked.slice(0, 10);
  const share = top.reduce((s, r) => s + r.s.lost, 0) / city.lost, road = top.reduce((s, r) => s + r.s.len, 0) / city.len;
  const tile = (l, v, s) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  const single = !state.own && state.b - state.a === 1;
  $('#when').textContent = '· ' + whenText();
  $('#kpis').innerHTML =
    tile('Bus time lost', `${num(city.lost / 60)} <small>bus-hours</small>`,
      state.own ? 'if every road were at its worst at once' : `like ${num(city.lost / 60 / city.hours)} buses standing still for ${single ? 'the hour' : 'all ' + city.hours + ' hours'}`) +
    tile('Average bus speed', `${num(city.busKph, 1)} <small>km/h</small>`,
      single && state.a === FASTEST ? 'the fastest hour of the day' : `${num(citySpeed[FASTEST], 1)} km/h at ${hh(FASTEST)}, the fastest hour`) +
    tile('10 worst streets', `${num(share * 100)}<small>% of the loss</small>`, `on ${num(road * 100)}% of the road length`);
}

function streets() {
  const max = ranked[0].s.lost;
  $('#streets').innerHTML = ranked.slice(0, 10).map((r, n) => `<li data-k="${r.k}"><span class="n">${n + 1}</span>` +
    `<span class="name">${streetName(STREETS[r.k].name)} <small>${ARROW[STREETS[r.k].dir]} ${TOWARD[STREETS[r.k].dir]}-bound</small></span>` +
    `<span class="val">${lostText(r.s.lost)}</span><span class="bar"><i style="width:${100 * r.s.lost / max}%;background:${BAR}"></i></span></li>`).join('');
  badges.forEach(b => b.remove());
  badges = ranked.slice(0, 10).map((r, n) => {
    const ids = STREETS[r.k].ids, worst = ids.reduce((x, i) => (stat[i] ? stat[i].lost : -1) > (stat[x] ? stat[x].lost : -1) ? i : x);
    const piece = SEG.geom[worst][0], el = document.createElement('div');
    el.className = 'badge';
    el.textContent = n + 1;
    el.addEventListener('click', e => { e.stopPropagation(); select(ids, true); });
    return new maplibregl.Marker({element: el}).setLngLat(piece[piece.length >> 1]).addTo(map);
  });
  rowsState();
}

// Marks the list row of the selected street.
function rowsState() {
  const k = state.sel && state.sel.length > 1 ? SEG.street[state.sel[0]] : -1;
  for (const li of $('#streets').children) li.classList.toggle('on', +li.dataset.k === k);
}

function select(ids, zoom) {
  stop();
  state.sel = ids;
  light(map, 'seg-sel', ids || []);
  if (ids && zoom) fitTo(map, ids, {top: 60, bottom: 60, left: 60, right: 420});
  detail();
  rowsState();
}

function detail() {
  const d = $('#detail'), ids = state.sel;
  d.hidden = !ids;
  if (!ids) return;
  const i = ids[0], street = STREETS[SEG.street[i]], one = ids.length === 1, s = stats(ids, state.a, state.b, state.own);
  const km = ids.reduce((x, j) => x + SEG.len[j], 0) / 1000;
  const what = one ? `One stretch of ${num(SEG.len[i])} m · ${heading(SEG.dir[i])}` :
    `The whole street in one direction · ${ids.length} stretches, ${num(km, 1)} km · ${heading(street.dir)}`;
  let body = '<p class="plain">No speed was measured here in these hours.</p>';
  if (s) {
    const where = one ? 'this stretch' : 'the street';
    body = `<div class="facts"><div><div class="v">${num(s.kph, 1)} <small>km/h</small></div><div class="l">bus speed. Its fastest is ${num(s.bestKph, 1)}</div></div>` +
      `<div><div class="v">+${mins(s.extra)}</div><div class="l">extra per bus, ×${num(s.times, 1)} the fastest crossing</div></div>` +
      `<div><div class="v">${num(s.buses)}</div><div class="l">scheduled buses per hour${one ? '' : ' at its busiest point'}</div></div></div>` +
      `<p class="plain">${state.own ? 'At the slowest hour of each stretch' : 'Between ' + hh(state.a) + ' and ' + hh(state.b)}, a bus needs <b>${mins(s.extra)} more</b> ` +
      `to cross ${where} than when the road is at its fastest. Added up over all scheduled buses, that is <b>${lostText(s.lost)}</b> lost.</p>`;
  }
  d.innerHTML = `<button class="x" title="Close">×</button><div class="title">${streetTitle(street.name)} ${ARROW[street.dir]}</div><div class="sub">${what}</div>` +
    `<div class="when">${whenText()}</div>${body}` +
    '<div class="chart-title">Bus speed through the day <small>km/h, color as in the Speed map</small></div><div id="c_speed"></div>' +
    '<div class="chart-title">Bus time lost in each hour <small>bus-minutes</small></div><div id="c_lost"></div>' +
    (one ? `<button class="linkbtn" id="whole">Show the whole street in this direction (${street.ids.length} stretches)</button>` :
      '<button class="linkbtn" id="zoom">Zoom to this street</button>');
  const day = Array.from({length: NH}, (_, h) => stats(ids, h, h + 1)), sel = state.own ? null : [state.a, state.b];
  const best = stats(ids, 0, NH).bestKph;
  hourBars($('#c_speed'), {values: day.map(x => x && x.kph), color: h => speedColor(day[h].kph), width: 326, height: 112, sel,
    ref: {v: best, label: `fastest ${num(best, 1)}`}, tip: h => `<div class="t">${hours(h, h + 1)}</div>` + (day[h] ? rows([
      ['Bus speed', `${num(day[h].kph, 1)} km/h`], ['Extra time per bus', `+${mins(day[h].extra)}`], ['Scheduled buses', `${num(day[h].buses)}`]]) : 'No speed measured')});
  hourBars($('#c_lost'), {values: day.map(x => x && x.lost), color: BAR, width: 326, height: 96, sel,
    tip: h => `<div class="t">${hours(h, h + 1)}</div>` + (day[h] ? rows([['Time lost', lostText(day[h].lost)],
      ['Scheduled buses', `${num(day[h].buses)}`], ['Extra time per bus', `+${mins(day[h].extra)}`]]) : 'No speed measured')});
  $('.x', d).addEventListener('click', () => select(null));
  if (one) $('#whole').addEventListener('click', () => select(street.ids, true));
  else $('#zoom').addEventListener('click', () => fitTo(map, ids, {top: 60, bottom: 60, left: 60, right: 420}));
}

function update() {
  if (!fc) return;  // the map is not ready yet
  const {a, b, own, mode} = state, m = MODES[mode];
  stat = ALL.map(i => stats([i], a, b, own));
  ranked = STREETS.map((st, k) => ({k, s: stats(st.ids, a, b, own)})).filter(r => r.s).sort((x, y) => y.s.lost - x.s.lost);
  paintSegments(map, fc, i => {
    const s = stat[i];
    if (!s) return {c: '#e8e7e2', w: 1.2, k: -1};
    const bin = binOf(m, m.value(s));
    return {c: RAMP[bin], w: widthOf(s.buses), k: bin * 1000 + Math.min(999, s.buses)};
  });
  timeline.select(own ? null : a, b);
  for (const btn of $('#mode').children) btn.classList.toggle('on', btn.dataset.mode === mode);
  $('#mode_note').innerHTML = NOTES[mode];
  chips();
  legend();
  streets();
  kpis();
  detail();
}

// Takeaway, computed once for the afternoon peak hour: how concentrated the loss is.
(() => {
  const city = stats(ALL, PM, PM + 1), top = STREETS.map((st, k) => ({k, s: stats(st.ids, PM, PM + 1)})).filter(r => r.s)
    .sort((x, y) => y.s.lost - x.s.lost).slice(0, 10), first = STREETS[top[0].k];
  const share = top.reduce((x, r) => x + r.s.lost, 0) / city.lost, road = top.reduce((x, r) => x + r.s.len, 0) / city.len;
  $('#takeaway').innerHTML = `At ${hh(PM)}, ${PM === cityLost.indexOf(Math.max(...cityLost)) ? 'the worst hour of the day' : 'the afternoon peak'}, ` +
    `10 streets with ${num(road * 100)}% of the road length lose ${num(share * 100)}% of all bus time. The worst is ${streetName(first.name)}, ${TOWARD[first.dir]}-bound.`;
})();
controls();
$('#streets').addEventListener('click', e => { const li = e.target.closest('li'); if (li) select(STREETS[li.dataset.k].ids, true); });
$('#streets').addEventListener('mouseover', e => { const li = e.target.closest('li'); light(map, 'seg-hot', li ? STREETS[li.dataset.k].ids : []); });
$('#streets').addEventListener('mouseleave', () => light(map, 'seg-hot', []));
map.once('style.load', () => {
  fc = addSegments(map);
  onSegments(map, {tip: segTip, click: i => select(i < 0 ? null : [i])});
  // A link from another page can open one street: delay_map.html#s=<street index>, shown for the whole day.
  const linked = STREETS[(location.hash.match(/^#s=(\d+)$/) || [])[1]];
  if (linked) Object.assign(state, {a: 0, b: NH});
  update();
  if (linked) select(linked.ids, true);
});
