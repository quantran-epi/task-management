// Re-analyse saved badge PNGs: pill fill = mode colour; ink = the frequent colour furthest from it.
import fs from 'node:fs';
import zlib from 'node:zlib';
function decodePng(buf){let pos=8,w=0,h=0,bd=0,ct=0;const idat=[];while(pos<buf.length){const len=buf.readUInt32BE(pos);const type=buf.toString('ascii',pos+4,pos+8);const data=buf.subarray(pos+8,pos+8+len);if(type==='IHDR'){w=data.readUInt32BE(0);h=data.readUInt32BE(4);bd=data[8];ct=data[9];if(data[12]!==0)throw new Error('interlaced');}else if(type==='IDAT')idat.push(data);else if(type==='IEND')break;pos+=12+len;}
if(bd!==8)throw new Error('bd'+bd);const ch=ct===6?4:ct===2?3:0;const raw=zlib.inflateSync(Buffer.concat(idat));const stride=w*ch;const out=Buffer.alloc(h*stride);
for(let y=0;y<h;y++){const f=raw[y*(stride+1)];const line=raw.subarray(y*(stride+1)+1,(y+1)*(stride+1));const cur=out.subarray(y*stride,(y+1)*stride);const prev=y>0?out.subarray((y-1)*stride,y*stride):null;
for(let x=0;x<stride;x++){const a=x>=ch?cur[x-ch]:0;const b=prev?prev[x]:0;const c=prev&&x>=ch?prev[x-ch]:0;let v=line[x];if(f===1)v+=a;else if(f===2)v+=b;else if(f===3)v+=(a+b)>>1;else if(f===4){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);v+=(pa<=pb&&pa<=pc)?a:(pb<=pc?b:c);}cur[x]=v&255;}}
return {w,h,ch,data:out};}
const lum=([r,g,b])=>{const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b)};
const cr=(a,b)=>{const l1=lum(a),l2=lum(b);return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05)};
const hex=([r,g,b])=>'#'+[r,g,b].map(v=>v.toString(16).padStart(2,'0')).join('');
for (const theme of ['light','dark']) {
  const img=decodePng(fs.readFileSync(`/tmp/p3v-out/v-badge-${theme}.png`));
  const freq=new Map();
  for(let y=0;y<img.h;y++)for(let x=0;x<img.w;x++){const i=(y*img.w+x)*img.ch;const k=`${img.data[i]},${img.data[i+1]},${img.data[i+2]}`;freq.set(k,(freq.get(k)??0)+1);}
  const total=img.w*img.h;
  const list=[...freq.entries()].map(([k,c])=>({rgb:k.split(',').map(Number),c})).sort((a,b)=>b.c-a.c);
  const pill=list[0];
  const inked=list.slice(1).filter(e=>e.c>=Math.max(8, total*0.004));
  const ranked=inked.map(e=>({...e,ratio:Number(cr(pill.rgb,e.rgb).toFixed(2))})).sort((a,b)=>b.ratio-a.ratio);
  console.log(theme, JSON.stringify({size:[img.w,img.h],pill:{hex:hex(pill.rgb),share:+(pill.c/total).toFixed(3)},top:list.slice(0,6).map(e=>({hex:hex(e.rgb),c:e.c,ratio:Number(cr(pill.rgb,e.rgb).toFixed(2))})),bestInk:ranked[0]?{hex:hex(ranked[0].rgb),c:ranked[0].c,ratio:ranked[0].ratio}:null}));
}
