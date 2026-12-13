const byId=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const form=byId<HTMLFormElement>('adobe-form'),operation=byId<HTMLSelectElement>('operation'),files=byId<HTMLInputElement>('files'),consent=byId<HTMLInputElement>('consent'),submit=byId<HTMLButtonElement>('submit'),status=byId('adobe-status'),result=byId('result');
const errorText=(error:unknown)=>error instanceof Error?error.message:'ADOBE_REQUEST_FAILED';
let csrf='',ready=false;
const max=8*1024*1024;
async function check(){
  try{
    const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
    if(!session.authenticated||session.member)throw new Error('Hesap sahibi olarak Hafize’de oturum açın.');
    csrf=session.csrf||'';
    const response=await fetch('/api/adobe/status',{cache:'no-store'}),data=await response.json();
    if(!response.ok||!data.authenticated)throw new Error(data.error||'Adobe bağlantısı doğrulanamadı.');
    ready=true;submit.disabled=false;status.textContent='Adobe kimlik doğrulaması başarılı.';
  }catch(error){status.textContent='Bağlantı hazır değil: '+errorText(error);}
}
operation.addEventListener('change',()=>{files.value='';consent.checked=false;files.multiple=operation.value==='combine';files.accept=operation.value==='create'?'.docx,.xlsx,.pptx,.jpg,.jpeg,.png,.txt':'.pdf';});
function read(file:File):Promise<{name:string;data:string}>{return new Promise((resolve,reject)=>{const r=new FileReader();r.onerror=reject;r.onload=()=>resolve({name:file.name,data:String(r.result).split(',')[1]!});r.readAsDataURL(file);});}
form.addEventListener('submit',async event=>{
  event.preventDefault();if(!ready||!consent.checked)return;
  const selected=Array.from(files.files||[]);
  if(!selected.length||selected.reduce((sum,file)=>sum+file.size,0)>max||(operation.value==='combine'&&(selected.length<2||selected.length>5))||(operation.value!=='combine'&&selected.length!==1)){result.textContent='Dosya sayısı veya toplam boyut sınırı aşıldı.';return;}
  const action=operation.value;operation.disabled=true;files.disabled=true;consent.disabled=true;submit.disabled=true;result.textContent='Adobe işlemi yürütülüyor…';
  try{
    const response=await fetch('/api/adobe/pdf',{method:'POST',headers:{'content-type':'application/json','x-hafize-csrf':csrf},body:JSON.stringify({operation:action,files:await Promise.all(selected.map(read)),consent:true})});
    if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||'ADOBE_REQUEST_FAILED');}
    const blob=await response.blob();const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='hafize-adobe.'+(['docx','xlsx','pptx'].includes(action)?action:'pdf');link.textContent='Hazır dosyayı indir';result.replaceChildren(link);setTimeout(()=>URL.revokeObjectURL(url),300000);link.click();
  }catch(error){result.textContent='İşlem tamamlanamadı: '+errorText(error);}
  finally{submit.disabled=false;operation.disabled=false;files.disabled=false;consent.disabled=false;consent.checked=false;}
});
void check();
