
import dotenv from 'dotenv';
import express from 'express';
import { isAuth, isAdmin } from '../middleware/isAuth.js';
import pool from '../config/db.js';

const router = express.Router();
dotenv.config();

// ── Stats helper ──────────────────────────────────────────────────────────────
async function getDashboardStats() {
  const [
    totalUsers, totalEditors, totalReaders,
    totalArticles, publishedArticles, pendingArticles,
    totalComments, flaggedComments, deleteRequests,
  ] = await Promise.all([
    pool.query(`SELECT COUNT(*) FROM users WHERE is_active = TRUE`),
    pool.query(`SELECT COUNT(*) FROM users WHERE role = 'editor' AND is_active = TRUE`),
    pool.query(`SELECT COUNT(*) FROM users WHERE role = 'reader' AND is_active = TRUE`),
    pool.query(`SELECT COUNT(*) FROM articles`),
    pool.query(`SELECT COUNT(*) FROM articles WHERE status = 'published'`),
    pool.query(`SELECT COUNT(*) FROM articles WHERE status = 'pending'`),
    pool.query(`SELECT COUNT(*) FROM comments`),
    pool.query(`SELECT COUNT(*) FROM comments WHERE is_flagged = TRUE`),
    pool.query(`SELECT COUNT(*) FROM delete_requests WHERE status = 'pending'`),
  ]);

  return {
    totalUsers:        parseInt(totalUsers.rows[0].count),
    totalEditors:      parseInt(totalEditors.rows[0].count),
    totalReaders:      parseInt(totalReaders.rows[0].count),
    totalArticles:     parseInt(totalArticles.rows[0].count),
    publishedArticles: parseInt(publishedArticles.rows[0].count),
    pendingArticles:   parseInt(pendingArticles.rows[0].count),
    totalComments:     parseInt(totalComments.rows[0].count),
    flaggedComments:   parseInt(flaggedComments.rows[0].count),
    deleteRequests:    parseInt(deleteRequests.rows[0].count),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
//  DASHBOARD — GET /admin/dashboard
// ═════════════════════════════════════════════════════════════════════════════
router.get('/dashboard', async (req, res) => {
  try {
    const stats = await getDashboardStats();

    const [
      recentArticles, pendingArticles, publishedArticles,
      deleteRequests, editors, recentComments, recentUsers,
    ] = await Promise.all([
      pool.query(`
        SELECT a.*, u.first_name AS author_first, u.last_name AS author_last,
               c.name AS category_name
        FROM articles a
        JOIN users u ON a.author_id = u.id
        LEFT JOIN categories c ON a.category_id = c.id
        ORDER BY a.created_at DESC LIMIT 10
      `),
      pool.query(`
        SELECT a.*, u.first_name AS author_first, u.last_name AS author_last
        FROM articles a
        JOIN users u ON a.author_id = u.id
        WHERE a.status = 'pending'
        ORDER BY a.created_at ASC
      `),
      pool.query(`
        SELECT a.*, u.first_name AS author_first, u.last_name AS author_last
        FROM articles a
        JOIN users u ON a.author_id = u.id
        WHERE a.status = 'published'
        ORDER BY a.published_at DESC LIMIT 10
      `),
     pool.query(`
  SELECT dr.id, dr.reason, dr.status, dr.created_at,
         dr.article_id, dr.requested_by,
         a.title, a.summary,
         u.first_name AS author_first, u.last_name AS author_last
  FROM delete_requests dr
  JOIN articles a ON dr.article_id = a.id
  JOIN users u ON dr.requested_by = u.id
  WHERE dr.status = 'pending'
  ORDER BY dr.created_at DESC LIMIT 5
`),
      pool.query(`
        SELECT u.*, COUNT(a.id) AS article_count
        FROM users u
        LEFT JOIN articles a ON a.author_id = u.id
        WHERE u.role = 'editor'
        GROUP BY u.id
        ORDER BY article_count DESC LIMIT 5
      `),
      pool.query(`
        SELECT c.*, u.first_name AS user_first, u.last_name AS user_last,
               a.title AS article_title
        FROM comments c
        JOIN users u ON c.user_id = u.id
        JOIN articles a ON c.article_id = a.id
        ORDER BY c.created_at DESC LIMIT 6
      `),
      pool.query(`SELECT * FROM users ORDER BY created_at DESC LIMIT 20`),
    ]);

    res.render('admin/dashboard', {
      
      user:               req.user,
      stats,
      recentArticles:     recentArticles.rows,
      pendingArticles:    pendingArticles.rows,
      publishedArticles:  publishedArticles.rows,
      deleteRequests:     deleteRequests.rows,
      editors:            editors.rows,
      recentComments:     recentComments.rows,
      recentUsers:        recentUsers.rows,
      pendingCount:       stats.pendingArticles,
      flaggedCount:       stats.flaggedComments,
      deleteRequestCount: stats.deleteRequests,
      flashSuccess:       req.flash('success')[0] || null,
      flashError:         req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('Admin dashboard error:', err);
    res.status(500).render('error', {
      layout: false, code: 500,
      message: 'Dashboard failed to load.', pageTitle: 'Error', categories: {},
    });
  }
});

// ═════════════════════════════════════════════════════════════════════════════
//  ARTICLES
// ═════════════════════════════════════════════════════════════════════════════
router.get('/articles', async (req, res) => {
  try {
    const { status, category, search, page = 1 } = req.query;
    const limit  = 20;
    const offset = (page - 1) * limit;
    let where = [], params = [], idx = 1;

    if (status)   { where.push(`a.status = $${idx++}`);        params.push(status); }
    if (category) { where.push(`c.slug = $${idx++}`);          params.push(category); }
    if (search)   { where.push(`a.title ILIKE $${idx++}`);     params.push(`%${search}%`); }

    const whereClause = where.length ? 'WHERE ' + where.join(' AND ') : '';

    const [articles, total, categories] = await Promise.all([
      pool.query(`
        SELECT a.*, u.first_name AS author_first, u.last_name AS author_last,
               c.name AS category_name, c.slug AS category_slug,
               (SELECT COUNT(*) FROM comments cm WHERE cm.article_id = a.id) AS comment_count
        FROM articles a
        JOIN users u ON a.author_id = u.id
        LEFT JOIN categories c ON a.category_id = c.id
        ${whereClause}
        ORDER BY a.created_at DESC
        LIMIT $${idx++} OFFSET $${idx++}
      `, [...params, limit, offset]),
      pool.query(`
        SELECT COUNT(*) FROM articles a
        LEFT JOIN categories c ON a.category_id = c.id
        ${whereClause}
      `, params),
      pool.query(`SELECT * FROM categories ORDER BY sort_order`),
    ]);

    const stats = await getDashboardStats();

    res.render('admin/articles', {
      user: req.user,
      articles: articles.rows, categories: categories.rows,
      totalPages: Math.ceil(parseInt(total.rows[0].count) / limit),
      currentPage: parseInt(page), totalCount: parseInt(total.rows[0].count),
      filters: { status, category, search }, stats,
      pendingCount: stats.pendingArticles, flaggedCount: stats.flaggedComments,
      deleteRequestCount: stats.deleteRequests,
      flashSuccess: req.flash('success')[0] || null,
      flashError:   req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('Admin articles error:', err);
    res.redirect('/admin/dashboard');
  }
});

// ── Single article ────────────────────────────────────────────────────────────
router.get('/articles/new', async (req, res) => {
  try {
    const categories = await pool.query(`SELECT * FROM categories ORDER BY sort_order`);
    const stats = await getDashboardStats();
    res.render('admin/article-form', {
   user: req.user, article: null,
      categories: categories.rows, action: '/admin/articles/create',
      stats, pendingCount: stats.pendingArticles,
      flaggedCount: stats.flaggedComments,
      deleteRequestCount: stats.deleteRequests,
      flashError: req.flash('error')[0] || null,
    });
  } catch (err) { res.redirect('/admin/dashboard'); }
});

router.get('/articles/:id/edit', async (req, res) => {
  try {
    const [article, categories] = await Promise.all([
      pool.query(`SELECT * FROM articles WHERE id = $1`, [req.params.id]),
      pool.query(`SELECT * FROM categories ORDER BY sort_order`),
    ]);
    if (article.rows.length === 0) return res.redirect('/admin/articles');
    const stats = await getDashboardStats();
    res.render('admin/article-form', {
      user: req.user,
      article: article.rows[0], categories: categories.rows,
      action: `/admin/articles/${req.params.id}/update`,
      stats, pendingCount: stats.pendingArticles,
      flaggedCount: stats.flaggedComments,
      deleteRequestCount: stats.deleteRequests,
      flashError: req.flash('error')[0] || null,
    });
  } catch (err) { res.redirect('/admin/articles'); }
});

router.get('/articles/:id', async (req, res) => {
  try {
    const [article, comments] = await Promise.all([
      pool.query(`
        SELECT a.*, u.first_name AS author_first, u.last_name AS author_last,
               u.email AS author_email, u.editor_handle, c.name AS category_name,
               r.first_name AS reviewer_first, r.last_name AS reviewer_last
        FROM articles a
        JOIN users u ON a.author_id = u.id
        LEFT JOIN categories c ON a.category_id = c.id
        LEFT JOIN users r ON a.reviewed_by = r.id
        WHERE a.id = $1
      `, [req.params.id]),
      pool.query(`
        SELECT cm.*, u.first_name AS user_first, u.last_name AS user_last, u.role AS user_role
        FROM comments cm
        JOIN users u ON cm.user_id = u.id
        WHERE cm.article_id = $1
        ORDER BY cm.created_at DESC
      `, [req.params.id]),
    ]);
    if (article.rows.length === 0) {
      req.flash('error', 'Article not found.');
      return res.redirect('/admin/articles');
    }
    const stats = await getDashboardStats();
    res.render('admin/article-detail', {
       user: req.user,
      article: article.rows[0], comments: comments.rows, stats,
      pendingCount: stats.pendingArticles, flaggedCount: stats.flaggedComments,
      deleteRequestCount: stats.deleteRequests,
      flashSuccess: req.flash('success')[0] || null,
      flashError:   req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('Admin article detail error:', err);
    res.redirect('/admin/articles');
  }
});

// ── Article POST actions ──────────────────────────────────────────────────────
router.post('/articles/create', async (req, res) => {
  try {
    const { title, summary, content, category_id, cover_image_url,
            video_id, source_name, source_url, is_breaking, is_featured, status } = req.body;

    const slug = title.toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-')
      .slice(0, 200) + '-' + Date.now();

    const finalStatus = status || 'published';
    const publishedAt = finalStatus === 'published' ? new Date() : null;

    await pool.query(`
      INSERT INTO articles
        (author_id, category_id, title, slug, summary, content,
         cover_image_url, video_id, source_name, source_url,
         is_breaking, is_featured, status, reviewed_by, reviewed_at, published_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,NOW(),$15)
    `, [
      req.user.id, category_id || null, title, slug, summary || null, content,
      cover_image_url || null, video_id || null, source_name || null, source_url || null,
      is_breaking === 'on', is_featured === 'on', finalStatus, req.user.id, publishedAt,
    ]);

    req.flash('success', 'Article created successfully!');
    res.redirect('/admin/articles');
  } catch (err) {
    console.error('Create article error:', err);
    req.flash('error', 'Failed to create article: ' + err.message);
    res.redirect('/admin/articles/new');
  }
});

router.post('/articles/:id/update', async (req, res) => {
  try {
    const { title, summary, content, category_id, cover_image_url,
            video_id, source_name, source_url, is_breaking, is_featured, status } = req.body;

    await pool.query(`
      UPDATE articles SET
        title=$1, summary=$2, content=$3, category_id=$4,
        cover_image_url=$5, video_id=$6, source_name=$7, source_url=$8,
        is_breaking=$9, is_featured=$10, status=$11,
        published_at = CASE WHEN $11='published' AND published_at IS NULL THEN NOW() ELSE published_at END,
        updated_at = NOW()
      WHERE id=$12
    `, [
      title, summary || null, content, category_id || null,
      cover_image_url || null, video_id || null, source_name || null, source_url || null,
      is_breaking === 'on', is_featured === 'on', status, req.params.id,
    ]);

    req.flash('success', 'Article updated!');
    res.redirect(`/admin/articles/${req.params.id}`);
  } catch (err) {
    console.error('Update article error:', err);
    req.flash('error', 'Failed to update article.');
    res.redirect(`/admin/articles/${req.params.id}/edit`);
  }
});

router.post('/articles/:id/approve', async (req, res) => {
  try {
    await pool.query(`
      UPDATE articles SET status='published', published_at=NOW(),
        reviewed_by=$1, reviewed_at=NOW() WHERE id=$2
    `, [req.user.id, req.params.id]);
    req.flash('success', 'Article approved and published!');
  } catch (err) {
    req.flash('error', 'Failed to approve article.');
  }
  res.redirect(req.headers.referer || '/admin/articles');
});

router.post('/articles/:id/reject', async (req, res) => {
  try {
    const { rejection_note } = req.body;
    await pool.query(`
      UPDATE articles SET status='rejected', reviewed_by=$1,
        reviewed_at=NOW(), rejection_note=$2 WHERE id=$3
    `, [req.user.id, rejection_note || null, req.params.id]);
    req.flash('success', 'Article rejected.');
  } catch (err) {
    req.flash('error', 'Failed to reject article.');
  }
  res.redirect(req.headers.referer || '/admin/articles');
});

router.post('/articles/:id/delete', async (req, res) => {
  try {
    await pool.query(`DELETE FROM articles WHERE id=$1`, [req.params.id]);
    await pool.query(`DELETE FROM delete_requests WHERE article_id=$1`, [req.params.id]);
    req.flash('success', 'Article deleted.');
  } catch (err) {
    req.flash('error', 'Failed to delete article.');
  }
  res.redirect('/admin/articles');
});

router.post('/articles/:id/toggle-breaking', async (req, res) => {
  try {
    await pool.query(`UPDATE articles SET is_breaking = NOT is_breaking WHERE id=$1`, [req.params.id]);
    req.flash('success', 'Breaking status updated.');
  } catch (err) { req.flash('error', 'Failed to update.'); }
  res.redirect(req.headers.referer || '/admin/articles');
});

router.post('/articles/:id/toggle-featured', async (req, res) => {
  try {
    await pool.query(`UPDATE articles SET is_featured = NOT is_featured WHERE id=$1`, [req.params.id]);
    req.flash('success', 'Featured status updated.');
  } catch (err) { req.flash('error', 'Failed to update.'); }
  res.redirect(req.headers.referer || '/admin/articles');
});

// ═════════════════════════════════════════════════════════════════════════════
//  DELETE REQUESTS
// ═════════════════════════════════════════════════════════════════════════════
router.get('/delete-requests', async (req, res) => {
  try {
    const requests = await pool.query(`
      SELECT a.id, a.title, a.summary, a.status, a.updated_at,
             a.rejection_note,
             u.first_name AS author_first, u.last_name AS author_last,
             u.editor_handle, c.name AS category_name
      FROM articles a
      JOIN users u ON a.author_id = u.id
      LEFT JOIN categories c ON a.category_id = c.id
      WHERE a.rejection_note = 'delete_requested'
      ORDER BY a.updated_at DESC
    `);
    const stats = await getDashboardStats();
    res.render('admin/delete-requests', {
       user: req.user, requests: requests.rows, stats,
      pendingCount: stats.pendingArticles, flaggedCount: stats.flaggedComments,
      deleteRequestCount: stats.deleteRequests,
      flashSuccess: req.flash('success')[0] || null,
      flashError:   req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('Delete requests error:', err);
    res.redirect('/admin/dashboard');
  }
});

router.post('/delete-requests/:id/approve', async (req, res) => {
  try {
    const request = await pool.query(`SELECT * FROM delete_requests WHERE id=$1`, [req.params.id]);
    if (request.rows.length === 0) {
      req.flash('error', 'Request not found.');
      return res.redirect('/admin/delete-requests');
    }
    await pool.query(`DELETE FROM articles WHERE id=$1`, [request.rows[0].article_id]);
    await pool.query(`UPDATE delete_requests SET status='approved', reviewed_at=NOW() WHERE id=$1`, [req.params.id]);
    req.flash('success', 'Article deleted as requested.');
  } catch (err) {
    req.flash('error', 'Failed to process request.');
  }
  res.redirect('/admin/delete-requests');
});

router.post('/delete-requests/:id/deny', async (req, res) => {
  try {
    await pool.query(`UPDATE delete_requests SET status='denied', reviewed_at=NOW() WHERE id=$1`, [req.params.id]);
    req.flash('success', 'Delete request denied.');
  } catch (err) { req.flash('error', 'Failed to deny request.'); }
  res.redirect('/admin/delete-requests');
});

// ═════════════════════════════════════════════════════════════════════════════
//  COMMENTS
// ═════════════════════════════════════════════════════════════════════════════
router.get('/comments', async (req, res) => {
  try {
    const { flagged, page = 1 } = req.query;
    const limit  = 25;
    const offset = (page - 1) * limit;
    const whereClause = flagged === 'true' ? 'WHERE c.is_flagged = TRUE' : '';

    const [comments, total] = await Promise.all([
      pool.query(`
        SELECT c.*, u.first_name AS user_first, u.last_name AS user_last,
               u.email AS user_email, u.role AS user_role,
               a.title AS article_title, a.id AS article_id
        FROM comments c
        JOIN users u ON c.user_id = u.id
        JOIN articles a ON c.article_id = a.id
        ${whereClause}
        ORDER BY c.created_at DESC
        LIMIT $1 OFFSET $2
      `, [limit, offset]),
      pool.query(`SELECT COUNT(*) FROM comments c ${whereClause}`),
    ]);

    const stats = await getDashboardStats();
    res.render('admin/comments', {
       user: req.user, comments: comments.rows,
      totalPages: Math.ceil(parseInt(total.rows[0].count) / limit),
      currentPage: parseInt(page), totalCount: parseInt(total.rows[0].count),
      showFlagged: flagged === 'true', stats,
      pendingCount: stats.pendingArticles, flaggedCount: stats.flaggedComments,
      deleteRequestCount: stats.deleteRequests,
      flashSuccess: req.flash('success')[0] || null,
      flashError:   req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('Admin comments error:', err);
    res.redirect('/admin/dashboard');   // ← fixed typo from dashbaord
  }
});

router.post('/comments/:id/delete', async (req, res) => {
  try {
    await pool.query(`DELETE FROM comments WHERE id=$1`, [req.params.id]);
    req.flash('success', 'Comment deleted.');
  } catch (err) { req.flash('error', 'Failed to delete comment.'); }
  res.redirect(req.headers.referer || '/admin/comments');
});

router.post('/comments/:id/toggle', async (req, res) => {
  try {
    await pool.query(`UPDATE comments SET is_approved = NOT is_approved WHERE id=$1`, [req.params.id]);
    req.flash('success', 'Comment visibility updated.');
  } catch (err) { req.flash('error', 'Failed to update comment.'); }
  res.redirect(req.headers.referer || '/admin/comments');
});

router.post('/comments/:id/unflag', async (req, res) => {
  try {
    await pool.query(`UPDATE comments SET is_flagged=FALSE WHERE id=$1`, [req.params.id]);
    req.flash('success', 'Comment unflagged.');
  } catch (err) { req.flash('error', 'Failed to unflag.'); }
  res.redirect(req.headers.referer || '/admin/comments');
});

// ═════════════════════════════════════════════════════════════════════════════
//  USERS
// ═════════════════════════════════════════════════════════════════════════════
router.get('/users', async (req, res) => {
  try {
    const { role, search, page = 1 } = req.query;
    const limit  = 25;
    const offset = (page - 1) * limit;
    let where = [], params = [], idx = 1;

    if (role)   { where.push(`u.role = $${idx++}`); params.push(role); }
    if (search) {
      where.push(`(u.first_name ILIKE $${idx} OR u.last_name ILIKE $${idx} OR u.email ILIKE $${idx})`);
      params.push(`%${search}%`); idx++;
    }

    const whereClause = where.length ? 'WHERE ' + where.join(' AND ') : '';

    const [users, total] = await Promise.all([
      pool.query(`
        SELECT u.*,
          (SELECT COUNT(*) FROM articles a WHERE a.author_id = u.id) AS article_count,
          (SELECT COUNT(*) FROM comments c WHERE c.user_id = u.id) AS comment_count
        FROM users u ${whereClause}
        ORDER BY u.created_at DESC
        LIMIT $${idx++} OFFSET $${idx++}
      `, [...params, limit, offset]),
      pool.query(`SELECT COUNT(*) FROM users u ${whereClause}`, params),
    ]);

    const stats = await getDashboardStats();
    res.render('admin/users', {
       user: req.user, users: users.rows,
      totalPages: Math.ceil(parseInt(total.rows[0].count) / limit),
      currentPage: parseInt(page), totalCount: parseInt(total.rows[0].count),
      filters: { role, search }, stats,
      pendingCount: stats.pendingArticles, flaggedCount: stats.flaggedComments,
      deleteRequestCount: stats.deleteRequests,
      flashSuccess: req.flash('success')[0] || null,
      flashError:   req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('Admin users error:', err);
    res.redirect('/admin/dashboard');
  }
});

router.get('/users/:id', async (req, res) => {
  try {
    const [targetUser, articles, comments] = await Promise.all([
      pool.query(`SELECT * FROM users WHERE id=$1`, [req.params.id]),
      pool.query(`
        SELECT a.*, c.name AS category_name FROM articles a
        LEFT JOIN categories c ON a.category_id = c.id
        WHERE a.author_id=$1 ORDER BY a.created_at DESC
      `, [req.params.id]),
      pool.query(`
        SELECT cm.*, a.title AS article_title FROM comments cm
        JOIN articles a ON cm.article_id = a.id
        WHERE cm.user_id=$1 ORDER BY cm.created_at DESC LIMIT 10
      `, [req.params.id]),
    ]);

    if (targetUser.rows.length === 0) {
      req.flash('error', 'User not found.');
      return res.redirect('/admin/users');
    }
    const stats = await getDashboardStats();
    res.render('admin/user-detail', {
       user: req.user,
      targetUser: targetUser.rows[0], articles: articles.rows, comments: comments.rows,
      stats, pendingCount: stats.pendingArticles, flaggedCount: stats.flaggedComments,
      deleteRequestCount: stats.deleteRequests,
      flashSuccess: req.flash('success')[0] || null,
      flashError:   req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('User detail error:', err);
    res.redirect('/admin/users');
  }
});

router.post('/users/:id/toggle-active', async (req, res) => {
  try {
    if (String(req.params.id) === String(req.user.id)) {
      req.flash('error', 'You cannot deactivate your own account.');
      return res.redirect('/admin/users');
    }
    await pool.query(`UPDATE users SET is_active = NOT is_active WHERE id=$1`, [req.params.id]);
    req.flash('success', 'User status updated.');
  } catch (err) { req.flash('error', 'Failed to update user status.'); }
  res.redirect(req.headers.referer || '/admin/users');
});

router.post('/users/:id/change-role', async (req, res) => {
  try {
    if (String(req.params.id) === String(req.user.id)) {
      req.flash('error', 'You cannot change your own role.');
      return res.redirect('/admin/users');
    }
    const { role } = req.body;
    if (!['reader', 'editor', 'admin'].includes(role)) {
      req.flash('error', 'Invalid role.');
      return res.redirect('/admin/users');
    }
    await pool.query(`UPDATE users SET role=$1, updated_at=NOW() WHERE id=$2`, [role, req.params.id]);
    req.flash('success', `User role changed to ${role}.`);
  } catch (err) { req.flash('error', 'Failed to change role.'); }
  res.redirect(req.headers.referer || '/admin/users');
});

router.post('/users/:id/delete', async (req, res) => {
  try {
    if (String(req.params.id) === String(req.user.id)) {
      req.flash('error', 'You cannot delete your own account.');
      return res.redirect('/admin/users');
    }
    await pool.query(`DELETE FROM users WHERE id=$1`, [req.params.id]);
    req.flash('success', 'User deleted.');
  } catch (err) { req.flash('error', 'Failed to delete user.'); }
  res.redirect('/admin/users');
});

// ═════════════════════════════════════════════════════════════════════════════
//  EDITORS
// ═════════════════════════════════════════════════════════════════════════════
router.get('/editors', async (req, res) => {
  try {
    const editors = await pool.query(`
      SELECT u.*,
        COUNT(DISTINCT a.id) AS article_count,
        COUNT(DISTINCT CASE WHEN a.status='published' THEN a.id END) AS published_count,
        COUNT(DISTINCT CASE WHEN a.status='pending' THEN a.id END) AS pending_count,
        COALESCE(SUM(a.views), 0) AS total_views,
        COALESCE(SUM(a.likes), 0) AS total_likes
      FROM users u
      LEFT JOIN articles a ON a.author_id = u.id
      WHERE u.role = 'editor'
      GROUP BY u.id
      ORDER BY article_count DESC
    `);
    const stats = await getDashboardStats();
    res.render('admin/editors', {
       user: req.user, editors: editors.rows, stats,
      pendingCount: stats.pendingArticles, flaggedCount: stats.flaggedComments,
      deleteRequestCount: stats.deleteRequests,
      flashSuccess: req.flash('success')[0] || null,
      flashError:   req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('Editors list error:', err);
    res.redirect('/admin/dashboard');
  }
});

router.get('/editors/:id', async (req, res) => {
  try {
    const [editor, articles] = await Promise.all([
      pool.query(`
        SELECT u.*,
          COUNT(DISTINCT a.id) AS article_count,
          COUNT(DISTINCT CASE WHEN a.status='published' THEN a.id END) AS published_count,
          COALESCE(SUM(a.views),0) AS total_views,
          COALESCE(SUM(a.likes),0) AS total_likes
        FROM users u
        LEFT JOIN articles a ON a.author_id = u.id
        WHERE u.id=$1 AND u.role='editor'
        GROUP BY u.id
      `, [req.params.id]),
      pool.query(`
        SELECT a.*, c.name AS category_name FROM articles a
        LEFT JOIN categories c ON a.category_id = c.id
        WHERE a.author_id=$1 ORDER BY a.created_at DESC
      `, [req.params.id]),
    ]);

    if (editor.rows.length === 0) {
      req.flash('error', 'Editor not found.');
      return res.redirect('/admin/editors');
    }
    const stats = await getDashboardStats();
    res.render('admin/editor-profile', {
       user: req.user,
      editor: editor.rows[0], articles: articles.rows, stats,
      pendingCount: stats.pendingArticles, flaggedCount: stats.flaggedComments,
      deleteRequestCount: stats.deleteRequests,
      flashSuccess: req.flash('success')[0] || null,
      flashError:   req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('Editor profile error:', err);
    res.redirect('/admin/editors');
  }
});

// ═════════════════════════════════════════════════════════════════════════════
//  OTP LOGS
// ═════════════════════════════════════════════════════════════════════════════
router.get('/otp-logs', async (req, res) => {
  try {
    const { page = 1 } = req.query;
    const limit  = 30;
    const offset = (page - 1) * limit;

    const [otps, total] = await Promise.all([
      pool.query(`SELECT * FROM otp_codes ORDER BY created_at DESC LIMIT $1 OFFSET $2`, [limit, offset]),
      pool.query(`SELECT COUNT(*) FROM otp_codes`),
    ]);
    const stats = await getDashboardStats();
    res.render('admin/otp-logs', {
       user: req.user, otps: otps.rows,
      totalPages: Math.ceil(parseInt(total.rows[0].count) / limit),
      currentPage: parseInt(page), stats,
      pendingCount: stats.pendingArticles, flaggedCount: stats.flaggedComments,
      deleteRequestCount: stats.deleteRequests,
      flashSuccess: req.flash('success')[0] || null,
      flashError:   req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('OTP logs error:', err);
    res.redirect('/admin/dashboard');
  }
});

router.post('/otp-logs/clear-expired', async (req, res) => {
  try {
    const result = await pool.query(`DELETE FROM otp_codes WHERE expires_at < NOW()`);
    req.flash('success', `Cleared ${result.rowCount} expired OTP(s).`);
  } catch (err) { req.flash('error', 'Failed to clear OTPs.'); }
  res.redirect('/admin/otp-logs');
});

export default router;