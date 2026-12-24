/* All point conversions use integer 1e-8 TWD ticks, independent of the displayed unit. */
const Tmu = (() => {
  'use strict';
  const precision = {pips:4, cents:6, rate:8};
  const terms = {30:'1M', 90:'3M', 180:'6M'};
  const pairs = ['USD/TWD','CNY/TWD','CNH/TWD'];
  const invalid = message => { throw new Error(message); };

  function ticks(text, unit) {
    const s = text.trim().replace(/−/g,'-').replace(/＋/g,'+');
    const p = precision[unit];
    if(!Number.isInteger(p) || !/^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/.test(s))
      invalid('請填單一數字或完整的「買端 / 賣端」，空白端不能代替 0。');
    const [whole,frac=''] = s.replace(/^[+-]|,/g,'').split('.');
    if(frac.slice(p).replace(/0/g,'')) invalid('點數精度超過可儲存的小數位數。');
    const n = Number(whole + frac.slice(0,p).padEnd(p,'0'));
    if(!Number.isSafeInteger(n)) invalid('請檢查點數大小與單位。');
    return s.startsWith('-') ? -n : n;
  }

  function parse(raw, unit) {
    if(!raw.trim()) return [];
    const parts = raw.split('/');
    if(parts.length > 2) invalid('雙向報價請只用一個斜線。');
    const result = parts.map(p => ticks(p,unit));
    if(result.length === 2 && result[0] > result[1])
      invalid('買端點數高於賣端，請確認雙向報價順序。');
    return result;
  }

  function display(values,unit) {
    const p = precision[unit];
    return values.map(n => {
      const digits = String(Math.abs(n)).padStart(p+1,'0');
      return (n<0?'-':'') + (digits.slice(0,-p)+'.'+digits.slice(-p)).replace(/\.?0+$/,'');
    }).join(' / ');
  }

  function reference(row,pair,days) {
    if(!row || !['CNY/TWD','USD/TWD'].includes(pair)) return null;
    const quotes=row.rates?.[pair.slice(0,3)];
    if(!quotes) return null;
    const middle = q => (q[0]+q[1])/200000;
    const spot=middle(quotes[0]);
    const index=[30,90,180].indexOf(days);
    return {time:row.time,close:!!row.close,spot,
      points:index<0?null:(Math.round(middle(quotes[index+1])*1e6)-Math.round(spot*1e6))/1e6};
  }

  function discount(feed,today,days) {
    const tw=feed?.curves?.TWD;
    const val=tw?.rates?.[terms[days]];
    return tw?.live && tw.date===today && Number.isFinite(val) && val>=0 && val<=25 ? val : null;
  }

  function compare({pair,days,amount,side,spot,rate,unit,rows}) {
    if(!pairs.includes(pair) || ![1,-1].includes(side)) invalid('請確認幣別與方向。');
    if(!Number.isInteger(days)||days<1||days>3660) invalid('交割天數請填 1 至 3660 的整數。');
    if(!Number.isFinite(amount)||amount<0.01||amount>1e12) invalid('請檢查本金，範圍為 0.01 至 1 兆外幣。');
    if(rate!==null && (!Number.isFinite(rate)||rate<0||rate>25)) invalid('折現率請填 0 至 25，或留白只看未折現金額。');
    const positive=v=>Number.isFinite(v)&&v>0;
    if(spot!==null && !positive(spot)) invalid('近端基準匯率須大於零。');
    const quotes=[];
    rows.forEach((row,i)=>{
      if(!row.quote.trim()) return;
      const bank=row.bank.trim()||('銀行 '+(i+1));
      let values;
      try { values=parse(row.quote,unit); } catch(e) {invalid(bank+'　'+e.message);}
      const points=side===1 ? values.at(-1) : values[0];
      const near=row.spot.trim()==='' ? spot : Number(row.spot);
      if(!positive(near)) invalid(bank+'　請填寫有效的近端匯率。');
      const far=(Math.round(near*1e8)+points)/1e8;
      if(!positive(far) || !Number.isSafeInteger(Math.round(near*1e8)+points))
        invalid(bank+'　遠端匯率無效，請確認正負號及點數單位。');
      const net=-side*amount*points/1e8;
      if(!Number.isFinite(net)||Math.abs(net)>Number.MAX_SAFE_INTEGER/100)
        invalid(bank+'　金額過大，請確認單位與本金。');
      quotes.push({bank,near,far,points,net,annual:points/1e8/near*36500/days,note:row.note,idx:i});
    });
    if(!quotes.length) return null;
    const base=spot??quotes[0].near;
    const df=rate===null?null:1+rate/100*days/365;
    for(const q of quotes) {
      q.pv=df===null?null:q.net/df+side*amount*(q.near-base)*(1-1/df);
      if(q.pv!==null && (!Number.isFinite(q.pv)||Math.abs(q.pv)>Number.MAX_SAFE_INTEGER/100))
        invalid('折現金額過大，請確認匯率與本金。');
    }
    if(df!==null) quotes.sort((a,b)=>b.pv-a.pv);
    const [a,b]=quotes;
    return {pair,days,amount,side,rate,quotes,base,
      deltaPV:b&&df!==null?a.pv-b.pv:null,deltaNet:b?a.net-b.net:null};
  }

  function money(n) {
    if(n==null) return '—';
    if(Math.abs(n)<1e-7) return '0 元';
    return (n<0?'−':'+')+absMoney(n);
  }
  function absMoney(n) {
    return (Math.abs(n)<0.01?'不到 0.01':Math.abs(n).toLocaleString('zh-TW',{maximumFractionDigits:2}))+' 元';
  }
  function movement(n) {
    return Math.abs(n)<1e-7?'相同':(n>0?'多 ':'少 ')+absMoney(n);
  }
  function summary(result) {
    const {quotes:[a,b],rate,deltaPV,deltaNet}=result;
    if(rate===null) return '目前僅列未折現淨現金流。請提供台幣折現率後再比較現值。';
    if(!b) return a.bank+'　未折現淨現金流 '+money(a.net)+'，折現現值 '+money(a.pv)+'。';
    return a.bank+' 相較 '+b.bank+'，折現現值'+movement(deltaPV)+'，未折現淨現金流'+movement(deltaNet)+'。';
  }

  function csv(result,source) {
    const cell=v=>{
      if(v==null) return '';
      if(typeof v==='number') return String(v);
      let text=String(v);
      if(/^\s*[=+\-@＝＋－＠]/.test(text)) text="'"+text;
      return '"'+text.replace(/"/g,'""')+'"';
    };
    const rows=[['現值排名','銀行名稱','幣別','天數','外幣本金','企業方向','適用點數(元)','標準點數(pips)','近端匯率','遠端匯率','年化換匯率(%)','未折現淨現金流(TWD)','折現現值(TWD)','台幣折現率(%)','折現率來源','共用近端基準','備註']];
    const round=(n,p)=>n===null?null:Number(n.toFixed(p));
    for(const q of result.quotes) rows.push([q.pv===null?null:rank(result.quotes,q),
      q.bank,result.pair,result.days,result.amount,result.side===1?'S/B':'B/S',q.points/1e8,q.points/1e4,
      q.near,q.far,round(q.annual,5),round(q.net,2),round(q.pv,2),result.rate,source,result.base,q.note]);
    return '\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n');
  }
  function rank(list,q) {return list.findIndex(x=>Math.abs(x.pv-q.pv)<1e-7)+1;}
  return {terms,parse,display,reference,discount,compare,money,summary,csv,rank};
})();
if(typeof module==='object') module.exports=Tmu;

