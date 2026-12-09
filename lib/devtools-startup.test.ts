import {describe,it,expect} from 'vitest';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {ChildProcess} from 'node:child_process';
import {parseDevToolsActivePort,parseDevToolsAnnouncement,waitForDevToolsEndpoint,isolatedBrowserEnv} from './headless-browser.ts';
const id='12345678-1234-1234-1234-123456789012';
const url='ws://127.0.0.1:54321/devtools/browser/'+id;
const fake=()=>Object.assign(new EventEmitter(),{stderr:new PassThrough(),exitCode:null,signalCode:null}) as unknown as ChildProcess;
describe('Chromium DevTools startup discovery',()=>{
 it('handles Windows CRLF profile file and rejects malformed or non-loopback addresses',()=>{
  expect(parseDevToolsActivePort('54321\r\n/devtools/browser/'+id+'\r\n')).toBe(url);
  for(const value of ['0\n/devtools/browser/'+id,'65536\n/devtools/browser/'+id,'1\nhttps://evil.example','123\n/devtools/browser/'+id+'\nextra','123\n/devtools/page/'+id])expect(parseDevToolsActivePort(value)).toBeNull();
  expect(parseDevToolsAnnouncement('DevTools listening on '+url+'\n')).toBe(url);
  expect(parseDevToolsAnnouncement('DevTools listening on ws://evil.example:123/devtools/browser/'+id)).toBeNull();
 });
 it('starts when stderr is silent and Chrome writes DevToolsActivePort later',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'hafize-devtools-'));
  try{const p=fake();const ready=waitForDevToolsEndpoint(p,dir,2000);writeFileSync(join(dir,'DevToolsActivePort'),'54321\r\n/devtools/browser/'+id);await expect(ready).resolves.toBe(url);expect(p.stderr?.listenerCount('data')).toBe(0);}finally{rmSync(dir,{recursive:true,force:true});}
 });
 it('retains stderr discovery and handles exit and timeout',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'hafize-devtools-'));
  try{const p=fake();const ready=waitForDevToolsEndpoint(p,dir,2000);(p.stderr as PassThrough).write('DevTools listening on '+url+'\n');await expect(ready).resolves.toBe(url);
   const child=fake();const stopped=waitForDevToolsEndpoint(child,dir,2000);child.emit('exit',1,null);await expect(stopped).rejects.toMatchObject({code:'BROWSER_EXITED'});
   await expect(waitForDevToolsEndpoint(fake(),dir,25)).rejects.toMatchObject({code:'BROWSER_START_TIMEOUT'});
  }finally{rmSync(dir,{recursive:true,force:true});}
 });
});

it('retains actual Windows environment paths but not unrelated credentials',()=>{
 const env={SystemRoot:'C:\\Windows',USERPROFILE:'C:\\Users\\runner',LOCALAPPDATA:'C:\\Users\\runner\\AppData\\Local',APPDATA:'C:\\Users\\runner\\AppData\\Roaming',Path:'C:\\Windows\\System32',API_KEY:'secret',GITHUB_TOKEN:'secret',NODE_OPTIONS:'--inspect'};
 const result=isolatedBrowserEnv(env,'C:\\Temp\\fresh-profile','win32');
 expect(result).toEqual({SystemRoot:env.SystemRoot,USERPROFILE:env.USERPROFILE,LOCALAPPDATA:env.LOCALAPPDATA,APPDATA:env.APPDATA,Path:env.Path});
 expect(isolatedBrowserEnv(env,'/tmp/fresh','linux')).not.toHaveProperty('GITHUB_TOKEN');
});
