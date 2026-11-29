import * as THREE from '/Users/tranducquan/Working/Personal/task-management/node_modules/three/build/three.module.js';
import { RoundedBoxGeometry } from '/Users/tranducquan/Working/Personal/task-management/node_modules/three/examples/jsm/geometries/RoundedBoxGeometry.js';
const U = new THREE.Vector3(1,1,1);
const cache = new Map();
const rb=(w,h,d,r=.06)=>{const k=`r${w}|${h}|${d}|${r}`;if(!cache.has(k)){let g=new RoundedBoxGeometry(w,h,d,2,r);if(g.index){const f=g.toNonIndexed();g.dispose();g=f;}cache.set(k,g);}return cache.get(k);};
const cy=(rt,rb2,h,s=12)=>{const k=`c${rt}|${rb2}|${h}|${s}`;if(!cache.has(k)){let g=new THREE.CylinderGeometry(rt,rb2,h,s);if(g.index){const f=g.toNonIndexed();g.dispose();g=f;}cache.set(k,g);}return cache.get(k);};
const box=(g,x,y,z,rx=0,ry=0,rz=0)=>{const c=g.clone();const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(rx,ry,rz));c.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x,y,z),q,U));c.computeBoundingBox();return c.boundingBox;};
const union=(bs)=>bs.reduce((a,b)=>a.union(b),new THREE.Box3().makeEmpty());

function chair(cz){
 const parts=[
 [rb(.86,.006,.8,.02),0,.016,0,0,0,0],
 [cy(.12,.15,.1,10),0,.14,0,0,0,0],
 ];
 for(let i=0;i<5;i++){const a=i*Math.PI*2/5;parts.push([rb(.07,.05,.48,.025),Math.sin(a)*.22,.13,Math.cos(a)*.22,0,a,0],[cy(.055,.055,.05,8),Math.sin(a)*.45,.07,Math.cos(a)*.45,0,0,0]);}
 parts.push(
 [cy(.055,.075,.34,10),0,.34,0,0,0,0],
 [cy(.045,.045,.18,8),0,.55,0,0,0,0],
 [rb(.045,.03,.16,.015),.09,.44,-.04,0,.5,0],
 [rb(.66,.09,.62,.1),0,.5,0,0,0,0],
 [rb(.62,.11,.58,.1),0,.565,0,0,0,0],
 [rb(.6,.5,.11,.1),0,.94,.28,-.11,0,0],
 [rb(.52,.32,.1,.09),0,1.2,.33,-.13,0,0],
 [rb(.06,.46,.07,.03),-.27,.77,.22,-.14,0,0],
 [rb(.08,.055,.38,.04),-.27,.75,.02,0,0,0],
 [rb(.1,.045,.3,.04),-.27,.79,0,0,0,0],
 [rb(.06,.46,.07,.03),.27,.77,.22,-.14,0,0],
 [rb(.08,.055,.38,.04),.27,.75,.02,0,0,0],
 [rb(.1,.045,.3,.04),.27,.79,0,0,0,0],
 );
 return union(parts.map(([g,x,y,z,rx,ry,rz])=>box(g,x,y,cz+z,rx,ry,rz)));
}
function taskDesk(){
 const parts=[
 [rb(1.08,.13,.78,.06),0,.76,-.18],
 [rb(.09,.68,.09,.03),-.44,.37,-.48],[rb(.09,.68,.09,.03),.44,.37,-.48],[rb(.09,.68,.09,.03),-.44,.37,.12],[rb(.09,.68,.09,.03),.44,.37,.12],
 [rb(.56,.025,.36,.02),0,.85,0],
 [rb(.52,.34,.025,.02),0,1.02,-.16,-.14],
 [cy(.075,.08,.13,10),.4,.885,.22],
 ];
 return union(parts.map(([g,x,y,z,rx=0,ry=0,rz=0])=>box(g,x,y,z,rx,ry,rz)));
}
function directorDesk(){
 const parts=[
 [rb(3.35,.16,1.45,.11),0,.76,0],
 ...[[-1.55,-.6],[1.55,-.6],[-1.55,.6],[1.55,.6]].map(([x,z])=>[rb(.12,.68,.12,.04),x,.37,z]),
 [rb(.92,.46,.66,.08),-.72,.46,-.1],
 [rb(.72,.025,.025,.01),-.72,.55,.24],
 [rb(.72,.025,.025,.01),-.72,.37,.24],
 [rb(.86,.52,.07,.06),.05,1.1,-.3],
 [rb(.79,.45,.02,.04),.05,1.1,-.25],
 [cy(.045,.045,.24,10),.05,.93,-.3],
 [cy(.18,.2,.05,12),.05,.84,-.3],
 [rb(.72,.045,.25,.03),.05,.86,.28],
 [rb(.72,.14,.04,.02),0,.91,.73],
 [rb(.6,.04,.01,.004),0,.91,.755],
 [rb(.36,.018,.01,.004),-.1,.88,.757],
 [rb(1.5,.02,.22,.01),0,.87,.72],
 [cy(.075,.085,.16,12),.92,.94,.22],
 [rb(.13,.012,.13,.01),.92,.842,.22],
 [cy(.18,.2,.05,12),1.03,.94,.22,0,Math.PI/2],
 [rb(.52,.035,.38,.04),-.92,.87,-.18,0,.08],
 [rb(.46,.025,.3,.03),-.92,.9,-.18,0,.08],
 [cy(.035,.035,.34,8),1.08,.96,-.18,0,0,Math.PI/2],
 [rb(.34,.06,.22,.03),1.05,.87,.36],
 [cy(.13,.15,.035,12),-1.12,.87,.12],
 [cy(.025,.035,.3,8),-1.12,1.03,.12],
 [cy(.05,.16,.13,12),-1.12,1.23,.12],
 [cy(.14,.14,.012,12),-1.12,1.17,.12],
 [rb(.32,.006,.26,.01),-1.12,.855,.3],
 [rb(.26,.02,.18,.02),-.1,.86,.42,0,.1],
 [rb(.2,.012,.12,.01),-.1,.875,.42,0,.1],
 [rb(.4,.006,.012,.005),-.72,.872,.4,0,-.14],
 [rb(.4,.006,.012,.005),-.72,.872,.47,0,-.14],
 [rb(.4,.006,.012,.005),-.72,.872,.54,0,-.14],
 [rb(1.9,.04,.07,.02),0,.66,-.56],
 [cy(.014,.014,.26,7),-.5,.865,-.34,0,0,Math.PI/2],
 [cy(.014,.014,.26,7),-.44,.865,-.34,0,0,Math.PI/2],
 [rb(2.5,.006,1.1,.02),0,.847,0],
 ];
 return union(parts.map(([g,x,y,z,rx=0,ry=0,rz=0])=>box(g,x,y,z,rx,ry,rz)));
}
const task=taskDesk(), director=directorDesk(), cTask=chair(.86), cDirector=chair(1.45);
const f=n=>+n.toFixed(3);
console.log(JSON.stringify({
 taskDeskFront:f(task.max.z), taskChairMin:f(cTask.min.z), taskGap:f(cTask.min.z-task.max.z),
 directorDeskFront:f(director.max.z), directorChairMin:f(cDirector.min.z), directorGap:f(cDirector.min.z-director.max.z),
 topDeskFront:f(box(rb(1.08,.13,.78,.06),0,.76,-.18).max.z)
},null,2));
