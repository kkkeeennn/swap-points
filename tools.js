if(new URLSearchParams(location.search).get("from")==="usd")document.getElementById("backSwap").href="./usd.html";

(()=>{
const by=id=>document.getElementById(id);
const colors=['#3366f2','#08a38e','#f29227'];
const labels=['30 天','90 天','180 天'];
const termDays=[30,90,180];
const source='https://rate.bot.com.tw/xrt/';
const offline=location.protocol==='file:';
const fromParam=(new URLSearchParams(location.search).get('from')||'').toLowerCase();
let state=null,benchState=null,active=fromParam==='usd'?'USD':'CNY',mode='daily',failure='',busy=false,remaining=0;
let directQuote=null,directBusy=false,directError=false;

const short=t=>t.slice(5,10).replace('-','/');
const asTime=t=>new Date(t.replace(' ','T')+'+08:00').getTime();
const fmt=(n,showPlus=true)=>n==null?'—':(n<0?'−':showPlus&&n>0?'+':'')+(Math.abs(n)/1e5).toFixed(Number.isInteger(n)?5:6);
const fmtPips=n=>n==null?'—':(n<0?'−':n>0?'+':'')+(Math.abs(n)/10).toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1})+' pips';
const fmtAnn=(pts,spot,days)=>pts==null||!spot?'—':((pts<0?'−':pts>0?'+':'')+(Math.abs(pts)/spot*(365/days)*100).toFixed(2)+'%');
const mid=pair=>(pair[0]+pair[1])/2;
const dot=i=>'<i class="dot" style="background:'+colors[i]+'"></i>';
const strTime=t=>t.length===8?t:short(t)+' '+t.slice(11);
const group=(tag,list)=>'<tr>'+list.map(x=>'<'+tag+'>'+x+'</'+tag+'>').join('')+'</tr>';

const asPoint=r=>{
  const pairs=r.rates[active];
  const [spot,...forwards]=pairs.map(mid);
  const spotSides=pairs[0];
  const bidPts=pairs.slice(1).map(q=>q[0]-spotSides[0]);
  const askPts=pairs.slice(1).map(q=>q[1]-spotSides[1]);
  return {time:r.time,p:forwards.map(f=>f-spot),bidPts,askPts,forwards,close:r.close,spot};
};

