#!/usr/bin/env python3
"""Build the site: site/ -> a new release, then point public/ at it.

    python3 build.py           build and publish
    python3 build.py --serve   ...then preview at http://localhost:8000

1. Copies site/ to releases/<id>/.
2. Typesets math with Typst. In the text of any .html file, $...$ is inline
   math and $ ... $ (whitespace just inside the dollars) is display math --
   the same rule as in a .typ file. Dollars inside tags, <script>, <style>,
   <pre>, <code>, <textarea> and comments are left alone, and \\$ is a literal
   dollar sign. Each equation becomes inline SVG (no extra requests), with
   each glyph's outline defined once per page. Macros live in math.typ.
   Results are cached in .math-cache/, so a rebuild only typesets new math.
3. Adds a small loader to pages with <div class="demo" data-src="x.js">,
   so a demo's script is fetched only when the reader scrolls near it.
4. Appends ?v=<hash> to local .css/.js URLs so they can be cached for a year.
5. Writes feed.xml and sitemap.xml from each post's <title>,
   <time datetime>, and <meta name="description">.
6. Checks internal links. A broken one fails the build; a post missing from
   blog/index.html is only a warning.
7. Publishes by atomically replacing the public symlink, so nginx always
   sees a complete site. A failed build publishes nothing. The previous
   release is kept for rollback.

Needs Python 3.9+ and the typst CLI (0.15+) on PATH. No other dependencies.
"""
import hashlib, html, inspect, json, os, re, shutil, subprocess, sys, tempfile, time
from datetime import date
from pathlib import Path

try:
    import fcntl
except ImportError:  # Windows: no build lock
    fcntl = None

ROOT = Path(__file__).resolve().parent
SRC, PUBLIC, RELEASES = ROOT / 'site', ROOT / 'public', ROOT / 'releases'
CACHE, LOCK = ROOT / '.math-cache', ROOT / '.build.lock'
SITE_URL = 'https://www.adamfield.org'

FONT_PT = 10      # Typst font size; 1em in the page = FONT_PT pt of SVG
MATH_SCALE = 1.1  # Computer Modern runs small next to sans-serif body text

TYPST_HEADER = '''#import "math.typ": *
#set page(width: auto, height: auto, margin: (x: 0.25pt, y: 1pt), fill: none)
#set text(font: "New Computer Modern", size: {pt}pt, top-edge: "bounds", bottom-edge: "bounds")
#let eq(body) = {{
  box(body)
  // zero-size box sits on the baseline; its position gives the depth
  box(width: 0pt, height: 0pt, context [#metadata(here().position().y.pt()) <baseline>])
}}
'''

# Everything that is not article text: these are never searched for math.
NOT_TEXT = re.compile(r'<(script|style|pre|code|textarea)\b.*?</\1\s*>|<!--.*?-->|<[A-Za-z/!][^>]*>',
                      re.S | re.I)
MATH = re.compile(r'(?<!\\)\$(.+?)(?<!\\)\$', re.S)


class BuildError(Exception):
    pass


def typst(*args, cwd):
    run = subprocess.run(['typst', *args], cwd=cwd, capture_output=True, text=True)
    return run.returncode, run.stdout, run.stderr


# -- Math ---------------------------------------------------------------------

def text_spans(page):
    """(start, end) of each run of text outside tags and NOT_TEXT regions."""
    pos = 0
    for m in NOT_TEXT.finditer(page):
        if m.start() > pos:
            yield pos, m.start()
        pos = m.end()
    if pos < len(page):
        yield pos, len(page)


def math_in(page, a, b):
    """Yield (match, source, display) for each equation in page[a:b]."""
    for m in MATH.finditer(page, a, b):
        body = m.group(1)
        yield m, body.strip(), body[:1].isspace() and body[-1:].isspace()


def find_math(page):
    """Yield (source, display) for each equation. An equation never crosses a
    tag, so delimiters are matched within one run of text."""
    for a, b in text_spans(page):
        for _, source, display in math_in(page, a, b):
            yield source, display


