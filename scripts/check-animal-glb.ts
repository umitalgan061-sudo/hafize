import {readFileSync,statSync} from 'node:fs';
import {inspectAnimalGlb} from '../lib/animal-glb-admission.ts';
const [path,...clips]=process.argv.slice(2);
if(!path){console.error('Usage: node scripts/check-animal-glb.ts model.glb idle walk');process.exitCode=2;}
else {
 try{
  if(statSync(path).size>15*1024*1024)throw Error('SIZE');
  const result=inspectAnimalGlb(readFileSync(path),clips.length?clips:['idle','walk']);
  console.log(JSON.stringify(result,null,2));
  if(!result.accepted)process.exitCode=1;
 }catch(e){console.error(e instanceof Error?e.message:'READ_FAILED');process.exitCode=1;}
}
