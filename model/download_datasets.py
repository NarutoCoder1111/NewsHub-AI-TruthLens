"""
TruthLens — Dataset Downloader & Preparer
==========================================
Downloads, converts, and merges ALL recommended datasets into
a single clean training CSV ready for model/train.py.

DATASETS INCLUDED
─────────────────
Tier 1 — Core (highest quality, human-labelled):
  1. WELFake       72 134 articles  Kaggle / Zenodo  0=fake 1=real
  2. ISOT           44 898 articles  Kaggle           True.csv+Fake.csv
  3. LIAR           12 836 statements PolitiFact      6-class → binary

Tier 2 — Supplementary:
  4. FakeNewsNet    23 196 articles  GitHub/GossipCop+PolitiFact
  5. COVID-19 Fake   10 700 articles  Kaggle
  6. Global 2026     varies          Kaggle (Feb 2026 dataset)

Tier 3 — Built-in:
  7. Built-in        450  curated   Hardcoded in train.py (always present)

Run:
    python model/download_datasets.py

It will:
  • Download what it can automatically (Zenodo / HuggingFace / GitHub)
  • Print exact Kaggle URLs for the ones that need manual download
  • Merge everything into  model/data/merged_training_data.csv
  • Show a summary table
"""

import os, sys, re, json, time, zipfile, io, urllib.request
import pandas as pd
import numpy as np

_DIR      = os.path.dirname(os.path.abspath(__file__))
DATA_DIR  = os.path.join(_DIR, 'data')
OUT_CSV   = os.path.join(DATA_DIR, 'merged_training_data.csv')

os.makedirs(DATA_DIR, exist_ok=True)

# ── Colour helpers ────────────────────────────────────────────────────────────
def _g(t): return f'\033[92m{t}\033[0m'
def _r(t): return f'\033[91m{t}\033[0m'
def _y(t): return f'\033[93m{t}\033[0m'
def _b(t): return f'\033[96m{t}\033[0m'

def _sep(char='─', n=62): print(char * n)

def _download(url, dest, label):
    if os.path.exists(dest):
        print(f'  ✅  {label} already downloaded — skipping')
        return True
    print(f'  ⬇   Downloading {label} …')
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'TruthLens/2.0'})
        with urllib.request.urlopen(req, timeout=60) as r, open(dest, 'wb') as f:
            total = int(r.headers.get('Content-Length', 0))
            downloaded = 0
            block = 65536
            while True:
                chunk = r.read(block)
                if not chunk:
                    break
                f.write(chunk)
                downloaded += len(chunk)
                if total:
                    pct = downloaded / total * 100
                    print(f'\r      {pct:.1f}%  ({downloaded//1024} KB)', end='', flush=True)
        print(f'\r  ✅  {label} downloaded ({downloaded//1024} KB)          ')
        return True
    except Exception as e:
        print(f'\r  ❌  {label} download failed: {e}')
        if os.path.exists(dest):
            os.remove(dest)
        return False


# ── Text cleaning ─────────────────────────────────────────────────────────────
_URL_RE = re.compile(r'https?://\S+|www\.\S+')
_TAG_RE = re.compile(r'<[^>]+>')
_SPC_RE = re.compile(r'\s+')

def _clean(text):
    t = str(text).lower()
    t = _URL_RE.sub(' ', t)
    t = _TAG_RE.sub(' ', t)
    t = _SPC_RE.sub(' ', t).strip()
    return t


def _make_df(texts, labels, source):
    df = pd.DataFrame({'text': texts, 'label': labels})
    df['text']   = df['text'].apply(_clean)
    df['source'] = source
    df = df[df['text'].str.len() > 20].dropna()
    df['label']  = df['label'].astype(int)
    return df[df['label'].isin([0, 1])]


# ════════════════════════════════════════════════════════════════
# DATASET LOADERS
# ════════════════════════════════════════════════════════════════

