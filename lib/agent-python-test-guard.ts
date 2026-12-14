import {spawn} from 'node:child_process';
type Related={path:string;content:string};
type IssueCode='empty_exception_test'|'empty_test'|'missing_mock_target'|'missing_python_export'|'mock_only_test'|'changed_literal_expectation'|'removed_test'|'removed_literal_assertion'|'tautological_test';
type Issue={code:IssueCode;subject:string};
const codes=new Set<IssueCode>(['empty_exception_test','empty_test','missing_mock_target','missing_python_export','mock_only_test','changed_literal_expectation','removed_test','removed_literal_assertion','tautological_test']);
const testPath=(path:string)=>/(?:^|\/)(?:test_[^/]+|[^/]+_test)\.py$/i.test(path);
/** Only propose bounded local read candidates. A missing read is not proof
 * of a missing external package. Every successful read must be verified. */
export function pythonDependencyCandidates(path:string,source:string):string[]{
 if(!/\.py$/i.test(path)||source.length>96*1024)return [];
 const names=new Set<string>();
 for(const m of source.matchAll(/^\s*(?:from\s+([A-Za-z_]\w*)\s+import\b|import\s+([A-Za-z_]\w*)(?=\s|,|$))/gm))names.add((m[1]??m[2])!);
 for(const m of source.matchAll(/\b(?:patch|mock\.patch)\(\s*['"]([A-Za-z_]\w*)\.[A-Za-z_]\w*/g))names.add(m[1]!);
 const skip=new Set(['unittest','json','sys','os','io','time','socket','urllib','typing','dataclasses','pathlib','re','pytest','pytesseract','PIL','tkinter','collections','math','functools','threading','queue','builtins']);
 const dir=path.includes('/')?path.slice(0,path.lastIndexOf('/')+1):'';
 const out=new Set<string>();
 for(const name of names){if(skip.has(name)||name.length>80)continue;
  if(dir)out.add(dir+name+'.py');
  if(!dir||testPath(path))out.add(name+'.py');
 }
 return [...out].filter(p=>p!==path).slice(0,8);
}
const PROGRAM=[
'import ast, json, sys',
'data = json.load(sys.stdin)',
'def names(tree):',
'    out = set()',
'    closed = True',
'    for node in tree.body:',
'        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):',
'            out.add(node.name)',
'            if node.name == "__getattr__": closed = False',
'        elif isinstance(node, (ast.Import, ast.ImportFrom)):',
'            for alias in node.names:',
'                if alias.name == "*": closed = False',
'                else: out.add(alias.asname or alias.name.split(".")[0])',
'        elif isinstance(node, (ast.Assign, ast.AnnAssign)):',
'            targets = node.targets if isinstance(node, ast.Assign) else [node.target]',
'            for t in targets:',
'                if isinstance(t, ast.Name): out.add(t.id)',
'                else: closed = False',
'        elif not isinstance(node, (ast.Expr, ast.Pass)): closed = False',
'        if isinstance(node, ast.Expr) and not isinstance(node.value, ast.Constant): closed = False',
'    return out if closed else None',
'modules = {}',
'for row in data["related"]:',
'    try:',
'        module = row["path"].rsplit("/",1)[-1][:-3]',
'        contract = names(ast.parse(row["content"]))',
'        if module in modules: modules[module] = None',
'        else: modules[module] = contract',
'    except (SyntaxError, ValueError): pass',
'def label(node):',
'    if isinstance(node, ast.Name): return node.id',
'    if isinstance(node, ast.Attribute): return label(node.value) + "." + node.attr',
'    return ""',
'def empty(body):',
'    return all(isinstance(n, ast.Pass) or isinstance(n, ast.Expr) and isinstance(n.value, ast.Constant) and (isinstance(n.value.value,str) or n.value.value is Ellipsis) for n in body)',
'def inspect(source):',
'    tree = ast.parse(source)',
'    issues = []',
'    def add(code, subject):',
'        if len(issues) < 64: issues.append([code, subject])',
'    patch_names = {"unittest.mock.patch"}',
'    for n in ast.walk(tree):',
'        if isinstance(n, ast.ImportFrom) and n.module == "unittest.mock":',
'            patch_names.update(a.asname or a.name for a in n.names if a.name == "patch")',
'        if isinstance(n, ast.ImportFrom) and n.level == 0 and n.module == "unittest":',
'            patch_names.update((a.asname or a.name)+".patch" for a in n.names if a.name == "mock")',
'        if isinstance(n, ast.Import):',
'            patch_names.update((a.asname or a.name)+".patch" for a in n.names if a.name == "unittest.mock")',
'    for n in ast.walk(tree):',
'        if isinstance(n, ast.ImportFrom) and n.level == 0 and n.module in modules and modules[n.module] is not None:',
'            for a in n.names:',
'                if a.name != "*" and a.name not in modules[n.module]: add("missing_python_export", n.module+"."+a.name)',
'        if isinstance(n, ast.Call) and label(n.func) in patch_names and n.args and isinstance(n.args[0],ast.Constant) and isinstance(n.args[0].value,str):',
'            target = n.args[0].value.split(".")',
'            if len(target) == 2 and target[0] in modules and modules[target[0]] is not None and target[1].isidentifier() and target[1] not in modules[target[0]]:',
'                if not any(k.arg == "create" and isinstance(k.value,ast.Constant) and k.value.value is True for k in n.keywords): add("missing_mock_target",".".join(target))',
'        if not data["test"] or not isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) or not n.name.startswith("test_"): continue',
'        if empty(n.body): add("empty_test",n.name)',
'        meaningful = [x for x in n.body if not empty([x])]',
'        if meaningful and all(isinstance(x,ast.Assert) and isinstance(x.test,ast.Constant) and x.test.value is True for x in meaningful): add("tautological_test",n.name)',
'        for block in ast.walk(n):',
'            if isinstance(block,(ast.With,ast.AsyncWith)) and empty(block.body):',
'                if any(isinstance(i.context_expr,ast.Call) and label(i.context_expr.func).split(".")[-1] in {"assertRaises","assertRaisesRegex","raises"} for i in block.items): add("empty_exception_test",n.name)',
'        # A patched callable tested only through that same mocked callable is',
'        # not a regression test of its implementation. Limit to exact names.',
'        targets = {d.args[0].value.split(".")[-1] for d in n.decorator_list if isinstance(d,ast.Call) and label(d.func) in patch_names and d.args and isinstance(d.args[0],ast.Constant) and isinstance(d.args[0].value,str)}',
'        calls = [x for x in ast.walk(n) if isinstance(x,ast.Call) and x not in n.decorator_list]',
'        if targets and calls and any(label(c.func).split(".")[-1] in targets for c in calls):',
'            real = [c for c in calls if not label(c.func).startswith("self.assert") and label(c.func).split(".")[-1] not in targets and not (isinstance(c.func,ast.Name) and c.func.id[:1].isupper())]',
'            # Detect direct assertions against the patched callable itself,',
'            # not normal tests that call an unpatched implementation.',
'            if not real: add("mock_only_test",n.name)',
'    return issues',
'def expectations(source):',
'    out = {}',
'    for n in ast.walk(ast.parse(source)):',
'        if not isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) or not n.name.startswith("test_"): continue',
'        for call in ast.walk(n):',
'            if not isinstance(call,ast.Call) or label(call.func) != "self.assertEqual" or len(call.args) != 2: continue',
'            try: expected = ast.literal_eval(call.args[1])',
'            except (ValueError,TypeError,SyntaxError): continue',
'            if not isinstance(expected,(str,int,float,bool,tuple,list,type(None))): continue',
'            key = (n.name, ast.dump(call.args[0], include_attributes=False))',
'            out.setdefault(key,[]).append(ast.dump(call.args[1],include_attributes=False))',
'    return out',
'from collections import Counter',
'try: old = Counter(tuple(x) for x in inspect(data["before"]))',
'except SyntaxError: old = Counter()',
'new = Counter(tuple(x) for x in inspect(data["after"]))',
'if data["test"] and data.get("preserveExpectations"):',
'    try: prior = expectations(data["before"])',
'    except SyntaxError: prior = {}',
'    current = expectations(data["after"])',
'    def tests(source):',
'        return Counter(n.name for n in ast.walk(ast.parse(source)) if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) and n.name.startswith("test_"))',
'    try: old_tests = tests(data["before"])',
'    except SyntaxError: old_tests = Counter()',
'    new_tests = tests(data["after"])',
'    for name,count in old_tests.items():',
'        if count == 1 and new_tests[name] == 0: new[("removed_test",name)] += 1',
'    for key, values in prior.items():',
'        if len(values) == 1 and old_tests[key[0]] == 1 and new_tests[key[0]] == 1 and key not in current: new[("removed_literal_assertion",key[0])] += 1',
'        if len(values) == 1 and key in current and len(current[key]) == 1 and values != current[key]:',
'            new[("changed_literal_expectation",key[0])] += 1',
'print(json.dumps([{"code":c,"subject":s} for c,s in (new-old).elements()][:16]))'
].join('\n');
let active=0;
/** Fixed trusted parser, no source execution, no imports from repository,
 * no filesystem resolution. Only concrete new diagnostics; fail closed if
 * the checker cannot run. No raw stderr or arbitrary source in output. */
export async function inspectPythonTestDelta(path:string,before:string,after:string,related:readonly Related[],preserveExpectations=false):Promise<{status:'valid'|'invalid'|'unavailable';issues:Issue[]}>{
 if(!/\.py$/i.test(path))return {status:'valid',issues:[]};
 const payload=JSON.stringify({test:testPath(path),preserveExpectations,before,after,related:related.filter(r=>/\.py$/i.test(r.path)&&r.path!==path&&r.content.length<=48000).slice(0,8)});
 if(Buffer.byteLength(payload)>512*1024||active>=3)return {status:'unavailable',issues:[]};
 active++;
 return new Promise(resolve=>{
  let done=false,output='';
  const finish=(result:{status:'valid'|'invalid'|'unavailable';issues:Issue[]})=>{if(!done){done=true;active--;resolve(result);}};
  const unavailable=()=>finish({status:'unavailable',issues:[]});
  try{
   const python=process.env.HAFIZE_PYTHON_BINARY||(process.platform==='win32'?'python':'/usr/bin/python3');
   const child=spawn(python,['-I','-B','-c',PROGRAM],{shell:false,env:{},stdio:['pipe','pipe','ignore'],timeout:3000,killSignal:'SIGKILL'});
   child.stdout?.on('data',chunk=>{output+=String(chunk);if(output.length>8192){child.kill('SIGKILL');unavailable();}});
   child.once('error',unavailable);
   child.once('close',(code,signal)=>{
    if(code!==0||signal){unavailable();return;}
    try{
     const issues:Issue[]=JSON.parse(output);
     if(!Array.isArray(issues)||issues.length>16||issues.some(x=>!x||!codes.has(x.code)||typeof x.subject!=='string'||!/^[A-Za-z_][A-Za-z0-9_.]{0,179}$/.test(x.subject))){unavailable();return;}
     finish({status:issues.length?'invalid':'valid',issues});
    }catch{unavailable();}
   });
   child.stdin?.on('error',()=>{});child.stdin?.end(payload,'utf8');
  }catch{unavailable();}
 });
}
