import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./', import.meta.url));
const editorHeadings = {
  '/index.html': 'Crop GIF editor',
  '/compress-gif/index.html': 'Compress GIF editor',
  '/resize-gif/index.html': 'Resize GIF editor',
  '/crop-gif-to-circle/index.html': 'Circle GIF editor',
  '/whatsapp-sticker-maker/index.html': 'Sticker editor',
  '/head-bop-animation-maker/index.html': 'Head Bop Animation editor',
  '/image-to-gif/index.html': 'Image to GIF editor',
  '/gif-editor/index.html': 'GIF editor tools',
};

export function editorTemplate() {
  return {
    name: 'editor-template',
    transformIndexHtml(html, { filename }) {
      const path = '/' + relative(root, filename).split(sep).join('/');
      const heading = editorHeadings[path];
      if (!heading) return html;
      const cropperCurrent = path === '/index.html' ? ' aria-current="page"' : '';
      const editorCurrent = path === '/gif-editor/index.html' ? ' aria-current="page"' : '';
      const bopCurrent = path === '/head-bop-animation-maker/index.html' ? ' aria-current="page"' : '';
      return html
        .replace('<!-- editor-heading -->', `<h2 id="editor-title">${heading}</h2>`)
        .replace('<!-- gif-cropper-link -->', `<a class="cropper-nav-link" href="/"${cropperCurrent}>GIF Cropper</a>`)
        .replace('<!-- gif-editor-link -->', `<a href="/gif-editor/"${editorCurrent}>GIF Editor</a><a href="/head-bop-animation-maker/"${bopCurrent}>Head Bop Animation Maker</a>`);
    },
  };
}
