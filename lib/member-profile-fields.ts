// Labels are owner-assigned operational tags, never inferred from member attributes.
export function normalizeAccountLabels(input:unknown):string[]|null{
  if(!Array.isArray(input)||input.length>8)return null;
  const result:string[]=[];
  for(const item of input){
    if(typeof item!=='string')return null;
    const value=item.normalize('NFC').trim().replace(/ +/g,' ');
    if(!value||value.length>32||!(/^[\p{L}\p{N} _.-]+$/u.test(value)))return null;
    if(!result.some(x=>x.toLocaleLowerCase('tr')===value.toLocaleLowerCase('tr')))result.push(value);
  }
  return result;
}
export function normalizeSharedLocation(input:unknown):string|null{
  if(typeof input!=='string'||input.length>80||/[\u0000-\u001f\u007f]/.test(input))return null;
  const value=input.trim();
  if(!value)return '';
  // Device coordinates must be reduced to the same one-decimal grid on the server.
  const match=/^Yaklaşık koordinat:\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/u.exec(value);
  if(match){
    const lat=Number(match[1]),lon=Number(match[2]);
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return null;
    return 'Yaklaşık koordinat: '+lat.toFixed(1)+', '+lon.toFixed(1);
  }
  // Manual city names are text, not street addresses or raw coordinates.
  return /^[\p{L}\p{M} .'-]+$/u.test(value)?value:null;
}
