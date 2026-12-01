import {defineConfig} from 'vite';
import {readdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
// Serve the pinned MediaPipe runtime and model from the game's own HTTPS origin.
function localHandAssets(){
  return {name:'local-mediapipe-hands',apply:'build',generateBundle(){
    const dir=resolve(process.cwd(),'node_modules/@mediapipe/hands');
    const names=readdirSync(dir).filter(n=>/\.(?:wasm|data|tflite|binarypb|js)$/.test(n)&&n!=='hands.js');
    if(!names.some(n=>n.endsWith('.wasm'))||!names.some(n=>n.endsWith('.data')))throw Error('MediaPipe WASM/model assets missing');
    for(const name of names)this.emitFile({type:'asset',fileName:'mediapipe-hands/'+name,source:readFileSync(resolve(dir,name))});
  }};
}
export default defineConfig({base:'./',plugins:[localHandAssets()],build:{target:'es2022',outDir:'dist',emptyOutDir:true},server:{host:true}});
