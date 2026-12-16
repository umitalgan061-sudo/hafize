// Run after npm run build. Real DOM capture and bubbling, with no real microphone.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const fixture = `<!doctype html><html lang="tr"><body>
<form id="composer"><textarea id="messageInput">Özel taslak</textarea>
<button id="micBtn" type="button"></button></form>
<button id="handsFreeToggle"></button><span id="handsFreeIndicator"></span>
<script>
const streams=[];
let submitted=0;
document.querySelector('form').onsubmit=e=>{e.preventDefault();submitted++};
window.SpeechRecognition=class {
  constructor(){streams.push(this)}
  start(){this.onstart?.()}
  stop(){this.onend?.()}
  abort(){}
};
</script>
<script type="module" src="voice-input.js"></script>
<script type="module" src="voice-mode.js"></script>
<script type="module" src="hands-free.js"></script>
<script>
window.addEventListener('load',()=>{
  document.querySelector('#handsFreeToggle').click();
  streams[0].onresult({results:[Object.assign([{transcript:'Hey Hafize,Ankara nasıl?'}],{isFinal:true})]});
  streams[0].onend();
  const input=document.querySelector('#messageInput');
  if(!submitted && streams.length===2 && !streams[1].continuous &&
     input.value==='Özel taslak Ankara nasıl?' && document.querySelector('.voice-mode').hidden &&
     document.documentElement.dataset.hafizeEdge==='listening') document.body.dataset.outcome='passed';
});
</script></body></html>`;
const browser = process.env.CHROMIUM_PATH || 'chromium';
const dir=await mkdtemp(join(tmpdir(),'hafize-wake-'));
const server=createServer(async(req,res)=>{
  if(req.url==='/')return res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(fixture);
  if(/^\/[\w.-]+\.js$/.test(req.url)) {
    try {
      const js=await readFile(new URL('../public/typed-build'+req.url,import.meta.url));
      return res.writeHead(200,{'Content-Type':'text/javascript;charset=utf-8'}).end(js);
    } catch {}
  }
  res.writeHead(404).end();
});
try {
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const {stdout}=await promisify(execFile)(browser,['--headless','--disable-gpu','--disable-background-networking',
    '--user-data-dir='+dir,'--dump-dom','http://127.0.0.1:'+server.address().port+'/'],{timeout:30000});
  assert.match(stdout,/<body data-outcome="passed">/);
  console.log('Wake, dictation and live-mode controls passed together in Chromium');
} finally {
  server.close();
  await rm(dir,{recursive:true,force:true,maxRetries:3});
}
