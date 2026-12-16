import { cutHead, drawHead, refine, prepareCut } from './head-cutout.js';
import { inspectImage } from './gif/image-source.js';
import { bindResultGIF } from './gif/editor-transfer.js';

const el = id => document.getElementById(id);
const crop = el('crop'), view = el('view'), files = el('files');
const mode = el('mode'), speed = el('speed'), amp = el('amp'), zoom = el('zoom');
let faces = [], selected = 0, demo, result, drag;
let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
let beat = 0, last = performance.now();

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

// Original apple, bear and chick portraits.
function portrait(i) {
  const c = canvas(512), ctx = c.getContext('2d');
  function oval(x,y,w,h,color,angle=0) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x,y,w,h,angle,0,Math.PI*2);
    ctx.fill();
  }
  const ink = '#302137', fill = ['#ff6963','#c88aff','#ffcf49'][i];
  if (i === 1) for (const x of [117,395]) {
    oval(x,138,66,66,fill);
    oval(x,138,39,39,'#8843bb');
  }
  if (i === 0) {
    oval(255,100,12,55,ink,-.25);
    oval(305,69,55,26,'#26ad7e',-.55);
  }
  oval(256,278,202,176,fill);
  if (i === 1) oval(256,340,90,70,'#ffe7cb');
  for (const x of [170,342]) {
    oval(x,256,21,33,ink);
    oval(x-5,246,7,9,'white');
    oval(x+(x<256?-28:28),319,35,19,'#f64f79aa');
  }
  if (i === 2) oval(256,312,47,24,'#f87726');
  else {
    if (i === 1) oval(256,304,24,17,ink);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(256,315,37,.25,Math.PI-.25);
    ctx.stroke();
  }
  return c;
}

function invalidate() {
  if (result) URL.revokeObjectURL(el('save').href);
  result = null;
  el('encoded').removeAttribute('src');
  el('save').removeAttribute('href');
  el('result-empty').hidden = false;
  el('result-filled').hidden = true;
  el('make').disabled = !faces.length;
  const size = +el('size').value;
  if (view.width!==size) view.width=view.height=size;
  el('preview-info').textContent = mode.selectedOptions[0].textContent+' · '+speed.value+' BPM · '+el('size').value+' × '+el('size').value+' px';
  el('result-filled').querySelector('.transfer-error')?.remove();
  el('error').textContent = el('notice').textContent = '';
}

function updateCrop() {
  const face = faces[selected], {image, tile} = face;
  const ctx = tile.getContext('2d');
  ctx.clearRect(0,0,512,512);
  if (face.style==='original') {
    face.zoom = +zoom.value;
    el('scale').textContent = face.zoom + '%';
    const scale = face.zoom / 100 / Math.min(image.width,image.height);
    const w = image.width*scale, h = image.height*scale;
    const clamp = (x,d) => Math.max((1-d)/2,Math.min((d-1)/2,x));
    face.x = clamp(face.x,w);
    face.y = clamp(face.y,h);
    ctx.save();
    ctx.beginPath();
    ctx.arc(256,256,256,0,2*Math.PI);
    ctx.clip();
    ctx.drawImage(image,512*((1-w)/2+face.x),512*((1-h)/2+face.y),512*w,512*h);
    ctx.restore();
  } else {
    drawHead(face);
  }
  for (const c of [crop,face.thumb]) {
    const target = c.getContext('2d');
    target.clearRect(0,0,c.width,c.height);
    target.drawImage(tile,0,0,c.width,c.height);
  }
  invalidate();
  render(view,beat);
}

function select(i) {
  selected = i;
  faces.forEach((f,j) => f.thumb.parentElement.setAttribute('aria-pressed',String(i===j)));
  const face = faces[i], original = face.style==='original';
  el('styles').hidden = !!demo && demo!=='photos';
  for (const b of el('styles').children) b.setAttribute('aria-pressed',String(b.dataset.style===face.style));
  crop.classList.toggle('isolated',!original);
  crop.tabIndex = original ? 0 : -1;
  crop.setAttribute('aria-label',original ? 'Move photo with arrow keys' : 'Processed face');
  zoom.parentElement.hidden = !original;
  el('crop-hint').hidden = !original;
  el('refine').hidden = original;
  el('outline-label').hidden = face.style!=='sticker';
  el('outline').value = face.outline;
  el('outline-value').textContent = face.outline+' px';
  zoom.value = face.zoom;
  updateCrop();
}

