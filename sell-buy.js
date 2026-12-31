/* Public site only. A date/slot is edited and committed as one group. */
const SwapBanks=(()=>{
  'use strict';
  const terms=['1M','3M','6M'];
  const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replaceAll('"','&quot;').replaceAll("'","&#39;");
  const fmt=n=>n==null?'—':(n>0?'+':n<0?'−':'')+(Math.abs(n)/1e6).toFixed(6);
  const id=bank=>SwapSite.bankId(bank);
  function parsePoint(raw,currency){
    const v=raw.normalize('NFKC').trim().replace('−','-');
    if(!v)return null;
    const valid=/^[+-]?(?:0(?:\.\d{1,6})?|\.\d{1,6})$/.test(v)||
      (currency==='USD'&&/^[+-]?[1-9]\.\d{1,6}$/.test(v));
    if(!valid)throw Error('請填台幣小數價差，最多六位小數，勿填即期匯率或整數點。');
    return Math.round(Number(v)*1e6);
  }
  function ranked(quotes,i){
    return quotes.filter(q=>q.values[i]!=null).sort((a,b)=>a.values[i]-b.values[i]);
  }
  function best(quotes,i){
    const rows=ranked(quotes,i);
    if(!rows.length)return null;
    const value=rows[0].values[i];
    const names=rows.filter(q=>q.values[i]===value).map(q=>q.bank);
    return {names,value,count:rows.length};
  }
  function comparison(quotes,i,reference){
    const rows=ranked(quotes,i);
    if(!rows.length)return '';
    return '<div class="scroller"><table class="bankComparison"><thead><tr><th>銀行</th><th>詢價點數</th><th>預估 − 詢價</th></tr></thead><tbody>'+
      rows.map(q=>`<tr><th scope="row">${escape(q.bank)}</th><td>${fmt(q.values[i])}</td><td>${fmt(reference-q.values[i])}</td></tr>`).join('')+
      '</tbody></table></div><p>差額為正，表示該行點數低於系統預估。詢價只供比對。</p>';
  }
  function names(rows){
    return [...new Map(rows.map(q=>[id(q.bank),q.bank])).values()];
  }
  // Rebuild from saved quotes, including edits and deletions. Units are millionths
  // of TWD. Each tenor keeps its own previous matched pair across inquiry dates.
  function statistics(rows,fixings){
    const banks=new Map();
    let unnamed=0;
    const bucket=()=>({dates:[],missing:0,terms:terms.map(()=>({
      n:0,total:0,hits:0,moves:0,mean:null,rate:null
    }))});
    for(const q of [...rows].sort((a,b)=>a.date.localeCompare(b.date))){
      const key=id(q.bank);
      if(key===id('未命名銀行')){unnamed++;continue}
      if(!banks.has(key))banks.set(key,{am:bucket(),noon:bucket()});
      const bank=banks.get(key),group=bank[q.slot];
      bank.name=q.bank;
      const mark=fixings[q.date+'|'+q.slot];
      if(!mark){group.missing++;continue}
      group.dates.push(q.date);
      q.values.forEach((quote,i)=>{
        const estimate=mark.values[i],m=group.terms[i];
        if(quote==null||estimate==null)return;
        if(m.n){
          if(Math.sign(quote-m.quote)===Math.sign(estimate-m.estimate))m.hits++;
          m.moves++;
        }
        m.quote=quote;m.estimate=estimate;
        m.total+=Math.abs(quote-estimate);m.n++;
      });
    }
    for(const bank of banks.values())for(const group of [bank.am,bank.noon]){
      for(const m of group.terms){
        if(m.n)m.mean=Math.round(m.total/m.n);
        if(m.moves)m.rate=Math.round(1000*m.hits/m.moves)/10;
      }
    }
    return {banks,unnamed};
  }
  function series(s,select,show){
    const data=s.trend.rows.map(row=>({...row,offers:row.slot==='close'?[]:
      (row.slot==='am'?s:s.noon).quotes.filter(q=>q.date===row.date)}));
    const banks=names(data.flatMap(r=>r.offers));
    const key=JSON.stringify(banks);
    if(select.dataset.banks!==key){
      const picked=select.value;
      select.replaceChildren(new Option('各天期最低',''),...banks.map(b=>new Option(b,id(b))));
      select.value=banks.some(b=>id(b)===picked)?picked:'';
      select.dataset.banks=key;
    }
    select.hidden=!show||!banks.length;
    return data.map(({offers,...row})=>{
      const rows=select.value?offers.filter(q=>id(q.bank)===select.value):offers;
      const winners=terms.map((_,i)=>best(rows,i));
      return {...row,hasBank:offers.length>0,bank:winners.map(w=>w?.value??null),
        bankNames:winners.map(w=>w?w.names.join('、'):'')};
    });
  }

  function bind({dialog,currency,el,sessionName,state,slot,commit}){
    const day=el('sbDay'),session=el('sbSlot'),list=el('bankRows'),error=el('sbError');
    const form=el('sbForm'),review=el('sbAsk'),log=el('bankLog');
    const bankFilter=el('statsBank'),timeFilter=el('statsSlot');
    let stats,lastReport='';
    let previous=[],date='',period='',draft='',batch=null,saving=false;
    const quotes=()=>[...state().quotes,...state().noon.quotes];
    const inputs=row=>[...row.querySelectorAll('input')];
    const fingerprint=()=>JSON.stringify([...list.children].map(row=>inputs(row).map(f=>f.value)).filter(v=>v.some(Boolean)));
    const discard=()=>!saving&&(fingerprint()===draft||window.confirm('尚有未儲存的銀行報價，確定放棄這些變更嗎？'));
    function showLog(compare){
      el('logList').setAttribute('aria-pressed',String(!compare));
      el('logCompare').setAttribute('aria-pressed',String(compare));
      el('sbRecords').hidden=compare;
      el('bankStats').hidden=!compare;
      if(compare)showStats();
    }
    function showStats(){
      const bank=stats.banks.get(bankFilter.value),periodStats=bank?.[timeFilter.value];
      const dates=periodStats?.dates||[],warnings=[];
      const hasPairs=dates.length>0;
      el('statsTable').hidden=el('statsNote').hidden=!hasPairs;
      el('statsRows').innerHTML=hasPairs?periodStats.terms.map((m,i)=>{
        const mean=m.n?(m.mean/1e6).toFixed(6):'—';
        const trend=m.moves?m.rate.toFixed(1)+'%<small>（'+m.hits+'/'+m.moves+'）</small>':m.n?'<small>需 2 筆</small>':'—';
        return `<tr><th scope="row">${terms[i]}</th><td>${m.n}</td><td>${mean}</td><td>${trend}</td></tr>`;
      }).join(''):'';
      const caption=el('statsRange');
      if(hasPairs){
        caption.textContent=dates[0]+(dates.length>1?' 至 '+dates.at(-1):'')+'　·　只比對同日、同時段已儲存的報價';
      }else if(!bank){
        caption.textContent=stats.unnamed?'尚無具名銀行的報價。':'儲存銀行報價後，這裡會自動比對同時段的系統估值。';
      }else{
        caption.textContent=periodStats.missing?'此時段尚無可配對的估值。':'這家銀行在此時段尚無詢價紀錄。';
      }
      if(periodStats?.missing)warnings.push(periodStats.missing+' 筆缺少同時段估值，暫不計入。');
      if(stats.unnamed)warnings.push(stats.unnamed+' 筆未命名銀行報價未計入，請在詢價明細補上銀行名稱。');
      el('statsNotice').textContent=warnings.join(' ');
      el('statsNotice').hidden=!warnings.length;
    }
    function refreshHistory(s){
      const input=JSON.stringify([s.quotes,s.noon.quotes,s.quoteFixings]);
      if(input===lastReport)return;
      const all=[...s.quotes,...s.noon.quotes].sort((a,b)=>(b.date+b.slot).localeCompare(a.date+a.slot));
      stats=statistics(all,s.quoteFixings);
      const picked=bankFilter.value;
      const choices=[...stats.banks].sort((a,b)=>a[1].name.localeCompare(b[1].name,'zh-TW'));
      bankFilter.replaceChildren(...choices.map(([key,b])=>new Option(b.name,key)));
      if(stats.banks.has(picked))bankFilter.value=picked;
      bankFilter.closest('.statsFilters').hidden=!choices.length;
      el('sbRecords').innerHTML=!all.length?'<p class="sbNote">尚無已儲存的詢價紀錄。</p>':
        '<table><thead><tr><th>日期與時段</th><th>銀行</th><th>1M</th><th>3M</th><th>6M</th><th></th></tr></thead><tbody>'+
        all.map(r=>`<tr><td>${r.date} ${sessionName(r.slot)}</td><th scope="row">${escape(r.bank)}</th>${r.values.map(v=>'<td>'+fmt(v)+'</td>').join('')}<td><button type="button" data-date="${r.date}" data-slot="${r.slot}">編輯該時段</button></td></tr>`).join('')+'</tbody></table>';
      if(!el('bankStats').hidden)showStats();
      lastReport=input;
    }
    bankFilter.onchange=timeFilter.onchange=showStats;
    el('logList').onclick=()=>showLog(false);
    const revealLog=()=>{if(dialog.open&&log.open)log.scrollIntoView({block:'nearest'})};
    log.ontoggle=revealLog;
    el('logCompare').onclick=()=>{showLog(true);revealLog()};
    function add(record){
      const row=document.createElement('div');
      row.className='offer';
      row.innerHTML='<label>銀行名稱或代號<input type="text" maxlength="40" list="bankNames" placeholder="例如 玉山" autocomplete="off"></label>'+
        terms.map(term=>`<label>${term}<input type="text" placeholder="未詢價" autocomplete="off"></label>`).join('')+
        '<button type="button" class="removeBank">移除</button>';
      const [bank,...fields]=inputs(row);
      if(record){
        bank.value=record.bank;
        row.dataset.saved='true';
        fields.forEach((f,i)=>{if(record.values[i]!=null)f.value=(record.values[i]/1e6).toFixed(6)});
      }
      row.querySelector('button').onclick=()=>{
        row.remove();
        if(!list.childElementCount)add();
        preview();
        el('addBank').focus();
      };
      list.append(row);
      return bank;
    }
    function read(strict){
      const rows=[],seen=new Set();
      for(const [i,row] of [...list.children].entries()){
        const [bank,...fields]=inputs(row);
        const name=bank.value.trim(),key=id(name);
        if(!row.dataset.saved&&!name&&fields.every(f=>!f.value.trim()))continue;
        const fail=(field,msg)=>{
          if(strict){field.focus();throw Error('第 '+(i+1)+' 列　'+msg)}
        };
        if(!key){fail(bank,'請填銀行名稱或代號。');continue}
        if(seen.has(key)){fail(bank,'同一銀行重複，請合併為一列。');continue}
        let invalid=false;
        const values=fields.map((field,j)=>{
          try{return parsePoint(field.value,currency)}
          catch(e){invalid=true;fail(field,terms[j]+' '+e.message);return null}
        });
        if(invalid)continue;
        if(values.every(v=>v==null)){fail(fields[0],'請至少輸入一個天期，或按「移除」刪除此列。');continue}
        rows.push({bank:name,values});seen.add(key);
      }
      return rows;
    }
    function preview(){
      error.textContent='';
      const rows=read(false),box=el('bankBest');
      box.hidden=el('bankHint').hidden=rows.length<2;
      box.innerHTML=box.hidden?'':terms.map((term,i)=>{
        const win=best(rows,i);
        return `<div data-tenor="${term}"><strong class="tenor">${term}</strong>${!win?'未詢價':
          `<small>${win.count===1?'僅一家':win.names.length>1?'並列最低':'最低'}</small><b>${escape(win.names.join('、'))}</b>${fmt(win.value)}`}</div>`;
      }).join('');
    }
    function edit(ds,k){
      date=day.value=ds;period=session.value=k;
      const all=quotes();
      previous=all.filter(r=>r.date===ds&&r.slot===k).map(({bank,values})=>({bank,values}));
      list.replaceChildren();
      el('bankNames').replaceChildren(...names(all).map(b=>new Option(b,b)));
      previous.forEach(add);
      if(!previous.length){add();add()}
      draft=fingerprint();
      batch=null;review.hidden=true;form.hidden=false;log.hidden=false;log.open=false;
      showLog(false);
      const latest=all.filter(q=>stats.banks.has(id(q.bank))).sort((a,b)=>b.date.localeCompare(a.date));
      const preferred=latest.find(q=>q.slot===k)||latest[0];
      if(preferred)bankFilter.value=id(preferred.bank);
      timeFilter.value=preferred?.slot||k;
      dialog.scrollTop=0;
      preview();
    }
    function change(ds,k){
      if(ds===date&&k===period)return;
      if(!ds||!discard()){day.value=date;session.value=period;return}
      edit(ds,k);
    }
    day.onchange=()=>change(day.value,period);
    session.onchange=()=>change(date,session.value);
    list.oninput=preview;
    el('addBank').onclick=()=>add().focus();
    el('sbAdd').onclick=()=>{
      const s=state();
      if(!s)return;
      day.max=s.today;
      edit(s.today,slot()||(s.clock>='12:00'?'noon':'am'));
      dialog.showModal();
    };
    el('sbRecords').onclick=e=>{
      const {date,slot}=e.target.dataset;
      if(date&&slot)change(date,slot);
    };
    el('sbClose').onclick=el('sbCancel').onclick=()=>{if(discard())dialog.close()};
    dialog.addEventListener('cancel',e=>{if(!discard())e.preventDefault()});
    el('sbBack').onclick=()=>{
      batch=null;review.hidden=true;form.hidden=false;log.hidden=false;error.textContent='';
      el('sbSave').focus();
    };
    form.onsubmit=e=>{
      e.preventDefault();
      if(saving)return;
      try{
        if(date!==day.value||period!==session.value)throw Error('請先確認詢價日期與時段。');
        const rows=read(true);
        if(!rows.length&&!previous.length)throw Error('請填寫銀行名稱及至少一個天期。');
        const removed=previous.filter(p=>!rows.some(q=>id(q.bank)===id(p.bank)));
        const lines=rows.map(q=>q.bank+'　'+q.values.map((v,i)=>terms[i]+' '+fmt(v)).join('　'));
        if(removed.length)lines.push('將移除原紀錄　'+removed.map(r=>r.bank).join('、'));
        batch={currency,action:'replace',date,slot:period,previous,quotes:rows,clear:!rows.length};
        el('sbConfirmText').textContent=[date+' '+sessionName(period)+'　'+currency+'/TWD　'+rows.length+' 家銀行',...lines].join('\n');
        el('sbConfirm').textContent=rows.length?'確認儲存':'確認刪除此時段報價';
        error.textContent='';review.hidden=false;form.hidden=log.hidden=true;
        el('sbConfirm').focus();
      }catch(e){error.textContent=e.message}
    };
    el('sbConfirm').onclick=async()=>{
      if(!batch||saving)return;
      saving=el('sbConfirm').disabled=el('sbBack').disabled=true;
      try{await commit(batch);batch=null;dialog.close()}
      catch(e){error.textContent=e.message||'儲存失敗，請檢查瀏覽器儲存空間。'}
      finally{saving=el('sbConfirm').disabled=el('sbBack').disabled=false}
    };
    return refreshHistory;
  }
  return {bind,series,comparison,escape,parsePoint,best,statistics};
})();

