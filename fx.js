(() => {
'use strict';
const el=id=>document.getElementById(id);
const cards=[...document.querySelectorAll('.pair')];
const names={'USD/TWD':'美元兌台幣','CNY/TWD':'人民幣兌台幣','USD/CNY':'美元兌人民幣'};
const plot=el('fxPlot'), svg=plot.querySelector('svg'), tip=el('fxTip');
const stamp=t=>Date.parse(t.replace(' ','T')+'+08:00');
const date=t=>t.slice(5,10).replace('-','/');
const price=n=>n.toFixed(7).replace(/0{1,2}$/,'');
const mid=q=>q.mid;
const series=()=>snapshot?.pairs[pair]||[];
let snapshot=null, pair='USD/TWD', failed=false, busy=false, next=0, offset=0;
let points=[], current=0;

function renderCards(){
  const clock=Date.now()+offset;
  for(const card of cards){
    const code=card.dataset.pair, rows=snapshot?.pairs[code]||[], q=rows.at(-1);
    const bank=code==='USD/CNY'?'中國銀行':'臺灣銀行';
    card.setAttribute('aria-pressed',String(code===pair));
    const title=`<span class="title">${code}<small>${names[code]}</small></span>`;
    if(!q){
      card.innerHTML=title+'<span class="central"><strong>—</strong></span><span class="source">'+bank+' · 暫無牌告</span>';
      continue;
    }
    const earlier=rows.at(-2);
    const move=earlier?Math.round((q.mid-earlier.mid)*1e7)/1e7:0;
    const change=move>0?'↑ +'+price(move):move<0?'↓ −'+price(-move):'持平';
    const age=Math.max(0,Math.floor((clock-stamp(q.time))/60000));
    const issue=failed||snapshot.failed.includes(code);
    const freshness=issue?'上次有效牌告':age>=60?Math.floor(age/60)+' 小時前':age?age+' 分鐘前':'不到 1 分鐘前';
    card.innerHTML=title+
      `<span class="central"><strong>${price(q.mid)}</strong><small>中價</small></span>`+
      `<span class="movement">${earlier?'<b class="'+(move>0?'up':move<0?'down':'flat')+'">'+change+'</b>較前一筆':'目前一筆紀錄'}</span>`+
      `<span class="sides"><span class="side">銀行買入<b>${price(q.bid)}</b></span><span class="side">銀行賣出<b>${price(q.ask)}</b></span></span>`+
      `<span class="source"><span>${bank} · ${date(q.time)} ${q.time.slice(11)}</span><span class="${issue||age>=30?'warn':''}">${freshness}</span></span>`;
  }
}

function draw(){
  const rows=series(), n=rows.length, first=rows[0], last=rows.at(-1);
  const values=rows.map(mid), high=Math.max(...values), low=Math.min(...values);
  el('chartName').textContent=pair+' 中價走勢';
  el('chartCount').textContent=n?date(last.time)+' · '+n+' 筆':'';
  el('stats').innerHTML=n?`<span>首筆<b>${price(first.mid)}</b></span><span>最高<b>${price(high)}</b></span><span>最低<b>${price(low)}</b></span>`:'';
  el('chartNote').textContent=n?(pair==='USD/CNY'?'境內人民幣（CNY）。只統計雲端排程取得的牌告。':'僅統計臺銀當日已取得的即期牌告。')+'時間均為台北時間。':'';
  el('history').hidden=!n;
  el('rows').innerHTML=rows.slice().reverse().map(q=>
    `<tr><td>${q.time.slice(11)}</td><td>${price(q.bid)}</td><td>${price(q.ask)}</td><td>${price(q.mid)}</td></tr>`).join('');
  drawLine();
}

function drawLine(){
  const rows=series(), n=rows.length;
  hidePoint();
  points=[];
  el('empty').hidden=n>=2;
  plot.tabIndex=n>=2?0:-1;
  svg.style.display=n>=2?'block':'none';
  if(n<2){
    el('empty').textContent=n?'目前僅一筆牌告，取得下一筆後會自動繪出走勢。':snapshot||failed?'尚無可用的牌告。':'正在載入當日牌告…';
    svg.replaceChildren();
    return;
  }
  const w=svg.clientWidth, h=svg.clientHeight, left=w<500?65:80, right=30, base=h-32;
  if(w<130)return;
  const times=rows.map(q=>stamp(q.time)), first=times[0], last=times.at(-1);
  const values=rows.map(mid), high=Math.max(...values), low=Math.min(...values);
  const raw=Math.max(.00001,(high-low)/4), order=10**Math.floor(Math.log10(raw));
  const step=Math.ceil(raw/order)*order;
  let lo=Math.floor(low/step), hi=Math.ceil(high/step);
  if(hi-lo<2){hi++;lo--}
  const y=v=>14+(base-14)*(hi-v/step)/(hi-lo);
  const x=t=>left+(w-left-right)*(t-first)/Math.max(1,last-first);
  svg.setAttribute('viewBox',`0 0 ${w} ${h}`);
  let html='<defs><linearGradient id="shade" x2="0" y2="1"><stop stop-color="#008978" stop-opacity=".18"/><stop offset="1" stop-color="#008978" stop-opacity=".01"/></linearGradient></defs>';
  for(let i=lo;i<=hi;i++){
    const cy=y(i*step);
    html+=`<path d="M${left-3} ${cy}H${w-right+4}" stroke="#e0e8eb"/><text x="${left-8}" y="${cy+4}" text-anchor="end">${(i*step).toFixed(step>=.001?3:5)}</text>`;
  }
  const ticks=Math.min(n,Math.max(2,Math.floor((w-left-right)/80)+1));
  for(let j=0;j<ticks;j++){
    const t=first+(last-first)*j/(ticks-1);
    const label=new Date(t+8*3600000).toISOString().slice(11,last-first<300000?19:16);
    html+=`<text x="${x(t)}" y="${h-9}" text-anchor="middle">${label}</text>`;
  }
  points=rows.map((q,i)=>({q,x:x(times[i]),y:y(q.mid)}));
  current=n-1;
  const line=points.map(p=>p.x+','+p.y).join(' ');
  html+=`<polygon fill="url(#shade)" points="${left},${base} ${line} ${w-right},${base}"/><polyline fill="none" stroke="#007d70" stroke-linejoin="round" stroke-width="2.3" points="${line}"/>`;
  for(const p of points){
    const end=p===points.at(-1);
    if(end||n<w/9)html+=`<circle cx="${p.x}" cy="${p.y}" r="${end?4.8:2.7}" fill="#007d70" stroke="white" stroke-width="1.1"/>`;
  }
  svg.innerHTML=html+`<g id="cursor" visibility="hidden"><path d="M0 6V${base}" stroke="#749492" stroke-dasharray="4 3"/><circle r="5" fill="#007d70" stroke="#fff" stroke-width="1.5"/></g>`;
}

function showPoint(i){
  const p=points[i];
  if(!p)return;
  current=i;
  tip.textContent=p.q.time.slice(11)+'\n中價 '+price(p.q.mid);
  tip.hidden=false;
  const pos=p.x+tip.offsetWidth+12>plot.clientWidth?p.x-tip.offsetWidth-8:p.x+8;
  tip.style.left=Math.max(0,pos)+'px';
  el('cursor').setAttribute('transform','translate('+p.x+' 0)');
  el('cursor').querySelector('circle').setAttribute('cy',p.y);
  el('cursor').setAttribute('visibility','visible');
}
function hidePoint(){tip.hidden=true;el('cursor')?.setAttribute('visibility','hidden')}
plot.onpointermove=plot.onpointerdown=e=>{
  const px=e.clientX-svg.getBoundingClientRect().left;
  if(points.length)showPoint(points.reduce((best,p,i)=>Math.abs(px-p.x)<Math.abs(px-points[best].x)?i:best,0));
};
plot.onpointerleave=plot.onblur=hidePoint;
plot.onkeydown=e=>{
  if(e.key==='Escape')hidePoint();
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
    e.preventDefault();
    showPoint(Math.min(points.length-1,Math.max(0,current+(e.key==='ArrowRight'?1:-1))));
  }
};
let fxFrame;
new ResizeObserver(()=>{cancelAnimationFrame(fxFrame);fxFrame=requestAnimationFrame(drawLine)}).observe(plot);
for(const card of cards)card.onclick=()=>{
  pair=card.dataset.pair;
  renderCards();
  draw();
  el('history').querySelector('.scroller').scrollTop=0;
};

async function refresh(manual=false){
  if(busy||document.hidden)return;
  busy=true;
  next=Date.now()+60000;
  el('refresh').disabled=true;
  el('timer').textContent='查詢中…';
  try{
    const response=await SwapSite.read(manual?'/api/fx/refresh':'/api/fx',{cache:'no-store',signal:AbortSignal.timeout(22000)});
    if(!response.ok)throw Error();
    const payload=await response.json();
    if(!Number.isFinite(stamp(payload.serverTime))||!Array.isArray(payload.failed)||
       !Object.keys(names).every(k=>Array.isArray(payload.pairs[k])))throw Error();
    snapshot=payload;
    offset=0;
    failed=false;
  }catch{failed=true}
  busy=false;
  el('refresh').disabled=false;
  const alert=failed?'無法連線至雲端行情服務。':snapshot.failed.length?snapshot.failed.join('、')+' 更新失敗。':'';
  el('notice').hidden=!alert;
  el('notice').textContent=alert+'請留意各筆掛牌時間，系統會自動重試。';
  el('timer').classList.toggle('warn',!!alert);
  el('stamp').textContent=snapshot?'雲端上次檢查 '+snapshot.checked+'　台北時間':'尚未取得銀行牌告';
  el('timer').textContent='每分鐘檢查雲端';
  renderCards();
  draw();
}
el('refresh').onclick=()=>refresh(true);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
window.addEventListener('online',()=>refresh(true));
setInterval(()=>{if(!document.hidden&&Date.now()>=next)refresh()},1000);
refresh();
})();
