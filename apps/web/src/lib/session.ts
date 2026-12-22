import { queryOptions } from '@tanstack/react-query';
import { api,ApiError } from './api';
import type { CurrentUser } from '../types';

export type Session={user:CurrentUser}|null;

/**
 * Who is signed in. `null` means the server refused the session: only then is
 * the password asked. Any other failure is an error that says nothing about
 * the session, and keeps the last answer; so after a refusal a network error
 * cannot bring the previous account back. Every reader of ['me'] uses this.
 */
export const sessionQuery=queryOptions({
  queryKey:['me'],
  queryFn:async({signal}):Promise<Session>=>{
    try{return await api<{user:CurrentUser}>('/auth/me',{signal})}
    catch(caught){
      if(caught instanceof ApiError&&caught.status===401)return null;
      throw caught;
    }
  },
  retry:2,
  retryDelay:attempt=>500*2**attempt,
  // Offline the request must fail, not wait: the app would stay on the logo.
  networkMode:'always',
  refetchOnReconnect:true,
});
