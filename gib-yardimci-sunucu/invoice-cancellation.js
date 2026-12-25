const {INVOICE_SOURCE_MENUS,accountingInvoiceScreen,commonInvoiceScope}=require('./invoice-screen-routing');
function cancellationPlan(type,period){
 const descriptor=type&&typeof type==='object'?type:null;
 const source=descriptor?.source||INVOICE_SOURCE_MENUS[type];
 if(descriptor){if(!source||!/^ortak_fatura_(alis|satis)$/.test(descriptor.menu)||!['documents','dated','unsupported'].includes(descriptor.mode))throw Error('Geçersiz iptal/itiraz entegratörü.');}
 else if(!/^(gib_efatura|gib_ebelge|turmob)_(alis|satis)$/.test(source||''))return [];
 const parse=s=>{const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s||'');if(!m)throw Error('İptal/itiraz tarihi geçersiz.');const d=new Date(Date.UTC(+m[3],+m[2]-1,+m[1]));if(d.getUTCDate()!==+m[1]||d.getUTCMonth()!==+m[2]-1)throw Error('İptal/itiraz tarihi geçersiz.');return d;};
 const start=parse(period.start),end=parse(period.end);if(start>end)throw Error('İptal/itiraz tarih aralığı ters.');
 const format=d=>[d.getUTCDate(),d.getUTCMonth()+1,d.getUTCFullYear()].map((n,i)=>i<2?String(n).padStart(2,'0'):n).join('/');
 const jobs=[];for(let d=start;d<=end;){const last=new Date(Math.min(+end,Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)));jobs.push({source,mode:descriptor?.mode||(source.startsWith('gib_efatura_')?'documents':'dated'),period:{start:format(d),end:format(last)}});d=new Date(+last+86400000);}
 return jobs;
}
function cancellationPage({action,menu,source,period,mode,token}){
 const clean=v=>String(v??'').replace(/\s+/g,' ').trim();
 // NOT: Luca ekranındaki eski Array.from polyfill'i bozuk olabiliyor
 // ("Array.from(x).find is not a function"). Düz döngü kullanılır.
 const toArray=liste=>{const cikti=[];if(!liste)return cikti;for(let i=0;i<liste.length;i++)cikti.push(liste[i]);return cikti;};
 if(location.protocol!=='https:'||!/(^|\.)luca\.com\.tr$/.test(location.hostname)||window.menu_tur!==menu||!/^ortak_fatura_(alis|satis)$/.test(menu)||(/_(alis|satis)$/.test(source)&&!source.endsWith(menu.endsWith('_alis')?'_alis':'_satis')))throw Error('İptal/itiraz kaynak ekranı değişti.');
 const sessionKey=()=>{if(typeof window.session!=='function')throw Error('İptal/itiraz firma kimliği okunamadı.');const a=window.session('SIRKET_ID'),b=window.session('DONEM_ID');if(!a||!b)throw Error('İptal/itiraz firma/dönem kimliği eksik.');return JSON.stringify([a,b]);};
 const key=sessionKey(),existing=window.__masaustuCancellation;
 if(action==='state'||action==='stop'||action==='close'){
  if(!existing||existing.token!==token||existing.key!==key)throw Error('İptal/itiraz işlem kimliği değişti.');
  if(action==='stop'){if(window.Luca.board===existing.board)window.Luca.board=existing.original;if(window.Luca.message===existing.message)window.Luca.message=existing.originalMessage;window.$j(document).off('.masaustuCancellation');delete window.__masaustuCancellation;return true;}
  if(action==='close'){
   if(!existing.done||existing.errors.length)throw Error('İptal/itiraz tamamlanmadan panel kapatılmadı.');
   const board=document.querySelector('#luca-board');if(!board||!board.getClientRects().length)return true;
   const buttons=toArray(board.querySelectorAll('button,input')).filter(e=>e.getClientRects().length&&!e.disabled&&clean(e.innerText||e.value)==='Kapat');
   if(buttons.length!==1)throw Error('İptal/itiraz Kapat düğmesi doğrulanamadı.');buttons[0].click();return true;
  }
  return {done:existing.done,notStarted:existing.notStarted===true,error:existing.errors.join(' · ')};
 }
 if(!['start','inspect'].includes(action)||existing)throw Error('İptal/itiraz işlemi zaten açık veya geçersiz.');
 if(typeof window.Luca?.board!=='function'||typeof window.$j!=='function')throw Error('İptal/itiraz sonuç izleyicisi hazır değil.');
 let rows=[];
 if(mode==='documents'){
  if(!/^gib_efatura_(alis|satis)$/.test(source)||typeof window.gibdenIptalItirazSorgula!=='function')throw Error('GİB e-Fatura iptal/itiraz yolu bulunamadı.');
  const scope=window.__masaustuCommonScope;
  if(!scope?.completed||scope.menu!==menu||scope.sourceMenu!==source||scope.start!==period.start||scope.end!==period.end)throw Error('İptal/itiraz fatura listesi doğrulanmadı.');
  rows=toArray(document.querySelectorAll('.tab-1 .data-table tr[fatura]'));
  if(scope.count===0)return {empty:true};
  if(rows.length!==scope.count)throw Error('İptal/itiraz satır sayısı uyuşmuyor.');
  const iso=s=>{const m=/^(\d{2})[/.](\d{2})[/.](\d{4})$/.exec(clean(s));return m?m[3]+m[2]+m[1]:null;};
  const ids=new Set();
  for(const row of rows){const f=JSON.parse(row.getAttribute('fatura')),date=iso(f.belge_tarihi),id=clean(f.ettn);if(f.entegrasyon_tur!==source||!id||ids.has(id)||!date||date<iso(period.start)||date>iso(period.end)||!row.querySelector('input.sec'))throw Error('İptal/itiraz belgesi kaynak/tarih/ETTN doğrulamasını geçmedi.');ids.add(id);}
 }else if(mode!=='dated'||!Object.prototype.hasOwnProperty.call(window.ortakIptalItirazTurleri||{},source)||!window.ortakIptalItirazTurleri[source]||typeof window.ortakGetirAc!=='function'||typeof window.ortakGetir!=='function'||!Array.isArray(window.seciliEntegrasyonlar))throw Error('Tarihli iptal/itiraz entegrasyonu doğrulanamadı.');
 if(action==='inspect')return {identities:rows.map(r=>JSON.parse(r.getAttribute('fatura')).ettn)};
 const state={token,key,done:false,invoking:true,notStarted:false,errors:[],original:window.Luca.board,originalMessage:window.Luca.message};
 state.board=function(message,kind){const text=clean(message);if(kind==='error')state.errors.push(text);if(/^(?:Seçili entegrasyonların iptal\/itiraz sorgulanması tamamlandı\.|İptal\/itiraz sorgulaması tamamlandı\.)$/.test(text))state.done=true;return state.original.apply(this,arguments);};
 window.__masaustuCancellation=state;window.Luca.board=state.board;
 if(typeof state.originalMessage==='function'){state.message=function(message,kind){if(kind==='error'||kind==='warning'){const text=clean(message);state.errors.push(text);if(state.invoking&&/^Aşağıdaki entegrasyonlar için eksik bilgi olduğundan sorgulama yapılmadı:/.test(text))state.notStarted=true;}return state.originalMessage.apply(this,arguments);};window.Luca.message=state.message;}
 window.$j(document).on('ajaxError.masaustuCancellation',()=>{state.errors.push('İptal/itiraz sırasında servis yanıtı alınamadı.');});
 try{
  if(mode==='documents'){
    const boxes=toArray(document.querySelectorAll('input.sec')),before=boxes.map(e=>e.checked),wanted=new Set(rows.map(r=>r.querySelector('input.sec')));
   try{for(const box of boxes)box.checked=wanted.has(box);window.gibdenIptalItirazSorgula([source]);}finally{boxes.forEach((box,i)=>{box.checked=before[i];});}
  }else{
   const selected=window.seciliEntegrasyonlar,oldMode=window.ortakIptalItiraz;
   try{window.seciliEntegrasyonlar=[source];window.ortakGetirAc(true);const a=document.getElementById('ortakGetirBaslangic'),b=document.getElementById('ortakGetirBitis');if(!a||!b)throw Error('İptal/itiraz tarih alanları yok.');a.value=period.start;b.value=period.end;window.ortakGetir();}finally{window.seciliEntegrasyonlar=selected;window.ortakIptalItiraz=oldMode;}
  }
 }catch(e){state.errors.push(e.message);throw e;}finally{state.invoking=false;}
 return {started:true,count:rows.length};
}
async function runCancellation(adapter,type,period,guard=()=>{}){
 const plan=cancellationPlan(type,period);if(!plan.length||adapter.dryRun)return {skipped:true};
 if(plan.some(j=>j.mode==='unsupported'))throw Error('Luca bu entegratör için iptal/itiraz sorgulama yolu sunmuyor.');
 const route=typeof type==='object'?{menu:type.menu,type:type.menu.endsWith('_alis')?'ortakAlis':'ortakSatis'}:accountingInvoiceScreen(type),result={complete:false,steps:[]};
 const initial=await adapter.sessionState();
 if(!initial.companyId||!initial.period)throw Error('İptal/itiraz öncesi firma kimliği doğrulanamadı.');
 const identity=async()=>{guard();const current=await adapter.sessionState();if(current.companyId!==initial.companyId||current.period!==initial.period){const e=Error('İptal/itiraz sırasında firma veya dönem değişti.');e.code='COMPANY_PERIOD_CHANGED';throw e;}};
 if(!await adapter.openInvoiceScreen(route.type))throw Error('İptal/itiraz ortak fatura ekranı açılamadı.');
 for(const job of plan){
  const seen=new Set();
  for(let pageNumber=1;pageNumber<=10000;pageNumber++){
   await identity();
   let count=0;
   if(job.mode==='documents'){
    const scope=action=>adapter.executeCurrentInvoiceJavaScript('('+commonInvoiceScope.toString()+')('+JSON.stringify({action,menu:route.menu,sourceMenu:job.source,period:job.period,pageNumber})+')',true,5000);
    if(!(await scope('filter'))?.supported)throw Error('İptal/itiraz kaynak filtresi bulunamadı.');
    const end=Date.now()+30000;let ready=false;
    while(Date.now()<end){await identity();const state=await scope('verify');if(state?.ready){ready=true;count=state.empty?0:state.count;break;}await adapter.delay(250);}
    if(!ready)throw Error('İptal/itiraz belge listesi hazır olmadı.');
    if(!count)break;
   }
   const token=require('node:crypto').randomUUID();
   const call=action=>adapter.executeCurrentInvoiceJavaScript('('+cancellationPage.toString()+')('+JSON.stringify({action,menu:route.menu,...job,token})+')',true,5000);
   let finished=false;
   const snapshot=await call('inspect');
   for(const id of snapshot.identities||[]){if(seen.has(id))throw Error('İptal/itiraz sayfaları tekrarlandı; aynı belge yeniden sorgulanmadı.');seen.add(id);}
   try{
    await identity();adapter.log(`${typeof type==='object'?type.label||type.source:type}: ${job.period.start}–${job.period.end} iptal/itiraz (${job.mode==='documents'?'seçili GİB e-Fatura belgeleri, sayfa '+pageNumber:'yalnız '+job.source}).`);
    await call('start');const end=Date.now()+600000;
    while(Date.now()<end){await identity();const state=await call('state');if(state.notStarted&&state.error){finished=true;throw Error(state.error);}if(state.done){finished=true;if(state.error)throw Error(state.error);break;}if(state.error){const e=Error(state.error);e.queryMayBeRunning=true;throw e;}await adapter.delay(500);}
    if(!finished){const e=Error('İptal/itiraz tamamlanma yanıtı alınamadı; yeniden başlatılmadı.');e.queryMayBeRunning=true;throw e;}
    await call('close');
    result.steps.push({source:job.source,period:job.period,page:pageNumber,count,complete:true});
   }catch(error){if(!finished)error.queryMayBeRunning=true;throw error;}finally{await call('stop').catch(()=>{});}
   if(job.mode==='dated'||count<500)break;
   if(pageNumber===10000)throw Error('İptal/itiraz sayfa sınırına ulaşıldı.');
  }
 }
 await identity();result.complete=true;return result;
}
async function assertNoOpenLucaTracking(browser){
 if(!browser)return;
 const bounded=async work=>{let timer;try{return await Promise.race([work(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Luca işlem paneli doğrulanamadı.')),3000);})]);}finally{clearTimeout(timer);}};
 const pages=await bounded(()=>browser.pages());
 for(const page of pages){
  if(!/luca\.com\.tr|turmob/i.test(page.url()||''))continue;
  for(const frame of page.frames()){
   const visible=await bounded(()=>frame.evaluate(()=>{const panel=document.querySelector('#luca-board');return !!(panel&&panel.getClientRects().length&&getComputedStyle(panel).visibility!=='hidden');}));
   if(visible)throw Error('Luca işlem paneli açık; önceki işlemin tamamlandığını doğrulamadan iptal/itiraz sorgusu başlatılmadı.');
  }
 }
}
module.exports={cancellationPlan,cancellationPage,runCancellation,assertNoOpenLucaTracking};