def svg_parts(svg):
    """Typst's SVG for one equation -> (width, height, body, glyph symbols)."""
    w, h = (float(x) for x in re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', svg).groups())
    # Glyph outlines are <symbol>s with content-hashed ids; split them out so
    # each page defines a glyph once, however many equations use it.
    symbols = dict(re.findall(r'<symbol id="([^"]+)"[^>]*>(.*?)</symbol>', svg, re.S))
    body = svg[svg.index('>') + 1:svg.rindex('</svg>')]
    body = re.sub(r'<defs>.*?</defs>', '', body, flags=re.S)
    # Trim to what the browser needs: fill is inherited from CSS, the rest
    # are SVG defaults, and 0.001pt is plenty of precision.
    body = body.replace('xlink:href=', 'href=').replace('"#000000"', '"currentColor"')
    body = re.sub(r' (x|y)="0"| fill-rule="nonzero"| fill="currentColor"', '', body)
    body = re.sub(r'<g transform="([^"]+)"><use ([^>]*)/></g>', r'<use transform="\1" \2/>', body)
    body = re.sub(r'(\d\.\d{3})\d+', r'\1', body)
    return w, h, body, symbols


def cache_salt():
    """Everything besides the equation itself that shapes its cached SVG,
    including the code that post-processes it."""
    return '\0'.join([typst('--version', cwd=ROOT)[1], TYPST_HEADER.format(pt=FONT_PT),
                      (ROOT / 'math.typ').read_text(), inspect.getsource(svg_parts)])


def math_key(source, display, salt):
    return hashlib.sha1(f'{salt}\0{display}\0{source}'.encode()).hexdigest()[:16]


def typeset(equations):
    """Compile uncached equations into CACHE. equations: {key: (source, display, where)}."""
    CACHE.mkdir(exist_ok=True)
    todo = {k: v for k, v in equations.items() if not (CACHE / f'{k}.json').exists()}
    if not todo:
        return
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
            pad = ' ' if display else ''
            lines.append(f'#eq(${pad}{source}{pad}$)')
        (tmp / 'eqs.typ').write_text('\n'.join(lines) + '\n')

        code, _, err = typst('compile', '--format', 'svg', 'eqs.typ', '{0p}.svg', cwd=tmp)
        if code:
            raise BuildError(typst_errors(err, line_of, todo))
        code, out, err = typst('eval', 'query(<baseline>).map(it => it.value)', '--in', 'eqs.typ', cwd=tmp)
        if code:
            raise BuildError(err)
        baselines = json.loads(out)

        width = len(str(len(keys)))
        for i, (k, base) in enumerate(zip(keys, baselines), start=1):
            w, h, body, symbols = svg_parts((tmp / f'{i:0{width}d}.svg').read_text())
            (CACHE / f'{k}.json').write_text(json.dumps(
                {'w': w, 'h': h, 'depth': h - base, 'body': body, 'symbols': symbols}))


def typst_errors(stderr, line_of, todo):
    lines = ['Typst could not typeset some math:']
    for m in re.finditer(r'error: (.*?)\n.*?eqs\.typ:(\d+):', stderr, re.S):
        line = int(m.group(2))
        key = line_of[max((l for l in line_of if l <= line), default=min(line_of))]
        source, _, where = todo[key]
        lines.append(f'  {where}: {m.group(1)}\n      ${source}$')
    if len(lines) == 1:
        lines.append(stderr)
    return '\n'.join(lines)


def svg_tag(m, source, display):
    em = lambda pt: f'{pt / FONT_PT * MATH_SCALE:.3f}'.rstrip('0').rstrip('.') + 'em'
    label = html.escape(' '.join(source.split()), quote=True)
    size = (f'width:{em(m["w"])}' if display else
            f'width:{em(m["w"])};height:{em(m["h"])};vertical-align:-{em(m["depth"])}')
    cls = 'math display' if display else 'math'
    return (f'<svg class="{cls}" viewBox="0 0 {m["w"]:g} {m["h"]:g}" style="{size}" '
            f'role="img" aria-label="{label}">{m["body"]}</svg>')


def render_page(page, typeset_eq):
    """Replace math in the text of one page and unescape \\$. typeset_eq(source,
    display) returns the cached SVG data. Returns the new page."""
    out, last, glyphs = [], 0, {}
    for a, b in text_spans(page):
        out.append(page[last:a])
        pos = a
        for m, source, display in math_in(page, a, b):
            data = typeset_eq(source, display)
            glyphs.update(data['symbols'])
            out += [page[pos:m.start()].replace('\\$', '$'), svg_tag(data, source, display)]
            pos = m.end()
        out.append(page[pos:b].replace('\\$', '$'))
        last = b
    out.append(page[last:])
    page = ''.join(out)
    if glyphs:
        short = {gid: f'g{n}' for n, gid in enumerate(glyphs)}  # page-local glyph ids
        page = re.sub(r'href="#(g[0-9A-F]{20,})"', lambda m: f'href="#{short[m.group(1)]}"', page)
        defs = ''.join(f'<symbol id="{short[i]}" overflow="visible">{s}</symbol>' for i, s in glyphs.items())
        page = re.sub(r'(<body[^>]*>)', lambda b: b.group(1) +
                      f'\n<svg class="math-glyphs" aria-hidden="true"><defs>{defs}</defs></svg>', page, count=1)
    return page


def build_math(pages):
    salt = cache_salt()
    equations = {}
    for path, text in pages.items():
        for src, disp in find_math(text):
            equations.setdefault(math_key(src, disp, salt), (src, disp, path.relative_to(SRC)))
    typeset(equations)
    load = lambda src, disp: json.loads((CACHE / f'{math_key(src, disp, salt)}.json').read_text())
    for path, text in pages.items():
        pages[path] = render_page(text, load)
    for stale in {p.stem for p in CACHE.glob('*.json')} - set(equations):
        (CACHE / f'{stale}.json').unlink()
    print(f'math: {len(equations)} equation(s)')


# -- Pages --------------------------------------------------------------------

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


def resolve(out, page, url):
    """The file a local URL on `page` points to inside the release `out`."""
    target = out / url.lstrip('/') if url.startswith('/') else out / page.parent.relative_to(SRC) / url
    return target / 'index.html' if url.endswith('/') or target.is_dir() else target


def fingerprint(pages, out):
    """Append ?v=<content hash> to local stylesheets, scripts, images and PDFs,
    so nginx can let browsers cache them for a year and still pick up every
    change: replacing a file changes its URL."""
    def tag(path, m):
        target = resolve(out, path, m.group(2))
        if not target.is_file():
            return m.group(0)
        return f'{m.group(1)}="{m.group(2)}?v={hashlib.sha1(target.read_bytes()).hexdigest()[:10]}"'
    for path, text in pages.items():
        pages[path] = re.sub(r'\b(href|src|data-src)="((?![a-z]+:)[^"?#]+\.(?:css|js|jpe?g|png|gif|webp|svg|ico|pdf))"',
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
            'title': meta(text, r'<title>(.*?)</title>').rsplit(' | ', 1)[0],
            'date': meta(text, r'<time datetime="([\d-]+)"'),
            'description': meta(text, r'<meta name="description" content="(.*?)">'),
        })
    return sorted(out, key=lambda p: p['date'], reverse=True)


