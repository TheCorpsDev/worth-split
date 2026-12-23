import { useId,useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { colors as t } from '../i18n/colors';

const COLUMNS=7;
const VISIBLE_ROWS=2;

// Grouped by row of seven: the first two rows are always shown, the rest opens on demand.
const colors=[
  ['#F27A65','coral'],['#8B7CF6','violet'],['#3AAED8','sky'],['#46C987','green'],['#E6A44A','amber'],['#EA6F9A','pink'],['#46B7A7','teal'],
  ['#E5574F','red'],['#F08D49','orange'],['#E6C443','yellow'],['#A3D14E','lime'],['#5B8DEF','blue'],['#6E73E0','indigo'],['#8B96A8','grey'],
  ['#D869C9','fuchsia'],['#C24F8F','magenta'],['#B39DF0','lavender'],['#4BC6D9','cyan'],['#2FA97A','emerald'],['#8FA33F','olive'],['#C9A77C','sand'],
  ['#B5495B','burgundy'],['#C0643A','rust'],['#94705A','brown'],['#5F7A94','slate'],['#6C7686','steel'],['#4B5360','graphite'],['#8DAA91','sage'],
] as const;

export function BucketColorPicker({value,onChange}:{value:string;onChange:(color:string)=>void}){
  // A colour taken from a logo is not one of the presets: it gets its own
  // swatch, first in the list, so the current choice is always visible and selected.
  const isPreset=colors.some(([color])=>color.toLowerCase()===value.toLowerCase());
  const all:readonly (readonly [string,(typeof colors)[number][1]|'fromLogo'])[]=isPreset?colors:[[value,'fromLogo'],...colors];
  const collapsedCount=COLUMNS*VISIBLE_ROWS;
  const selectedIndex=all.findIndex(([color])=>color.toLowerCase()===value.toLowerCase());
  // Open from the start when the current colour would be hidden.
  const [expanded,setExpanded]=useState(selectedIndex>=collapsedCount);
  const listId=useId();
  const shown=expanded?all:all.slice(0,collapsedCount);
  return <div className="bucket-color-field">
    <div id={listId} className="bucket-color-picker" role="group" aria-label={t.bucketColor}>{shown.map(([color,name])=><button type="button" className={`bucket-color ${value.toLowerCase()===color.toLowerCase()?'selected':''}`} style={{'--bucket-color':color} as React.CSSProperties} onClick={()=>onChange(color)} aria-label={t[name]} aria-pressed={value.toLowerCase()===color.toLowerCase()} title={t[name]} key={color}/>)}</div>
    {all.length>collapsedCount&&<button type="button" className="text-btn color-more" aria-expanded={expanded} aria-controls={listId} onClick={()=>setExpanded(open=>!open)}><ChevronDown aria-hidden="true" className={expanded?'open':undefined}/>{expanded?t.fewer:t.more}</button>}
  </div>;
}
