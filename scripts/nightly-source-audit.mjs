// Read-only full tracked-source inventory and syntax checks. Never imports
// repository source, reads credentials, or executes candidate code.
import {execFileSync} from 'node:child_process';
import {lstatSync,readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {extname} from 'node:path';
import {parse} from 'acorn';
const MAX=2*1024*1024;
const tracked=execFileSync('git',['ls-files','--stage','-z'],{encoding:'utf8',maxBuffer:32*1024*1024}).split('\0').filter(Boolean);
const groups={javascript:{checked:0,failed:0},typescript:{inventory:0},python:{checked:0,failed:0},json:{checked:0,failed:0},other:{inventory:0}};
const findings=[];let skipped=0;
const skipReasons={nonRegularIndex:0,unsafePath:0,excluded:0,oversized:0,nonRegularFile:0};
const skip=reason=>{skipped++;skipReasons[reason]++;};
const inventoryErrors=[];
const inventoryError=(path,reason)=>inventoryErrors.push({path,reason});
const fail=(path,kind,line)=>{groups[kind].failed++;findings.push({path,kind,line:Number.isSafeInteger(line)&&line>0?line:null});};
const python=[];
for(const entry of tracked){
 const match=/^(100644|100755) [0-9a-f]{40} 0\t(.+)$/s.exec(entry);
 if(!match){skip('nonRegularIndex');continue;}
 const path=match[2],ext=extname(path).toLowerCase();
 if(!/^[\p{L}\p{M}\p{N}_./ ()-]+$/u.test(path)||path.split('/').some(p=>!p||p==='..'||p==='.')){skip('unsafePath');continue;}
 if(/(?:^|\/)(?:node_modules|dist|vendor|\.git|secrets?|credentials?)(?:\/|$)|(?:^|\/)\.env(?:\.|$)|\.(?:pem|key|p12|pfx)$/i.test(path)){skip('excluded');continue;}
 let st;try{st=lstatSync(path);}catch{inventoryError(path,'missing_or_unreadable');continue;}
 if(!st.isFile()||st.isSymbolicLink()){skip('nonRegularFile');continue;}
 if(st.size>MAX){skip('oversized');continue;}
 if(['.ts','.mts','.cts','.tsx'].includes(ext)){groups.typescript.inventory++;continue;}
 if(ext==='.py'){python.push(path);continue;}
 if(!['.js','.mjs','.cjs','.json'].includes(ext)){groups.other.inventory++;continue;}
 let source;try{source=readFileSync(path,'utf8').replace(/^\uFEFF/,'');}catch{inventoryError(path,'read_failed');continue;}
 if(ext==='.json'){
  groups.json.checked++;
  try{JSON.parse(source);}catch{fail(path,'json',null);}
 }else{
  groups.javascript.checked++;
  try{parse(source,{ecmaVersion:'latest',sourceType:ext==='.cjs'?'script':'module',allowHashBang:true});}
  catch(first){try{if(ext!=='.js')throw first;parse(source,{ecmaVersion:'latest',sourceType:'script',allowHashBang:true});}catch(error){fail(path,'javascript',error?.loc?.line);}}
 }
}
if(python.length){
 try{const py=execFileSync('python3',['-I','-B','-c',
  'import ast,json,sys\nfrom pathlib import Path\nresult=[]\nfor p in json.load(sys.stdin):\n try: ast.parse(Path(p).read_bytes(),filename=p)\n except (SyntaxError,ValueError,UnicodeError) as e: result.append([p,getattr(e,"lineno",None)])\nprint(json.dumps(result))'
 ],{input:JSON.stringify(python),encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
 groups.python.checked=python.length;
 for(const [path,line] of JSON.parse(py))fail(path,'python',line);
 }catch{groups.python.checked=0;for(const path of python)inventoryError(path,'python_checker_failed');}
}
const result={version:1,revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),at:new Date().toISOString(),tracked:tracked.length,groups,skipped,skipReasons,inventoryErrors,findings,coverage:'tracked regular JS/JSON/Python syntax; TypeScript inventory only (separate CI typecheck); other formats inventoried; no semantic or runtime proof'};
writeFileSync('hafize-nightly-source-audit.json',JSON.stringify(result,null,2)+'\n');
const lines=['## Gece kaynak taraması','- Commit: '+result.revision,'- İzlenen kayıt: '+result.tracked,'- JS: '+groups.javascript.checked+' · JSON: '+groups.json.checked+' · Python: '+groups.python.checked,'- TS envanteri: '+groups.typescript.inventory+' (ayrı tip kontrolü)','- Atlanan: '+skipped+' · sözdizimi bulgusu: '+findings.length+' · envanter hatası: '+inventoryErrors.length,'- Atlanma nedenleri: '+Object.entries(skipReasons).map(([k,v])=>k+'='+v).join(' · '),...inventoryErrors.slice(0,40).map(f=>'- '+f.path+' · '+f.reason),'- Bu rapor tek başına çalışma zamanı veya onarım kanıtı değildir.',...findings.slice(0,40).map(f=>'- '+f.path+(f.line?':'+f.line:'')+' · '+f.kind)];
if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n');
console.log(lines.join('\n'));
if(findings.length||inventoryErrors.length)process.exitCode=1;