function fillTable(id,head,values,rowClasses=[]){
  by(id).innerHTML='<thead>'+group('th',head)+'</thead><tbody>'+values.map((v,idx)=>'<tr'+(rowClasses[idx]?' class="'+rowClasses[idx]+'"':'')+'>'+v.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody>';
}

const TW_HOLIDAYS={
  2026:new Set('0101 0216 0217 0218 0219 0220 0227 0403 0406 0501 0619 0925 0928 1009 1026 1225'.split(' ')),
  2027:new Set('0101 0204 0205 0208 0209 0210 0301 0405 0406 0430 0609 0915 0928 1011 1025 1224 1231'.split(' '))
};
function taipeiClock(){
  const d=new Date(Date.now()+28800000);
  const iso=d.toISOString();
  const day=d.getUTCDay(); // 0 Sun .. 6 Sat
  const year=d.getUTCFullYear();
  const mmdd=iso.slice(5,7)+iso.slice(8,10);
  const holiday=day>=1&&day<=5&&Boolean(TW_HOLIDAYS[year]?.has(mmdd));
  const biz=day>=1&&day<=5&&!holiday;
  const hhmm=d.getUTCHours()*100+d.getUTCMinutes();
  return {date:iso.slice(0,10),weekday:day>=1&&day<=5,holiday,biz,open:biz&&hhmm>=900&&hhmm<=1610,afterClose:biz&&hhmm>1610};
}

function freshness(){
  const last=mode==='intraday'?state?.intraday?.at(-1):state?.daily?.at(-1);
  const warn=offline?'請開啟線上網址以取得行情。':failure||state?.error;
  let msg=warn||'',tone='warn',status='臺銀牌告',ok='false';
  const clk=taipeiClock();
  if(offline){status='離線範例';}
  else if(warn){status=busy?'查詢中':'更新失敗';}
  else if(!last){status=busy||!state?'正在查詢':'尚無牌告';}
  else{
    const age=Math.floor((Date.now()-asTime(last.time))/60000);
    const checkAge=state?.checked?Math.floor((Date.now()-asTime(state.checked))/60000):0;
    const isToday=last.time.slice(0,10)===clk.date;
    if(!clk.weekday){
      ok='closed';
      status='週末休市 · '+short(last.time)+(last.close?' 收盤':' 最後觀測');
    }else if(clk.holiday){
      ok='closed';
      status='國定假日休市 · '+short(last.time)+(last.close?' 收盤':' 最後觀測');
    }else if(!isToday){
      if(!clk.open&&!clk.afterClose){
        ok='closed';
        status=last.close?'盤前 · 前次收盤':'盤前 · 前次觀測';
      }else{
        ok='false';
        status='非今日牌告';
        msg='目前僅取得 '+short(last.time)+' 歷史牌告，請確認臺銀今日是否開盤或點擊更新行情。';
      }
    }else if(age<-2){
      ok='false';
      status='時間待核對';
      msg='請確認電腦系統時間與臺銀掛牌時間。';
    }else if(last.close){
      ok='closed';
      status='已確認收盤 · '+last.time.slice(11);
    }else if(clk.afterClose){
      ok='closed';
      status='盤後 · 最後觀測 '+last.time.slice(11);
      msg=mode==='intraday'?'分時資料顯示一般牌告，收盤請查看近 30 日。':'尚未取得當日收盤，暫列最後觀測。';
    }else if(age<=15){
      ok='true';
      status='臺銀定時牌告';
    }else if(checkAge<=35&&age<=60){
      ok='true';
      status='連線正常 · 牌告未變 ('+age+'m)';
    }else if(checkAge<=35){
      ok='true';
      status='連線正常 · 距改價 '+age+'m';
      tone='info';
      msg='系統連線正常，惟臺銀已 '+age+' 分鐘未調整牌告；企業實際成交前請向銀行 TMU 確認即時報價。';
    }else{
      ok='false';
      status='距查詢 '+checkAge+' 分鐘';
      msg='雲端資料尚未更新，請核對最後牌告時間。';
    }
  }
  if(!offline&&state&&mode==='spot'&&state.spotIssues.includes(active)){
    msg+=(msg?' ':'')+'今日即期明細更新失敗，請留意最後一筆時間。';
    status='即期資料待更新';ok='false';tone='warn';
  }
  const spotTime=state?.spot?.[active]?.at(-1)?.[0];
  if(!offline&&mode==='spot'&&spotTime&&last&&last.time.slice(0,10)===state.today&&spotTime.slice(0,5)!==last.time.slice(11)){
    msg+=(msg?' ':'')+'即期明細截至 '+spotTime+'，即遠期合併牌告截至 '+last.time.slice(11)+'。點數只採同批報價。';
    tone='info';
  }
  by('status').textContent=status;
  by('status').title=msg||status;
  by('status').dataset.ok=ok;
  by('auto').textContent=offline?'離線檢視':'每 3 分鐘自動確認';
  by('notice').hidden=!msg;
  by('notice').dataset.tone=tone;
  by('notice').textContent=msg;
  by('quoteAt').textContent=last?(offline?'歷史日期 '+last.time.slice(0,10):(last.close?'臺銀收盤 ':'臺銀觀測 ')+last.time.replaceAll('-','/')):!state&&!failure?'正在查詢臺銀牌告…':'暫無有效報價';
  by('checkedAt').textContent=state?.checked?'雲端上次檢查 '+(state.checked.slice(0,10)===last?.time.slice(0,10)?state.checked.slice(11):state.checked):'';
}

const symbol=()=>active+'/TWD';
const currency=()=>active==='CNY'?'人民幣':'美元';

function spotRates(last){
  for(const code of ['CNY','USD']){
    const key=code.toLowerCase()+'Twd';
    const sides=last?.rates[code][0];
    by(key+'Price').textContent=last?fmt(mid(sides),false):'—';
    by(key+'Stamp').textContent=last?'臺銀 '+strTime(last.time):state||failure?'尚無報價':'查詢中';
    by(key+'Sides').textContent=last?'買入 '+fmt(sides[0],false)+'　賣出 '+fmt(sides[1],false)+' 台幣（價差 '+fmt(sides[1]-sides[0],false)+'）':'';
  }
}

function spark(rows,j){
  if(rows.length<2)return '';
  const seq=rows.map(r=>r.p[j]),lo=Math.min(...seq),hi=Math.max(...seq),c=colors[j];
  const ts=rows.map(r=>asTime(mode==='intraday'?r.time:r.time.slice(0,10)+' 00:00'));
  const x=i=>2+116*(ts[i]-ts[0])/(ts.at(-1)-ts[0]||1);
  const y=v=>hi===lo?23:41-35*(v-lo)/(hi-lo);
  const path='M'+seq.map((v,i)=>x(i).toFixed(2)+' '+y(v).toFixed(2)).join('L');
  return '<svg class="spark" viewBox="0 0 124 52" preserveAspectRatio="none" aria-hidden="true"><title>'+labels[j]+(mode==='intraday'?'今日':'近 30 日')+'點數走勢</title><defs><linearGradient id="g'+j+'" x1="0" x2="0" y1="0" y2="1"><stop stop-color="'+c+'" stop-opacity=".2"/><stop offset="1" stop-color="'+c+'" stop-opacity=".01"/></linearGradient></defs>'+
    '<path d="'+path+'V52H2Z" fill="url(#g'+j+')"/><path d="'+path+'" fill="none" stroke="'+c+'" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>'+
    '<circle cx="118" cy="'+y(seq.at(-1))+'" r="3.6" fill="'+c+'" stroke="white" stroke-width="1.4"/></svg>';
}

function overview(daily,rows){
  const intraday=mode==='intraday';
  const samples=intraday?rows:daily;
  const end=samples.at(-1),prev=samples.at(-2);
  by('cards').innerHTML=labels.map((name,i)=>{
    const v=end?.p[i],d=prev?v-prev.p[i]:null,days=termDays[i];
    const tag=v==null?'':'<span class="tag '+(v>0?'positive':v<0?'negative':'')+'">'+(v>0?'升水':v<0?'貼水':'平價')+'</span>';
    const change=d==null?(end?'暫無前值':state||failure?'暫無資料':'查詢中'):d===0?'持平':(d>0?'↑ ':'↓ ')+fmt(d);
    const ann=end?fmtAnn(v,end.spot,days):'—';
    const pips=fmtPips(v);
    const dual=end?fmt(end.bidPts[i])+' / '+fmt(end.askPts[i]):'—';
    return '<article class="panel card"><div><div class="cardTop"><h2>'+dot(i)+name+' <small>約 '+[1,3,6][i]+'M</small></h2>'+tag+'</div>'+
      '<div class="priceRow"><strong>'+fmt(v)+'</strong>'+spark(samples,i)+'</div>'+
      '<div class="tmuMetrics"><div><span>標準點數</span><b>'+pips+'</b></div><div><span>隱含年化</span><b>'+ann+'</b></div>'+
      '<div class="full"><span>牌告同側差（買入 / 賣出）</span><b>'+dual+'</b></div></div></div>'+
      '<div class="cardBottom"><span>'+(prev?'較 '+(intraday?prev.time.slice(11):short(prev.time)):'')+'<b class="'+(d>0?'up':d<0?'down':'')+'">'+change+'</b></span>'+
      '<span class="fwdAction">遠期中價 <b>'+fmt(end?.forwards[i],false)+'</b> · <button type="button" class="linkBtn" data-jump-tmu="'+i+'">比價 →</button></span></div></article>';
  }).join('');
  by('cards').querySelectorAll('[data-jump-tmu]').forEach(btn=>{
    btn.onclick=()=>jumpToTmuFromCard(Number(btn.dataset.jumpTmu));
  });
  by('example').textContent=end?currency()+'兌台幣 · 30 天\n遠期中價 '+fmt(end.forwards[0],false)+' − 即期中價 '+fmt(end.spot,false)+' ＝ '+fmt(end.p[0])+'（'+fmtPips(end.p[0])+'，隱含年化 '+fmtAnn(end.p[0],end.spot,30)+'）':'參考點數 ＝ 遠期中價 − 即期中價';
}

function currentPrices(last,daily){
  by('formula').hidden=!last;
  if(!last)return;
  const pt=asPoint(last),points=pt.p;
  const prev=daily.at(-2),before=daily.at(-6);
  fillTable('changes',['天期',prev?short(prev.time)+' 點數':'前筆點數','較前筆變動',before?'較 '+short(before.time)+' 變動':'較 5 筆前'],
    labels.map((s,i)=>[s,fmt(prev?.p[i]),fmt(prev?points[i]-prev.p[i]:null),fmt(before?points[i]-before.p[i]:null)]));
  const c=mid(last.rates.CNY[0]),u=mid(last.rates.USD[0]);
  by('comparison').innerHTML='<span>美元／台幣 <strong>'+fmt(u,false)+'</strong></span><span>人民幣／台幣 <strong>'+fmt(c,false)+'</strong></span><span>臺銀交叉推算 USD/CNY <strong>'+(u/c).toFixed(5)+'</strong></span><small>台幣交叉匯率由臺銀同批中價推算，可與中國銀行直接牌告交叉核對。</small>';
  fillTable('prices',[active+'/TWD','買入','賣出','中價','中價點數','標準點數 (pips)','牌告同側差（買入 / 賣出）','隱含年化'],
    last.rates[active].map((q,i)=>[
      i?labels[i-1]:'即期',
      fmt(q[0],false),
      fmt(q[1],false),
      fmt(mid(q),false),
      i?fmt(points[i-1]):'—',
      i?fmtPips(points[i-1]):'—',
      i?fmt(pt.bidPts[i-1])+' / '+fmt(pt.askPts[i-1]):'—',
      i?fmtAnn(points[i-1],pt.spot,termDays[i-1]):'—'
    ]));
}

function summaryPoints(rows){
  const isDay=mode==='daily',end=rows.at(-1),prev=rows.at(-2);
  by('summaryTitle').textContent=isDay?'點數摘要':'盤中點數摘要';
  const spread=end?end.p[2]-end.p[0]:0;
  const explain=end?'180 天點數'+(spread?'比 30 天'+(spread>0?'高 ':'低 ')+fmt(Math.abs(spread),false)+'（90 天隱含年化 '+fmtAnn(end.p[1],end.spot,90)+'）。':'與 30 天相同。'):'';
  let line=isDay?'暫無可比較的點數。':'今日尚無同時取得的即期與遠期牌告。';
  if(end&&!prev)line='目前只有 '+strTime(end.time)+' 這一筆，等待下一次不同掛牌時間才能比較。';
  if(prev){
    const diff=end.p.map((v,i)=>v-prev.p[i]),ref=isDay?short(prev.time):prev.time.slice(11);
    const up=diff.filter(v=>v>0).length,down=diff.filter(v=>v<0).length;
    const turnUp=end.p.every((v,i)=>v>0&&prev.p[i]<0),turnDown=end.p.every((v,i)=>v<0&&prev.p[i]>0);
    const direction=turnUp?'三個天期都由貼水轉為升水':turnDown?'三個天期都由升水轉為貼水':up===3?'三個天期全數上升':down===3?'三個天期全數下降':up+down===0?'三個天期點數都持平':[up&&up+' 個上升',down&&down+' 個下降',(3-up-down)&&(3-up-down)+' 個持平'].filter(Boolean).join('、');
    line=(isDay?short(end.time):end.time.slice(11))+' 相較 '+ref+'，'+direction+'。';
    if(up+down){
      const big=Math.max(...diff.map(Math.abs));
      const biggest=labels.filter((_,i)=>Math.abs(diff[i])===big);
      if(biggest.length===1)line+=biggest[0]+'變動最大，'+(diff[labels.indexOf(biggest[0])]>0?'上升 ':'下降 ')+fmt(big,false)+'。';
    }
    if(!isDay&&up+down===0){
      const move=end.spot-prev.spot;
      line+=move===0?'即期與遠期中價都沒變。':'即期和遠期中價同步變動，價差不變。';
    }
  }
  by('trend').innerHTML=line+'<small>'+explain+'</small>';
}

function summarySpot(rows){
  by('summaryTitle').textContent='即期摘要';
  if(!rows.length){by('trend').textContent='當日沒有可驗證的即期明細。';return}
  const seq=rows.map(r=>r.p[0]),v=seq.at(-1),delta=v-seq[0];
  by('trend').innerHTML=rows.at(-1).time+' 即期中價 '+fmt(v,false)+(seq.length===1?'，目前只有一筆資料。':'，較首筆 '+fmt(seq[0],false)+(delta?' 變動 '+fmt(delta):' 持平')+'。<small>今日區間 '+fmt(Math.min(...seq),false)+' 至 '+fmt(Math.max(...seq),false)+'。</small>');
}

let shown=[true,true,true],chartRows=[];
function legend(){
  const spot=mode==='spot',box=by('legend');
  const swatch=i=>'<i style="background:'+colors[i]+'"></i>';
  if(spot){box.innerHTML='<span>'+swatch(0)+'即期中價</span>';return}
  if(!box.querySelector('button')){
    box.innerHTML=labels.map((name,i)=>'<button data-line="'+i+'">'+swatch(i)+name+'</button>').join('');
  }
  box.querySelectorAll('button').forEach((b,i)=>{
    b.setAttribute('aria-pressed',shown[i]);
    b.title=shown[i]&&shown.filter(Boolean).length===1?'顯示全部天期':(shown[i]?'隱藏':'顯示')+labels[i];
    b.setAttribute('aria-label',labels[i]+'走勢');
  });
}
by('legend').onclick=e=>{
  const item=e.target.closest('button');
  if(!item)return;
  const i=Number(item.dataset.line);
  shown[i]=!shown[i];
  if(!shown.some(Boolean))shown.fill(true);
  legend();chart(chartRows);
};

function chart(rows){
  const host=by('plot'),spot=mode==='spot',isDay=mode==='daily';
  host.hidden=!rows.length;
  if(!rows.length){host.innerHTML='';return}
  if(!host.clientWidth)return;
  const series=spot?[0]:[0,1,2].filter(i=>shown[i]);
  const w=host.clientWidth,h=host.clientHeight,top=15,bottom=h-32;
  const values=rows.flatMap(r=>series.map(i=>r.p[i])),lo=Math.min(...values),hi=Math.max(...values);
  const delta=hi-lo||Math.max(Math.min(100,Math.abs(lo)*0.004),4),unit=Math.pow(10,Math.floor(Math.log10(delta/4)));
  const step=Math.max(0.5,[1,2,2.5,5,10].find(v=>v*unit>=delta/4)*unit);
  const floor=Math.floor(lo/step)*step-(hi===lo?2*step:0);
  const ceil=Math.ceil(hi/step)*step+(hi===lo?2*step:0);
  const decimals=Math.min(6,Math.max(2,5-Math.floor(Math.log10(step))+(step%Math.pow(10,Math.floor(Math.log10(step)))?1:0)));
  const left=(spot?25:24)+decimals*7,right=17;
  const times=rows.map(r=>asTime(isDay?r.time.slice(0,10)+' 00:00':spot?state.today+' '+r.time:r.time));
  const x=i=>rows.length===1?(w+left-right)/2:left+(w-left-right)*(times[i]-times[0])/(times.at(-1)-times[0]||1);
  const y=v=>top+(ceil-v)*(bottom-top)/(ceil-floor||1);
  let html='<svg role="img" aria-label="'+symbol()+by('chartTitle').textContent+'，下方可展開完整數值" viewBox="0 0 '+w+' '+h+'">';
  for(let i=0;i<12&&floor+i*step<=ceil+0.001;i++){
    const v=floor+i*step;
    html+='<line x1="'+left+'" x2="'+(w-right)+'" y1="'+y(v)+'" y2="'+y(v)+'" stroke="'+(Math.abs(v)<0.01?'#a4b4cb':'#dce4f0')+'" stroke-dasharray="'+(Math.abs(v)<0.01?'none':'4 4')+'"/><text text-anchor="end" x="'+(left-8)+'" y="'+(y(v)+4)+'">'+(v/1e5).toFixed(decimals)+'</text>';
  }
  let lx=-100;
  rows.forEach((r,i)=>{
    if(i===rows.length-1||(x(i)-lx>(w<540?57:80)&&x(rows.length-1)-x(i)>53)){
      html+='<text text-anchor="middle" x="'+x(i)+'" y="'+(h-5)+'">'+(isDay?short(r.time):spot?r.time.slice(0,5):r.time.slice(11))+'</text>';
      lx=x(i);
    }
  });
  series.forEach(j=>{
    const c=colors[j];
    if(rows.length>1)html+='<polyline stroke="'+c+'" fill="none" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.4" points="'+rows.map((r,i)=>x(i)+','+y(r.p[j])).join(' ')+'"/>';
    rows.forEach((r,i)=>{
      if((rows.length>35||w<390&&rows.length>20)&&i>0&&i<rows.length-1)return;
      if(i===rows.length-1)html+='<circle fill="'+c+'" opacity=".13" cx="'+x(i)+'" cy="'+y(r.p[j])+'" r="8.4"/>';
      html+='<circle cx="'+x(i)+'" cy="'+y(r.p[j])+'" r="'+(i===rows.length-1?4.8:w<520?2.3:3.2)+'" stroke="white" stroke-width="1.5" fill="'+c+'"/>';
    });
  });
  host.innerHTML=html+'<line id="hoverline" stroke="#77959c" stroke-dasharray="3 3" y1="'+top+'" y2="'+bottom+'" visibility="hidden"/></svg><div id="tip" hidden></div>';
  const tip=by('tip'),guide=by('hoverline');
  let current=rows.length-1;
  function showAt(i){
    current=i;
    guide.setAttribute('x1',x(i));guide.setAttribute('x2',x(i));guide.setAttribute('visibility','visible');
    tip.innerHTML='<b>'+(spot?rows[i].time:strTime(rows[i].time))+(spot?' 即期':' 點數')+'</b>'+series.map(k=>{
      const v=rows[i].p[k];
      return '<div><span>'+dot(k)+(spot?'即期':labels[k]+(v>0?' 升水':v<0?' 貼水':' 平價'))+'</span><b>'+fmt(v,!spot)+'</b></div>';
    }).join('');
    tip.hidden=false;
    tip.style.left=Math.max(0,Math.min(w-tip.offsetWidth,x(i)+12+tip.offsetWidth>w?x(i)-tip.offsetWidth-12:x(i)+12))+'px';
    tip.style.top='8px';
  }
  function show(e){
    const pos=e.clientX-host.getBoundingClientRect().left;
    let i=0;
    rows.forEach((_,k)=>{if(Math.abs(x(k)-pos)<Math.abs(x(i)-pos))i=k});
    showAt(i);
  }
  const hide=()=>{tip.hidden=true;guide.setAttribute('visibility','hidden')};
  host.onpointermove=show;host.onpointerdown=show;
  host.onpointerleave=e=>{if(e.pointerType!=='touch')hide()};
  host.onblur=hide;
  host.onkeydown=e=>{
    if(e.key==='Escape'){hide();return}
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();
    showAt(e.key==='Home'?0:e.key==='End'?rows.length-1:Math.min(rows.length-1,Math.max(0,current+(e.key==='ArrowLeft'?-1:1))));
  };
}

function drawBenchCard(){
  const c=benchState?.curves||{},today=taipeiClock().date;
  by('benchBadge').textContent=offline?'離線':!benchState?'等待公開資料':'依來源日期';
  for(const [id,code] of [['bUsd','USD'],['bTwd','TWD'],['bCny','CNY']]){
    const curve=c[code], value=curve?.rates?.['3M'];
    by(id).textContent=Number.isFinite(value)&&curve.date?
      value.toFixed(5)+'% · '+curve.date+(!curve.live||curve.date!==today?'（前值）':''):'暫缺';
  }
  const v=benchState?.implied;
  const basis=v?.tenors?.['3M']?.usdTwdBasisBps;
  by('bBasis').textContent=Number.isFinite(basis)&&v.quoteTime.slice(0,10)===today&&v.quoteTime===state?.daily?.at(-1)?.time?
    (basis>0?'+':'')+basis.toFixed(1)+' bps · '+v.quoteTime:'待同日資料';
}

function draw(){
  by('maCompare').hidden=active!=='CNY';
  drawUsdCny();
  drawBenchCard();
  spotRates(state?.daily?.at(-1));
  document.querySelectorAll('[data-fx]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.fx===active)));
  document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
  by('forwardLink').href=source+'forward/'+active;
  by('spotLink').href=source+'quote/day/'+active;
  const isDay=mode==='daily',spot=mode==='spot',daily=state?.daily?.map(asPoint)||[];
  const today=taipeiClock().date;
  const rows=isDay?daily:!state||state.today!==today?[]:spot?(state.spot[active]||[]).map(([t,n])=>({time:t,p:[Math.round(n*2e5)/2]})):state.intraday.map(asPoint);
  const n=rows.length;
  by('chartTitle').textContent=spot?'即期走勢':'點數走勢';
  by('symbol').textContent=symbol();
  by('hint').hidden=spot||!n;
  by('unitText').textContent='台幣／'+currency();
  by('details').hidden=by('jump').hidden=!n;
  by('empty').hidden=!!n;
  by('empty').textContent=!state&&!failure?'正在載入行情…':isDay?'暫無資料，請稍後更新行情。':'尚無今日'+(spot?'即期':'點數')+'紀錄，可切換至「近 30 日」。';
  by('period').textContent='';
  freshness();overview(daily,rows);currentPrices(state?.daily?.at(-1),daily);legend();
  if(spot)summarySpot(rows);else summaryPoints(rows);
  chartRows=rows;chart(rows);
  if(!state){
    by('trend').textContent=failure?'無法取得已驗證的報價，暫不判斷趨勢。':'正在查詢牌告…';
    return;
  }
  const time=t=>isDay?short(t):spot?t.slice(0,5):t.slice(11);
  const span=n?(isDay?'':short(state.today)+'　')+time(rows[0].time)+(n>1?' – '+time(rows.at(-1).time):''):'';
  by('period').textContent=n?span+'  ·  '+n+' 筆'+(n===1?'，等候下一筆':''):'';
  let caption=isDay?'近 30 日內共 '+n+' 筆，按日顯示。優先採用已確認的臺銀收盤，未收盤時列最新觀測。':spot?'臺銀當日營業時間即期明細，共 '+n+' 筆。':'雲端定時取得的成對牌告，共 '+n+' 個掛牌時間。';
  if(isDay&&rows.some(r=>!r.close&&r.time.slice(0,10)!==state.today))caption='共 '+n+' 筆。部分歷史日未取得收盤資料，改列該日最後一次觀測。';
  if(isDay&&state.gaps.length)caption+=' 未取得完整日資料或休市日為 '+state.gaps.map(short).join('、')+'。';
  if(isDay&&state.backfilling)caption+=' 正在載入歷史資料。';
  by('caption').textContent=offline?'離線保存的臺銀牌告，無法用於判斷目前走勢。':caption+(spot?'':' 參考點數由臺銀牌告推算，企業實際 SWAP 成交點數須向各銀行 TMU 詢價。');
  by('tableTitle').textContent=(isDay?'歷史點數':spot?'今日即期':'今日點數')+'明細・'+symbol()+'（'+n+' 筆）';
  const ref=!isDay&&!spot?daily.findLast(r=>r.time.slice(0,10)<state.today):null;
  if(ref&&n)by('caption').textContent+=' 最新點數較 '+short(ref.time)+' 分別變動 '+labels.map((s,j)=>s+' '+fmt(rows.at(-1).p[j]-ref.p[j])).join('、')+'。';
  fillTable('detail',[spot?'時間':'日期與時間',...(spot?['即期中價']:labels)],rows.slice().reverse().map(r=>[(isDay?strTime(r.time)+(r.close?' 收盤':' 觀測'):spot?r.time:r.time.slice(11)),...r.p.map(v=>fmt(v,!spot))]));
}

document.querySelectorAll('[data-fx]').forEach(btn=>btn.addEventListener('click',()=>{active=btn.dataset.fx;draw()}));
document.querySelectorAll('[data-mode]').forEach(btn=>btn.addEventListener('click',()=>{mode=btn.dataset.mode;draw()}));
let frame;
new ResizeObserver(()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>chart(chartRows))}).observe(by('plot'));
by('openInfo').onclick=()=>by('help').showModal();
by('dismiss').onclick=()=>by('help').close();
by('help').onclick=e=>{
  const box=by('help').getBoundingClientRect();
  if(e.target===by('help')&&(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom))by('help').close();
};
by('jump').onclick=()=>{
  const el=by('details');
  el.open=true;
  by('tableTitle').parentElement.focus({preventScroll:true});
  el.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
};

