export function reviewModel(){
  const gates=Object.freeze(["Olay zinciri ve güvenlik incelemesi","Yazılı kurum onayı","Kaynak, SBOM ve imza incelemesi","Onaylı test ortamı","Güvenlik ve işlev testleri","Dağıtım ve geri alma planı","Kesin paket için yayın onayı"]);
  const scenarios=Object.freeze(["normal","low-confidence","ambiguous","window-changed","mouse-moved","paused","expired"]);
  const disabled=Object.freeze(["Ekran yakalama","Global fare dinleme","Fiziksel imleç hareketi","Model bağlantısı","Ağ erişimi","Otomatik başlatma","Kurulum"]);
  function initial(){return {checked:gates.map(()=>false),consent:false,phase:"idle",scenario:"normal",epoch:0,result:null};}
  function transition(s,a){
    if(!a||typeof a.type!=="string")return s;
    switch(a.type){
      case "gate":{
        if(!Number.isInteger(a.index)||a.index<0||a.index>=gates.length||typeof a.checked!=="boolean")return s;
        return {...s,checked:s.checked.map((v,i)=>i===a.index?a.checked:v)};
      }
      case "consent":
        if(typeof a.checked!=="boolean")return s;
        return a.checked?{...s,consent:true}:{...s,consent:false,phase:"idle",epoch:s.epoch+1,result:null};
      case "scenario":
        if(!scenarios.includes(a.value)||s.phase==="running")return s;
        return {...s,scenario:a.value,phase:"idle",result:null,epoch:s.epoch+1};
      case "start":
        if(!s.consent||s.phase==="running")return s;
        return {...s,phase:"running",epoch:s.epoch+1,result:null};
      case "finish":
        if(s.phase!=="running"||a.epoch!==s.epoch||!s.consent)return s;
        return {...s,phase:"finished",result:s.scenario==="normal"?"simulated-success":"simulated-cancel"};
      case "stop":
        return {...s,phase:"idle",epoch:s.epoch+1,result:null};
      case "reset":return {...initial(),epoch:s.epoch+1};
      default:return s;
    }
  }
  function view(s){
    return {release:"HOLD",approved:false,realCapabilities:false,checked:s.checked.filter(Boolean).length,total:gates.length,canStart:s.consent&&s.phase!=="running",canStop:s.phase==="running",result:s.result,disabled:[...disabled]};
  }
  return {gates,scenarios,initial,transition,view};
}
