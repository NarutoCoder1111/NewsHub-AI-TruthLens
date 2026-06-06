
/**
 * NewsHub — Express Application Entry Point
 * ==========================================
 * Start dev:   npm run dev
 * Init DB:     npm run db:init
 */

// ─── 1. THIRD-PARTY IMPORTS ──────────────────────────────────────────────────
import express           from 'express';
import session           from 'express-session';
import flash             from 'connect-flash';
import connectPg         from 'connect-pg-simple';   // ← ONE import, not two
import ejsLayouts        from 'express-ejs-layouts';
import morgan            from 'morgan';
import passport          from 'passport';
import pg                from 'pg';
import dotenv            from 'dotenv';
import path              from 'path';
import { fileURLToPath } from 'url';
import { EventEmitter }  from 'events';
import expressLayouts from 'express-ejs-layouts';
import rateLimit from 'express-rate-limit';
// ─── 2. ENV + EVENT EMITTER (before anything else) ───────────────────────────
dotenv.config();
EventEmitter.defaultMaxListeners = 20;
// ─── 3. LOCAL IMPORTS ─────────────────────────────────────────────────────────
import './config/passport.js';                       // registers Local + Google strategies
import { CATEGORIES } from './routes/news.js';       // needed for res.locals in layout

import setLayout from './middleware/layout.js';
import { isAuth, isEditor, isAdmin, isGuest } from './middleware/isAuth.js';

import pool from './config/db.js';  
import adminRouter from './routes/admin.js'
import editorRouter from './routes/editor.js';
import authRouter from './routes/auth.js';
import newsRouter from './routes/news.js';
import userRouter from './routes/user.js';
import detectRouter from './routes/detect.js';

// ─── 4. PATH HELPERS ──────────────────────────────────────────────────────────
const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

// ─── 5. APP + PORT ────────────────────────────────────────────────────────────
const app  = express();
const PORT = process.env.PORT || 3000;

// ─── 6. DB POOL ───────────────────────────────────────────────────────────────


// ─── 7. VIEW ENGINE ───────────────────────────────────────────────────────────
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(expressLayouts);              // 1st
app.set('layout extractStyles', true);
app.set('layout extractScripts', true);

 // default fallback


// ─── 8. STATIC FILES ──────────────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, 'public')));

// ─── 9. BODY PARSERS ──────────────────────────────────────────────────────────
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// ─── 10. LOGGER ───────────────────────────────────────────────────────────────
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// ─── 11. SESSION ──────────────────────────────────────────────────────────────
const PgSession = connectPg(session);

app.use(session({
  store: new PgSession({
    pool,
    tableName:            'session',
    createTableIfMissing: true,
  }),
  secret:            process.env.SESSION_SECRET || 'newshub_secret_change_in_prod',
  resave:            false,
  saveUninitialized: false,
  cookie: {
    maxAge:   24 * 60 * 60 * 1000,   // 24 hrs
    httpOnly: true,
    secure:   process.env.NODE_ENV === 'production',
    sameSite: 'lax',
  },
}));

// ─── 12. PASSPORT + FLASH ─────────────────────────────────────────────────────
// ORDER MATTERS: session → passport → flash → locals
app.use(passport.initialize());
app.use(passport.session());
app.use(flash());

// ─── 13. GLOBAL LOCALS (available in every EJS view + layout) ────────────────
app.use((req, res, next) => {
  res.locals.user           = req.user || null;                    // passport user
  res.locals.isLoggedIn     = req.isAuthenticated();               // passport method
  res.locals.flashSuccess   = req.flash('success')[0] || null;    // connect-flash
  res.locals.flashError     = req.flash('error')[0]   || null;
  res.locals.categories     = CATEGORIES;                          // fixes layout crash
  res.locals.activeCategory = req.query.category || 'global';     // fixes nav highlight
  res.locals.pageTitle      = 'NewsHub';                           // default <title>
  next();
});

// ─── 13.5. RATE LIMIT (for AI detect route) ──────────────────────────────────
app.use('/detect', rateLimit({
  windowMs: 15 * 60 * 1000,  // 15 minutes
  max:      20,               // 20 requests per window
  message:  { error: 'Too many requests. Please wait a few minutes.' },
}));

app.use(setLayout);                  // ← before routes


app.use((req, res, next) => {
  console.log('HIT:', req.method, req.originalUrl);
  next();
});

// ─── 14. ROUTES ───────────────────────────────────────────────────────────────
app.use('/auth',   authRouter);   // /auth/login  /auth/register  /auth/logout
app.use('/major',        newsRouter);   // /main  /category/:slug  /article  /editor  /api/news/:cat
app.use('/profile', userRouter);  // /profile/update-info  /update-password  /update-notifications
// Protect news/main routes — must be logged in

app.use('/detect' , detectRouter);  // /detect  ← AI fake news detector
// Protect admin routes — must be admin
app.use('/admin', isAuth, isAdmin, adminRouter);

// Protect editor routes — must be editor or admin
app.use('/editor', isAuth, isEditor, editorRouter);

// Auth routes — redirect if already logged in

//─── 15. ROOT REDIRECT ────────────────────────────────────────────────────────
app.get('/', (req, res) => {
  if (req.isAuthenticated()) return res.redirect('/major/main');
  res.redirect('/auth/login');
});



// ─── 16. 404 ──────────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).render('error', {
    pageTitle: 'Page Not Found',
    code:      404,
    message:   "The page you're looking for doesn't exist.",
    layout:    req.isAuthenticated() ? 'layouts/layout-news' : false,
  });
});

// ─── 17. GLOBAL ERROR HANDLER ─────────────────────────────────────────────────
app.use((err, req, res, _next) => {
  console.error('🔥 Error:', err.stack);
  res.status(500).render('error', {
    pageTitle: 'Server Error',
    code:      500,
    message:   'Something went wrong on our end.',
    layout:    req.isAuthenticated() ? 'layouts/layout-news' : false,
  });
});

// Add temporarily in server.js after all app.use() lines
app._router.stack
  .filter(r => r.route || r.handle?.stack)
  .forEach(r => {
    if (r.route) {
      console.log(Object.keys(r.route.methods)[0].toUpperCase(), r.route.path);
    } else if (r.regexp) {
      console.log('ROUTER:', r.regexp);
    }
  });
// ─── 18. START SERVER ─────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🚀 NewsHub running at http://localhost:${PORT}`);
  console.log(`   ENV: ${process.env.NODE_ENV || 'development'}`);
  console.log(`   DB:  ${process.env.DB_NAME}@${process.env.DB_HOST}:${process.env.DB_PORT || 5432}\n`);
});

export default app;