import {parse} from 'acorn';
import {posix} from 'node:path';
type Node={type:string;[key:string]:any};
type Source={path:string;content:string};
type Issue={code:'missing_method'|'missing_export'|'unverified_import'|'cleared_member';subject:string};
const JS=/\.(?:js|mjs|cjs)$/i;
const safeName=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z_$][\w$]{0,100}$/.test(v);
function ast(source:string):Node|null{
 if(Buffer.byteLength(source)>96*1024)return null;
 try{return parse(source,{ecmaVersion:'latest',sourceType:'module'}) as unknown as Node;}catch{return null;}
}
function walk(root:Node,visit:(node:Node)=>void){
 const stack=[root];let count=0;
 while(stack.length&&count++<45000){
  const n=stack.pop()!;visit(n);
  for(const v of Object.values(n)){
   if(Array.isArray(v)){for(let i=v.length-1;i>=0;i--)if(v[i]&&typeof v[i].type==='string')stack.push(v[i]);}
   else if(v&&typeof v==='object'&&typeof v.type==='string')stack.push(v);
  }
 }
}
function member(node:Node|undefined):string|null{
 if(node?.type!=='MemberExpression'||node.computed||!safeName(node.property?.name))return null;
 const owner=node.object?.type==='ThisExpression'?'this':node.object?.type==='Identifier'&&safeName(node.object.name)?node.object.name:member(node.object);
 return owner?owner+'.'+node.property.name:null;
}
function resolveImport(path:string,spec:unknown){
 if(typeof spec!=='string'||!/^\.\.?\/[A-Za-z0-9_./-]+\.(?:js|mjs|cjs)$/.test(spec))return null;
 const result=posix.normalize(posix.join(posix.dirname(path),spec));
 return result.startsWith('../')||result.split('/').some(p=>p.startsWith('.'))?null:result;
}
export function localModuleDependencies(path:string,source:string):string[]{
 const root=JS.test(path)?ast(source):null;if(!root)return [];
 const paths=new Set<string>();
 for(const n of root.body){if(n.type==='ImportDeclaration'){const resolved=resolveImport(path,n.source?.value);if(resolved)paths.add(resolved);}}
 return [...paths].slice(0,16);
}
type ClassContract={methods:Set<string>;closed:boolean};
function classContract(node:Node):ClassContract{
 const methods=new Set<string>();let closed=!node.superClass;
 for(const item of node.body.body){
  if(item.computed||item.type==='StaticBlock'){closed=false;continue;}
  if(!item.static&&safeName(item.key?.name))methods.add(item.key.name);
  if(item.value)walk(item.value,n=>{
   if(n.type==='AssignmentExpression'){
    const m=member(n.left);if(m?.startsWith('this.')&&m.split('.').length===2)methods.add(m.slice(5));
    if(n.left?.type==='MemberExpression'&&n.left.object?.type==='ThisExpression'&&n.left.computed)closed=false;
   }
  });
 }
 return {methods,closed};
}
function exportsOf(source:string):{classes:Map<string,ClassContract>;names:Set<string>;closed:boolean}|null{
 const root=ast(source);if(!root)return null;
 const locals=new Map<string,ClassContract>(),classes=new Map<string,ClassContract>(),names=new Set<string>();
 let closed=true;
 for(const n of root.body){
  const d=n.type==='ExportNamedDeclaration'||n.type==='ExportDefaultDeclaration'?n.declaration:n;
  if(d?.type==='ClassDeclaration'&&safeName(d.id?.name))locals.set(d.id.name,classContract(d));
 }
 for(const n of root.body){
  if(n.type==='ExportAllDeclaration'||(n.type==='ExportNamedDeclaration'&&n.source))closed=false;
  if(n.type==='ExportDefaultDeclaration'){names.add('default');if(n.declaration?.type==='ClassDeclaration')classes.set('default',classContract(n.declaration));}
  if(n.type==='ExportNamedDeclaration'&&!n.source){
   const d=n.declaration;
   if(safeName(d?.id?.name)){names.add(d.id.name);const c=locals.get(d.id.name);if(c)classes.set(d.id.name,c);}
   if(d?.type==='VariableDeclaration')for(const v of d.declarations){if(safeName(v.id?.name))names.add(v.id.name);else closed=false;}
   for(const s of n.specifiers??[]){if(safeName(s.exported?.name)){names.add(s.exported.name);const c=locals.get(s.local?.name);if(c)classes.set(s.exported.name,c);}else closed=false;}
  }
  // CommonJS, re-exports, and dynamic prototype manipulation are not closed contracts.
  walk(n,v=>{if(v.type==='AssignmentExpression'&&(member(v.left)?.startsWith('module.exports')||member(v.left)?.startsWith('exports.')||member(v.left)?.includes('.prototype.')))closed=false;});
 }
 return {classes,names,closed};
}
function issues(path:string,source:string,related:readonly Source[],knownImports:ReadonlySet<string>):Issue[]{
 const root=ast(source);if(!root)return [];
 const out:Issue[]=[],classes=new Map<string,ClassContract>();
 for(const n of root.body){
  if(n.type!=='ImportDeclaration')continue;
  const p=resolveImport(path,n.source?.value);if(!p)continue;
  const ref=related.find(r=>r.path===p);
  if(!ref){if(!knownImports.has(p))out.push({code:'unverified_import',subject:p});continue;}
  const exported=exportsOf(ref.content);if(!exported)continue;
  for(const spec of n.specifiers){
   const name=spec.type==='ImportDefaultSpecifier'?'default':spec.imported?.name;
   if(!safeName(name)||!safeName(spec.local?.name))continue;
   if(exported.closed&&!exported.names.has(name))out.push({code:'missing_export',subject:p+'#'+name});
   const c=exported.classes.get(name);if(c?.closed&&exported.closed)classes.set(spec.local.name,c);
  }
 }
 // Instance tracking is class-local and only considers properties that have
 // one unambiguous assignment to a known imported class in the constructor.
 for(const item of root.body){
  const cls=item.type==='ExportNamedDeclaration'||item.type==='ExportDefaultDeclaration'?item.declaration:item;
  if(cls?.type!=='ClassDeclaration')continue;
  const instances=new Map<string,ClassContract>(),assignments=new Map<string,number>();
  const methods=new Map<string,Node>();
  for(const m of cls.body.body){
   if(!m.static&&!m.computed&&safeName(m.key?.name)&&m.value?.body?.type==='BlockStatement')methods.set(m.key.name,m.value.body);
   walk(m,n=>{
    if(n.type!=='AssignmentExpression')return;
    const k=member(n.left);if(!k?.startsWith('this.')||k.split('.').length!==2)return;
    assignments.set(k,(assignments.get(k)??0)+1);
    if(m.kind==='constructor'&&n.operator==='='&&n.right?.type==='NewExpression'&&n.right.callee?.type==='Identifier'){
     const c=classes.get(n.right.callee.name);if(c)instances.set(k,c);
    }
   });
  }
  for(const [k,n] of assignments)if(n!==1)instances.delete(k);
  walk(cls,n=>{
   if(n.type!=='CallExpression'||n.callee?.optional||n.callee?.computed)return;
   const m=member(n.callee);if(!m)return;
   const k=m.slice(0,m.lastIndexOf('.')),method=m.slice(m.lastIndexOf('.')+1);
   const c=instances.get(k);
   if(c&&!c.methods.has(method))out.push({code:'missing_method',subject:m});
  });
  // Narrow clear/use pattern: an unconditional null assignment in a local
  // helper, then direct dereference after that helper (including one if/else).
  const clears=new Map<string,Set<string>>();
  for(const [name,body] of methods){
   const set=new Set<string>();
   for(const n of body.body){
    if(['ReturnStatement','ThrowStatement','IfStatement','SwitchStatement','TryStatement','ForStatement','WhileStatement'].includes(n.type))break;
    const x=n.type==='ExpressionStatement'?n.expression:null;
    const k=x?.type==='AssignmentExpression'&&x.operator==='='?member(x.left):null;
    if(k?.startsWith('this.')&&x.right?.type==='Literal'&&x.right.value===null)set.add(k);
    else if(k)set.delete(k);
   }
   // Also recognize direct clears in an if block whose condition tests
   // that same property, with no early exit in that block.
   for(const n of body.body){
    if(n.type!=='IfStatement'||n.alternate||n.consequent?.type!=='BlockStatement')continue;
    const k=member(n.test);
    if(!k?.startsWith('this.'))continue;
    if(n.consequent.body.some((s:Node)=>['ReturnStatement','ThrowStatement','IfStatement','TryStatement'].includes(s.type)))continue;
    if(n.consequent.body.some((s:Node)=>s.type==='ExpressionStatement'&&s.expression?.type==='AssignmentExpression'&&s.expression.operator==='='&&member(s.expression.left)===k&&s.expression.right?.type==='Literal'&&s.expression.right.value===null))set.add(k);
   }
   if(set.size)clears.set('this.'+name,set);
  }
  for(const [name,body] of methods){
   const mayCleared=new Set<string>();
   for(const n of body.body){
    if(n.type==='IfStatement'){
     const branches=[n.consequent,n.alternate];
     for(const branch of branches){
      if(!branch||branch.type!=='BlockStatement'||branch.body.some((s:Node)=>['ReturnStatement','ThrowStatement','IfStatement','TryStatement'].includes(s.type)))continue;
      for(const s of branch.body){const e=s.type==='ExpressionStatement'?s.expression:null;if(e?.type==='CallExpression')for(const k of clears.get(member(e.callee)??'')??[])mayCleared.add(k);}
     }
     continue;
    }
    if(n.type!=='ExpressionStatement'){mayCleared.clear();continue;}
    const e=n.expression;
    const k=e.type==='AssignmentExpression'?member(e.left):null;
    if(k&&mayCleared.has(k))mayCleared.delete(k);
    // Only direct accesses on top-level expression statements: no guarded
    // optional chain, ternary, nested function, logical short circuit.
    const m=e.type==='AssignmentExpression'?e.left:e.type==='CallExpression'?e.callee:e;
    if(m?.type==='MemberExpression'&&!m.optional&&!m.computed){
     const parent=member(m.object);if(parent&&mayCleared.has(parent))out.push({code:'cleared_member',subject:name+':'+parent});
    }
    if(e.type==='CallExpression')for(const p of clears.get(member(e.callee)??'')??[])mayCleared.add(p);
   }
  }
 }
 return out.slice(0,64);
}
/** Only new concrete diagnostics block. Existing defects, non-JS source,
 * dynamic/inherited APIs and unknown external packages are not proof of
 * failure. Unverified new explicit local imports fail closed. */