for (const button of el('styles').children) {
  button.onclick = async () => {
    const face = faces[selected], style = button.dataset.style;
    if (style===face.style) return;
    try {
      if (style!=='original' && !face.cut) face.cut = await cutHead(face.image);
      face.style = style;
      select(selected);
    } catch(error) {
      if(error.name!=='AbortError') el('error').textContent=error.message;
    }
  };
}
el('outline').oninput = e => {
  faces[selected].outline = +e.target.value;
  el('outline-value').textContent = e.target.value+' px';
  updateCrop();
};
el('refine').onclick = () => refine(faces[selected].cut,updateCrop);

function load(images, sample = '', append = false, preset = 'combo', cuts = []) {
  if (!append) {
    for (const face of faces) face.image.close?.();
    faces = [];
  }
  demo = sample;
  images.forEach((image,i) => faces.push({
    image, cut:cuts[i], style:cuts[i]?'sticker':'original', outline:13,
    x:0, y:0, zoom:100, tile:canvas(512), thumb:canvas(80)
  }));
  el('stage').hidden = true;
  el('actions').hidden = el('work').hidden = el('make').disabled = false;
  el('filename').textContent = demo ? 'Sample · '+faces.length+' / 4' : faces.length+' / 4 photos';
  el('faces').replaceChildren();
  faces.forEach((face,i) => {
    const button = document.createElement('button');
    button.setAttribute('aria-label','Edit face '+(i+1));
    button.append(face.thumb);
    button.onclick = () => select(i);
    el('faces').append(button);
  });
  faces.forEach((_,i) => select(i));
  el('add').disabled = !demo && faces.length===4;
  el('add').textContent = demo ? 'Choose photos' : 'Add photos ('+faces.length+'/4)';
  el('remove').disabled = !!demo;
  mode.value = faces.length>1 ? preset : 'solo';
  for (const option of mode.options) option.disabled = faces.length===1 && option.value!=='solo';
  el('mode-help').textContent = mode.selectedOptions[0].dataset.help;
  beat = 0;
  select(0);
}

