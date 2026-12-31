/* Read public snapshots only. All personal quotes remain in this browser. */
const SwapSite = (() => {
  'use strict';
  const currency=document.documentElement.dataset.currency;
  if(currency==='CNY' && location.hash.toUpperCase()==='#USD')location.replace('./usd.html');
  // Old ?view=market bookmarks now open the same single USD indication.
  const indication=currency==='USD';
  const label='SWAP 預估';
  let cached=null, when=0, waiting=null;
  const now=()=>new Date(Date.now()+8*3600000).toISOString();
  const validDate=t=>typeof t==='string'&&/^\d{4}-\d\d-\d\d$/.test(t)&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString().slice(0,10)===t;
  const validSlot=k=>k==='am'||k==='noon';
  const marketDate=s=>s.slice(0,10);
  const onBoard=currency==='CNY'||currency==='USD';
  const cutoff={am:'10:00',noon:'13:00'};
  const nearCut=()=>Object.values(cutoff).includes(now().slice(11,16));
  if(onBoard && typeof window!=='undefined'){
    setInterval(()=>{
      if(!document.hidden && nearCut())window.dispatchEvent(new Event('swap-clock'));
    },6000);
  }
  const storageKey='swap-points:v2:personal:'+currency;
  const correct=a=>Array.isArray(a)&&a.length===3&&a.some(x=>x!==null)&&
    a.every(v=>v===null||(Number.isSafeInteger(v)&&Math.abs(v)<(currency==='USD'?1e7:1e6)));
  const bankId=bank=>bank.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
  function checkedQuote({bank,values}){
    if(typeof bank!=='string'||!bankId(bank)||bank.length>40||/[\x00-\x1F\x7F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/.test(bank))
      throw Error('請填寫銀行名稱或代號，最多 40 個字。');
    if(!correct(values))throw Error('每家銀行至少要有一個有效天期，請確認報價格式與單位。');
    return {bank:bank.trim(),values};
  }
  function unique(rows){
    const ids=new Set();
    for(const r of rows){
      const key=r.date+'|'+r.slot+'|'+bankId(r.bank);
      if(ids.has(key))throw Error('同一時段的銀行名稱重複，請合併為一列。');
      ids.add(key);
    }
    return rows;
  }
  function records(){
    const stored=JSON.parse(localStorage.getItem(storageKey)||'[]');
    // V2 had no bank. Keep the original bytes until an explicit, successful save.
    // The new envelope also prevents a stale V2 tab from overwriting multiple banks.
    const legacy=Array.isArray(stored);
    const rows=legacy?stored:stored?.version===3?stored.rows:null;
    if(!Array.isArray(rows))throw Error('儲存格式異常，請檢查瀏覽器資料。');
    const checked=unique(rows.map(r=>{
      if(!validDate(r.date)||!validSlot(r.slot))throw Error('詢價日期或時段異常。');
      const quote=checkedQuote({bank:legacy&&r.bank==null?'未命名銀行':r.bank,values:r.values});
      return {date:r.date,slot:r.slot,...quote};
    }));
    return {rows:checked,fixings:stored.fixings||{}};
  }
  // The local copy is only for RFQ statistics after a fixing leaves the public calendar.
  // Never use a close, forecast, other time slot, or the unadjusted USD series.
  function quoteFixings(rows,calendar,archive){
    const days=new Map(calendar.map(d=>[d.date,d])),found={};
    for(const {date,slot} of rows){
      const key=date+'|'+slot;
      if(found[key])continue;
      const mark=days.get(date)?.[slot]||archive[key];
      if(!mark||!triple(mark.values)||!validStamp(mark.stamp)||marketDate(mark.stamp)!==date)continue;
      const time=mark.stamp.slice(11);
      if(slot==='am'?(time<'09:00'||time>'10:30'):(time<'12:00'||time>'13:30'))continue;
      found[key]={stamp:mark.stamp,values:mark.values};
    }
    return found;
  }
  function save(request, snapshot){
    const {action,date,slot,previous,quotes}=request;
    if(currency!==request.currency||!['CNY','USD'].includes(currency)||!validSlot(slot)||!validDate(date)||
        date>marketDate(now())||action!=='replace'||!Array.isArray(quotes))throw Error('請確認幣別、日期與時段。');
    const day=new Date(date).getUTCDay();
    if(day===0||day===6||snapshot.holidays.includes(date))throw Error('請選擇銀行營業日。');
    const {rows,fixings}=records(), same=r=>r.date===date&&r.slot===slot;
    const before=rows.filter(same).map(({bank,values})=>({bank,values}));
    if(JSON.stringify(before)!==JSON.stringify(previous))throw Error('其他分頁已更新此時段，本次未儲存。請先記下本次修改，再重新整理網頁並比對。');
    if(!quotes.length&&(!before.length||request.clear!==true))throw Error('請先新增銀行報價。');
    const next=unique(quotes.map(q=>({date,slot,...checkedQuote(q)})));
    const updated=[...rows.filter(r=>!same(r)),...next];
    localStorage.setItem(storageKey,JSON.stringify({version:3,rows:updated,
      fixings:quoteFixings(updated,getView(snapshot).calendar,fixings)}));
  }
  const views=['CNY','USD','indication'];
  const triple=a=>Array.isArray(a)&&a.length===3&&a.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<1e8);
  const validStamp=s=>typeof s==='string'&&validDate(s.slice(0,10))&&/^ (?:[01]\d|2[0-3]):[0-5]\d$/.test(s.slice(10));
  function validClock(x){
    if(x.version!==1||!validDate(x.asOf)||!validDate(x.nextBusinessDay)||x.asOf>=x.nextBusinessDay||
       !validStamp(x.checked.slice(0,16))||!/^:[0-5]\d$/.test(x.checked.slice(16))||
       marketDate(x.checked)!==x.asOf||x.asOf>marketDate(now()))return false;
    return views.every(key=>{
      const {calendar,forecast:f,trend:t}=x.boards[key];
      const day=calendar[0];
      return day.date===x.asOf && calendar.length<=311 && calendar.every(d=>
        validDate(d.date)&&d.date<=x.asOf&&typeof d.weekend==='boolean'&&typeof d.holiday==='boolean'&&
        Object.keys(cutoff).every(s=>{
          const m=d[s];
          if(!m)return true;
          if(!triple(m.values)||!validStamp(m.stamp)||marketDate(m.stamp)!==d.date||m.stamp>x.checked||
             d.date+' '+cutoff[s]>x.checked||d.weekend||d.holiday)return false;
          const hm=m.stamp.slice(11);
          return s==='am'?hm>='09:00'&&hm<='10:30':hm>='12:00'&&hm<='13:30';
        }))&&t.end===x.asOf&&validDate(t.start)&&t.rows.every(r=>validStamp(r.stamp)&&
          marketDate(r.stamp)===r.date&&triple(r.values)&&(validSlot(r.slot)||r.slot==='close'))&&
        f.currency===(key==='CNY'?'CNY':'USD')&&f.scale===1000000&&f.today===x.asOf&&
        (f.status!=='ok'?['gap','stale','calendar','insufficient'].includes(f.status):
        validStamp(f.stamp)&&f.stamp<=x.checked&&triple(f.base)&&Number.isSafeInteger(f.count)&&
        (f.slot==='close'||(validSlot(f.slot)&&day[f.slot]?.stamp===f.stamp&&
          f.base.every((v,i)=>day[f.slot].values[i]===v)))&&
        f.days.length===2&&f.days[0].date===x.nextBusinessDay&&f.days[1].date>f.days[0].date&&
        f.days.every(d=>validDate(d.date)&&d.terms.length===3&&d.terms.every((term,i)=>
          ['low','high','value','change','training','mae','flatMae','scores','moves','hits'].every(k=>Number.isSafeInteger(term[k]))&&
          term.value===f.base[i]+term.change)));
    });
  }
  async function fetchData(url,timeout){
    const r=await fetch(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(timeout)});
    if(!r.ok)throw Error('雲端行情暫時無法使用。');
    return r.json();
  }
  let lastClock=null,readAt=0;
  async function clockFeed(force){
    // Only poll at the full rate around the three scheduled update windows.
    const hm=now().slice(11,16);
    const active=(hm>='10:00'&&hm<='10:31')||(hm>='13:00'&&hm<='13:31')||(hm>='16:20'&&hm<='17:51');
    if(!force&&!active&&lastClock&&Date.now()-readAt<900000)return lastClock;
    const x=await fetchData('https://br-falling-wave-brpox5uv-swapclock.compute.c-6.ap-southeast-1.aws.neon.tech/v1/points',6500);
    if(!validClock(x))return null;
    lastClock=x;readAt=Date.now();return x;
  }
  async function pagesFeed(){
    const x=await fetchData('./online.json?v='+Math.floor(Date.now()/60000),onBoard?6500:14000);
    if(x.version!==2||!validDate(x.asOf)||!validDate(x.nextBusinessDay)||!x.boards?.indication||
       !x.boards?.CNY||!x.boards?.USD||!x.fx?.pairs)throw Error('資料版本有異，請重新整理。');
    return x;
  }
  // Mirror select_fixings: last publication up to the cut, otherwise earliest late one.
  function best(a,b,slot){
    if(!a||!b)return a||b;
    if(a.stamp===b.stamp && !a.calc && b.calc && a.values.every((v,i)=>v===b.values[i]))return b;
    const x=a.stamp.slice(11),y=b.stamp.slice(11),target=cutoff[slot];
    return (x<=target ? y<=target&&y>x : y<x)?b:a;
  }
  function combine(a,b){
    if(!a||!b)return a||b;
    const [latest,other]=a.checked>=b.checked?[a,b]:[b,a];
    const result={...a,checked:latest.checked,asOf:latest.asOf,nextBusinessDay:latest.nextBusinessDay,boards:{}};
    for(const key of views){
      const x=latest.boards[key],y=other.boards[key];
      const days=new Map();
      for(const d of [...x.calendar,...y.calendar]){
        const row=days.get(d.date)||{date:d.date,weekend:d.weekend,holiday:d.holiday};
        for(const slot of Object.keys(cutoff))if(d[slot])row[slot]=best(row[slot],d[slot],slot);
        days.set(d.date,row);
      }
      const calendar=[...days.values()].sort((i,j)=>j.date.localeCompare(i.date));
      const closes=new Map([...y.trend.rows,...x.trend.rows].filter(r=>r.slot==='close').map(r=>[r.date,r]));
      const rows=[];
      const dates=new Set([...days.keys(),...closes.keys()]);
      for(const date of [...dates].sort()){
        if(date<x.trend.start||date>x.trend.end)continue;
        const d=days.get(date);
        if(!d?.am&&!d?.noon&&closes.has(date))rows.push(closes.get(date));
        for(const slot of Object.keys(cutoff))if(d?.[slot]){
          const {stamp,values}=d[slot];
          rows.push({date,slot,stamp,values});
        }
      }
      const first=calendar[0],slot=first.noon?'noon':'am';
      const forecasts=[x.forecast,y.forecast].filter(f=>f.status==='ok'&&f.today===first.date);
      const forecast=forecasts.find(f=>f.slot==='close'&&marketDate(f.stamp)===first.date)||
        forecasts.find(f=>f.slot===slot&&f.stamp===first[slot]?.stamp)||x.forecast;
      result.boards[key]={calendar,trend:{...x.trend,rows},forecast,archive:a.boards[key].archive};
    }
    return result;
  }
  async function load(force){
    if(waiting)return waiting;
    if(!force&&cached&&Date.now()-when<(onBoard&&nearCut()?2500:25000))return cached;
    waiting=(async()=>{
      const [base,live]=await Promise.all([pagesFeed().catch(()=>null),onBoard?clockFeed(force).catch(()=>null):null]);
      if(!base&&!live)throw Error('雲端行情暫時無法使用。');
      let x=base;
      if(onBoard){
        x=combine(combine(base,cached),live);
        if(!base)x={...x,holidays:x.holidays||["2026-01-01", "2026-02-16", "2026-02-17", "2026-02-18", "2026-02-19", "2026-02-20", "2026-02-27", "2026-04-03", "2026-04-06", "2026-05-01", "2026-06-19", "2026-09-25", "2026-09-28", "2026-10-09", "2026-10-26", "2026-12-25", "2027-01-01", "2027-02-04", "2027-02-05", "2027-02-08", "2027-02-09", "2027-02-10", "2027-03-01", "2027-04-05", "2027-04-06", "2027-04-30", "2027-06-09", "2027-09-15", "2027-09-28", "2027-10-11", "2027-10-25", "2027-12-24", "2027-12-31"]};
      }
      cached=x;when=Date.now();return x;
    })();
    try{return await waiting}finally{waiting=null}
  }
  const getView=x=>x.boards[indication?'indication':currency];
  // Keep a single basis and the actual two trading dates from the published model.
  function outlook(view,today){
    const f=view.forecast;
    if(f.status!=='ok')return f;
    if(f.days?.length!==2||!validStamp(f.stamp)||!triple(f.base)||f.currency!==currency||
       f.scale!==1e6||!validDate(f.today)||marketDate(f.stamp)>f.today||f.today>today||
       !f.days.every((d,j)=>validDate(d.date)&&d.date>(j?f.days[0].date:today)&&
         d.terms?.length===3&&d.terms.every((t,i)=>Number.isSafeInteger(t.value)&&
         t.value===f.base[i]+t.change&&Number.isSafeInteger(t.mae)&&t.mae>=0&&
         Number.isSafeInteger(t.flatMae)&&t.flatMae>=0&&Number.isSafeInteger(t.scores)&&t.scores>0)))
      return {...f,status:'stale'};
    return f;
  }
  function projection(f,rows){
    const last=rows.at(-1);
    if(f.status!=='ok'||!last||f.stamp<last.stamp)return null;
    const same=f.stamp===last.stamp;
    if(same?!f.base.every((v,i)=>v===last.values[i]):f.slot!=='close')return null;
    return {anchor:same?null:{date:marketDate(f.stamp),stamp:f.stamp,slot:'close',values:f.base,bank:[]},
      days:f.days.map(d=>({date:d.date,slot:'forecast',values:d.terms.map(t=>t.value),bank:[]}))};
  }
  function fxHistory(daily,today){
    // Use only official closes, never mix BOC intraday ticks with a BOT cross series.
    const start=new Date(Date.parse(today)-29*86400000).toISOString().slice(0,10);
    const days=new Map(), result={'USD/TWD':[],'CNY/TWD':[],'USD/CNY':[]};
    for(const r of daily||[]){
      if(!r?.close||!validStamp(r.time))continue;
      const ds=marketDate(r.time);
      if(ds>=start&&ds<=today&&(!days.has(ds)||r.time>days.get(ds).time))days.set(ds,r);
    }
    for(const ds of [...days.keys()].sort()){
      const {time,rates}=days.get(ds), mid={};
      for(const code of ['USD','CNY']){
        const side=rates?.[code]?.[0];
        if(!Array.isArray(side)||side.length!==2||!side.every(v=>Number.isSafeInteger(v)&&v>0)||side[1]<side[0])continue;
        const [bid,ask]=side;
        mid[code]=(bid+ask)/200000;
        result[code+'/TWD'].push({time,bid:bid/1e5,ask:ask/1e5,mid:mid[code]});
      }
      if(mid.USD&&mid.CNY)result['USD/CNY'].push({time,usd:mid.USD,cny:mid.CNY,mid:Math.round(mid.USD/mid.CNY*1e7)/1e7});
    }
    return result;
  }
  function desk(x){
    const view=getView(x),iso=now(),today=marketDate(iso),clock=iso.slice(11,16);
    const calendar=view.calendar.slice();
    const diff=Math.round((Date.parse(today)-Date.parse(x.asOf))/86400000);
    if(diff>0&&diff<90){
      for(let i=diff-1;i>=0;i--){
        const d=new Date(Date.parse(today)-i*86400000),ds=marketDate(d.toISOString());
        calendar.unshift({date:ds,weekend:[0,6].includes(d.getUTCDay()),holiday:x.holidays.includes(ds)});
      }
    }
    const warnings=[];
    if(today>=x.nextBusinessDay&&clock>='10:00'||today>x.nextBusinessDay)warnings.push('最新雲端資料尚未送達，請留意牌告日期。');
    let personal=[],fixings={};
    try{
      const book=records();
      personal=book.rows;
      fixings=quoteFixings(personal,calendar,book.fixings);
    }catch{warnings.push('瀏覽器無法讀取此裝置的報價紀錄。')}
    const part=k=>({today,quotes:personal.filter(r=>r.slot===k),history:calendar.filter(d=>d[k]).map(d=>({
      date:d.date,stamp:d[k].stamp,terms:d[k].values.map(estimate=>({estimate}))
    }))});
    const first=calendar[0];
    return {...part('am'),noon:part('noon'),currency,calendar,clock,quoteFixings:fixings,weekend:first.weekend,holiday:first.holiday,
      trend:view.trend,projection:projection(outlook(view,today),view.trend.rows),
      archive:view.archive,auto:first.noon?'noon':'am',checked:x.checked,
      refreshing:false,taibor:x.taibor,problem:warnings.join(' '),method:'public-mid-median'};
  }
  function respond(obj){return {ok:true,json:async()=>structuredClone(obj)}}
  async function read(path, options={}){
    if(options.method==='POST'){
      if(path!=='/api/sell-buy'+(currency==='USD'?'/usd':'')+'/quote'||!cached)throw Error('請先讀取行情。');
      try{
        const commit=()=>save(JSON.parse(options.body),cached);
        if(globalThis.navigator?.locks)await navigator.locks.request(storageKey,commit);
        else commit();
      }
      catch(e){if(e.name==='SecurityError'||e.name==='QuotaExceededError')throw Error('瀏覽器未開放儲存空間，報價未儲存。');throw e}
      return respond(desk(cached));
    }
    const x=await load(path.endsWith('/refresh')),today=marketDate(now());
    const route=path.replace(/\/refresh$/,'');
    if(route==='/api/sell-buy'||route==='/api/sell-buy/usd')return respond(desk(x));
    if(route==='/api/forecast/usd'||route==='/api/forecast/cny'){
      return respond(outlook(getView(x),today));
    }
    if(route==='/api/fx')return respond({...x.fx,history:fxHistory(x.quotes?.daily,today)});
    if(route==='/api/model-a')return respond(x.model);
    if(route==='/api/usdcny')return respond(x.usdcny);
    if(route==='/api/benchmarks')return respond(x.benchmarks);
    if(route==='/api/quotes'||route==='/api')return respond(x.quotes);
    throw Error('此功能暫無資料。');
  }
  return {read,label,indication,bankId};
})();
