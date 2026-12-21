import { ApiError } from './api';

/** What the history screen is showing; empty values are left out. */
export type MovementFilters={year?:string;month?:string;bucketId?:string;kind?:string;query?:string};

export function movementsExportParams({year,month,bucketId,kind,query}:MovementFilters){
  const params=new URLSearchParams();
  if(year)params.set('year',year);
  if(month)params.set('month',month);
  if(bucketId)params.set('bucketId',bucketId);
  if(kind&&kind!=='all')params.set('kind',kind);
  if(query?.trim())params.set('q',query.trim());
  return params;
}

export function exportErrorMessage(error:unknown){
  if(error instanceof ApiError&&error.code==='EXPORT_TOO_LARGE')return 'Sono troppi movimenti per un solo file: scegli un periodo più breve.';
  return 'Esportazione non riuscita. Riprova.';
}

/** Downloads the movements as a CSV file; the server applies the filters and the session cookie. */
export async function downloadMovementsCsv(filters:MovementFilters={}){
  const response=await fetch(`/api/operations/export?${movementsExportParams(filters)}`,{credentials:'include'});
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
