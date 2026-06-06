# TruthLens — Fake News Detector  🔍

AI-powered fake news detection with online learning, welfare dataset support,
and automatic model updates from live news feeds.

---

## Project Structure

```
fakenews-detector/
├── backend/
│   ├── app.py              ← Flask API server
│   ├── requirements.txt
│   └── .env.example        ← copy to .env, add your API keys
│
├── model/
│   ├── train.py            ← MASTER training script (run first!)
│   ├── hashing_train.py    ← Online learning engine (shared module)
│   ├── predict.py          ← Prediction entry point
│   ├── auto_updater.py     ← Auto-update from live news + welfare CSV
│   └── data/               ← Put your datasets here
│       ├── True.csv        ← ISOT real news   (optional, recommended)
│       ├── Fake.csv        ← ISOT fake news   (optional, recommended)
│       └── welfare_72k.csv ← Welfare 72k CSV  (optional, recommended)
│
└── frontend/
    └── index.html          ← Open this in your browser
```

---

## Quick Start (5 steps)

### Step 1 — Install Python dependencies
```bash
pip install -r backend/requirements.txt
```

### Step 2 — Add datasets (optional but recommended)

**ISOT Dataset** (44 000 articles, best accuracy boost):
1. Download from: https://www.kaggle.com/datasets/clmentbisaillon/fake-and-real-news-dataset
2. Place `True.csv` and `Fake.csv` in `model/data/`

**Welfare 72k CSV:**
1. Place your `welfare_72k.csv` (or any filename containing "welfare" or "72k")
   in `model/data/`
2. Required columns: `text` (or title/headline) + `label` (0=fake, 1=real)

### Step 3 — Train the model
```bash
# With all datasets (recommended):
python model/train.py

# Force built-in samples only (fastest, works offline):
python model/train.py --sample

# More training epochs for higher accuracy:
python model/train.py --epochs 5
```

### Step 4 — Start the backend server
```bash
python backend/app.py
```

### Step 5 — Open the frontend
Open `frontend/index.html` in your browser.

---

## Auto-Updating the Model

The model can learn from live news automatically:

```bash
# One-shot update (fetch live headlines + inject welfare CSV):
python model/auto_updater.py

# Run every 6 hours in the background:
python model/auto_updater.py --schedule

# Inject welfare CSV only (no live fetch):
python model/auto_updater.py --welfare-only

# Inject any labelled CSV:
python model/auto_updater.py --csv path/to/your_data.csv

# Inject welfare CSV from a specific path:
python model/auto_updater.py --welfare path/to/welfare_72k.csv
```

Set `UPDATE_INTERVAL_HOURS=12` in `.env` to change the schedule interval.

---

## Free API Keys (optional)

Add these to `backend/.env` for live news article search:

| Service       | Free tier        | Sign up                        |
|---------------|-----------------|--------------------------------|
| NewsAPI       | 100 req/day      | https://newsapi.org/register   |
| GNews         | 100 req/day      | https://gnews.io               |
| NewsData.io   | 200 req/day      | https://newsdata.io            |
| Wikipedia     | No key needed    | —                              |
| RSS feeds     | No key needed    | BBC, Reuters, AP built-in      |

**Without any API key** — the model still works perfectly. You just won't see
related articles in the frontend (Wikipedia refs still appear).

---

## Manual Model Update (CLI)

```bash
# Predict a single headline:
python model/predict.py "Scientists discover new exoplanet"

# Teach the model (correct a wrong prediction):
python model/hashing_train.py "SHOCKING: Government hides aliens" 0   # 0=FAKE
python model/hashing_train.py "Fed raises rates citing inflation"  1   # 1=REAL

# Bulk update from CSV:
python model/hashing_train.py --csv model/data/my_data.csv
```

---

## How the Hashing Auto-Update Works

```
New data arrives (live API / welfare CSV / user feedback)
        ↓
HashingVectorizer.transform()   ← no vocabulary to update, handles new words
        ↓
PassiveAggressiveClassifier.partial_fit()   ← learns WITHOUT forgetting
        ↓
Model saved to fake_news_classifier.pkl     ← instant, no full retrain needed
```

**Why HashingVectorizer?**
- Standard TF-IDF builds a vocabulary at training time → can't handle words
  it never saw (new 2026 slang, names, events)
- HashingVectorizer maps words to fixed hash buckets → works for ANY word,
  including brand-new ones that appear in 2026 news

**Why PassiveAggressiveClassifier?**
- Supports `partial_fit` → online learning without forgetting previous data
- Extremely fast: updates in milliseconds even on a laptop
- No need to reload the entire dataset to learn from 10 new examples

---

## API Endpoints

| Method | Endpoint        | Description                              |
|--------|----------------|------------------------------------------|
| POST   | /api/analyze    | Analyse a news article                   |
| POST   | /api/feedback   | Correct a prediction → updates model     |
| GET    | /api/health     | Server + model status                    |
| GET    | /api/stats      | Model metadata + recent update log       |
| GET    | /api/examples   | Sample texts for the UI                  |

### POST /api/analyze
```json
{ "text": "your news article or headline here" }
```

### POST /api/feedback
```json
{ "text": "the article text", "correct_label": "REAL" }
```

---

## Troubleshooting

| Problem | Solution |
|---------|----------|
| `Model not found` | Run `python model/train.py` first |
| `ModuleNotFoundError` | Run `pip install -r backend/requirements.txt` |
| `Port 5000 in use` | Change port in `backend/app.py` (`port=5001`) |
| No related articles | Add `NEWS_API_KEY` to `backend/.env` |
| Low accuracy | Download ISOT dataset + add welfare CSV, retrain |
| Welfare CSV not detected | Filename must contain "welfare", "72k", or "72000" |
