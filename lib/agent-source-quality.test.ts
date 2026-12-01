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
  expect(await inspectAgentSource('src/config.ts','export const a: number = 1')).toBe('valid');
 });
});

it('checks supported TypeScript syntax without executing source or claiming type checking',async()=>{
 expect(await inspectAgentSource('src/app.ts','export const a: number = ;')).toBe('invalid');
 expect(await inspectAgentSource('src/app.mts','import type {X} from "./missing.ts"; throw new Error("not executed");')).toBe('valid');
 expect(await inspectAgentSource('src/app.ts','enum State { Ready }')).toBe('not_checked');
 expect(await inspectAgentSource('src/app.tsx','const x = <div/>')).toBe('not_checked');
 expect(await inspectAgentSource('package-lock.json','{"lockfileVersion":3}')).toBe('valid');
 expect(await inspectAgentSource('npm-shrinkwrap.json','{"broken":}')).toBe('invalid');
 expect(await inspectAgentSource('src/app.js','x'.repeat(256*1024+1))).toBe('invalid');
});

it('checks Python syntax and concrete undefined names without executing imports or source',async()=>{
 expect(await inspectAgentSource('app.py','from tkinter import ttk\nclass App:\n    def show(self):\n        return ttk.Button(None)\n')).toBe('valid');
 expect(await inspectAgentSource('app.py','from tkinter import ttk\nclass App:\n    def show(self):\n        return tty.Button(None)\n')).toBe('invalid');
 expect(await inspectAgentSource('app.py','def work():\n    executable = "test"\n    return exe\n')).toBe('invalid');
 expect(await inspectAgentSource('app.py','def work():\n    return (\n')).toBe('invalid');
 expect(await inspectAgentSource('app.py','import missing_external_module\nraise RuntimeError("must never run")\n')).toBe('valid');
 expect(await inspectAgentSource('app.py','def work(x):\n    return x + 1\n')).toBe('valid');
 expect(await inspectAgentSource('app.py','x'.repeat(256*1024+1))).toBe('invalid');
});
