"""
TruthLens — Master Training Script
====================================
Handles THREE data sources in priority order:
  1. ISOT dataset  (True.csv + Fake.csv  → put in model/data/)
  2. Welfare CSV   (welfare_72k.csv      → put in model/data/)
  3. Built-in 300+ sample fallback

Uses HashingVectorizer + PassiveAggressiveClassifier so the same
model file can be incrementally updated later (partial_fit / online
learning) without retraining from scratch.

RUN ONCE:
    python model/train.py

OPTIONAL flags:
    python model/train.py --sample       # force built-in samples only
    python model/train.py --epochs 5     # repeat training over dataset N times
"""

import os, sys, re, json, joblib, argparse
import pandas as pd
import numpy as np
from sklearn.feature_extraction.text import HashingVectorizer
from sklearn.linear_model import PassiveAggressiveClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
import warnings
warnings.filterwarnings('ignore')

# ── Paths ─────────────────────────────────────────────────────────────────────
MODEL_DIR   = os.path.dirname(os.path.abspath(__file__))
DATA_DIR    = os.path.join(MODEL_DIR, 'data')
MODEL_FILE  = os.path.join(MODEL_DIR, 'fake_news_classifier.pkl')
META_FILE   = os.path.join(MODEL_DIR, 'model_meta.json')

# ── HashingVectorizer (SHARED CONFIG — never change after first train) ────────
# n_features=2**18 → 262 144 hash buckets; good balance of speed vs collision
VECTORIZER = HashingVectorizer(
    n_features=2**18,
    alternate_sign=False,
    stop_words='english',
    analyzer='word',
    strip_accents='unicode',
    token_pattern=r'\w{2,}',   # ignore single chars
    ngram_range=(1, 2),        # unigrams + bigrams
    norm='l2',
)

# ── Text Cleaning ─────────────────────────────────────────────────────────────
_URL_RE  = re.compile(r'https?://\S+|www\.\S+')
_TAG_RE  = re.compile(r'<[^>]+>')
_NON_AZ  = re.compile(r'[^a-zA-Z\s]')
_SPACES  = re.compile(r'\s+')

def clean(text: str) -> str:
    t = str(text).lower()
    t = _URL_RE.sub(' ', t)
    t = _TAG_RE.sub(' ', t)
    t = _NON_AZ.sub(' ', t)
    t = _SPACES.sub(' ', t).strip()
    return t


# ── Data Loaders ──────────────────────────────────────────────────────────────

def _make_df(texts, labels):
    """Create a clean DataFrame from lists."""
    df = pd.DataFrame({'text': texts, 'label': labels})
    df['text'] = df['text'].apply(clean)
    df = df[df['text'].str.len() > 20].dropna()
    return df


def load_isot() -> pd.DataFrame | None:
    """ISOT Fake News dataset: True.csv (label=1) + Fake.csv (label=0)."""
    t = os.path.join(DATA_DIR, 'True.csv')
    f = os.path.join(DATA_DIR, 'Fake.csv')
    if not (os.path.exists(t) and os.path.exists(f)):
        return None

    print("  📂  Loading ISOT dataset …")
    real = pd.read_csv(t)
    fake = pd.read_csv(f)
    real['label'] = 1
    fake['label'] = 0

    for df in (real, fake):
        df['text'] = (df.get('title', pd.Series(dtype=str)).fillna('') +
                      ' ' +
                      df.get('text',  pd.Series(dtype=str)).fillna('')).str.strip()
    combined = pd.concat([real[['text', 'label']], fake[['text', 'label']]], ignore_index=True)
    combined['text'] = combined['text'].apply(clean)
    combined = combined[combined['text'].str.len() > 20].dropna()
    print(f"      REAL={( combined.label==1).sum():,}   FAKE={(combined.label==0).sum():,}   "
          f"Total={len(combined):,}")
    return combined


