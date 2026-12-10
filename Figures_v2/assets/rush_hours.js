// Hour by hour: the streets that lose the most bus time, as a grid of streets by hours.
const TOP = 30;
const busiest = STREETS.map((st, k) => ({k, day: stats(st.ids, 0, NH)})).filter(r => r.day).sort((a, b) => b.day.lost - a.day.lost).slice(0, TOP);
busiest.forEach((r, n) => {
  r.rank = n + 1;
  r.h = Array.from({length: NH}, (_, h) => stats(STREETS[r.k].ids, h, h + 1));
  r.peak = r.h.reduce((best, s, h) => s && s.lost > r.h[best].lost ? h : best, r.h.findIndex(s => s));
});
const cityLost = Array.from({length: NH}, (_, h) => stats(ALL, h, h + 1).lost / 60);
const TEXT = {speed: s => num(s.kph), times: s => '×' + num(s.times, 1), lost: s => num(s.lost)};
const SHOWS = {speed: 'Speed, km/h', times: 'Slowdown', lost: 'Time lost, bus-minutes'};
const ORDERS = {lost: 'Most time lost first', peak: 'Earliest jam first'};
const state = {mode: 'speed', order: 'lost', k: busiest[0].k, hour: null};
const map = makeMap($('#map'), {padding: 20});
let fc, fitTimer;

// The hour that the outline marks: the street's worst hour by the value on show.
const worstHour = (r, m) => r.h.reduce((best, s, h) => s && (best < 0 || (m.up ? m.value(s) > m.value(r.h[best]) : m.value(s) < m.value(r.h[best]))) ? h : best, -1);

function table() {
  const m = MODES[state.mode], max = Math.max(...cityLost);
  const list = busiest.slice().sort((a, b) => state.order === 'peak' ? a.peak - b.peak || a.rank - b.rank : a.rank - b.rank);
  const head = '<thead><tr class="bars"><td colspan="2" class="cap">Bus-hours lost in the whole city, each hour</td>' +
    cityLost.map(v => `<td title="${num(v)} bus-hours"><div style="height:${Math.round(60 * v / max)}px"></div></td>`).join('') + '<td></td></tr>' +
    '<tr><th></th><th></th>' + cityLost.map((_, h) => `<th>${String(H0 + h).padStart(2, '0')}</th>`).join('') + '<th style="text-align:left;padding-left:10px">lost per weekday</th></tr></thead>';
  const body = list.map(r => {
    const st = STREETS[r.k], w = worstHour(r, m);
    return `<tr data-k="${r.k}"><td class="rk">${r.rank}</td><td class="lab">${streetName(st.name)} <small>${ARROW[st.dir]}</small></td>` +
      r.h.map((s, h) => {
        if (!s) return `<td class="cell none" data-h="${h}"></td>`;
        const bin = binOf(m, m.value(s));
        return `<td class="cell${RAMP_DARK_TEXT[bin] ? ' dark' : ''}${h === w ? ' worst' : ''}" data-h="${h}" style="background:${RAMP[bin]}">${TEXT[state.mode](s)}</td>`;
      }).join('') + `<td class="tot">${num(r.day.lost / 60, 1)} bus-hours</td></tr>`;
  }).join('');
  $('#heat').innerHTML = head + '<tbody>' + body + '</tbody>';
  $('#scale').innerHTML = `<span>${m.unit}:</span><span style="width:330px">${scaleLegend(m).replace('swatches labels', 'swatches')}</span>` +
    '<span><i class="worstkey"></i>the street\'s worst hour</span>';
  for (const id of ['mode', 'order']) for (const b of $('#' + id).children) b.classList.toggle('on', b.dataset.v === state[id]);
  rowState();
}

function rowState() {
  for (const tr of $('#heat').tBodies[0].rows) tr.classList.toggle('on', +tr.dataset.k === state.k);
}

