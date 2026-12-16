// Classic worker: the MediaPipe runtime loads WASM glue via importScripts.
let segmenter;
async function init() {
  const {FilesetResolver, ImageSegmenter} = await import('./vision_bundle.mjs');
  const base = new URL('.', self.location.href);
  return ImageSegmenter.createFromOptions(await FilesetResolver.forVisionTasks(base.href.slice(0,-1)), {
    baseOptions: {modelAssetPath: new URL('selfie.tflite', base).href, delegate:'CPU'},
    canvas: new OffscreenCanvas(1,1),
    runningMode:'IMAGE', outputConfidenceMasks:true, outputCategoryMask:false
  });
}

self.onmessage = async ({data}) => {
  try {
    segmenter ??= await init();
    const mask = extract(data);
    self.postMessage({mask}, [mask.data.buffer]);
  } catch(error) {
    self.postMessage({error: error.message==='no-face' ? 'no-face' : 'unavailable'});
  } finally {
    data.close();
  }
};

function extract(src) {
  const masks=segmenter.segment(src);
  try {
    const [,hair,,face,,other]=masks.confidenceMasks.map(m=>m.getAsFloat32Array());
    const {width:w,height:h}=masks.confidenceMasks[0];
    const n=w*h, prob=new Float32Array(n), labels=new Int32Array(n);
    for(let i=0;i<n;i++) prob[i]=hair[i]+face[i]+other[i];
    // Select the connected foreground region with the most face evidence.
    let best=0,score=0,id=0;
    const queue=new Int32Array(n);
    for(let i=0;i<n;i++) {
      if(labels[i] || prob[i]<.32) continue;
      labels[i]=++id;
      let count=1,total=0;
      queue[0]=i;
      for(let k=0;k<count;k++){
        const j=queue[k];
        total+=face[j];
        for(const q of [j-w,j+w,j-1,j+1]) {
          if(q<0||q>=n||Math.abs(q%w-j%w)>1||labels[q]||prob[q]<.32) continue;
          labels[q]=id;queue[count++]=q;
        }
      }
      if(total>score){score=total;best=id}
    }
    if(score<n*.002) throw new Error('no-face');
    const pixels=new ImageData(w,h);
    let x0=w,y0=h,x1=0,y1=0;
    for(let i=0;i<n;i++) {
      if(labels[i]!==best)continue;
      const x=i%w,y=Math.floor(i/w);
      x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
      pixels.data[4*i+3]=255*(prob[i]-.32)/.38;
    }
    // Fill enclosed gaps smaller than 0.4% of the head box, never open spaces.
    const area=(x1-x0+1)*(y1-y0+1);
    for(let i=0;i<n;i++){
      if(labels[i]===best || labels[i]===-1)continue;
      let open=false,count=1;
      labels[i]=-1;queue[0]=i;
      for(let k=0;k<count;k++){
        const j=queue[k];
        if(j<w||j>=n-w||j%w===0||j%w===w-1)open=true;
        for(const q of [j-w,j+w,j-1,j+1]){
          if(q<0||q>=n||Math.abs(q%w-j%w)>1||labels[q]===best||labels[q]===-1)continue;
          labels[q]=-1;queue[count++]=q;
        }
      }
      if(!open && count<area*.004)for(let j=0;j<count;j++)pixels.data[queue[j]*4+3]=255;
    }
    // Remove small notches along the upper hairline, leaving lower hair strands alone.
    const radius=Math.round((x1-x0+1)*.025);
    if(radius>0){
      const alpha=pixels.data;
      const tmp=new Uint8ClampedArray(n);
      const end=Math.floor(y0+(y1-y0)*.43);
      for(let y=y0;y<=end;y++)for(let x=x0;x<=x1;x++){
        let m=0;
        for(let j=Math.max(x0,x-radius);j<=Math.min(x1,x+radius);j++)m=Math.max(m,alpha[4*(y*w+j)+3]);
        tmp[y*w+x]=m;
      }
      for(let y=y0;y<=end;y++)for(let x=x0+radius;x<=x1-radius;x++){
        let m=255;
        for(let j=x-radius;j<=x+radius;j++)m=Math.min(m,tmp[y*w+j]);
        alpha[4*(y*w+x)+3]=m;
      }
    }
    return pixels;
  } finally {
    masks.close();
  }
}
