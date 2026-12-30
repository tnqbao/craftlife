"use client";
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {ArrowLeft,ArrowRight,Box,Cpu,Monitor,Server,Wrench,Amphora} from 'lucide-react';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {categories,type Model} from '@/lib/catalog';

const N=categories.length;
const wrap=(n:number)=>((n%N)+N)%N;
const relative=(n:number)=>wrap(n+N/2)-N/2;
const P={forest:0x354c40,clay:0xc66d46,sand:0xe4d9c8,ivory:0xf2ede4,ink:0x262924};
const icons=[Server,Box,Cpu,Monitor,Wrench,Amphora];
const mat=(color:number,roughness=.7)=>new THREE.MeshStandardMaterial({color,roughness});
function block(g:THREE.Group,w:number,h:number,d:number,x:number,y:number,z:number,color:number){
 const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat(color));m.position.set(x,y,z);g.add(m);return m;
}
function cylinder(g:THREE.Group,r:number,h:number,x:number,y:number,z:number,color:number,segments=48){
 const m=new THREE.Mesh(new THREE.CylinderGeometry(r,r,h,segments),mat(color));m.position.set(x,y,z);g.add(m);return m;
}
// Real meshes, not rendered images. The first two are replaced by catalog GLBs.
function illustration(i:number){
 const g=new THREE.Group();
 if(i<2){
  block(g,1.8,.82,1.05,0,.52,0,i===0?P.forest:P.clay);
  for(let n=0;n<11;n++)block(g,.065,.72,.035,-.78+n*.156,.52,.54,P.sand);
  block(g,1.88,.09,1.13,0,.98,0,P.ink);
  if(i===0)for(let n=0;n<5;n++)block(g,.15,.04,.55,-.57+n*.28,1.04,0,P.sand);
  else block(g,.95,.016,.25,0,1.035,0,P.ink);
 }else if(i===2){
  block(g,1.65,.13,1.18,0,.18,0,P.forest);
  block(g,.64,.13,.62,0,.31,0,P.ink);block(g,.42,.02,.4,0,.39,0,0xb9b6ab);
  for(let n=0;n<7;n++)for(const z of [-.36,.36])block(g,.045,.035,.15,-.27+n*.09,.27,z,0xb8a27a);
  for(let n=0;n<9;n++)cylinder(g,.045,.15,-.68+n*.17,.29,.48,0xb8a27a,16);
  block(g,.38,.22,.37,.58,.35,-.25,0xb9b6ab);block(g,.28,.1,.29,-.62,.3,-.26,P.clay);
  for(let n=0;n<3;n++)block(g,.1,.04,.25,.4+n*.14,.27,.18,P.sand);
  g.rotation.x=.19;
 }else if(i===3){
  block(g,1.66,.95,.14,0,.86,0,P.ink);block(g,1.48,.77,.035,0,.86,.085,P.forest);
  block(g,.17,.68,.14,0,.4,-.05,P.sand);block(g,.9,.1,.52,0,.095,.09,P.sand);
  block(g,1.19,.09,.38,0,.1,.83,P.clay);
  for(let n=0;n<8;n++)for(let j=0;j<3;j++)block(g,.11,.025,.075,-.49+n*.14,.155,.71+j*.12,P.sand);
 }else if(i===4){
  block(g,1.04,.45,.78,-.3,.26,0,P.clay);
  for(const x of [-.63,.03])block(g,.13,.65,.84,x,.39,0,P.sand);
  const wrench=new THREE.Group();block(wrench,.19,1.18,.17,0,.76,0,0x818c83);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(.27,.095,12,36,Math.PI*1.58),mat(0x818c83,.48));
  ring.rotation.z=-.68;ring.position.y=1.43;wrench.add(ring);
  cylinder(wrench,.14,.17,0,.18,0,0x818c83).rotation.x=Math.PI/2;
  wrench.rotation.z=-.48;wrench.position.set(.48,0,.11);g.add(wrench);
 }else{
  const pts=[[.28,0],[.48,.05],[.62,.28],[.6,.56],[.38,.86],[.24,1.19],[.29,1.28],[.22,1.28],[.18,1.18],[.31,.84],[.53,.52],[.54,.29],[.24,.06]].map(([x,y])=>new THREE.Vector2(x,y));
  g.add(new THREE.Mesh(new THREE.LatheGeometry(pts,64),mat(P.clay)));
  for(let n=0;n<10;n++){
   const ring=new THREE.Mesh(new THREE.TorusGeometry(.48+.10*Math.sin(n/10*Math.PI),.012,5,48),mat(0x9d5339));
   ring.rotation.x=Math.PI/2;ring.position.y=.12+n*.036;g.add(ring);
  }
 }
 return g;
}
function dispose(o:THREE.Object3D){
 o.traverse(n=>{if(n instanceof THREE.Mesh){n.geometry.dispose();for(const m of Array.isArray(n.material)?n.material:[n.material]){for(const v of Object.values(m))if(v instanceof THREE.Texture)v.dispose();m.dispose();}}});
}
export function CategoryOrbit({models}:{models:Model[]}){
 const host=useRef<HTMLDivElement>(null),phase=useRef(0),target=useRef(0);
 const drag=useRef<{x:number;start:number;step:number;moved:boolean}|null>(null);
 const [selected,setSelected]=useState(0),[ready,setReady]=useState(false),[fallback,setFallback]=useState(false),[dragging,setDragging]=useState(false),[compact,setCompact]=useState(false);
 const choose=(next:number)=>{target.current=next;setSelected(wrap(next));};
 const shift=(step:number)=>choose(Math.round(target.current)+step);
 const select=(index:number)=>choose(Math.round(target.current)+relative(index-wrap(Math.round(target.current))));
 useEffect(()=>{
  const el=host.current;if(!el)return;
  let renderer:THREE.WebGLRenderer;
  try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'});}catch{setFallback(true);const resizeFallback=()=>setCompact(el.clientWidth<650);const observer=new ResizeObserver(resizeFallback);observer.observe(el);resizeFallback();return()=>observer.disconnect();}
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.16;
  renderer.domElement.setAttribute('aria-hidden','true');el.appendChild(renderer.domElement);
  const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-6,6,2.5,-2.5,.01,100);
  camera.position.set(0,4.7,11);camera.lookAt(0,.82,0);
  scene.add(new THREE.HemisphereLight(0xfff5e7,0x77766c,2.2));
  const key=new THREE.DirectionalLight(0xfff2dd,3.1);key.position.set(-4,6,4);scene.add(key);
  const fill=new THREE.DirectionalLight(0xe1e8df,1.5);fill.position.set(4,3,-5);scene.add(fill);
  const forest=new THREE.Color(P.forest),clay=new THREE.Color(P.clay);
  const objects=categories.map((_,i)=>{
   const group=new THREE.Group();scene.add(group);
   const base=cylinder(group,.91,.18,0,.09,0,P.forest),top=cylinder(group,.94,.105,0,.23,0,P.forest);
   cylinder(group,.93,.025,0,.17,0,P.sand);
   const object=new THREE.Group();object.position.y=.52;group.add(object);
   const placeholder=illustration(i);object.add(placeholder);object.rotation.y=-.38;
   return {group,object,placeholder,topMaterial:top.material as THREE.MeshStandardMaterial,baseMaterial:base.material as THREE.MeshStandardMaterial};
  });
  let alive=true,frame=0,step=2.18,last=0;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)'),loader=new GLTFLoader();
  ['/assets/container-mini-pc-v2.glb','/assets/container.glb'].forEach((url,i)=>{
   loader.load(url,({scene:glb})=>{
    if(!alive){dispose(glb);return;}
    const bounds=new THREE.Box3().setFromObject(glb),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3()),scale=1.85/Math.max(size.x,size.y,size.z);
    glb.scale.setScalar(scale);glb.position.set(-center.x*scale,-bounds.min.y*scale,-center.z*scale);
    const item=objects[i];item.object.remove(item.placeholder);dispose(item.placeholder);item.object.add(glb);
   },undefined,()=>{/* Retain the original procedural category illustration. */});
  });
  function resize(){
   const w=el!.clientWidth,h=el!.clientHeight;if(!w||!h)return;
   const small=w<650;setCompact(small);
   const width=small?5.75:10.95,height=width*h/w;
   camera.left=-width/2;camera.right=width/2;camera.top=height/2;camera.bottom=-height/2;
   camera.updateProjectionMatrix();renderer.setSize(w,h);step=small?1.93:2.18;
  }
  const observer=new ResizeObserver(resize);observer.observe(el);resize();
  const tick=(time:number)=>{
   if(!alive)return;
   const dt=Math.min((time-(last||time))/1000,.05);last=time;
   const delta=target.current-phase.current;
   phase.current+=reduced.matches?delta:delta*(1-Math.exp(-dt*(drag.current?22:11)));
   if(Math.abs(delta)<.0005)phase.current=target.current;
   for(let i=0;i<N;i++){
    const r=relative(i-phase.current),a=Math.abs(r),emphasis=Math.max(0,1-a);
    const item=objects[i],scale=(1-.15*Math.min(a,2))*Math.min(1,Math.max(0,(2.7-a)/.5));
    item.group.visible=scale>.025;item.group.position.set(r*step,-.05+.16*Math.min(a,2),-.36*a*a);
    item.group.scale.setScalar(Math.max(.001,scale));item.topMaterial.color.copy(forest).lerp(clay,emphasis);
    item.baseMaterial.color.copy(forest).lerp(clay,emphasis*.68);item.object.rotation.y=-.38+r*.10;
    item.object.position.y=.52+emphasis*.09+(reduced.matches?0:Math.sin(time*.0018+i)*.028);
   }
   renderer.render(scene,camera);frame=requestAnimationFrame(tick);
  };
  frame=requestAnimationFrame(tick);setReady(true);
  const lost=(e:Event)=>{e.preventDefault();alive=false;cancelAnimationFrame(frame);setFallback(true);};
  renderer.domElement.addEventListener('webglcontextlost',lost);
  return()=>{alive=false;cancelAnimationFrame(frame);observer.disconnect();renderer.domElement.removeEventListener('webglcontextlost',lost);dispose(scene);renderer.dispose();renderer.domElement.remove();};
 },[]);
 const active=categories[selected],count=models.filter(m=>m.category===active.id).length,visible=compact?[-1,0,1]:[-2,-1,0,1,2];
 const finish=()=>{if(!drag.current)return;choose(Math.round(target.current));drag.current=null;setDragging(false);};
 return <section className="category-orbit" aria-labelledby="orbit-title" aria-roledescription="carousel">
  <div className="orbit-heading"><div><h1 id="orbit-title">Explore by category</h1><p>Find your next build.</p></div><Link href="/categories" className="orbit-all">All categories <ArrowRight size={16}/></Link></div>
  <div className="orbit-stage">
   <div className="orbit-guide" aria-hidden="true"/>
   <div ref={host} className={'orbit-canvas'+(dragging?' dragging':'')} style={fallback?{visibility:'hidden'}:undefined} tabIndex={fallback?-1:0} aria-label="Drag left or right, or use arrow keys to rotate categories"
    onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();shift(e.key==='ArrowLeft'?-1:1);}}}
    onPointerDown={e=>{if(e.button!==0)return;drag.current={x:e.clientX,start:target.current,step:e.currentTarget.clientWidth/(compact?3:5),moved:false};e.currentTarget.setPointerCapture(e.pointerId);setDragging(true);}}
    onPointerMove={e=>{const d=drag.current;if(!d)return;const distance=d.x-e.clientX;if(Math.abs(distance)>5)d.moved=true;if(d.moved)target.current=d.start+distance/d.step;}}
    onPointerUp={e=>{const d=drag.current;if(d&&!d.moved){const rect=e.currentTarget.getBoundingClientRect(),slot=Math.round((e.clientX-rect.left-rect.width/2)/d.step);choose(Math.round(d.start)+Math.max(compact?-1:-2,Math.min(compact?1:2,slot)));}finish();}}
    onPointerCancel={finish} onLostPointerCapture={finish}/>
   {(!ready||fallback)&&<div className="orbit-fallback">{visible.map(offset=>{const i=wrap(selected+offset),Icon=icons[i];return <button key={i} aria-label={categories[i].title} onClick={()=>select(i)} className={offset===0?'active':''}><Icon strokeWidth={1.3}/><span/></button>;})}</div>}
   <button className="orbit-arrow orbit-prev" aria-label="Previous category" onClick={()=>shift(-1)}><ArrowLeft size={19}/></button>
   <button className="orbit-arrow orbit-next" aria-label="Next category" onClick={()=>shift(1)}><ArrowRight size={19}/></button>
  </div>
  <div className="orbit-labels">{visible.map(offset=>{const i=wrap(selected+offset);return <button key={i} onClick={()=>select(i)} aria-current={offset===0?'true':undefined} className={offset===0?'active':''}>{categories[i].title}</button>;})}</div>
  <div className="orbit-selection" aria-live="polite"><p>{active.description} <span>·</span> {count} {count===1?'model':'models'}</p><Link href={'/explore?category='+active.id} className="orbit-explore">Explore {active.title} <ArrowRight size={16}/></Link></div>
  <div className="orbit-bottom"><div className="orbit-dots" aria-label="Select a category">{categories.map((c,i)=><button key={c.id} aria-label={'Select '+c.title} aria-current={selected===i?'true':undefined} onClick={()=>select(i)} className={selected===i?'active':''}/>)}</div><span className="orbit-hint">Drag to rotate</span></div>
 </section>;
}
