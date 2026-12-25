import {describe,expect,it} from 'vitest';
import {getFreeLlmProviderDirectoryStatus,FREE_LLM_PROVIDER_DIRECTORY_MAX_AGE_MS} from './free-llm-provider-directory.ts';
import {FREE_LLM_PROVIDER_DIRECTORY_SNAPSHOT as snapshot} from './free-llm-provider-directory-data.ts';
describe('FreeLLM organization provider directory',()=>{
 it('reflects upstream metadata without making it a routing source',()=>{
  const snapshotTime=Date.parse(snapshot.catalog_updated_at+'T00:00:00.000Z');
  const status=getFreeLlmProviderDirectoryStatus(snapshotTime);
  expect(status).toMatchObject({source:'open-free-llm-api/awesome-freellm-apis/status.json',catalogUpdatedAt:snapshot.catalog_updated_at,freshness:'fresh',summary:{...snapshot.summary},integratedProviders:16,metadataOnlyProviders:3});
  expect(status.providers.find(p=>p.slug==='opencode')).toMatchObject({integration:'free-fallback-adapter',adapterId:'opencode-zen'});
  expect(status.providers.find(p=>p.slug==='nvidia-nim')).toMatchObject({integration:'existing-provider',adapterId:'nvidia'});
  expect(status.providers.find(p=>p.slug==='perch-ai')).toMatchObject({integration:'no-public-free-api',adapterId:null});
  expect(status.providers.find(p=>p.slug==='mistral-ai')).toMatchObject({integration:'credits-or-promotion',adapterId:null});
 });
 it('marks stale and future snapshots instead of asserting live entitlement',()=>{
  const updated=Date.parse(snapshot.catalog_updated_at+'T00:00:00.000Z');
  expect(getFreeLlmProviderDirectoryStatus(updated+FREE_LLM_PROVIDER_DIRECTORY_MAX_AGE_MS+1).freshness).toBe('stale');
  expect(getFreeLlmProviderDirectoryStatus(updated-1).freshness).toBe('invalid');
 });
});