function drawUsdCny(){
  const q=directQuote,stamp=by('usdCnyStamp'),price=by('usdCnyPrice'),sides=by('usdCnySides'),box=by('usdCny');
  if(q){
    const stale=Date.now()-asTime(q.time)>45*60000;
    box.dataset.stale=String(stale||directError);
    price.textContent=q.mid.toFixed(5);
    stamp.textContent='中行 '+strTime(q.time)+(directError?' · 上次報價':'');
    sides.textContent='1 美元兌 '+q.mid.toFixed(5)+' 人民幣。買入 '+q.bid.toFixed(5)+'　賣出 '+q.ask.toFixed(5);
    return;
  }
  const last=state?.daily?.at(-1);
  if(last){
    const cross=mid(last.rates.USD[0])/mid(last.rates.CNY[0]);
    price.textContent=cross.toFixed(5);
    stamp.textContent=(offline?'離線推算':directError?'中行未取得 · 臺銀推算':'臺銀推算 · 中行查詢中');
    sides.textContent='以臺銀同批美元兌台幣中價除以人民幣兌台幣中價交叉推算。';
  }else{
    stamp.textContent=directError?'中行暫無資料':'查詢中';
    price.textContent='—';sides.textContent='';
  }
}

async function refreshUsdCny(manual){
  if(offline||directBusy)return;
  directBusy=true;
  const control=new AbortController(),timeout=setTimeout(()=>control.abort(),12000);
  try{
    const res=await SwapSite.read(manual?'/api/usdcny/refresh':'/api/usdcny',{cache:'no-store',signal:control.signal});
    if(!res.ok)throw Error();
    const data=await res.json(),q=data.quote;
    if(!q||!Number.isFinite(q.mid)||!(q.bid>0&&q.ask>=q.bid)||!Number.isFinite(asTime(q.time)))throw Error();
    directQuote=q;
    directError=data.failed;
  }catch{directError=true}
  finally{clearTimeout(timeout);directBusy=false;drawUsdCny()}
}

