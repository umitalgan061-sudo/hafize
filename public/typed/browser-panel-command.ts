// Local, synchronous commands. Only the standalone user request may drive
// an existing browser tab; no model output or webpage text is interpreted.
export type BrowserPanelCommand =
  | {kind:'exercise'|'take'|'give'|'stopExercise'|'list'|'back'|'forward'|'reload'|'compare'|'single'|'closeTab'|'closePanel'}
  | {kind:'switch';index:number};
const ORDINALS:Readonly<Record<string,number>>=Object.freeze({birinci:1,ikinci:2,ucuncu:3,dorduncu:4,besinci:5,altinci:6,yedinci:7,sekizinci:8});
export function parseBrowserPanelCommand(raw:unknown):BrowserPanelCommand|null{
  if(typeof raw!=='string'||raw.length>180||/[\r\n"“”\x60<>]/u.test(raw))return null;
  const s=raw.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i').trim().replace(/[?!]+$/,'').trim();
  const t=s.replace(/^lutfen\s+/,'').replace(/\s+lutfen$/,'').replace(/\s+/g,' ');
  if(!raw.includes('?')){
    if(t==='tarayici devir testini baslat')return {kind:'exercise'};
    if(t==='kontrolu devral'||t==='ben devam edecegim')return {kind:'take'};
    if(t==='geri verdim, kaldigin yerden devam et')return {kind:'give'};
    if(t==='tarayici testini durdur')return {kind:'stopExercise'};
  }
  const index=/^(?:(\d{1,2})\.?|(\w+)) sekmeye (?:gec|gecer misin|gecebilir misin)$/.exec(t);
  if(index){
    const n=index[1]?Number(index[1]):ORDINALS[index[2]!];
    if(Number.isSafeInteger(n)&&n!>=1&&n!<=8)return {kind:'switch',index:n!-1};
    return null;
  }
  if(/^(?:(?:acik |butun |tum )?sekmeleri|acik olan (?:butun |tum )?sekmeleri) (?:listele|goster)$/.test(t))return {kind:'list'};
  if(/^(?:(?:aktif |acik |bu )?sekmeyi|bu sayfayi) (?:yenile|yeniden yukle)$/.test(t))return {kind:'reload'};
  if(/^(?:tarayicida|sekmeyi|sayfada) geri git$/.test(t))return {kind:'back'};
  if(/^(?:tarayicida|sekmeyi|sayfada) ileri git$/.test(t))return {kind:'forward'};
  if(/^(?:butun |tum |acik )?sekmeleri yan yana (?:goster|ac)$/.test(t))return {kind:'compare'};
  if(/^(?:tek sekme gorunumune gec|yan yana gorunumu kapat)$/.test(t))return {kind:'single'};
  if(/^(?:aktif |acik |bu )?sekmeyi kapat$/.test(t))return {kind:'closeTab'};
  if(/^(?:hafize )?tarayiciyi kapat$/.test(t))return {kind:'closePanel'};
  return null;
}
/** A task for the shared live tab, in the user's own words. Only an explicit
 * "canlı sekmede …" request starts one; the model then picks each step. */
export function parseLiveTabTask(raw:unknown):string|null{
  if(typeof raw!=='string'||raw.length>400||/[\r\n`<>]|https?:\/\//iu.test(raw))return null;
  const goal=raw.replace(/\s+/g,' ').trim();
  const t=goal.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i');
  const m=/^(?:hafize[,:]?\s+)?(?:lutfen\s+)?canli sekmede[,:]?\s+(.+)$/.exec(t);
  if(!m||m[1]!.replace(/[^\p{L}\p{N}]/gu,'').length<3)return null;
  return goal;
}
