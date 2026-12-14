import {describe,it,expect} from 'vitest';
import {readFileSync,readdirSync} from 'node:fs';
import {dirname,join,normalize} from 'node:path';
// The isolated browser worker image copies a hand-picked list of files. A new relative import in
// one of them (like lib/memory-headroom.ts in #1422) breaks the image at start-up, which no other
// test sees because the repository itself has every file (audit finding 12).
const root=join(import.meta.dirname,'..');
function copiedFiles(){
 const files=new Set<string>();
 for(const line of readFileSync(join(root,'browser-worker/Dockerfile'),'utf8').split('\n')){
  const m=/^COPY\s+(?:--\S+\s+)*(.+)\s+(\S+)$/.exec(line.trim());if(!m)continue;
  for(const source of m[1]!.split(/\s+/)){
   if(source.endsWith('/*.mjs')){const dir=source.slice(0,-'/*.mjs'.length);for(const name of readdirSync(join(root,dir)).filter(n=>n.endsWith('.mjs')))files.add(dir+'/'+name);}
   else files.add(normalize(source));
  }
 }
 return files;
}
describe('browser worker image',()=>{
 it('copies every file that the copied modules import',()=>{
  const files=copiedFiles();
  expect(files.has('browser-worker/server.mjs')).toBe(true);
  const missing:string[]=[];
  for(const file of files){
   const source=readFileSync(join(root,file),'utf8');
   for(const m of source.matchAll(/(?:^|\n)\s*import\s[^'"]*?from\s*['"](\.{1,2}\/[^'"]+)['"]/g)){
    const target=normalize(join(dirname(file),m[1]!));
    if(!files.has(target))missing.push(file+' -> '+target);
   }
  }
  expect(missing).toEqual([]);
 });
});
