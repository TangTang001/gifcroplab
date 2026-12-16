const el = id => document.getElementById(id);
const loading = el('loading'), dialog = el('touchup'), paint = el('paint');
const side = paint.width;
const ctx = c => c.getContext('2d');
function surface(size=side) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

let worker, idleTimer;
function release() {
  worker?.terminate();
  worker = null;
  clearTimeout(idleTimer);
}

export async function cutHead(image) {
  const photo = surface();
  const scale = side/Math.max(image.width,image.height);
  const w = image.width*scale, h = image.height*scale;
  ctx(photo).drawImage(image,(side-w)/2,(side-h)/2,w,h);
  let timer, bitmap;
  clearTimeout(idleTimer);
  try {
    loading.showModal();
    bitmap = await createImageBitmap(photo);
    if (!loading.open) throw new DOMException('Cancelled','AbortError');
    worker ??= new Worker('/head-segment/worker.js');
    const data = await new Promise((resolve,reject) => {
      const fail = () => reject(new Error('Cutout unavailable. Keep Original or try again in a WebGL-enabled browser.'));
      const cancel = () => reject(new DOMException('Cancelled','AbortError'));
      timer = setTimeout(fail,90000);
      loading.oncancel = cancel;
      el('cancel-cut').onclick = cancel;

      worker.onmessage = ({data}) => {

        if (data.error==='no-face') reject(new Error('No clear face found. Try a closer portrait or keep Original.'));
        else if (data.error) fail();
        else resolve(data.mask);
      };
      worker.onerror = fail;

      worker.postMessage(bitmap,[bitmap]);
    });
    idleTimer = setTimeout(release,30000);
    const raw = surface(data.width);
    ctx(raw).putImageData(data,0,0);
    return prepareCut(photo,raw);
  } catch(error) {
    release();
    throw error;
  } finally {
    clearTimeout(timer);
    if (worker) worker.onmessage = worker.onerror = null;
    loading.oncancel = el('cancel-cut').onclick = null;
    bitmap?.close();
    loading.close();
  }
}

export function prepareCut(photo,raw) {
  const mask = surface();
  ctx(mask).imageSmoothingQuality = 'high';
  ctx(mask).drawImage(raw,0,0,side,side);
  return {photo,mask,initial:raw,head:fitHead(photo,mask)};
}

function masked(photo,mask) {
  const c = surface(), g = ctx(c);
  g.drawImage(photo,0,0);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(mask,0,0);
  return c;
}

function fitHead(photo,mask) {
  const cut = masked(photo,mask);
  const pixels = ctx(cut).getImageData(0,0,side,side).data;
  let left=side, top=side, right=-1, bottom=-1;
  for (let i=0; i<side*side; i++) {
    if (pixels[i*4+3]<64) continue;
    const x=i%side, y=Math.floor(i/side);
    left=Math.min(left,x); right=Math.max(right,x);
    top=Math.min(top,y); bottom=Math.max(bottom,y);
  }
  if (right<0) throw new Error('Restore part of the photo before applying changes.');
  const span = Math.max(right-left+1,bottom-top+1)*1.16;
  const head = surface(512);
  ctx(head).drawImage(cut,(left+right+1-span)/2,(top+bottom+1-span)/2,span,span,0,0,512,512);
  return head;
}

export function drawHead(face) {
  const {tile,cut,style,outline} = face;
  const g = ctx(tile);
  if (style==='sticker') {
    g.save();
    const steps = Math.ceil(2*Math.PI*outline);
    for(let i=0;i<steps;i++) {
      const angle=2*Math.PI*i/steps;
      g.drawImage(cut.head,Math.round(outline*Math.cos(angle)),Math.round(outline*Math.sin(angle)));
    }
    g.globalCompositeOperation='source-in';
    g.fillStyle='#fff';
    g.fillRect(0,0,512,512);
    g.restore();
  }
  g.drawImage(cut.head,0,0);
}

