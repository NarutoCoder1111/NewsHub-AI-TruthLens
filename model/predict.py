"""
TruthLens — Prediction Entry Point
=====================================
Used by the Node.js / Flask backend and CLI.

All heavy lifting (vectorizer, cleaning, model load) lives in
hashing_train.py so there is ONE source of truth.

Usage (CLI):
    python model/predict.py "Breaking news: Scientists confirm ..."
    python model/predict.py --json "some news text"
    python model/predict.py --batch article1.txt article2.txt

Usage (Python import):
    from model.predict import predict
    result = predict("some news headline")
    # → {'label': 'REAL', 'confidence': 0.92, 'margin': 2.41, 'raw_pred': 1}
"""

import sys, os, json

# Allow running as  python model/predict.py  from project root
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hashing_train import predict_one, predict_batch   # noqa: E402

def predict(text: str) -> dict:
    """
    Main prediction function.
    Parameters
    ----------
    text : raw news string (any length)
    Returns
    -------
    dict:
        label      → 'REAL' or 'FAKE'
        confidence → float 0-1  (how confident the model is)
        margin     → raw decision function value
        raw_pred   → int 0 or 1
    """
    return predict_one(text)


# ── CLI ───────────────────────────────────────────────────────────────────────

if __name__ == '__main__':
    args = sys.argv[1:]

    if not args:
        print("Usage:  python model/predict.py \"news text\"")
        sys.exit(0)

    json_mode  = '--json'  in args
    batch_mode = '--batch' in args

    # Strip flags
    texts = [a for a in args if not a.startswith('--')]

    if not texts:
        print("No text provided.")
        sys.exit(1)

    if batch_mode:
        # Each remaining arg is a file path
        all_texts = []
        for path in texts:
            if os.path.isfile(path):
                with open(path) as f:
                    all_texts.append(f.read())
            else:
                all_texts.append(path)
        results = predict_batch(all_texts)
        if json_mode:
            print(json.dumps(results, indent=2))
        else:
            for i, (txt, res) in enumerate(zip(all_texts, results)):
                print(f"[{i+1}] {txt[:60]}…")
                print(f"     → {res['label']}  confidence={res['confidence']:.2%}")
    else:
        text   = ' '.join(texts)
        result = predict(text)
        if json_mode:
            print(json.dumps(result))
        else:
            label = result['label']
            conf  = result['confidence']
            icon  = '✅' if label == 'REAL' else '❌'
            print(f"\n{icon}  Verdict    : {label}")
            print(f"    Confidence : {conf:.2%}")
            print(f"    Margin     : {result['margin']}")
            print()
