/**
 * NewsHub — Auth Middleware
 * isAuth  → require logged-in user
 * isAdmin → require admin flag
 */
 
// ── Check logged in ───────────────────────────────────────────────────────────
export function isAuth(req, res, next) {
  if (req.isAuthenticated && req.isAuthenticated()) return next();
  if (req.session?.user) return next();
  if (req.xhr || req.headers.accept?.includes('application/json')) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  req.flash?.('error', 'Please sign in to continue.');
  res.redirect('/auth/login');
}
 
// ── Check editor or admin ─────────────────────────────────────────────────────
export function isEditor(req, res, next) {
  const user = req.user || req.session?.user;
  if (user?.role === 'editor' || user?.role === 'admin') return next();
  res.status(403).render('error', {
    layout:     false,
    code:       403,
    message:    'Access denied. Editors only.',
    pageTitle:  'Forbidden',
    categories: {},
  });
}
 
// ── Check admin only ──────────────────────────────────────────────────────────
export function isAdmin(req, res, next) {
  const user = req.user || req.session?.user;
  if (user?.role === 'admin') return next();
  res.status(403).render('error', {
    layout:     false,
    code:       403,
    message:    'Access denied. Admins only.',
    pageTitle:  'Forbidden',
    categories: {},
  });
}
 
// ── Redirect if already logged in (for login/register pages) ─────────────────
export function isGuest(req, res, next) {
  if (req.isAuthenticated?.() || req.session?.user) {
    return res.redirect('/main');
  }
  next();
}