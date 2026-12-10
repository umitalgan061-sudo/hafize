import {it,expect,vi} from 'vitest';
import {createNightlyMaintenanceStatus,maintenanceRun,nextMaintenanceAt,maintenanceJobResults,maintenancePull} from './nightly-maintenance-status.ts';
const row={id:42,head_sha:'a'.repeat(40),head_branch:'main',status:'completed',conclusion:'success',created_at:'2026-12-08T01:00:00Z',updated_at:'2026-12-08T01:10:00Z',event:'schedule'};
const job=(name:string,conclusion='success')=>({name,status:'completed',conclusion,started_at:row.created_at});
const jobs=[job('Node 24.21.0'),job('Node 26.10.0'),job('Full regression suite'),job('Windows local Chromium startup'),job('nightly-release / release'),job('nightly-release / post-release-audit','skipped')];
it('calculates 04:00 Istanbul independent of server timezone',()=>{
 expect(nextMaintenanceAt(Date.parse('2026-12-08T00:59:59Z'))).toBe('2026-12-08T01:00:00.000Z');
 expect(nextMaintenanceAt(Date.parse('2026-12-08T01:00:00Z'))).toBe('2026-12-09T01:00:00.000Z');
});
it('rejects untrusted run IDs, foreign branches and invalid SHAs',()=>{
 expect(maintenanceRun({...row,html_url:'https://evil.example'})).toMatchObject({url:'https://github.com/umitalgan061-sudo/hafize/actions/runs/42'});
 for(const v of [{...row,id:-1},{...row,head_sha:'oops'},{...row,head_branch:'feature'},{...row,status:'fake'}])expect(maintenanceRun(v)).toBeNull();
});
it('separates CI, release and post-audit; never infers post-audit success from the workflow conclusion',()=>{
 const result=maintenanceJobResults(maintenanceRun(row)!,jobs);
 expect(result.audit.run?.conclusion).toBe('success');
 expect(result.release.run?.conclusion).toBe('success');
 expect(result.postAudit.run?.conclusion).toBe('skipped');
 expect(maintenanceJobResults(maintenanceRun(row)!,[]).postAudit.run).toBeNull();
 expect(maintenanceJobResults(maintenanceRun(row)!,[...jobs.slice(0,2),job('Full regression suite','failure'),job('Windows local Chromium startup')]).audit.run?.conclusion).toBe('failure');
});
it('accepts only first-party nightly PRs, not general development or untrusted links',()=>{
 const p={number:2,head:{ref:'hafize/nightly-20261209-fix',sha:'b'.repeat(40),repo:{full_name:'umitalgan061-sudo/hafize'}},base:{ref:'main'},state:'closed',merged_at:row.created_at,merge_commit_sha:'c'.repeat(40)};
 expect(maintenancePull(p)).toMatchObject({number:2,state:'merged',merged:true});
 expect(maintenancePull({...p,head:{...p.head,ref:'other'}})).toBeNull();
 expect(maintenancePull({...p,head:{...p.head,repo:{full_name:'other/repo'}}})).toBeNull();
});
it('coalesces refreshes and reports unavailable jobs and repairs without false success',async()=>{
 const send=vi.fn<typeof fetch>().mockImplementation(async url=>String(url).includes('quality.yml')?Response.json({workflow_runs:[row]}):String(url).includes('/jobs?')?Response.json({jobs}):new Response(null,{status:403}));
 const status=createNightlyMaintenanceStatus(send,()=>Date.parse('2026-12-08T02:00:00Z'));
 const [a,b]=await Promise.all([status(),status()]);
 expect(a).toEqual(b);expect(send).toHaveBeenCalledTimes(3);
 expect(a.audit.run?.conclusion).toBe('success');expect(a.postAudit.run?.conclusion).toBe('skipped');expect(a.repair).toEqual({available:false,pull:null});expect(a.nativeRepair).toBe(false);
});

it('does not report a complete audit if the Windows check is missing or failed',()=>{const run=maintenanceRun(row)!;expect(maintenanceJobResults(run,jobs.filter(j=>j.name!=='Windows local Chromium startup')).audit.run).toBeNull();expect(maintenanceJobResults(run,jobs.map(j=>j.name==='Windows local Chromium startup'?job(j.name,'failure'):j)).audit.run?.conclusion).toBe('failure');});

it('retains prior evidence without marking failed refresh successful and retries promptly',async()=>{
 let clock=Date.parse('2026-12-08T02:00:00Z');let offline=false;
 const send=vi.fn<typeof fetch>().mockImplementation(async url=>offline?new Response(null,{status:503}):String(url).includes('quality.yml')?Response.json({workflow_runs:[row]}):String(url).includes('/jobs?')?Response.json({jobs}):Response.json([]));
 const status=createNightlyMaintenanceStatus(send,()=>clock);
 const first=await status();expect(first.lastVerified.audit?.value.run?.id).toBe(42);
 offline=true;clock+=300001;const failed=await status();expect(failed.audit.available).toBe(false);expect(failed.lastVerified.audit?.observedAt).toBe(first.observedAt);
 offline=false;clock+=15001;const recovered=await status();expect(recovered.audit.run?.id).toBe(42);expect(recovered.lastVerified.audit?.observedAt).toBe(recovered.observedAt);
});

it('retains audit evidence even when PR endpoint is unavailable from the first refresh',async()=>{
 let clock=Date.parse('2026-12-08T02:00:00Z');let offline=false;
 const send=vi.fn<typeof fetch>().mockImplementation(async url=>offline?new Response(null,{status:503}):String(url).includes('quality.yml')?Response.json({workflow_runs:[row]}):String(url).includes('/jobs?')?Response.json({jobs}):new Response(null,{status:403}));
 const status=createNightlyMaintenanceStatus(send,()=>clock);
 expect((await status()).lastVerified.audit?.value.run?.id).toBe(42);
 offline=true;clock+=15001;
 const failed=await status();expect(failed.audit.available).toBe(false);expect(failed.lastVerified.audit?.value.run?.id).toBe(42);expect(failed.lastVerified.repair).toBeUndefined();
});

it('does not give older audit evidence a fresh timestamp when only repair status refreshes',async()=>{
 let clock=Date.parse('2026-12-08T02:00:00Z');let auditOffline=false;
 const send=vi.fn<typeof fetch>().mockImplementation(async url=>String(url).includes('quality.yml')?(auditOffline?new Response(null,{status:503}):Response.json({workflow_runs:[row]})):String(url).includes('/jobs?')?Response.json({jobs}):Response.json([]));
 const status=createNightlyMaintenanceStatus(send,()=>clock);
 const first=await status();auditOffline=true;clock+=300001;
 const failed=await status();expect(failed.audit.available).toBe(false);
 expect(failed.lastVerified.audit?.observedAt).toBe(first.observedAt);
 expect(failed.lastVerified.repair?.observedAt).toBe(failed.observedAt);
});
