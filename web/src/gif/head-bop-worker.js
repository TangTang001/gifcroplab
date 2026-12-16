import { GIFEncoder, applyPalette, quantize } from 'gifenc';

const gif = GIFEncoder();
self.onmessage = ({data:{pixels,index,frames,size,delay,transparent}}) => {
  // Reserve index zero for transparency and clear the previous pose between frames.
  const palette = quantize(pixels,transparent ? 255 : 256);
  const indices = applyPalette(pixels,palette);
  if (transparent) {
    palette.unshift([0,0,0]);
    for (let i=0; i<indices.length; i++) {
      indices[i] = pixels[i*4+3]<128 ? 0 : indices[i]+1;
    }
  }
  gif.writeFrame(indices,size,size,{palette,delay,transparent,transparentIndex:0,dispose:2,repeat:0});
  if (index+1<frames) return self.postMessage(index+1);
  gif.finish();
  self.postMessage(new Blob([gif.bytesView()],{type:'image/gif'}));
};