# ── 1. WELFake (Zenodo — direct download, no login) ───────────────────────────
def load_welfake() -> pd.DataFrame | None:
    """
    72 134 articles. Columns: Unnamed:0, title, text, label (0=fake,1=real)
    DOI: 10.5281/zenodo.4561253
    """
    local = os.path.join(DATA_DIR, 'WELFake_Dataset.csv')

    # Check if user placed it manually
    if not os.path.exists(local):
        # Try Zenodo direct link
        zenodo_url = 'https://zenodo.org/record/4561253/files/WELFake_Dataset.csv'
        ok = _download(zenodo_url, local, 'WELFake (Zenodo)')
        if not ok:
            # Try Kaggle-placed file with alternate name
            for fname in os.listdir(DATA_DIR):
                if 'welfake' in fname.lower() or ('72' in fname and fname.endswith('.csv')):
                    local = os.path.join(DATA_DIR, fname)
                    break

    if not os.path.exists(local):
        return None

    print(f'  📂  Loading WELFake …')
    df = pd.read_csv(local, low_memory=False)
    df.columns = [c.lower().strip() for c in df.columns]

    # Combine title + text
    title = df.get('title', pd.Series(dtype=str)).fillna('')
    text  = df.get('text',  pd.Series(dtype=str)).fillna('')
    df['combined'] = (title + ' ' + text).str.strip()

    result = _make_df(df['combined'], df['label'], 'WELFake')
    print(f'      REAL={(result.label==1).sum():,}  FAKE={(result.label==0).sum():,}  '
          f'Total={len(result):,}')
    return result


# ── 2. ISOT (Kaggle — needs manual download) ──────────────────────────────────
def load_isot() -> pd.DataFrame | None:
    """
    44 898 Reuters articles. True.csv (label=1) + Fake.csv (label=0)
    Download: https://www.kaggle.com/datasets/clmentbisaillon/fake-and-real-news-dataset
    """
    t_path = os.path.join(DATA_DIR, 'True.csv')
    f_path = os.path.join(DATA_DIR, 'Fake.csv')

    if not (os.path.exists(t_path) and os.path.exists(f_path)):
        return None

    print('  📂  Loading ISOT …')
    real = pd.read_csv(t_path);  real['label'] = 1
    fake = pd.read_csv(f_path);  fake['label'] = 0

    frames = []
    for df in (real, fake):
        df.columns = [c.lower() for c in df.columns]
        title = df.get('title', pd.Series(dtype=str)).fillna('')
        text  = df.get('text',  pd.Series(dtype=str)).fillna('')
        df['combined'] = (title + ' ' + text).str.strip()
        frames.append(df[['combined', 'label']])

    combined = pd.concat(frames, ignore_index=True)
    result = _make_df(combined['combined'], combined['label'], 'ISOT')
    print(f'      REAL={(result.label==1).sum():,}  FAKE={(result.label==0).sum():,}  '
          f'Total={len(result):,}')
    return result


