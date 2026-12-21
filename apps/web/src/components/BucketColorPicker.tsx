const colors=[
  ['#F27A65','Corallo'],['#8B7CF6','Viola'],['#3AAED8','Azzurro'],['#46C987','Verde'],
  ['#E6A44A','Ambra'],['#EA6F9A','Rosa'],['#46B7A7','Turchese'],['#8B96A8','Grigio'],
] as const;

export function BucketColorPicker({value,onChange}:{value:string;onChange:(color:string)=>void}){
  // A colour taken from a logo is not one of the presets: it gets its own
  // swatch, so the current choice is always visible and selected.
  const custom=colors.some(([color])=>color.toLowerCase()===value.toLowerCase())?[]:[[value,'Colore del logo'] as const];
  return <div className="bucket-color-picker" role="group" aria-label="Colore del bucket">{[...colors,...custom].map(([color,label])=><button type="button" className={`bucket-color ${value===color?'selected':''}`} style={{'--bucket-color':color} as React.CSSProperties} onClick={()=>onChange(color)} aria-label={label} aria-pressed={value===color} title={label} key={color}/>)}</div>;
}
