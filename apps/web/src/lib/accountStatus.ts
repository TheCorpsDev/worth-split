import { labels } from '../i18n/labels';
import type { ManagedUser } from '../types';
import { dateFormat } from './language';

export type AccountState='active'|'waiting'|'expired'|'disabled';
const shortDate=dateFormat({day:'numeric',month:'long'});

/**
 * Where an account stands. "Waiting" is anyone who still has to choose their
 * own password: invited by e-mail, or holding a temporary password.
 */
export function accountStatus(user:Pick<ManagedUser,'isActive'|'mustChangePassword'|'inviteExpiresAt'>,now=Date.now()):{state:AccountState;label:string;detail:string|null}{
  if(!user.isActive)return {state:'disabled',label:labels.accountDisabled,detail:null};
  if(!user.mustChangePassword)return {state:'active',label:labels.accountActive,detail:null};
  if(!user.inviteExpiresAt)return {state:'waiting',label:labels.accountWaiting,detail:labels.accountWaitingPassword};
  const expires=new Date(user.inviteExpiresAt);
  return expires.getTime()>now
    ?{state:'waiting',label:labels.accountWaiting,detail:labels.accountInviteUntil(shortDate.format(expires))}
    :{state:'expired',label:labels.accountInviteExpired,detail:labels.accountNeedsInvite};
}

/** Each account counts once; an expired invitation is still waiting for its owner. */
export function countAccounts(users:ManagedUser[]){
  const states=users.map(user=>accountStatus(user).state);
  const active=states.filter(state=>state==='active').length;
  const disabled=states.filter(state=>state==='disabled').length;
  return {active,waiting:users.length-active-disabled,disabled,admins:users.filter(user=>user.role==='admin').length};
}
