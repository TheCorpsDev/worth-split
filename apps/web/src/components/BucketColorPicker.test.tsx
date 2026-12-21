// @vitest-environment jsdom

import { cleanup,fireEvent,render,screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,describe,expect,it,vi } from 'vitest';
import { BucketColorPicker } from './BucketColorPicker';

afterEach(cleanup);

describe('BucketColorPicker',()=>{
  it('shows two rows of colours and opens the rest on demand',()=>{
    const onChange=vi.fn();
    render(<BucketColorPicker value="#F27A65" onChange={onChange}/>);

    const swatches=()=>screen.getByRole('group',{name:'Colore del bucket'}).querySelectorAll('button');
    expect(swatches()).toHaveLength(14);
    expect(screen.queryByRole('button',{name:'Grafite'})).toBeNull();

    fireEvent.click(screen.getByRole('button',{name:'Altri colori'}));
    expect(swatches()).toHaveLength(28);
    fireEvent.click(screen.getByRole('button',{name:'Grafite'}));
    expect(onChange).toHaveBeenCalledWith('#4B5360');
    expect(screen.getByRole('button',{name:'Meno colori'})).toHaveAttribute('aria-expanded','true');
  });

  it('starts open when the current colour is one of the hidden ones',()=>{
    render(<BucketColorPicker value="#4b5360" onChange={()=>{}}/>);
    expect(screen.getByRole('button',{name:'Grafite'})).toHaveAttribute('aria-pressed','true');
  });

  it('puts a colour taken from a logo first, so it stays visible',()=>{
    render(<BucketColorPicker value="#123456" onChange={()=>{}}/>);
    const first=screen.getByRole('group',{name:'Colore del bucket'}).querySelector('button')!;
    expect(first).toHaveAttribute('aria-label','Colore del logo');
    expect(first).toHaveAttribute('aria-pressed','true');
  });
});
