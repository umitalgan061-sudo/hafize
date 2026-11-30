/** Original low-poly anatomical models, in a common right-handed view space.
 * z points toward the viewer, y points down. Every articulated part has its
 * own pivot; the renderer projects its actual vertices, not a distorted image.
 */
export type Vec=[number,number,number];
export type Ring=[y:number,cx:number,cz:number,rx:number,rz:number];
export type Joint='body'|'head'|'earL'|'earR'|'wingL'|'wingR'|'legL'|'legR'|'jaw'|'throat'|'eye'|'tail'|'rearL'|'rearR'|'pawL'|'pawR'|'chest';
export type Material='fur'|'shell'|'feather'|'skin'|'muzzle'|'eye'|'nose';
export type Part={rings:Ring[];joint:Joint;pivot:Vec;material:Material;segments:number};
export type Detail={points:Vec[];joint:Joint;pivot:Vec;kind:'warm'|'cool'|'stripe'|'whisker'|'eye';};
export type AnimalModel={parts:Part[];details:Detail[];breath:number;turn:number;tempo:number;frameWidth?:number};
const V=(x:number,y:number,z:number):Vec=>[x,y,z];
const center=V(0,0,0);
function loft(rings:Ring[],material:Material='fur',joint:Joint='body',pivot:Vec=center,segments=18):Part{return {rings,joint,pivot,material,segments};}
function ell(x:number,y:number,z:number,rx:number,ry:number,rz:number,material:Material='fur',joint:Joint='body',pivot:Vec=center,steps=9,segments=18):Part{
 return loft(Array.from({length:steps+1},(_,i)=>{const t=i*Math.PI/steps,s=Math.max(.008,Math.sin(t));return [y-ry*Math.cos(t),x,z,rx*s,rz*s];}),material,joint,pivot,segments);
}
const line=(points:Vec[],kind:Detail['kind']='warm',joint:Joint='body',pivot:Vec=center):Detail=>({points,kind,joint,pivot});
function mirrored(points:Vec[],kind:Detail['kind']='warm',joint:Joint='body'):Detail[]{return [line(points,kind,joint,joint==='head'?V(0,.35,0):center),line(points.map(([x,y,z])=>[-x,y,z]),kind,joint,joint==='head'?V(0,.35,0):center)];}
function eyes(x:number,y:number,z:number,r:number,ry=r):Part[]{
 return [-1,1].flatMap(s=>[ell(s*x,y,z,r,ry,r*.37,'eye','eye',V(s*x,y,z),6,14),ell(s*x,y,z+r*.38,r*.34,ry*.64,r*.13,'nose','eye',V(s*x,y,z),5,10)]);
}
function mammal(kind:'tiger'|'british_cat'|'doberman'|'fox'|'owl'):AnimalModel{
 const cat=kind==='british_cat',tiger=kind==='tiger',dog=kind==='doberman',fox=kind==='fox',owl=kind==='owl';
 const wide=cat?.72:tiger?.73:dog?.49:fox?.59:.66;
 const parts:Part[]= [
  loft([[.28,0,-.10,wide*.47,.27],[.43,0,-.12,wide*.63,.31],[.62,0,-.15,wide*.87,.36],[.82,0,-.18,wide,.33],[.91,0,-.18,wide*.89,.17]],'fur','body',center,24),
  loft([[-.70,0,-.03,.05,.04],[-.65,0,-.02,wide*.54,.23],[-.53,0,0,wide*.88,.36],[-.34,0,0,wide,.43],[-.10,0,.04,wide*.96,.46],[.13,0,.035,wide*(dog?.68:.91),.44],[.36,0,.02,wide*(dog?.51:.66),.32],[.52,0,-.01,.09,.09]],'fur','head',V(0,.35,0),24)
 ];
 for(const s of [-1,1]){
  const joint=s<0?'earL':'earR',p=V(s*wide*.67,-.49,-.04);
  if(dog) parts.push(loft([[-.55,s*.42,-.08,.13,.06],[-.43,s*.62,-.11,.22,.095],[-.13,s*.74,-.04,.15,.07],[.18,s*.69,.02,.045,.035]],'fur',joint,p,14));
  else if(tiger)parts.push(ell(s*.56,-.60,-.05,.24,.23,.13,'fur',joint,p,8,16));
  else if(cat){parts.push(loft([[-.77,s*.49,-.02,.025,.02],[-.69,s*.53,-.02,.12,.052],[-.53,s*.51,0,.18,.087],[-.43,s*.48,0,.13,.07]],'fur',joint,p,18));parts.push(ell(s*.53,-.62,.045,.085,.09,.026,'skin',joint,p,7,12));}
  else parts.push(loft([[-.91,s*(fox?.62:.52),-.01,.014,.014],[-.77,s*.55,-.02,.10,.055],[-.58,s*.53,-.015,.20,.09],[-.43,s*.48,0,.14,.07]],'fur',joint,p,14));
 }
 const details:Detail[]=[];
 if(owl){
  parts.push(...[-1,1].map(s=>ell(s*.29,-.18,.35,.31,.31,.14,'feather','head',V(0,.35,0),9,20)),...eyes(.29,-.18,.49,.106));
  parts.push(loft([[.02,0,.48,.12,.055],[.12,0,.57,.08,.075],[.26,0,.50,.012,.012]],'nose','jaw',V(0,.02,.45),12));
  for(let i=0;i<4;i++){const y=.27+i*.10;details.push(...mirrored([V(.06,y,.43),V(.19,y+.075,.40),V(.30,y,.30)],'cool'));}
 }else{
  const ey=dog?-.24:-.21,ex=cat?.32:dog?.24:.30;
  parts.push(...eyes(ex,ey,dog?.365:.421,cat?.093:.065,cat?.096:.051));
  for(const s of [-1,1])parts.push(ell(s*(dog?.31:.41),-.005,.245,cat?.25:.20,.19,.16,'fur','head',V(0,.35,0),9,20));
  const muzzleWidth=dog?.23:fox?.22:cat?.24:.27;
  const muzzleZ=dog?.56:fox?.49:.42;
  parts.push(ell(0,dog?.16:.035,muzzleZ,muzzleWidth,.24,dog?.23:.17,'muzzle','head',V(0,.35,0),10,20));
  if(!dog&&!fox)for(const s of [-1,1])parts.push(ell(s*.145,.17,.43,.19,.145,.15,'muzzle','head',V(0,.35,0),8,16));
  parts.push(ell(0,dog?.22:.075,muzzleZ+(dog?.21:.15),dog?.137:.105,.065,.057,'nose','head',V(0,.35,0),7,16));
  parts.push(ell(0,dog?.36:.27,muzzleZ-.02,dog?.19:.19,.105,.12,'muzzle','jaw',V(0,.15,.35),7,16));
  details.push(...mirrored([V(ex-.12,ey-.075,.40),V(ex,ey-.116,.43),V(ex+.11,ey-.06,.35)],'warm','head'));
  if(tiger){
   for(let i=0;i<3;i++){const y=-.52+i*.135;details.push(...mirrored([V(.04,y,.33),V(.18,y+.045,.40),V(.40,y+.015,.34),V(.55,y-.065,.24)],'stripe','head'));}
   for(let i=0;i<3;i++){const y=-.04+i*.12;details.push(...mirrored([V(.66-i*.05,y,.13),V(.49,y+.035,.29),V(.35,y+.12,.38)],'stripe','head'));}
  }else if(dog){details.push(...mirrored([V(.13,-.32,.40),V(.27,-.35,.36),V(.38,-.27,.28)],'warm','head'),...mirrored([V(.15,.15,.68),V(.25,.26,.51),V(.31,.44,.25)],'cool','head'));}
  else if(fox){details.push(...mirrored([V(.61,-.07,.15),V(.36,.08,.36),V(.11,.35,.47)],'cool','head'));}
  if(!dog)for(let i=0;i<5;i++)details.push(...mirrored([V(.18,.13+i*.032,.57),V(.43,.11+i*.065,.58),V(.84,.03+i*.12,.47)],'whisker','head'));
  details.push(line([V(0,.13,muzzleZ+.17),V(0,.22,muzzleZ+.13),V(-.10,.24,muzzleZ+.10)],'cool','jaw',V(0,.15,.35)));
 }
 return {parts,details,breath:cat?.65:dog?.38:owl?.45:.52,turn:dog?.18:fox?.23:.20,tempo:cat?.77:owl?.68:dog?1.05:.94};
}
function vulture():AnimalModel{
 const parts:Part[]=[ell(0,.27,0,.31,.43,.24,'feather'),ell(0,-.14,.07,.21,.31,.17,'feather'),ell(.015,-.49,.14,.16,.18,.15,'skin','head',V(0,-.23,.04)),ell(.085,-.49,.30,.11,.055,.12,'nose','head',V(0,-.23,.04)),ell(.115,-.43,.33,.042,.07,.045,'nose','jaw',V(.06,-.49,.27)),...eyes(.083,-.52,.245,.035)];
 const details:Detail[]=[];
 for(const s of [-1,1]){
  const joint=s<0?'wingL':'wingR',p=V(s*.24,.02,0);
  // A wing root, forearm and tapered individual primary feathers.
  parts.push(loft([[-.51,s*.84,-.06,.19,.05],[-.33,s*.66,0,.36,.12],[-.10,s*.53,.04,.40,.13],[.13,s*.40,0,.21,.055]],'feather',joint,p,18));
  for(let i=0;i<6;i++){const x=s*(.48+i*.095),y=-.20-i*.041;parts.push(loft([[y,x,-.01,.075,.05],[y+.22,x+s*.10,.015,.058,.035],[y+.40,x+s*.15,-.035,.01,.01]],'feather',joint,p,10));details.push(line([V(x,y,.045),V(x+s*.10,y+.22,.048),V(x+s*.15,y+.40,-.02)],i%2?'cool':'warm',joint,p));}
  parts.push(ell(s*.10,.65,-.06,.075,.23,.05,'feather','tail',V(0,.43,0),7,12));
 }
 for(let i=0;i<4;i++){const y=.03+i*.10;details.push(line([V(-.19,y,.17),V(0,y+.075,.24),V(.19,y,.17)],'cool'));}
 return {parts,details,breath:.42,turn:.22,tempo:1.1};
}
function frog():AnimalModel{
 const parts:Part[]=[ell(0,.29,0,.53,.43,.35,'skin'),ell(0,.24,.32,.33,.28,.19,'skin','throat',V(0,.24,.30)),ell(0,-.19,.07,.66,.34,.32,'skin','head',V(0,.10,0))];
 const details:Detail[]=[];
 for(const s of [-1,1]){
  const joint=s<0?'legL':'legR',p=V(s*.39,.27,0);
  parts.push(ell(s*.57,.28,-.04,.35,.24,.22,'skin',joint,p),ell(s*.71,.48,.10,.24,.13,.12,'skin',joint,p),ell(s*.35,.50,.26,.10,.23,.11,'skin',joint,p),ell(s*.36,-.43,.17,.24,.23,.20,'skin','head',V(0,.10,0)));
  for(let i=0;i<3;i++){parts.push(ell(s*(.66+i*.085),.65+i*.014,.19,.09,.046,.075,'skin',joint,p,6,10));}
 }
 parts.push(...eyes(.36,-.43,.37,.093,.075));
 details.push(line([V(-.53,-.06,.26),V(-.27,.015,.36),V(0,.045,.40),V(.27,.015,.36),V(.53,-.06,.26)],'warm','head',V(0,.10,0)),...mirrored([V(.14,.16,.50),V(.20,.28,.51),V(.14,.40,.46)],'cool','throat'));
 return {parts,details,breath:.83,turn:.15,tempo:1.13};
}
function turtle():AnimalModel{
 const parts:Part[]=[ell(0,.10,0,.66,.65,.30,'shell'),ell(0,-.61,.02,.22,.29,.18,'skin','head',V(0,-.39,0)),...eyes(.115,-.69,.167,.037),ell(0,.72,-.05,.08,.19,.065,'skin','tail',V(0,.51,0))];
 const details:Detail[]=[];
 for(const s of [-1,1]){
  const joint=s<0?'legL':'legR',p=V(s*.43,-.15,0);
  parts.push(loft([[-.51,s*.58,-.03,.08,.045],[-.37,s*.76,.01,.19,.07],[-.14,s*.73,0,.19,.07],[.03,s*.57,0,.08,.04]],'skin',joint,p,16),ell(s*.54,.59,0,.24,.15,.095,'skin',joint,V(s*.42,.39,0),8,14));
 }
 // Real shell scutes following the convex surface, not an overlay rectangle.
 const surface=(x:number,y:number):Vec=>V(x,y,.30*Math.sqrt(Math.max(.02,1-(x/.66)**2-((y-.10)/.65)**2))+.012);
 const hex=Array.from({length:7},(_,i)=>{const a=i*Math.PI/3-Math.PI/2;return surface(.23*Math.cos(a),.10+.25*Math.sin(a));});
 details.push(line(hex,'warm'));
 for(let i=0;i<6;i++){const a=i*Math.PI/3-Math.PI/2;details.push(line([hex[i]!,surface(.48*Math.cos(a),.10+.49*Math.sin(a)),surface(.61*Math.cos(a),.10+.59*Math.sin(a))],'warm'));}
 return {parts,details,breath:.30,turn:.18,tempo:.53};
}
export const models:Readonly<Record<string,AnimalModel>>=Object.freeze({vulture:vulture(),tiger:mammal('tiger'),frog:frog(),turtle:turtle(),british_cat:mammal('british_cat'),doberman:mammal('doberman'),owl:mammal('owl'),fox:mammal('fox')});

