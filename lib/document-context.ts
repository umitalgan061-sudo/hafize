import {searchTokens as tokenize} from './memory-backend.ts';
// searchTokens adds rough Turkish roots, so "ağacın" in a question finds "ağaç" in the document.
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
 // One pass records which question terms each block holds; rare terms then
 // weigh more (IDF), so a word that appears on every page cannot outrank the
 // block that holds the specific terms of the question.
 const hits:{start:number;end:number;terms:string[]}[]=[];
 const blockFrequency=new Map<string,number>();
 let blocks=0;
 for(let start=block;start<content.length-block;start+=block){
  signal?.throwIfAborted();
  blocks+=1;
  if(!terms.size)continue;
  const end=Math.min(start+block,content.length);
  const found=tokenize(content.slice(start,end)).filter(term=>terms.has(term));
  if(!found.length)continue;
  for(const term of found)blockFrequency.set(term,(blockFrequency.get(term)??0)+1);
  hits.push({start,end,terms:found});
 }
 const weight=(term:string)=>{const df=blockFrequency.get(term)??0;return Math.log(1+(blocks-df+0.5)/(df+0.5));};
 const best:Candidate[]=hits.map(({start,end,terms:found})=>({start,end,score:found.reduce((sum,term)=>sum+weight(term),0)}))
  .sort((a,b)=>b.score-a.score||a.start-b.start).slice(0,maxRanges);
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
