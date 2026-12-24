import { describe,expect,it } from 'vitest';
import { hasMoreValuesThan } from '../src/http/jsonSize.js';

const over=(text:string,limit:number)=>hasMoreValuesThan(Buffer.from(text),limit);

describe('values in a JSON text',()=>{
  it('counts openings and commas',()=>{
    expect(over('[{},{},{"a":1,"b":[]}]',8)).toBe(false);
    expect(over('[{},{},{"a":1,"b":[]}]',7)).toBe(true);
    expect(over('',0)).toBe(false);
  });

  it('ignores what is written inside the texts',()=>{
    const note=JSON.stringify({note:'{[,,,]} "virgolette, {" \\\\ \\" , è €'});
    expect(over(note,1)).toBe(false);
    expect(over(note,0)).toBe(true);
    // Una barra finale non deve far saltare le virgolette di chiusura.
    expect(over(JSON.stringify(['a\\\\',{},{}]),5)).toBe(false);
    expect(over(JSON.stringify(['a\\\\',{},{}]),4)).toBe(true);
  });
});