/** Full-body studio assets: separate original meshes retain the head-only
 * view for close framing and low-memory fallback. The silhouettes and
 * proportions differ by species; legs and tails are not scaled head props. */
function transplant(part:Part,scale:number,at:Vec):Part{
 const point=([x,y,z]:Vec):Vec=>[x*scale+at[0],y*scale+at[1],z*scale+at[2]];
 return {...part,pivot:point(part.pivot),rings:part.rings.map(([y,cx,cz,rx,rz])=>[y*scale+at[1],cx*scale+at[0],cz*scale+at[2],rx*scale,rz*scale])};
}
function transplantDetail(d:Detail,scale:number,at:Vec):Detail{
 const point=([x,y,z]:Vec):Vec=>[x*scale+at[0],y*scale+at[1],z*scale+at[2]];
 return {...d,pivot:point(d.pivot),points:d.points.map(point)};
}
function quadruped(id:'tiger'|'british_cat'|'doberman'|'fox'):AnimalModel{
 const source=models[id]!,cat=id==='british_cat',dog=id==='doberman',fox=id==='fox';
 const at:Vec=[-.54,dog?-.56:cat?-.46:-.40,.19],scale=cat?.53:dog?.49:.48;
 const h=dog?.37:cat?.42:.34,belly=cat?.37:dog?.24:.31;
 const parts:Part[]=[
  ell(.15,-.01,-.09,cat?.67:.77,h,belly,'fur','chest',V(.15,.1,-.09),12,24),
  ell(-.37,-.04,.025,cat?.29:.32,h+.04,belly*.94,'fur','chest',V(-.36,.05,0),10,22),
  ell(.58,.025,-.13,.33,h*.93,belly*.98,'fur','body',center,10,22),
  loft([[-.54,-.50,.12,.105,.12],[-.38,-.47,.08,.19,.18],[-.15,-.37,.03,.25,.24],[.12,-.33,0,.25,.24]],'fur','head',V(-.34,.1,0),22),
  ...source.parts.filter(p=>p.joint!=='body').map(p=>transplant(p,scale,at))
 ];
 const details=source.details.map(d=>transplantDetail(d,scale,at));
 const floor=.83;
 for(const side of [-1,1]){
  const z=side*(cat?.22:.24),front:Joint=side<0?'legL':'legR',rear:Joint=side<0?'rearL':'rearR';
  const far=side<0?.08:0,fx=-.35+far,rx=.55+far;
  const upper=dog?.105:cat?.135:.15,lower=dog?.052:cat?.083:.081;
  const fp=V(fx,.14,z),rp=V(rx,.10,z-.12);
  parts.push(loft([[.04,fx,z,upper*1.17,upper],[.20,fx-.015,z,upper,upper*.85],[.43,fx+.035,z,lower*1.4,lower],[.64,fx+.018,z+.015,lower,lower*.88],[floor-.06,fx-.045,z+.025,lower,lower]],'fur',front,fp,16));
  parts.push(ell(fx-.065,floor-.045,z+.038,cat?.125:.13,.065,upper*.83,'fur',front,fp,7,16));
  parts.push(loft([[.04,rx,z-.12,upper*1.65,upper*1.28],[.22,rx-.09,z-.12,upper*1.35,upper],[.40,rx-.16,z-.10,lower*1.75,lower*1.45],[.56,rx+.01,z-.08,lower,lower],[floor-.06,rx-.07,z-.055,lower,lower*.9]],'fur',rear,rp,16));
  parts.push(ell(rx-.10,floor-.045,z-.05,cat?.12:.13,.063,upper*.81,'fur',rear,rp,7,16));
 }
 const tailPivot=V(.75,-.07,-.19);
 // Tapered rising tail, bushy for fox, slender for tiger and Doberman.
 const r=fox?.17:cat?.105:dog?.045:.065;
 parts.push(loft([[-.61,1.03,-.18,.009,.009],[-.54,1.16,-.21,r*.47,r*.47],[-.38,1.19,-.23,r,r*.85],[-.19,1.04,-.24,r*.91,r*.83],[-.07,.75,-.19,r*.77,r*.72]],'fur','tail',tailPivot,20));
 return {parts,details,breath:source.breath,turn:dog?.13:.16,tempo:source.tempo,frameWidth:3.2};
}
function birdBody(id:'owl'|'vulture'):AnimalModel{
 const src=models[id]!,owl=id==='owl';
 if(!owl){
  const parts=src.parts.map(p=>transplant(p,.79,V(0,-.06,.02)));
  for(const side of [-1,1]){
   const x=side*.115,p=V(x,.35,0),joint=side<0?'legL':'legR';
   parts.push(loft([[.30,x,-.01,.044,.043],[.52,x,.015,.033,.031],[.68,x,.04,.028,.027]],'skin',joint,p,12));
   for(let toe=0;toe<3;toe++)parts.push(ell(x+(toe-1)*.035,.705,.10,.022,.024,.079,'nose',joint,p,6,10));
  }
  return {...src,parts,details:src.details.map(d=>transplantDetail(d,.79,V(0,-.06,.02)))};
 }
 const at:Vec=[0,-.45,.08],parts:Part[]=[ell(0,.21,-.07,.43,.55,.30,'feather','chest',V(0,.2,0),12,24),...src.parts.filter(p=>p.joint!=='body').map(p=>transplant(p,.61,at))];
 const details=src.details.map(d=>transplantDetail(d,.61,at));
 for(const side of [-1,1]){
  const joint=side<0?'wingL':'wingR',pivot=V(side*.27,-.03,-.08);
  parts.push(loft([[-.12,side*.30,-.10,.13,.16],[.06,side*.38,-.10,.18,.17],[.32,side*.38,-.11,.14,.13],[.64,side*.23,-.13,.035,.04]],'feather',joint,pivot,18));
  for(let i=0;i<5;i++)parts.push(ell(side*(.28+i*.035),.31+i*.03,-.025,.048,.23-i*.018,.049,'feather',joint,pivot,7,12));
  const x=side*.13,j=side<0?'legL':'legR',p=V(x,.61,0);
  parts.push(ell(x,.68,.035,.056,.12,.05,'skin',j,p,7,12));
  for(let k=0;k<3;k++)parts.push(ell(x+(k-1)*.042,.79,.115,.027,.025,.085,'nose',j,p,6,10));
 }
 parts.push(ell(0,.62,-.28,.14,.21,.075,'feather','tail',V(0,.45,-.22),8,16));
 return {...src,parts,details,turn:.14};
}
export const fullBodyModels:Readonly<Record<string,AnimalModel>>=Object.freeze({
 vulture:birdBody('vulture'),tiger:quadruped('tiger'),frog:models.frog!,turtle:models.turtle!,british_cat:quadruped('british_cat'),doberman:quadruped('doberman'),owl:birdBody('owl'),fox:quadruped('fox')
});
