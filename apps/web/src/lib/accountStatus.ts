import type { ManagedUser } from '../types';

export type AccountState='active'|'waiting'|'expired'|'disabled';
const shortDate=new Intl.DateTimeFormat('it-IT',{day:'numeric',month:'long'});

/**
 * Where an account stands. "Waiting" is anyone who still has to choose their
 * own password: invited by e-mail, or holding a temporary password.
 */
export function accountStatus(user:Pick<ManagedUser,'isActive'|'mustChangePassword'|'inviteExpiresAt'>,now=Date.now()):{state:AccountState;label:string;detail:string|null}{
  if(!user.isActive)return {state:'disabled',label:'Disattivato',detail:null};
  if(!user.mustChangePassword)return {state:'active',label:'Attivo',detail:null};
  if(!user.inviteExpiresAt)return {state:'waiting',label:'In attesa',detail:'Deve ancora scegliere la sua password'};
  const expires=new Date(user.inviteExpiresAt);
  return expires.getTime()>now
    ?{state:'waiting',label:'In attesa',detail:`Invito valido fino al ${shortDate.format(expires)}`}
    :{state:'expired',label:'Invito scaduto',detail:'Serve un nuovo invito'};
}

/** Each account counts once; an expired invitation is still waiting for its owner. */
export function countAccounts(users:ManagedUser[]){
  const states=users.map(user=>accountStatus(user).state);
  const active=states.filter(state=>state==='active').length;
  const disabled=states.filter(state=>state==='disabled').length;
  return {active,waiting:users.length-active-disabled,disabled,admins:users.filter(user=>user.role==='admin').length};
}
