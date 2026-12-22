// @vitest-environment jsdom

import { cleanup,fireEvent,render,screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,describe,expect,it,vi } from 'vitest';
import { Modal } from './Modal';
import { SelectControl } from './SelectControl';

describe('select inside a dialog',()=>{
  afterEach(cleanup);

  it('closes only the menu with Esc, then the dialog',()=>{
    const onClose=vi.fn();
    render(<Modal title="Modifica" onClose={onClose}><SelectControl ariaLabel="Frequenza" options={[{value:'1',label:'Ogni mese'},{value:'3',label:'Ogni 3 mesi'}]}/></Modal>);
    fireEvent.click(screen.getByRole('button',{name:'Frequenza'}));
    fireEvent.keyDown(document.activeElement??document.body,{key:'Escape'});
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement??document.body,{key:'Escape'});
    expect(onClose).toHaveBeenCalledOnce();
  });
});
