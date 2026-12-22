import { useMutation,useQueryClient } from '@tanstack/react-query';
import { api,ApiError } from './api';
import { closeSession } from './queryInvalidation';
import { notePinRemoved,removePin } from './pinLock';

/** Leaves the account and drops its PIN. The PIN goes only once the session is really closed. */
export function usePinExit(userId:string){
  const qc=useQueryClient();
  return useMutation({
    mutationFn:async()=>{
      try{await api('/auth/logout',{method:'POST'})}
      catch(caught){if(!(caught instanceof ApiError&&caught.status===401))throw caught}
    },
    onSuccess:async()=>{
      notePinRemoved();
      await closeSession(qc);
      // Last: without a PIN, a session still loaded would show the app for a moment.
      removePin(userId);
    },
  });
}
