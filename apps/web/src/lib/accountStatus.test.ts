import { describe,expect,it } from 'vitest';
import type { ManagedUser } from '../types';
import { accountStatus,countAccounts } from './accountStatus';

const user=(changes:Partial<ManagedUser>):ManagedUser=>({id:'u',email:'a@example.it',role:'user',firstName:null,lastName:null,gender:null,isActive:true,mustChangePassword:false,createdAt:'2026-01-01T10:00:00Z',...changes});
const now=Date.parse('2026-12-22T10:00:00Z');

describe('account status',()=>{
  it('tells who still has to activate the account, and whether the invitation still works',()=>{
    expect(accountStatus(user({}),now)).toMatchObject({state:'active',detail:null});
    expect(accountStatus(user({mustChangePassword:true,inviteExpiresAt:'2026-12-29T10:00:00Z'}),now)).toMatchObject({state:'waiting',detail:'Invito valido fino al 29 dicembre'});
    expect(accountStatus(user({mustChangePassword:true,inviteExpiresAt:'2026-12-20T10:00:00Z'}),now)).toMatchObject({state:'expired',label:'Invito scaduto'});
    // A temporary password, also after a reset made by the administrator: no invitation.
    expect(accountStatus(user({mustChangePassword:true,inviteExpiresAt:null}),now)).toMatchObject({state:'waiting',detail:'Deve ancora scegliere la sua password'});
    expect(accountStatus(user({isActive:false,mustChangePassword:true}),now).state).toBe('disabled');
  });
  it('counts every account once',()=>{
    const users=[user({role:'admin'}),user({}),user({mustChangePassword:true}),user({mustChangePassword:true,inviteExpiresAt:'2020-01-01T10:00:00Z'}),user({isActive:false})];
    expect(countAccounts(users)).toEqual({active:2,waiting:2,disabled:1,admins:1});
  });
});
