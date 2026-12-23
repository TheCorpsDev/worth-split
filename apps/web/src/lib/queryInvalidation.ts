import type { QueryClient } from '@tanstack/react-query';
import type { Session } from './session';

/**
 * Refresh data derived from a financial operation without keeping the form
 * open while background requests complete. Prefix matching also invalidates
 * every cached history filter.
 */
export function refreshFinancialData(queryClient:QueryClient){
  void queryClient.invalidateQueries({queryKey:['dashboard']});
  void queryClient.invalidateQueries({queryKey:['institutions']});
  void queryClient.invalidateQueries({queryKey:['operations']});
  void queryClient.invalidateQueries({queryKey:['trends']});
  void queryClient.invalidateQueries({queryKey:['valuations']});
  void queryClient.invalidateQueries({queryKey:['holdings']});
}

/**
 * After a confirmed logout: forget the account and show the login without
 * asking the server again, which could be out of reach just then.
 */
export async function closeSession(queryClient:QueryClient){
  // An answer still on its way would bring the account back.
  await queryClient.cancelQueries({queryKey:['me']});
  queryClient.removeQueries({predicate:query=>query.queryKey[0]!=='me'});
  queryClient.setQueryData<Session>(['me'],null);
}

/** Drop the cached data and ask the server again who is signed in, if anyone. */
export function resetSessionData(queryClient:QueryClient){
  queryClient.removeQueries({predicate:query=>query.queryKey[0]!=='me'});
  void queryClient.resetQueries({queryKey:['me']});
}