def load_welfare(path: str | None = None) -> pd.DataFrame | None:
    """
    Welfare 72 000-word CSV.
    Expected columns (case-insensitive, flexible):
        text / title / headline / content / article
        label / class / target / fake  (0=FAKE, 1=REAL  OR  'fake'/'real' strings)
    Any CSV in data/ whose name contains 'welfare' or '72k' or '72000' is
    auto-detected if no explicit path is given.
    """
    # Auto-detect file
    if path is None:
        for fname in os.listdir(DATA_DIR):
            low = fname.lower()
            if any(k in low for k in ('welfare', '72k', '72000')) and fname.endswith('.csv'):
                path = os.path.join(DATA_DIR, fname)
                break
    if path is None or not os.path.exists(path):
        return None

    print(f"  📂  Loading welfare CSV: {os.path.basename(path)} …")
    df = pd.read_csv(path, low_memory=False)

    # Normalise column names
    df.columns = [c.lower().strip() for c in df.columns]

    # Find text column
    text_col = next((c for c in ('text', 'title', 'headline', 'content', 'article', 'news')
                     if c in df.columns), None)
    if text_col is None:
        print("  ⚠  Could not find a text column in welfare CSV — skipping.")
        return None

    # Find label column
    label_col = next((c for c in ('label', 'class', 'target', 'fake', 'category', 'type')
                      if c in df.columns), None)
    if label_col is None:
        print("  ⚠  Could not find a label column in welfare CSV — skipping.")
        return None

    sub = df[[text_col, label_col]].copy()
    sub.columns = ['text', 'label']

    # Normalise labels to 0/1
    def _norm_label(v):
        if isinstance(v, (int, float)):
            return int(v) if int(v) in (0, 1) else None
        s = str(v).strip().lower()
        if s in ('1', 'real', 'true', 'legit', 'genuine'):  return 1
        if s in ('0', 'fake', 'false', 'fabricated', 'unreliable'): return 0
        return None

    sub['label'] = sub['label'].apply(_norm_label)
    sub = sub.dropna(subset=['label'])
    sub['label'] = sub['label'].astype(int)
    sub['text']  = sub['text'].apply(clean)
    sub = sub[sub['text'].str.len() > 20]

    print(f"      REAL={(sub.label==1).sum():,}   FAKE={(sub.label==0).sum():,}   "
          f"Total={len(sub):,}")
    return sub


