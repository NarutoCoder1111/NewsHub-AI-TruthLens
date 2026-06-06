/**
 * NewsHub — News Routes  (routes/news.js)
 * =========================================
 * Mounted at: /major
 *
 * Routes:
 *   GET  /major/main                    → homepage
 *   GET  /major/category/:slug          → category page
 *   GET  /major/article                 → single article (DB)
 *   POST /major/article/:id/comment     → post comment
 *
 * Free APIs:
 *   GNews, NewsData.io, MediaStack, Wikipedia, RSS feeds
 */

import express       from 'express';
import axios         from 'axios';
import NodeCache     from 'node-cache';
import { XMLParser } from 'fast-xml-parser';
import pg            from 'pg';
import dotenv        from 'dotenv';
import { isAuth }    from '../middleware/isAuth.js';

dotenv.config();

const router    = express.Router();
const cache     = new NodeCache({ stdTTL: 900 });
const xmlParser = new XMLParser({ ignoreAttributes: false });

// ── DB pool ───────────────────────────────────────────────────────────────
import pool from '../config/db.js';

// ── API Keys ──────────────────────────────────────────────────────────────
const GNEWS_KEY      = process.env.GNEWS_API_KEY;
const NEWSDATA_KEY   = process.env.NEWSDATA_KEY;
const MEDIASTACK_KEY = process.env.MEDIASTACK_KEY;

// ── Category config ───────────────────────────────────────────────────────
export const CATEGORIES = {
  national:      { label: 'National',      icon: '🇮🇳', gnews: 'india',          newsdata: 'top',           rssKeyword: 'india' },
  global:        { label: 'Global',        icon: '🌍', gnews: 'world',           newsdata: 'world',         rssKeyword: 'world' },
  technology:    { label: 'Technology',    icon: '💻', gnews: 'technology',      newsdata: 'technology',    rssKeyword: 'tech' },
  education:     { label: 'Education',     icon: '🎓', gnews: 'education',       newsdata: 'education',     rssKeyword: 'education' },
  sports:        { label: 'Sports',        icon: '⚽', gnews: 'sports',          newsdata: 'sports',        rssKeyword: 'sport' },
  business:      { label: 'Business',      icon: '💼', gnews: 'business',        newsdata: 'business',      rssKeyword: 'business' },
  entertainment: { label: 'Entertainment', icon: '🎬', gnews: 'entertainment',   newsdata: 'entertainment', rssKeyword: 'entertainment' },
  health:        { label: 'Health',        icon: '🏥', gnews: 'health',          newsdata: 'health',        rssKeyword: 'health' },
  science:       { label: 'Science',       icon: '🔬', gnews: 'science',         newsdata: 'science',       rssKeyword: 'science' },
  politics:      { label: 'Politics',      icon: '🏛️', gnews: 'politics',        newsdata: 'politics',      rssKeyword: 'politics' },
};

// ── RSS Feeds ─────────────────────────────────────────────────────────────
const RSS_FEEDS = [
  { name: 'BBC News',       url: 'http://feeds.bbci.co.uk/news/rss.xml',              category: 'global' },
  { name: 'Reuters',        url: 'https://feeds.reuters.com/reuters/topNews',           category: 'global' },
  { name: 'Al Jazeera',     url: 'https://www.aljazeera.com/xml/rss/all.xml',          category: 'global' },
  { name: 'NPR',            url: 'https://feeds.npr.org/1001/rss.xml',                 category: 'global' },
  { name: 'NDTV',           url: 'https://feeds.feedburner.com/ndtvnews-top-stories',  category: 'national' },
  { name: 'Times of India', url: 'https://timesofindia.indiatimes.com/rssfeedstopstories.cms', category: 'national' },
  { name: 'The Hindu',      url: 'https://www.thehindu.com/feeder/default.rss',        category: 'national' },
  { name: 'BBC Tech',       url: 'http://feeds.bbci.co.uk/news/technology/rss.xml',   category: 'technology' },
  { name: 'BBC Sport',      url: 'http://feeds.bbci.co.uk/sport/rss.xml',             category: 'sports' },
  { name: 'BBC Business',   url: 'http://feeds.bbci.co.uk/news/business/rss.xml',     category: 'business' },
  { name: 'BBC Health',     url: 'http://feeds.bbci.co.uk/news/health/rss.xml',       category: 'health' },
  { name: 'BBC Science',    url: 'http://feeds.bbci.co.uk/news/science_and_environment/rss.xml', category: 'science' },
];

// ════════════════════════════════════════════════════════════════════════════
// API FETCHERS
// ════════════════════════════════════════════════════════════════════════════

async function safeGet(url, params = {}, timeout = 8000) {
  try {
    const res = await axios.get(url, {
      params,
      timeout,
      headers: { 'User-Agent': 'NewsHub/2.0' },
    });
    return res.data;
  } catch { return null; }
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  try {
    return new Date(dateStr).toLocaleDateString('en-IN', {
      day: 'numeric', month: 'short', year: 'numeric',
    });
  } catch { return dateStr; }
}

