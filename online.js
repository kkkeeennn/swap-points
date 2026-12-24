/* Browser adapter for published market data. There is only one network read. */
const SwapSite = (() => {
  'use strict';
  const currency=document.documentElement.dataset.currency;
  if(currency==='CNY' && location.hash.toUpperCase()==='#USD')location.replace('./usd.html');
  const indication=currency==='USD' && new URLSearchParams(location.search).get('view')!=='market';
  const label=indication?'銀行預估':'市場基準';
  const mode=document.getElementById('pricing');
  if(mode){
    mode.querySelector(indication?'#useBank':'#useMarket').setAttribute('aria-current','page');
    document.getElementById('basisHint').textContent=indication?
      '銀行預估依市場基準加上固定調整。走勢和每日表用相同條件回算，非歷史成交報價。':
      '市場基準採臺銀公開牌告，與輸入的銀行報價分開。';
  }
  let cached=null, when=0, waiting=null;
  const now=()=>new Date(Date.now()+8*3600000).toISOString();
  const validDate=t=>typeof t==='string'&&/^\d{4}-\d\d-\d\d$/.test(t)&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString().slice(0,10)===t;
  const validSlot=k=>k==='am'||k==='noon';
  const marketDate=s=>s.slice(0,10);
  const storageKey='swap-points:v2:personal:'+currency;
  const correct=a=>Array.isArray(a)&&a.length===3&&a.some(x=>x!==null)&&
    a.every(v=>v===null||(Number.isSafeInteger(v)&&Math.abs(v)<(currency==='USD'?1e7:1e6)));
  function records(){
    const stored=JSON.parse(localStorage.getItem(storageKey)||'[]');
    if(!Array.isArray(stored)||!stored.every(r=>validDate(r.date)&&validSlot(r.slot)&&correct(r.values)))throw Error('儲存格式異常，請檢查瀏覽器資料。');
    return stored;
  }
  function save(request, snapshot){
    const {action,date,slot,previous}=request;
    if(currency!==request.currency||!['CNY','USD'].includes(currency)||!validSlot(slot)||!validDate(date)||
        date>marketDate(now())||!['save','delete'].includes(action))throw Error('請確認幣別、日期與時段。');
    const day=new Date(date).getUTCDay();
    if(day===0||day===6||snapshot.holidays.includes(date))throw Error('請選擇銀行營業日。');
    const rows=records(), same=r=>r.date===date&&r.slot===slot;
    if(JSON.stringify(rows.find(same)?.values??null)!==JSON.stringify(previous))throw Error('此筆已於其他分頁更新，請重新整理後再編輯。');
    const group=rows.filter(r=>!same(r));
    if(action==='save'){
      const values=['1M','3M','6M'].map(t=>request[t]===''?null:Math.round(Number(request[t])*1e6));
      if(!correct(values))throw Error('請確認報價格式及單位。');
      group.push({date,slot,values});
    }
    localStorage.setItem(storageKey,JSON.stringify(group));
  }
  async function load(force){
    if(waiting)return waiting;
    if(!force&&cached&&Date.now()-when<25000)return cached;
    waiting=(async()=>{
      const r=await fetch('./online.json?v='+Math.floor(Date.now()/60000),{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(14000)});
      if(!r.ok)throw Error('雲端行情暫時無法使用。');
      const x=await r.json();
      if(x.version!==2||!validDate(x.asOf)||!validDate(x.nextBusinessDay)||!x.boards?.indication||
         !x.boards?.CNY||!x.boards?.USD||!x.fx?.pairs)throw Error('資料版本有異，請重新整理。');
      cached=x;when=Date.now();return x;
    })();
    try{return await waiting}finally{waiting=null}
  }
  const getView=x=>x.boards[indication?'indication':currency];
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
    let personal=[];
    try{personal=records()}catch{warnings.push('瀏覽器無法讀取此裝置的報價紀錄。')}
    const part=k=>({today,quotes:personal.filter(r=>r.slot===k),history:calendar.filter(d=>d[k]).map(d=>({
      date:d.date,stamp:d[k].stamp,terms:d[k].values.map(estimate=>({estimate}))
    }))});
    const first=calendar[0];
    return {...part('am'),noon:part('noon'),currency,calendar,clock,weekend:first.weekend,holiday:first.holiday,
      trend:view.trend,archive:view.archive,auto:first.noon?'noon':'am',checked:x.checked,
      refreshing:false,taibor:x.taibor,problem:warnings.join(' '),method:'public-mid-median'};
  }
  function respond(obj){return {ok:true,json:async()=>structuredClone(obj)}}
  async function read(path, options={}){
    if(options.method==='POST'){
      if(path!=='/api/sell-buy'+(currency==='USD'?'/usd':'')+'/quote'||!cached)throw Error('請先讀取行情。');
      try{save(JSON.parse(options.body),cached)}
      catch(e){if(e.name==='SecurityError'||e.name==='QuotaExceededError')throw Error('瀏覽器未開放儲存空間，報價未儲存。');throw e}
      return respond(desk(cached));
    }
    const x=await load(path.endsWith('/refresh')),today=marketDate(now());
    const route=path.replace(/\/refresh$/,'');
    if(route==='/api/sell-buy'||route==='/api/sell-buy/usd')return respond(desk(x));
    if(route==='/api/forecast/usd'||route==='/api/forecast/cny'){
      const f=getView(x).forecast;
      return respond(f.days[0].date<=today?{...f,status:'stale'}:f);
    }
    if(route==='/api/fx')return respond(x.fx);
    if(route==='/api/model-a')return respond(x.model);
    if(route==='/api/usdcny')return respond(x.usdcny);
    if(route==='/api/benchmarks')return respond(x.benchmarks);
    if(route==='/api/quotes'||route==='/api')return respond(x.quotes);
    throw Error('此功能暫無資料。');
  }
  return {read,label,indication};
})();
