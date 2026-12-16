/** Fixed synthetic diagnostic, never receives customer text.
 * https://build.nvidia.com/fastino/gliner2-pii/apireference
 * Span objects follow the upstream GLiNER2 extraction contract.
 * Real hosted inner response still requires an actual access/contract check. */
export const GLINER2_MODEL='fastino/gliner2-pii';
export const GLINER2_FIXTURE='Synthetic example: Email jane@example.com or call +1 202-555-0142. A blue box contains three balls.';
const expected={email:'jane@example.com',phone_number:'+1 202-555-0142'} as const;
export function gliner2ProbePayload(){
 return {model:GLINER2_MODEL,messages:[{role:'user',content:GLINER2_FIXTURE}],labels:Object.keys(expected),threshold:0.3,flat_ner:true,stream:false};
}
const object=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
export function validateGliner2Probe(value:unknown){
 const fail=():never=>{throw Error('MODEL_LAB_INVALID_GLINER2_RESPONSE');};
 const data=object(value);
 if(!data||data.model!==GLINER2_MODEL||!Array.isArray(data.choices)||data.choices.length!==1)return fail();
 const choice=object(data.choices[0]),message=object(choice?.message);
 if(!choice||choice.finish_reason!=='stop'||message?.role!=='assistant'||typeof message.content!=='string'||message.content.length>16000)return fail();
 let result:Record<string,unknown>|null;
 try{result=object(JSON.parse(message.content));}catch{return fail();}
 const entities=object(result?.entities);
 if(!entities||Object.keys(entities).some(key=>!Object.hasOwn(expected,key)))return fail();
 let matches=0,unexpected=0;
 for(const [label,text] of Object.entries(expected)){
   const rows=entities[label]??[];
   if(!Array.isArray(rows)||rows.length>32)return fail();
   let found=false;
   for(const raw of rows){
     const row=object(raw);
     if(!row||typeof row.text!=='string'||typeof row.start!=='number'||typeof row.end!=='number'||!Number.isSafeInteger(row.start)||!Number.isSafeInteger(row.end)||row.start<0||row.end<=row.start||row.end>GLINER2_FIXTURE.length||GLINER2_FIXTURE.slice(row.start,row.end)!==row.text||typeof row.confidence!=='number'||!Number.isFinite(row.confidence)||row.confidence<0||row.confidence>1)return fail();
     if(!found&&row.text===text&&row.start===GLINER2_FIXTURE.indexOf(text)&&row.confidence>=0.3){found=true;matches++;}else unexpected++;
   }
 }
 return {matches,unexpected,exact:matches===2&&unexpected===0};
}
