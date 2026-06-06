/**
 * TruthLens — Local ML Classifier Bridge
 * =======================================
 * Calls model/predict.py (HashingVectorizer + PassiveAggressiveClassifier)
 * as a child process and returns a structured result object that matches
 * the same shape as the Gemini response so detect.js can use either
 * interchangeably.
 *
 * predict.py is called with --json flag so it returns a JSON string:
 *   { "label": "REAL"|"FAKE", "confidence": 0.91, "margin": 2.3, "raw_pred": 1 }
 */

import { spawn }         from 'node:child_process';
import path              from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

// Path to the new predict.py  (utils/ is one level inside project root)
const PREDICT_SCRIPT = path.join(__dirname, '..', 'model', 'predict.py');

// Try 'python3' first, fall back to 'python'
const PYTHON_BIN = process.platform === 'win32' ? 'python' : 'python3';

/**
 * Run the local ML model on `text`.
 *
 * @param {string} text  - Raw news article or headline
 * @returns {Promise<object>} Result shaped like Gemini response
 */
export const localClassifier = (text) => {
  return new Promise((resolve, reject) => {
    // Pass --json so predict.py prints a single JSON line
    const proc = spawn(PYTHON_BIN, [PREDICT_SCRIPT, '--json', text], {
      timeout: 30_000,  // 30 s hard limit
    });

    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', d => { stdout += d.toString(); });
    proc.stderr.on('data', d => { stderr += d.toString(); });

    proc.on('error', err => {
      // python binary not found
      reject(new Error(`Could not start Python: ${err.message}`));
    });

    proc.on('close', (code) => {
      if (code !== 0) {
        return reject(new Error(`predict.py exited ${code}: ${stderr.trim()}`)); }
      let parsed;
      try {
        parsed = JSON.parse(stdout.trim());
      } catch {
        return reject(new Error(`Bad JSON from predict.py: ${stdout.slice(0, 200)}`));}

      // parsed = { label, confidence, margin, raw_pred }
      const label      = parsed.label || 'UNCERTAIN';        // 'REAL' | 'FAKE'
      const confidence = Math.round((parsed.confidence || 0.5) * 100); // 0-100 int
      const margin     = parsed.margin || 0;

      // Map to the same shape Gemini returns
      resolve({
        verdict:           label,                                  // 'REAL' | 'FAKE'
        confidence,                                                // 0-100
        headline_summary:  text.slice(0, 80) + (text.length > 80 ? '…' : ''),
        analysis:          buildAnalysis(label, confidence, margin),
        red_flags:         [],           // linguistic flags added by detect.js
        supporting_points: [],           // filled by detect.js
        claims_to_verify:  [],
        search_query:      text.slice(0, 60),
        source:            'local_ml',   // lets the UI show a badge
      });
    });
  });
};

/** Build a human-readable analysis string from model output. */
function buildAnalysis(label, confidence, margin) {
  const strength = confidence >= 85 ? 'high' : confidence >= 65 ? 'moderate' : 'low';
  const direction = label === 'REAL'
    ? 'credible, fact-based reporting'
    : 'misinformation or fabricated content';

  return `The offline TruthLens ML model (HashingVectorizer + Passive Aggressive Classifier) `
       + `classified this content as ${label} with ${strength} confidence (${confidence}%). `
       + `The decision margin was ${margin.toFixed(2)}, suggesting the text exhibits `
       + `linguistic patterns consistent with ${direction}. `
       + `For a deeper analysis, ensure your Gemini API key is configured.`;
}