// The side map colors the street's stretches by the value on show, at the hour under the pointer or at the street's worst hour.
function show() {
  const r = busiest.find(x => x.k === state.k), st = STREETS[r.k], m = MODES[state.mode];
  const h = state.hour === null ? worstHour(r, m) : state.hour, s = r.h[h], ids = new Set(st.ids);
  if (fc) {
    paintSegments(map, fc, i => {
      const x = ids.has(i) ? stats([i], h, h + 1) : null;
      return x ? {c: RAMP[binOf(m, m.value(x))], w: 5, k: 10} : {c: ids.has(i) ? '#e8e7e2' : '#d3d2cb', w: 1.3, k: 0};
    });
    light(map, 'seg-sel', st.ids);
    clearTimeout(fitTimer);
    fitTimer = setTimeout(() => fitTo(map, st.ids, 50), 150);
  }
  const worst = r.h[r.peak];
  $('#info').innerHTML = `<div class="title">${streetTitle(st.name)} ${ARROW[st.dir]}</div>` +
    `<div class="small">${heading(st.dir)} · ${st.ids.length} stretches, ${num(r.day.len / 1000, 1)} km · number ${r.rank} of ${STREETS.length} by time lost</div>` +
    `<p class="plain">Its buses lose the most time at <b>${hh(r.peak)}</b>: they cross the street at ${num(worst.kph, 1)} km/h, against ` +
    `${num(worst.bestKph, 1)} km/h when it is at its fastest. Each bus loses ${num(worst.extra, 1)} minutes. Over a weekday that adds up to ` +
    `<b>${num(r.day.lost / 60, 1)} bus-hours</b>.</p>` +
    `<p class="small" style="margin-top:8px">Map: ${MODES[state.mode].name.toLowerCase()} on each stretch at ${hours(h, h + 1)}` +
    `${state.hour === null ? ', its worst hour' : ''}.</p>` +
    `<a href="delay_map.html#s=${r.k}" style="display:inline-block;margin-top:8px;font-size:13px;font-weight:650">Open this street in the map →</a>`;
  rowState();
}

function cellTip(r, h) {
  const s = r.h[h], st = STREETS[r.k];
  const head = `<div class="t">${streetTitle(st.name)} ${ARROW[st.dir]}</div><div class="d">${hours(h, h + 1)} · whole street, ${TOWARD[st.dir]}-bound</div>`;
  if (!s) return head + 'No speed was measured in this hour.';
  return head + rows([['Bus speed', `${num(s.kph, 1)} km/h <small>fastest ${num(s.bestKph, 1)}</small>`],
    ['Extra time per bus', `+${num(s.extra, 1)} min <small>×${num(s.times, 2)}</small>`],
    ['Scheduled buses', `${num(s.buses)} per hour <small>busiest point</small>`], ['Time lost', `${num(s.lost)} bus-min`]]);
}

// Takeaway: the streets of the grid that stay under SLOW km/h in every afternoon hour, slowest first.
const SLOW = 12, AFTERNOON = [14 - H0, 19 - H0];  // the 12 km/h edge of the speed colors; hours 14:00 to 19:00
(() => {
  const span = r => r.h.slice(...AFTERNOON), slow = busiest.filter(r => span(r).every(s => s && s.kph < SLOW))
    .map(r => ({r, kph: stats(STREETS[r.k].ids, ...AFTERNOON).kph})).sort((a, b) => a.kph - b.kph);
  const name = x => `${streetName(STREETS[x.r.k].name)} ${ARROW[STREETS[x.r.k].dir]} (${num(x.kph, 1)} km/h)`;
  const shown = slow.slice(0, 4).map(name), more = slow.length - shown.length;
  $('#takeaway').innerHTML = !slow.length ? `None of these ${TOP} streets stays under ${SLOW} km/h through the whole afternoon.` :
    `${slow.length} of these ${TOP} streets stay under ${SLOW} km/h in every hour from ${hh(AFTERNOON[0])} to ${hh(AFTERNOON[1])}. ` +
    `The slowest: ${shown.join(', ')}${more ? `, and ${more} more` : ''}. Afternoon averages in brackets.`;
})();
for (const [id, set] of [['mode', SHOWS], ['order', ORDERS]]) {
  $('#' + id).innerHTML = Object.entries(set).map(([v, label]) => `<button data-v="${v}">${label}</button>`).join('');
  $('#' + id).addEventListener('click', e => {
    if (!e.target.dataset.v) return;
    state[id] = e.target.dataset.v;
    table();
    show();
  });
}
$('#heat').addEventListener('mousemove', e => {
  const tr = e.target.closest('tbody tr'), cell = e.target.closest('td.cell');
  if (!tr) return Tip.hide();
  const k = +tr.dataset.k, hour = cell ? +cell.dataset.h : null;
  if (k !== state.k || hour !== state.hour) { state.k = k; state.hour = hour; show(); }
  if (cell) Tip.show(cellTip(busiest.find(x => x.k === k), hour), e.clientX, e.clientY); else Tip.hide();
});
$('#heat').addEventListener('mouseleave', () => { Tip.hide(); state.hour = null; show(); });
table();
show();
map.once('style.load', () => { fc = addSegments(map); show(); });
