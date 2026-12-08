import {it,expect,vi} from 'vitest';
import {createNightlyMaintenanceStatus,maintenanceRun,nextMaintenanceAt} from './nightly-maintenance-status.ts';
const row={id:42,head_sha:'a'.repeat(40),head_branch:'main',status:'completed',conclusion:'success',created_at:'2026-12-08T01:00:00Z',updated_at:'2026-12-08T01:10:00Z',event:'schedule'};
it('calculates 04:00 Istanbul independent of server timezone',()=>{
 expect(nextMaintenanceAt(Date.parse('2026-12-08T00:59:59Z'))).toBe('2026-12-08T01:00:00.000Z');
 expect(nextMaintenanceAt(Date.parse('2026-12-08T01:00:00Z'))).toBe('2026-12-09T01:00:00.000Z');
});
it('rejects untrusted run IDs, foreign branches and invalid SHAs',()=>{
 expect(maintenanceRun({...row,html_url:'https://evil.example'})).toMatchObject({url:'https://github.com/umitalgan061-sudo/hafize/actions/runs/42'});
 for(const v of [{...row,id:-1},{...row,head_sha:'oops'},{...row,head_branch:'feature'},{...row,status:'fake'}])expect(maintenanceRun(v)).toBeNull();
});
it('coalesces refreshes and never treats unavailable or skipped work as successful repairs',async()=>{
 const send=vi.fn<typeof fetch>().mockImplementation(async url=>String(url).includes('quality.yml')?Response.json({workflow_runs:[row]}):new Response(null,{status:403}));
 const status=createNightlyMaintenanceStatus(send,()=>Date.parse('2026-12-08T02:00:00Z'));
 const [a,b]=await Promise.all([status(),status()]);
 expect(a).toEqual(b);expect(send).toHaveBeenCalledTimes(2);
 expect(a.audit.run?.conclusion).toBe('success');expect(a.release).toEqual({available:false,run:null});expect(a.nativeRepair).toBe(false);
});