def write_feed(items, out):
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
    (out / 'feed.xml').write_text(f'''<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
  <title>Adam Field: Blog</title>
  <link>{SITE_URL}/blog/</link>
  <description>Physics and mathematics notes by Adam Field.</description>
  <language>en-us</language>{entries}
</channel>
</rss>
''')


def write_sitemap(pages, out):
    urls = []
    for path in sorted(pages):
        rel = path.relative_to(SRC).as_posix()
        if rel != '404.html':
            urls.append(SITE_URL + '/' + rel.removesuffix('index.html'))
    body = ''.join(f'\n  <url><loc>{u}</loc></url>' for u in urls)
    (out / 'sitemap.xml').write_text(
        f'<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{body}\n</urlset>\n')


def check_links(pages, items, out):
    """Broken internal links fail the build; an unlisted post is a warning."""
    broken = []
    for path, text in pages.items():
        for url in re.findall(r'(?:href|src|data-src)="([^"#?]+)', text):
            if not re.match(r'[a-z]+:', url) and not resolve(out, path, url).exists():
                broken.append(f'{path.relative_to(SRC)}: broken link {url}')
    blog_index = pages.get(SRC / 'blog' / 'index.html', '')
    for p in items:
        if f'href="{p["url"]}"' not in blog_index:
            print(f'warning: blog/index.html does not link to {p["url"]}')
    if broken:
        raise BuildError('\n'.join(broken))


