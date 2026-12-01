import {describe,it,expect} from 'vitest';
import {okurFiles,okurPack,verifyOkurAsset} from './okur-pack.ts';
import {zerrePack} from './zerre-pack.ts';
describe('Okur Turkish voice pack',()=>{
  it('preserves distinct voice packs and exact immutable assets',()=>{
    expect(okurPack.key).not.toBe(zerrePack.key);
    expect(okurPack.speakers).toBe(1);
    expect(okurPack.size).toBe(24489685);
    expect(okurFiles).toHaveLength(4);
    expect(okurPack.url).toContain('/resolve/4556cb4/');
    expect(zerrePack.speakers).toBe(2);
  });
  it('rejects truncated and tampered assets',async()=>{
    const bytes=new TextEncoder().encode('abc').buffer;
    await expect(verifyOkurAsset('text.ba7816bf8f01.onnx',3,bytes)).resolves.toBeUndefined();
    await expect(verifyOkurAsset('text.ba7816bf8f01.onnx',4,bytes)).rejects.toThrow('VOICE_DOWNLOAD_INCOMPLETE');
    await expect(verifyOkurAsset('text.000000000000.onnx',3,bytes)).rejects.toThrow('VOICE_ASSET_INTEGRITY');
  });
});
