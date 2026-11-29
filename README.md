# adamfield.org

Plain HTML and one stylesheet, served by nginx on a Raspberry Pi behind
Cloudflare. Math is written in [Typst](https://typst.app) and typeset into
inline SVG when the site is built, so equations need no JavaScript, no fonts,
and no extra requests.

```
site/              the website itself: hand-written HTML (edit these)
  index.html       home page
  style.css        all of the styling
  blog/<slug>/     one folder per post: index.html, plus its images and demos
  sims/<slug>/     one folder per simulation: index.html, sim.js, thumbnail
math.typ           Typst macros available in every equation
build.py           site/ -> releases/<id>/, then points public at it
tests/             python3 -m unittest
deploy.sh          on the Pi: git pull, then build
deploy/nginx.conf  nginx server blocks, including redirects from old URLs
```

## Writing

Everything under `site/` is the source; `public/` is rebuilt from it on every
deploy, so edit or replace files in `site/` (the photo is `site/img/adam.jpg`,
the CV `site/cv.pdf`), commit, and run `./deploy.sh`. Never edit `public/`.

**Math.** Inside any page, `$E = m c^2$` is inline math and `$ E = m c^2 $`
(spaces just inside the dollars) is display math, exactly as in a `.typ` file.
Put reusable definitions in `math.typ`. Write `\$` for a literal dollar sign.
If an equation has a mistake, the build stops, names the page and equation,
and leaves the live site untouched.

**A new post.** Make `site/blog/<slug>/index.html` (copying an existing post is
easiest). The build reads the title, date, and description straight from it:

```html
<title>Post title | Adam Field</title>
<meta name="description" content="One-sentence summary for search and RSS.">
...
<h1>Post title</h1>
<p class="byline"><time datetime="2026-12-01">December 1, 2026</time></p>
```

Then add it to `site/blog/index.html`; the build warns if you forget. The RSS
feed and sitemap update themselves.

**An interactive demo in a post.** Put the script next to the post and write

```html
<div class="demo" data-src="my-demo.js"></div>
```

The script finds its container with `document.currentScript.previousElementSibling`.
It is downloaded only when the reader scrolls near it. For dark mode, colour its
HTML with the theme variables (`var(--fg)`, `var(--muted)`, `var(--bg)`,
`var(--surface)`, `var(--rule)`, `var(--accent)`) rather than fixed colours.
Canvases are drawn dark-on-white and inverted in dark mode; give a canvas that
is already dark `class="keep"`.

**A simulation.** Make `site/sims/<slug>/` with `index.html`, `sim.js`, and a
thumbnail, and add a card to `site/sims/index.html`.

**The header and tabs** are written by the build: `NAV` in `build.py` lists
the tabs, and every page that has a `<header>` gets the same one, with the
current tab marked. To add a tab, add a line to `NAV` and make the page.

**Search** (Ctrl+K, or `/`) uses `search.json`, which the build writes from
every page's title, description and text. A list entry gets its own search
result when it has a kind, an id and a `class="title"` element:

```html
<li data-kind="Talk" id="aas-249"><span class="title">Talk title</span> ...</li>
```

The kinds are Research, Publication, Talk, Outreach and Writing; blog posts and
simulations are found by their folder. Links that are not pages (GitHub,
Scholar, ...) are in `SEARCH_LINKS` in `build.py`.

## Building

```sh
python3 build.py           # builds releases/<id>/ and points public at it
python3 build.py --serve   # ...and previews it at http://localhost:8000
python3 -m unittest        # tests for the build
```

Needs Python 3.9+ and the Typst CLI, 0.15 or newer. Nothing else.

A build either publishes a complete site or nothing: math errors and broken
internal links stop it before anything goes live. Publishing is a single
atomic rename of the `public` symlink, so nginx never sees a partial site, and
only one build can run at a time.

## Deploying on the Pi

1. Install Typst. Download the release for your Pi from
   <https://github.com/typst/typst/releases> (`uname -m` says `aarch64` →
   `typst-aarch64-unknown-linux-musl`, `armv7l` → `typst-armv7-unknown-linux-musleabi`)
   and copy the `typst` binary to `/usr/local/bin/`. Or: `cargo install --locked typst-cli`.
2. Clone this repo and run `./deploy.sh`.
3. Install `deploy/nginx.conf` (instructions at its top), with `root` pointing
   at this repo's `public`, and remove any older adamfield.org configs from
   `/etc/nginx/sites-enabled/`: the first server block that matches a hostname
   on port 8080 wins, so an old one would keep serving the old folder.

After that, publishing is `./deploy.sh`. The previous release stays in
`releases/`; to roll back, `ln -sfn releases/<previous-id> public`.

Upgrading from the old site with its FastAPI backend: back up `server/data/`
(the SQLite database) and `server/.env` somewhere outside the checkout, then
`sudo systemctl disable --now adamfield-api` and remove its unit file.

## Cloudflare

- Cloudflare reaches the Pi through a tunnel (`cloudflared`). Its ingress rules
  in `/etc/cloudflared/config.yml` send each adamfield.org hostname to
  `http://localhost:8080`, which is where nginx listens.
- **Caching → Browser Cache TTL: Respect Existing Headers.** nginx already sets
  the right lifetimes: HTML revalidates on every visit; CSS, JS, images and
  PDFs are cached for a year, because the build adds `?v=<hash>` to their URLs
  and a changed file gets a new URL. `/cv.pdf` opened from a link elsewhere
  always revalidates.
- Turn off features that inject requests into every page:
  **Scrape Shield → Email Address Obfuscation** (adds `email-decode.min.js` to
  any page with an email link), **Web Analytics** automatic setup (adds the
  `/cdn-cgi/rum` beacon; Cloudflare's dashboard analytics work without it),
  and **Rocket Loader**.

With those settings, the browser's Network tab shows the HTML and `style.css`
for a first visit, only the HTML for later pages, and nothing at all while a
page sits open. A post's demos appear in the list as you scroll to them.
