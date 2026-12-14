import {describe,it,expect} from 'vitest';
import {screenCaptureScope,validScreenCaptureId} from './screen-capture-scope.ts';
const a='f0f06e32-a403-41b0-8de3-e3a8f6063632',b='f0f06e32-a403-41b0-8de3-e3a8f6063633';
describe('capture context isolation',()=>{
 it('rejects absent, malformed and non-v4 identifiers or incomplete authentication',()=>{
   for(const value of [null,undefined,'',{},'../../x','f0f06e32-a403-11b0-8de3-e3a8f6063632','x'.repeat(500)])expect(validScreenCaptureId(value)).toBe(false);
   expect(screenCaptureScope('owner','',a)).toBeNull();
   expect(screenCaptureScope('', 'session', a)).toBeNull();
 });
 it('isolates accounts, device sessions and captures even in one session',()=>{
   const scopes=[screenCaptureScope('owner','session',a),screenCaptureScope('owner','session',b),screenCaptureScope('owner','other',a),screenCaptureScope('other','session',a)];
   expect(scopes.every(Boolean)).toBe(true);expect(new Set(scopes).size).toBe(4);
   expect(screenCaptureScope('a:b','c',a)).not.toBe(screenCaptureScope('a','b:c',a));
 });
});