async function fetchGNews(category = 'global', max = 10) {
  if (!GNEWS_KEY) return [];
  const cat   = CATEGORIES[category];
  const topic = (cat?.gnews || category).toLowerCase();
  const data  = await safeGet('https://gnews.io/api/v4/top-headlines', {
    topic, lang: 'en', max, token: GNEWS_KEY,
  });
  return (data?.articles || []).map(a => ({
    title:       a.title       || '',
    description: a.description || '',
    url:         a.url         || '',
    image:       a.image       || null,
    source:      a.source?.name || 'GNews',
    publishedAt: formatDate(a.publishedAt),
    category,
    apiSource:   'gnews',
  }));
}

async function fetchNewsData(category = 'top', max = 10) {
  if (!NEWSDATA_KEY) return [];
  const cat  = CATEGORIES[category];
  const data = await safeGet('https://newsdata.io/api/1/news', {
    apikey: NEWSDATA_KEY,
    category: cat?.newsdata || category,
    language: 'en',
  });
  return (data?.results || []).slice(0, max).map(a => ({
    title:       a.title       || '',
    description: a.description || '',
    url:         a.link        || '',
    image:       a.image_url   || null,
    source:      a.source_id   || 'NewsData',
    publishedAt: formatDate(a.pubDate),
    category,
    apiSource:   'newsdata',
  }));
}

async function fetchMediaStack(category = 'general', max = 10) {
  if (!MEDIASTACK_KEY) return [];
  const data = await safeGet('http://api.mediastack.com/v1/news', {
    access_key: MEDIASTACK_KEY,
    categories: category,
    languages:  'en',
    limit:      max,
  });
  return (data?.data || []).slice(0, max).map(a => ({
    title:       a.title       || '',
    description: a.description || '',
    url:         a.url         || '',
    image:       a.image       || null,
    source:      a.source      || 'MediaStack',
    publishedAt: formatDate(a.published_at),
    category,
    apiSource:   'mediastack',
  }));
}

async function fetchRSS(category = 'global') {
  const feeds    = RSS_FEEDS.filter(f => f.category === category);
  const articles = [];

  await Promise.allSettled(feeds.map(async feed => {
    try {
      const res    = await axios.get(feed.url, {
        timeout: 6000,
        headers: { 'User-Agent': 'NewsHub/2.0' },
        responseType: 'text',
      });
      const parsed = xmlParser.parse(res.data);
      const items  = parsed?.rss?.channel?.item || parsed?.feed?.entry || [];
      const arr    = Array.isArray(items) ? items : [items];

      arr.slice(0, 5).forEach(item => {
        const title = String(item.title?.['#text'] || item.title || '').trim();
        const url   = String(
          item.link?.['@_href'] || item.link ||
          item.guid?.['#text'] || item.guid || ''
        ).trim();
        const desc  = String(item.description || item.summary || '')
          .replace(/<[^>]+>/g, '').trim().slice(0, 200);
        const image = item['media:thumbnail']?.['@_url']
                   || item['media:content']?.['@_url']
                   || null;
        const date  = item.pubDate || item.published || '';

        if (title && url) {
          articles.push({
            title, description: desc, url, image,
            source:      feed.name,
            publishedAt: formatDate(date),
            category,
            apiSource:   'rss',
          });
        }
      });
    } catch { /* skip */ }
  }));

  return articles;
}

async function fetchNews(category = 'global') {
  const cacheKey = `news_${category}`;
  const cached   = cache.get(cacheKey);
  if (cached) return cached;

  const [gnews, newsdata, mediastack, rss] = await Promise.allSettled([
    fetchGNews(category, 8),
    fetchNewsData(category, 8),
    fetchMediaStack(category, 6),
    fetchRSS(category),
  ]);

  const get = r => r.status === 'fulfilled' ? r.value : [];
  const all = [...get(gnews), ...get(newsdata), ...get(mediastack), ...get(rss)];

  const seen   = new Set();
  const unique = all.filter(a => {
    const key = a.title.toLowerCase().slice(0, 60);
    if (seen.has(key) || !a.title || !a.url) return false;
    seen.add(key);
    return true;
  });

  unique.sort((a, b) => (b.image ? 1 : 0) - (a.image ? 1 : 0));
  if (unique.length > 0) cache.set(cacheKey, unique);
  return unique;
}

