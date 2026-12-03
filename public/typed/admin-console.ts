const el=id=>document.getElementById(id);
let view='users', offset=0, user='', selected='', sequence=0;
let pages=[],nextOffset=null;
const date=n=>new Date(n).toLocaleString('tr-TR');
function change(next,sub='',email=''){view=next;user=sub;selected=email;offset=0;pages=[];el('query').value='';load();}
async function overview(ticket){
  try{
    const response=await fetch('/api/admin/directory?view=summary',{cache:'no-store'});
    if(!response.ok)throw Error('summary unavailable');
    const data=await response.json();if(ticket!==sequence)return;
    for(const key of ['users','active24h','active7d','events24h','events30d']){
      el('metric-'+key).textContent=Number.isFinite(data[key])?Number(data[key]).toLocaleString('tr-TR'):'—';
    }
    el('storage').textContent=data.storage==='redis'?'Depolama: kalıcı Redis · Son 30 gün, en fazla 50.000 etkinlik.':'Depolama: yerel SQLite · Sunucu yeniden başlatıldığında kayıtlar kaybolabilir.';
  }catch{if(ticket===sequence){for(const key of ['users','active24h','active7d','events24h','events30d'])el('metric-'+key).textContent='—';el('storage').textContent='Özet istatistikler alınamadı.';}}
}
async function signout(){
  const button=el('signout');button.disabled=true;
  try{
    const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
    if(!session.admin||!session.csrf)throw Error('session');
    const response=await fetch('/api/auth/logout',{method:'POST',headers:{'X-Hafize-CSRF':session.csrf,'Content-Type':'application/json'},body:'{}'});
    if(!response.ok)throw Error('logout');
    location.replace('/admin.html');
  }catch{el('status').textContent='Çıkış tamamlanamadı. Yeniden dene.';button.disabled=false;}
}
async function load(){
  const ticket=++sequence;
  const params=new URLSearchParams({view,offset:String(offset),q:el('query').value,user});
  try{
    const response=await fetch('/api/admin/directory?'+params,{cache:'no-store'});
    if(ticket!==sequence)return;
    if(!response.ok){
      el('panel').hidden=true;
      el('login').hidden=response.status!==401;
      if(response.status===401){
        const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
        if(ticket!==sequence)return;
        el('login').hidden=!session.googleEnabled;
        el('status').textContent=session.googleEnabled?'Yönetici Gmail hesabınla giriş yap.':'Google girişi sunucuda henüz yapılandırılmadı.';
      }else el('status').textContent=response.status===403?'Bu hesabın yönetim yetkisi yok.':'Kayıtlara ulaşılamadı.';
      return;
    }
    const data=await response.json();if(ticket!==sequence)return;
    el('login').hidden=true;el('panel').hidden=false;void overview(ticket);
    const users=view==='users';
    el('users').setAttribute('aria-pressed',String(users));el('events').setAttribute('aria-pressed',String(!users));
    el('title').textContent=users?'Kullanıcılar':selected||'Etkinlik günlüğü';
    el('status').textContent=users?'Konum alanı kullanıcının paylaştığı şehri veya yaklaşık koordinatı gösterir.':'Son 30 gün içindeki en son 50.000 etkinlik.';
    el('head').replaceChildren();const tr=el('head').insertRow();
    for(const h of users?['Gmail','Paylaşılan konum','İlk giriş','Son etkinlik','Detay']:['Gmail','Zaman','Olay','HTTP','Süre']){
      const th=document.createElement('th');th.textContent=h;tr.append(th);
    }
    el('rows').replaceChildren();
    for(const r of data.rows){const row=el('rows').insertRow();
      for(const v of users?[r.email,r.city||'Paylaşılmadı',date(r.created),date(r.seen)]:[r.email,date(r.time),r.event,r.status,r.ms+' ms'])row.insertCell().textContent=String(v);
      if(users){const button=document.createElement('button');button.textContent='Etkinlik';button.onclick=()=>change('events',r.sub,r.email);row.insertCell().append(button);}
    }
    nextOffset=Object.hasOwn(data,'nextOffset')?data.nextOffset:(offset+50<data.total?offset+50:null);
    el('page').textContent=data.storage==='redis'?('Sayfa '+(pages.length+1)+' · '+data.rows.length+' sonuç · '+data.total+' toplam kayıt'):data.total?(offset+1)+'–'+(offset+data.rows.length)+' / '+data.total:'Kayıt bulunamadı';
    el('prev').disabled=offset===0;el('next').disabled=nextOffset===null;
  }catch{if(ticket===sequence){el('panel').hidden=true;el('status').textContent='Kayıtlar yüklenemedi. Sayfayı yenileyerek tekrar deneyebilirsin.';}}
}
el('signout').onclick=signout;
el('users').onclick=()=>change('users');el('events').onclick=()=>change('events');
el('filters').onsubmit=e=>{e.preventDefault();pages=[];offset=0;load();};el('refresh').onclick=load;
el('prev').onclick=()=>{offset=pages.pop()??0;load();};el('next').onclick=()=>{if(nextOffset===null)return;pages.push(offset);offset=nextOffset;load();};
load();