let benchSeq=0;
async function refreshBenchmarks(manual=false){
  if(offline)return;
  const seq=++benchSeq;
  let result=null;
  try{
    const res=await SwapSite.read(manual?'/api/benchmarks/refresh':'/api/benchmarks',{cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(res.ok)result=await res.json();
  }catch{}
  if(seq!==benchSeq)return;
  benchState=result;
  drawBenchCard();
  tmu.evaluate();
}

async function update(manual=false){
  if(busy||offline)return;
  refreshUsdCny(manual);
  refreshModel(manual);

  refreshBenchmarks(manual);
  busy=true;
  const button=by('refresh'),label=by('buttonLabel');
  button.disabled=true;label.textContent='查詢中…';
  const abort=new AbortController(),limit=setTimeout(()=>abort.abort(),30000);
  try{
    const r=await SwapSite.read(manual?'/api/refresh':'/api/quotes',{signal:abort.signal,cache:'no-store'});
    if(!r.ok)throw new Error();
    const data=await r.json();
    if(!Array.isArray(data.daily)||!Array.isArray(data.intraday)||!data.today)throw new Error();
    const before=state?.daily.at(-1)?.time;
    state=data;failure='';
    if(manual&&!data.error)label.textContent=before&&before===data.daily.at(-1)?.time?'牌告未變動':'已同步最新';
    else label.textContent='更新行情';
    try{localStorage.setItem('swap-points:market:v2',JSON.stringify(data))}catch{}
    if(data.backfilling)setTimeout(()=>update(),15000);
  }catch{
    failure='暫時無法取得雲端行情。'+(state?'以下保留最後讀取的資料。':'');
    label.textContent='重新查詢';
  }finally{
    busy=false;button.disabled=false;clearTimeout(limit);
    remaining=180;by('timer').textContent=' · 下次確認 3:00';
    if(manual)setTimeout(()=>{if(!busy)label.textContent='更新行情'},3300);
    draw();tmu.evaluate();
  }
}

/* Public close model. Never mix this response with the local example or private quotes. */
let maState=null,maTerm=0,maBusy=false,maRetry;
const maTerms=['1M','3M','6M'];
const maNum=(x,signed=true)=> x==null?'—':(signed&&x>=.0000005?'+':'')+(Math.abs(x)<.0000005?0:x).toFixed(6).replace('-','−');
function maMessage(s){
  by('maNotice').hidden=!s;
  by('maNotice').textContent=s;
}
function maFlag(t){
  if(t.opposite)return '正負相反';
  if(t.outside)return '超出範圍';
  if(t.unusual)return '僅用利差';
  return t.pending||t.metrics?.p90===null?'樣本累積中':'範圍內';
}
function maPlot(){
  if(!maState?.latest||by('modelA').hidden)return;
  const node=by('maTrend'),rows=maState.history.slice(0,30).reverse(),n=rows.length;
  const W=Math.max(260,Math.floor(node.getBoundingClientRect().width)),H=W>560?222:184;
  node.setAttribute('viewBox',`0 0 ${W} ${H}`);
  node.setAttribute('height',H);
  const vals=rows.flatMap(r=>[r.terms[maTerm].estimate,r.terms[maTerm].bot]);
  const lo=Math.min(0,...vals),hi=Math.max(0,...vals),step=Math.max(.0001,Math.ceil((hi-lo)/4*10000)/10000);
  const bottom=Math.floor(lo/step)*step,top=Math.max(bottom+step,Math.ceil(hi/step)*step);
  const x=i=>n>1?65+(W-86)*i/(n-1):W/2, y=v=>12+(H-43)*(top-v)/(top-bottom);
  let svg='';
  for(let v=bottom;v<top+step/2;v+=step){
    const z=Math.abs(v)<.000001;
    svg+=`<path d="M63 ${y(v)}H${W-19}" stroke="${z?'#a4b2cd':'#e9edf5'}"/><text x="55" y="${y(v)+4}" text-anchor="end">${z?'0':v.toFixed(4)}</text>`;
  }
  const marks=Math.min(n,Math.max(2,Math.floor((W-65)/90)));
  for(let j=0;j<marks;j++){
    const i=Math.round(j*(n-1)/Math.max(1,marks-1));
    svg+=`<text x="${x(i)}" y="${H-7}" text-anchor="middle">${escapeHtml(rows[i].date.slice(5).replace('-','/'))}</text>`;
  }
  for(const key of ['bot','estimate']){
    const c=key==='bot'?'#098473':'#2459e8';
    svg+=`<polyline fill="none" stroke="${c}" stroke-width="2.4" stroke-linejoin="round" ${key==='bot'?'stroke-dasharray="6 4"':''} points="${rows.map((r,i)=>x(i)+','+y(r.terms[maTerm][key])).join(' ')}"/>`;
    rows.forEach((r,i)=>{
      const t=r.terms[maTerm];
      svg+=`<circle cx="${x(i)}" cy="${y(t[key])}" r="${i===n-1?4:2.5}" fill="${c}" stroke="white"><title>${escapeHtml(r.date)}　模型 ${maNum(t.estimate)}　臺銀 ${maNum(t.bot)}　差額 ${maNum(t.gap)}</title></circle>`;
    });
  }
  node.innerHTML=svg;
}
function maHistory(){
  if(!maState?.latest)return;
  const history=maState.history;
  by('maRange').textContent=maTerms[maTerm]+' · 最近 '+Math.min(30,history.length)+' 筆可比收盤';
  by('maDetails').textContent=maTerms[maTerm]+' 逐日核對明細（'+history.length+' 筆）';
  by('maRows').innerHTML=history.map(r=>{
    const t=r.terms[maTerm];
    return `<tr><td>${escapeHtml(r.date)}</td><td>${maNum(t.estimate)}</td><td>${maNum(t.bot)}</td><td>${maNum(t.gap)}</td><td class="${t.opposite||t.outside?'maWeak':''}">${maFlag(t)}</td></tr>`;
  }).join('');
  maPlot();
}
function maRender(data){
  maState=data;
  const a=data.latest;
  by('maCheck').textContent=data.refreshing?'正在核對官方日報…':data.checked?'資料檢查　'+data.checked:'尚未取得日報';
  by('maBody').hidden=!a;
  const notices=[];
  if(data.warnings?.length)notices.push('來源更新異常：'+data.warnings.join('、')+'。');
  if(!a){
    notices.push(`已配對 ${data.matched} 日，最少需要 ${data.required} 日。${data.refreshing?'首次下載需稍候，完成後會自動顯示。':'資料不足，暫不估值。'}`);
    maMessage(notices.join(' '));
    return;
  }
  if(a.date!==data.today)notices.push(`今天尚無完整的同日收盤資料，顯示 ${a.date}。臺銀 ${data.available.bot||'缺'}、台幣利率 ${data.available.taibor||'缺'}、人民幣期貨 ${data.available.book||'缺'}、參考匯率 ${data.available.usdRmb||'缺'}。`);
  maMessage(notices.join(' '));
  by('maDate').textContent=`臺銀 ${a.stamp} 收盤　·　即期 ${a.spot.toFixed(5)}　·　每 1 人民幣折合台幣，遠期減即期`;
  by('maGrid').innerHTML=a.terms.map((t,i)=>{
    const p=t.metrics.p90;
    return `<article class="panel">
     <div class="cardTop"><h2><i class="dot" style="background:${colors[i]}"></i>${maTerms[i]} <small>約 ${t.days} 天</small></h2><span class="maTag ${t.opposite||t.outside||t.unusual?'maWarn':''}">${maFlag(t)}</span></div>
     <span class="maLabel">模型估值</span><div class="maHero">${maNum(t.estimate)}</div>
     <div class="maLine">臺銀收盤 <b>${maNum(t.bot)}</b></div>
     <div class="maLine">估值 − 臺銀 <b>${maNum(t.gap)}</b></div>
     <div class="maLine"><span class="maNote">參考範圍</span><span class="maNote">${p==null?'累積誤差中':maNum(t.estimate-p)+' ～ '+maNum(t.estimate+p)}</span></div>
    </article>`;
  }).join('');
  const worst=a.terms.reduce((p,t)=>Math.abs(p.gap)>=Math.abs(t.gap)?p:t);
  const flags=a.terms.flatMap((t,i)=>t.outside||t.opposite||t.unusual?[maTerms[i]+' '+maFlag(t)]:[]);
  const thin=a.terms.flatMap((t,i)=>t.thin?[maTerms[i]]:[]);
  const weak=a.terms.flatMap((t,i)=>t.metrics.n>0&&t.metrics.mae>t.metrics.naive?[maTerms[i]]:[]);
  by('maHint').textContent=(flags.length?flags.join('、')+'，請複核。':'')+
    `${maTerms[a.terms.indexOf(worst)]} 差距最大，每 100 萬人民幣約差 NT$${Math.round(Math.abs(worst.gap)*1e6).toLocaleString('zh-TW')}。`+
    (weak.length?weak.join('、')+' 的歷史誤差大於沿用前次牌告。':'')+
    (thin.length?(thin.length===3?'三個天期都用到':thin.join('、')+' 用到')+'當日無成交的期貨掛單。':'')+
    '本頁只比收盤，盤後即期變動會使總覽點數不同。成交前請向銀行詢價。';
  by('maTestTitle').textContent=`歷史誤差 · 本次估值前 ${a.terms[0].metrics.n} 筆`;
  by('maStats').innerHTML=a.terms.map((t,i)=>{
    const m=t.metrics;
    return `<tr class="${m.mae>m.naive?'maWeak':''}"><td>${maTerms[i]}</td><td>${maNum(m.mae,false)}</td><td>${maNum(m.naive,false)}</td><td>${maNum(m.p90,false)}</td><td>${!m.n?'待累積':m.mae>m.naive?'沿用前次':m.mae===m.naive?'相同':'模型 A'}</td></tr>`;
  }).join('');
  by('maSources').textContent=`${a.date} 同日資料 · 美元兌台幣 ${a.usdTwd.toFixed(5)}，美元兌人民幣參考匯率 ${a.usdRmb.toFixed(5)}。前次可比收盤 ${a.priorDate}，共配對 ${data.matched} 日。`;
  by('maFactors').innerHTML=a.terms.map((t,i)=>`<tr><td>${maTerms[i]}</td><td>${t.taibor.toFixed(5)}%</td><td>${t.implied.toFixed(5)}%</td><td>${t.usdForward.toFixed(5)}</td><td>${t.rhf.toFixed(6)}</td><td>${escapeHtml(t.contracts.join(' / '))}</td><td>${maNum(t.carry)}</td><td>${maNum(t.estimate-t.carry)}</td></tr>`).join('');
  maHistory();
}
async function refreshModel(manual=false){
  if(maBusy)return;
  if(offline){
    by('maCheck').textContent='離線模式';
    maMessage('離線範例不參與估值。請開啟線上網站。');
    return;
  }
  clearTimeout(maRetry);
  maBusy=true;
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  try{
    const r=await SwapSite.read('/api/model-a'+(manual?'/refresh':''),{signal:controller.signal,cache:'no-store'});
    if(!r.ok)throw new Error();
    const data=await r.json();
    maRender(data);
    if(data.refreshing)maRetry=setTimeout(()=>refreshModel(),6000);
  }catch{
    by('maCheck').textContent='連線中斷';
    maMessage('無法讀取模型 A。'+(maState?.latest?'目前保留上次估值，請留意日期。':'請稍後再試。'));
  }finally{clearTimeout(timeout);maBusy=false}
}
by('maTabs').querySelectorAll('button').forEach((b,i)=>b.addEventListener('click',()=>{
  maTerm=i;
  by('maTabs').querySelectorAll('button').forEach((el,j)=>el.setAttribute('aria-pressed',String(i===j)));
  maHistory();
}));
window.addEventListener('resize',maPlot);
by('maLink').addEventListener('click',()=>{switchPane('modelA');window.scrollTo(0,0)});

/* ---------------- TAB SWITCHING ---------------- */
const panels=document.querySelectorAll('main>section'),nav=document.querySelectorAll('[data-pane]');
function switchPane(paneId){
  nav.forEach(item=>item.setAttribute('aria-pressed',String(item.dataset.pane===paneId)));
  panels.forEach(p=>p.hidden=p.id!==paneId);
  window.scrollTo(0,0);
  if(paneId==='history')draw();
  if(paneId==='modelA'){maPlot();refreshModel()}

  if(!offline){try{window.history.replaceState(null,'',location.search+'#'+paneId)}catch{}}
  if(paneId==='quotes')tmu.evaluate();
  requestAnimationFrame(()=>window.scrollTo(0,0));
}
nav.forEach(b=>b.addEventListener('click',()=>switchPane(b.dataset.pane)));

/* ---------------- TAB 2: CORPORATE TMU QUOTE WORKBENCH ---------------- */
function escapeHtml(s){
  return String(s??'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

const tmu=Tmu.mount({by,doc:document,escapeHtml,fillTable,initialPair:active+'/TWD',
  today:()=>taipeiClock().date, rates:()=>benchState,
  market:()=>offline||failure||state?.error?null:state?.daily?.at(-1)});
function jumpToTmuFromCard(termIdx){
  tmu.choose(active+'/TWD',termDays[termIdx]);
  switchPane('quotes');
}

if(!offline){
  by('refresh').addEventListener('click',()=>update(true));
  try{
    const saved=JSON.parse(localStorage.getItem('swap-points:market:v2'));
    if(saved?.daily?.length&&saved?.intraday&&saved?.spot){state=saved;failure='正在連線確認最新資料…'}
  }catch{}
  draw();
  update();
  setInterval(()=>{
    if(busy)return;
    if(--remaining<=0){update();return}
    by('timer').textContent=' · 下次確認 '+Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0');
    if(remaining%30===0){
      if(mode!=='daily'&&state&&state.today!==taipeiClock().date)draw();
      else{freshness();drawUsdCny()}
    }
  },1000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)update()});
  window.addEventListener('online',()=>update(true));
}
by('sbLink').onclick=()=>location.assign('./index.html');
function fromHash(){
  const target=location.hash.slice(1);
  switchPane([...nav].some(el=>el.dataset.pane===target)?target:'history');
}
fromHash();
window.addEventListener('hashchange',fromHash);
})();
