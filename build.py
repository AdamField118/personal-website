#!/usr/bin/env python3
"""Build the site: site/ -> public/.

    python3 build.py           build public/
    python3 build.py --serve   build, then preview at http://localhost:8000

1. Copies site/ to public/.
2. Typesets math with Typst. In any .html file, $...$ is inline math and
   $ ... $ (whitespace just inside the dollars) is display math -- the same
   rule as in a .typ file. Each equation is replaced by inline SVG, so math
   costs the reader no extra requests; each glyph's outline is defined once
   per page. Macros live in math.typ. Write \\$ for a literal dollar sign.
   Results are cached in .math-cache/, so a rebuild only typesets new math.
3. Adds a small loader to pages with <div class="demo" data-src="x.js">,
   so a demo's script is fetched only when the reader scrolls near it.
4. Appends ?v=<hash> to local .css/.js URLs so they can be cached for a year.
5. Writes feed.xml and sitemap.xml from each post's <title>,
   <time datetime>, and <meta name="description">.
6. Warns about broken internal links and posts missing from blog/index.html.

Needs Python 3.9+ and the typst CLI (0.15+) on PATH. No other dependencies.
"""
import hashlib, html, json, re, shutil, subprocess, sys, tempfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC, OUT, CACHE = ROOT / 'site', ROOT / 'public', ROOT / '.math-cache'
SITE_URL = 'https://www.adamfield.org'

FONT_PT = 10      # Typst font size; 1em in the page = FONT_PT pt of SVG
MATH_SCALE = 1.1  # Computer Modern runs small next to sans-serif body text

# Regions where a $ is never math.
SKIP = re.compile(r'<(script|style|pre|code|textarea)\b.*?</\1>|<!--.*?-->', re.S | re.I)
MATH = re.compile(r'(?<!\\)\$(.+?)(?<!\\)\$', re.S)

TYPST_HEADER = '''#import "math.typ": *
#set page(width: auto, height: auto, margin: (x: 0.25pt, y: 1pt), fill: none)
#set text(font: "New Computer Modern", size: {pt}pt, top-edge: "bounds", bottom-edge: "bounds")
#let eq(body) = {{
  box(body)
  // zero-size box sits on the baseline; its position gives the depth
  box(width: 0pt, height: 0pt, context [#metadata(here().position().y.pt()) <baseline>])
}}
'''


def typst(*args, cwd):
    run = subprocess.run(['typst', *args], cwd=cwd, capture_output=True, text=True)
    return run.returncode, run.stdout, run.stderr


def find_math(page):
    """Yield (start, end, source, display) for each equation outside SKIP regions."""
    skipped = [(m.start(), m.end()) for m in SKIP.finditer(page)]
    for m in MATH.finditer(page):
        if any(a <= m.start() < b for a, b in skipped):
            continue
        body = m.group(1)
        display = body[:1].isspace() and body[-1:].isspace()
        yield m.start(), m.end(), body.strip(), display


def math_key(source, display, preamble):
    return hashlib.sha1(f'{preamble}\0{display}\0{source}'.encode()).hexdigest()[:16]


