(() => {
'use strict';
const el=id=>document.getElementById(id), fmtDate=d=>d?d.slice(5).replace('-','/'):'—';
const labels=['1M','3M','6M'],slots=['am','noon'];
const currency=document.documentElement.dataset.currency,usd=currency==='USD',name=usd?'美元':'人民幣';
const endpoint='/api/sell-buy'+(usd?'/usd':'');
if(['#quotes','#modelA','#history'].includes(location.hash)){
  location.replace('./tools.html?from='+currency.toLowerCase()+location.hash);return;
}
el(currency).setAttribute('aria-current','page');
document.querySelectorAll('[data-tool]').forEach(link=>link.href='./tools.html?from='+currency.toLowerCase()+'#'+link.dataset.tool);
const fields=['sb1','sb3','sb6'].map(el);
const dialog=el('sbDialog'), graph=el('sbPlot'), svg=graph.querySelector('svg');
let data=null, selected=null, retry=0, seq=0, loading=false, saving=false, previous=null, pending=null;
const fmt=n=>n==null?'—':(n>0?'+':n<0?'−':'')+(Math.abs(n)/1000000).toFixed(6);
const dayAge=(end,start)=>Math.round((Date.parse(end)-Date.parse(start))/86400000);
const arrow=v=>v==null?'—':v>0?'↑ '+fmt(v):v<0?'↓ '+fmt(v):'持平';
let snapshot=null,chosen=null,series=[],markIndex=0;
const sessionName=slot=>slot==='close'?'收盤回算':slot==='noon'?'下午':'上午';
const periodView=slot=>slot==='noon'?snapshot.noon:snapshot;
const timed=slot=>slot==='am'?'10:00':'13:00';
const color=n=>n>0?'up':n<0?'down':'flat';
function message(text){
  el('notice').hidden=!text;
  el('notice').textContent=text;
}
for(const slot of slots)el(slot).onclick=()=>{if(snapshot){chosen=slot;render(snapshot)}};
let monthList='', bookKey='';
el('sbMonth').onchange=()=>{
  renderBook(snapshot);
  el('sbCalendar').closest('.sbBookScroll').scrollTop=0;
};
function renderBook(full){
  const select=el('sbMonth'), months=[...new Set(full.calendar.map(d=>d.date.slice(0,7)))];
  if(monthList!==months.join(',')){
    monthList=months.join(',');
    select.replaceChildren(...months.map(m=>new Option(m.slice(0,4)+' 年 '+Number(m.slice(5))+' 月',m)));
  }
  const days=full.calendar.filter(d=>d.date.startsWith(select.value));
  const key=JSON.stringify([days,full.clock>='10:00',full.clock>='13:00',full.today]);
  if(bookKey===key)return;
  const portion=(day,slot)=>{
    const mark=day[slot],morning=slot==='am',cut=morning?'10:00':'13:00';
    const prefix='<td class="sbMobile sbSlotName">'+(morning?'上午':'下午')+'</td>';
    if(!mark){
      const pending=day.date===full.today&&full.clock<cut;
      const info=pending?'待 '+cut:morning?'無上午資料':'無下午資料';
      return prefix+`<td class="sbEmpty ${slot}" colspan="3">${info}</td>`;
    }
    const source=mark.stamp+' 牌告';
    const values=mark.values;
    const am=day.am?.values;
    return prefix+values.map((v,i)=>{
      const diff=!morning&&am?'，下午減上午 '+fmt(v-am[i]):'';
      return `<td class="${slot}" title="${labels[i]} · ${source}${diff}">${fmt(v)}</td>`;
    }).join('');
  };
  el('sbCalendar').innerHTML=days.map(day=>{
    const today=day.date===full.today, dow='日一二三四五六'[new Date(day.date+'T00:00:00Z').getUTCDay()];
    const backfilled=[day.am,day.noon].some(m=>m&&m.stamp.slice(0,10)>day.date);
    const late=day.am?.stamp.slice(11)>'10:00'||day.noon?.stamp.slice(11)>'13:00';
    const tag=today?'今天':backfilled?'回算':late?'補抓':'';
    const dateCell=`<th scope="row">${fmtDate(day.date)} <small>${dow}</small>${tag?'<span>'+tag+'</span>':''}</th>`;
    if(day.weekend)return '<tr class="sbWeekend">'+dateCell+'<td colspan="6">週末休市</td></tr>';
    if(day.holiday&&!day.am&&!day.noon)return '<tr class="sbWeekend">'+dateCell+'<td colspan="6">國定假日休市</td></tr>';
    return `<tr class="${today?'sbToday':''}">${dateCell}${portion(day,'am')}${portion(day,'noon')}</tr>`;
  }).join('');
  const legacy=full.archive||[];
  el('sbOld').hidden=!legacy.length;
  el('sbOldRows').innerHTML=legacy.map(r=>`<tr><td>${r.day} ${r.slot}</td>${r.values.map(t=>'<td>'+fmt(t)+'</td>').join('')}</tr>`).join('');
  el('sbBook').hidden=false;
  bookKey=key;
}

function buildSeries(){
  series=snapshot.trend.rows.map(row=>{
    const rfq=row.slot==='close'?null:periodView(row.slot).quotes.find(q=>q.date===row.date);
    return {...row,bank:rfq?.values||[]};
  });
}

function render(s){
  if(!s.noon||s.currency!==currency)throw new Error('資料不符，請重新整理。');
  if(snapshot?.today!==s.today||snapshot.auto!==s.auto)chosen=null;
  if(!s.taibor && snapshot?.taibor)s.taibor=snapshot.taibor;
  snapshot=s;
  const all=s.calendar.slice().reverse().flatMap(day=>slots.filter(k=>day[k]).map(k=>{
    const rfq=periodView(k).quotes.find(q=>q.date===day.date);
    return {...day[k],slot:k,date:day.date,bank:rfq?.values||[]};
  }));
  const slot=chosen||all.at(-1)?.slot||'am';
  data=periodView(slot);
  buildSeries();
  const current=all.filter(x=>x.slot===slot).at(-1);
  const today=s.calendar[0],warn=[];
  for(const k of slots)el(k).setAttribute('aria-pressed',String(k===slot));
  el('sbAdd').disabled=s.method!=='public-mid-median';
  el('refresh').disabled=!!s.refreshing;
  el('stamp').textContent=s.today+'　·　'+(s.refreshing?'更新中…':s.checked?'雲端檢查 '+s.checked.slice(5):'等待更新');
  renderBook(s);
  if(s.problem)warn.push(s.problem);
  if(s.weekend)warn.push('週末休市，顯示最近一筆紀錄。');
  else if(s.holiday)warn.push('國定假日休市，顯示最近一筆紀錄。');
  else for(const k of slots){
    if(s.clock>=timed(k)&&!today[k])warn.push(sessionName(k)+'尚無完整牌告。');
  }
  if(!current){
    el('sessionLabel').textContent=sessionName(slot)+'尚無估值';
    el('cards').innerHTML='<p>取得此時段的完整牌告後，將顯示三個天期。</p>';
    el('direction').textContent='每日 10:00、13:00 更新。';
    message(warn.join(' '));plot();return;
  }
  const same=all.filter(x=>x.slot===slot&&x.date<current.date).at(-1);
  const earlier=slot==='noon'&&all.find(x=>x.slot==='am'&&x.date===current.date);
  const prev=earlier||same;
  const prior=prev?.values;
  const compared=earlier?'較上午':same?'較 '+fmtDate(same.date)+sessionName(slot):'初次記錄';
  const r=data.history.find(v=>v.date===current.date);
  const late=current.stamp.slice(11)>timed(slot);
  const verified=r?.stamp===current.stamp&&r.terms.every((t,i)=>t.estimate===current.values[i]);
  el('sessionLabel').textContent=(current.date===s.today?'今日':fmtDate(current.date))+sessionName(slot)+
    (verified?SwapSite.label:'原始紀錄');
  el('cards').innerHTML=labels.map((term,i)=>{
    const v=current.values[i],diff=prior?v-prior[i]:null,q=current.bank[i];
    const side=diff==null?'':diff>0?'↑ 上升':diff<0?'↓ 下降':'持平';
    const quote=q==null?'':`<span class="actual">銀行 ${fmt(q)}　差額 ${fmt(v-q)}<br>${q===v?'銀行報價相同':q<v?'銀行報價較低':'銀行報價較高'}</span>`;
    const d=diff==null?'':diff===0?'持平':fmt(diff);
    return `<button class="card" data-index="${i}" aria-pressed="${i===selected}" aria-label="查看 ${term} 走勢，${SwapSite.label} ${fmt(v)}">
      <span class="term tenor" data-tenor="${term}">${term} <small>${[30,90,180][i]} 天</small></span>
      <strong>${fmt(v)}</strong><span class="change ${color(diff)}">${side&&diff?side.slice(0,1)+' ':''}${d}</span>
      <span class="base">${compared}</span>${quote}</button>`;
  }).join('');
  el('direction').textContent='臺銀 '+fmtDate(current.date)+' '+current.stamp.slice(11)+(late?' 補抓':' 牌告')+'　·　'+(verified?SwapSite.label:'原始紀錄')+'　·　台幣／'+name+'（遠期 − 即期）'+
    (current.bank.some(v=>v!=null)?'　·　差額 ＝ '+(verified?SwapSite.label:'紀錄')+' − 銀行報價':'');
  message(warn.join(' '));plot();
}
const tabs=[...el('terms').querySelectorAll('button')];
el('showBank').onchange=()=>plot();
function selectTerm(i){
  selected=i;
  el('cards').querySelectorAll('button').forEach((c,j)=>c.setAttribute('aria-pressed',String(i===j)));
  plot();
}
tabs.forEach(b=>b.onclick=()=>selectTerm(b.dataset.tenor?labels.indexOf(b.dataset.tenor):null));
el('cards').onclick=e=>{
  const b=e.target.closest('button');
  if(b)selectTerm(+b.dataset.index===selected?null:+b.dataset.index);
};

let hit=[];
const visibleTerms=()=>selected===null?labels.map((_,i)=>i):[selected];
function marker(x,y,r,kind){
  if(kind==='bank')return `<path d="M${x} ${y-r} l${r} ${r} -${r} ${r} -${r} -${r} Z" fill="white" stroke="var(--series)" stroke-width="1.8"/>`;
  if(kind==='close')return `<circle cx="${x}" cy="${y}" r="${r*.87}" fill="white" stroke="var(--series)" stroke-width="1.5"/>`;
  const paint=`fill="var(--series)" stroke="white" stroke-width="${r<3 ? 0.65 : 1.1}"`;
  if(kind==='noon')return `<rect x="${x-r}" y="${y-r}" width="${2*r}" height="${2*r}" rx=".7" ${paint}/>`;
  return `<circle cx="${x}" cy="${y}" r="${r}" ${paint}/>`;
}
function plot(){
  const n=series.length, width=graph.clientWidth;
  svg.style.display=n?'':'none';
  const height=svg.clientHeight;
  const active=visibleTerms();
  el('sbTip').hidden=true;
  tabs.forEach(tab=>tab.setAttribute('aria-pressed',String(selected===null?!tab.dataset.tenor:tab.dataset.tenor===labels[selected])));
  el('plotTitle').textContent=selected===null?'近 30 天點數走勢':labels[selected]+' 近 30 天走勢';
  if(!snapshot||width<100){svg.replaceChildren();hit=[];return}
  const range=snapshot.trend;
  const days=new Set(series.map(v=>v.date));
  el('range').textContent=fmtDate(range.start)+' – '+fmtDate(range.end)+' · '+days.size+' 天有資料';
  for(const slot of [...slots,'close'])el(slot+'Key').hidden=!series.some(v=>v.slot===slot);
  el('closeHint').hidden=el('closeKey').hidden;
  el('bankKey').hidden=!series.some(x=>active.some(i=>x.bank[i]!=null));
  if(!n){
    svg.replaceChildren();hit=[];el('trend').textContent='近 30 天尚無可用的盤中或收盤資料。';return;
  }
  markIndex=n-1;
  const start=series[0],end=series.at(-1);
  const compare=el('showBank').checked;
  const vals=series.flatMap(row=>active.flatMap(i=>[row.values[i],compare?row.bank[i]:null])).filter(Number.isFinite);
  const low=Math.min(...vals), high=Math.max(...vals), raw=Math.max(10,(high-low)/5);
  const magnitude=10**Math.floor(Math.log10(raw));
  const step=Math.ceil(raw/magnitude)*magnitude;
  let lo=Math.floor(low/step)*step,hi=Math.ceil(high/step)*step;
  if(hi===lo){hi+=step;lo-=step}
  const left=width<450?60:76,right=22,bottom=height-34;
  const totalDays=dayAge(range.end,range.start)+1;
  const dx=(width-left-right)/totalDays;
  const dayX=d=>left+(d+.5)*dx;
  // Keep weekends on the time axis and split paired marks within their date.
  const x=i=>dayX(dayAge(series[i].date,range.start))+
    (series[i+1]?.date===series[i].date ? -0.25 : series[i-1]?.date===series[i].date ? 0.25 : 0)*dx;
  const y=v=>14+(hi-v)*(bottom-14)/(hi-lo);
  const decimals=step%10000===0?2:step%1000===0?3:step%100===0?4:step%10===0?5:6;
  svg.setAttribute('viewBox','0 0 '+width+' '+height);
  let m='';
  for(let k=lo;k<=hi;k+=step){
    m+=`<path d="M${left-4} ${y(k)} H${width-right+5}" stroke="${k===0?'#97b2b7':'#e0e8eb'}"/><text x="${left-10}" y="${y(k)+4}" text-anchor="end">${(k/1e6).toFixed(decimals)}</text>`;
  }
  const count=Math.min(totalDays,Math.max(2,1+Math.floor((width-left-right)/65)));
  for(let j=0;j<count;j++){
    const offset=count===1?0:Math.round(j*(totalDays-1)/(count-1));
    const d=new Date(Date.parse(range.start)+offset*86400000).toISOString().slice(0,10);
    m+=`<text x="${dayX(offset)}" y="${height-10}" text-anchor="middle">${fmtDate(d)}</text>`;
  }
  hit=series.map((item,i)=>({item,x:x(i),ys:item.values.map(y)}));
  const radius=dx<10?2.1:dx<18?3:4;
  for(const i of active){
    const points=hit.map(p=>p.x+','+p.ys[i]).join(' ');
    m+=`<g data-tenor="${labels[i]}"><polyline points="${points}" stroke="var(--series)" stroke-width="${dx<10?1.6:2.3}" stroke-linejoin="round" fill="none"/>`;
    for(const p of hit){
      m+=marker(p.x,p.ys[i],radius,p.item.slot);
      if(compare&&p.item.bank[i]!=null)m+=marker(p.x,y(p.item.bank[i]),radius+1.8,'bank');
    }
    m+='</g>';
  }
  svg.innerHTML=m+`<g id="sbCursor" visibility="hidden"><path d="M0 5V${bottom+5}" stroke="#7e9695" stroke-dasharray="3 3"/>`+
    active.map(i=>`<circle data-tenor="${labels[i]}" r="4.5" stroke="white" stroke-width="1.5" fill="var(--series)"/>`).join('')+'</g>';
  const trend=el('trend');
  if(n<2){trend.textContent='累積兩筆點數後顯示變化。';return}
  trend.innerHTML='<span class="period"></span>'+active.map(i=>
    `<span class="tenor" data-tenor="${labels[i]}">${labels[i]} <b>${arrow(end.values[i]-start.values[i])}</b></span>`).join('');
  trend.querySelector('.period').textContent=fmtDate(start.date)+' '+sessionName(start.slot)+' 至 '+fmtDate(end.date)+' '+sessionName(end.slot);
}
function showPoint(i){
  if(!hit[i])return;
  markIndex=i;
  const {item,x,ys}=hit[i],tip=el('sbTip'),active=visibleTerms();
  const time=item.stamp?' '+item.stamp.slice(11):'';
  tip.innerHTML='<strong></strong>'+active.map(j=>
    `<div><span class="tenor" data-tenor="${labels[j]}">${labels[j]}</span><b>${fmt(item.values[j])}</b></div>`+
    (!el('showBank').checked||item.bank[j]==null?'':`<small>銀行詢價 ${fmt(item.bank[j])}</small>`)).join('');
  tip.querySelector('strong').textContent=fmtDate(item.date)+' '+sessionName(item.slot)+time;
  tip.hidden=false;
  tip.style.left=Math.max(0,Math.min(graph.clientWidth-tip.offsetWidth,x+tip.offsetWidth+12>graph.clientWidth?x-tip.offsetWidth-8:x+8))+'px';
  const cursor=el('sbCursor');
  cursor.setAttribute('transform','translate('+x+' 0)');
  cursor.querySelectorAll('circle').forEach((c,k)=>c.setAttribute('cy',ys[active[k]]));
  cursor.setAttribute('visibility','visible');
}
function hidePoint(){el('sbTip').hidden=true;el('sbCursor')?.setAttribute('visibility','hidden')}
function pointAt(e){
  if(!hit.length)return;
  const pos=e.clientX-svg.getBoundingClientRect().left;
  showPoint(hit.reduce((a,b,i)=>Math.abs(hit[a].x-pos)<Math.abs(b.x-pos)?a:i,0));
}
graph.tabIndex=0;
graph.onpointermove=graph.onpointerdown=pointAt;
graph.onpointerleave=graph.onblur=hidePoint;
graph.onkeydown=e=>{
  if(e.key==='Escape')hidePoint();
  if(['ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault();showPoint(Math.max(0,Math.min(hit.length-1,markIndex+(e.key==='ArrowRight'?1:-1))));
  }
};
let plotFrame;
new ResizeObserver(()=>{cancelAnimationFrame(plotFrame);plotFrame=requestAnimationFrame(plot)}).observe(graph);
async function request(path,options={}){
  const cancel=new AbortController(), timer=setTimeout(()=>cancel.abort(),12000);
  try{
    const r=await SwapSite.read(endpoint+path,{...options,cache:'no-store',signal:cancel.signal});
    const s=await r.json();
    if(!r.ok)throw new Error(s.error||'雲端資料暫時無法使用。');
    if(!s.today||!Array.isArray(s.history)||s.currency!==currency||!s.noon)throw new Error('資料格式不符。');
    return s;
  }finally{clearTimeout(timer)}
}
async function refresh(manual=false){
  if(location.protocol==='file:'){
    message('請從線上看板開啟。');
    el('stamp').textContent='離線';return;
  }
  if(saving||loading)return;
  clearTimeout(retry);
  const token=++seq;loading=true;
  try{
    const s=await request(manual?'/refresh':'');
    if(token!==seq)return;
    render(s);
    if(s.refreshing)retry=setTimeout(()=>refresh(),4000);
  }catch{
    if(token!==seq)return;
    message('無法連到每日估值服務。請稍後再按更新資料。'+(data?.latest?'目前顯示上次取得的數值。':''));
    el('refresh').disabled=false;el('stamp').textContent='未連線';el('stamp').dataset.warn='true';
  }finally{loading=false}
}
function setEdit(day,slot=el('sbSlot').value){
  el('sbSlot').value=slot;
  const existing=periodView(slot).quotes.find(r=>r.date===day);
  previous=existing?existing.values.slice():null;
  pending=null;
  el('sbForm').hidden=false;el('sbAsk').hidden=true;
  el('sbTitle').textContent=name+(existing?' · 修改銀行報價':' · 記錄銀行報價');
  el('sbDay').value=day;
  fields.forEach((f,i)=>{f.value=previous?.[i]==null?'':(previous[i]/1000000).toFixed(6)});
  el('sbRemove').hidden=!existing;
  el('sbEditHint').textContent=(existing?'此時段已有報價，清空個別欄位可移除該天期。':'')+
    '未詢價的天期可留白。報價只存於此瀏覽器，不會上傳或調整估值。共用電腦請留意其他使用者可能看見。';
  el('sbError').textContent='';
  dialog.scrollTop=0;
}
function openDialog(){
  if(!snapshot)return;
  el('sbDay').max=data.today;
  const records=['am','noon'].flatMap(slot=>periodView(slot).quotes.map(r=>({...r,slot})))
    .sort((a,b)=>(b.date+b.slot).localeCompare(a.date+a.slot));
  el('sbRecords').innerHTML=records.length?
    '<div class="scroller"><table><thead><tr><th>詢價日期與時段</th><th>1M</th><th>3M</th><th>6M</th><th></th></tr></thead><tbody>'+
    records.map(r=>`<tr><td>${r.date} ${sessionName(r.slot)}</td>${r.values.map(v=>'<td>'+fmt(v)+'</td>').join('')}<td><button type="button" data-slot="${r.slot}" data-rfq="${r.date}">編輯</button></td></tr>`).join('')+
    '</tbody></table></div>':'';
  setEdit(data.today,chosen||(snapshot.clock>='12:00'?'noon':'am'));
  dialog.showModal();
}
el('sbDay').onchange=e=>{if(e.target.value)setEdit(e.target.value)};
el('sbSlot').onchange=()=>setEdit(el('sbDay').value);
el('sbRecords').onclick=e=>{if(e.target.dataset.rfq&&!saving)setEdit(e.target.dataset.rfq,e.target.dataset.slot)};
el('sbAdd').onclick=()=>openDialog();

el('sbClose').onclick=el('sbCancel').onclick=()=>{if(!saving)dialog.close()};
dialog.addEventListener('cancel',e=>{if(saving)e.preventDefault()});
el('sbBack').onclick=()=>{
  pending=null;el('sbAsk').hidden=true;el('sbForm').hidden=false;el('sbError').textContent='';
};
function confirm(action){
  const date=el('sbDay').value, remove=action==='delete';
  el('sbError').textContent='';
  const slot=el('sbSlot').value;
  pending={currency,date,slot,action,previous};
  const items=[];
  if(!remove){
    for(const [i,f] of fields.entries()){
      const value=f.value.trim().replace('−','-').replace('＋','+');
      if(value&&!/^[+-]?(?:0(?:\.\d{1,6})?|\.\d{1,6})$/.test(value)&&!(usd&&/^[+-]?[1-9]\.\d{1,6}$/.test(value))){
        const num=Number(value);
        const tooBig=Number.isFinite(num)&&Math.abs(num)>=(usd?10:1);
        el('sbError').textContent=tooBig
          ? labels[i]+' 數值過大，請填每 1 '+name+' 的台幣小數價差，勿填即期匯率或整數點。'
          : labels[i]+' 格式不符，請填每 1 '+name+' 的台幣小數價差（最多六位小數，保留正負號）。';
        f.focus();return;
      }
      pending[labels[i]]=value;
      if(value)items.push(labels[i]+'  '+fmt(Math.round(Number(value)*1e6)));
      else if(previous?.[i]!=null)items.push(labels[i]+'  移除');
    }
    if(!fields.some(f=>f.value.trim())){el('sbError').textContent='請至少輸入一個天期。';return}
  }
  const note='只存於此瀏覽器供比對，不會改變估值或預測。';
  el('sbConfirmText').textContent=remove?`確定刪除 ${date} ${sessionName(slot)}的詢價紀錄？${note}`:
    `${date} ${sessionName(slot)}　SELL / BUY\n${items.join('\n')}\n${previous?'將替換此時段紀錄。':''}${note}`;
  el('sbForm').hidden=true;el('sbAsk').hidden=false;
  el('sbConfirm').textContent=remove?'確認刪除':'確認儲存';
  el('sbConfirm').focus();
}
el('sbForm').onsubmit=e=>{e.preventDefault();confirm('save')};
el('sbRemove').onclick=()=>confirm('delete');
el('sbConfirm').onclick=async()=>{
  if(saving||!pending)return;
  saving=true;++seq;clearTimeout(retry);
  el('sbConfirm').disabled=el('sbBack').disabled=true;
  try{
    const s=await request('/quote',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pending)});
    render(s);dialog.close();
    el('stamp').textContent=(pending.action==='delete'?'已刪除報價':'已儲存 '+pending.date+' '+sessionName(pending.slot)+'報價')+'，基準不變';
    pending=null;
  }catch(e){el('sbError').textContent=e.message||'儲存失敗，請確認瀏覽器允許儲存。'}
  finally{saving=false;el('sbConfirm').disabled=el('sbBack').disabled=false}
};

let reading=false;
async function readContext(){
  if(reading||!el('context').open)return;
  reading=true;
  const get=async url=>{
    try{
      const response=await SwapSite.read(url,{cache:'no-store',signal:AbortSignal.timeout(15000)});
      if(response.ok)return await response.json();
    }catch{}
    return null;
  };
  const [q,b,boc]=await Promise.all([get('/api/quotes'),get('/api/benchmarks'),usd?null:get('/api/usdcny')]);
  const row=q?.intraday?.at(-1)??q?.daily?.at(-1);
  const rates=el('ratesBox');
  rates.replaceChildren();
  function line(label,value,date){
    const div=document.createElement('div');
    for(const [tag,content] of [['span',label],['b',value],['small',date||'']]){
      const cell=document.createElement(tag);cell.textContent=content;div.append(cell);
    }
    rates.append(div);
  }
  for(const code of usd?['USD']:['CNY','USD']){
    const pair=row?.rates?.[code]?.[0];
    line(code+'/TWD 即期中價',pair?((pair[0]+pair[1])/200000).toFixed(5):'暫缺',row?'臺銀 '+row.time:'');
  }
  if(!usd)line('USD/CNY 即期中價',boc?.quote?boc.quote.mid.toFixed(5):'暫缺',boc?.quote?'中國銀行 '+boc.quote.time:'');
  const curve=a=>a.map((v,i)=>labels[i]+' '+Number(v).toFixed(5)+'%').join('　');
  const tw=snapshot?.taibor;
  line('台幣 TAIBOR',tw?curve(tw.rates):'暫缺',tw?tw.date+(tw.date===snapshot.today?'':'（前值）'):'');
  const ref=b?.curves?.[currency];
  if(usd)line('美元隔夜 SOFR',ref?.verifiedOvernight!=null?Number(ref.verifiedOvernight).toFixed(2)+'%':'暫缺',ref?.overnightDate?ref.overnightDate+(ref.live?'':'（快取）'):'');
  else line('境內人民幣 SHIBOR',ref?.rates?curve(labels.map(k=>ref.rates[k])):'暫缺',ref?.date?ref.date+(ref.live?'':'（快取）'):'');
  el('rateHelp').textContent=(usd?'美元利率相對台幣越高，其他條件相同時，美元遠期減即期通常越低。美元資金供需和避險成本也會影響銀行報價。隔夜 SOFR 只供觀察美元資金成本，不能直接當作 1M、3M 或 6M 利率。':
    '台幣與人民幣利差、美元交叉匯率和資金供需都可能影響點數。境內人民幣利率和銀行實際的離岸資金成本可能不同。')+
    '請留意各項行情的更新日期。';
  reading=false;
}
el('context').ontoggle=readContext;
el('refresh').onclick=()=>{refresh(true);readContext()};
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
window.addEventListener('swap-clock',()=>refresh());
window.addEventListener('online',()=>refresh(true));
setInterval(()=>{if(!document.hidden){refresh();readContext()}},60000);
refresh();
})();
