// @vitest-environment jsdom

import { cleanup,fireEvent,render,screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';

const {applyMock,state}=vi.hoisted(()=>({applyMock:vi.fn(),state:{available:false,applying:false}}));
vi.mock('../lib/appUpdate',()=>({useAppUpdate:()=>({...state,apply:applyMock})}));

import { UpdateBanner } from './UpdateBanner';

const renderAt=(path='/')=>render(<MemoryRouter initialEntries={[path]}><UpdateBanner/></MemoryRouter>);

describe('UpdateBanner',()=>{
  beforeEach(()=>{applyMock.mockReset();state.available=false;state.applying=false});
  afterEach(cleanup);

  it('shows nothing until a new version is available',()=>{
    const {container}=renderAt();
    expect(container).toBeEmptyDOMElement();
  });

  it('announces the new version and applies it only when the button is pressed',()=>{
    state.available=true;
    renderAt();
    expect(screen.getByRole('status')).toHaveTextContent('Nuova versione disponibile');
    expect(applyMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Aggiorna'}));
    expect(applyMock).toHaveBeenCalledOnce();
  });

  it('waits while a password is being chosen: reloading would lose the link',()=>{
    state.available=true;
    const {container}=renderAt('/reimposta-password');
    expect(container).toBeEmptyDOMElement();
  });

  it('disables the button while the update is being applied',()=>{
    state.available=true;state.applying=true;
    renderAt();
    expect(screen.getByRole('button',{name:'Aggiornamento…'})).toBeDisabled();
  });
});
