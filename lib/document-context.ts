import {tokenize} from './memory-backend.ts';
/** Local bounded selection; never sends an attachment to an additional provider.
 * Offsets are UTF-16 character positions, not PDF pages. The full source stays stored.
 * Scan in fixed chunks instead of materializing a second copy of a large document. */
export function selectDocumentContext(content:string,question:string,budget:number,signal?:AbortSignal){
 const cap=Math.max(0,Math.floor(budget)||0);
 signal?.throwIfAborted();
 if(content.length<=cap)return {text:content,selectedChars:content.length,complete:true,ranges:content.length?[{start:0,end:content.length}]:[]};
 if(cap<256)return {text:'',selectedChars:0,complete:false,ranges:[]};
 const terms=new Set(tokenize(question.slice(0,4000)));
 const block=Math.min(2000,Math.max(256,Math.floor(cap/4)));
 const maxRanges=Math.max(2,Math.floor(cap/(block+100)));
 type Candidate={start:number;end:number;score:number};
 const best:Candidate[]=[];
 for(let start=block;start<content.length-block;start+=block){
  signal?.throwIfAborted();
  const end=Math.min(start+block,content.length);
  const score=terms.size?tokenize(content.slice(start,end)).filter(term=>terms.has(term)).length:0;
  if(!score)continue;
  if(best.length<maxRanges||score>best[best.length-1]!.score){
   best.push({start,end,score});best.sort((a,b)=>b.score-a.score||a.start-b.start);if(best.length>maxRanges)best.pop();
  }
 }
 const chosen=new Map<number,Candidate>();
 const add=(start:number,end:number)=>chosen.set(start,{start,end,score:0});
 add(0,Math.min(block,content.length));
 const tail=Math.max(block,Math.floor((content.length-1)/block)*block);add(tail,content.length);
 for(const c of best){if(chosen.size>=maxRanges)break;chosen.set(c.start,c);}
 // If the query has no lexical matches, distribute remaining slots throughout the file.
 for(let i=1;chosen.size<maxRanges&&i<maxRanges;i++){const start=Math.floor((content.length-block)*i/maxRanges/block)*block;if(start>0&&start<tail&&!chosen.has(start))add(start,Math.min(start+block,content.length));}
 const ranges:{start:number;end:number}[]=[];const pieces:string[]=[];let used=0,selectedChars=0;
 for(const c of [...chosen.values()].sort((a,b)=>a.start-b.start)){
  const label='[Karakter '+(c.start+1)+'–'+c.end+']\n';const separator=pieces.length?'\n…\n':'';
  const available=cap-used-label.length-separator.length;if(available<=0)break;
  const end=Math.min(c.end,c.start+available);if(end<=c.start)break;
  const actualLabel='[Karakter '+(c.start+1)+'–'+end+']\n';const piece=separator+actualLabel+content.slice(c.start,end);
  if(used+piece.length>cap)break;pieces.push(piece);used+=piece.length;selectedChars+=end-c.start;ranges.push({start:c.start,end});
 }
 return {text:pieces.join(''),selectedChars,complete:false,ranges};
}
