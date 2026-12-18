/** Addresses as Hafize shows them in results and task cards. */
// Query names that can carry a session or sign-in; a result never repeats them. Dates and filters stay.
const SECRET_PART=/^(?:sess|session|sessionid|sid|token|auth|apikey|key|code|sig|signature|pass|password|pwd|otp|jwt|ticket|cookie|login|email|mail|phone|tel|card)$/;
const SECRET_WORD=/token|session|passw|secret|auth|cookie|jwt/i;
const secretParam=(name:string)=>SECRET_WORD.test(name)||name.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().split(/[^a-z0-9]+/).some(x=>SECRET_PART.test(x));
/** The address as a result shows it: no user info, no fragment, no session or sign-in parameters. */
export function displayUrl(raw:string):string{
  try{
    const u=new URL(raw);u.username='';u.password='';u.hash='';
    for(const k of [...u.searchParams.keys()])if(secretParam(k))u.searchParams.delete(k);
    return u.toString();
  }catch{return '';}
}