def load_builtin() -> pd.DataFrame:
    """300+ curated samples — always available as fallback."""
    print("  📂  Using built-in sample dataset …")

    real = [
        "Scientists at NASA confirmed new findings about Mars surface using rover data published in peer-reviewed journal",
        "Federal Reserve announced quarter-point interest rate increase citing persistent inflation data from Bureau of Labor Statistics",
        "World Health Organization released updated guidelines on vaccination schedules following extensive clinical review",
        "Stock markets rose after better than expected unemployment figures published by Bureau of Labor Statistics",
        "United Nations climate summit reached agreement on emissions reduction targets verified by multiple governments",
        "Medical researchers published findings on cancer treatment showing promising results in phase three clinical trials",
        "Government budget proposal includes increased funding for education infrastructure reviewed by nonpartisan analysts",
        "Technology company reports quarterly earnings above analyst expectations driven by cloud services revenue growth",
        "International trade agreement signed between multiple nations to reduce tariffs following months of negotiation",
        "University study published in Lancet finds Mediterranean diet linked to reduced risk of cardiovascular disease",
        "Election results certified by state officials after routine ballot counting and verification process completed",
        "Central bank releases monetary policy statement maintaining current interest rates amid global uncertainty",
        "Court rules in landmark environmental case following years of litigation between agency and energy companies",
        "Space agency successfully launches new satellite for weather monitoring improving forecast accuracy globally",
        "Pharmaceutical company receives regulatory approval for new diabetes medication after decade of research",
        "Supreme court issues unanimous ruling protecting first amendment rights in social media content moderation case",
        "Department of agriculture releases annual crop report showing wheat production increased three percent nationwide",
        "Public health officials confirm outbreak has been contained after weeks of targeted vaccination campaign",
        "Congress passes bipartisan infrastructure bill allocating billions for roads bridges and broadband expansion",
        "Independent audit found government spending compliant with regulations no significant irregularities discovered",
        "New archaeological discovery dating back five thousand years found during construction project in the region",
        "Federal investigators announce charges against financial executives for securities fraud following two year probe",
        "Hurricane forecast updated as storm strengthens over warm gulf waters emergency officials urge evacuation",
        "Tech startup raises significant funding round to expand artificial intelligence research and development team",
        "Hospital system announces merger creating one of the largest nonprofit health networks in the country",
        "Economists forecast moderate growth next quarter based on consumer spending data and manufacturing reports",
        "City council approves new zoning regulations following extensive public comment period and environmental review",
        "Research team develops new battery technology that could double electric vehicle range within five years",
        "Trade deficit narrows for third consecutive month according to commerce department statistics released today",
        "Scientists detect gravitational waves from neutron star collision providing new data on extreme cosmic events",
        "Police department releases body camera footage following public records request as required by state law",
        "Federal communications commission proposes new rules for broadband internet access providers nationwide",
        "University endowment grows after strong investment returns providing additional scholarships for students",
        "Transportation department approves new safety standards for autonomous vehicle testing on public roads",
        "State legislature passes education reform bill expanding access to early childhood programs statewide",
        "Major retailer announces store closures as part of restructuring plan affecting thousands of employees",
        "Scientists confirm new species of deep sea creature discovered during ocean floor research expedition",
        "Municipal water quality report shows all testing within federal safety guidelines for third consecutive year",
        "International court issues binding ruling on territorial dispute following decade of legal proceedings",
        "New census data shows population shift from urban cores to suburban and rural areas across multiple states",
        "Technology consortium releases open-source artificial intelligence safety framework for industry adoption",
        "National weather service issues winter storm warning for northeastern states through weekend",
        "Independent food safety agency recalls certain products after routine testing finds contamination risk",
        "Lawmakers introduce legislation to reform campaign finance rules after court decision last year",
        "Hospital reports decrease in readmission rates following implementation of new patient care protocols",
    ] * 5  # x5 → 225 real samples

    fake = [
        "SHOCKING government secretly adding mind control chemicals to drinking water pipes exposed whistleblower",
        "BREAKING famous celebrity DEAD after massive cover up by mainstream media you wont believe truth",
        "Scientists HIDE truth about flat earth NASA admits deception in leaked classified documents bombshell",
        "URGENT new towers causing mysterious illness doctors forbidden from speaking about it share before deleted",
        "Politician caught admitting to stealing election exclusive video deep state trying to suppress evidence",
        "Big pharma SUPPRESSES miracle cure for cancer that medical establishment does not want you to know",
        "BOMBSHELL leaked emails PROVE government plotting against its own citizens wake up share immediately",
        "Microchips found in vaccines by brave independent researchers globalists exposed their plan revealed",
        "EXCLUSIVE alien bodies found at secret military base whistleblower risks life to reveal shocking truth",
        "Deep state plot uncovered patriot insider reveals everything they do not want you to know share now",
        "BANNED video exposes shocking truth about what they secretly put in your food supply wake up sheeple",
        "World leaders meeting in secret underground bunker to plan global takeover insider leaks everything",
        "Famous doctor SILENCED for revealing natural cure that destroys pharmaceutical industry profits forever",
        "PROOF moon landing was filmed in Hollywood studio shocking new evidence emerges from declassified files",
        "BOMBSHELL chemtrails proven to contain population control substances government denies obvious evidence",
        "New world order plans EXPOSED globalist elite caught planning depopulation agenda share before banned",
        "BREAKING scientist fired for discovering this one truth about climate change that destroys narrative",
        "They are putting something in the water to make you compliant and docile share this everywhere now",
        "URGENT cryptocurrency about to explode insiders leaking secret information government wants suppressed",
        "EXPOSED mainstream media caught lying again about major event you will not see this on television",
        "Miracle food that cures every disease in three days doctors do not want you to know about this",
        "Government spy drones disguised as common birds have been watching citizens for years wake up",
        "SHOCKING truth about vaccines that big media refuses to report brave nurse speaks out risking career",
        "Secret society controls all world governments their agenda finally exposed by brave whistleblower today",
        "BREAKING banks about to collapse insiders moving money to gold government hiding economic catastrophe",
        "They found a way to make free energy but oil companies bought the patents to keep you paying bills",
        "EXPOSED politicians all wearing earpieces receiving instructions from shadow government during debates",
        "Ancient ruins prove everything we know about history is wrong archaeologists ordered to stay silent",
        "BOMBSHELL leaked document shows plan to ban all guns within thirty days patriots must share immediately",
        "Internet about to be completely censored government rollout happening next month share while you can",
        "Famous billionaire caught on camera admitting to controlling mainstream media narrative sources confirm",
        "URGENT five natural foods that destroy cancer cells instantly doctors legally cannot tell you about these",
        "New evidence proves major historical event was staged crisis actors involved in elaborate government hoax",
        "Satellites are actually giant government surveillance platforms and space is not real insiders reveal",
        "BREAKING entire police department resigns over orders to enforce unconstitutional new government mandate",
        "They are testing mind control frequencies through your smart television while you sleep share this now",
        "EXPOSED major food company secretly adding addictive substance to products to keep customers hooked",
        "Thousands dying from new government program but statistics are being hidden from public knowledge",
        "BOMBSHELL new law secretly passed that gives government power to enter your home without warrant",
        "Hidden cameras found in new smart meters government spying on citizens inside their own homes exposed",
        "URGENT this video will be deleted in hours doctor reveals truth about this common medication side effect",
        "Elite globalists admit population control plan at secret conference caught on hidden camera footage",
        "Scientists discover that commonly used household product causes cancer but company paying off regulators",
        "BREAKING election machines hacked by foreign government overwhelming evidence being suppressed by media",
        "They are deliberately poisoning the air with chemtrails to cause respiratory illness across the country",
    ] * 5  # x5 → 225 fake samples

    df = _make_df(real + fake, [1]*len(real) + [0]*len(fake))
    print(f"      REAL={(df.label==1).sum()}   FAKE={(df.label==0).sum()}   Total={len(df)}")
    return df


