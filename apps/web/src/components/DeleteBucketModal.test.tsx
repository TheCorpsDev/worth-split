// @vitest-environment jsdom
import { cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import type { Bucket } from '../types';

const apiMock=vi.hoisted(()=>vi.fn());
vi.mock('../lib/api',async original=>({...await original<typeof import('../lib/api')>(),api:apiMock}));
import { DeleteBucketModal } from './DeleteBucketModal';

const bucket={id:'b1',name:'Viaggio in Antartide',balanceCents:'0'} as Bucket;
function show(balanceCents:string){
  const onClose=vi.fn();
  render(<QueryClientProvider client={new QueryClient({defaultOptions:{mutations:{retry:false}}})}><DeleteBucketModal bucket={{...bucket,balanceCents}} onClose={onClose}/></QueryClientProvider>);
  return onClose;
}

describe('delete a bucket',()=>{
  beforeEach(()=>{apiMock.mockReset()});
  afterEach(cleanup);

  it('deletes an empty bucket and closes',async()=>{
    apiMock.mockResolvedValue(undefined);
    const onClose=show('0');
    fireEvent.click(screen.getByRole('button',{name:'Elimina bucket'}));
    await waitFor(()=>expect(onClose).toHaveBeenCalledTimes(1));
    expect(apiMock).toHaveBeenCalledExactlyOnceWith('/buckets/b1',{method:'DELETE'});
  });

  it('refuses while there is money in it, and says how much',()=>{
    show('125050');
    expect(screen.getByText('1250,50 €')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button',{name:'Elimina bucket'}).disabled).toBe(true);
  });

  it('stays open and says so when the deletion fails',async()=>{
    apiMock.mockRejectedValue(new Error('offline'));
    const onClose=show('0');
    fireEvent.click(screen.getByRole('button',{name:'Elimina bucket'}));
    expect(await screen.findByText('Non è stato possibile eliminare il bucket. Riprova.')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
