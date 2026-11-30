import {describe,it,expect} from 'vitest';
import {inspectAgentSource} from './agent-source-quality.ts';
describe('agent source quality checks',()=>{
 it('accepts valid ESM and CommonJS but rejects await in non-async methods',async()=>{
  expect(await inspectAgentSource('src/ar/ARManager.js','export class ARManager { async setVideoStream(s) { await s.play(); } }')).toBe('valid');
  expect(await inspectAgentSource('src/ar/ARManager.js','export class ARManager { setVideoStream(s) { await s.play(); } }')).toBe('invalid');
  expect(await inspectAgentSource('src/index.mjs','import { missing } from "./nonexistent.mjs"; throw new Error("must not execute");')).toBe('valid');
  expect(await inspectAgentSource('src/index.cjs','module.exports = {a:1};')).toBe('valid');
  expect(await inspectAgentSource('src/index.cjs','export const x = 1;')).toBe('invalid');
 });
 it('rejects malformed manifests but leaves unsupported file formats to their own CI',async()=>{
  expect(await inspectAgentSource('game/package.json','{"name":"game"}')).toBe('valid');
  expect(await inspectAgentSource('game/package.json','{"name":}')).toBe('invalid');
  expect(await inspectAgentSource('game/package.json','[]')).toBe('invalid');
  expect(await inspectAgentSource('src/config.ts','export const a: number = 1')).toBe('not_checked');
 });
});
