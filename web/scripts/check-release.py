"""Check the built publication files without starting a server."""
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlparse
import hashlib
import json
import struct
from zipfile import ZipFile
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[1]
dist = root / 'dist'
origin = 'https://gifcroplab.com'
pages = {'/': 'index.html', '/gif-editor/': 'gif-editor/index.html', '/crop-gif-to-circle/': 'crop-gif-to-circle/index.html', '/resize-gif/': 'resize-gif/index.html', '/compress-gif/': 'compress-gif/index.html', '/whatsapp-sticker-maker/': 'whatsapp-sticker-maker/index.html', '/image-to-gif/': 'image-to-gif/index.html', '/head-bop-animation-maker/': 'head-bop-animation-maker/index.html', '/privacy/': 'privacy/index.html', '/licenses/': 'licenses/index.html'}
cards = json.loads((root / 'scripts/social-cards.json').read_text(encoding='utf-8'))
card_images = {card['path']: card['output'] for card in cards}
social_images = set(card_images.values())
assert set(card_images) == pages.keys() - {'/licenses/'}
assert len(cards) == len(card_images) == len(social_images)


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.canonical, self.h1, self.description = [], 0, []
        self.refs = []
        self.noindex = False
        self.social = {}
        self.icons = []

        self.structured_data = []
        self.json_ld = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'script' and a.get('type') == 'application/ld+json':
            self.json_ld = []
        if tag == 'h1': self.h1 += 1
        if tag == 'link' and a.get('rel') == 'canonical': self.canonical.append(a.get('href'))
        if tag == 'link' and a.get('rel') == 'icon' and a.get('sizes') == '512x512':
            self.icons.append(a.get('href'))
        if tag == 'meta' and a.get('name') == 'description': self.description.append(a.get('content'))
        if tag == 'meta' and a.get('name') == 'robots': self.noindex |= 'noindex' in a.get('content', '')
        if tag == 'meta':
            key = a.get('property') or a.get('name') or ''
            if key.startswith(('og:', 'twitter:')):
                self.social.setdefault(key, []).append(a.get('content'))
        for key in ('href', 'src', 'srcset'):
            if a.get(key): self.refs.append(a[key])


    def handle_data(self, data):
        if self.json_ld is not None:
            self.json_ld.append(data)

    def handle_endtag(self, tag):
        if tag == 'script' and self.json_ld is not None:
            self.structured_data.append(json.loads(''.join(self.json_ld)))
            self.json_ld = None


def target(path):
    return dist / (pages[path] if path in pages else path.lstrip('/'))


for url, name in pages.items():
    page = Page()
    page.feed((dist / name).read_text(encoding='utf-8'))
    assert page.canonical == [origin + url], (name, page.canonical)
    assert page.h1 == 1 and len(page.description) == 1 and page.description[0], name
    assert page.noindex == (url == '/licenses/'), name
    assert page.icons == ['/logo-512.png'], name
    if url in card_images:
        image = origin + '/' + card_images[url]
        for key, value in {
            'og:url': origin + url, 'og:image': image, 'og:image:width': '1200',
            'og:image:height': '630', 'twitter:card': 'summary_large_image', 'twitter:image': image,
        }.items():
            assert page.social.get(key) == [value], (name, key, page.social.get(key))
        for key in ('og:title', 'og:description', 'og:image:alt', 'twitter:title', 'twitter:description', 'twitter:image:alt'):
            assert len(page.social.get(key, [])) == 1 and page.social[key][0], (name, key)
    if url in {'/', '/compress-gif/'}:
        assert '/whatsapp-sticker-maker/' in page.refs, name
    if url in {'/', '/crop-gif-to-circle/', '/resize-gif/', '/compress-gif/', '/whatsapp-sticker-maker/'}:
        assert '/image-to-gif/' in page.refs, name
    if url == '/image-to-gif/':
        assert '/compress-gif/' in page.refs and '/video-to-gif/' not in page.refs, name
    if url not in {'/privacy/', '/licenses/'}:
        markup, = page.structured_data
        assert markup['@context'] == 'https://schema.org', name
        app, *breadcrumbs = markup.get('@graph', [markup])
        assert app['@type'] == 'WebApplication' and app['url'] == origin + url, name
        assert app['name'] and app['description'] == page.description[0], name
        assert app['offers'] == {'@type': 'Offer', 'price': 0}, name
        if url == '/':
            assert not breadcrumbs, name
        else:
            trail, = breadcrumbs
            assert trail['@type'] == 'BreadcrumbList', name
            assert [(item['position'], item['item']) for item in trail['itemListElement']] == [
                (1, origin + '/'), (2, origin + url)
            ], name
    for ref in page.refs:
        parsed = urlparse(ref)
        if parsed.scheme and parsed.netloc != 'gifcroplab.com': continue
        if not parsed.path: continue
        assert parsed.path.startswith('/'), (name, ref)
        assert target(parsed.path).is_file(), (name, ref)