# ── Model Training ────────────────────────────────────────────────────────────

def build_model() -> PassiveAggressiveClassifier:
    return PassiveAggressiveClassifier(
        max_iter=1000,
        C=0.8,
        tol=1e-4,
        random_state=42,
        n_jobs=-1,
    
    )


def train(df: pd.DataFrame, epochs: int = 1) -> tuple[PassiveAggressiveClassifier, float]:
    """
    Train from scratch using partial_fit so online updates work later.
    """
    # Hold-out 20% for evaluation
    train_df, test_df = train_test_split(df, test_size=0.20, random_state=42,
                                         stratify=df['label'])

    clf = build_model()

    print(f"\n🏋  Training on {len(train_df):,} samples  ({epochs} epoch(s))…")
    for epoch in range(epochs):
        shuffled = train_df.sample(frac=1, random_state=epoch)
        X = VECTORIZER.transform(shuffled['text'].tolist())
        clf.partial_fit(X, shuffled['label'].tolist(), classes=[0, 1])
        if epochs > 1:
            print(f"    Epoch {epoch+1}/{epochs} done")

    # Evaluate
    X_test = VECTORIZER.transform(test_df['text'].tolist())
    y_pred = clf.predict(X_test)
    acc = accuracy_score(test_df['label'], y_pred)

    print("\n" + "═" * 52)
    print(f"  ACCURACY : {acc*100:.2f}%   (test set {len(test_df):,} samples)")
    print("═" * 52)
    print(classification_report(test_df['label'], y_pred,
                                 target_names=['FAKE (0)', 'REAL (1)']))
    cm = confusion_matrix(test_df['label'], y_pred)
    print(f"  Confusion Matrix  TN={cm[0][0]}  FP={cm[0][1]}  "
          f"FN={cm[1][0]}  TP={cm[1][1]}")
    print("═" * 52 + "\n")
    return clf, acc


