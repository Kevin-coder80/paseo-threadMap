import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
registerHooks({resolve(specifier,context,next) {
  if (specifier === 'react-native' && context.parentURL?.endsWith('/client/web.ts')) return {url:'data:text/javascript,export const Platform = globalThis.__mockPlatform; export const Linking = {openURL: async () => {}}',shortCircuit:true};
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/paseo-threadMap/')) return next(specifier.slice(0,-3)+'.ts',context);
  return next(specifier,context);
}});
globalThis.__mockPlatform={OS:'web'};
const {mountInfiniteCanvas,bindCanvasShortcuts,bindComposerSubmit,webDataProps,webDragHandleStyle,webDotGridStyle,webCardShadowStyle,hasActiveTextSelection,observeTextSelection}=await import('../client/web.ts');
class Node {
  constructor(tag='DIV', doc=null) { Object.assign(this,{tagName:tag,ownerDocument:doc,style:{},parentElement:null,children:[],attrs:{},listeners:new Map(),scrollTop:0,scrollLeft:0,scrollHeight:0,scrollWidth:0,clientHeight:0,clientWidth:0}); }
  get firstChild(){return this.children[0]??null;}
  getAttribute(k){return Object.hasOwn(this.attrs,k)?this.attrs[k]:null;}
  setAttribute(k,v){this.attrs[k]=v;}
  appendChild(n){n.parentElement=this;this.children.push(n);}
  insertBefore(n,b){n.parentElement=this;const i=this.children.indexOf(b);if(i<0)this.children.push(n);else this.children.splice(i,0,n);}
  removeChild(n){const i=this.children.indexOf(n);if(i>=0)this.children.splice(i,1);n.parentElement=null;}
  addEventListener(k,f){const a=this.listeners.get(k)??new Set();a.add(f);this.listeners.set(k,a);}
  removeEventListener(k,f){this.listeners.get(k)?.delete(f);}
  emit(k,props={}) {const e={target:this,button:0,pointerId:1,clientX:0,clientY:0,deltaY:0,deltaX:0,deltaMode:0,preventDefault(){this.prevented=true;},...props}; for(const f of this.listeners.get(k)??[]) f(e);return e;}
  getBoundingClientRect(){return {left:100,top:50,width:800,height:600};}
  setPointerCapture(id){this.captured=id;} hasPointerCapture(id){return this.captured===id;} releasePointerCapture(){this.captured=null;}
}
function setup() {
  const document={activeElement:null,createElementNS:(_,name)=>new Node(name,document)};
  const win=new Node('WINDOW',document); globalThis.window=win;
  const viewport=new Node('DIV',document), world=new Node('DIV',document);viewport.appendChild(world);
  return {viewport,world,document,win};
}
const edge=(kind,a,b)=>({kind,fromCardId:a,toCardId:b,fromAgentId:a,toAgentId:b});

test('plain wheel does not zoom canvas; ctrl/meta wheel zooms anchored at pointer and respects scroll containers',()=>{
  const {viewport,world}=setup(), changes=[];const c=mountInfiniteCanvas({current:viewport},{current:world},{onCameraChange:x=>changes.push(x)},{camera:{x:10,y:20,zoom:1},wheelDebounceMs:0});
  const svg=viewport.firstChild, group=svg.firstChild;
  assert.equal(svg.style.width,'100%'); assert.equal(svg.style.height,'100%'); assert.equal(svg.style.pointerEvents,'none'); assert.equal(svg.style.transform,undefined); assert.equal(group.tagName,'g'); assert.equal(group.attrs.transform,'translate(10 20) scale(1)');
  const plain=viewport.emit('wheel',{clientX:300,clientY:150,deltaY:-100}); assert.equal(plain.prevented,undefined); assert.equal(changes.length,0);
  const e=viewport.emit('wheel',{clientX:300,clientY:150,deltaY:-100,ctrlKey:true}); const z=changes.at(-1);
  assert.ok(e.prevented); assert.ok(z.zoom>1&&z.zoom<1.12); assert.ok(Math.abs((200-z.x)/z.zoom-190)<1e-9); assert.ok(Math.abs((100-z.y)/z.zoom-80)<1e-9); assert.equal(group.attrs.transform,`translate(${z.x} ${z.y}) scale(${z.zoom})`); assert.equal(world.style.transform,`translate3d(${z.x}px, ${z.y}px, 0) scale(${z.zoom})`);
  for (let i=0;i<20;i++) viewport.emit('wheel',{deltaY:-100000,metaKey:true}); assert.equal(changes.at(-1).zoom,2);
  for (let i=0;i<40;i++) viewport.emit('wheel',{deltaY:100000,ctrlKey:true}); assert.equal(changes.at(-1).zoom,0.2);
  const scroll=new Node('DIV',viewport.ownerDocument); scroll.setAttribute('data-threadmap-scroll','true');scroll.clientHeight=100;scroll.scrollHeight=400;scroll.scrollTop=20;world.appendChild(scroll);
  assert.equal(viewport.emit('wheel',{target:scroll,deltaY:20,ctrlKey:true}).prevented,undefined);
  scroll.scrollTop=300;assert.equal(viewport.emit('wheel',{target:scroll,deltaY:20,ctrlKey:true}).prevented,undefined);
  scroll.scrollHeight=100;assert.equal(viewport.emit('wheel',{target:scroll,deltaY:20,ctrlKey:true}).prevented,true);
  c.cleanup(); assert.equal(viewport.children.length,1); assert.equal(world.style.transform,undefined);
});

