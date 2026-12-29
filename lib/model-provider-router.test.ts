import { describe, expect, it } from 'vitest';
import { createModelProviderRouter, MODEL_PROVIDER_IDS } from './model-provider-router.ts';

describe('model provider router',()=>{
  it('uses NVIDIA by default and retains explicit provider IDs',async()=>{
    const router=createModelProviderRouter({nvidiaComplete:async()=> 'nvidia'});
    expect(MODEL_PROVIDER_IDS).toEqual(['nvidia','local','opencode-go','opencode-zen']);
    expect(router.resolve(undefined)).toBe('nvidia');
    expect(await router.complete({payload:{messages:[]}})).toEqual({provider:'nvidia',result:'nvidia'});
  });
  it('requires explicit enablement for local and OpenCode providers',()=>{
    const router=createModelProviderRouter({nvidiaComplete:async()=>'',localComplete:async()=>'',localEnabled:false});
    expect(()=>router.resolve('local')).toThrow('LOCAL_PROVIDER_NOT_ENABLED');
    expect(()=>router.resolve('opencode-go')).toThrow('OPENCODE_GO_NOT_CONFIGURED');
    expect(()=>router.resolve('opencode-zen')).toThrow('OPENCODE_ZEN_NOT_CONFIGURED');
  });
  it('routes explicit OpenCode providers without touching NVIDIA',async()=>{
    const calls:string[]=[];
    const router=createModelProviderRouter({
      nvidiaComplete:async()=>{calls.push('nvidia');return 'nvidia';},
      opencodeGoComplete:async()=>{calls.push('go');return 'go';},
      opencodeZenComplete:async()=>{calls.push('zen');return 'zen';},
      opencodeGoEnabled:true,opencodeZenEnabled:true
    });
    expect(await router.complete({provider:'opencode-go',payload:{model:'gpt-6'}})).toEqual({provider:'opencode-go',result:'go'});
    expect(await router.complete({provider:'opencode-zen',payload:{model:'claude'}})).toEqual({provider:'opencode-zen',result:'zen'});
    expect(calls).toEqual(['go','zen']);
  });
  it('prevents non-NVIDIA providers from receiving Hafize tool workloads',()=>{
    const router=createModelProviderRouter({
      nvidiaComplete:async()=>'',localComplete:async()=>'',
      opencodeGoComplete:async()=>'',
      localEnabled:true,opencodeGoEnabled:true
    });
    expect(()=>router.resolve('local',{toolsRequired:true})).toThrow('LOCAL_PROVIDER_TOOLS_UNSUPPORTED');
    expect(()=>router.resolve('opencode-go',{toolsRequired:true})).toThrow('REMOTE_PROVIDER_TOOLS_UNSUPPORTED');
  });
});
