/**
 * TruthLens — Detection Router  (detect.js)
 * ==========================================
 * AI Engine Priority Chain:
 *   1. Gemini 2.5 Flash        (primary)
 *   2. Gemini 1.5 Flash        (fallback if 2.5 refuses)
 *   3. Groq  — Llama 3.3 70B  (fallback, free tier)
 *   4. Cohere Command R+       (fallback, free tier)
 *   5. HuggingFace Inference   (fallback, free tier)
 *   6. Local ML Model          (final offline fallback)
 *
 * News API Priority Chain:
 *   1. NewsAPI
 *   2. GNews
 *   3. NewsData.io
 *   4. MediaStack
 *   5. Wikipedia (no key needed)
 *   6. RSS feeds (no key needed)
 */

import express             from 'express';
import { GoogleGenerativeAI } from '@google/generative-ai';
import axios               from 'axios';
import NodeCache           from 'node-cache';
import dotenv              from 'dotenv';
import { localClassifier } from '../utils/localClassifier.js';
import { XMLParser }       from 'fast-xml-parser';

dotenv.config();

// In detect.js, find:
//import { localClassifier } from '../utils/localClassifier.js';
// This is already correct ✅

const router = express.Router();
const cache  = new NodeCache({ stdTTL: 1800 });
const xmlParser = new XMLParser();

// ── Gemini models ─────────────────────────────────────────────────────────
let geminiFlash25 = null;
let geminiFlash15 = null;

if (process.env.GEMINI_API_KEY) {
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  geminiFlash25 = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });
  geminiFlash15 = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
  console.log('✅  Gemini 2.5 Flash + 1.5 Flash ready');
}

const GROQ_KEY       = process.env.GROQ_API_KEY;
const COHERE_KEY     = process.env.COHERE_API_KEY;
const HF_KEY         = process.env.HUGGINGFACE_API_KEY;
const NEWS_API_KEY   = process.env.NEWS_API_KEY;
const GNEWS_KEY      = process.env.GNEWS_API_KEY;
const NEWSDATA_KEY   = process.env.NEWSDATA_KEY;
const MEDIASTACK_KEY = process.env.MEDIASTACK_KEY;

if (GROQ_KEY)   console.log('✅  Groq Llama 3 ready');
if (COHERE_KEY) console.log('✅  Cohere Command R+ ready');
if (HF_KEY)     console.log('✅  HuggingFace Inference ready');

