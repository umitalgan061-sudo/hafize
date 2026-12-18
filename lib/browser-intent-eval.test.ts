import {describe,expect,it} from 'vitest';
import {readFileSync,readdirSync} from 'node:fs';
import {parseBrowserIntent} from '../public/typed/browser-panel-command.ts';

// Independent evaluation of the natural-language browser intent. The held-out
// sets are measured, never tuned on; the dev set may guide general fixes.
// Opening the browser for a chat sentence is the costly mistake, so it must
// not happen on any set; staying in the chat for a browser request is a miss.
const sets=readdirSync('tests/eval').filter(f=>/^browser-intent-.*\.json$/.test(f)).sort()
 .map(f=>({name:f,cases:(JSON.parse(readFileSync('tests/eval/'+f,'utf8')) as {cases:[string,string][]}).cases}));
const scope=(t:string)=>parseBrowserIntent(t)?.scope??'chat';

describe('browser intent evaluation sets',()=>{
 it('has a development set and at least two held-out sets with valid, unique sentences',()=>{
  expect(sets.map(s=>s.name)).toEqual(expect.arrayContaining(['browser-intent-dev.json','browser-intent-holdout.json','browser-intent-holdout-2.json','browser-intent-holdout-3.json']));
  const all=sets.flatMap(s=>s.cases);
  for(const [text,label] of all){expect(['site','web','page','chat'],text).toContain(label);expect(text.trim(),text).toBe(text);}
  expect(new Set(all.map(([t])=>t.toLocaleLowerCase('tr-TR'))).size).toBe(all.length);
 });
 it('shares no sentence with the unit tests',()=>{
  const unit=readFileSync('public/typed/browser-panel-command.test.ts','utf8');
  for(const [text] of sets.flatMap(s=>s.cases))expect(unit.includes(`'${text}'`)||unit.includes(`"${text}"`),text).toBe(false);
 });
 it.each(sets.map(s=>[s.name,s.cases] as const))('%s: never opens the browser for a chat sentence',(_name,cases)=>{
  expect(cases.filter(([t,want])=>want==='chat'&&scope(t)!=='chat').map(([t])=>t)).toEqual([]);
 });
 it.each(sets.map(s=>[s.name,s.cases] as const))('%s: at least 95% right',(_name,cases)=>{
  const right=cases.filter(([t,want])=>scope(t)===want).length;
  expect(right/cases.length).toBeGreaterThanOrEqual(0.95);
 });
});
