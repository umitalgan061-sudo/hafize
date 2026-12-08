export type AdminMenuState='checking'|'authorized'|'not-authorized'|'verification-required'|'unavailable';
export function resolveAdminMenu(payload:unknown):AdminMenuState{
  if(!payload||typeof payload!=='object')return 'unavailable';
  const session=payload as {authenticated?:unknown;admin?:unknown;googleEnabled?:unknown;googleAccountVerificationRequired?:unknown;member?:unknown};
  if(session.googleEnabled===true&&session.googleAccountVerificationRequired===true)return 'verification-required';
  if(session.authenticated!==true)return 'not-authorized';
  if(session.admin===true&&session.googleEnabled===true&&session.member!==true&&session.googleAccountVerificationRequired!==true)return 'authorized';
  return 'not-authorized';
}
