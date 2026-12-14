import {it,expect} from 'vitest';
import {PUBLIC_MODEL_CATALOG,publicModelInventory,PUBLIC_CATALOG_METADATA} from './nvidia-public-inventory.ts';
it('retains the operator supplied catalog without fabricating endpoint identifiers or access',()=>{
 expect(PUBLIC_MODEL_CATALOG).toHaveLength(95);expect(PUBLIC_MODEL_CATALOG.filter(r=>r.freeEndpoint)).toHaveLength(34);expect(PUBLIC_MODEL_CATALOG.filter(r=>r.downloadable)).toHaveLength(76);expect(new Set(PUBLIC_MODEL_CATALOG.map(r=>r.publisher+'/'+r.name)).size).toBe(95);
 expect(PUBLIC_CATALOG_METADATA.reportedTotal).toBe(95);
 const inventory=publicModelInventory(['thinkingmachines/inkling-2-mini'],['nvidia/nemotron-3.5-embed-8b'],[],[]);
 expect(inventory.find(r=>r.name==='Inkling 2 Mini')).toMatchObject({configured:true,evidence:'untested',cost:'unknown'});
 expect(inventory.find(r=>r.name==='nemotron-3.5-embed-8b')).toMatchObject({configured:true});
 expect(inventory.find(r=>r.name==='Kumo Tabular')).toMatchObject({apiId:null,configured:false});
 expect(inventory.every(r=>r.evidence==='untested')).toBe(true);
});

it('distinguishes changed badges and announced retirement from actual access',()=>{expect(PUBLIC_MODEL_CATALOG.find(r=>r.name==='nemotron-3.5-embed-8b')).toMatchObject({freeEndpoint:false,downloadable:true});expect(PUBLIC_MODEL_CATALOG.find(r=>r.name==='Mistral Large 4')).toMatchObject({lifecycle:'deprecation_announced'});expect(PUBLIC_MODEL_CATALOG.find(r=>r.name==='Perplexity Decider v1.3')).toMatchObject({freeEndpoint:true,apiId:null});});
