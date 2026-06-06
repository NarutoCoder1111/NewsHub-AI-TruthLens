"""
TruthLens — Hashing-based Online Learning Module
==================================================
Shared module used by:
  • auto_updater.py  (automatic background updates)
  • predict.py       (inference + optional immediate learning)
  • CLI              (python hashing_train.py "text" 0|1)

KEY DESIGN:
  HashingVectorizer  → fixed-size feature space, no vocabulary to store,
                       handles brand-new 2026 words automatically.
  partial_fit        → incremental learning; model never forgets old knowledge,
                       just integrates new patterns on top.
  PassiveAggressiveClassifier → online-friendly, very fast, proven for text.

LABEL CONVENTION:
  0 = FAKE
  1 = REAL
"""

import os, sys, re, json, joblib, logging
from datetime import datetime
import numpy as np
from sklearn.feature_extraction.text import HashingVectorizer
from sklearn.linear_model import PassiveAggressiveClassifier

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%H:%M:%S',
)
log = logging.getLogger(__name__)

# ── Paths ─────────────────────────────────────────────────────────────────────
_DIR       = os.path.dirname(os.path.abspath(__file__))
MODEL_FILE = os.path.join(_DIR, 'fake_news_classifier.pkl')
META_FILE  = os.path.join(_DIR, 'model_meta.json')
LOG_FILE   = os.path.join(_DIR, 'update_log.jsonl')

# ── Vectorizer (FIXED CONFIG — must match train.py exactly) ───────────────────
VECTORIZER = HashingVectorizer(
    n_features=2**18,          # 262 144 hash buckets
    alternate_sign=False,
    stop_words='english',
    analyzer='word',
    strip_accents='unicode',
    token_pattern=r'\w{2,}',   # ignore single chars
    ngram_range=(1, 2),        # unigrams + bigrams
    norm='l2',
)

# ── Text Cleaning (mirrors train.py) ─────────────────────────────────────────
_URL_RE = re.compile(r'https?://\S+|www\.\S+')
_TAG_RE = re.compile(r'<[^>]+>')
_NON_AZ = re.compile(r'[^a-zA-Z\s]')
_SPACES = re.compile(r'\s+')

def clean(text: str) -> str:
    t = str(text).lower()
    t = _URL_RE.sub(' ', t)
    t = _TAG_RE.sub(' ', t)
    t = _NON_AZ.sub(' ', t)
    t = _SPACES.sub(' ', t).strip()
    return t


# ── Model Load / Create ───────────────────────────────────────────────────────

def load_classifier() -> PassiveAggressiveClassifier:
    """Load the trained classifier from disk. Raises if not found."""
    if not os.path.exists(MODEL_FILE):
        raise FileNotFoundError(
            f"Model not found at {MODEL_FILE}\n"
            "Run:  python model/train.py"
        )
    data = joblib.load(MODEL_FILE)
    # Support both old pipeline format and new {'clf': ...} format
    if isinstance(data, dict) and 'clf' in data:
        return data['clf']
    # Legacy: sklearn Pipeline
    if hasattr(data, 'predict'):
        return data
    raise ValueError(f"Unrecognised model format in {MODEL_FILE}")


def _save_classifier(clf: PassiveAggressiveClassifier, extra_meta: dict | None = None):
    """Persist updated classifier and bump metadata."""
    joblib.dump({'clf': clf, 'version': '2.0-hashing'}, MODEL_FILE)

    # Update meta
    meta = {}
    if os.path.exists(META_FILE):
        with open(META_FILE) as f:
            meta = json.load(f)
    meta['last_updated'] = datetime.utcnow().isoformat() + 'Z'
    meta['update_count'] = meta.get('update_count', 0) + 1
    if extra_meta:
        meta.update(extra_meta)
    with open(META_FILE, 'w') as f:
        json.dump(meta, f, indent=2)


def _append_log(entry: dict):
    """Append a JSONL entry to the update log."""
    with open(LOG_FILE, 'a') as f:
        f.write(json.dumps(entry) + '\n')


# ── Core Online Update ────────────────────────────────────────────────────────