async function fetchTrending() {
  const cacheKey = 'news_trending';
  const cached   = cache.get(cacheKey);
  if (cached) return cached;

  const cats    = ['global', 'national', 'technology', 'sports', 'business'];
  const results = await Promise.allSettled(cats.map(c => fetchNews(c)));
  const all     = results
    .filter(r => r.status === 'fulfilled')
    .flatMap(r => r.value.slice(0, 5));

  const seen   = new Set();
  const unique = all.filter(a => {
    const key = a.title.toLowerCase().slice(0, 60);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).slice(0, 25);

  cache.set(cacheKey, unique);
  return unique;
}

// ════════════════════════════════════════════════════════════════════════════
// ROUTES
// ════════════════════════════════════════════════════════════════════════════

// ── Homepage ──────────────────────────────────────────────────────────────
router.get('/main', isAuth, async (req, res) => {
  try {
    const [apiNews, editorResult] = await Promise.all([
      fetchTrending(),
      pool.query(`
        SELECT a.id, a.title, a.summary, a.cover_image_url, a.video_id,
               a.published_at, a.slug,
               u.first_name AS author_first, u.last_name AS author_last,
               c.name AS category_name, c.slug AS category_slug
        FROM articles a
        JOIN users u ON a.author_id = u.id
        LEFT JOIN categories c ON a.category_id = c.id
        WHERE a.status = 'published'
        ORDER BY a.is_featured DESC, a.published_at DESC
        LIMIT 6
      `),
    ]);

    res.render('major/main', {
      pageTitle:      'Latest News',
      activeCategory: 'global',
      apiNews,
      editorNews:     editorResult.rows,
      categories:     CATEGORIES,
    });
  } catch (err) {
    console.error('Main page error:', err);
    res.render('major/main', {
      pageTitle: 'Latest News', activeCategory: 'global',
      apiNews: [], editorNews: [], categories: CATEGORIES,
    });
  }
});

// ── Category page ─────────────────────────────────────────────────────────
router.get('/category/:slug', isAuth, async (req, res) => {
  const { slug } = req.params;
  if (!CATEGORIES[slug]) return res.redirect('/major/main');

  try {
    const [apiNews, editorResult] = await Promise.all([
      fetchNews(slug),
      pool.query(`
        SELECT a.id, a.title, a.summary, a.cover_image_url, a.video_id,
               a.published_at,
               u.first_name AS author_first, u.last_name AS author_last,
               c.name AS category_name, c.slug AS category_slug
        FROM articles a
        JOIN users u ON a.author_id = u.id
        JOIN categories c ON a.category_id = c.id
        WHERE a.status = 'published' AND c.slug = $1
        ORDER BY a.published_at DESC
        LIMIT 4
      `, [slug]),
    ]);

    res.render('major/category', {
      pageTitle:    CATEGORIES[slug].label + ' News',
      activeCategory: slug,
      category:     CATEGORIES[slug],
      categorySlug: slug,
      apiNews,
      editorNews:   editorResult.rows,
      categories:   CATEGORIES,
    });
  } catch (err) {
    console.error('Category page error:', err);
    res.redirect('/major/main');
  }
});

// ── Single article page ───────────────────────────────────────────────────
router.get('/article', isAuth, async (req, res) => {
  const { id } = req.query;
  if (!id) return res.redirect('/major/main');

  try {
    // Increment view count
    await pool.query('UPDATE articles SET views = views + 1 WHERE id = $1', [id]);

    const [articleResult, commentsResult] = await Promise.all([
      pool.query(`
        SELECT a.*, 
               u.first_name AS author_first, u.last_name AS author_last,
               u.editor_handle AS author_handle, u.avatar_url AS author_avatar,
               c.name AS category_name, c.slug AS category_slug
        FROM articles a
        JOIN users u ON a.author_id = u.id
        LEFT JOIN categories c ON a.category_id = c.id
        WHERE a.id = $1 AND a.status = 'published'
      `, [id]),
      pool.query(`
        SELECT c.*, 
               u.first_name AS user_first, u.last_name AS user_last,
               u.role AS user_role, u.avatar_url AS user_avatar
        FROM comments c
        JOIN users u ON c.user_id = u.id
        WHERE c.article_id = $1 AND c.is_approved = TRUE
        ORDER BY c.created_at ASC
      `, [id]),
    ]);

    if (articleResult.rows.length === 0) return res.redirect('/major/main');

    res.render('major/article', {
      pageTitle:  articleResult.rows[0].title,
      article:    articleResult.rows[0],
      comments:   commentsResult.rows,
      categories: CATEGORIES,
    });
  } catch (err) {
    console.error('Article page error:', err);
    res.redirect('/major/main');
  }
});

// ── Post comment ──────────────────────────────────────────────────────────
router.post('/article/:id/comment', isAuth, async (req, res) => {
  const { id }     = req.params;
  const { content } = req.body;
  const userId     = req.user?.id;

  if (!content || content.trim().length < 2) {
    return res.redirect(`/major/article?id=${id}`);
  }
  if (content.length > 1000) {
    return res.redirect(`/major/article?id=${id}`);
  }

  try {
    await pool.query(
      'INSERT INTO comments (article_id, user_id, content) VALUES ($1, $2, $3)',
      [id, userId, content.trim()]
    );
    res.redirect(`/major/article?id=${id}#comments`);
  } catch (err) {
    console.error('Comment error:', err);
    res.redirect(`/major/article?id=${id}`);
  }
});

// ── API: news by category (AJAX) ──────────────────────────────────────────
router.get('/api/news/:category', isAuth, async (req, res) => {
  const { category } = req.params;
  if (!CATEGORIES[category]) return res.json({ error: 'Invalid category' });
  try {
    const news = await fetchNews(category);
    res.json({ news, category: CATEGORIES[category] });
  } catch {
    res.json({ news: [], error: 'Fetch failed' });
  }
});

export default router;