# ── 3. LIAR Dataset (direct download from GitHub mirror) ─────────────────────
def load_liar() -> pd.DataFrame | None:
    """
    12 836 political statements rated by PolitiFact.
    6 classes → binary: pants-fire/false/barely-true=0, half-true/mostly-true/true=1
    """
    # Column layout (TSV, no header):
    # 0=id 1=label 2=statement 3=subject 4=speaker 5=job 6=state 7=party
    # 8=barely_true_c 9=false_c 10=half_true_c 11=mostly_true_c 12=pants_fire_c 13=context

    LIAR_LABEL_MAP = {
        'true':        1, 'mostly-true': 1, 'half-true': 1,
        'barely-true': 0, 'false':       0, 'pants-fire': 0,
    }

    files = {
        'train': os.path.join(DATA_DIR, 'liar_train.tsv'),
        'valid': os.path.join(DATA_DIR, 'liar_valid.tsv'),
        'test':  os.path.join(DATA_DIR, 'liar_test.tsv'),
    }

    base_url = 'https://raw.githubusercontent.com/taylorrohrich/liar-liar-nlp/main/data/'
    url_map  = {
        'train': base_url + 'train.tsv',
        'valid': base_url + 'valid.tsv',
        'test':  base_url + 'test.tsv',
    }

    any_ok = False
    for split, path in files.items():
        if not os.path.exists(path):
            _download(url_map[split], path, f'LIAR {split}')
        if os.path.exists(path):
            any_ok = True

    if not any_ok:
        return None

    print('  📂  Loading LIAR …')
    dfs = []
    for path in files.values():
        if not os.path.exists(path):
            continue
        try:
            df = pd.read_csv(path, sep='\t', header=None, on_bad_lines='skip',
                             usecols=[1, 2], names=['label_str', 'statement'])
            df['label'] = df['label_str'].map(LIAR_LABEL_MAP)
            df = df.dropna(subset=['label'])
            dfs.append(df[['statement', 'label']])
        except Exception as e:
            print(f'      Warning: {path}: {e}')

    if not dfs:
        return None

    combined = pd.concat(dfs, ignore_index=True)
    result = _make_df(combined['statement'], combined['label'], 'LIAR')
    print(f'      REAL={(result.label==1).sum():,}  FAKE={(result.label==0).sum():,}  '
          f'Total={len(result):,}')
    return result


# ── 4. COVID-19 Fake News (HuggingFace datasets mirror) ──────────────────────
def load_covid_fake() -> pd.DataFrame | None:
    """
    COVID-19 misinformation dataset from various fact-checkers.
    HuggingFace: covid_fake_news
    """
    local = os.path.join(DATA_DIR, 'covid_fake_news.csv')

    if not os.path.exists(local):
        # Try to fetch via HuggingFace datasets API (parquet format)
        hf_url = ('https://huggingface.co/datasets/nanyy1025/covid_fake_news/'
                  'resolve/main/data/train-00000-of-00001.parquet')
        tmp = local.replace('.csv', '.parquet')
        if _download(hf_url, tmp, 'COVID Fake News (HuggingFace)'):
            try:
                df = pd.read_parquet(tmp)
                df.to_csv(local, index=False)
                os.remove(tmp)
            except Exception as e:
                print(f'      Parquet conversion failed: {e}')
                return None

    # Also check for manually placed Kaggle file
    if not os.path.exists(local):
        for fname in os.listdir(DATA_DIR):
            if 'covid' in fname.lower() and fname.endswith('.csv'):
                local = os.path.join(DATA_DIR, fname)
                break

    if not os.path.exists(local):
        return None

    print('  📂  Loading COVID Fake News …')
    df = pd.read_csv(local, low_memory=False)
    df.columns = [c.lower().strip() for c in df.columns]

    text_col  = next((c for c in ('text','tweet','content','statement','title')
                      if c in df.columns), None)
    label_col = next((c for c in ('label','class','target','fake')
                      if c in df.columns), None)
    if not text_col or not label_col:
        print(f'      Columns not found: {list(df.columns)}')
        return None

    def _norm(v):
        if isinstance(v, (int, float)): return int(v) if int(v) in (0,1) else None
        s = str(v).strip().lower()
        if s in ('1','real','true','legit'): return 1
        if s in ('0','fake','false'):        return 0
        return None

    df['label'] = df[label_col].apply(_norm)
    df = df.dropna(subset=['label'])
    result = _make_df(df[text_col], df['label'], 'COVID_Fake')
    print(f'      REAL={(result.label==1).sum():,}  FAKE={(result.label==0).sum():,}  '
          f'Total={len(result):,}')
    return result


