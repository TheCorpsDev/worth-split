import { ApiError } from './api';
import { errors as t } from '../i18n/errors';

/** What the history screen is showing; empty values are left out. */
export type MovementFilters={year?:string;month?:string;bucketId?:string;kind?:string;query?:string};

function exportFilters({year,month,bucketId,kind,query}:MovementFilters){
  return {
    ...(year&&{year}),
    ...(month&&{month}),
    ...(bucketId&&{bucketId}),
    ...(kind&&kind!=='all'&&{kind}),
    ...(query?.trim()&&{q:query.trim()}),
  };
}

export function exportErrorMessage(error:unknown){
  if(error instanceof ApiError&&error.code==='EXPORT_TOO_LARGE')return t.exportTooLarge;
  return t.exportFailed;
}

/**
 * Downloads the movements as a CSV file; the server applies the filters and the session cookie.
 * The filters go in the body: the searched text must not end up in the logs that record addresses.
 */
export async function downloadMovementsCsv(filters:MovementFilters={}){
  const response=await fetch('/api/operations/export',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(exportFilters(filters))});
  if(!response.ok){
    const body=await response.json().catch(()=>({error:'NETWORK_ERROR'}));
    throw new ApiError(response.status,body.error);
  }
  const blob=await response.blob();
  const name=/filename="([^"]+)"/.exec(response.headers.get('content-disposition')??'')?.[1]??'movimenti.csv';
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement('a');
  anchor.href=url;
  anchor.download=name;
  anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
