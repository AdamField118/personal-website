"""Tests for build.py.  Run from the repository root:  python3 -m unittest

The Site tests copy build.py into a temporary directory with a small fixture
site and run it as a subprocess, exactly as deploy.sh does. They need the
typst CLI and are skipped without it.
"""
import importlib.util, re, shutil, subprocess, sys, tempfile, unittest
from pathlib import Path

try:
    import fcntl
except ImportError:
    fcntl = None

REPO = Path(__file__).resolve().parents[1]
HAS_TYPST = shutil.which('typst') is not None

spec = importlib.util.spec_from_file_location('build', REPO / 'build.py')
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)


def no_math(source, display):
    raise AssertionError(f'unexpected equation {source!r}')


class Scanner(unittest.TestCase):
    def eqs(self, page):
        return list(build.find_math(page))

    def test_inline_and_display(self):
        self.assertEqual(self.eqs('<p>$x^2$ and $ y $</p>'), [('x^2', False), ('y', True)])

    def test_dollar_in_code_does_not_hide_later_math(self):
        self.assertEqual(self.eqs('<p><code>$</code> then $x$.</p>'), [('x', False)])

    def test_dollar_in_attribute_is_not_math(self):
        self.assertEqual(self.eqs('<a title="costs $5">see $y$</a>'), [('y', False)])

    def test_math_never_crosses_a_tag(self):
        self.assertEqual(self.eqs('<p>$5 <b>bold</b> and $6</p>'), [])

    def test_script_style_pre_comment_ignored(self):
        page = '<script>a=$x$</script><style>/*$y$*/</style><pre>$z$</pre><!-- $w$ -->'
        self.assertEqual(self.eqs(page), [])

    def test_escaped_dollar_is_not_a_delimiter(self):
        self.assertEqual(self.eqs(r'<p>\$5 and \$6</p>'), [])

    def test_escaped_dollar_unescaped_even_without_math(self):
        self.assertEqual(build.render_page(r'<p>costs \$5</p>', no_math), '<p>costs $5</p>')

    def test_escaped_dollar_left_alone_in_code(self):
        self.assertEqual(build.render_page(r'<code>\$</code>', no_math), r'<code>\$</code>')


class CacheKey(unittest.TestCase):
    def setUp(self):
        self.real_typst, self.real_header = build.typst, build.TYPST_HEADER
        build.typst = lambda *a, cwd: (0, 'typst 0.0.0', '')

    def tearDown(self):
        build.typst, build.TYPST_HEADER = self.real_typst, self.real_header

    def test_key_depends_on_header(self):
        before = build.math_key('x', False, build.cache_salt())
        build.TYPST_HEADER = self.real_header.replace('y: 1pt', 'y: 2pt')
        self.assertNotEqual(before, build.math_key('x', False, build.cache_salt()))

    def test_key_depends_on_svg_postprocessing_code(self):
        self.assertIn('def svg_parts', build.cache_salt())

    def test_key_depends_on_display_mode(self):
        salt = build.cache_salt()
        self.assertNotEqual(build.math_key('x', False, salt), build.math_key('x', True, salt))


class Header(unittest.TestCase):
    def current(self, url):
        return re.findall(r'<a href="([^"]+)" aria-current="page">', build.header_for(url))

    def test_marks_the_section_a_page_is_in(self):
        self.assertEqual(self.current('/'), ['/'])
        self.assertEqual(self.current('/blog/'), ['/blog/'])
        self.assertEqual(self.current('/blog/some-post/'), ['/blog/'])
        self.assertEqual(self.current('/research/shearnet/'), ['/research/'])

    def test_pages_outside_the_tabs_mark_nothing(self):
        self.assertEqual(self.current('/404.html'), [])
        self.assertEqual(self.current('/papers/essay.pdf'), [])