export function refine(cut,onApply) {
  const mask = surface(), brush = ctx(mask), dest = ctx(paint);
  brush.drawImage(cut.mask,0,0);
  const undo=[], redo=[];
  let restoring=false, point=null;
  const snapshot = () => brush.getImageData(0,0,side,side);
  function remember() {
    if (undo.length===12) undo.shift();
    undo.push(snapshot());
    redo.length=0;
  }
  function redraw() {
    dest.clearRect(0,0,side,side);
    dest.drawImage(cut.photo,0,0);
    dest.globalCompositeOperation='destination-in';
    dest.drawImage(mask,0,0);
    dest.globalCompositeOperation='destination-over';
    dest.globalAlpha=.2;
    dest.drawImage(cut.photo,0,0);
    dest.globalAlpha=1;
    dest.globalCompositeOperation='source-over';
    el('undo').disabled=!undo.length;
    el('redo').disabled=!redo.length;
    el('paint-error').textContent='';
  }
  function history(from,to) {
    to.push(snapshot());
    brush.putImageData(from.pop(),0,0);
    redraw();
  }
  el('undo').onclick=()=>history(undo,redo);
  el('redo').onclick=()=>history(redo,undo);
  el('reset-mask').onclick=()=>{
    remember();
    brush.clearRect(0,0,side,side);
    brush.imageSmoothingQuality='high';
    brush.drawImage(cut.initial,0,0,side,side);
    redraw();
  };
  function tool(restore,pan=false) {
    paint.style.touchAction=pan?'pan-x pan-y':'none';
    paint.style.cursor=pan?'grab':'crosshair';
    el('pan').setAttribute('aria-pressed',String(pan));
    restoring=restore;
    el('erase').setAttribute('aria-pressed',String(!restore && !pan));
    el('restore').setAttribute('aria-pressed',String(restore));
  }
  el('erase').onclick=()=>tool(false);
  el('restore').onclick=()=>tool(true);
  el('pan').onclick=()=>tool(false,true);
  tool(false);
  function stroke(e) {
    const rect=paint.getBoundingClientRect();
    const x=(e.clientX-rect.left)*side/rect.width, y=(e.clientY-rect.top)*side/rect.height;
    brush.globalCompositeOperation=restoring?'source-over':'destination-out';
    brush.lineWidth=+el('brush').value;
    brush.lineCap='round';
    brush.beginPath();
    if (point) {
      brush.moveTo(point.x,point.y);
      brush.lineTo(x,y);
      brush.stroke();
    } else {
      brush.arc(x,y,brush.lineWidth/2,0,2*Math.PI);
      brush.fill();
    }
    brush.globalCompositeOperation='source-over';
    point={x,y,id:e.pointerId};
    redraw();
  }
  paint.onpointerdown=e=>{
    if (point || e.button!==0) return;
    if (paint.style.cursor==='grab') {
      if (e.pointerType==='touch') return;
      paint.setPointerCapture(e.pointerId);
      point={id:e.pointerId,pan:true};
      return;
    }
    paint.setPointerCapture(e.pointerId);
    remember();
    stroke(e);
  };
  paint.onpointermove=e=>{
    if (point?.id!==e.pointerId) return;
    if (point.pan) paint.parentElement.scrollBy(-e.movementX,-e.movementY);
    else stroke(e);
  };
  paint.onlostpointercapture=()=>point=null;
  el('magnify').value=100;
  paint.style.width='100%';
  el('magnify').oninput=e=>paint.style.width=e.target.value+'%';
  el('discard').onclick=()=>dialog.close();
  el('apply').onclick=()=>{
    try { cut.head=fitHead(cut.photo,mask); }
    catch(error) { el('paint-error').textContent=error.message; return; }
    cut.mask=mask;
    dialog.close();
    onApply();
  };
  dialog.onclose=()=>{
    undo.length=redo.length=0;
    for(const b of dialog.querySelectorAll('button')) b.onclick=null;
    paint.onpointerdown=paint.onpointermove=paint.onlostpointercapture=null;
    dest.clearRect(0,0,side,side);
    el('magnify').oninput=null;
    dialog.onclose=null;
  };
  redraw();
  dialog.showModal();
}
