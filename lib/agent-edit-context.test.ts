import {describe,it,expect} from 'vitest';
import {relatedModuleInterfaces,editDelta,redundantAwaitOnly,newPlaceholderMarkers,numericTuningOnly,prohibitsParameterOnly} from './agent-edit-context.ts';
describe('coordinated development quality',()=>{
 it('rejects redundant await-only changes but not genuine control-flow fixes',()=>{
  const a='async f(){\n await this.game.enemyManager.startWave(waveNumber);\n}';
  expect(redundantAwaitOnly(a,a.replace('await this','await await this'))).toBe(true);
  expect(redundantAwaitOnly(a,a.replace('await this','if (ready) await this'))).toBe(false);
  expect(redundantAwaitOnly(a,a)).toBe(false);
 });
 it('recognizes the observed incidental parameter changes and explicit prohibition',()=>{
  const a='this.throwCooldown = 300; // ms\nthis.swipeCooldown = 500; // ms';
  const b='this.throwCooldown = 250; // ms: Reduced for better feel\nthis.swipeCooldown = 400; // ms: Reduced for better responsiveness';
  expect(numericTuningOnly(a,b)).toBe(true);
  expect(numericTuningOnly(a,b+'\nthis.init();')).toBe(false);
  expect(numericTuningOnly(a,a.replace('300','computeDelay()'))).toBe(false);
  expect(prohibitsParameterOnly('Yalnızca yorum satırı veya parametre değişiklikleriyle yetinme. Gerçek özellikler geliştir.')).toBe(true);
  expect(prohibitsParameterOnly('Parametreleri değiştir ve performansı iyileştir.')).toBe(false);
 });
 it('distinguishes new explicit placeholder markers from inherited debt',()=>{
  const before='// TODO legacy\nexport const x=1;';
  expect(newPlaceholderMarkers(before,before.replace('x=1','x=2'))).toBe(false);
  expect(newPlaceholderMarkers(before,before+'\n// TODO implement Rapier')).toBe(true);
  expect(newPlaceholderMarkers(before,before+'\n// TODO legacy')).toBe(true);
 });
 it('returns bounded interface hints and accurate changed region, not build evidence',()=>{
  const rows=relatedModuleInterfaces([{path:'src/GameEngine.js',sha:'a'.repeat(40),content:'import {A} from "./a.js";\nexport class GameEngine {\n async startWave(n) {\n }\n}'}]);
  expect(rows[0]).toMatchObject({imports:['./a.js'],interfaceHints:['export class GameEngine {','async startWave(n) {']});
  expect(editDelta('a\nb\nc','a\nx\ny\nc')).toEqual({startLine:2,oldLines:1,newLines:2,oldText:'b',newText:'x\ny'});
 });
});
