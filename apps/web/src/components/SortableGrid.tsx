import { useEffect,useRef,useState,type ReactNode } from 'react';
import { DndContext,DragOverlay,KeyboardSensor,MouseSensor,TouchSensor,closestCenter,useSensor,useSensors,type Announcements,type DragEndEvent } from '@dnd-kit/core';
import { SortableContext,arrayMove,rectSortingStrategy,sortableKeyboardCoordinates,useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Link } from 'react-router-dom';

/** How long to press before a tile lifts: shorter would get in the way of scrolling. */
const HOLD_MS=220;
const easing='cubic-bezier(.22,1,.36,1)';

export type SortableItem={id:string;name:string;to:string;className:string;label:string;content:ReactNode};

/**
 * Grid of links that can be reordered in place: press and hold a tile, move
 * it, and the others flow into their new positions. A tap still opens it.
 */
export function SortableGrid({items,arranging,onReorder}:{items:SortableItem[];/** Only moving: a tap opens nothing. */arranging:boolean;onReorder:(ids:string[])=>void}){
  const [activeId,setActiveId]=useState<string|null>(null);
  const ids=items.map(item=>item.id);
  const active=items.find(item=>item.id===activeId);
  const sensors=useSensors(
    useSensor(MouseSensor,{activationConstraint:{distance:8}}),
    useSensor(TouchSensor,{activationConstraint:{delay:HOLD_MS,tolerance:8}}),
    useSensor(KeyboardSensor,{coordinateGetter:sortableKeyboardCoordinates,keyboardCodes:{start:['Space'],cancel:['Escape'],end:['Space','Enter']}}),
  );
  // Letting go of a tile is also a click on its link: it must not open it.
  const moved=useRef(false);
  useEffect(()=>{
    const swallow=(event:MouseEvent)=>{if(moved.current)event.preventDefault()};
    window.addEventListener('click',swallow,true);
    return()=>window.removeEventListener('click',swallow,true);
  },[]);
  function release(){setActiveId(null);window.setTimeout(()=>{moved.current=false},80)}
  function drop({active:dragged,over}:DragEndEvent){
    release();
    if(!over||dragged.id===over.id)return;
    const from=ids.indexOf(String(dragged.id));
    const to=ids.indexOf(String(over.id));
    if(from>=0&&to>=0)onReorder(arrayMove(ids,from,to));
  }
  const place=(id:string|number)=>`posizione ${ids.indexOf(String(id))+1} di ${ids.length}`;
  const nameOf=(id:string|number)=>items.find(item=>item.id===id)?.name??'';
  const announcements:Announcements={
    onDragStart:({active:item})=>`${nameOf(item.id)} sollevato, ${place(item.id)}.`,
    onDragOver:({active:item,over})=>over?`${nameOf(item.id)} in ${place(over.id)}.`:undefined,
    onDragEnd:({active:item,over})=>over?`${nameOf(item.id)} lasciato in ${place(over.id)}.`:undefined,
    onDragCancel:({active:item})=>`Spostamento annullato: ${nameOf(item.id)} resta dov’era.`,
  };

  return <DndContext sensors={sensors} collisionDetection={closestCenter} accessibility={{announcements,screenReaderInstructions:{draggable:'Per spostare il bucket premi Spazio, usa le frecce e premi di nuovo Spazio. Esc annulla.'}}}
    onDragStart={event=>{moved.current=true;setActiveId(String(event.active.id));navigator.vibrate?.(10)}} onDragCancel={release} onDragEnd={drop}>
    <SortableContext items={ids} strategy={rectSortingStrategy}>
      <div className={`bucket-grid${arranging?' is-arranging':''}${active?' is-moving':''}`}>{items.map(item=><Tile key={item.id} item={item} arranging={arranging}/>)}</div>
    </SortableContext>
    <DragOverlay dropAnimation={{duration:260,easing}}>{active&&<div className={`${active.className} lifted`}>{active.content}</div>}</DragOverlay>
  </DndContext>;
}

function Tile({item,arranging}:{item:SortableItem;arranging:boolean}){
  const {attributes,listeners,setNodeRef,transform,transition,isDragging}=useSortable({id:item.id,transition:{duration:300,easing}});
  return <Link ref={setNodeRef} to={item.to} draggable={false} className={`${item.className}${isDragging?' is-lifted':''}`} aria-label={item.label} aria-describedby={attributes['aria-describedby']} aria-roledescription={arranging?'bucket spostabile':undefined}
    style={{transform:CSS.Translate.toString(transform),transition}} {...listeners} onClick={event=>{if(arranging)event.preventDefault()}} onContextMenu={event=>{if(arranging)event.preventDefault()}}>{item.content}</Link>;
}
