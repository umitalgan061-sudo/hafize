import {readFile} from 'node:fs/promises';
import {practiceEngine} from '../public/practice/practice-engine.mjs';
import {studyBridge} from '../public/practice/study-bridge.mjs';
async function verifyUi({source,html,practiceEngine,studyBridge}){
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
 let n=0;const check=(v,msg)=>{if(!v)throw Error(msg);n++};
 let focused="",requests=[],pages={};
 class Element{
  constructor(id=""){this.id=id;this.value="";this.textContent="";this.children=[];this.listeners={};this.attributes={};this.hidden=false;this.disabled=false;this.checked=false;}
  addEventListener(name,fn){(this.listeners[name]??=[]).push(fn)}
  async fire(name){for(const fn of this.listeners[name]??[])await fn({target:this,preventDefault(){}})}
  click(){if(!this.disabled&&!this.hidden)return this.fire("click")}
  append(...nodes){this.children.push(...nodes)}
  add(node){this.append(node)}
  replaceChildren(...nodes){this.children=[...nodes]}
  setAttribute(k,v){this.attributes[k]=v}
  removeAttribute(k){delete this.attributes[k]}
  focus(){focused=this.id}
  reset(){for(const id of ["question","options","key","explanation"])pages[id].value=""}
 }
 for(const id of ids)pages[id]=new Element(id);
 Object.assign(pages["gen-topic"],{value:"geometry"});Object.assign(pages["gen-level"],{value:"basic"});Object.assign(pages["gen-count"],{value:"3"});
 Object.assign(pages["study-level"],{value:"basic"});Object.assign(pages["study-mode"],{value:"practice"});Object.assign(pages["study-count"],{value:"5"});
 const document={getElementById:id=>pages[id],createElement:()=>new Element()};
 const window=new Element("window");
 const Option=function(text,value){this.textContent=text;this.value=value};
 class AbortController{constructor(){this.signal={aborted:false}}abort(){this.signal.aborted=true}}
 const createStudyGeneration=()=>({generate:(cfg,options)=>new Promise((resolve,reject)=>requests.push({cfg,options,resolve,reject}))});
 const body=source.replace(/^import[^\n]*\n/gm,"");
 Function("practiceEngine","studyBridge","createStudyGeneration","document","window","Option","AbortController","setTimeout","clearTimeout",body)(practiceEngine,studyBridge,createStudyGeneration,document,window,Option,AbortController,()=>1,()=>{});
 const el=id=>pages[id], click=id=>el(id).click();
 check(el("begin").disabled,"empty bank");
 check(el("gen-start").disabled,"no consent");
 await click("example");check(el("bank").children.length===1,"example rendered");
 await click("begin");check(!el("practice").hidden&&el("editor").hidden,"practice view");
 await el("choices").children[0].click();check(el("feedback").textContent.includes("Tekrar gözden"),"wrong feedback");
 await click("next");check(el("score").textContent.includes("1 yanlış"),"summary score");
 await click("retry");await el("choices").children[2].click();await click("next");
 check(el("score").textContent.includes("%100"),"retry score");check(el("first-score").textContent.includes("%0"),"first score preserved");
 await click("edit");check(!el("editor").hidden,"edit restored");
 el("search-bank").value="bulunmayacak";await el("search-bank").fire("input");check(el("bank").children.length===0,"search");
 el("search-bank").value="";await el("search-bank").fire("input");
 const raw=JSON.stringify({version:1,questions:[{prompt:"2+2?",choices:["3","4"],key:1,explanation:"2+2=4."}]});
 el("import-json").value=raw;await el("import-json").fire("input");await click("preview-pack");
 check(el("pack-preview").children.length===1,"preview");check(el("accept-pack").disabled,"review gate");
 el("review-pack").checked=true;await el("review-pack").fire("change");check(!el("accept-pack").disabled,"review accepted");
 el("import-json").value="{}";await el("import-json").fire("input");check(el("accept-pack").disabled,"changed payload invalidates review");
 await click("clear-pack");el("import-json").value=raw;await el("import-json").fire("input");await click("preview-pack");el("review-pack").checked=true;await el("review-pack").fire("change");await click("accept-pack");
 check(el("bank").children.length===2,"manual import");
 el("gen-consent").checked=true;await el("gen-consent").fire("change");check(!el("gen-start").disabled,"consent allows request");
 const p=click("gen-start");check(requests.length===1,"one request");check(el("gen-start").disabled&&!el("gen-cancel").disabled,"busy");
 await click("gen-cancel");check(requests[0].options.signal.aborted,"abort");check(!el("gen-consent").checked,"renew consent");
 requests[0].resolve({raw,count:1});await p;check(el("import-json").value==="","stale result ignored");
 el("gen-consent").checked=true;await el("gen-consent").fire("change");const p2=click("gen-start");el("import-json").value="existing";await el("import-json").fire("input");
 requests[1].resolve({raw,count:1});await p2;check(el("import-json").value==="existing","preserve edited input");
 await click("clear-pack");el("gen-consent").checked=true;await el("gen-consent").fire("change");const p3=click("gen-start");requests[2].resolve({raw,count:1});await p3;
 check(el("import-json").value===raw,"fresh output");check(el("accept-pack").disabled,"no auto import");check(el("bank").children.length===2,"bank unchanged");check(focused==="preview-pack","focus");
 return n;
}
const source=await readFile(new URL('../public/practice/practice-ui.mjs',import.meta.url),'utf8');
const html=await readFile(new URL('../public/practice/index.html',import.meta.url),'utf8');
console.log('Passed '+await verifyUi({source,html,practiceEngine,studyBridge})+' mock UI assertions');