test('debounced wheel zoom updates DOM smoothly without snapping back on stale setCamera',()=>{
  const {viewport,world}=setup(), changes=[];
  const c=mountInfiniteCanvas({current:viewport},{current:world},{onCameraChange:x=>changes.push(x)},{camera:{x:0,y:0,zoom:1},wheelZoomMode:'direct',wheelDebounceMs:50});
  viewport.emit('wheel',{clientX:200,clientY:150,deltaY:-100});
  const afterWheel=world.style.transform;
  assert.equal(changes.length,0);
  c.setCamera({x:0,y:0,zoom:1});
  assert.equal(world.style.transform,afterWheel);
  c.cleanup();
  assert.equal(changes.length,1);
});

test('path styles use theme and session-level anchors without guessing turn endpoints',()=>{
  const {viewport,world}=setup(); const c=mountInfiniteCanvas({current:viewport},{current:world},{},{colors:{accent:'orange',border:'gray',foregroundMuted:'muted'},sessionPositions:{s:{x:0,y:100},t:{x:400,y:100}}});
  c.renderEdges([edge('sequential','a','b'),edge('branch','a','b'),edge('collaboration','a','b'),edge('session_parent_unknown_turn','s','t'),edge('session_parent_unknown_turn','missing','t')],{a:{x:0,y:0},b:{x:400,y:100}},{width:280,height:156});
  const group=viewport.firstChild.firstChild, paths=group.children;assert.equal(paths.length,4);
  assert.equal(paths[0].attrs.d,'M 280 78 C 340 78, 340 178, 400 178'); assert.equal(paths[0].attrs.stroke,'muted'); assert.equal(paths[0].attrs['stroke-width'],'2'); assert.equal(paths[0].attrs['stroke-dasharray'],undefined);
  assert.equal(paths[1].attrs.stroke,'orange');assert.equal(paths[1].attrs['stroke-width'],'2.2');assert.equal(paths[1].attrs['stroke-dasharray'],undefined);
  assert.equal(paths[2].attrs['stroke-dasharray'],'2 4');assert.equal(paths[3].attrs['stroke-dasharray'],'2 4'); assert.equal(paths[3].attrs.opacity,'0.6');
  c.setCamera({x:23,y:-7,zoom:1.5}); c.setTheme({accent:'blue',foregroundMuted:'soft'}); assert.equal(viewport.firstChild.firstChild,group); assert.equal(group.attrs.transform,'translate(23 -7) scale(1.5)'); assert.equal(group.children[1].attrs.stroke,'blue');c.cleanup();
});

test('sequential edges always use smooth bezier curves even when dragged past a lower card',()=>{
  const {viewport,world}=setup(); const c=mountInfiniteCanvas({current:viewport},{current:world},{},{colors:{accent:'accent',foregroundMuted:'muted'}});
  c.renderEdges([edge('sequential','a','b'),edge('sequential','b','c')],{a:{x:0,y:0},b:{x:352,y:0},c:{x:0,y:220}},{width:280,height:156});
  const paths=viewport.firstChild.firstChild.children; assert.equal(paths[0].attrs.d,'M 280 78 C 320 78, 312 78, 352 78'); assert.equal(paths[1].attrs.d,'M 632 78 C 948 78, -316 298, 0 298'); assert.equal(paths[1].attrs.stroke,'muted'); assert.equal(paths[1].attrs['stroke-width'],'2'); c.cleanup();
});

