import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';

// Fixed source labels only: never retain keys, URLs, tokens or command payloads.
const sources=new Set(['schedules','proactive-watches','avatar','accounts','chat','agent','media','documents','connector-owner','other']);
export interface UpstashUsageLedger {
  record(day:string,source:string,commands:number):void;
  read(day:string):{commands:number;monthCommands:number;bySource:Record<string,number>};
}
export function openUpstashUsageLedger(path:string){
  if(path!==':memory:')mkdirSync(dirname(path),{recursive:true});
  const db=new DatabaseSync(path);
  try{
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=1000; CREATE TABLE IF NOT EXISTS upstash_usage(day TEXT NOT NULL, source TEXT NOT NULL, commands INTEGER NOT NULL CHECK(commands>=0), PRIMARY KEY(day,source))');
    const add=db.prepare('INSERT INTO upstash_usage(day,source,commands) VALUES(?,?,?) ON CONFLICT(day,source) DO UPDATE SET commands=commands+excluded.commands');
    const daily=db.prepare('SELECT source,commands FROM upstash_usage WHERE day=? ORDER BY commands DESC');
    const month=db.prepare('SELECT COALESCE(SUM(commands),0) AS n FROM upstash_usage WHERE day>=? AND day<?');
    const dayCheck=(day:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||new Date(day+'T00:00:00Z').toISOString().slice(0,10)!==day)throw Error('UPSTASH_LEDGER_DAY');};
    return {
      record(day:string,source:string,commands:number){
        dayCheck(day);
        if(!Number.isSafeInteger(commands)||commands<1)throw Error('UPSTASH_LEDGER_COUNT');
        add.run(day,sources.has(source)?source:'other',commands);
      },
      read(day:string){
        dayCheck(day);
        const start=day.slice(0,7)+'-01',next=new Date(start+'T00:00:00Z');next.setUTCMonth(next.getUTCMonth()+1);
        const rows=daily.all(day) as {source:string;commands:number}[];
        const total=month.get(start,next.toISOString().slice(0,10)) as {n:number};
        return {commands:rows.reduce((sum,r)=>sum+r.commands,0),monthCommands:Number(total.n),bySource:Object.fromEntries(rows.map(r=>[r.source,r.commands]))};
      },
      close(){db.close();}
    };
  }catch(error){db.close();throw error;}
}