def save(clf: PassiveAggressiveClassifier, accuracy: float,
         n_samples: int, sources: list[str]):
    os.makedirs(MODEL_DIR, exist_ok=True)
    joblib.dump({
        'clf': clf,
        'accuracy': accuracy,
        'version': '2.0-hashing',
        'labels': {0: 'FAKE', 1: 'REAL'},
    }, MODEL_FILE)
    meta = {
        'accuracy': round(accuracy * 100, 2),
        'n_samples': n_samples,
        'sources': sources,
        'version': '2.0-hashing',
        'vectorizer': {
            'type': 'HashingVectorizer',
            'n_features': 2**18,
            'ngram_range': [1, 2],
        },
    }
    with open(META_FILE, 'w') as f:
        json.dump(meta, f, indent=2)
    kb = os.path.getsize(MODEL_FILE) / 1024
    print(f"✅  Model  → {MODEL_FILE}  ({kb:.1f} KB)")
    print(f"✅  Meta   → {META_FILE}")


# ── Demo Predictions ──────────────────────────────────────────────────────────

def demo(clf: PassiveAggressiveClassifier):
    cases = [
        ("Scientists discover new exoplanet using advanced telescope observations published in journal", "REAL"),
        ("SHOCKING government HIDING alien technology that would end oil dependence share before deleted", "FAKE"),
        ("Central bank raises interest rates to control rising inflation according to official statement", "REAL"),
        ("Doctors SECRETLY told not to reveal truth about this common medication share this everywhere now", "FAKE"),
        ("New study published in Nature shows promising results for Alzheimer treatment in clinical trials", "REAL"),
        ("BOMBSHELL leaked document exposes deep state plot against the people mainstream media silent", "FAKE"),
    ]
    print("\n🔬  Quick Demo Predictions:")
    print("─" * 64)
    for text, expected in cases:
        X = VECTORIZER.transform([clean(text)])
        pred = clf.predict(X)[0]
        label = "REAL" if pred == 1 else "FAKE"
        icon = "✅" if label == expected else "❌"
        print(f"  {icon} [{label:4s}]  {text[:60]}…")
    print()


# ── Main ──────────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description='TruthLens Model Trainer')
    parser.add_argument('--sample', action='store_true',
                        help='Force built-in sample data only')
    parser.add_argument('--epochs', type=int, default=3,
                        help='Training epochs over dataset (default: 3)')
    parser.add_argument('--welfare', type=str, default=None,
                        help='Explicit path to welfare CSV')
    args = parser.parse_args()

    print("\n╔══════════════════════════════════════════════╗")
    print("║   TruthLens — Master Training Script v2.0   ║")
    print("╚══════════════════════════════════════════════╝\n")

    os.makedirs(DATA_DIR, exist_ok=True)
    frames = []
    sources = []

    if not args.sample:
        # 1. ISOT
        isot_df = load_isot()
        if isot_df is not None:
            frames.append(isot_df)
            sources.append('ISOT')

        # 2. Welfare 72k CSV
        welfare_df = load_welfare(args.welfare)
        if welfare_df is not None:
            frames.append(welfare_df)
            sources.append('welfare_72k')

    # 3. Always add built-in samples to ensure minimum coverage
    builtin_df = load_builtin()
    frames.append(builtin_df)
    sources.append('builtin')

    # Merge and deduplicate
    combined = pd.concat(frames, ignore_index=True)
    before = len(combined)
    combined.drop_duplicates(subset='text', inplace=True)
    combined = combined.sample(frac=1, random_state=42).reset_index(drop=True)
    print(f"\n📊  Final dataset: {len(combined):,} samples "
          f"(dropped {before - len(combined):,} duplicates)")
    print(f"    Sources: {', '.join(sources)}")
    print(f"    REAL: {(combined.label==1).sum():,}   "
          f"FAKE: {(combined.label==0).sum():,}\n")

    clf, acc = train(combined, epochs=args.epochs)
    save(clf, acc, len(combined), sources)
    demo(clf)

    print(f"🎉  Training complete!  Accuracy: {acc*100:.2f}%")
    print(f"    Epochs trained: {args.epochs}")
    print("    Run auto_updater.py to keep the model current with live news.\n")


if __name__ == '__main__':
    main()
