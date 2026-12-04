import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';

/** Fixed executable/arguments, empty environment, bounded input, no source
 * execution, and no raw parser diagnostics. Syntax checking is not a build. */
export type SourceQuality='valid'|'invalid'|'unavailable'|'not_checked';
const MAX_BYTES=256*1024;
const MAX_ACTIVE=3;
const MAX_CACHE=128;
let active=0;
const cache=new Map<string,SourceQuality>();
// This program is fixed trusted code. Repository text is read only from stdin.
// Unsupported valid TS (e.g. enums) remains a project CI responsibility.
const TS_PARSER='import {readFileSync} from "node:fs"; import {stripTypeScriptTypes} from "node:module"; try { stripTypeScriptTypes(readFileSync(0,"utf8"),{mode:"strip"}); } catch(e) { process.exitCode=e?.code==="ERR_INVALID_TYPESCRIPT_SYNTAX"?1:e?.code==="ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX"?3:2; }';
// Python source is data only: compilation and Pyflakes static analysis never
// import or execute a proposed module. Ignore stylistic warnings; reject
// definite undefined names/locals/exports, including the actual USB defects.
const PYTHON_PARSER=[
 'import ast, builtins, sys',
 'try:',
 '    from pyflakes.api import check',
 'except ImportError:',
 '    check = None',
 'source = sys.stdin.buffer.read().decode("utf-8")',
 'class Reporter:',
 '    invalid = False',
 '    def unexpectedError(self, *args): self.invalid = True',
 '    def syntaxError(self, *args): self.invalid = True',
 '    def flake(self, message):',
 '        if type(message).__name__ in ("UndefinedName", "UndefinedLocal", "UndefinedExport"): self.invalid = True',
 'try:',
 '    compile(source, "<candidate>", "exec", dont_inherit=True)',
 'except (SyntaxError, ValueError, OverflowError):',
 '    sys.exit(1)',
 'if check is not None:',
 '    reporter = Reporter()',
 '    check(source, "<candidate>", reporter)',
 '    sys.exit(1 if reporter.invalid else 0)',
 '# Minimal stdlib-only fallback for Node deployments without Pyflakes.',
 '# It catches concrete undefined identifiers without imports or execution.',
 'tree = ast.parse(source)',
 'defined = set(dir(builtins))',
 'for node in ast.walk(tree):',
 '    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)): defined.add(node.name)',
 '    elif isinstance(node, ast.arg): defined.add(node.arg)',
 '    elif isinstance(node, ast.Name) and isinstance(node.ctx, (ast.Store, ast.Param)): defined.add(node.id)',
 '    elif isinstance(node, ast.Import):',
 '        for alias in node.names: defined.add(alias.asname or alias.name.split(".")[0])',
 '    elif isinstance(node, ast.ImportFrom):',
 '        for alias in node.names:',
 '            if alias.name != "*": defined.add(alias.asname or alias.name)',
 'invalid = any(isinstance(node, ast.Name) and isinstance(node.ctx, ast.Load) and node.id not in defined for node in ast.walk(tree))',
 'sys.exit(1 if invalid else 0)'
].join('\n');
function checkNode(source:string,mode:'module'|'commonjs'|'typescript'|'python'):Promise<SourceQuality>{
 if(active>=MAX_ACTIVE)return Promise.resolve('unavailable');
 active++;
 return new Promise(resolve=>{
  let child:ReturnType<typeof spawn>;
  let done=false;
  const finish=(value:SourceQuality)=>{if(!done){done=true;active--;resolve(value);}};
  try{
   const executable=mode==='python'?(process.env.HAFIZE_PYTHON_BINARY||(process.platform==='win32'?'python':'/usr/bin/python3')):process.execPath;
   child=spawn(executable,mode==='python'?['-I','-B','-c',PYTHON_PARSER]:mode==='typescript'?['--input-type=module','--eval',TS_PARSER]:['--check','--input-type='+mode],{
    shell:false,env:{},stdio:['pipe','ignore','ignore'],windowsHide:true,
    timeout:3000,killSignal:'SIGKILL'
   });
  }catch{finish('unavailable');return;}
  child.once('error',()=>finish('unavailable'));
  child.once('close',(code,signal)=>finish(signal?'unavailable':code===0?'valid':code===1?'invalid':mode==='typescript'&&code===3?'not_checked':'unavailable'));
  child.stdin?.on('error',()=>{/* EPIPE on early parser exit; close determines outcome. */});
  child.stdin?.end(source,'utf8');
 });
}
async function inspect(path:string,source:string):Promise<SourceQuality>{
 if(/(?:^|\/)(?:package|package-lock|npm-shrinkwrap)\.json$/.test(path)){
  try{const parsed:unknown=JSON.parse(source);return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?'valid':'invalid';}catch{return 'invalid';}
 }
 if(/\.py$/i.test(path))return checkNode(source,'python');
 if(/\.(?:ts|mts|cts)$/i.test(path))return checkNode(source,'typescript');
 if(/\.cjs$/i.test(path))return checkNode(source,'commonjs');
 const result=await checkNode(source,'module');
 return result==='invalid'&&/\.js$/i.test(path)?checkNode(source,'commonjs'):result;
}
export async function inspectAgentSource(path:string,source:string):Promise<SourceQuality>{
 const kind=/(?:^|\/)(?:package|package-lock|npm-shrinkwrap)\.json$/.test(path)?'manifest':path.match(/\.(js|mjs|cjs|ts|mts|cts|py)$/i)?.[1]?.toLowerCase();
 if(!kind)return 'not_checked';
 if(Buffer.byteLength(source,'utf8')>MAX_BYTES||source.includes('\0'))return 'invalid';
 const key=kind+':'+createHash('sha256').update(source).digest('hex');
 const saved=cache.get(key);
 if(saved!==undefined){cache.delete(key);cache.set(key,saved);return saved;}
 const result=await inspect(path,source);
 if(result!=='unavailable'){
  cache.set(key,result);
  if(cache.size>MAX_CACHE)cache.delete(cache.keys().next().value!);
 }
 return result;
}
