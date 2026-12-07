import {it,expect,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {retakePublishedTargets,verifyRetakePublishedFiles} from './retake-published-proof.ts';
const repository='umitalgan061-sudo/retake',branch='hafize/auto-release';
const source='export const x=42;\n',sha=createHash('sha1').update('blob '+Buffer.byteLength(source)+'\0').update(source).digest('hex');
const file={tool:'github_develop',kind:'file' as const,line:'verified',repository,branch,path:'src/engine.js',blobSha:sha,commitSha:'a'.repeat(40)};
it('builds only exact scoped verified source targets',()=>{
 expect(retakePublishedTargets([file,{...file,branch:'other'}],branch)).toEqual([{path:file.path,sha}]);
 expect(retakePublishedTargets([{...file,path:'../private.js'}],branch)).toEqual([]);
 expect(retakePublishedTargets([{...file,path:'worker/index.js'}],branch)).toEqual([]);
});
it('polls real public source bytes until the changed blob matches',async()=>{
 const send=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('old')).mockResolvedValueOnce(new Response(source));
 const result=await verifyRetakePublishedFiles(retakePublishedTargets([file],branch),new AbortController().signal,{send,attempts:2,pause:async()=>{}});
 expect(result).toEqual({verified:true,expected:1,matched:1});
 expect(send.mock.calls[0]?.[0]).toMatch(/^https:\/\/retake06-ua\.web\.app\/src\/engine\.js\?hafize_verify=/);
 expect(send.mock.calls[0]?.[1]?.redirect).toBe('error');
});
it('never accepts HTML fallback, invalid target, oversized response or cancellation',async()=>{
 const send=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('<html>fallback</html>')).mockResolvedValueOnce(new Response('a'.repeat(100000)));
 const sig=new AbortController();
 expect(await verifyRetakePublishedFiles([{path:'src/engine.js',sha}],sig.signal,{send,attempts:2,pause:async()=>{}})).toEqual({verified:false,expected:1,matched:0});
 expect(await verifyRetakePublishedFiles([{path:'../../x.js',sha}],sig.signal,{send,attempts:1})).toMatchObject({verified:false});
 sig.abort();
 expect(await verifyRetakePublishedFiles([{path:'src/engine.js',sha}],sig.signal,{send,attempts:1})).toMatchObject({verified:false});
 expect(send).toHaveBeenCalledTimes(2);
});
