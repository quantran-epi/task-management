// Radius-based: inside the pill disc, ink = most common colour that is NOT the fill (and not its AA blend).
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
  const img=decodePng(fs.readFileSync(`.workspace/uiux-reviewer/phase3-uat/verify/v-badge-${theme}.png`));
  const freq=new Map();
  for(let y=0;y<img.h;y++)for(let x=0;x<img.w;x++){const i=(y*img.w+x)*img.ch;const p=[img.data[i],img.data[i+1],img.data[i+2]];const k=p.join(',');freq.set(k,(freq.get(k)??0)+1);}
  const fill=[...freq.entries()].sort((a,b)=>b[1]-a[1])[0][0].split(',').map(Number);
  const cx=(img.w-1)/2, cy=(img.h-1)/2;
  const R=Math.min(cx,cy)*0.72; // stay well inside the disc edge
  const inside=new Map();
  for(let y=0;y<img.h;y++)for(let x=0;x<img.w;x++){
    const dx=x-cx, dy=y-cy; if(dx*dx+dy*dy>R*R) continue;
    const i=(y*img.w+x)*img.ch; const p=[img.data[i],img.data[i+1],img.data[i+2]];
    const k=p.join(','); inside.set(k,(inside.get(k)??0)+1);
  }
  const entries=[...inside.entries()].map(([k,c])=>({rgb:k.split(',').map(Number),c}))
    .filter(e=>e.rgb.join(',')!==fill.join(','))
    .sort((a,b)=>b.c-a.c);
  // Ink candidates: frequent enough to be a glyph stroke, not an AA edge.
  const glyph=entries.filter(e=>e.c>=12).slice(0,4).map(e=>({hex:hex(e.rgb),c:e.c,ratio:Number(cr(fill,e.rgb).toFixed(2))}));
  // Worst case across glyph pixels: the glyph colour with LOWEST contrast to fill.
  const worst=entries.filter(e=>e.c>=12).map(e=>cr(fill,e.rgb)).sort((a,b)=>a-b)[0];
  console.log(theme, JSON.stringify({crop:[img.w,img.h],radius:+R.toFixed(1),fill:hex(fill),glyph,worstGlyphContrast:worst?Number(worst.toFixed(2)):null}));
}
