// Separate pill interior from surrounding surface: ink = common non-fill colour INSIDE the circle.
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
  // Fill = most common colour overall (the pill dominates a tight crop).
  const freq=new Map(); const pix=[];
  for(let y=0;y<img.h;y++)for(let x=0;x<img.w;x++){const i=(y*img.w+x)*img.ch;const p=[img.data[i],img.data[i+1],img.data[i+2]];pix.push({x,y,p});const k=p.join(',');freq.set(k,(freq.get(k)??0)+1);}
  const fillKey=[...freq.entries()].sort((a,b)=>b[1]-a[1])[0][0];
  const fill=fillKey.split(',').map(Number);
  // Interior points: pixels whose 8-neighbourhood is all near-fill (i.e. strictly inside the disc).
  const near=(a,b)=>Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])+Math.abs(a[2]-b[2])<40;
  const at=(x,y)=>{const i=(y*img.w+x)*img.ch;return [img.data[i],img.data[i+1],img.data[i+2]];};
  const interiorInk=new Map(); let innerCount=0;
  for(const {x,y,p} of pix){
    if(x<1||y<1||x>=img.w-1||y>=img.h-1) continue;
    const ring=[at(x-1,y),at(x+1,y),at(x,y-1),at(x,y+1),at(x-1,y-1),at(x+1,y+1),at(x-1,y+1),at(x+1,y-1)];
    if(!ring.every(n=>near(n,fill))) continue;
    innerCount++;
    if(!near(p,fill)){const k=p.join(',');interiorInk.set(k,(interiorInk.get(k)??0)+1);}
  }
  const ink=[...interiorInk.entries()].map(([k,c])=>({rgb:k.split(',').map(Number),c})).sort((a,b)=>b.c-a.c);
  console.log(theme, JSON.stringify({
    crop:[img.w,img.h],
    fill:{hex:hex(fill),share:+(freq.get(fillKey)/pix.length).toFixed(3)},
    enclosedPixels: innerCount,
    inkInsidePill: ink.slice(0,5).map(e=>({hex:hex(e.rgb),c:e.c,ratio:Number(cr(fill,e.rgb).toFixed(2))})),
  }));
}
