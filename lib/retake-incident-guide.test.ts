import { describe, expect, it } from 'vitest';
import { ownerProjectDefaultContext, retakeSourcePathAllowed } from './owner-project-catalog.ts';
describe('Retake runtime incident expertise', () => {
  it('injects the diagnostic workflow for short Turkish incident requests', () => {
    const prompt=ownerProjectDefaultContext("Retake'de bir sorun var",true,true);
    for(const evidence of ['Failed to fetch','/health','nvidia-smi','0xC0000409','no-op','abstain','quality_revision','CI']) expect(prompt).toContain(evidence);
    expect(prompt).toContain('aynı POST');
  });
  it('respects owner scope, unrelated projects and read-only requests', () => {
    expect(ownerProjectDefaultContext("Retake'de sorun var",false,true)).toBe('');
    expect(ownerProjectDefaultContext('Kale Muhafızı AR',true,true)).not.toContain('Retake uzman teşhis');
    expect(ownerProjectDefaultContext('Retake',true,false)).toContain('araçsızdır');
    expect(ownerProjectDefaultContext('Retake',true,true)).toContain('yazma yok');
    expect(retakeSourcePathAllowed('tools/facefusion_local_server.py')).toBe(false);
  });
});
