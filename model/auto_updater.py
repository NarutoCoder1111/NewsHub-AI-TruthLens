"""
TruthLens — Automatic Model Updater
=====================================
Replaces: autoupdate2026  +  inject_2026.py

What it does
------------
1. Fetches recent real news headlines from FREE APIs (no key needed for
   basic use; add keys to .env for higher rate limits).
2. Generates synthetic fake-news examples from those real headlines.
3. Calls hashing_train.update_model() → partial_fit (online learning).
4. Can run as a one-shot command OR as a background scheduler.

FREE sources used
-----------------
  • GNews API          (gnews.io        — 100 req/day free)
  • NewsData.io        (newsdata.io     — 200 req/day free)
  • MediaStack         (mediastack.com  — 500 req/month free)
  • Wikipedia recent   (no key needed)
  • RSS feeds          (BBC, Reuters, AP — no key needed)

Run modes
---------
  python model/auto_updater.py              → one shot, then exit
  python model/auto_updater.py --schedule   → run every 6 hours forever
  python model/auto_updater.py --csv path   → inject a CSV then exit
  python model/auto_updater.py --welfare    → inject welfare_72k CSV then exit
"""

import os, sys, re, json, time, random, logging, argparse
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

import requests

# ── Allow running from project root ──────────────────────────────────────────
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hashing_train import update_model, update_from_csv, log as ht_log  # noqa

# ── Config ────────────────────────────────────────────────────────────────────
_DIR = os.path.dirname(os.path.abspath(__file__))

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%H:%M:%S',
)
log = logging.getLogger('auto_updater')

# Load .env if present
def _load_env():
    env_path = os.path.join(os.path.dirname(_DIR), 'backend', '.env')
    if not os.path.exists(env_path):
        env_path = os.path.join(os.path.dirname(_DIR), '.env')
    if os.path.exists(env_path):
        with open(env_path, encoding='utf-8', errors='ignore') as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith('#') and '=' in line:
                    k, v = line.split('=', 1)
                    os.environ.setdefault(k.strip(), v.strip())

_load_env()

GNEWS_KEY     = os.getenv('GNEWS_API_KEY', '')
NEWSDATA_KEY  = os.getenv('NEWSDATA_KEY', '')
MEDIASTACK_KEY= os.getenv('MEDIASTACK_KEY', '')

# Interval for --schedule mode (seconds)
UPDATE_INTERVAL_SEC = int(os.getenv('UPDATE_INTERVAL_HOURS', '6')) * 3600

# ── Fake-news headline mutators ───────────────────────────────────────────────
# Takes a REAL headline and transforms it into a fake-sounding one for
# training signal. These are SYNTHETIC training data only — never published.

_PREFIXES = [
    "BOMBSHELL: {h} — what they're hiding from you",
    "EXPOSED: The truth about {h} the media won't tell you",
    "SHOCKING: {h} — government cover-up confirmed",
    "BREAKING: {h} — mainstream media SILENT",
    "URGENT: {h} — share before this gets deleted",
    "DEEP STATE caught lying about {h} — whistleblower speaks",
    "Scientists SILENCED after discovering {h}",
    "Big pharma DOESN'T want you to know about {h}",
    "WAKE UP: {h} is not what they told you",
    "BANNED: The video about {h} they don't want you to see",
]

_SUFFIXES = [
    " — shocking truth revealed",
    " — insiders leak everything",
    " — globalists exposed",
    " — they lied to you",
    " — share now before banned",
    " — the real story",
    " — patriots must know",
]

def _mutate_to_fake(headline: str) -> str:
    """Turn a real headline into a synthetic fake-sounding one."""
    h = headline.strip().rstrip('.')
    template = random.choice(_PREFIXES)
    suffix   = random.choice(_SUFFIXES) if random.random() > 0.5 else ''
    return template.format(h=h) + suffix


# ── News Fetchers ─────────────────────────────────────────────────────────────

def _safe_get(url: str, params: dict, timeout: int = 10) -> dict | None:
    try:
        r = requests.get(url, params=params, timeout=timeout,
                         headers={'User-Agent': 'TruthLens/2.0'})
        r.raise_for_status()
        return r.json()
    except Exception as e:
        log.warning(f"  HTTP error {url}: {e}")
        return None


def fetch_gnews(max_articles: int = 30) -> list[str]:
    """GNews API — free tier 100 req/day. Returns real headlines."""
    if not GNEWS_KEY:
        return []
    data = _safe_get('https://gnews.io/api/v4/top-headlines', {
        'token': GNEWS_KEY,
        'lang': 'en',
        'max': min(max_articles, 100),
        'topic': 'world',
    })
    if not data:
        return []
    articles = data.get('articles', [])
    return [a['title'] for a in articles if a.get('title')]