/* One fixing supplies every number. Rates are in 1/100,000 and points in 1/1,000,000. */
const SwapBrief = (() => {
  'use strict';
  const el=id=>document.getElementById(id);
  const terms=['1M','3M','6M'], days=[30,90,180], factors=[12,4,2];
  const sign=n=>n>0?'+':n<0?'−':'';
  const price=n=>(n/1e6).toFixed(6);
  const pts=n=>sign(n)+price(Math.abs(n));
  const num=n=>n<0?'('+pts(n)+')':price(n);
  const pct=(v,digits=2)=>sign(v)+Math.abs(v*100).toFixed(digits)+'%';
  const midpoint=pair=>(pair[0]+pair[1])*5;
  // Match Python round() at exactly half a millionth.
  function adjustment(spot,days,bp){
    const dividend=spot*days*bp, divisor=3600000;
    const q=Math.floor(dividend/divisor),r=dividend%divisor;
    return q+Number(2*r>divisor || (2*r===divisor && q%2===1));
  }
  function calculate(mark,usd){
    const c=mark?.calc;
    if(!c||c.bp!==(usd?43:0)||!Array.isArray(c.rates)||c.rates.length!==4||
      !c.rates.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isSafeInteger)&&p[0]>0&&p[1]>=p[0]&&p[1]<1e8)||
      !Array.isArray(c.samples)||c.samples.length!==20||!c.samples.every((r,i)=>
        Array.isArray(r)&&r.length===4&&typeof r[0]==='string'&&/^\d{4}-\d\d-\d\d$/.test(r[0])&&
        r[0]<mark.stamp.slice(0,10)&&(!i||r[0]>c.samples[i-1][0])&&
        r.slice(1).every(n=>Number.isSafeInteger(n)&&Math.abs(n)<1e8)))return null;
    const spot=midpoint(c.rates[0]);
    const rows=terms.map((term,i)=>{
      const sorted=c.samples.map(r=>r[i+1]).sort((a,b)=>a-b);
      const spread=Math.trunc((sorted[9]+sorted[10])/2);
      const mid=midpoint(c.rates[i+1])-spot;
      const shift=adjustment(spot,days[i],c.bp);
      const point=mid+spread+shift;
      return {term,mid,spread,shift,point,forward:spot+point,annual:-point*factors[i]/spot,
        middle:sorted.slice(9,11)};
    });
    return rows.every((row,i)=>row.point===mark.values[i])?{spot,rows}:null;
  }

  let active=null,lastKey='';
  function render(current,previous,compared,usd,selectTerm){
    const host=el('brief'),detail=el('explain');
    const key=JSON.stringify([current.stamp,current.values,current.calc,current.quotes,previous,compared]);
    if(lastKey===key)return;
    if(host.dataset.stamp!==current.stamp)active=null;
    host.dataset.stamp=current.stamp;
    const calc=calculate(current,usd);
    const fx=usd?'美元':'人民幣';
    const late=current.stamp.slice(11)>(current.slot==='am'?'10:00':'13:00');
    el('fixing').textContent='臺銀 '+current.stamp+(late?' 補抓':' 牌告');
    const hint=el('direction');
    hint.textContent=calc?'點選任一天期，查看匯率與利差怎麼算。金額以每 1 '+fx+'兌台幣表示。':
      '缺少同一筆牌告的完整計算資料，暫時只列點數。請稍後更新。';
    const focus=document.activeElement?.closest?.('#brief [data-index]')?.dataset.index;
    host.innerHTML=`<div class="spotLine">即期中價 <strong>${calc?(calc.spot/1e6).toFixed(5):'—'}</strong>
      <small>台幣／${fx}</small></div>
      <div class="quoteGrid quoteHead"><span>天期</span><span>SWAP 點數</span><span>預估遠期</span><span>年化利差</span><span>${compared}</span><span></span></div>`+
      terms.map((term,i)=>{
        const point=current.values[i],row=calc?.rows[i];
        const diff=previous?point-previous[i]:null;
        const arrow=diff==null?'—':diff>0?'↑':diff<0?'↓':'持平';
        return `<button class="quoteGrid quoteRow" data-index="${i}" data-tenor="${term}" aria-controls="explain" aria-expanded="false">
         <span class="tenor">${term}</span>
         <strong><span class="sr">點數 </span>${pts(point)}</strong>
         <span><span class="sr">預估遠期 </span>${row?price(row.forward):'—'}</span>
         <b><span class="sr">年化利差 </span>${row?pct(row.annual):'—'}</b>
         <span class="motion"><span class="sr">${compared} </span>${arrow}${diff?' '+price(Math.abs(diff)):''}</span>
         <span class="chev" aria-hidden="true"></span></button>`;
      }).join('');
    if(focus!=null)host.querySelectorAll('button')[Number(focus)]?.focus({preventScroll:true});
    const buttons=[...host.querySelectorAll('button')];
    function reveal(index){
      active=index;
      buttons.forEach((b,i)=>b.setAttribute('aria-expanded',String(i===index)));
      detail.hidden=index===null;
      el('raw').open=false;
      el('observations').open=false;
      if(detail.hidden)return;
      const i=index,v=current.values[i],term=terms[i];
      el('mathTitle').textContent=term+' 換算方式';
      el('raw').hidden=!calc;
      el('goTrend').hidden=!calc;
      const quote=SwapBanks.comparison(current.quotes,i,v);
      if(!calc){
        el('steps').innerHTML='<p>點數 ＝ 遠期 − 即期。年化利差 ＝ −點數 ÷ 即期 × '+factors[i]+'。'+hint.textContent+'</p>'+quote;
        return;
      }
      const {spot,rows}=calc, r=rows[i], c=current.calc;
      const cost=v===0?'買回匯率與期初相同。':`每 1 萬${fx}到期買回，較期初${v>0?'多付':'少付'}台幣 ${(Math.abs(v)/100).toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2})} 元。`;
      el('steps').innerHTML=`<p>期初賣出${fx}，到期買回。${cost}</p>
       <dl><dt>預估遠期</dt><dd>即期中價 ＋ 點數<br><b>${price(spot)} ＋ ${num(v)} ＝ ${price(r.forward)}</b></dd>
       <dt>年化利差</dt><dd>（即期 − 遠期）÷ 即期 × ${factors[i]}<br><b>（${price(spot)} − ${price(r.forward)}）÷ ${price(spot)} × ${factors[i]} ≈ ${pct(r.annual,4)}</b></dd></dl>
       <p>依月數簡單年化，1M 乘 12、3M 乘 4、6M 乘 2。負值表示買回多付台幣，正值表示少付。未計利息及手續費。</p>${quote}`;
      const pair=c.rates[i+1],near=c.rates[0];
      const tableRow=(label,p)=>`<tr><th scope="row">${label}</th><td>${(p[0]/1e5).toFixed(5)}</td><td>${(p[1]/1e5).toFixed(5)}</td><td>${price(midpoint(p))}</td></tr>`;
      el('sourceMath').innerHTML=`<p>臺灣銀行　${current.stamp}　台幣／${fx}</p>
       <div class="scroller"><table><thead><tr><th>牌告</th><th>本行買入</th><th>本行賣出</th><th>兩者平均</th></tr></thead>
       <tbody>${tableRow('即期',near)}${tableRow(days[i]+' 天',pair)}</tbody></table></div>
       <dl><dt>中價點數</dt><dd>遠期中價 − 即期中價<br><b>${price(spot+r.mid)} − ${price(spot)} ＝ ${pts(r.mid)}</b></dd>
       <dt>歷史調整</dt><dd>每筆收盤先算「遠期賣出價 − 即期賣出價 − 中價點數」。將同天期前 20 筆結果排序，取中間兩筆的平均。<br>
       <b>（${num(r.middle[0])} ＋ ${num(r.middle[1])}）÷ 2 ≈ ${pts(r.spread)}</b></dd>
       ${usd?`<dt>美元調整</dt><dd>依早期三天上午詢價差異設定固定年化 43 個基點，並非每天重估。<br>
       <b>${price(spot)} × 0.43% × ${days[i]} ÷ 360 ≈ ${pts(r.shift)}</b></dd>`:''}
       <dt>${SwapSite.label}</dt><dd>中價點數 ＋ 歷史調整${usd?' ＋ 美元調整':''}<br>
       <b>${num(r.mid)} ＋ ${num(r.spread)}${usd?' ＋ '+num(r.shift):''} ＝ ${pts(v)}</b></dd></dl>
       <p>以 ${days[i]} 天牌告近似 ${term}。估值採公開行情，成交條件請向銀行確認。</p>`;
      el('samples').innerHTML=c.samples.map(s=>'<tr><th scope="row">'+s[0]+'</th>'+s.slice(1).map((x,j)=>'<td'+(i===j?' class="picked"':'')+'>'+pts(x)+'</td>').join('')+'</tr>').join('');
      el('goTrend').onclick=()=>{
        el('trendFold').open=true;
        selectTerm(i);
        el('trendFold').scrollIntoView({block:'start'});
        el('terms').querySelectorAll('button')[i+1].focus({preventScroll:true});
      };
    }
    buttons.forEach((b,i)=>b.onclick=()=>reveal(i===active?null:i));
    el('collapse').onclick=()=>{buttons[active]?.focus();reveal(null)};
    reveal(active);
    lastKey=key;
  }
  function empty(){
    lastKey='';active=null;
    el('explain').hidden=true;el('fixing').textContent='';
    el('brief').textContent='取得此時段的完整牌告後，將顯示三個天期。';
  }
  return {calculate,render,empty};
})();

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

