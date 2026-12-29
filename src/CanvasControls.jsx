import React,{useEffect,useRef} from 'react';
export function IconTool({icon:Icon,label,children,className='',...props}){
 return <button type="button" className={'canvas-icon '+className} aria-label={label} title={label} {...props}>{Icon&&<Icon size={18} aria-hidden="true"/>}{children}</button>
}
export function CanvasPopover({icon:Icon,label,children,className='',active=false,busy=false}){
 const ref=useRef(null);
 useEffect(()=>{
  function outside(e){if(ref.current?.open&&!ref.current.contains(e.target))ref.current.open=false}
  function escape(e){if(e.key==='Escape'&&ref.current?.open){ref.current.open=false;ref.current.querySelector('summary')?.focus();e.stopPropagation()}}
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape,true);
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape,true)}
 },[]);
 return <details ref={ref} className={'canvas-popover '+className} onToggle={e=>{if(e.currentTarget.open)e.currentTarget.querySelector('input:not([type=file])')?.focus()}}><summary className="canvas-icon" role="button" title={label} aria-label={label} data-active={active} data-busy={busy}><Icon size={18} aria-hidden="true"/></summary><div className="canvas-popover-body">{children}</div></details>
}
