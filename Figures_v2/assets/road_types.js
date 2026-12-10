// Road types: is a stretch slow all day, or only when traffic builds up?
const SHOW = [2, 1, 3, 0];  // order of the types on the page
const worst = ALL.map(i => SEG.speed[i][SEG.worstHour[i]]), ratio = ALL.map(i => worst[i] / SEG.best[i]);
const totalLost = lostDay.reduce((x, y) => x + y, 0), totalLen = SEG.len.reduce((x, y) => x + y, 0);
const maxBuses = Math.max(...busesDay);
let only = null, pinned = -1, fc, dots = [];
const map = makeMap($('#map'), {padding: {top: 30, bottom: 30, left: 30, right: innerWidth > 980 ? 440 : 30}});

function tipOf(i) {
  const g = GROUPS[SEG.group[i]];
  return `<div class="t">${streetTitle(SEG.name[i])} ${ARROW[SEG.dir[i]]}</div><div class="d">${num(SEG.len[i])} m stretch, ${TOWARD[SEG.dir[i]]}-bound</div>` +
    rows([['Fastest hour', `${num(SEG.best[i], 1)} km/h <small>at ${hh(SEG.bestHour[i])}</small>`],
      ['Slowest hour', `${num(worst[i], 1)} km/h <small>at ${hh(SEG.worstHour[i])}</small>`],
      ['Slowest as a share of fastest', `${num(ratio[i] * 100)}%`],
      ['Scheduled buses', `${num(busesDay[i])} per weekday`]]) +
    `<div class="foot"><i class="key" style="background:${g.color}"></i>${g.name}</div>`;
}

function cards() {
  $('#groups').innerHTML = SHOW.map(g => {
    const ids = ALL.filter(i => SEG.group[i] === g), len = ids.reduce((x, i) => x + SEG.len[i], 0), lost = ids.reduce((x, i) => x + lostDay[i], 0);
    return `<button class="group" data-g="${g}"><i style="background:${GROUPS[g].color}"></i><span class="g">${GROUPS[g].name}</span>` +
      `<span class="c">${num(ids.length)} stretches · ${num(100 * len / totalLen)}% of road length</span><span class="w">${GROUPS[g].what} ` +
      `<b>${num(100 * lost / totalLost)}%</b> of all bus time lost is here.</span></button>`;
  }).join('');
  $('#groups').addEventListener('click', e => {
    const b = e.target.closest('.group');
    if (!b) return;
    only = only === +b.dataset.g ? null : +b.dataset.g;
    update();
  });
}

function legend() {
  $('#legend').innerHTML = '<h3>Color · <b>type of road</b></h3><div style="margin:6px 0 10px;display:grid;gap:4px">' +
    SHOW.map(g => `<div><i class="key" style="background:${GROUPS[g].color}"></i>${GROUPS[g].name}</div>`).join('') + '</div>' +
    '<h3>Thickness · <b>scheduled buses per hour</b></h3><div class="widths">' +
    [10, 60, 300].map(n => `<span><i style="height:${widthOf(n).toFixed(1)}px"></i>${n}</span>`).join('') + '</div>' +
    '<div class="foot">The two directions of a street lie side by side. Thickness uses the average over the day.</div>';
}