# ── 5. FakeNewsNet GossipCop (GitHub) ────────────────────────────────────────
def load_fakenewsnet() -> pd.DataFrame | None:
    """
    GossipCop subset (entertainment news) from FakeNewsNet.
    Real: gossipcop_real.csv  Fake: gossipcop_fake.csv
    """
    base = 'https://raw.githubusercontent.com/KaiDMML/FakeNewsNet/master/dataset/'
    files = {
        'gossipcop_real.csv': 1,
        'gossipcop_fake.csv': 0,
    }

    all_dfs = []
    for fname, label in files.items():
        local = os.path.join(DATA_DIR, fname)
        if not os.path.exists(local):
            _download(base + fname, local, f'FakeNewsNet/{fname}')
        if os.path.exists(local):
            try:
                df = pd.read_csv(local)
                df.columns = [c.lower() for c in df.columns]
                text_col = next((c for c in ('title','news_url','id') if c in df.columns), None)
                if text_col:
                    df['label'] = label
                    all_dfs.append(df[[text_col, 'label']].rename(columns={text_col:'text'}))
            except Exception as e:
                print(f'      {fname}: {e}')

    if not all_dfs:
        return None

    print('  📂  Loading FakeNewsNet (GossipCop) …')
    combined = pd.concat(all_dfs, ignore_index=True)
    result = _make_df(combined['text'], combined['label'], 'FakeNewsNet')
    print(f'      REAL={(result.label==1).sum():,}  FAKE={(result.label==0).sum():,}  '
          f'Total={len(result):,}')
    return result


# ── 6. Global Fake News 2026 (Kaggle) ─────────────────────────────────────────
def load_global_2026() -> pd.DataFrame | None:
    """
    kaggle.com/datasets/algozee/fake-news  (Feb 2026)
    Needs manual download — checks if user placed it in model/data/
    """
    for fname in os.listdir(DATA_DIR):
        low = fname.lower()
        if ('2026' in low or 'global' in low or 'algozee' in low) and fname.endswith('.csv'):
            local = os.path.join(DATA_DIR, fname)
            print(f'  📂  Loading Global 2026 dataset: {fname} …')
            try:
                df = pd.read_csv(local, low_memory=False)
                df.columns = [c.lower().strip() for c in df.columns]
                text_col  = next((c for c in ('text','title','content','headline')
                                  if c in df.columns), None)
                label_col = next((c for c in ('label','class','target','fake')
                                  if c in df.columns), None)
                if not text_col or not label_col:
                    continue

                def _norm(v):
                    if isinstance(v, (int, float)): return int(v) if int(v) in (0,1) else None
                    s = str(v).strip().lower()
                    if s in ('1','real','true'): return 1
                    if s in ('0','fake','false'): return 0
                    return None

                df['label'] = df[label_col].apply(_norm)
                df = df.dropna(subset=['label'])
                result = _make_df(df[text_col], df['label'], 'Global2026')
                print(f'      REAL={(result.label==1).sum():,}  FAKE={(result.label==0).sum():,}  '
                      f'Total={len(result):,}')
                return result
            except Exception as e:
                print(f'      Error: {e}')
    return None


# ── 7. Any other CSVs in model/data/ ─────────────────────────────────────────
def load_extra_csvs(already_loaded: set) -> list[pd.DataFrame]:
    """Load any remaining CSVs in model/data/ not already processed."""
    results = []
    for fname in os.listdir(DATA_DIR):
        if not fname.endswith('.csv'):
            continue
        if fname in already_loaded:
            continue
        local = os.path.join(DATA_DIR, fname)
        try:
            df = pd.read_csv(local, low_memory=False)
            df.columns = [c.lower().strip() for c in df.columns]
            text_col  = next((c for c in ('text','title','content','headline','statement')
                              if c in df.columns), None)
            label_col = next((c for c in ('label','class','target','fake','category')
                              if c in df.columns), None)
            if not text_col or not label_col:
                continue

            def _norm(v):
                if isinstance(v, (int, float)): return int(v) if int(v) in (0,1) else None
                s = str(v).strip().lower()
                if s in ('1','real','true','legit','genuine'): return 1
                if s in ('0','fake','false','fabricated','unreliable'): return 0
                return None

            df['label'] = df[label_col].apply(_norm)
            df = df.dropna(subset=['label'])
            if len(df) < 50:
                continue
            result = _make_df(df[text_col], df['label'], fname.replace('.csv',''))
            print(f'  📂  Extra CSV {fname}: '
                  f'REAL={(result.label==1).sum():,} FAKE={(result.label==0).sum():,}')
            results.append(result)
        except Exception:
            pass
    return results