# -- Releases -----------------------------------------------------------------

def publish(release):
    """Point public at `release` with one atomic rename. Keeps the release that
    was live before it, for rollback, and deletes any older ones."""
    previous = None
    if PUBLIC.is_symlink():
        previous = PUBLIC.resolve()
    elif PUBLIC.exists():
        # Upgrading from a build that wrote public/ as a plain directory.
        previous = RELEASES / 'legacy'
        shutil.rmtree(previous, ignore_errors=True)
        PUBLIC.rename(previous)
    link = ROOT / f'.public-{release.name}'
    link.symlink_to(release.relative_to(ROOT), target_is_directory=True)
    os.replace(link, PUBLIC)
    for old in RELEASES.iterdir():
        if old.resolve() not in (release.resolve(), previous):
            shutil.rmtree(old)


IMAGE_LIMIT = 400_000   # bytes; a photo on this site never needs to be bigger


def warn_large_images():
    """Point out images that will make pages slow. A 2048 px phone photo is a
    few megabytes; the site never shows one wider than about 600 px."""
    for p in sorted(SRC.rglob('*')):
        if p.suffix.lower() in {'.jpg', '.jpeg', '.png', '.webp', '.gif'} and p.stat().st_size > IMAGE_LIMIT:
            print(f'warning: {p.relative_to(ROOT)} is {p.stat().st_size / 1e6:.1f} MB; '
                  f'resize it to about 640 px wide (for example: convert {p.name} -resize 640x640 {p.name})',
                  file=sys.stderr)


def build():
    RELEASES.mkdir(exist_ok=True)
    for stale in ROOT.glob('.public-*'):  # left by an interrupted publish
        stale.unlink()
    release = RELEASES / f'{time.strftime("%Y%m%d-%H%M%S")}-{os.getpid()}'
    warn_large_images()
    shutil.copytree(SRC, release)
    try:
        pages = {p: p.read_text() for p in sorted(SRC.rglob('*.html'))}
        build_math(pages)
        add_demo_loader(pages)
        fingerprint(pages, release)
        for path, text in pages.items():
            (release / path.relative_to(SRC)).write_text(text)
        items = posts(pages)
        write_feed(items, release)
        write_sitemap(pages, release)
        check_links(pages, items, release)
    except BaseException:
        shutil.rmtree(release, ignore_errors=True)
        raise
    publish(release)
    print(f'built {len(pages)} page(s); public -> releases/{release.name}')


def main():
    if shutil.which('typst') is None:
        sys.exit('typst not found on PATH -- see README.md')
    with open(LOCK, 'w') as lock:
        if fcntl:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                sys.exit('another build is running')
        try:
            build()
        except BuildError as e:
            sys.exit(f'{e}\n\nbuild failed; the live site is unchanged')
    if '--serve' in sys.argv:
        print('serving http://localhost:8000  (Ctrl-C to stop)')
        subprocess.run([sys.executable, '-m', 'http.server', '8000', '-d', str(PUBLIC)])


if __name__ == '__main__':
    main()
