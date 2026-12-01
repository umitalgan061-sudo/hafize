import {describe,it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {createExplicitAgentCancellation} from '../public/typed/agent-cancellation.ts';
const target={id:'turn-1',conversationId:'conversation-1'};
const setup=()=>{
 const options={confirm:vi.fn(async()=>true),cancel:vi.fn(async(_target:typeof target)=>({cancelled:true})),onAcknowledged:vi.fn(),onUnconfirmed:vi.fn(),refresh:vi.fn()};
 return {options,run:createExplicitAgentCancellation(options)};
};
describe('explicit agent cancellation',()=>{
 it('does not request cancellation after declining confirmation',async()=>{
  const {options,run}=setup();options.confirm.mockResolvedValue(false);
  await run(target);
  expect(options.cancel).not.toHaveBeenCalled();expect(options.onAcknowledged).not.toHaveBeenCalled();expect(options.refresh).not.toHaveBeenCalled();
 });
 it('only acknowledges a confirmed server cancellation',async()=>{
  const {options,run}=setup();await run(target);
  expect(options.cancel).toHaveBeenCalledWith(target);expect(options.onAcknowledged).toHaveBeenCalledWith(target);expect(options.refresh).toHaveBeenCalledOnce();
 });
 it('keeps the stream intact on an unsuccessful cancellation',async()=>{
  const {options,run}=setup();options.cancel.mockResolvedValue({cancelled:false});await run(target);
  expect(options.onAcknowledged).not.toHaveBeenCalled();expect(options.onUnconfirmed).toHaveBeenCalledOnce();expect(options.refresh).toHaveBeenCalledOnce();
 });
 it('keeps the stream intact on a network failure',async()=>{
  const {options,run}=setup();options.cancel.mockRejectedValue(new Error('network'));await run(target);
  expect(options.onAcknowledged).not.toHaveBeenCalled();expect(options.onUnconfirmed).toHaveBeenCalledOnce();expect(options.refresh).toHaveBeenCalledOnce();
 });
 it('deduplicates repeated activation and keeps the original identity',async()=>{
  const {options,run}=setup();let resolve!:(value:boolean)=>void;
  options.confirm.mockImplementation(()=>new Promise<boolean>(r=>{resolve=r}));
  const mutable={...target};const first=run(mutable);const second=run(mutable);mutable.id='different';
  resolve(true);await Promise.all([first,second]);
  expect(options.confirm).toHaveBeenCalledOnce();expect(options.cancel).toHaveBeenCalledOnce();expect(options.cancel).toHaveBeenCalledWith(target);
 });
 it('ignores missing identity',async()=>{
  const {options,run}=setup();await run({id:'',conversationId:'x'});expect(options.confirm).not.toHaveBeenCalled();
 });
 it('keeps form submit and the server cancellation endpoint separate',()=>{
  const shell=readFileSync('public/typed/app-shell.ts','utf8');
  const submit=shell.slice(shell.indexOf("ui.composer.addEventListener('submit'"),shell.indexOf("window.addEventListener('hafize:notice'"));
  expect(submit).toContain('if(isStreaming)return');
  expect(submit).not.toMatch(/explicitAgentCancellation\(|generationAbort|hafizeApi\.request/);
  expect(shell).toContain("send.type = disabled ? 'button' : 'submit'");
  expect(shell.match(/checkpointPath\(id\)\+'\/cancel'/g)).toHaveLength(1);
 });
});