const dialog=el('sbDialog'), graph=el('sbPlot'), svg=graph.querySelector('svg');
let data=null, selected=null, retry=0, seq=0, loading=false, saving=false;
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
  series=SwapBanks.series(snapshot,el('bankSelect'),el('showBank').checked);
}
el('bankSelect').onchange=()=>{buildSeries();plot()};
function render(s){
  if(!s.noon||s.currency!==currency)throw new Error('資料不符，請重新整理。');
  if(snapshot?.today!==s.today||snapshot.auto!==s.auto)chosen=null;
  if(!s.taibor && snapshot?.taibor)s.taibor=snapshot.taibor;
  snapshot=s;
  const all=s.calendar.slice().reverse().flatMap(day=>slots.filter(k=>day[k]).map(k=>{
    return {...day[k],slot:k,date:day.date,quotes:periodView(k).quotes.filter(r=>r.date===day.date)};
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
  delete el('stamp').dataset.warn;
  renderBook(s);
  refreshHistory(s);
  if(s.problem)warn.push(s.problem);
  if(s.weekend)warn.push('週末休市，顯示最近一筆紀錄。');
  else if(s.holiday)warn.push('國定假日休市，顯示最近一筆紀錄。');
  else for(const k of slots){
    if(s.clock>=timed(k)&&!today[k])warn.push(sessionName(k)+'尚無完整牌告。');
  }
  if(!current){
    el('sessionLabel').textContent=sessionName(slot)+'尚無估值';
    SwapBrief.empty();
    el('direction').textContent='每日 10:00、13:00 更新。';
    message(warn.join(' '));plot();return;
  }
  const same=all.filter(x=>x.slot===slot&&x.date<current.date).at(-1);
  const earlier=slot==='noon'&&all.find(x=>x.slot==='am'&&x.date===current.date);
  const prev=earlier||same;
  const prior=prev?.values;
  const compared=earlier?'較上午':same?'較 '+fmtDate(same.date)+sessionName(slot):'初次記錄';
  el('sessionLabel').textContent=(current.date===s.today?'今日':fmtDate(current.date))+sessionName(slot)+' '+SwapSite.label;
  SwapBrief.render(current,prior,compared,usd,selectTerm);
  message(warn.join(' '));plot();
}
const tabs=[...el('terms').querySelectorAll('button')];
el('showBank').onchange=()=>{buildSeries();plot()};
function selectTerm(i){
  selected=i;
  plot();
}
tabs.forEach(b=>b.onclick=()=>selectTerm(b.dataset.tenor?labels.indexOf(b.dataset.tenor):null));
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
  const forecast=snapshot?.projection;
  // A published close can replace the intraday forecast basis without replacing the noon fixing.
  const past=forecast?.anchor?[...series,forecast.anchor]:series;
  const future=forecast?.days||[], rows=[...past,...future];
  const n=past.length, width=graph.clientWidth;
  svg.style.display=n?'':'none';
  const height=svg.clientHeight;
  const active=visibleTerms();
  el('sbTip').hidden=true;
  tabs.forEach(tab=>tab.setAttribute('aria-pressed',String(selected===null?!tab.dataset.tenor:tab.dataset.tenor===labels[selected])));
  el('plotTitle').textContent=selected===null?'近 30 天點數走勢':labels[selected]+' 近 30 天走勢';
  if(!snapshot||width<100){svg.replaceChildren();hit=[];return}
  const range=snapshot.trend;
  const days=new Set(past.map(v=>v.date));
  el('range').textContent=fmtDate(range.start)+' – '+fmtDate(range.end)+' · '+days.size+' 天有資料';
  for(const slot of [...slots,'close'])el(slot+'Key').hidden=!past.some(v=>v.slot===slot);
  if(el('futureKey')){
    el('futureKey').hidden=!future.length;
    const note=el('projectionDates');
    note.hidden=false;
    note.textContent=future.length?
      '虛線為 '+future.map(d=>fmtDate(d.date)).join('、')+' 的收盤預測，從 '+fmtDate(past.at(-1).date)+' '+sessionName(past.at(-1).slot)+' 起算。':'目前沒有可銜接的兩日預測，僅顯示歷史資料。';
  }
  el('closeHint').hidden=el('closeKey').hidden;
  el('bankKey').hidden=!series.some(x=>x.hasBank);
  if(!n){
    svg.replaceChildren();hit=[];el('trend').textContent='近 30 天尚無可用的盤中或收盤資料。';return;
  }
  markIndex=n-1;
  const start=past[0],end=past.at(-1);
  const compare=el('showBank').checked;
  const vals=rows.flatMap(row=>active.flatMap(i=>[row.values[i],compare?row.bank[i]:null])).filter(Number.isFinite);
  const low=Math.min(...vals), high=Math.max(...vals), raw=Math.max(10,(high-low)/5);
  const magnitude=10**Math.floor(Math.log10(raw));
  const step=Math.ceil(raw/magnitude)*magnitude;
  let lo=Math.floor(low/step)*step,hi=Math.ceil(high/step)*step;
  if(hi===lo){hi+=step;lo-=step}
  const left=width<450?60:76,right=22,bottom=height-34;
  const totalDays=dayAge(range.end,range.start)+1;
  // Give the next two business days distinct labels even on a narrow phone.
  const space=width-left-right;
  const outlookWidth=future.length?Math.min(130,Math.max(86,space*.18)):0;
  const dx=(space-outlookWidth)/totalDays;
  const dayX=d=>left+(d+.5)*dx;
  // Keep weekends on the time axis and split paired marks within their date.
  const boundary=width-right-outlookWidth;
  const x=i=>{
    if(i>=n)return boundary+outlookWidth*(i-n+.56)/2;
    const d=past[i].date;
    const group=past.filter(r=>r.date===d);
    const pos=(group.indexOf(past[i])+.5)/group.length-.5;
    return dayX(dayAge(d,range.start))+pos*dx;
  };
  const y=v=>14+(hi-v)*(bottom-14)/(hi-lo);
  const decimals=step%10000===0?2:step%1000===0?3:step%100===0?4:step%10===0?5:6;
  svg.setAttribute('viewBox','0 0 '+width+' '+height);
  let m=future.length?`<rect x="${boundary}" y="4" width="${outlookWidth+5}" height="${bottom-4}" rx="4" fill="#edf5f7"/><path d="M${boundary} 4 V${bottom}" stroke="#9eb4bd" stroke-dasharray="2 3"/>`:'';
  for(let k=lo;k<=hi;k+=step){
    m+=`<path d="M${left-4} ${y(k)} H${width-right+5}" stroke="${k===0?'#97b2b7':'#e0e8eb'}"/><text x="${left-10}" y="${y(k)+4}" text-anchor="end">${(k/1e6).toFixed(decimals)}</text>`;
  }
  const until=future.length?Math.max(0,totalDays-1-Math.ceil(22/dx)):totalDays-1;
  const count=Math.min(until+1,Math.max(1,1+Math.floor(until*dx/62)));
  for(let j=0;j<count;j++){
    const offset=count===1?0:Math.round(j*until/(count-1));
    const d=new Date(Date.parse(range.start)+offset*86400000).toISOString().slice(0,10);
    m+=`<text x="${dayX(offset)}" y="${height-10}" text-anchor="middle">${fmtDate(d)}</text>`;
  }
  future.forEach((r,j)=>{m+=`<text class="futureDate" x="${x(n+j)}" y="${height-10}" text-anchor="middle">${fmtDate(r.date)}</text>`});
  hit=rows.map((item,i)=>({item,x:x(i),ys:item.values.map(y)}));
  const history=hit.slice(0,n);
  const radius=dx<10?2.1:dx<18?3:4;
  for(const i of active){
    const points=history.map(p=>p.x+','+p.ys[i]).join(' ');
    m+=`<g data-tenor="${labels[i]}"><polyline points="${points}" stroke="var(--series)" stroke-width="${dx<10?1.6:2.3}" stroke-linejoin="round" fill="none"/>`;
    if(future.length){
      const tail=hit.slice(n-1).map(p=>p.x+','+p.ys[i]).join(' ');
      m+=`<polyline class="prediction" points="${tail}" stroke="var(--series)" stroke-dasharray="5 4" stroke-width="2" fill="none"/>`;
      for(const p of hit.slice(n))m+=`<circle cx="${p.x}" cy="${p.ys[i]}" r="3.5" fill="white" stroke="var(--series)" stroke-width="2"/>`;
    }
    for(const p of history){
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
    (!el('showBank').checked||item.bank[j]==null?'':`<small>${SwapBanks.escape(item.bankNames[j])} ${fmt(item.bank[j])}</small>`)).join('');
  tip.querySelector('strong').textContent=fmtDate(item.date)+' '+(item.slot==='forecast'?'預測收盤':sessionName(item.slot)+time);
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
    message('無法連到每日估值服務。請稍後再按更新資料。'+(snapshot?'目前顯示上次取得的數值。':''));
    el('refresh').disabled=false;el('stamp').textContent='未連線';el('stamp').dataset.warn='true';
  }finally{loading=false}
}
const refreshHistory=SwapBanks.bind({
  dialog, currency, el, sessionName, state:()=>snapshot, slot:()=>chosen,
  commit:async batch=>{
    saving=true;++seq;clearTimeout(retry);
    try{
      const s=await request('/quote',{method:'POST',body:JSON.stringify(batch)});
      render(s);
      el('stamp').textContent=batch.date+' '+sessionName(batch.slot)+'已儲存 '+batch.quotes.length+' 家銀行報價，估值不變。';
    }finally{saving=false}
  }
});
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