def fetch_newsdata(max_articles: int = 30) -> list[str]:
    """NewsData.io — free tier 200 req/day."""
    if not NEWSDATA_KEY:
        return []
    data = _safe_get('https://newsdata.io/api/1/news', {
        'apikey': NEWSDATA_KEY,
        'language': 'en',
        'category': 'world,politics,science,health',
    })
    if not data:
        return []
    return [a.get('title', '') for a in data.get('results', [])[:max_articles]
            if a.get('title')]


def fetch_mediastack(max_articles: int = 30) -> list[str]:
    """MediaStack — free tier 500 req/month."""
    if not MEDIASTACK_KEY:
        return []
    data = _safe_get('http://api.mediastack.com/v1/news', {
        'access_key': MEDIASTACK_KEY,
        'languages': 'en',
        'limit': min(max_articles, 100),
        'categories': 'general,science,health,technology',
    })
    if not data:
        return []
    return [a.get('title', '') for a in data.get('data', [])[:max_articles]
            if a.get('title')]


def fetch_wikipedia_recent(max_articles: int = 20) -> list[str]:
    """Wikipedia 'In the News' — completely free, no key needed."""
    try:
        r = requests.get(
            'https://en.wikipedia.org/w/api.php',
            params={
                'action': 'parse',
                'page': 'Portal:Current_events',
                'prop': 'wikitext',
                'format': 'json',
                'section': '0',
            },
            timeout=10,
            headers={'User-Agent': 'TruthLens/2.0'}
        )
        wikitext = r.json().get('parse', {}).get('wikitext', {}).get('*', '')
        # Extract lines that look like headlines (start with * or ;)
        lines = [re.sub(r'\[\[([^\]|]+)(?:\|[^\]]+)?\]\]', r'\1',
                        re.sub(r'\'{2,}', '', line.lstrip('*;: ')))
                 for line in wikitext.split('\n')
                 if line.strip().startswith(('*', ';')) and len(line) > 40]
        return [l.strip() for l in lines if len(l.strip()) > 20][:max_articles]
    except Exception as e:
        log.warning(f"  Wikipedia fetch error: {e}")
        return []


def fetch_rss(url: str, max_articles: int = 20) -> list[str]:
    """Generic RSS feed parser — no API key needed."""
    try:
        r = requests.get(url, timeout=10,
                         headers={'User-Agent': 'TruthLens/2.0'})
        root = ET.fromstring(r.content)
        titles = []
        for item in root.iter('item'):
            t = item.findtext('title', '').strip()
            if t and len(t) > 20:
                titles.append(t)
            if len(titles) >= max_articles:
                break
        return titles
    except Exception as e:
        log.warning(f"  RSS {url} error: {e}")
        return []


# Free RSS feeds (no key needed)
FREE_RSS_FEEDS = [
    'http://feeds.bbci.co.uk/news/rss.xml',              # BBC World
    'https://feeds.reuters.com/reuters/topNews',           # Reuters
    'https://rss.nytimes.com/services/xml/rss/nyt/World.xml',  # NYT World
    'https://feeds.feedburner.com/ndtvnews-top-stories',   # NDTV
    'https://timesofindia.indiatimes.com/rssfeedstopstories.cms',  # TOI
    'https://www.thehindu.com/feeder/default.rss',         # The Hindu
]


def collect_real_headlines(target: int = 60) -> list[str]:
    """Aggregate real headlines from all available free sources."""
    headlines = []
    seen = set()

    def _add(source_headlines: list[str], source_name: str):
        added = 0
        for h in source_headlines:
            key = h.lower()[:60]
            if key not in seen and len(h) > 20:
                seen.add(key)
                headlines.append(h)
                added += 1
        if added:
            log.info(f"  📡  {source_name}: +{added} headlines")

    # API sources (keyed)
    _add(fetch_gnews(40),       'GNews')
    _add(fetch_newsdata(40),    'NewsData.io')
    _add(fetch_mediastack(40),  'MediaStack')

    # Free sources (no key)
    _add(fetch_wikipedia_recent(20), 'Wikipedia')
    for feed_url in FREE_RSS_FEEDS:
        name = feed_url.split('/')[2]   # domain as label
        _add(fetch_rss(feed_url, 20), name)

    log.info(f"  ✅  Total unique real headlines collected: {len(headlines)}")
    return headlines[:target]


# ── Main Update Logic ─────────────────────────────────────────────────────────

