// routes/editor.js
import dotenv from 'dotenv';
import express from 'express';
import pool from '../config/db.js';

dotenv.config();

const router = express.Router();

// ── Helper ────────────────────────────────────────────────────────────────────
function getUser(req) { return req.user || req.session?.user; }

function makeSlug(title) {
  return title.toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 200) + '-' + Date.now();
}

async function getEditorStats(editorId) {
  const [total, published, pending, draft, rejected, views, comments] = await Promise.all([
    pool.query(`SELECT COUNT(*) FROM articles WHERE author_id=$1`, [editorId]),
    pool.query(`SELECT COUNT(*) FROM articles WHERE author_id=$1 AND status='published'`, [editorId]),
    pool.query(`SELECT COUNT(*) FROM articles WHERE author_id=$1 AND status='pending'`, [editorId]),
    pool.query(`SELECT COUNT(*) FROM articles WHERE author_id=$1 AND status='draft'`, [editorId]),
    pool.query(`SELECT COUNT(*) FROM articles WHERE author_id=$1 AND status='rejected'`, [editorId]),
    pool.query(`SELECT COALESCE(SUM(views),0) AS total_views FROM articles WHERE author_id=$1`, [editorId]),
    pool.query(`
      SELECT COUNT(*) FROM comments c
      JOIN articles a ON c.article_id = a.id
      WHERE a.author_id = $1
    `, [editorId]),
  ]);
  return {
    total:         parseInt(total.rows[0].count),
    published:     parseInt(published.rows[0].count),
    pending:       parseInt(pending.rows[0].count),
    draft:         parseInt(draft.rows[0].count),
    rejected:      parseInt(rejected.rows[0].count),
    totalViews:    parseInt(views.rows[0].total_views),
    totalComments: parseInt(comments.rows[0].count),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
//  DASHBOARD  →  GET /editor/dashboard
// ═════════════════════════════════════════════════════════════════════════════
router.get('/dashboard', async (req, res) => {
  try {
    const editor = getUser(req);
    const stats  = await getEditorStats(editor.id);

    const [articles, recentComments, deleteRequests] = await Promise.all([
      pool.query(`
        SELECT a.*, c.name AS category_name, c.slug AS category_slug,
          (SELECT COUNT(*) FROM comments cm WHERE cm.article_id = a.id) AS comment_count
        FROM articles a
        LEFT JOIN categories c ON a.category_id = c.id
        WHERE a.author_id = $1
        ORDER BY a.created_at DESC LIMIT 20
      `, [editor.id]),
      pool.query(`
        SELECT cm.*, u.first_name AS user_first, u.last_name AS user_last,
               u.role AS user_role, a.title AS article_title, a.id AS article_id
        FROM comments cm
        JOIN users u ON cm.user_id = u.id
        JOIN articles a ON cm.article_id = a.id
        WHERE a.author_id = $1
        ORDER BY cm.created_at DESC LIMIT 8
      `, [editor.id]),
      pool.query(`
        SELECT dr.*, a.title
        FROM delete_requests dr
        JOIN articles a ON dr.article_id = a.id
        WHERE dr.requested_by = $1
        ORDER BY dr.created_at DESC LIMIT 5
      `, [editor.id]),
    ]);

    const pendingDeleteCount = deleteRequests.rows.filter(r => r.status === 'pending').length;

    res.render('editor/dashboard', {
      
      editor,
      stats,
      articles:         articles.rows,
      recentComments:   recentComments.rows,
      deleteRequests:   deleteRequests.rows,
      commentCount:     stats.totalComments,
      pendingDeleteCount,
      flashSuccess:     req.flash('success')[0] || null,
      flashError:       req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('Editor dashboard error:', err);
    res.redirect('/major/main');
  }
});

// ═════════════════════════════════════════════════════════════════════════════
//  ARTICLES LIST  →  GET /editor/articles
// ═════════════════════════════════════════════════════════════════════════════
router.get('/articles', async (req, res) => {
  try {
    const editor = getUser(req);
    const { status, page = 1 } = req.query;
    const limit  = 20;
    const offset = (page - 1) * limit;

    const statusFilter = status
      ? `AND a.status = '${['draft','pending','published','rejected','archived'].includes(status) ? status : 'draft'}'`
      : '';

    const [articles, total, categories] = await Promise.all([
      pool.query(`
        SELECT a.*, c.name AS category_name,
          (SELECT COUNT(*) FROM comments cm WHERE cm.article_id = a.id) AS comment_count
        FROM articles a
        LEFT JOIN categories c ON a.category_id = c.id
        WHERE a.author_id = $1 ${statusFilter}
        ORDER BY a.created_at DESC
        LIMIT $2 OFFSET $3
      `, [editor.id, limit, offset]),
      pool.query(`SELECT COUNT(*) FROM articles WHERE author_id=$1 ${statusFilter}`, [editor.id]),
      pool.query(`SELECT * FROM categories ORDER BY sort_order`),
    ]);

    const stats = await getEditorStats(editor.id);

    res.render('editor/articles', {
      
      editor,
      articles:          articles.rows,
      categories:        categories.rows,
      stats,
      totalPages:        Math.ceil(parseInt(total.rows[0].count) / limit),
      currentPage:       parseInt(page),
      totalCount:        parseInt(total.rows[0].count),
      activeStatus:      status || '',
      commentCount:      stats.totalComments,
      pendingDeleteCount: 0,
      flashSuccess:      req.flash('success')[0] || null,
      flashError:        req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('Editor articles error:', err);
    res.redirect('/editor/dashboard');
  }
});

// ═════════════════════════════════════════════════════════════════════════════
//  NEW ARTICLE FORM  →  GET /editor/articles/new
// ═════════════════════════════════════════════════════════════════════════════
router.get('/articles/new', async (req, res) => {
  try {
    const editor     = getUser(req);
    const categories = await pool.query(`SELECT * FROM categories ORDER BY sort_order`);

    res.render('editor/editor-article-form', {
      
      editor,
      article:    null,
      categories: categories.rows,
      action:     '/editor/articles/create',
      flashError: req.flash('error')[0] || null,
    });
  } catch (err) {
    console.error('New article form error:', err);
    res.redirect('/editor/dashboard');
  }
});

// ═════════════════════════════════════════════════════════════════════════════
//  CREATE ARTICLE  →  POST /editor/articles/create
// ═════════════════════════════════════════════════════════════════════════════
router.post('/articles/create', async (req, res) => {
  try {
    const editor = getUser(req);
    const {
      title, summary, content, category_id,
      cover_image_url, video_id, source_name, source_url,
      is_breaking, status
    } = req.body;

    if (!title || !content) {
      req.flash('error', 'Title and content are required.');
      return res.redirect('/editor/articles/new');
    }

    const slug        = makeSlug(title);
    const finalStatus = status === 'draft' ? 'draft' : 'pending';

    // Clean YouTube video ID
    let cleanVideoId = video_id ? video_id.trim() : null;
    if (cleanVideoId) {
      const match = cleanVideoId.match(/(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
      if (match) cleanVideoId = match[1];
      if (!cleanVideoId || cleanVideoId.length !== 11) cleanVideoId = null;
    }

    await pool.query(`
      INSERT INTO articles
        (author_id, category_id, title, slug, summary, content,
         cover_image_url, video_id, source_name, source_url,
         is_breaking, is_external, status, created_at, updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,FALSE,$12,NOW(),NOW())
    `, [
      editor.id,
      category_id || null,
      title,
      slug,
      summary         || null,
      content,
      cover_image_url || null,
      cleanVideoId,
      source_name     || null,
      source_url      || null,
      is_breaking === 'on',
      finalStatus,
    ]);

    req.flash('success',
      finalStatus === 'draft'
        ? 'Draft saved successfully!'
        : 'Article submitted for admin review!'
    );
    res.redirect('/editor/articles');
  } catch (err) {
    console.error('Create article error:', err);
    req.flash('error', 'Failed to create article: ' + err.message);
    res.redirect('/editor/articles/new');
  }
});

// ═════════════════════════════════════════════════════════════════════════════
//  EDIT ARTICLE FORM  →  GET /editor/articles/:id/edit
//  NOTE: must be before GET /articles/:id to avoid :id catching 'new'
// ═════════════════════════════════════════════════════════════════════════════
router.get('/articles/:id/edit', async (req, res) => {
  try {
    const editor = getUser(req);

    const [article, categories] = await Promise.all([
      pool.query(`SELECT * FROM articles WHERE id=$1 AND author_id=$2`, [req.params.id, editor.id]),
      pool.query(`SELECT * FROM categories ORDER BY sort_order`),
    ]);

    if (article.rows.length === 0) {
      req.flash('error', 'Article not found or not yours.');
      return res.redirect('/editor/articles');
    }

    const a = article.rows[0];
    if (!['draft', 'rejected'].includes(a.status)) {
      req.flash('error', 'You can only edit draft or rejected articles.');
      return res.redirect('/editor/articles');
    }

    res.render('editor/article-form', {
      
      editor,
      article:    a,
      categories: categories.rows,
      action:     `/editor/articles/${req.params.id}/update`,
      flashError: req.flash('error')[0] || null,
    });
  } catch (err) {
    console.error('Edit article form error:', err);
    res.redirect('/editor/articles');
  }
});

// ═════════════════════════════════════════════════════════════════════════════
//  UPDATE ARTICLE  →  POST /editor/articles/:id/update
// ═════════════════════════════════════════════════════════════════════════════
router.post('/articles/:id/update', async (req, res) => {
  try {
    const editor = getUser(req);
    const {
      title, summary, content, category_id,
      cover_image_url, video_id, source_name, source_url,
      is_breaking, status
    } = req.body;

    const existing = await pool.query(
      `SELECT id, status FROM articles WHERE id=$1 AND author_id=$2`,
      [req.params.id, editor.id]
    );
    if (existing.rows.length === 0) {
      req.flash('error', 'Article not found or not yours.');
      return res.redirect('/editor/articles');
    }

    let cleanVideoId = video_id ? video_id.trim() : null;
    if (cleanVideoId) {
      const match = cleanVideoId.match(/(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
      if (match) cleanVideoId = match[1];
      if (!cleanVideoId || cleanVideoId.length !== 11) cleanVideoId = null;
    }

    const finalStatus = status === 'draft' ? 'draft' : 'pending';

    await pool.query(`
      UPDATE articles SET
        title=$1, summary=$2, content=$3, category_id=$4,
        cover_image_url=$5, video_id=$6, source_name=$7, source_url=$8,
        is_breaking=$9, status=$10, updated_at=NOW()
      WHERE id=$11 AND author_id=$12
    `, [
      title, summary || null, content, category_id || null,
      cover_image_url || null, cleanVideoId,
      source_name || null, source_url || null,
      is_breaking === 'on', finalStatus,
      req.params.id, editor.id,
    ]);

    req.flash('success',
      finalStatus === 'draft' ? 'Draft saved!' : 'Article resubmitted for review!'
    );
    res.redirect(`/editor/articles/${req.params.id}`);
  } catch (err) {
    console.error('Update article error:', err);
    req.flash('error', 'Failed to update article.');
    res.redirect(`/editor/articles/${req.params.id}/edit`);
  }
});

// ═════════════════════════════════════════════════════════════════════════════
//  REQUEST DELETE  →  POST /editor/articles/:id/request-delete
// ═════════════════════════════════════════════════════════════════════════════
router.post('/articles/:id/request-delete', async (req, res) => {
  try {
    const editor  = getUser(req);
    const { reason } = req.body;

    const article = await pool.query(
      `SELECT id, title FROM articles WHERE id=$1 AND author_id=$2`,
      [req.params.id, editor.id]
    );
    if (article.rows.length === 0) {
      req.flash('error', 'Article not found or not yours.');
      return res.redirect('/editor/articles');
    }

    const existing = await pool.query(
      `SELECT id FROM delete_requests WHERE article_id=$1 AND status='pending'`,
      [req.params.id]
    );
    if (existing.rows.length > 0) {
      req.flash('error', 'A delete request for this article is already pending.');
      return res.redirect('/editor/articles');
    }

    await pool.query(`
      INSERT INTO delete_requests (article_id, requested_by, reason, status, created_at)
      VALUES ($1, $2, $3, 'pending', NOW())
    `, [req.params.id, editor.id, reason || null]);

    req.flash('success', 'Delete request sent to admin!');
    res.redirect('/editor/articles');
  } catch (err) {
    console.error('Delete request error:', err);
    req.flash('error', 'Failed to send delete request.');
    res.redirect('/editor/articles');
  }
});

// ═════════════════════════════════════════════════════════════════════════════
//  SINGLE ARTICLE VIEW  →  GET /editor/articles/:id
//  NOTE: keep after /articles/new and /articles/:id/edit
// ═════════════════════════════════════════════════════════════════════════════
router.get('/articles/:id', async (req, res) => {
  try {
    const editor = getUser(req);

    const [article, comments] = await Promise.all([
      pool.query(`
        SELECT a.*, c.name AS category_name
        FROM articles a
        LEFT JOIN categories c ON a.category_id = c.id
        WHERE a.id = $1 AND a.author_id = $2
      `, [req.params.id, editor.id]),
      pool.query(`
        SELECT cm.*, u.first_name AS user_first, u.last_name AS user_last,
               u.role AS user_role
        FROM comments cm
        JOIN users u ON cm.user_id = u.id
        WHERE cm.article_id = $1
        ORDER BY cm.created_at ASC
      `, [req.params.id]),
    ]);

    if (article.rows.length === 0) {
      req.flash('error', 'Article not found or not yours.');
      return res.redirect('/editor/articles');
    }

    const stats = await getEditorStats(editor.id);

    res.render('editor/article-detail', {
      
      editor,
      article:           article.rows[0],
      comments:          comments.rows,
      stats,
      commentCount:      stats.totalComments,
      pendingDeleteCount: 0,
      flashSuccess:      req.flash('success')[0] || null,
      flashError:        req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('Editor article detail error:', err);
    res.redirect('/editor/articles');
  }
});

// ═════════════════════════════════════════════════════════════════════════════
//  COMMENTS  →  GET /editor/comments
// ═════════════════════════════════════════════════════════════════════════════
router.get('/comments', async (req, res) => {
  try {
    const editor = getUser(req);
    const { flagged, page = 1 } = req.query;
    const limit  = 30;
    const offset = (page - 1) * limit;

    const flagFilter = flagged === 'true' ? 'AND cm.is_flagged = TRUE' : '';

    const [comments, total] = await Promise.all([
      pool.query(`
        SELECT cm.*, u.first_name AS user_first, u.last_name AS user_last,
               u.role AS user_role, a.title AS article_title, a.id AS article_id
        FROM comments cm
        JOIN users u ON cm.user_id = u.id
        JOIN articles a ON cm.article_id = a.id
        WHERE a.author_id = $1 ${flagFilter}
        ORDER BY cm.created_at DESC
        LIMIT $2 OFFSET $3
      `, [editor.id, limit, offset]),
      pool.query(`
        SELECT COUNT(*) FROM comments cm
        JOIN articles a ON cm.article_id = a.id
        WHERE a.author_id = $1 ${flagFilter}
      `, [editor.id]),
    ]);

    // Group by article
    const commentsByArticle = {};
    comments.rows.forEach(c => {
      if (!commentsByArticle[c.article_id]) {
        commentsByArticle[c.article_id] = { articleTitle: c.article_title, comments: [] };
      }
      commentsByArticle[c.article_id].comments.push(c);
    });

    const stats = await getEditorStats(editor.id);

    res.render('editor/comments', {
      
      editor,
      commentsByArticle,
      totalCount:        parseInt(total.rows[0].count),
      totalPages:        Math.ceil(parseInt(total.rows[0].count) / limit),
      currentPage:       parseInt(page),
      showFlagged:       flagged === 'true',
      stats,
      commentCount:      stats.totalComments,
      pendingDeleteCount: 0,
      flashSuccess:      req.flash('success')[0] || null,
      flashError:        req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('Editor comments error:', err);
    res.redirect('/editor/dashboard');
  }
});

// ═════════════════════════════════════════════════════════════════════════════
//  DELETE REQUESTS LIST  →  GET /editor/delete-requests
// ═════════════════════════════════════════════════════════════════════════════
router.get('/delete-requests', async (req, res) => {
  try {
    const editor = getUser(req);

    const requests = await pool.query(`
      SELECT dr.*, a.title, a.status AS article_status
      FROM delete_requests dr
      JOIN articles a ON dr.article_id = a.id
      WHERE dr.requested_by = $1
      ORDER BY dr.created_at DESC
    `, [editor.id]);

    const stats              = await getEditorStats(editor.id);
    const pendingDeleteCount = requests.rows.filter(r => r.status === 'pending').length;

    res.render('editor/delete-requests', {
      
      editor,
      requests:          requests.rows,
      stats,
      commentCount:      stats.totalComments,
      pendingDeleteCount,
      flashSuccess:      req.flash('success')[0] || null,
      flashError:        req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('Editor delete requests error:', err);
    res.redirect('/editor/dashboard');
  }
});

export default router;