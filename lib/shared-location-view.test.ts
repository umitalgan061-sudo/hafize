import {describe,it,expect} from 'vitest';
import {projectSharedLocation,SHARED_LOCATION_MAX_AGE_MS} from './shared-location-view.ts';
describe('shared location projection',()=>{
  const now=1800000000000;
  const row={loc_src:'precise',loc_at:now-1000,lat:39.9,lng:32.8,loc_acc:12,country:'TR'};
  it('keeps current explicitly shared coordinates',()=>expect(projectSharedLocation(row,now)).toEqual(row));
  it.each([{loc_at:now-SHARED_LOCATION_MAX_AGE_MS-1},{loc_at:now+1},{loc_src:'ip'},{lat:91},{lng:Infinity},{lat:null},{loc_at:0}])('redacts invalid and expired fixes: %j',patch=>{
    expect(projectSharedLocation({...row,...patch},now)).toMatchObject({lat:null,lng:null,loc_at:0,loc_acc:null,loc_src:'',country:'TR'});
  });
});