# ════════════════════════════════════════════════════════════════
# MERGE & SAVE
# ════════════════════════════════════════════════════════════════

def merge_and_save(frames: list[pd.DataFrame]) -> pd.DataFrame:
    combined = pd.concat(frames, ignore_index=True)

    before = len(combined)
    combined.drop_duplicates(subset='text', inplace=True)
    dupes = before - len(combined)

    # Drop very short texts
    combined = combined[combined['text'].str.len() > 20]

    combined = combined.sample(frac=1, random_state=42).reset_index(drop=True)
    combined.to_csv(OUT_CSV, index=False)

    real_n = (combined.label == 1).sum()
    fake_n = (combined.label == 0).sum()
    balance = min(real_n, fake_n) / max(real_n, fake_n) * 100

    return combined, dupes, real_n, fake_n, balance


# ════════════════════════════════════════════════════════════════
# MAIN
# ════════════════════════════════════════════════════════════════

def main():
    print()
    print(_b('╔══════════════════════════════════════════════════════════╗'))
    print(_b('║   TruthLens — Dataset Downloader & Merger  v2.0         ║'))
    print(_b('╚══════════════════════════════════════════════════════════╝'))
    print()

    frames   = []
    loaded   = set()
    summary  = []

    # ── Auto-downloadable datasets ────────────────────────────────────────────
    print(_y('── Tier 1: Auto-downloadable ──────────────────────────────'))

    welfake = load_welfake()
    if welfake is not None:
        frames.append(welfake)
        summary.append(('WELFake',      len(welfake), '✅ Auto'))
        loaded.add('WELFake_Dataset.csv')
    else:
        summary.append(('WELFake', 0, '⬇  See manual instructions below'))

    liar = load_liar()
    if liar is not None:
        frames.append(liar)
        summary.append(('LIAR', len(liar), '✅ Auto'))
        loaded |= {'liar_train.tsv', 'liar_valid.tsv', 'liar_test.tsv'}
    else:
        summary.append(('LIAR', 0, '⬇  See manual instructions below'))

    fnn = load_fakenewsnet()
    if fnn is not None:
        frames.append(fnn)
        summary.append(('FakeNewsNet', len(fnn), '✅ Auto'))
        loaded |= {'gossipcop_real.csv', 'gossipcop_fake.csv'}
    else:
        summary.append(('FakeNewsNet', 0, '⬇  Download failed'))

    covid = load_covid_fake()
    if covid is not None:
        frames.append(covid)
        summary.append(('COVID Fake News', len(covid), '✅ Auto'))

    print()
    print(_y('── Tier 2: Manual Kaggle downloads ────────────────────────'))

    isot = load_isot()
    if isot is not None:
        frames.append(isot)
        summary.append(('ISOT', len(isot), '✅ Found'))
        loaded |= {'True.csv', 'Fake.csv'}
    else:
        summary.append(('ISOT', 0, '❌ Not found — see instructions'))

    g2026 = load_global_2026()
    if g2026 is not None:
        frames.append(g2026)
        summary.append(('Global 2026', len(g2026), '✅ Found'))

    print()
    print(_y('── Tier 3: Extra CSVs in model/data/ ──────────────────────'))
    extras = load_extra_csvs(loaded)
    for ex in extras:
        src = ex['source'].iloc[0] if 'source' in ex.columns else 'extra'
        frames.append(ex)
        summary.append((src, len(ex), '✅ Extra'))

    # ── Merge ─────────────────────────────────────────────────────────────────
    if not frames:
        print(_r('\n❌  No datasets loaded. See manual download instructions below.'))
    else:
        print()
        print(_y('── Merging & saving ────────────────────────────────────────'))
        combined, dupes, real_n, fake_n, balance = merge_and_save(frames)

        print(f'\n  {_g("✅  Merged dataset saved:")}')
        print(f'     Path    : {OUT_CSV}')
        print(f'     Total   : {len(combined):,} articles')
        print(f'     REAL    : {real_n:,}')
        print(f'     FAKE    : {fake_n:,}')
        print(f'     Balance : {balance:.1f}%  (100% = perfectly balanced)')
        print(f'     Dupes   : {dupes:,} removed')

    # ── Summary table ─────────────────────────────────────────────────────────
    print()
    _sep('═')
    print(f'  {"Dataset":<20} {"Articles":>10}   {"Status"}')
    _sep()
    for name, n, status in summary:
        n_str = f'{n:,}' if n > 0 else '—'
        print(f'  {name:<20} {n_str:>10}   {status}')
    _sep('═')
    total_loaded = sum(n for _, n, s in summary if '✅' in s)
    print(f'  {"TOTAL":20} {total_loaded:>10,}   articles ready for training')
    _sep('═')

    # ── Manual download instructions ──────────────────────────────────────────
    missing = [name for name, n, _ in summary if n == 0]
    if missing:
        print()
        print(_y('╔══════════════════════════════════════════════════════════╗'))
        print(_y('║   MANUAL DOWNLOAD INSTRUCTIONS                          ║'))
        print(_y('╚══════════════════════════════════════════════════════════╝'))
        print()

        instructions = {
            'ISOT': {
                'url': 'https://www.kaggle.com/datasets/clmentbisaillon/fake-and-real-news-dataset',
                'files': 'True.csv, Fake.csv',
                'dest': 'model/data/',
                'size': '~55 MB',
                'articles': '44 898',
            },
            'WELFake': {
                'url': 'https://www.kaggle.com/datasets/saurabhshahane/fake-news-classification',
                'files': 'WELFake_Dataset.csv',
                'dest': 'model/data/',
                'size': '~150 MB',
                'articles': '72 134',
                'alt': 'https://zenodo.org/record/4561253/files/WELFake_Dataset.csv',
            },
            'LIAR': {
                'url': 'https://www.cs.ucsb.edu/~william/data/liar_dataset.zip',
                'files': 'train.tsv → liar_train.tsv, test.tsv → liar_test.tsv',
                'dest': 'model/data/',
                'size': '~7 MB',
                'articles': '12 836',
            },
        }

        for name in missing:
            if name not in instructions:
                continue
            info = instructions[name]
            print(f'  {_b(name)} ({info["articles"]} articles, {info["size"]})')
            print(f'  {"URL":<8}: {info["url"]}')
            if 'alt' in info:
                print(f'  {"Alt URL":<8}: {info["alt"]}')
            print(f'  {"Files":<8}: {info["files"]}')
            print(f'  {"Place in":<8}: {info["dest"]}')
            print()

        print('  📋  Step-by-step for Kaggle datasets:')
        print('       1. Create a free account at kaggle.com')
        print('       2. Go to the URL above')
        print('       3. Click "Download" (top right)')
        print('       4. Extract the ZIP')
        print('       5. Copy the CSV file(s) into model/data/')
        print('       6. Re-run: python model/download_datasets.py')

    # ── Next step ─────────────────────────────────────────────────────────────
    print()
    if frames:
        print(_g('🎉  Ready to train!  Run:'))
        print(_g('     python model/train.py --epochs 3'))
        print()
        print('    Or to use the merged CSV explicitly:')
        print('     python model/train.py --welfare model/data/merged_training_data.csv')
    else:
        print('    After downloading datasets, re-run:')
        print('     python model/download_datasets.py')


if __name__ == '__main__':
    main()
