import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { editorTemplate } from './editor-template.js';
export default defineConfig({
  plugins: [editorTemplate()],
  worker: { format: 'es' },
  optimizeDeps: {
    include: ['gifuct-js', 'gifenc', 'mp4box'],
    // Keep the encoder module beside its relative .wasm URL in dev.
    exclude: ['wasm-webp'],
  },
  build: { rollupOptions: { input: {
    home: fileURLToPath(new URL('./index.html', import.meta.url)),
    gifEditor: fileURLToPath(new URL('./gif-editor/index.html', import.meta.url)),
    circle: fileURLToPath(new URL('./crop-gif-to-circle/index.html', import.meta.url)),
    resize: fileURLToPath(new URL('./resize-gif/index.html', import.meta.url)),
    compress: fileURLToPath(new URL('./compress-gif/index.html', import.meta.url)),
    sticker: fileURLToPath(new URL('./whatsapp-sticker-maker/index.html', import.meta.url)),
    headBop: fileURLToPath(new URL('./head-bop-animation-maker/index.html', import.meta.url)),
    imageToGif: fileURLToPath(new URL('./image-to-gif/index.html', import.meta.url)),
    privacy: fileURLToPath(new URL('./privacy/index.html', import.meta.url)),
    licenses: fileURLToPath(new URL('./licenses/index.html', import.meta.url)),
  } } },
});
