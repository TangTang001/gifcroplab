"""Audit a locally built English tool page. Requires Python Playwright and Chrome."""
import argparse
from collections import Counter
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
from threading import Thread
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
STOP = set("""a an the and or for to of on in at as is are was were be been being
by from with into out up down over under than through if then when where how why
what which who that this these those it its you your yours i me my we our they
their them he she can could may will would do does did have has had not no so
but both each all any just one two three four more most other also before after
about there here same again while without""".split())


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def analyse(text):
    # Never join tokens across visible blocks, sentences, or intervening stop words.
    lines = [re.findall(r"[a-z]+(?:'[a-z]+)?", part.lower().replace('’', "'"))
             for part in re.split(r'[.!?;:\n|·,]+', text)]
    total = sum(map(len, lines))
    report = {'words': total}
    for n in range(1, 5):
        counts = Counter()
        quarters = [Counter() for _ in range(4)]
        offset = 0
        for words in lines:
            for i in range(len(words)-n+1):
                key = ' '.join(words[i:i+n])
                counts[key] += 1
                quarters[(offset+i)*4//total][key] += 1
            offset += len(words)
        def top(filtered):
            rows = []
            for term, hits in counts.most_common():
                tokens = term.split()
                if filtered and (tokens[0] in STOP or tokens[-1] in STOP):
                    continue
                rows.append([term,hits,round(100*hits/total,3),[q[term] for q in quarters]])
                if len(rows)==12:
                    break
            return rows
        report[str(n)] = {'raw':top(False), 'content':top(True)}
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('page',nargs='?',default='head-bop-animation-maker')
    parser.add_argument('--json',type=Path)
    parser.add_argument('--report',type=Path,help='Write a Markdown summary')
    parser.add_argument('--check',action='store_true',help='Check Head Bop editorial targets')
    args = parser.parse_args()
    path = args.page.strip('/')
    if not (ROOT/'dist'/path/'index.html').is_file():
        parser.error('Run npm run build first.')
    with ThreadingHTTPServer(('127.0.0.1',0),partial(Local,directory=ROOT/'dist')) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='chrome')
            page = browser.new_page(viewport={'width':1366,'height':900})
            origin = f'http://127.0.0.1:{server.server_port}'
            page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(origin+'/') else r.abort())
            page.goto(origin+'/'+path+'/')
            reports = {'initial':analyse(page.inner_text('body'))}
            page.eval_on_selector_all('main details','els=>els.forEach(e=>e.open=true)')
            reports['expanded'] = analyse(page.inner_text('body'))
            reports['editorial'] = analyse(page.evaluate("""[...document.querySelectorAll(
                'main > .intro, main > .crop-example, main > .how-section, main > .faq-section, main > .support-section'
            )].map(e=>e.innerText).join('\\n')"""))
            browser.close()
        server.shutdown()
    if args.json:
        args.json.write_text(json.dumps(reports,indent=2),encoding='utf8')
    if args.report:
        lines = [f'# Keyword audit · /{path}/', '',
                 'Density = exact occurrences / English word count × 100. Each phrase counts once per match.',
                 'Q1–Q4 count phrase starts in four equal word spans, in reading order.',
                 'Content rankings omit terms beginning or ending with common function words. Raw rankings retain them. No stemming or keyword bonuses.',
                 'Initial includes visible controls. Expanded adds FAQ answers. Editorial covers the introduction, examples, guides and expanded FAQ without the editor or site chrome.', '']
        for scope, stats in reports.items():
            lines.extend([f"## {scope.title()} · {stats['words']} words", ''])
            for n in '1234':
                lines.extend([f'### {n}-grams', '', '| Rank | Content | Hits | Density | Q1 / Q2 / Q3 / Q4 | Raw | Hits |', '|---:|---|---:|---:|---|---|---:|'])
                for rank,(entry,raw) in enumerate(zip(stats[n]['content'],stats[n]['raw']),1):
                    term,hits,density,quarters=entry
                    split=' / '.join(map(str,quarters))
                    lines.append(f'| {rank} | {term} | {hits} | {density}% | {split} | {raw[0]} | {raw[1]} |')
                lines.append('')
        args.report.write_text(chr(10).join(lines),encoding='utf8')
    for scope, stats in reports.items():
        print(scope, stats['words'], 'words')
        for n in '1234':
            print(n, stats[n]['content'][:5])
    if args.check:
        full = reports['expanded']
        if not 1200 <= full['words'] <= 1600 or not 1200 <= reports['editorial']['words'] <= 1600:
            parser.error('Word count outside target')
        targets = {'1': ['animation','head','bop','gif','headbop'],
                   '2': ['head bop','headbop animation','bop animation'],
                   '3': ['head bop animation','headbop animation maker','head bop gif']}
        for n, terms in targets.items():
            top = {row[0] for row in full[n]['content'][:5]}
            if not top.issuperset(terms):
                parser.error('Review top terms: '+str(set(terms)-top))
        for n, phrase in [('2','headbop animation'),('3','head bop animation')]:
            rows = reports['editorial'][n]['content']
            if not any(row[0]==phrase and all(row[3]) for row in rows):
                parser.error('Check distribution: '+phrase)
        if full['3']['content'][0][0]!='head bop animation':
            parser.error('Review primary three-word phrase')


if __name__=='__main__':
    main()
