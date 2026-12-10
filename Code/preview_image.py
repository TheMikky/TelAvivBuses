"""Makes the link preview image FIG_DIR/preview.png (1200 x 630) from the hero of the overview page.
Run main.py first to build the site, then this script, then main.py again so that the pages link the image.
Needs the Playwright Chromium browser."""
from playwright.sync_api import sync_playwright

import base
import pages

# The hero of index.html, rearranged to fill a 1200 x 630 card: no top bar, no lead text, no button.
CARD_CSS = '''
.top, .hero .lead, .ctas, .heromap a.open, .block, footer.src { display: none !important; }
body { background: #fff; }
.page { max-width: none; padding: 34px 40px; }
.hero { grid-template-columns: 1fr 1.02fr; gap: 34px; height: 562px; }
.hero h1 { font-size: 44px; margin-top: 4px; }
.bignum { grid-template-columns: 1fr; gap: 14px; margin-top: 26px; }
.bignum .v { font-size: 30px; }
.bignum .s { margin-top: 1px; }
.heromap { min-height: 0; height: 100%; }
'''

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width': 1200, 'height': 630})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto((base.FIG_DIR / 'index.html').as_uri())
    page.add_style_tag(content=CARD_CSS)
    page.wait_for_function('() => typeof map !== "undefined" && map.loaded() && map.areTilesLoaded()', timeout=60000)
    page.evaluate('map.resize(); map.fitBounds(META.bounds, {padding: 14, duration: 0})')
    page.wait_for_timeout(4000)  # tiles of the new view
    page.screenshot(path=base.FIG_DIR / pages.PREVIEW)
    browser.close()
if errors:
    raise RuntimeError(f'Errors on the overview page: {errors}')
print('Wrote', base.FIG_DIR / pages.PREVIEW, '- now run main.py again so that the pages link it.')
