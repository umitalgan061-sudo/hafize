import {expect,it} from 'vitest';
import {groupValues,inspectPatch,numericColumns,parseCsv,parseTableNumber} from './file-analysis.ts';
it('handles multiline CSV, Turkish decimals and missing values',()=>{
  const rows=parseCsv('ilçe;bedel\n"Yeni;\nmahalle";3,5\n"Yeni;\nmahalle";2,5\nA;boş',';');
  expect(groupValues(rows,0,1,true)).toEqual({groups:[['Yeni;\nmahalle',{count:2,total:6}]],skipped:1});
  expect(()=>parseCsv('a,b\n"broken,3',',')).toThrow();
});
it('counts hunk lines and preserves the path for deletions',()=>{
  expect(inspectPatch('--- a/foo\n+++ b/foo\n@@ -8,2 +8,2 @@\n context\n-old\n+// TODO test\n--- a/bar\n+++ /dev/null\n@@ -1 +0,0 @@\n-x')).toEqual([
    {path:'foo',added:1,removed:1,notes:['L9 // TODO test']},{path:'bar',added:0,removed:1,notes:[]}
  ]);
});
it('reads Turkish and English thousands separators without guessing ungrouped dots',()=>{
  expect(parseTableNumber('1.234,5',true)).toBe(1234.5);
  expect(parseTableNumber('920.890',true)).toBe(920890);
  expect(parseTableNumber(' 12,5 ',true)).toBe(12.5);
  expect(parseTableNumber('1.5',true)).toBeNull();
  expect(parseTableNumber('1,234.5',false)).toBe(1234.5);
  expect(parseTableNumber('12,5',false)).toBeNull();
  expect(parseTableNumber('',true)).toBeNull();
  expect(parseTableNumber('boş',true)).toBeNull();
  const rows=parseCsv('İlçe;Nüfus;Alan\nÇankaya;920.890;268,5\nKeçiören;938.568;190,1\nYenimahalle;700.000;\nMamak;676.000;300',';');
  expect(numericColumns(rows,true)).toEqual([1,2]);
  expect(groupValues(rows,0,1,true).groups[0]).toEqual(['Keçiören',{count:1,total:938568}]);
});
