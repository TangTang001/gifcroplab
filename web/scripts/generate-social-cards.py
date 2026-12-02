"""Export logos and share cards from a Vite build using Python Playwright."""
import argparse
from base64 import b64encode
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / 'public'
SCRIPTS = ROOT / 'scripts'


class LocalHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def image_url(data):
    return 'data:image/png;base64,' + b64encode(data).decode('ascii')


def export_logos(page):
    mark = (PUBLIC / 'favicon.svg').read_text(encoding='utf-8')
    page.set_viewport_size({'width': 512, 'height': 512})
    for filename, background in (
        ('logo-512.png', 'transparent'),
        ('logo-512-dark.png', '#111827'),
    ):
        page.set_content(f'''<!doctype html><style>
            body {{ margin: 0; height: 100vh; display: grid; place-items: center; background: {background}; }}
            svg {{ width: 368px; height: 368px; }}
        </style>{mark}''')
        page.screenshot(path=PUBLIC / filename, omit_background=True)


def preview_image(page, origin, card):
    if 'preview' in card:
        return (PUBLIC / card['preview']).read_bytes()

    page.goto(origin + card['path'])
    if 'inputs' in card:
        page.locator('#file').set_input_files([PUBLIC / name for name in card['inputs']])
    if 'cropHeight' in card:
        page.add_style_tag(content=f"main {{ max-height: {card['cropHeight']}px; overflow: hidden; }}")
    return page.locator(card['capture']).screenshot()


def export_cards(browser, origin):
    context = browser.new_context(viewport={'width': 1200, 'height': 630}, device_scale_factor=1)
    context.route('**/*', lambda route: route.continue_() if route.request.url.startswith(origin + '/') else route.abort())
    capture = context.new_page()
    card_page = context.new_page()
    logo = image_url((PUBLIC / 'logo-512.png').read_bytes())
    template = (SCRIPTS / 'social-card.html').read_text(encoding='utf-8')
    cards = json.loads((SCRIPTS / 'social-cards.json').read_text(encoding='utf-8'))
    for card in cards:
        preview = image_url(preview_image(capture, origin, card))
        card_page.set_content(template)
        card_page.evaluate('''({title, subtitle, logo, preview}) => {
            document.querySelector('#heading').textContent = title;
            document.querySelector('#subtitle').textContent = subtitle;
            document.querySelector('#brand-icon').src = logo;
            document.querySelector('#preview').src = preview;
            return Promise.all(Array.from(document.images, image => image.decode()));
        }''', {**card, 'logo': logo, 'preview': preview})
        card_page.screenshot(path=PUBLIC / card['output'])
        print(card['output'])
    context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--executable-path', help='Use an installed Chrome or Chromium instead of Playwright Chromium.')
    args = parser.parse_args()
    dist = ROOT / 'dist'
    if not (dist / 'image-to-gif/index.html').is_file():
        parser.error('Run npm run build before capturing tool pages.')
    handler = partial(LocalHandler, directory=dist)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(executable_path=args.executable_path)
                export_logos(browser.new_page(device_scale_factor=1))
                export_cards(browser, f'http://127.0.0.1:{server.server_port}')
                browser.close()
        finally:
            server.shutdown()


if __name__ == '__main__':
    main()