def update_model(
    texts: list[str],
    labels: list[int],
    source: str = 'manual',
    verbose: bool = True,
) -> dict:
    """
    Incrementally update the model with new labelled examples.

    Parameters
    ----------
    texts  : list of raw news strings
    labels : list of ints (0=FAKE, 1=REAL), same length as texts
    source : string tag for logging ('newsapi', 'welfare', 'manual', etc.)
    verbose: print progress

    Returns
    -------
    dict with keys: n_updated, source, timestamp
    """
    if len(texts) != len(labels):
        raise ValueError(f"texts/labels length mismatch: {len(texts)} vs {len(labels)}")
    if not texts:
        log.warning("update_model called with empty input — skipping")
        return {'n_updated': 0, 'source': source}

    clf = load_classifier()

    # Clean texts
    cleaned = [clean(t) for t in texts]
    # Drop empty after cleaning
    pairs = [(t, l) for t, l in zip(cleaned, labels)
             if len(t) > 10 and l in (0, 1)]
    if not pairs:
        log.warning("No valid samples after cleaning — skipping update")
        return {'n_updated': 0, 'source': source}

    clean_texts, clean_labels = zip(*pairs)

    X = VECTORIZER.transform(list(clean_texts))
    clf.partial_fit(X, list(clean_labels), classes=[0, 1])

    _save_classifier(clf)

    entry = {
        'timestamp': datetime.utcnow().isoformat() + 'Z',
        'n_samples': len(clean_texts),
        'source': source,
        'label_dist': {
            'FAKE': clean_labels.count(0),
            'REAL': clean_labels.count(1),
        },
    }
    _append_log(entry)

    if verbose:
        log.info(f"✅  Model updated: +{len(clean_texts)} samples  [source={source}]  "
                 f"FAKE={clean_labels.count(0)} REAL={clean_labels.count(1)}")

    return {'n_updated': len(clean_texts), 'source': source,
            'timestamp': entry['timestamp']}


def update_from_csv(csv_path: str, source: str = 'csv') -> dict:
    """
    Convenience: update model from a CSV file.
    Expects columns: text (or title/headline) + label (0/1 or fake/real).
    """
    import pandas as pd
    df = pd.read_csv(csv_path, low_memory=False)
    df.columns = [c.lower().strip() for c in df.columns]

    text_col  = next((c for c in ('text','title','headline','content','article')
                      if c in df.columns), None)
    label_col = next((c for c in ('label','class','target','fake','category')
                      if c in df.columns), None)

    if not text_col or not label_col:
        raise ValueError(f"CSV {csv_path} needs text and label columns. "
                         f"Found: {list(df.columns)}")

    def _norm(v):
        if isinstance(v, (int, float)): return int(v) if int(v) in (0,1) else None
        s = str(v).strip().lower()
        if s in ('1','real','true','legit'):    return 1
        if s in ('0','fake','false','fabricated'): return 0
        return None

    df['label'] = df[label_col].apply(_norm)
    df = df.dropna(subset=['label'])
    return update_model(df[text_col].tolist(), df['label'].astype(int).tolist(),
                        source=source)


# ── Prediction (used by predict.py) ──────────────────────────────────────────

def predict_one(text: str) -> dict:
    """
    Predict a single text. Returns:
        { 'label': 'REAL'|'FAKE', 'confidence': float(0-1) }
    """
    clf = load_classifier()
    cleaned = clean(text)
    X = VECTORIZER.transform([cleaned])
    pred = clf.predict(X)[0]

    # decision_function gives margin; convert to pseudo-probability
    margin = float(clf.decision_function(X)[0])
    # Sigmoid squash for a confidence score
    conf = 1 / (1 + np.exp(-abs(margin)))

    return {
        'label':      'REAL' if pred == 1 else 'FAKE',
        'raw_pred':   int(pred),
        'confidence': round(conf, 4),
        'margin':     round(margin, 4),
    }


def predict_batch(texts: list[str]) -> list[dict]:
    clf = load_classifier()
    cleaned = [clean(t) for t in texts]
    X = VECTORIZER.transform(cleaned)
    preds   = clf.predict(X)
    margins = clf.decision_function(X)
    results = []
    for pred, margin in zip(preds, margins):
        conf = float(1 / (1 + np.exp(-abs(margin))))
        results.append({
            'label':      'REAL' if pred == 1 else 'FAKE',
            'raw_pred':   int(pred),
            'confidence': round(conf, 4),
            'margin':     round(float(margin), 4),
        })
    return results


# ── CLI ───────────────────────────────────────────────────────────────────────

if __name__ == '__main__':
    """
    CLI usage:
      Predict:  python hashing_train.py "some news text"
      Update:   python hashing_train.py "some news text" 0   (0=FAKE, 1=REAL)
      CSV:      python hashing_train.py --csv path/to/file.csv
    """
    args = sys.argv[1:]

    if not args:
        print("Usage:")
        print("  python hashing_train.py \"news text\"           → predict")
        print("  python hashing_train.py \"news text\" 0|1       → update model")
        print("  python hashing_train.py --csv path/to/file.csv → bulk update")
        sys.exit(0)

    if args[0] == '--csv':
        if len(args) < 2:
            print("Provide CSV path:  python hashing_train.py --csv data.csv")
            sys.exit(1)
        result = update_from_csv(args[1])
        print(json.dumps(result, indent=2))

    elif len(args) == 1:
        # Predict only
        result = predict_one(args[0])
        print(json.dumps(result, indent=2))

    elif len(args) == 2:
        text  = args[0]
        label = int(args[1])
        if label not in (0, 1):
            print("Label must be 0 (FAKE) or 1 (REAL)")
            sys.exit(1)
        result = update_model([text], [label], source='cli')
        print(json.dumps(result, indent=2))

    else:
        print("Too many arguments")
        sys.exit(1)
