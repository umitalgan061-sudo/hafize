// Measures parseBrowserIntent on the evaluation sets in tests/eval and prints
// accuracy, wrong browser opens (chat sentences sent to the browser) and misses.
// Usage: node scripts/eval-browser-intent.mjs
import {readFileSync,readdirSync} from 'node:fs';
import {parseBrowserIntent} from '../public/typed/browser-panel-command.ts';
for(const name of readdirSync('tests/eval').filter(f=>/^browser-intent-.*\.json$/.test(f)).sort()){
 const {cases}=JSON.parse(readFileSync('tests/eval/'+name,'utf8'));
 let ok=0,falseOpen=0;const miss=[];
 for(const [text,want] of cases){const got=parseBrowserIntent(text)?.scope??'chat';if(got===want)ok++;else{miss.push(`  ${want} → ${got}: ${text}`);if(want==='chat')falseOpen++;}}
 console.log(`${name}: ${ok}/${cases.length} (%${(ok/cases.length*100).toFixed(1)}), yanlış tarayıcı açma ${falseOpen}`);
 for(const m of miss)console.log(m);
}