// Scatter: fastest-hour speed against the slowest hour as a share of the fastest. The two cut-offs split it into the four types.
const W = 400, H = 380, M = {l: 46, r: 10, t: 12, b: 42}, XMAX = 45;
const sx = v => M.l + (W - M.l - M.r) * Math.min(v, XMAX) / XMAX, sy = v => M.t + (H - M.t - M.b) * (1 - v);
function scatter() {
  const svg = svgEl('svg', {class: 'chart', viewBox: `0 0 ${W} ${H}`});
  for (let v = 0; v <= XMAX; v += 5) {
    svgEl('line', {class: 'grid', x1: sx(v), x2: sx(v), y1: M.t, y2: H - M.b}, svg);
    svgEl('text', {x: sx(v), y: H - M.b + 14, 'text-anchor': 'middle'}, svg).textContent = v;
  }
  for (let v = 0; v <= 1.001; v += .25) {
    svgEl('line', {class: 'grid', x1: M.l, x2: W - M.r, y1: sy(v), y2: sy(v)}, svg);
    svgEl('text', {x: M.l - 7, y: sy(v) + 3.5, 'text-anchor': 'end'}, svg).textContent = num(v * 100) + '%';
  }
  const order = ALL.slice().sort((a, b) => (SEG.group[a] > 0) - (SEG.group[b] > 0) || busesDay[b] - busesDay[a]);
  for (const i of order) dots[i] = svgEl('circle', {cx: sx(SEG.best[i]), cy: sy(ratio[i]), r: 1.7 + 4.6 * Math.sqrt(busesDay[i] / maxBuses),
    fill: GROUPS[SEG.group[i]].color}, svg);
  const cx = sx(META.chronicKph), cy = sy(META.collapseRatio);
  svgEl('line', {class: 'ref', x1: cx, x2: cx, y1: M.t, y2: H - M.b}, svg);
  svgEl('line', {class: 'ref', x1: M.l, x2: W - M.r, y1: cy, y2: cy}, svg);
  const label = (x, y, anchor, text) => svgEl('text', {class: 'q', x, y, 'text-anchor': anchor, 'paint-order': 'stroke', stroke: '#fff', 'stroke-width': 3}, svg).textContent = text;
  label(M.l + 5, M.t + 12, 'start', 'ALWAYS SLOW');
  label(W - M.r - 5, M.t + 12, 'end', 'KEEPS MOVING');
  label(M.l + 5, H - M.b - 7, 'start', 'SLOW, AND JAMS TOO');
  label(W - M.r - 5, H - M.b - 7, 'end', 'JAMS AT RUSH HOUR');
  svgEl('text', {class: 'axis', x: (M.l + W - M.r) / 2, y: H - 6, 'text-anchor': 'middle'}, svg).textContent = 'Speed at the fastest hour, km/h';
  svgEl('text', {class: 'axis', x: 12, y: (M.t + H - M.b) / 2, 'text-anchor': 'middle', transform: `rotate(-90 12 ${(M.t + H - M.b) / 2})`}, svg)
    .textContent = 'Speed at the slowest hour, as a share of the fastest';
  // The pointer picks the nearest dot, so small dots are easy to hit.
  const nearest = e => {
    const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) * W / r.width, y = (e.clientY - r.top) * H / r.height;
    let best = -1, bd = 18 ** 2;
    for (const i of ALL) {
      if (only !== null && SEG.group[i] !== only) continue;
      const d = (sx(SEG.best[i]) - x) ** 2 + (sy(ratio[i]) - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };
  svg.addEventListener('pointermove', e => {
    const i = nearest(e);
    hot(i);
    light(map, 'seg-hover', i < 0 ? [] : [i]);
    if (i < 0) Tip.hide(); else Tip.show(tipOf(i), e.clientX, e.clientY);
  });
  svg.addEventListener('pointerleave', () => { hot(-1); light(map, 'seg-hover', []); Tip.hide(); });
  svg.addEventListener('click', e => pin(nearest(e), true));
  $('#scatter').replaceChildren(svg);
}

// The dot under the pointer, and the pinned dot, get a dark ring and move to the front.
let lit = -1;
function hot(i) {
  if (lit >= 0 && lit !== pinned) dots[lit].classList.remove('hot');
  lit = i;
  if (i >= 0) { dots[i].classList.add('hot'); dots[i].parentNode.appendChild(dots[i]); }
}

function pin(i, zoom) {
  if (pinned >= 0) dots[pinned].classList.remove('hot');
  pinned = i;
  light(map, 'seg-sel', i < 0 ? [] : [i]);
  if (i < 0) return;
  dots[i].classList.add('hot');
  dots[i].parentNode.appendChild(dots[i]);
  if (zoom) fitTo(map, [i], {top: 200, bottom: 200, left: 200, right: innerWidth > 980 ? 600 : 200});
}

function update() {
  for (const b of $('#groups').children) {
    b.classList.toggle('on', only === +b.dataset.g);
    b.classList.toggle('off', only !== null && only !== +b.dataset.g);
  }
  ALL.forEach(i => dots[i].setAttribute('opacity', only === null || SEG.group[i] === only ? (SEG.group[i] ? .85 : .55) : .06));
  paintSegments(map, fc, i => {
    const g = SEG.group[i], shown = only === null || g === only;
    return {c: shown ? GROUPS[g].color : '#e6e5e0', w: shown ? widthOf(busesDay[i] / NH) : 1.2, k: (shown ? 5000 : 0) + (g ? 2000 : 0) + Math.min(999, busesDay[i] / NH)};
  });
}

// Takeaway: roads that are slow at their fastest hour against roads that only jam at rush hour.
(() => {
  const part = gs => { const ids = ALL.filter(i => gs.includes(SEG.group[i])); return [num(ids.length), num(100 * ids.reduce((x, i) => x + SEG.len[i], 0) / totalLen)]; };
  const [nSlow, lSlow] = part([2, 3]), [nJam, lJam] = part([1]);
  $('#takeaway').innerHTML = `Slow roads outnumber traffic jams: ${nSlow} stretches, ${lSlow}% of the road length, stay under ${META.chronicKph} km/h ` +
    `even at their fastest hour. ${nJam} stretches, ${lJam}% of the road length, are fine at their fastest hour and jam at rush hour.`;
})();
cards();
legend();
scatter();
map.once('style.load', () => {
  fc = addSegments(map);
  onSegments(map, {tip: tipOf, hover: hot, click: i => pin(i, false)});
  update();
});