@unittest.skipUnless(HAS_TYPST, 'typst CLI not installed')
class Site(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        shutil.copy(REPO / 'build.py', self.tmp)
        shutil.copy(REPO / 'math.typ', self.tmp)
        self.write('style.css', 'body {}')
        self.write('img/me.jpg', 'photo one')
        self.write('index.html', self.page('<p>Energy $E = m c^2$ and $ integral_0^1 x dif x $.</p>'
                                           '<a href="/blog/">blog</a><img src="/img/me.jpg" alt="">'))
        self.write('blog/index.html', self.page('<a href="/blog/post/">Post</a>'))
        self.write('blog/post/index.html', self.page('<h1>Post</h1>', title='Post',
                                                     extra='<time datetime="2026-01-01">x</time>'))

    def page(self, body, title='Home', extra=''):
        return (f'<!doctype html><html><head><title>{title} | Adam Field</title>'
                f'<meta name="description" content="d"><link rel="stylesheet" href="/style.css">'
                f'</head><body>{extra}{body}</body></html>')

    def write(self, rel, text):
        path = self.tmp / 'site' / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)

    def run_build(self):
        return subprocess.run([sys.executable, 'build.py'], cwd=self.tmp, capture_output=True, text=True)

    def live(self, rel='index.html'):
        return (self.tmp / 'public' / rel).read_text()

    def snapshot(self):
        root = self.tmp / 'public'
        return {p.relative_to(root.resolve()).as_posix(): p.read_bytes()
                for p in root.resolve().rglob('*') if p.is_file()}

    def test_publishes_complete_site(self):
        r = self.run_build()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue((self.tmp / 'public').is_symlink())
        self.assertEqual(self.live().count('role="img"'), 2)
        self.assertIn('/style.css?v=', self.live())
        self.assertIn('/blog/post/', self.live('feed.xml'))

    def test_search_index(self):
        self.write('blog/post/index.html', self.page(
            '<main><h1>Post</h1><p>Gravitational lensing by clusters.</p></main>', title='Post',
            extra='<time datetime="2026-01-01">x</time>'))
        self.write('talks.html', self.page(
            '<ul><li data-kind="Talk" id="aas"><span class="title">ShearNet</span> at AAS</li></ul>'))
        self.assertEqual(self.run_build().returncode, 0)
        import json
        items = {i['u']: i for i in json.loads(self.live('search.json'))}
        self.assertEqual(items['/blog/post/']['k'], 'Blog')
        self.assertIn('lensing', items['/blog/post/']['x'])
        self.assertEqual(items['/talks.html#aas']['k'], 'Talk')
        self.assertEqual(items['/talks.html#aas']['t'], 'ShearNet')
        self.assertEqual(items['/']['t'], 'About')

    def test_entry_without_a_title_fails_the_build(self):
        self.write('talks.html', self.page('<ul><li data-kind="Talk" id="aas">ShearNet</li></ul>'))
        r = self.run_build()
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('no class="title"', r.stderr)

    def test_replaced_image_gets_a_new_url(self):
        self.run_build()
        before = re.search(r'/img/me\.jpg\?v=\w+', self.live()).group()
        self.write('img/me.jpg', 'photo two')
        self.assertEqual(self.run_build().returncode, 0)
        after = re.search(r'/img/me\.jpg\?v=\w+', self.live()).group()
        self.assertNotEqual(before, after)

    def test_bad_math_publishes_nothing(self):
        self.run_build()
        before = self.live()
        self.write('index.html', self.page('<p>$frac(1$</p>'))
        r = self.run_build()
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('index.html', r.stderr)
        self.assertEqual(self.live(), before)
        self.assertEqual(len(list((self.tmp / 'releases').iterdir())), 1)

    def test_broken_link_publishes_nothing(self):
        self.run_build()
        before = self.live()
        self.write('index.html', self.page('<a href="/missing/">gone</a>'))
        r = self.run_build()
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('broken link /missing/', r.stderr)
        self.assertEqual(self.live(), before)

    def test_unlisted_post_is_only_a_warning(self):
        self.write('blog/index.html', self.page('nothing listed'))
        r = self.run_build()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn('does not link to /blog/post/', r.stdout)

    def test_recovers_from_interrupted_publish(self):
        self.run_build()
        # What a crash leaves behind: a staged symlink and a half-built release.
        (self.tmp / '.public-crashed').symlink_to('releases/crashed')
        (self.tmp / 'releases' / 'crashed').mkdir()
        r = self.run_build()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertFalse((self.tmp / '.public-crashed').exists(follow_symlinks=False)
                         if sys.version_info >= (3, 12) else (self.tmp / '.public-crashed').is_symlink())
        self.assertFalse((self.tmp / 'releases' / 'crashed').exists())
        self.assertIn('<svg class="math', self.live())

    def test_keeps_previous_release_for_rollback(self):
        self.run_build()
        first = (self.tmp / 'public').resolve()
        self.run_build()
        self.run_build()
        releases = list((self.tmp / 'releases').iterdir())
        self.assertEqual(len(releases), 2)
        self.assertNotIn(first, [p.resolve() for p in releases])

    def test_upgrades_plain_public_directory(self):
        (self.tmp / 'public').mkdir()
        (self.tmp / 'public' / 'old.html').write_text('old')
        r = self.run_build()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue((self.tmp / 'public').is_symlink())

    @unittest.skipUnless(fcntl, 'no flock on this platform')
    def test_overlapping_builds_are_refused(self):
        self.run_build()
        before = self.live()
        with open(self.tmp / '.build.lock', 'w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            r = self.run_build()
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('another build is running', r.stderr)
        self.assertEqual(self.live(), before)

    def test_warm_build_matches_cold_build(self):
        self.run_build()
        warm = (self.run_build(), self.snapshot())
        shutil.rmtree(self.tmp / '.math-cache')
        cold = (self.run_build(), self.snapshot())
        self.assertEqual(warm[1], cold[1])

    def test_header_change_invalidates_cache(self):
        self.run_build()
        script = self.tmp / 'build.py'
        script.write_text(script.read_text().replace('margin: (x: 0.25pt, y: 1pt)', 'margin: (x: 2pt, y: 3pt)'))
        self.run_build()
        warm = self.snapshot()
        shutil.rmtree(self.tmp / '.math-cache')
        self.run_build()
        self.assertEqual(warm, self.snapshot())


if __name__ == '__main__':
    unittest.main()