function addedIssues(before:readonly Issue[],after:readonly Issue[]):Issue[]{
 const old=new Map<string,number>();
 for(const i of before){const k=i.code+':'+i.subject;old.set(k,(old.get(k)??0)+1);}
 return after.filter(i=>{const k=i.code+':'+i.subject,n=old.get(k)??0;if(n){old.set(k,n-1);return false;}return true;});
}

function pythonFlatImportIssues(path:string,source:string,related:readonly Source[]):Issue[]{
 const dir=path.includes('/')?path.slice(0,path.lastIndexOf('/')+1):'';
 const out:Issue[]=[];
 // Match only standalone simple import statements; do not assert external
 // package availability or infer arbitrary symbols. A verified sibling
 // module is not evidence of a newly invented package of the same name.
 for(const row of related.slice(0,16)){
  if(!row.path.startsWith(dir)||row.path===path)continue;
  const local=row.path.slice(dir.length).match(/^([A-Za-z_][A-Za-z0-9_]*)\.py$/)?.[1];
  if(!local||related.some(r=>r.path.startsWith(dir+local+'/')))continue;
  const matches=source.matchAll(/^\s*(?:from\s+([A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)+)\s+import\s+|import\s+([A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)+)(?=\s|,|$))/gm);
  for(const match of matches){
   const name=match[1]??match[2];
   if(name?.startsWith(local+'.'))out.push({code:'unverified_import',subject:dir+name.replace(/\./g,'/')});
  }
 }
 return out.slice(0,12);
}

