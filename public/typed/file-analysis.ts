import {parseCsv,groupValues,inspectPatch,numericColumns} from '../../lib/file-analysis.ts';
import {buildXlsx,XLSX_MIME,type XlsxCell} from './xlsx-write.ts';
const byId = <T extends HTMLElement>(id:string) => document.getElementById(id) as T;
const select = (id:string) => byId<HTMLSelectElement>(id);
const source=byId<HTMLTextAreaElement>('source'), output=byId('output'), status=byId('status');
let rows:string[][]=[], draft='', revision=0;
let excelRows:XlsxCell[][]=[];
// The download buttons only work once a table is on screen, so they stay off until then.
function syncDownloads(){const ready=Boolean(output.querySelector('table'));byId<HTMLButtonElement>('download').disabled=!ready;byId<HTMLButtonElement>('download-xlsx').disabled=!ready||!excelRows.length;}
function reset() {
  revision++; rows=[]; draft=''; excelRows=[]; output.replaceChildren(); status.textContent='';
  byId('chat').hidden=true; byId('grouping').hidden=true;
  byId('csv-controls').hidden=select('kind').value!=='csv';
  syncDownloads();
}
function table(headers:string[],data:string[][],footer?:string[]) {
  const t=document.createElement('table'), head=t.createTHead().insertRow(), body=t.createTBody();
  for(const title of headers){ const th=document.createElement('th'); th.textContent=title; head.append(th); }
  for(const r of data){const tr=body.insertRow();for(const v of r)tr.insertCell().textContent=v;}
  if(footer){const tr=t.createTFoot().insertRow();for(const v of footer){const th=document.createElement('th');th.scope='row';th.textContent=v;tr.append(th);}}
  output.replaceChildren(t);
}
function run(fn:()=>void) {try{fn();}catch(e){status.textContent=e instanceof Error?e.message:'Dosya okunamadı.';syncDownloads();}}
for(const id of ['source','kind','delimiter','decimal']) byId(id).addEventListener('input',reset);
byId('upload').addEventListener('change',async e=>{
  reset(); const token=revision,file=(e.target as HTMLInputElement).files?.[0]; if(!file)return;
  if(file.size>2_000_000){status.textContent='En fazla 2 MB dosya seç.';return;}
  try {const text=await file.text(); if(token!==revision)return;source.value=text;
    if(/\.(diff|patch)$/i.test(file.name))select('kind').value='diff';
    if(/\.(csv|tsv)$/i.test(file.name))select('kind').value='csv';
    if(/\.tsv$/i.test(file.name))select('delimiter').value='tab';
    reset();
  }catch{if(token===revision)status.textContent='Dosya okunamadı.';}
});
byId('analyze').onclick=()=>run(()=>{
  reset();if(source.value.length>2_000_000)throw Error('Metin 2 MB sınırını aşıyor.');
  if(select('kind').value==='diff'){
    const files=inspectPatch(source.value);
    const data=files.slice(0,200).map(f=>[f.path,String(f.added),String(f.removed),f.notes.join('\n')]);
    table(['Dosya','Eklenen','Silinen','TODO / FIXME'],data);
    excelRows=[['Dosya','Eklenen','Silinen','TODO / FIXME'],...files.slice(0,200).map(f=>[f.path,f.added,f.removed,f.notes.join('\n')])];
    status.textContent=files.length+' dosya bölümü · '+data.length+' gösteriliyor.';
    draft='Bu yama özetine göre hangi dosyalar için hangi testleri önerirsin?\n'+JSON.stringify(data);
    byId('chat').hidden=false;syncDownloads();return;
  }
  const sep=select('delimiter').value;
  rows=parseCsv(source.value,sep==='tab'?'\t':sep); const headers=rows[0]!;
  for(const id of ['key','metric']) select(id).replaceChildren(...headers.map((v,i)=>new Option(v||'Sütun '+(i+1),String(i))));
  // Measure the first column that holds numbers, and group by the first one that does not.
  const numeric=numericColumns(rows,select('decimal').value===',');
  const metric=numeric[0]??Math.min(1,headers.length-1),key=headers.findIndex((_,i)=>!numeric.includes(i));
  select('metric').selectedIndex=metric;select('key').selectedIndex=key>=0&&key!==metric?key:0;byId('grouping').hidden=false;
  const preview=rows.slice(1,21);table(headers,preview);
  excelRows=[headers,...preview];
  status.textContent=(rows.length-1)+' satır · '+headers.length+' sütun · '+preview.length+' satır önizleniyor.';
  syncDownloads();
});
function calculate(){
  byId('chat').hidden=true;draft='';excelRows=[];output.replaceChildren();
  const result=groupValues(rows,Number(select('key').value),Number(select('metric').value),select('decimal').value===',');
  const fmt=(v:number)=>v.toLocaleString('tr-TR',{maximumSignificantDigits:12});
  const data=result.groups.slice(0,200).map(([k,v])=>[k||'(boş)',String(v.count),fmt(v.total),fmt(v.total/v.count)]);
  // A grand total row over every group, not only the ones shown.
  const count=result.groups.reduce((n,[,v])=>n+v.count,0),total=result.groups.reduce((n,[,v])=>n+v.total,0);
  const footer=count?['Genel toplam',String(count),fmt(total),fmt(total/count)]:undefined;
  table(['Grup','Sayısal kayıt','Toplam','Ortalama'],data,footer);
  excelRows=[['Grup','Sayısal kayıt','Toplam','Ortalama'],...result.groups.slice(0,200).map(([k,v]):XlsxCell[]=>[k||'(boş)',v.count,v.total,{ratio:true,cached:v.total/v.count}])];
  if(count)excelRows.push(['Genel toplam',count,total,{ratio:true,cached:total/count}]);
  status.textContent=result.groups.length+' grup · '+data.length+' gösteriliyor · '+result.skipped+' boş veya sayısal olmayan kayıt atlandı.';
  draft='Bu CSV özetini yorumla. Gruplama: '+select('key').selectedOptions[0]?.text+', ölçü: '+select('metric').selectedOptions[0]?.text+'. '+status.textContent+'\n[Grup, kayıt, toplam, ortalama]\n'+JSON.stringify(data);
  byId('chat').hidden=data.length===0;
  syncDownloads();
}
byId('calc').onclick=()=>run(calculate);
syncDownloads();
for(const id of ['key','metric'])select(id).onchange=()=>run(calculate);
byId('chat').onclick=()=>run(()=>{
  if(draft.length>16000)throw Error('Sohbet özeti çok uzun. Daha dar bir veri kümesi seç.');
  sessionStorage.setItem('hafize.analysis.draft',draft);location.assign('/#dosya-analizi');
});

byId('download').onclick=()=>run(()=>{
  const table=output.querySelector('table');
  if(!table)throw Error('Önce bir dosya incele.');
  const records=Array.from(table.rows,row=>Array.from(row.cells,cell=>cell.textContent??''));
  const blob=new Blob([JSON.stringify({summary:status.textContent,columns:records[0],rows:records.slice(1)},null,2)],{type:'application/json'});
  const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='hafize-analiz.json';link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
});

byId('download-xlsx').onclick=()=>run(()=>{
  if(!excelRows.length)throw Error('Önce bir dosya incele.');
  const bytes=buildXlsx([{name:'Analiz',rows:excelRows},{name:'Bilgi',rows:[['Özet',status.textContent??''],['Kapsam','Yalnız ekranda gösterilen tablo. CSV önizlemesi özgün metin hücrelerini korur.']]}]);
  const blob=new Blob([bytes],{type:XLSX_MIME});const url=URL.createObjectURL(blob);
  const link=document.createElement('a');link.href=url;link.download='hafize-analiz.xlsx';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
