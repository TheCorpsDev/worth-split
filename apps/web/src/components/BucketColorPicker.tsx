import { useId,useState } from 'react';
import { ChevronDown } from 'lucide-react';

const COLUMNS=7;
const VISIBLE_ROWS=2;

// Grouped by row of seven: the first two rows are always shown, the rest opens on demand.
const colors=[
  ['#F27A65','Corallo'],['#8B7CF6','Viola'],['#3AAED8','Azzurro'],['#46C987','Verde'],['#E6A44A','Ambra'],['#EA6F9A','Rosa'],['#46B7A7','Turchese'],
  ['#E5574F','Rosso'],['#F08D49','Arancio'],['#E6C443','Giallo'],['#A3D14E','Lime'],['#5B8DEF','Blu'],['#6E73E0','Indaco'],['#8B96A8','Grigio'],
  ['#D869C9','Fucsia'],['#C24F8F','Magenta'],['#B39DF0','Lavanda'],['#4BC6D9','Ciano'],['#2FA97A','Smeraldo'],['#8FA33F','Oliva'],['#C9A77C','Sabbia'],
  ['#B5495B','Bordeaux'],['#C0643A','Ruggine'],['#94705A','Marrone'],['#5F7A94','Ardesia'],['#6C7686','Acciaio'],['#4B5360','Grafite'],['#8DAA91','Salvia'],
] as const;

export function BucketColorPicker({value,onChange}:{value:string;onChange:(color:string)=>void}){
  // A colour taken from a logo is not one of the presets: it gets its own
  // swatch, first in the list, so the current choice is always visible and selected.
  const isPreset=colors.some(([color])=>color.toLowerCase()===value.toLowerCase());
  const all:readonly (readonly [string,string])[]=isPreset?colors:[[value,'Colore del logo'],...colors];
  const collapsedCount=COLUMNS*VISIBLE_ROWS;
  const selectedIndex=all.findIndex(([color])=>color.toLowerCase()===value.toLowerCase());
  // Open from the start when the current colour would be hidden.
  const [expanded,setExpanded]=useState(selectedIndex>=collapsedCount);
  const listId=useId();
  const shown=expanded?all:all.slice(0,collapsedCount);
  return <div className="bucket-color-field">
    <div id={listId} className="bucket-color-picker" role="group" aria-label="Colore del bucket">{shown.map(([color,label])=><button type="button" className={`bucket-color ${value.toLowerCase()===color.toLowerCase()?'selected':''}`} style={{'--bucket-color':color} as React.CSSProperties} onClick={()=>onChange(color)} aria-label={label} aria-pressed={value.toLowerCase()===color.toLowerCase()} title={label} key={color}/>)}</div>
    {all.length>collapsedCount&&<button type="button" className="text-btn color-more" aria-expanded={expanded} aria-controls={listId} onClick={()=>setExpanded(open=>!open)}><ChevronDown aria-hidden="true" className={expanded?'open':undefined}/>{expanded?'Meno colori':'Altri colori'}</button>}
  </div>;
}
