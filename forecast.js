(() => {
'use strict';
const el = id => document.getElementById(id);
const currency = document.documentElement.dataset.currency;
const terms = ['1M','3M','6M'];
const endpoint = '/api/forecast/' + currency.toLowerCase();
const dateLabel = day => day.slice(5,10).replace('-','/');
const weekday = day => '日一二三四五六'[new Date(day + 'T00:00:00Z').getUTCDay()];
const fmt = v => (v > 0 ? '+' : v < 0 ? '−' : '') + (Math.abs(v) / 1e6).toFixed(6);
const abs = v => (v / 1e6).toFixed(6);
const label = {am:'上午',noon:'下午',close:'收盤'};
const reasons = {
  stale:'最近的臺銀收盤資料尚未取得，暫停預測。',
  gap:'近期收盤資料有缺漏，補齊後再顯示預測。',
  calendar:'尚無該年度的銀行休假日期表，暫停預測。',
  insufficient:'歷史樣本還不夠，累積足夠的回測紀錄後才會顯示預測。'
};
let timer, reading = false, previous = '';
function status(text, warning = false) {
  const line = el('forecastState');
  line.hidden = !text;
  line.textContent = text;
  line.classList.toggle('warning',warning);
}
function spark(base, terms) {
  const v = [base, ...terms.map(t => t.value)];
  // Leave headroom for the usual error so tiny changes do not look extreme.
  const spread = Math.max(1,...terms.map(t => Math.max(Math.abs(t.change),t.mae)));
  const ys = v.map(value => (16 - (value - base) / spread * 11).toFixed(1));
  const xs = [6,49,92];
  return `<svg viewBox="0 0 98 32" aria-hidden="true"><path d="M2 16H96" stroke="#d7e2e5"/>
    <polyline points="${ys.map((y,i) => xs[i]+','+y).join(' ')}" stroke="var(--series)" stroke-width="2" stroke-dasharray="4 3" fill="none"/>
    ${ys.map((y,i) => `<circle cx="${xs[i]}" cy="${y}" r="3.2" stroke="var(--series)" stroke-width="1.7" fill="${i?'white':'var(--series)'}"/>`).join('')}</svg>`;
}
function price(t) {
  const d = t.change;
  const side = !d ? '持平' : d > 0 ? '↑ ' + fmt(d) : '↓ ' + fmt(d);
  const weak = Math.abs(d) <= t.mae;
  const style = weak ? 'flat' : d > 0 ? 'up' : 'down';
  return `<td><strong>${fmt(t.value)}</strong><span class="${style}" title="${weak?'變動未超過平均誤差':'變動超過平均誤差'}">${side}</span></td>`;
}
function render(s) {
  if (s.currency !== currency || s.scale !== 1000000) throw Error('unexpected forecast');
  const stamp = el('forecastStamp');
  const body = el('forecastBody');
  const time = s.stamp ? dateLabel(s.stamp)+' '+s.stamp.slice(11) : '';
  stamp.textContent = time ? SwapSite.label+' · 臺銀 '+time+' '+(s.slot==='close'?'收盤':'牌告') : '';
  if (s.status !== 'ok') {
    body.hidden = true;
    previous = '';
    const loading = '正在補齊公開收盤紀錄，已取得 '+s.count+' 天。';
    const reason = reasons[s.status] || '暫時無法預測。';
    status(s.refreshing && s.status!=='calendar' ? loading : reason+(s.downloadIssue?' 請檢查網路後更新。':''), !s.refreshing);
    return;
  }
  const messages = [];
  if (s.missingClose) messages.push('今日收盤資料尚未取得。');
  if (s.stamp.slice(0,10) !== s.today && s.days[0].horizon > 1) messages.push('尚無今日定時牌告，暫用前一營業日收盤預測。');
  if (s.slot!=='close') messages.push('目前以'+label[s.slot]+'牌告暫估，收盤後會再更新。');
  if (s.refreshing) messages.push('正在同步歷史資料，已取得 '+s.count+' 天。');
  else if (s.downloadIssue) messages.push('部分歷史行情未取得，使用已驗證的紀錄。');
  status(messages.join(' '), s.missingClose || s.downloadIssue);
  const key = JSON.stringify([s.stamp,s.slot,s.base,s.days,s.count]);
  if (previous === key) return;
  const baseDay = dateLabel(s.stamp);
  const title = baseDay+' '+label[s.slot];
  el('forecastHead').innerHTML = `<tr><th scope="col">天期</th><th scope="col">${title}</th>`+
    s.days.map(d => `<th scope="col">${dateLabel(d.date)}（${weekday(d.date)}）<span>預測</span></th>`).join('')+
    '<th class="spark" scope="col">走勢</th></tr>';
  el('forecastRows').innerHTML = terms.map((term,i) => {
    const pair = s.days.map(d => d.terms[i]);
    return `<tr data-tenor="${term}"><th scope="row"><span class="tenor">${term}</span></th>
      <td>${fmt(s.base[i])}</td>${pair.map(price).join('')}<td class="spark">${spark(s.base[i],pair)}</td></tr>`;
  }).join('');
  const scores = s.days.flatMap(d => d.terms);
  const quiet = scores.every(t => Math.abs(t.change) <= t.mae);
  const note = quiet ? '本次變動均未超過回測平均誤差，方向尚不明顯。' : '灰色箭頭表示變動未超過回測平均誤差，方向較不明顯。';
  el('forecastNote').textContent = '箭頭均與 '+title+SwapSite.label+'比較。'+note+'實際報價請向銀行確認。'+(SwapSite.indication?'回測以公開行情驗證變動幅度，未驗證個別銀行報價誤差。':'');
  const wins = scores.filter(t => t.mae < t.flatMae).length;
  el('forecastScore').textContent = '共 '+s.count+' 個營業日的收盤資料。最近的回測中，6 組預測有 '+wins+' 組的平均誤差小於直接沿用當日點數。';
  el('forecastErrors').innerHTML = terms.map((term,i) => s.days.map(d => {
    const t = d.terms[i];
    return `<tr><th scope="row" data-tenor="${term}"><span class="tenor">${term}</span></th>
      <td>${dateLabel(d.date)}</td><td>${fmt(t.low)} ～ ${fmt(t.high)}</td>
      <td data-label="AI 誤差" class="${t.mae<t.flatMae?'better':''}">${abs(t.mae)}</td>
      <td data-label="原值誤差" class="${t.mae>t.flatMae?'better':''}">${abs(t.flatMae)}</td>
      <td data-label="方向判對">${t.moves?t.hits+' / '+t.moves:'—'}</td>
      <td data-label="回測筆數">${t.scores}</td></tr>`;
  }).join('')).join('');
  body.hidden = false;
  previous = key;
}
async function update(manual = false) {
  if (reading || document.hidden) return;
  reading = true;
  clearTimeout(timer);
  let delay = 60000;
  try {
    const r = await SwapSite.read(endpoint+(manual?'/refresh':''), {cache:'no-store',signal:AbortSignal.timeout(15000)});
    if (!r.ok) throw Error('forecast offline');
    const s = await r.json();
    render(s);
    if (s.refreshing) delay = s.status==='ok' ? 15000 : 5000;
  } catch {
    el('forecastStamp').textContent = '';
    el('forecastBody').hidden = true;
    previous = '';
    status('無法讀取預測，請稍後按「更新資料」重試。',true);
  } finally {
    reading = false;
    timer = setTimeout(update,delay);
  }
}
el('refresh').addEventListener('click',() => update(true));
document.addEventListener('visibilitychange',() => {if (!document.hidden) update()});
window.addEventListener('swap-clock',() => update());
window.addEventListener('online',() => update(true));
update();
})();