// ════════════════════════════════════════════════════════════════════════════
// SHARED PROMPT + PARSER
// ════════════════════════════════════════════════════════════════════════════
function buildPrompt(newsText) {
  const now = new Date();
  const currentDate = now.toLocaleDateString('en-IN', {
    day: 'numeric', month: 'long', year: 'numeric'
  });

  return `You are an expert fake-news analyst. Today's date is ${currentDate}.

IMPORTANT CONTEXT:
- You are analyzing news from ${currentDate}
- Events, exams, elections, or announcements for the year ${now.getFullYear()} are CURRENT, not future
- Do NOT assume any year is "in the future" — base your analysis on today's date above
- For Indian news: NTA, NEET, JEE, UPSC, government decisions are frequently reported accurately
- Verify claims based on plausibility, not on your training data cutoff

NEWS CONTENT:
${newsText.slice(0, 3000)}

Return ONLY valid JSON, no markdown, no code fences, no explanation outside JSON:

{
  "verdict": "REAL" or "FAKE" or "UNCERTAIN",
  "confidence": <integer 0-100>,
  "headline_summary": "<one sentence summary of the claim>",
  "analysis": "<2-4 sentence analysis explaining your reasoning>",
  "red_flags": ["<red flag 1>", "<red flag 2>"],
  "supporting_points": ["<credibility signal 1>", "<credibility signal 2>"],
  "claims_to_verify": ["<verifiable claim 1>", "<verifiable claim 2>"],
  "true_sources": [
    {
      "title": "<headline from a real verified article on this topic>",
      "outlet": "<BBC, Reuters, AP, Guardian, NYT, NDTV, Times of India, The Hindu>",
      "url": "<actual URL>",
      "summary": "<one sentence on what this source reports>"
    }
  ],
  "search_query": "<3-5 word query to find related news>"
}`;
}
function parseAIResponse(raw) {
  const clean = raw.replace(/\`\`\`json/gi, '').replace(/\`\`\`/g, '').trim();
  const match = clean.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('No JSON found in AI response');
  const parsed = JSON.parse(match[0]);
  return {
    verdict:           parsed.verdict           || 'UNCERTAIN',
    confidence:        parsed.confidence        ?? 50,
    headline_summary:  parsed.headline_summary  || '',
    analysis:          parsed.analysis          || '',
    red_flags:         parsed.red_flags         || [],
    supporting_points: parsed.supporting_points || [],
    claims_to_verify:  parsed.claims_to_verify  || [],
    true_sources:      parsed.true_sources      || [],
    search_query:      parsed.search_query      || '',
  };
}

// ════════════════════════════════════════════════════════════════════════════
// AI ENGINES
// ════════════════════════════════════════════════════════════════════════════

async function tryGemini25(newsText) {
  if (!geminiFlash25) throw new Error('Gemini 2.5 not configured');
  const result = await geminiFlash25.generateContent(buildPrompt(newsText));
  return { ...parseAIResponse(result.response.text()), source: 'gemini-2.5-flash' };
}

async function tryGemini15(newsText) {
  if (!geminiFlash15) throw new Error('Gemini 1.5 not configured');
  const result = await geminiFlash15.generateContent(buildPrompt(newsText));
  return { ...parseAIResponse(result.response.text()), source: 'gemini-1.5-flash' };
}

// Free key: https://console.groq.com
async function tryGroq(newsText) {
  if (!GROQ_KEY) throw new Error('Groq not configured');
  const res = await axios.post(
    'https://api.groq.com/openai/v1/chat/completions',
    {
      model: 'llama-3.3-70b-versatile',
      messages: [{ role: 'user', content: buildPrompt(newsText) }],
      temperature: 0.1,
      max_tokens: 1000,
    },
    {
      headers: { Authorization: `Bearer ${GROQ_KEY}`, 'Content-Type': 'application/json' },
      timeout: 20000,
    }
  );
  return { ...parseAIResponse(res.data.choices[0].message.content), source: 'groq-llama3' };
}

// Free key: https://dashboard.cohere.com
async function tryCohere(newsText) {
  if (!COHERE_KEY) throw new Error('Cohere not configured');
  const res = await axios.post(
    'https://api.cohere.com/v1/chat',
    { model: 'command-r-plus', message: buildPrompt(newsText), temperature: 0.1 },
    {
      headers: { Authorization: `Bearer ${COHERE_KEY}`, 'Content-Type': 'application/json' },
      timeout: 20000,
    }
  );
  return { ...parseAIResponse(res.data.text || ''), source: 'cohere-command-r' };
}

// Free key: https://huggingface.co/settings/tokens
async function tryHuggingFace(newsText) {
  if (!HF_KEY) throw new Error('HuggingFace not configured');
  const res = await axios.post(
    'https://api-inference.huggingface.co/models/mistralai/Mistral-7B-Instruct-v0.3',
    {
      inputs: buildPrompt(newsText),
      parameters: { max_new_tokens: 800, temperature: 0.1, return_full_text: false },
    },
    {
      headers: { Authorization: `Bearer ${HF_KEY}`, 'Content-Type': 'application/json' },
      timeout: 30000,
    }
  );
  const raw = Array.isArray(res.data)
    ? res.data[0]?.generated_text || ''
    : res.data?.generated_text    || '';
  return { ...parseAIResponse(raw), source: 'huggingface-mistral' };
}

// Master AI chain
async function analyzeWithAI(newsText) {
  const engines = [
    { name: 'Gemini 2.5 Flash', fn: () => tryGemini25(newsText) },
    { name: 'Gemini 1.5 Flash', fn: () => tryGemini15(newsText) },
    { name: 'Groq Llama3',      fn: () => tryGroq(newsText)     },
    { name: 'Cohere Command R', fn: () => tryCohere(newsText)    },
    { name: 'HuggingFace',      fn: () => tryHuggingFace(newsText) },
  ];

  for (const engine of engines) {
    try {
      console.log(`🤖 Trying ${engine.name}...`);
      const result = await engine.fn();
      console.log(`✅ ${engine.name} succeeded`);
      return result;
    } catch (err) {
      console.warn(`⚠  ${engine.name} failed: ${err.message}`);
    }
  }

  console.warn('⚠  All AI engines failed — using local ML');
  return await localClassifier(newsText);
}

// ════════════════════════════════════════════════════════════════════════════
// NEWS API CHAIN
// ════════════════════════════════════════════════════════════════════════════

async function safeGet(url, params, headers = {}, timeout = 7000) {
  try {
    const res = await axios.get(url, {
      params,
      headers: { 'User-Agent': 'TruthLens/2.0', ...headers },
      timeout,
    });
    return res.data;
  } catch { return null; }
}

async function fetchNewsAPI(query) {
  if (!NEWS_API_KEY) return [];
  const data = await safeGet('https://newsapi.org/v2/everything', {
    q: query, sortBy: 'relevancy', pageSize: 6, language: 'en', apiKey: NEWS_API_KEY,
  });
  return (data?.articles || [])
    .filter(a => a.title && a.url && !a.title.includes('[Removed]'))
    .slice(0, 5)
    .map(a => ({
      title: a.title, source: a.source?.name || 'NewsAPI', url: a.url,
      publishedAt: a.publishedAt ? new Date(a.publishedAt).toLocaleDateString() : '',
      description: a.description || '', urlToImage: a.urlToImage || null,
    }));
}

async function fetchGNews(query) {
  if (!GNEWS_KEY) return [];
  const data = await safeGet('https://gnews.io/api/v4/search', {
    q: query, lang: 'en', max: 5, token: GNEWS_KEY,
  });
  return (data?.articles || []).slice(0, 5).map(a => ({
    title: a.title || '', source: a.source?.name || 'GNews', url: a.url || '',
    publishedAt: a.publishedAt ? new Date(a.publishedAt).toLocaleDateString() : '',
    description: a.description || '', urlToImage: a.image || null,
  }));
}

async function fetchNewsData(query) {
  if (!NEWSDATA_KEY) return [];
  const data = await safeGet('https://newsdata.io/api/1/news', {
    apikey: NEWSDATA_KEY, q: query, language: 'en',
  });
  return (data?.results || []).slice(0, 5).map(a => ({
    title: a.title || '', source: a.source_id || 'NewsData', url: a.link || '',
    publishedAt: a.pubDate || '', description: a.description || '',
    urlToImage: a.image_url || null,
  }));
}

async function fetchMediaStack(query) {
  if (!MEDIASTACK_KEY) return [];
  const data = await safeGet('http://api.mediastack.com/v1/news', {
    access_key: MEDIASTACK_KEY, keywords: query, languages: 'en', limit: 5,
  });
  return (data?.data || []).slice(0, 5).map(a => ({
    title: a.title || '', source: a.source || 'MediaStack', url: a.url || '',
    publishedAt: a.published_at || '', description: a.description || '',
    urlToImage: a.image || null,
  }));
}
async function fetchWikipedia(query) {
  // Clean query — take first 3 words only for better Wikipedia matches
  const shortQuery = query.split(' ').slice(0, 3).join(' ');
  const data = await safeGet('https://en.wikipedia.org/w/api.php', {
    action: 'opensearch',
    search: shortQuery,
    limit: 3,
    format: 'json',
    namespace: 0,
  });
  if (!data || data.length < 4) return [];
  return data[1].map((title, i) => ({
    title,
    source:      'Wikipedia',
    url:         data[3][i] || '',
    publishedAt: '',
    description: data[2][i] || '',
    urlToImage:  null,
  })).filter(a => a.title && a.url);
}

const RSS_FEEDS = [
  { name: 'BBC News',   url: 'http://feeds.bbci.co.uk/news/rss.xml' },
  { name: 'Reuters',    url: 'https://feeds.reuters.com/reuters/topNews' },
  { name: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml' },
  { name: 'NPR News',   url: 'https://feeds.npr.org/1001/rss.xml' },
];

async function fetchRSS(query) {
  // Use shorter, broader keywords
  const keywords = query.toLowerCase()
    .split(' ')
    .filter(w => w.length > 3)
    .slice(0, 3);   // only first 3 keywords

  const articles = [];

  await Promise.allSettled(RSS_FEEDS.map(async feed => {
    try {
      const res = await axios.get(feed.url, {
        timeout: 5000,
        headers: { 'User-Agent': 'TruthLens/2.0' },
        responseType: 'text',
      });
      const parsed = xmlParser.parse(res.data);
      const items  = parsed?.rss?.channel?.item || parsed?.feed?.entry || [];
      const arr    = Array.isArray(items) ? items : [items];

      // If no keywords match, just take top 2 headlines from each feed
      let matched = arr.filter(item => {
        const title = String(item.title?.['#text'] || item.title || '').toLowerCase();
        return keywords.some(k => title.includes(k));
      });

      // Fallback: take top headlines even if no keyword match
      if (matched.length === 0) matched = arr.slice(0, 2);

      matched.slice(0, 2).forEach(item => {
        const title = String(item.title?.['#text'] || item.title || '').trim();
        const url   = String(item.link?.href || item.link || item.guid || '').trim();
        const desc  = String(item.description || item.summary || '')
                        .replace(/<[^>]+>/g, '').trim();
        if (title && url) {
          articles.push({
            title,
            source:      feed.name,
            url,
            publishedAt: item.pubDate || item.published || '',
            description: desc.slice(0, 150),
            urlToImage:  null,
          });
        }
      });
    } catch { /* skip */ }
  }));

  return articles.slice(0, 4);
}


async function fetchAllArticles(query) {
  if (!query) return [];
  const cacheKey = `news_${Buffer.from(query).toString('base64').slice(0, 40)}`;
  const cached   = cache.get(cacheKey);
  if (cached) return cached;

  const [newsapi, gnews, newsdata, mediastack, wiki, rss] = await Promise.allSettled([
    fetchNewsAPI(query),
    fetchGNews(query),
    fetchNewsData(query),
    fetchMediaStack(query),
    fetchWikipedia(query),
    fetchRSS(query),
  ]);

  const get = r => r.status === 'fulfilled' ? r.value : [];
  const all = [...get(newsapi), ...get(gnews), ...get(newsdata),
               ...get(mediastack), ...get(wiki), ...get(rss)];

  const seen   = new Set();
  const unique = all.filter(a => {
    const key = a.title.toLowerCase().slice(0, 50);
    if (seen.has(key) || !a.title || !a.url) return false;
    seen.add(key);
    return true;
  });

  const result = unique.slice(0, 8);
  if (result.length > 0) cache.set(cacheKey, result);

  console.log(`📰 Articles: NewsAPI=${get(newsapi).length} GNews=${get(gnews).length} NewsData=${get(newsdata).length} Wiki=${get(wiki).length} RSS=${get(rss).length}`);
  return result;
}

// ════════════════════════════════════════════════════════════════════════════
// LINGUISTIC ANALYSIS
// ════════════════════════════════════════════════════════════════════════════

const RED_FLAG_PATTERNS = [
  [/\bbombshell\b/i,               'Sensationalist: "BOMBSHELL"'],
  [/\bexposed\b/i,                 'Sensationalist: "EXPOSED"'],
  [/\bshocking\b/i,                'Sensationalist: "SHOCKING"'],
  [/\bwhistleblower\b/i,           'Unverified whistleblower claim'],
  [/\bdeep.?state\b/i,             'Conspiracy term: "deep state"'],
  [/\bnew.?world.?order\b/i,      'Conspiracy term: "new world order"'],
  [/\billuminati\b/i,              'Conspiracy term: "illuminati"'],
  [/\bshare before.{0,15}delet/i, 'Urgency: "share before deleted"'],
  [/\bmainstream media.{0,20}(silent|hiding|won't|refuse)/i, 'Anti-media framing'],
  [/\bdoctors.{0,20}(hate|don't want|refuse to)/i, 'Medical conspiracy framing'],
  [/\bone weird trick\b/i,         'Clickbait formula'],
  [/\bplandemic\b/i,               'Known misinformation term'],
  [/\bmicrochip.{0,30}vaccine/i,  'Vaccine misinformation'],
  [/\bthey don't want you to know\b/i, 'Classic misinformation framing'],
];

const CREDIBILITY_PATTERNS = [
  [/\baccording to\b/i,            'Cites sources'],
  [/\bpublished in\b|\bpeer.?reviewed\b/i, 'Peer-reviewed research'],
  [/\buniversity\b|\binstitute\b/i,'Named institution referenced'],
  [/\bwho\b|\bfda\b|\bcdc\b|\bnasa\b|\bcongress\b/i, 'Named authority cited'],
  [/\bsaid\b|\bstated\b|\bconfirmed\b|\bannounced\b/i,'Proper attribution'],
  [/\bsuggests\b|\bindicates\b|\blikely\b/i, 'Measured language'],
  [/\bstudy\b|\bresearch\b|\bdata\b|\bstatistic/i, 'References data/research'],
];

function linguisticAnalysis(text) {
  const redFlags    = RED_FLAG_PATTERNS.filter(([re]) => re.test(text)).map(([,l]) => l);
  const credSignals = CREDIBILITY_PATTERNS.filter(([re]) => re.test(text)).map(([,l]) => l);
  const exclCount   = (text.match(/!/g) || []).length;
  if (exclCount >= 3) redFlags.push(`Excessive exclamation marks (${exclCount})`);
  const capsWords = (text.match(/\b[A-Z]{4,}\b/g) || []);
  if (capsWords.length >= 3) redFlags.push(`Excessive ALL-CAPS: ${capsWords.slice(0,3).join(', ')}`);
  if (/\bsources say\b|\bsome experts\b|\bmany believe\b/i.test(text))
    redFlags.push('Vague unattributed sourcing');
  const words = text.split(/\s+/).filter(Boolean);
  return {
    redFlags, credSignals,
    textStats: {
      wordCount:        words.length,
      avgWordLength:    +(words.reduce((s,w) => s+w.length, 0) / Math.max(words.length,1)).toFixed(1),
      exclamationMarks: exclCount,
      questionMarks:    (text.match(/\?/g) || []).length,
      capsWords:        capsWords.length,
    },
  };
}

function computeCredibilityScore(result, lingua) {
  let score = result.verdict === 'REAL' ? result.confidence
            : result.verdict === 'FAKE' ? (100 - result.confidence) : 50;
  score -= Math.min(lingua.redFlags.length  * 8, 40);
  score += Math.min(lingua.credSignals.length * 5, 20);
  return Math.max(0, Math.min(100, Math.round(score)));
}

// ════════════════════════════════════════════════════════════════════════════
// URL FETCHER
// ════════════════════════════════════════════════════════════════════════════

async function fetchArticleFromUrl(url) {
  try {
    const { data } = await axios.get(url, {
      timeout: 8000,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TruthLens/2.0)' },
    });
    return data
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ').trim().slice(0, 4000);
  } catch { return null; }
}

// ════════════════════════════════════════════════════════════════════════════
// ROUTES
// ════════════════════════════════════════════════════════════════════════════

router.get('/', (req, res) => {
  res.render('detect/index', { error: null, history: req.session.history || [] ,layout: false});
});

router.post('/', async (req, res) => {
  let { newsInput, inputType } = req.body;
  if (Array.isArray(newsInput)) newsInput = newsInput.join(' ').trim();

  if (!newsInput || newsInput.trim().length < 20) {
    return res.render('detect/index', {
      layout: false,
      error: 'Please provide at least 20 characters.',
      history: req.session.history || [],
    });
  }

  try {
    let newsText = newsInput.trim();
    let sourceUrl = null;

    if (inputType === 'url') {
      sourceUrl = newsText;
      const fetched = await fetchArticleFromUrl(newsText);
      if (!fetched || fetched.length < 50) {
        return res.render('detect/index', {
          error: 'Could not extract content from that URL. Try pasting the text directly.',
          history: req.session.history || [],
        });
      }
      newsText = fetched;
    }

    const cacheKey = `analysis_${Buffer.from(newsText.slice(0, 200)).toString('base64')}`;
let result     = cache.get(cacheKey);

if (!result) {
  result = await analyzeWithAI(newsText);
  if (result.source !== 'local_ml') {
    cache.set(cacheKey, result);
  }
}
    const lingua = linguisticAnalysis(newsText);
    result.red_flags         = [...new Set([...(result.red_flags || []), ...lingua.redFlags])].slice(0, 8);
    result.supporting_points = [...new Set([...(result.supporting_points || []), ...lingua.credSignals])].slice(0, 6);
    result.textStats         = lingua.textStats;
    result.credibilityScore  = computeCredibilityScore(result, lingua);

    const query    = result.search_query || result.headline_summary || newsText.slice(0, 60);
    const articles = await fetchAllArticles(query);

    if (!req.session.history) req.session.history = [];
    req.session.history.unshift({
      id: Date.now(), snippet: newsInput.slice(0, 80) + '…',
      verdict: result.verdict, confidence: result.confidence,
      timestamp: new Date().toLocaleString(),
    });
    if (req.session.history.length > 10) req.session.history.pop();

    res.render('detect/result', { result, articles, originalInput: newsInput, sourceUrl, history: req.session.history ,layout: false});

  } catch (err) {
    console.error('Detection error:', err);
    res.render('detect/index', { error: 'Analysis failed. Please try again.', history: req.session.history || [] ,layout: false});
  }
});

router.post('/feedback', async (req, res) => {
  const { text, correct_label } = req.body;
  if (!text || !['REAL', 'FAKE'].includes(correct_label))
    return res.json({ success: false, error: 'Invalid input' });
  try {
    const { spawn }         = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const { dirname, join } = await import('node:path');
    const __dir  = dirname(fileURLToPath(import.meta.url));
    const script = join(__dir, '..', 'model', 'hashing_train.py');
    const label  = correct_label === 'REAL' ? '1' : '0';
    const python = process.platform === 'win32' ? 'python' : 'python3';
    const proc   = spawn(python, [script, text, label]);
    let out = '', err = '';
    proc.stdout.on('data', d => { out += d; });
    proc.stderr.on('data', d => { err += d; });
    proc.on('close', code => {
      cache.del(`analysis_${Buffer.from(text.slice(0, 200)).toString('base64')}`);
      code === 0
        ? res.json({ success: true, message: `Model learned: "${correct_label}"` })
        : res.json({ success: false, error: err.trim() });
    });
  } catch (e) {
    res.json({ success: false, error: e.message });}
});

router.post('/clear-history', (req, res) => {
  req.session.history = [];
  res.redirect('/detect');
});

router.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    gemini:      !!process.env.GEMINI_API_KEY,
    groq:        !!GROQ_KEY,
    cohere:      !!COHERE_KEY,
    huggingface: !!HF_KEY,
    newsApi:     !!NEWS_API_KEY,
    gnews:       !!GNEWS_KEY,
    newsdata:    !!NEWSDATA_KEY,
    localML:     true,
  });
});

export default router;
