import {expect,it} from 'vitest';
import {analyticsWindow, summarizeSample, eventFilter, DAY} from './admin-analytics.ts';
it('builds fourteen disjoint UTC days ending today',()=>{
 const now=Date.UTC(2026,11,3,9,15),w=analyticsWindow(now);
 expect(w).toHaveLength(14);expect(w[13].start).toBe(Date.UTC(2026,11,3));
 for(let i=1;i<w.length;i++){expect(w[i].start).toBe(w[i-1].end+1);expect(w[i].end-w[i].start+1).toBe(DAY);}
});
it('summarizes errors, event types and measured latency without identity',()=>{
 const d=summarizeSample([{status:200,ms:10,event:'chat'},{status:403,ms:20,event:'api'},{status:503,ms:90,event:'chat'},{status:303,ms:0,event:'login'}]);
 expect(d).toEqual({sampleSize:4,success:2,clientErrors:1,serverErrors:1,types:{chat:2,api:1,login:1},measured:3,medianMs:20,p95Ms:90});
 expect(summarizeSample([]).medianMs).toBeNull();
});
it('accepts only bounded event filters',()=>{
 expect(eventFilter(new URLSearchParams('days=7&status=5xx&event=chat'))).toEqual({days:7,category:5,type:'chat'});
 expect(eventFilter(new URLSearchParams('days=999&status=bad&event=unknown'))).toEqual({days:30,category:0,type:''});
});