export function currentModuleIssues(path:string,source:string,related:readonly Source[]):Issue[]{
 if(/\.py$/i.test(path))return pythonFlatImportIssues(path,source,related);
 return JS.test(path)?issues(path,source,related,new Set(localModuleDependencies(path,source))).slice(0,12):[];
}
export function newModuleIssues(path:string,before:string,after:string,related:readonly Source[]):Issue[]{
 if(/\.py$/i.test(path))return addedIssues(pythonFlatImportIssues(path,before,related),pythonFlatImportIssues(path,after,related));
 if(!JS.test(path))return [];
 const known=new Set(localModuleDependencies(path,before));
 const out=addedIssues(issues(path,before,related,known),issues(path,after,related,known));
 // Compare verified callers as well: removing a previously available
 // export or method is a regression even when the edited file parses.
 const peers=related.filter(r=>r.path!==path).slice(0,12);
 const oldPeers=[...peers,{path,content:before}],newPeers=[...peers,{path,content:after}];
 for(const row of peers){
  const imports=new Set(localModuleDependencies(row.path,row.content));
  if(!imports.has(path))continue;
  for(const i of addedIssues(issues(row.path,row.content,oldPeers,imports),issues(row.path,row.content,newPeers,imports)))out.push({...i,subject:row.path+':'+i.subject});
 }
 return out.slice(0,12);
}