function clearEditor() {
  for (const face of faces) face.image.close?.();
  faces=[];
  demo='';
  beat=0;
  el('faces').replaceChildren();
  for (const c of [view,crop]) c.getContext('2d').clearRect(0,0,c.width,c.height);
  el('filename').textContent='No photos selected';
  el('actions').hidden=el('work').hidden=el('make').disabled=true;
  el('stage').hidden=false;
  for (const option of mode.options) option.disabled=false;
  mode.value='combo';
  el('mode-help').textContent=mode.selectedOptions[0].dataset.help;
  settings();
}
el('clear').onclick=clearEditor;
el('choose').onclick=el('add').onclick=()=>files.click();
files.onchange=()=>{
  const list=[...files.files];
  files.value='';
  addPhotos(list);
};
const area=el('input-area');
area.ondragover=e=>{
  if(!e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  el('stage').classList.add('drag-over');
};
area.ondragleave=e=>{
  if(!area.contains(e.relatedTarget)) el('stage').classList.remove('drag-over');
};
area.ondrop=e=>{
  e.preventDefault();
  el('stage').classList.remove('drag-over');
  addPhotos([...e.dataTransfer.files]);
};
async function addPhotos(list) {
  const images=[];
  if (!list.length) return;
  el('editor').inert = el('samples').inert = true;
  try {
    if (list.length+(demo ? 0 : faces.length)>4) throw new Error('Choose up to four photos in total.');
    for (const file of list) {
      const type = await inspectImage(file);
      images.push(await createImageBitmap(file.slice(0,file.size,type)));
    }
    load(images,'',!demo);
  } catch (error) {
    images.forEach(image => image.close());
    el('error').textContent = error.message;
  } finally {
    el('editor').inert = el('samples').inert = false;
  }
};
el('remove').onclick = () => {
  faces.splice(selected,1)[0].image.close();
  if (faces.length) load([],'',true);
  else clearEditor();
};
crop.onpointerdown = e => {
  if (faces[selected].style!=='original') return;
  crop.setPointerCapture(e.pointerId);
  drag = {id:e.pointerId,x:e.clientX,y:e.clientY};
};
crop.onlostpointercapture = () => drag = null;
crop.onpointermove = e => {
  if (drag?.id !== e.pointerId) return;
  faces[selected].x += (e.clientX-drag.x)/crop.clientWidth;
  faces[selected].y += (e.clientY-drag.y)/crop.clientHeight;
  drag.x = e.clientX;
  drag.y = e.clientY;
  updateCrop();
};
crop.onkeydown = e => {
  const delta = {ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
  if (!delta) return;
  e.preventDefault();
  faces[selected].x += delta[0]/100;
  faces[selected].y += delta[1]/100;
  updateCrop();
};
zoom.oninput = updateCrop;

function group() {
  return faces.length && mode.value==='solo' ? [faces[selected]] : faces;
}

// A round ends before the next lead direction. Combo adds four unison beats.
function roundLength(count, preset=mode.value) {
  if (preset==='together') return 1;
  return preset==='combo' ? count+4 : count;
}

function render(c,t,items=group(),preset=mode.value,strength=amp.value/100,bg=el('bg').value) {
  if (!items.length) return;
  const ctx = c.getContext('2d'), n = c.width;
  ctx.clearRect(0,0,n,n);
  if (bg) {
    ctx.fillStyle = bg;
    ctx.fillRect(0,0,n,n);
  }
  const count = items.length, d = n * (count===1 ? .79 : .94/count);

  const phase = t%1;
  const length = roundLength(count,preset);
  const slot = Math.floor(t)%length;
  const together = preset==='together' || slot>=count;
  const lead = Math.floor(t/length)%2 ? 1 : -1;
  const direction = slot>=count && (slot-count)%2===0 ? -lead : lead;
  const dip = strength*Math.sin(Math.PI*phase)**2;
  // Pivot below the face center so the head leans into each nod.
  const pivot = d*.1;
  items.forEach(({tile},i) => {
    const nod = together || i===slot ? dip : 0;
    ctx.save();
    ctx.translate(n*(i+.5)/count,n*.5+pivot+d*(.06*nod-.03*strength));
    ctx.rotate(direction*nod*Math.PI/12);
    ctx.translate(0,-pivot);
    ctx.scale(1,1-nod*.035);
    ctx.drawImage(tile,-d/2,-d/2,d,d);
    ctx.restore();
  });
}
mode.addEventListener('input', () => {
  beat = 0;
  el('mode-help').textContent = mode.selectedOptions[0].dataset.help;
});
function settings() {
  el('tempo').textContent = speed.value+' BPM';
  el('amount').textContent = amp.value+'%';
  invalidate();
  render(view,beat);
}
for (const input of [mode,speed,amp,el('bg'),el('size')]) input.oninput = settings;
const pause = el('pause');
pause.textContent = paused ? 'Play' : 'Pause';
pause.onclick = () => {
  paused = !paused;
  pause.textContent = paused ? 'Play' : 'Pause';
};
clearEditor();
setupExamples();
function tick(now) {
  if (faces.length && !paused && !document.hidden && now-last>=32) {
    beat += Math.min(now-last,100)*speed.value/60000;
    last = now;
    render(view,beat);
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

el('make').onclick = () => {
  invalidate();
  const c = canvas(+el('size').value), ctx = c.getContext('2d',{willReadFrequently:true});
  // Each face leans slightly in the opposite direction on its next turn.
  const steps = Math.round(1200/speed.value), frames = steps*roundLength(group().length)*2;
  const worker = new Worker(new URL('./gif/head-bop-worker.js',import.meta.url),{type:'module'});
  el('editor').inert = el('samples').inert = true;
  function finish(message) {
    worker.terminate();
    el('editor').inert = el('samples').inert = false;
    el('notice').textContent = message;
  }
  worker.onerror = () => finish('Could not create the GIF. Try a smaller size.');
  worker.onmessage = async ({data}) => {
    if (data instanceof Blob) {
      result = new File([data],'head-bop.gif',{type:'image/gif'});
      el('save').href = URL.createObjectURL(result);
      el('encoded').src = el('save').href;
      try {
        await el('encoded').decode();
      } catch {
        invalidate();
        finish('Could not preview the GIF. Try a smaller size.');
        return;
      }
      el('result-empty').hidden = true;
      el('result-filled').hidden = false;
      el('result-info').textContent = c.width+' × '+c.width+' px · '+Math.ceil(data.size/1024)+' KB · Loops forever';
      finish('Your GIF is ready below.');
      el('save').focus({preventScroll:true});
      el('preview').scrollIntoView({block:'start'});
      return;
    }
    send(data);
  };
  function send(index) {
    el('notice').textContent = 'Creating GIF… '+(index+1)+' / '+frames;
    render(c,index/steps);
    const pixels = ctx.getImageData(0,0,c.width,c.height).data;
    const at = i => Math.round(i*6000/(speed.value*steps))*10;
    worker.postMessage({pixels,index,frames,size:c.width,delay:at(index+1)-at(index),transparent:!el('bg').value},[pixels.buffer]);
  }
  send(0);
};
bindResultGIF(el('save'), () => result);

// Keep sample assets and animation time separate from the user's workspace.
async function samplePortrait(id) {
  async function read(ext,size) {
    const image = new Image();
    image.src = '/examples/head-bop/portrait-'+id+'.'+ext;
    await image.decode();
    const c = canvas(size);
    c.getContext('2d').drawImage(image,0,0,size,size);
    return c;
  }
  const [image,mask] = await Promise.all([read('jpg',768),read('png',256)]);
  return {image,cut:prepareCut(image,mask)};
}

function setupExamples() {
  const examples = {
    apple: {ids:[0],preset:'solo',bpm:100,depth:75},
    trio: {ids:[0,1,2],preset:'combo',bpm:140,depth:100},
    photos: {ids:['a','b'],preset:'together',bpm:125,depth:85}
  };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  for (const article of document.querySelectorAll('[data-example]')) {
    const key=article.dataset.example;
    const {ids,preset,bpm,depth}=examples[key];
    const button=article.querySelector('button');
    const [before,after]=article.querySelectorAll('canvas');
    let items, visible=false, frame, last=0;
    function animate(now) {
      if (!visible || !items) return;
      if (now-last>40 || !last) {
        render(after,reduced.matches?0:now*bpm/60000,items,preset,depth/100,'');
        last=now;
      }
      if (!reduced.matches) frame=requestAnimationFrame(animate);
    }
    async function prepare() {
      button.disabled=true;
      try {
        items=await Promise.all(ids.map(async id=>{
          if(key!=='photos') return {image:portrait(id)};
          return samplePortrait(id);
        }));
        const step=before.width/items.length;
        const size=Math.min(256,step-8);
        items.forEach((item,i)=>{
          before.getContext('2d').drawImage(item.image,step*i+(step-size)/2,(before.height-size)/2,size,size);
          if(item.cut) {
            item.tile=canvas(512);
            drawHead({...item,style:'sticker',outline:13});
          } else item.tile=item.image;
        });
        animate(performance.now());
      } catch {
        items=null;
        button.textContent='Retry sample';
      } finally {button.disabled=false}
    }
    const observer=new IntersectionObserver(([entry])=>{
      visible=entry.isIntersecting;
      cancelAnimationFrame(frame);
      if (visible && !items && !button.disabled) prepare();
      else if (visible) animate(performance.now());
    });
    observer.observe(article);
    button.onclick=async()=>{
      if(!items) await prepare();
      if(!items) return;
      button.textContent='Try this sample';
      if(faces.length && !demo && !confirm('Replace your current photos and edits with this sample?')) return;
      speed.value=bpm;
      amp.value=depth;
      el('bg').value='';
      el('size').value='256';
      load(items.map(i=>i.image),key,false,preset,items.map(i=>i.cut && {...i.cut}));
      settings();
      el('editor').scrollIntoView({block:'start'});
      el('add').focus({preventScroll:true});
    };
  }
}