Tmu.mount = function({by, doc, escapeHtml, fillTable, market, rates, today, initialPair}) {
  const pair=by('cmpPair'), days=by('cmpDays'), unit=by('cmpUnit'), side=by('side');
  const amount=by('amount'), spot=by('cmpSpot'), discount=by('cmpDisc');
  const drafts=new Map();
  const blank=()=>({bank:'',quote:'',spot:'',note:''});
  const draft=p=>({rows:[blank(),blank()],amount:p==='USD/TWD'?'1000000':'10000000',
    unit:'pips',spot:null,discount:null,sample:false});
  let key='', current, last;
  function renderRows(){
    const host=by('bankRows');
    host.innerHTML=current.rows.map((row,i)=>{
      const field=(name,label,placeholder)=>'<input type="text" data-field="'+name+'" value="'+escapeHtml(row[name])+
        '" placeholder="'+placeholder+'" aria-label="第 '+(i+1)+' 家'+label+'">';
      return '<div class="bankRow" data-idx="'+i+'">'+field('bank','銀行名稱','銀行 '+(i+1))+
        '<div class="quoteCell">'+field('quote','報價點數',current.unit==='pips'?'如 -1800 或 -1810 / -1800':'單向或雙向點數')+
        '<span class="quotePreview" id="qprev-'+i+'"></span></div>'+
        field('spot','近端匯率','共用基準')+field('note','備註','選填')+
        '<button type="button" class="delBtn" data-del="'+i+'" aria-label="移除第 '+(i+1)+' 列">×</button></div>';
    }).join('');
    host.querySelectorAll('input[data-field]').forEach(inp=>inp.oninput=()=>{
      current.rows[Number(inp.closest('.bankRow').dataset.idx)][inp.dataset.field]=inp.value;
      evaluate();
    });
    host.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{
      current.rows.splice(+b.dataset.del,1);
      if(!current.rows.length) current.rows.push(blank());
      renderRows();evaluate();
    });
  }
  function message(s) {by('quoteToast').hidden=!s;by('quoteToast').textContent=s;}
  function choose(p,d){
    pair.value=p;
    if(days.value!==String(d)) days.value=String(d);
    const next=p+'|'+days.value;
    if(key!==next){
      key=next;
      if(!drafts.has(key)) drafts.set(key,draft(p));
      current=drafts.get(key);
      unit.value=current.unit;amount.value=current.amount;
      spot.value=current.spot??'';discount.value=current.discount??'';
      renderRows();message('');
    }
    evaluate();
  }
  function applySources(){
    const n=Number(days.value), row=market(), ref=Tmu.reference(row,pair.value,n);
    const code=pair.value.split('/')[0], todayKey=today();
    const sameDate=ref?.time.slice(0,10)===todayKey;
    const stamp=ref ? ref.time+(ref.close?' 收盤':' 觀測') : '';
    const panel=by('botReference');
    panel.textContent=ref?.points!=null?
      '臺銀 '+pair.value+' · '+n+' 天中價差　'+(ref.points>0?'+':'')+ref.points.toFixed(6)+'　｜　'+stamp+'　·　僅供參考，不列入排名':
      code==='CNH'?'臺銀沒有 CNH 對照牌告，請自行填寫近端匯率。':'暫無相同幣別與天數的臺銀對照牌告。';
    by('fillLiveSpotBtn').disabled=!sameDate;
    if(current.spot===null) spot.value=sameDate?ref.spot.toFixed(6):'';
    by('spotSource').textContent=current.spot!==null?'自行輸入近端匯率':sameDate?'臺銀中價 '+stamp:'缺少當日近端匯率，請手動填寫';
    const feed=rates(), auto=Tmu.discount(feed,todayKey,n);
    if(current.discount===null) discount.value=auto===null?'':String(auto);
    by('resetRate').disabled=current.discount===null;
    const term=Tmu.terms[n];
    const source=current.discount!==null?(discount.value===''?'未採折現':'自行輸入折現率'):
      auto!==null?'銀行公會 TAIBOR '+term+' · '+todayKey:
      term?'缺少當日 '+term+' TAIBOR，請自行填寫折現率':'此天數沒有對應 TAIBOR，請自行填寫折現率';
    by('discountSource').textContent=source;
    return source;
  }
  function evaluate(){
    last=null;
    by('cmpSummaryWrap').hidden=true;
    by('exportCsvBtn').disabled=true;
    const out=by('result');
    out.classList.remove('win');
    by('unitExplain').textContent={pips:'1 pip = 0.0001 元',cents:'1 分 = 0.01 元',rate:'直接填寫遠端減近端的匯率差'}[current.unit];
    by('sideHint').textContent=side.value==='1'?'先賣後買，雙向取右方賣端':'先買後賣，雙向取左方買端';
    current.rows.forEach((r,i)=>{by('qprev-'+i).textContent='';});
    const source=applySources();
    const number=el=>el.validity?.badInput?NaN:el.value===''?null:Number(el.value);
    let result;
    try {
      if(current.rows.some(r=>r.quote.trim() && r.spot.trim() && !/^\d+(?:\.\d{1,8})?$/.test(r.spot.trim())))
        throw new Error('請確認個別近端匯率，最多八位小數。');
      result=Tmu.compare({pair:pair.value,days:number(days),amount:number(amount),side:number(side),
        spot:number(spot),rate:number(discount),unit:current.unit,rows:current.rows});
    } catch(err){out.textContent=err.message;return;}
    if(!result){out.textContent='輸入銀行報價後，即可查看台幣淨現金流與折現現值。';return;}
    const {quotes,rate,deltaNet,deltaPV}=result, ranked=rate!==null;
    const [best,second]=quotes;
    const tied=ranked&&second&&Math.abs(deltaPV)<1e-7;
    const tag=current.sample?'範例資料 · ':'';
    out.textContent=tag+Tmu.summary(result);
    if(ranked) out.classList.add('win');
    by('kBestBank').textContent=!ranked?'未排名':tied?'並列第一':best.bank;
    by('kBestAnn').textContent=ranked&&!tied?best.annual.toFixed(3)+'%':'—';
    by('kSaveNext').textContent=ranked?Tmu.money(deltaNet):'—';
    by('kSavePv').textContent=Tmu.money(deltaPV);
    fillTable('cmpMatrix',['現值排名 / 銀行','適用點數 (元)','標準點數 (pips)','近端 → 遠端','年化換匯率','台幣淨現金流','折現現值 (PV)','備註'],
      quotes.map(q=>{
        const pts=Tmu.display([q.points],'rate');
        by('qprev-'+q.idx).textContent='適用 '+pts+' 元';
        return [(ranked?'#'+Tmu.rank(quotes,q)+' ':'')+escapeHtml(q.bank),pts,
          Tmu.display([q.points],'pips'),q.near+' → '+q.far,q.annual.toFixed(3)+'%',
          Tmu.money(q.net),Tmu.money(q.pv),escapeHtml(q.note)];
      }),quotes.map(q=>ranked&&Tmu.rank(quotes,q)===1?'bestRow':''));
    by('cmpSummaryWrap').hidden=false;
    by('exportCsvBtn').disabled=current.sample;
    last=result;
    return result;
  }

  function changeUnit() {
    const target=unit.value;
    try {
      const converted=current.rows.map(r=>Tmu.display(Tmu.parse(r.quote,current.unit),target));
      current.rows.forEach((r,i)=>r.quote=converted[i]);
      current.unit=target;
      renderRows();message('');evaluate();
    }catch(err){unit.value=current.unit;message('請先修正報價格式再切換單位。');evaluate();}
  }
  pair.onchange=()=>choose(pair.value,days.value);
  days.oninput=()=>choose(pair.value,days.value);
  unit.onchange=changeUnit;
  amount.oninput=()=>{current.amount=amount.value;evaluate();};
  side.onchange=evaluate;
  spot.oninput=()=>{current.spot=spot.value;evaluate();};
  discount.oninput=()=>{current.discount=discount.value;evaluate();};
  by('fillLiveSpotBtn').onclick=()=>{current.spot=null;evaluate();};
  by('resetRate').onclick=()=>{current.discount=null;evaluate();};
  by('tenorChips').querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>choose(pair.value,b.dataset.d));
  doc.querySelectorAll('[data-amt]').forEach(b=>b.onclick=()=>{amount.value=b.dataset.amt;amount.oninput();});
  by('addBankBtn').onclick=()=>{current.rows.push(blank());renderRows();evaluate();};
  by('clear').onclick=()=>{
    current.rows=[blank(),blank()];
    if(current.sample){drafts.delete(key);key='';choose(pair.value,days.value);return;}
    renderRows();message('');evaluate();
  };
  by('loadSampleBtn').onclick=()=>{
    const target='USD/TWD|90';
    if(drafts.get(target)?.rows.some(r=>Object.values(r).some(Boolean))){
      message('美元 90 天已有輸入，請先確認內容。範例不會覆蓋報價。');return;
    }
    const s=draft('USD/TWD');
    s.sample=true;s.spot='33.10';s.discount='1.75';
    s.rows=['-2450 / -2380','-2470 / -2405','-2440 / -2365'].map((quote,i)=>
      ({bank:'範例銀行 '+(i+1),quote,spot:'',note:'模擬資料'}));
    drafts.set(target,s);key='';choose('USD/TWD',90);
    message('目前使用模擬資料，不提供匯出。按「清除報價」結束範例。');
  };
  by('exportCsvBtn').onclick=()=>{
    evaluate();
    if(!last || current.sample) return;
    const blob=new Blob([Tmu.csv(last,by('discountSource').textContent)],{type:'text/csv;charset=utf-8'});
    const a=doc.createElement('a');
    a.href=URL.createObjectURL(blob);
    a.download='SWAP_TMU_'+last.pair.replace('/','')+'_'+last.days+'D_'+today()+'.csv';
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  };
  choose(initialPair,90);
  return {choose,evaluate};
};
