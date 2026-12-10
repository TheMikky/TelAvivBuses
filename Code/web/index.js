// Overview: the headline numbers, the day at a glance, the worst streets and the way into the four pages.
const BAR = '#504f4a';
const day = stats(ALL, 0, NH), hour = Array.from({length: NH}, (_, h) => stats(ALL, h, h + 1));
const lostH = hour.map(s => s.lost / 60), speedH = hour.map(s => s.busKph);
const peakIn = (a, b) => lostH.indexOf(Math.max(...lostH.slice(a, b)));
const NOON = 12 - H0, AM = peakIn(0, NOON), PM = peakIn(NOON, NH), FASTEST = speedH.indexOf(Math.max(...speedH));
const WORST = lostH.indexOf(Math.max(...lostH)), midday = Math.min(...lostH.slice(AM, PM));
const ranked = STREETS.map((st, k) => ({k, s: stats(st.ids, 0, NH)})).filter(r => r.s).sort((a, b) => b.s.lost - a.s.lost);
const top10 = ranked.slice(0, 10), share = top10.reduce((x, r) => x + r.s.lost, 0) / day.lost, road = top10.reduce((x, r) => x + r.s.len, 0) / day.len;
const slow = ALL.filter(i => SEG.best[i] < META.chronicKph).length;

// The headline names the hour that loses the most bus time, and says whether it falls in the morning rush.
$('#headline').textContent = `Tel Aviv's buses lose the most time at ${hh(WORST)}, ${WORST >= NOON ? 'not in the morning rush' : 'in the morning rush'}.`;
$('#subline').innerHTML = `Over a whole weekday they lose <b>${num(Math.round(day.lost / 600) * 10)} bus-hours</b> to slowdowns, against each road's own fastest hour. ` +
  `${hh(WORST)} alone costs ${num(lostH[WORST])} bus-hours, against ${num(lostH[WORST === AM ? PM : AM])} at ${hh(WORST === AM ? PM : AM)}, ` +
  `the worst ${WORST === AM ? 'afternoon' : 'morning'} hour.`;
$('#h_n').textContent = num(N);
$('#h_like').textContent = `All together, that is like ${num(Math.round(day.lost / 60 / NH / 10) * 10)} buses standing still from ${hh(0)} to ${hh(NH)}.`;
const big = (v, unit, s) => `<div><div class="v">${v}<small> ${unit}</small></div><div class="s">${s}</div></div>`;
$('#bignum').innerHTML =
  big(num(speedH[WORST], 1), 'km/h', `is the average bus speed at ${hh(WORST)}, the worst hour. At ${hh(FASTEST)} it is ${num(speedH[FASTEST], 1)} km/h.`) +
  big(num(share * 100), '%', `of the lost time is on just 10 streets, which hold ${num(road * 100)}% of the road length.`) +
  big(num(slow), 'stretches', `of road, ${num(100 * slow / N)}% of all, never reach ${META.chronicKph} km/h, even at their fastest hour.`);

$('#when_lead').innerHTML = `The worst hour is <b>${hh(WORST)}</b>, ${WORST === PM ? 'not the morning rush' : 'in the morning rush'}. It loses ${num(lostH[PM])} bus-hours, ` +
  `${num(100 * (lostH[PM] / lostH[AM] - 1))}% more than the worst morning hour (${hh(AM)}). The roads do not recover in between: ` +
  `even in the quietest midday hour, buses lose ${num(midday)} bus-hours.`;
hourBars($('#c_lost'), {values: lostH, color: BAR, width: 480, height: 170,
  tip: h => `<div class="t">${hours(h, h + 1)}</div>` + rows([['Bus time lost', `${num(lostH[h])} bus-hours`]])});
hourBars($('#c_speed'), {values: speedH, color: h => speedColor(speedH[h]), width: 480, height: 170,
  tip: h => `<div class="t">${hours(h, h + 1)}</div>` + rows([['Average bus speed', `${num(speedH[h], 1)} km/h`]])});

const first = STREETS[top10[0].k];
$('#where_lead').innerHTML = `The loss is concentrated. Ten streets, with ${num(road * 100)}% of the road length, account for ${num(share * 100)}% of it. ` +
  `The worst is ${streetName(first.name)}, ${TOWARD[first.dir]}-bound: its buses lose <b>${num(top10[0].s.lost / 60)} bus-hours</b> every weekday.`;
$('#streets').innerHTML = top10.map((r, n) => `<li data-k="${r.k}" style="break-inside:avoid"><span class="n">${n + 1}</span>` +
  `<span class="name">${streetName(STREETS[r.k].name)} <small>${ARROW[STREETS[r.k].dir]} ${TOWARD[STREETS[r.k].dir]}-bound</small></span>` +
  `<span class="val">${num(r.s.lost / 60, 1)} <small>bus-hours</small></span><span class="bar"><i style="width:${100 * r.s.lost / top10[0].s.lost}%;background:${BAR}"></i></span></li>`).join('');
$('#streets').addEventListener('click', e => { const li = e.target.closest('li'); if (li) location.href = `delay_map.html#s=${li.dataset.k}`; });

// The worked example: the stretch that loses the most bus time in the worst hour.
const ex = ALL.reduce((best, i) => (SEG.lost[i][WORST] || 0) > (SEG.lost[best][WORST] || 0) ? i : best, 0), e = stats([ex], WORST, WORST + 1);
const secs = Math.round(e.extra * 60);
const step = (n, title, text) => `<div class="panel"><b class="n">${n}</b><h3>${title}</h3><p>${text}</p></div>`;
$('#steps').innerHTML =
  step(1, 'Speed', `The municipality measures the average weekday speed of buses on each stretch of road, for each hour. Example: on a ${num(SEG.len[ex])} m ` +
    `stretch of ${streetName(SEG.name[ex])}, ${TOWARD[SEG.dir[ex]]}-bound, buses move at <b>${num(e.kph, 1)} km/h</b> at ${hh(WORST)}.`) +
  step(2, 'Extra time per bus', `Each stretch is compared with itself at its fastest hour. This one reaches ${num(SEG.best[ex], 1)} km/h at ${hh(SEG.bestHour[ex])}. ` +
    `So at ${hh(WORST)} every bus needs <b>${secs} seconds more</b> to cross it.`) +
  step(3, 'Time lost', `Extra time, multiplied by the buses scheduled to pass. ${num(e.buses)} buses pass here between ${hh(WORST)} and ${hh(WORST + 1)}: ` +
    `${secs} s × ${num(e.buses)} = <b>${num(e.lost)} bus-minutes</b> lost, in one hour, on ${num(SEG.len[ex])} m of road.`);

$('#maptag').innerHTML = `<b>${hours(WORST, WORST + 1)}, the worst hour.</b> Thick, dark red lines: many buses, all crawling.`;
const map = makeMap($('#map'), {padding: 16, interactive: false});
map.once('style.load', () => {
  const fc = addSegments(map), m = MODES.lost;
  paintSegments(map, fc, i => {
    const s = stats([i], WORST, WORST + 1);
    if (!s) return {c: '#e8e7e2', w: 1.2, k: -1};
    const bin = binOf(m, m.value(s));
    return {c: RAMP[bin], w: widthOf(s.buses), k: bin * 1000 + Math.min(999, s.buses)};
  });
});
