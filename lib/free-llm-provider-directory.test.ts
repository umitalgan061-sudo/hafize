import {describe,expect,it} from 'vitest';
import {getFreeLlmProviderDirectoryStatus,FREE_LLM_PROVIDER_DIRECTORY_MAX_AGE_MS} from './free-llm-provider-directory.ts';
describe('FreeLLM organization provider directory',()=>{
 it('reflects upstream metadata without making it a routing source',()=>{
  const status=getFreeLlmProviderDirectoryStatus(Date.parse('2026-12-24T00:00:00.000Z'));
  expect(status).toMatchObject({source:'open-free-llm-api/awesome-freellm-apis/status.json',catalogUpdatedAt:'2026-12-23',freshness:'fresh',summary:{total_providers:23,operational:23,degraded:0,offline:0,total_free_models:302},integratedProviders:16,metadataOnlyProviders:3});
  expect(status.providers.find(p=>p.slug==='opencode')).toMatchObject({integration:'free-fallback-adapter',adapterId:'opencode-zen'});
  expect(status.providers.find(p=>p.slug==='nvidia-nim')).toMatchObject({integration:'existing-provider',adapterId:'nvidia'});
  expect(status.providers.find(p=>p.slug==='perch-ai')).toMatchObject({integration:'no-public-free-api',adapterId:null});
  expect(status.providers.find(p=>p.slug==='mistral-ai')).toMatchObject({integration:'credits-or-promotion',adapterId:null});
 });
 it('marks stale and future snapshots instead of asserting live entitlement',()=>{
  const updated=Date.parse('2026-12-23T00:00:00.000Z');
  expect(getFreeLlmProviderDirectoryStatus(updated+FREE_LLM_PROVIDER_DIRECTORY_MAX_AGE_MS+1).freshness).toBe('stale');
  expect(getFreeLlmProviderDirectoryStatus(updated-1).freshness).toBe('invalid');
 });
});