test('320 by 240 cards use solid right-to-left branch bezier',()=>{
  const {viewport,world}=setup(), c=mountInfiniteCanvas({current:viewport},{current:world},{},{colors:{accent:'accent',foregroundMuted:'muted'}});
  c.renderEdges([edge('sequential','a','b'),edge('branch','a','child')],{a:{x:0,y:0},b:{x:400,y:0},child:{x:0,y:304}},{width:320,height:240});
  const paths=viewport.firstChild.firstChild.children; assert.equal(paths[0].attrs.d,'M 320 120 C 360 120, 360 120, 400 120'); assert.equal(paths[1].attrs.d,'M 320 156 C 480 156, -160 424, 0 424'); assert.equal(paths[1].attrs['stroke-width'],'2.2'); assert.equal(paths[1].attrs['stroke-dasharray'],undefined); c.cleanup();
});

test('draft source offsets track the plus handle on leaves and parents',()=>{
  const {viewport,world}=setup(), c=mountInfiniteCanvas({current:viewport},{current:world},{},{colors:{accent:'accent',foregroundMuted:'muted'}});
  const positions={a:{x:0,y:10}}, size={width:320,height:240}, toPos={x:400,y:300};
  c.renderEdges([],positions,size,{fromCardId:'a',toPos,fromOffsetY:0,dashed:true});
  assert.match(viewport.firstChild.firstChild.firstChild.attrs.d,/^M 320 130 /);
  c.renderEdges([],positions,size,{fromCardId:'a',toPos,fromOffsetY:36,dashed:true});
  const path=viewport.firstChild.firstChild.firstChild;
  assert.match(path.attrs.d,/^M 320 166 /);assert.equal(path.attrs['stroke-dasharray'],'6 5');
  c.setTheme({accent:'new',foregroundMuted:'muted'});assert.match(viewport.firstChild.firstChild.firstChild.attrs.d,/^M 320 166 /);c.cleanup();
});

test('pointer routing, card drag scale and lifecycle cleanup',()=>{
  const {viewport,world,win}=setup(), moves=[],changes=[],ends=[];
  const c=mountInfiniteCanvas({current:viewport},{current:world},{onCameraChange:x=>changes.push(x),onCardDrag:(...x)=>moves.push(x),onCardDragEnd:x=>ends.push(x)},{camera:{x:0,y:0,zoom:2}});
  const button=new Node('BUTTON',viewport.ownerDocument);world.appendChild(button);viewport.emit('pointerdown',{target:button});viewport.emit('pointermove',{clientX:20});assert.equal(changes.length,0);
  const text=new Node('DIV',viewport.ownerDocument);text.setAttribute('data-threadmap-selectable','true');world.appendChild(text);viewport.emit('pointerdown',{target:text});viewport.emit('pointermove',{clientX:20});assert.equal(changes.length,0);
  const handle=new Node('DIV',viewport.ownerDocument);handle.setAttribute('data-threadmap-drag-handle','a');world.appendChild(handle);
  viewport.emit('pointerdown',{target:handle,clientX:10,clientY:10});viewport.emit('pointermove',{clientX:30,clientY:16});viewport.emit('pointerup');assert.deepEqual(moves,[['a',10,3]]);assert.deepEqual(ends,['a']);
  viewport.emit('pointerdown',{target:viewport,clientX:5});
  viewport.emit('pointermove',{clientX:15});
  assert.equal(changes.length,0);
  c.setCamera({x:0,y:0,zoom:2});
  assert.equal(world.style.transform,'translate3d(10px, 0px, 0) scale(2)');
  viewport.emit('pointerup');
  assert.equal(changes.length,1);assert.equal(changes.at(-1).x,10);
  c.cleanup(); c.cleanup();assert.equal([...viewport.listeners.values()].reduce((n,s)=>n+s.size,0),0);assert.equal([...win.listeners.values()].reduce((n,s)=>n+s.size,0),0);
});

test('shortcuts ignore inputs, contenteditable, composition and modifiers',()=>{
  const {viewport,document}=setup();let fit=0;const unbind=bindCanvasShortcuts({current:viewport},{fitView:()=>fit++});
  viewport.emit('keydown',{key:'f'});assert.equal(fit,1);
  viewport.emit('keydown',{key:'f',isComposing:true});viewport.emit('keydown',{key:'f',keyCode:229});viewport.emit('keydown',{key:'f',ctrlKey:true});
  const input=new Node('INPUT',document);viewport.emit('keydown',{key:'f',target:input});
  const editable=new Node('DIV',document);editable.setAttribute('contenteditable','true');document.activeElement=editable;viewport.emit('keydown',{key:'f'});document.activeElement=null;
  viewport.emit('compositionstart');viewport.emit('keydown',{key:'f'});viewport.emit('compositionend');assert.equal(fit,1);
  viewport.emit('keydown',{key:'f'});assert.equal(fit,2);unbind();viewport.emit('keydown',{key:'f'});assert.equal(fit,2);
});

