import { useMutation,useQueryClient } from '@tanstack/react-query';
import { api,ApiError } from './api';
import { removeDevicePin } from './devicePin';
import { notePinExit,type PinExit } from './pin';
import { closeSession } from './queryInvalidation';

/**
 * Leaves the account from the PIN screen. A forgotten PIN is not removed here,
 * or anyone holding the device could: the sign-in page asks for it, and the
 * server does it once the password is right.
 */
export function usePinExit(userId:string){
  const qc=useQueryClient();
  return useMutation<void,Error,PinExit['reason']>({
    mutationFn:async()=>{
      try{await api('/auth/logout',{method:'POST'})}
      catch(caught){if(!(caught instanceof ApiError&&caught.status===401))throw caught}
    },
    onSuccess:async(_result,reason)=>{
      notePinExit({reason,userId});
      await closeSession(qc);
      // Last: without a PIN, a session still loaded would show the app for a moment.
      removeDevicePin(userId);
    },
  });
}