locs = [x.text for x in ET.parse(dist / 'sitemap.xml').findall('.//{http://www.sitemaps.org/schemas/sitemap/0.9}loc')]
assert sorted(locs) == sorted(origin + url for url in pages if url != '/licenses/')
not_found = Page()
not_found.feed((dist / '404.html').read_text(encoding='utf-8'))
assert not_found.noindex and not_found.h1 == 1 and not not_found.canonical, '404.html'
assert '/' in not_found.refs, '404 must link home'
for ref in not_found.refs:
    parsed = urlparse(ref)
    if parsed.scheme and parsed.netloc != 'gifcroplab.com': continue
    assert parsed.path.startswith('/') and target(parsed.path).is_file(), ('404.html', ref)
assert 'Sitemap: ' + origin + '/sitemap.xml' in (dist / 'robots.txt').read_text()
image_sizes = dict.fromkeys(social_images, (1200, 630))
image_sizes.update({'apple-touch-icon.png': (180, 180), 'favicon.png': (32, 32),
                    'logo-512.png': (512, 512), 'logo-512-dark.png': (512, 512)})
for name, size in image_sizes.items():
    data = (dist / name).read_bytes()
    assert data[:8] == b'\x89PNG\r\n\x1a\n' and struct.unpack('>II', data[16:24]) == size

notices = sorted((root / 'public/licenses').glob('*.txt'))
assert len(notices) == 10, 'third-party notice count'
for source in notices:
    assert source.read_bytes() == (dist / 'licenses' / source.name).read_bytes(), source.name
files = sorted(str(p.relative_to(dist)).replace('\\', '/') for p in dist.rglob('*') if p.is_file())
source_files = {'source/gifsicle-1.92-source.zip', 'source/README.txt', 'source/provenance.json'}
provenance = json.loads((dist / 'source/provenance.json').read_text(encoding='utf-8'))
archive_path = dist / 'source/gifsicle-1.92-source.zip'
assert hashlib.sha256(archive_path.read_bytes()).hexdigest() == provenance['archive']['sha256']
with ZipFile(archive_path) as archive:
    assert archive.testzip() is None
    for required in ['gifsicle-1.92/src/gifsicle.c', 'gifsicle-1.92/COPYING', 'wasm-codecs/packages/gifsicle/Dockerfile', 'wasm-codecs/packages/gifsicle/build.sh', 'wasm-codecs/packages/gifsicle/src/pre.ts', 'wasm-codecs/packages/gifsicle/lib/pre.js', 'gifsicle-wasm-browser/src/build.js', 'gifsicle-wasm-browser/LICENSE']:
        assert required in archive.namelist(), required
    wasm = archive.read('gifsicle-wasm-browser/src/gifsicle.wasm')
    assert hashlib.sha256(wasm).hexdigest() == provenance['core']['wasmSha256']
examples = {
    f'examples/{name}.{ext}'
    for name in ('gif-crop-before', 'gif-crop-after', 'gif-freeform-before', 'gif-freeform-after', 'gif-circle-after', 'gif-resize-sailboat-before', 'gif-resize-sailboat-after', 'gif-compress-sailboat-after', 'gif-compress-aurora-before', 'gif-compress-aurora-after')
    for ext in ('gif', 'png')
}
examples |= {
    f'examples/avatar-{name}.{ext}'
    for name in ('robot-before', 'robot-circle', 'cat-before', 'cat-square', 'cat-circle')
    for ext in ('gif', 'png')
}
examples |= {
    'examples/sticker-reaction-cat-before.gif',
    'examples/sticker-reaction-cat-before.png',
    'examples/sticker-reaction-cat-after.webp',
    'examples/sticker-reaction-cat-after.png',
}
examples |= {f'examples/head-bop/portrait-{name}.{ext}' for name in 'ab' for ext in ('jpg','png')}
examples |= {f'examples/head-bop/style-{style}.png' for style in ('original','cutout','sticker')}
segmentation = {f'head-segment/{name}' for name in ('worker.js', 'vision_bundle.mjs', 'selfie.tflite')}
segmentation |= {f'head-segment/vision_wasm{variant}_internal.{ext}' for variant in ('', '_nosimd') for ext in ('js','wasm')}
expected = segmentation | set(pages.values()) | {'404.html', 'robots.txt', 'sitemap.xml', '_headers', 'favicon.svg'} | set(image_sizes) | {'licenses/' + p.name for p in notices} | source_files | examples
assert {p for p in files if not p.startswith('assets/')} == expected
webp_wasm, = [p for p in files if p.startswith('assets/webp-wasm-') and p.endswith('.wasm')]
assert (dist / webp_wasm).read_bytes().startswith(b'\x00asm')
assert all(Path(p).suffix in {'.js', '.css'} or p == webp_wasm
           for p in files if p.startswith('assets/'))
print(json.dumps({'pages': list(pages), 'files': files, 'checks': 'canonical, H1, description, structured data, internal targets, sitemap, 404 noindex and home link, icons, original license bytes, publication file allowlist', 'sha256': {name: hashlib.sha256((dist / name).read_bytes()).hexdigest() for name in files}}, indent=2))
