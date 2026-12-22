// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { enterModal,leaveModal } from './motion';

function dialog(text:string){
  const backdrop=document.createElement('div');
  backdrop.className='modal-backdrop';
  backdrop.innerHTML=`<section class="modal" role="dialog"><input id="importo" name="importo"><p>${text}</p></section>`;
  document.body.append(backdrop);
  return backdrop;
}
const copies=()=>document.querySelectorAll('[data-leaving]');

describe('closing a dialog',()=>{
  const animations:{onfinish?:()=>void}[]=[];
  beforeEach(()=>{
    animations.length=0;
    Element.prototype.animate=vi.fn(()=>{const animation={};animations.push(animation);return animation as Animation});
  });
  afterEach(()=>{
    document.body.innerHTML='';
    document.documentElement.removeAttribute('data-covered');
    delete (Element.prototype as Partial<Element>).animate;
  });

  it('leaves a lifeless copy that goes away by itself',async()=>{
    const first=dialog('Uno');
    leaveModal(first);first.remove();
    await Promise.resolve();
    expect(copies()).toHaveLength(1);
    expect(document.querySelector('[role=dialog],#importo,[name=importo]')).toBeNull();
    animations.forEach(animation=>animation.onfinish?.());
    expect(copies()).toHaveLength(0);
  });

  it('only swaps the content when another dialog takes its place',async()=>{
    const first=dialog('Uno');
    leaveModal(first);first.remove();
    const second=dialog('Due');
    enterModal(second);
    await Promise.resolve();
    expect(copies()).toHaveLength(0);
    expect(second).toHaveAttribute('data-swap');
  });

  it('never keeps a copy on screen while the app is being covered',async()=>{
    document.documentElement.setAttribute('data-covered','');
    const first=dialog('€1.234,00');
    leaveModal(first);first.remove();
    await Promise.resolve();
    expect(copies()).toHaveLength(0);
  });
});