def run_update(welfare_csv: str | None = None, extra_csv: str | None = None):
    """
    Full update cycle:
      1. Fetch live real headlines
      2. Generate synthetic fake versions
      3. Inject welfare CSV if provided
      4. Inject extra CSV if provided
      5. partial_fit the model
    """
    log.info("=" * 56)
    log.info("  TruthLens Auto-Updater — starting update cycle")
    log.info(f"  Time: {datetime.now(timezone.utc).isoformat()}")
    log.info("=" * 56)

    texts, labels = [], []

    # ── 1. Live real headlines ────────────────────────────────────────────────
    log.info("\n[1/4] Fetching live real headlines …")
    real_headlines = collect_real_headlines(target=80)

    for h in real_headlines:
        texts.append(h)
        labels.append(1)   # REAL

    # ── 2. Synthetic fake variants ────────────────────────────────────────────
    log.info(f"\n[2/4] Generating {len(real_headlines)} synthetic fake variants …")
    for h in real_headlines:
        texts.append(_mutate_to_fake(h))
        labels.append(0)   # FAKE

    # ── 3. Update model with live data ────────────────────────────────────────
    if texts:
        log.info(f"\n[3/4] Updating model (+{len(texts)} samples) …")
        result = update_model(texts, labels, source='auto_updater')
        log.info(f"      Done: {result}")
    else:
        log.warning("\n[3/4] No live headlines fetched — skipping live update")
        log.warning("      Tip: Add GNEWS_API_KEY or NEWSDATA_KEY to backend/.env")

    # ── 4. Inject CSV files if provided ──────────────────────────────────────
    log.info("\n[4/4] Injecting CSV files …")

    # Welfare 72k CSV auto-detection
    if welfare_csv is None:
        data_dir = os.path.join(_DIR, 'data')
        for fname in os.listdir(data_dir) if os.path.isdir(data_dir) else []:
            low = fname.lower()
            if any(k in low for k in ('welfare', '72k', '72000')) and fname.endswith('.csv'):
                welfare_csv = os.path.join(data_dir, fname)
                break

    if welfare_csv and os.path.exists(welfare_csv):
        log.info(f"  📂  Injecting welfare CSV: {os.path.basename(welfare_csv)} …")
        try:
            r = update_from_csv(welfare_csv, source='welfare_72k')
            log.info(f"      Done: +{r['n_updated']} samples")
        except Exception as e:
            log.error(f"  ❌  Welfare CSV error: {e}")
    else:
        log.info("  ℹ   No welfare CSV found — skipping "
                 "(place welfare_72k.csv in model/data/)")

    if extra_csv and os.path.exists(extra_csv):
        log.info(f"  📂  Injecting extra CSV: {os.path.basename(extra_csv)} …")
        try:
            r = update_from_csv(extra_csv, source='extra_csv')
            log.info(f"      Done: +{r['n_updated']} samples")
        except Exception as e:
            log.error(f"  ❌  Extra CSV error: {e}")

    log.info("\n✅  Update cycle complete.")
    log.info("=" * 56 + "\n")


# ── Scheduler ─────────────────────────────────────────────────────────────────

def run_scheduler(welfare_csv: str | None = None, extra_csv: str | None = None):
    """Run update_cycle every UPDATE_INTERVAL_SEC seconds."""
    hours = UPDATE_INTERVAL_SEC / 3600
    log.info(f"🕐  Scheduler started — updating every {hours:.1f} hour(s)")
    log.info("    Press Ctrl+C to stop\n")
    while True:
        try:
            run_update(welfare_csv=welfare_csv, extra_csv=extra_csv)
        except Exception as e:
            log.error(f"Update cycle failed: {e}", exc_info=True)
        next_run = datetime.now().strftime('%H:%M:%S')
        log.info(f"💤  Next update in {hours:.1f} hour(s)  (Ctrl+C to stop)")
        time.sleep(UPDATE_INTERVAL_SEC)


# ── CLI ───────────────────────────────────────────────────────────────────────

if __name__ == '__main__':
    parser = argparse.ArgumentParser(
        description='TruthLens Auto-Updater — keep the model current'
    )
    parser.add_argument('--schedule', action='store_true',
                        help='Run continuously every N hours (set UPDATE_INTERVAL_HOURS in .env)')
    parser.add_argument('--csv',  type=str, default=None,
                        help='Path to an extra labelled CSV to inject')
    parser.add_argument('--welfare', type=str, default=None,
                        help='Explicit path to welfare 72k CSV (auto-detected if omitted)')
    parser.add_argument('--welfare-only', action='store_true',
                        help='Only inject welfare CSV, skip live headline fetch')
    args = parser.parse_args()

    if args.welfare_only:
        csv_path = args.welfare
        if csv_path is None:
            # Auto-detect
            data_dir = os.path.join(_DIR, 'data')
            for fname in os.listdir(data_dir) if os.path.isdir(data_dir) else []:
                if any(k in fname.lower() for k in ('welfare','72k','72000')) \
                        and fname.endswith('.csv'):
                    csv_path = os.path.join(data_dir, fname)
                    break
        if csv_path and os.path.exists(csv_path):
            log.info(f"Injecting welfare CSV only: {csv_path}")
            result = update_from_csv(csv_path, source='welfare_72k')
            log.info(f"Done: {result}")
        else:
            log.error("Welfare CSV not found. "
                      "Pass --welfare path/to/file.csv or place it in model/data/")
        sys.exit(0)

    if args.schedule:
        run_scheduler(welfare_csv=args.welfare, extra_csv=args.csv)
    else:
        run_update(welfare_csv=args.welfare, extra_csv=args.csv)