test('pointer press highlights a card even on its selectable body or drag handle',()=>{
  const {viewport,world}=setup(), hits=[];const c=mountInfiniteCanvas({current:viewport},{current:world},{onCardPointerDown:id=>hits.push(id)});
  const card=new Node('DIV',viewport.ownerDocument);card.setAttribute('data-threadmap-card','a');world.appendChild(card);
  const body=new Node('DIV',viewport.ownerDocument);body.setAttribute('data-threadmap-selectable','true');card.appendChild(body);
  viewport.emit('pointerdown',{target:body});assert.deepEqual(hits,['a']);assert.equal(viewport.captured,undefined);
  const handle=new Node('DIV',viewport.ownerDocument);handle.setAttribute('data-threadmap-drag-handle','a');card.appendChild(handle);
  viewport.emit('pointerdown',{target:handle});assert.deepEqual(hits,['a','a']);assert.equal(viewport.style.cursor,'grabbing');viewport.emit('pointerup');assert.equal(viewport.style.cursor,'');
  viewport.emit('pointerdown',{target:viewport});assert.equal(viewport.style.cursor,'grabbing');viewport.emit('pointerup');assert.equal(viewport.style.cursor,'');c.cleanup();
});

test('web data attributes are confined to the web bridge',()=>{
  assert.deepEqual(webDataProps({threadmapDragHandle:'a'}),{dataSet:{threadmapDragHandle:'a'}});
  assert.equal(webDragHandleStyle().cursor,'grab');
  assert.match(webDotGridStyle('theme-border').backgroundImage,/radial-gradient\(theme-border/); assert.equal(webCardShadowStyle(true,'theme-border').boxShadow,'0 8px 24px theme-border'); assert.equal(webCardShadowStyle(false,'theme-border').boxShadow,'0 3px 12px theme-border');
  globalThis.__mockPlatform.OS='ios';try { assert.deepEqual(webDataProps({threadmapCanvas:'true'}),{}); assert.deepEqual(webDragHandleStyle(),{}); assert.deepEqual(webDotGridStyle('x'),{}); assert.deepEqual(webCardShadowStyle(true,'x'),{}); } finally {globalThis.__mockPlatform.OS='web';}
});

test('composer protects IME and submits only Ctrl or Meta Enter',()=>{
  const {document}=setup(), input=new Node('TEXTAREA',document); let n=0;
  const unbind=bindComposerSubmit({current:input},()=>n++);
  assert.equal(input.emit('keydown',{key:'Enter'}).prevented,undefined);
  input.emit('compositionstart'); input.emit('keydown',{key:'Enter',ctrlKey:true});
  input.emit('compositionend'); input.emit('keydown',{key:'Enter',metaKey:true,isComposing:true}); input.emit('keydown',{key:'Enter',ctrlKey:true,keyCode:229});
  assert.equal(n,0); assert.equal(input.emit('keydown',{key:'Enter',ctrlKey:true}).prevented,true); assert.equal(input.emit('keydown',{key:'Enter',metaKey:true}).prevented,true); assert.equal(n,2);
  unbind(); input.emit('keydown',{key:'Enter',ctrlKey:true}); assert.equal(n,2);
  globalThis.__mockPlatform.OS='ios'; try { bindComposerSubmit({current:input},()=>n++)(); } finally { globalThis.__mockPlatform.OS='web'; }
});

test('non-web platform returns safe no-op controllers',()=>{
  globalThis.__mockPlatform.OS='ios';try {const c=mountInfiniteCanvas({current:null},{current:null});assert.deepEqual(c.getViewportSize(),{width:0,height:0});c.cleanup();bindCanvasShortcuts({current:null},{})();} finally {globalThis.__mockPlatform.OS='web';}
});


test('drawer selection observer is scoped, released, and safe on native',()=>{
 const listeners=new Map(), inside={}, outside={}; let active=true;
 const doc={getSelection:()=>({isCollapsed:!active,rangeCount:1,anchorNode:inside,focusNode:outside,getRangeAt:()=>({intersectsNode:()=>false})}),addEventListener:(k,f)=>listeners.set(k,f),removeEventListener:(k)=>listeners.delete(k)};
 const ref={current:{ownerDocument:doc,contains:node=>node===inside}}; const calls=[];
 assert.equal(hasActiveTextSelection(ref),true); const cleanup=observeTextSelection(ref,value=>calls.push(value));
 active=false;listeners.get('selectionchange')();assert.deepEqual(calls,[false]);cleanup();assert.equal(listeners.size,0);
 globalThis.__mockPlatform.OS='ios';assert.equal(hasActiveTextSelection(ref),false);observeTextSelection(ref,()=>assert.fail())();assert.equal(listeners.size,0);globalThis.__mockPlatform.OS='web';
});