def typeset(equations, preamble):
    """Compile uncached equations into CACHE. equations: {key: (source, display, where)}."""
    CACHE.mkdir(exist_ok=True)
    todo = {k: v for k, v in equations.items() if not (CACHE / f'{k}.json').exists()}
    if not todo:
        return True
    print(f'typesetting {len(todo)} new equation(s)')
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        shutil.copy(ROOT / 'math.typ', tmp / 'math.typ')
        lines, line_of = [TYPST_HEADER.format(pt=FONT_PT)], {}
        keys = list(todo)
        for i, k in enumerate(keys):
            source, display, _ = todo[k]
            if i:
                lines.append('#pagebreak()')
            line_of[sum(s.count('\n') + 1 for s in lines) + 1] = k
            lines.append(f'#eq(${" " if display else ""}{source}{" " if display else ""}$)')
        (tmp / 'eqs.typ').write_text('\n'.join(lines) + '\n')

        code, _, err = typst('compile', '--format', 'svg', 'eqs.typ', '{0p}.svg', cwd=tmp)
        if code:
            report_typst_errors(err, line_of, todo)
            return False
        code, out, err = typst('eval', 'query(<baseline>).map(it => it.value)', '--in', 'eqs.typ', cwd=tmp)
        if code:
            print(err, file=sys.stderr)
            return False
        baselines = json.loads(out)

        width = len(str(len(keys)))
        for i, (k, base) in enumerate(zip(keys, baselines), start=1):
            svg = (tmp / f'{i:0{width}d}.svg').read_text()
            w, h = (float(x) for x in re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', svg).groups())
            # Glyph outlines are <symbol>s with content-hashed ids; split them
            # out so each page defines a glyph once, however many equations use it.
            symbols = dict(re.findall(r'<symbol id="([^"]+)"[^>]*>(.*?)</symbol>', svg, re.S))
            body = svg[svg.index('>') + 1:svg.rindex('</svg>')]
            body = re.sub(r'<defs>.*?</defs>', '', body, flags=re.S)
            # Trim to what the browser needs: fill is inherited from CSS, the
            # rest are SVG defaults, and 0.001pt is plenty of precision.
            body = body.replace('xlink:href=', 'href=').replace('"#000000"', '"currentColor"')
            body = re.sub(r' (x|y)="0"| fill-rule="nonzero"| fill="currentColor"', '', body)
            body = re.sub(r'<g transform="([^"]+)"><use ([^>]*)/></g>', r'<use transform="\1" \2/>', body)
            body = re.sub(r'(\d\.\d{3})\d+', r'\1', body)
            (CACHE / f'{k}.json').write_text(json.dumps(
                {'w': w, 'h': h, 'depth': h - base, 'body': body, 'symbols': symbols}))
    return True


def report_typst_errors(stderr, line_of, todo):
    print('Typst could not typeset some math:\n', file=sys.stderr)
    for m in re.finditer(r'error: (.*?)\n.*?eqs\.typ:(\d+):', stderr, re.S):
        line = int(m.group(2))
        key = line_of.get(line) or line_of.get(max((l for l in line_of if l <= line), default=0))
        source, _, where = todo.get(key, ('?', False, '?'))
        print(f'  {where}: {m.group(1)}\n      ${source}$\n', file=sys.stderr)
    if 'error' in stderr and not re.search(r'eqs\.typ:\d+:', stderr):
        print(stderr, file=sys.stderr)


def svg_tag(m, source, display):
    em = lambda pt: f'{pt / FONT_PT * MATH_SCALE:.3f}'.rstrip('0').rstrip('.') + 'em'
    label = html.escape(' '.join(source.split()), quote=True)
    size = (f'width:{em(m["w"])}' if display else
            f'width:{em(m["w"])};height:{em(m["h"])};vertical-align:-{em(m["depth"])}')
    cls = 'math display' if display else 'math'
    return (f'<svg class="{cls}" viewBox="0 0 {m["w"]:g} {m["h"]:g}" style="{size}" '
            f'role="img" aria-label="{label}">{m["body"]}</svg>')


def build_math(pages, preamble):
    """Replace math in every page with inline SVG; one glyph table per page."""
    found, equations = {}, {}
    for path, text in pages.items():
        found[path] = [(a, b, src, disp, math_key(src, disp, preamble)) for a, b, src, disp in find_math(text)]
        for _, _, src, disp, k in found[path]:
            equations.setdefault(k, (src, disp, path.relative_to(SRC)))
    if not typeset(equations, preamble):
        return False
    for path, eqs in found.items():
        if not eqs:
            continue
        text, parts, last, glyphs = pages[path], [], 0, {}
        for a, b, src, disp, k in eqs:
            m = json.loads((CACHE / f'{k}.json').read_text())
            glyphs.update(m['symbols'])
            parts += [text[last:a], svg_tag(m, src, disp)]
            last = b
        parts.append(text[last:])
        short = {gid: f'g{n}' for n, gid in enumerate(glyphs)}  # page-local glyph ids
        defs = ''.join(f'<symbol id="{short[i]}" overflow="visible">{s}</symbol>' for i, s in glyphs.items())
        page = ''.join(parts).replace('\\$', '$')
        page = re.sub(r'href="#(g[0-9A-F]{20,})"', lambda m: f'href="#{short[m.group(1)]}"', page)
        pages[path] = re.sub(r'(<body[^>]*>)', lambda b: b.group(1) +
                             f'\n<svg class="math-glyphs" aria-hidden="true"><defs>{defs}</defs></svg>', page, count=1)
    for stale in set(p.stem for p in CACHE.glob('*.json')) - set(equations):
        (CACHE / f'{stale}.json').unlink()
    print(f'math: {len(equations)} equation(s) on {sum(1 for e in found.values() if e)} page(s)')
    return True


DEMO_LOADER = '''<script>
// Fetch each demo's script only once it is within about a screen of view.
var demos = new IntersectionObserver(function (entries) {
  entries.forEach(function (e) {
    if (!e.isIntersecting) return;
    demos.unobserve(e.target);
    var s = document.createElement('script');
    s.src = e.target.dataset.src;
    e.target.after(s);
  });
}, { rootMargin: '100% 0px' });
document.querySelectorAll('.demo[data-src]').forEach(function (d) { demos.observe(d); });
</script>
'''


def add_demo_loader(pages):
    for path, text in pages.items():
        if 'class="demo" data-src=' in text:
            pages[path] = text.replace('</body>', DEMO_LOADER + '</body>', 1)


def fingerprint(pages):
    """Append ?v=<content hash> to local .css/.js references, so nginx can let
    browsers cache them for a year and still pick up every change."""
    def tag(path, m):
        attr, url = m.group(1), m.group(2)
        target = OUT / url.lstrip('/') if url.startswith('/') else OUT / path.parent.relative_to(SRC) / url
        if not target.is_file():
            return m.group(0)
        digest = hashlib.sha1(target.read_bytes()).hexdigest()[:10]
        return f'{attr}="{url}?v={digest}"'
    for path, text in pages.items():
        pages[path] = re.sub(r'\b(href|src|data-src)="((?![a-z]+:)[^"?#]+\.(?:css|js))"',
                             lambda m: tag(path, m), text)


def meta(text, pattern):
    m = re.search(pattern, text, re.S)
    return html.unescape(m.group(1).strip()) if m else ''


def posts(pages):
    """Blog posts, newest first, read from their own markup."""
    out = []
    for path, text in pages.items():
        rel = path.relative_to(SRC)
        if rel.parts[0] != 'blog' or len(rel.parts) != 3 or rel.name != 'index.html':
            continue
        out.append({
            'url': f'/blog/{rel.parts[1]}/',
            'title': meta(text, r'<title>(.*?)</title>').rsplit(' — ', 1)[0],
            'date': meta(text, r'<time datetime="([\d-]+)"'),
            'description': meta(text, r'<meta name="description" content="(.*?)">'),
        })
    return sorted(out, key=lambda p: p['date'], reverse=True)


def write_feed(items):
    def rfc822(d):
        return date.fromisoformat(d).strftime('%a, %d %b %Y 00:00:00 +0000')
    entries = ''.join(f'''
  <item>
    <title>{html.escape(p["title"])}</title>
    <link>{SITE_URL}{p["url"]}</link>
    <guid>{SITE_URL}{p["url"]}</guid>
    <pubDate>{rfc822(p["date"])}</pubDate>
    <description>{html.escape(p["description"])}</description>
  </item>''' for p in items)
    (OUT / 'feed.xml').write_text(f'''<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
  <title>Adam Field — Blog</title>
  <link>{SITE_URL}/blog/</link>
  <description>Physics and mathematics notes by Adam Field.</description>
  <language>en-us</language>{entries}
</channel>
</rss>
''')


def write_sitemap(pages):
    urls = []
    for path in sorted(pages):
        rel = path.relative_to(SRC).as_posix()
        if rel == '404.html':
            continue
        urls.append(SITE_URL + '/' + rel.removesuffix('index.html'))
    body = ''.join(f'\n  <url><loc>{u}</loc></url>' for u in urls)
    (OUT / 'sitemap.xml').write_text(
        f'<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{body}\n</urlset>\n')


def check_links(pages, items):
    problems = []
    for path, text in pages.items():
        for url in re.findall(r'(?:href|src|data-src)="([^"#?]+)', text):
            if re.match(r'[a-z]+:', url):
                continue
            target = (OUT / url.lstrip('/')) if url.startswith('/') else (OUT / path.parent.relative_to(SRC) / url)
            if target.is_dir() or url.endswith('/'):
                target = target / 'index.html'
            if not target.exists():
                problems.append(f'{path.relative_to(SRC)}: broken link {url}')
    blog_index = pages.get(SRC / 'blog' / 'index.html', '')
    for p in items:
        if f'href="{p["url"]}"' not in blog_index:
            problems.append(f'blog/index.html: does not link to {p["url"]}')
    for p in problems:
        print('warning:', p)


def main():
    global OUT
    if shutil.which('typst') is None:
        sys.exit('typst not found on PATH -- see README.md')
    # Build into public.new/ and swap it in at the end, so the live site is
    # never half-built and a failed build leaves it untouched.
    final = OUT
    OUT = final.with_name('public.new')
    shutil.rmtree(OUT, ignore_errors=True)
    shutil.copytree(SRC, OUT)

    pages = {p: p.read_text() for p in sorted(SRC.rglob('*.html'))}
    preamble = typst('--version', cwd=ROOT)[1] + (ROOT / 'math.typ').read_text() + str(FONT_PT)
    if not build_math(pages, preamble):
        shutil.rmtree(OUT)
        sys.exit('build failed: public/ left unchanged')
    add_demo_loader(pages)
    fingerprint(pages)
    for path, text in pages.items():
        (OUT / path.relative_to(SRC)).write_text(text)
    items = posts(pages)
    write_feed(items)
    write_sitemap(pages)
    check_links(pages, items)

    old = final.with_name('public.old')
    shutil.rmtree(old, ignore_errors=True)
    if final.exists():
        final.rename(old)
    OUT.rename(final)
    shutil.rmtree(old, ignore_errors=True)
    print(f'built {len(pages)} page(s) into {final.relative_to(ROOT)}/')

    if '--serve' in sys.argv:
        print('serving http://localhost:8000  (Ctrl-C to stop)')
        subprocess.run([sys.executable, '-m', 'http.server', '8000', '-d', str(final)])


if __name__ == '__main__':
    main()
