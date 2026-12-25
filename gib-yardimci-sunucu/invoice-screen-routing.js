const INVOICE_SOURCE_MENUS={eFaturaAlis:'gib_efatura_alis',eFaturaSatis:'gib_efatura_satis',eArsivAlis:'gib_ebelge_alis',eArsivSatis:'gib_ebelge_satis',eSmmAlis:'gib_esmm_alis',eSmmSatis:'gib_esmm_satis',turmobAlis:'turmob_alis',turmobSatis:'turmob_satis'};
const COMMON_INVOICE_MENUS={ortakAlis:'ortak_fatura_alis',ortakSatis:'ortak_fatura_satis'};
function accountingInvoiceScreen(type){const sourceMenu=INVOICE_SOURCE_MENUS[type];return sourceMenu?{type:/Satis$/.test(type)?'ortakSatis':'ortakAlis',menu:/Satis$/.test(type)?COMMON_INVOICE_MENUS.ortakSatis:COMMON_INVOICE_MENUS.ortakAlis,sourceMenu}:null;}
function commonInvoiceScope({action,menu,sourceMenu,period,pageNumber=1}){
 if(!Number.isInteger(pageNumber)||pageNumber<1)throw Error('Geçersiz fatura sayfası.');
 const clean=v=>String(v??'').replace(/\s+/g,' ').trim();
 // NOT: Luca ekranındaki eski Array.from polyfill'i bozuk olabiliyor
 // ("Array.from(x).find is not a function"). Sayfa içinde Array.from ve
 // dizi metodları yerine düz döngüler kullanılır.
 const toArray=liste=>{const cikti=[];if(!liste)return cikti;for(let i=0;i<liste.length;i++)cikti.push(liste[i]);return cikti;};
 if(location.protocol!=='https:'||!/(^|\.)luca\.com\.tr$/.test(location.hostname)||window.menu_tur!==menu||!/^ortak_fatura_(alis|satis)$/.test(menu)||new URL(location.href).searchParams.get('tur')!==menu)throw Error('Ortak fatura ekranı doğrulanamadı.');
 const filter=document.querySelector('#ortak-entegrasyon-filtre');
 if(!filter)return {supported:false};
 let kaynakVar=false;for(let i=0;i<filter.options.length;i++){if(filter.options[i]&&filter.options[i].value===sourceMenu){kaynakVar=true;break;}}
 if(!kaynakVar)return {supported:false};
 const fields={};for(const name of ['baslangic','bitis','sayfaNo','muhasebelesmis','belgeTuru','vkn','belgeNo','unvan']){const es=toArray(document.querySelectorAll('#arama-window-div [name="'+name+'"]'));if(es.length!==1)throw Error('Ortak fatura filtre alanı tekil değil: '+name);fields[name]=es[0];}
 if(action==='filter'){
  if(typeof window.ara!=='function')throw Error('Ortak fatura listeleme işlevi bulunamadı.');
  const jq=window.$j||window.jQuery;
  if(typeof jq!=='function')throw Error('Ortak fatura listeleme bileşeni hazır değil.');
  const state=window.__masaustuCommonScope={menu,sourceMenu,pageNumber,start:period.start,end:period.end,completed:false,count:null,request:null,error:null};
  const matches=settings=>{try{const data=JSON.parse(settings.data||'{}');return /(?:^|\/)gib530\/fatura_list[.]jq(?:[?]|$)/.test(settings.url||'')&&data.tur===menu&&data.entegrasyonTur===sourceMenu&&data.baslangic===period.start&&data.bitis===period.end&&Number(data.sayfaNo||1)===Number(fields.sayfaNo.value||1);}catch{return false;}};
  jq(document).off('.masaustuCommonScope')
   .on('ajaxSend.masaustuCommonScope',(_event,xhr,settings)=>{if(matches(settings)){state.request=xhr;state.completed=false;state.error=null;}})
   .on('ajaxComplete.masaustuCommonScope',(_event,xhr,settings)=>{
    if(window.__masaustuCommonScope!==state||state.request!==xhr||!matches(settings))return;
    if(xhr.status<200||xhr.status>=300||!Array.isArray(xhr.responseJSON)){state.error='Ortak fatura liste yanıtı doğrulanamadı.';return;}
    state.count=xhr.responseJSON.length;state.completed=true;
   });
  filter.value=sourceMenu;
  fields.baslangic.value=period.start;fields.bitis.value=period.end;
  fields.sayfaNo.value=String(pageNumber);fields.muhasebelesmis.value='-1';
  for(const name of ['belgeTuru','vkn','belgeNo','unvan'])fields[name].value='';
  window.ara();
  return {supported:true};
 }
 if(Number(fields.sayfaNo.value)!==pageNumber||filter.value!==sourceMenu||clean(fields.baslangic.value)!==period.start||clean(fields.bitis.value)!==period.end||fields.muhasebelesmis.value!=='-1'||['belgeTuru','vkn','belgeNo','unvan'].some(n=>clean(fields[n].value)))throw Error('Ortak fatura kaynak veya dönem filtresi değişti.');
 const state=window.__masaustuCommonScope;
 if(state?.error)throw Error(state.error);
 if(!state||state.pageNumber!==pageNumber||state.menu!==menu||state.sourceMenu!==sourceMenu||state.start!==period.start||state.end!==period.end)return {supported:true,ready:false,reason:'kaynak/dönem sorgu kanıtı bulunamadı'};
 if(!state.completed)return {supported:true,ready:false,reason:'kaynak sorgusunun yanıtı bekleniyor'};
 if(state.count===0)return {supported:true,ready:true,empty:true};
 const rows=toArray(document.querySelectorAll('.tab-1 .data-table tr[fatura]'));
 for(const row of rows){let f;try{f=JSON.parse(row.getAttribute('fatura'));}catch{throw Error('Ortak fatura satırı okunamadı.');}if(f.entegrasyon_tur!==sourceMenu) return {supported:true,ready:false};}
 return {supported:true,count:state.count,ready:rows.length===state.count,reason:rows.length===state.count?'':'yanıt satırları ekrana henüz yansımadı ('+rows.length+'/'+state.count+')'};
}
module.exports={INVOICE_SOURCE_MENUS,COMMON_INVOICE_MENUS,accountingInvoiceScreen,commonInvoiceScope};
