# NewsHub 📰

A full-stack Node.js/Express news aggregator with a PostgreSQL backend, admin editor dashboard, and user authentication.

---

## Tech Stack
- **Backend**: Node.js, Express, EJS + express-ejs-layouts
- **Database**: PostgreSQL (via `pg`)
- **Auth**: bcrypt + express-session (stored in Postgres)
- **News APIs**: GNews, NewsData.io, MediaStack, RSS feeds
- **CSS**: Custom design system (no frameworks)

---

## Project Structure

```
newshub/
├── server.js                   # App entry point
├── package.json
├── .env.example                # Copy to .env and fill in
├── .gitignore
│
├── config/
│   └── initDb.js               # DB migration + admin seeding
│
├── middleware/
│   └── isAuth.js               # isAuth + isAdmin guards
│
├── routes/
│   ├── auth.js                 # /login  /register  /logout
│   ├── news.js                 # /main  /category  /article  /editor  /api/news
│   └── user.js                 # /user-profile
│
├── views/
│   ├── layouts/
│   │   ├── layout-news.ejs     # Main layout (navbar + footer)
│   │   └── layout-auth.ejs     # Auth layout (centered card)
│   ├── main/
│   │   ├── index.ejs           # Home page
│   │   ├── category.ejs        # Category page
│   │   ├── article.ejs         # Single article (editor posts)
│   │   └── profile.ejs         # User profile
│   ├── admin/
│   │   ├── editor.ejs          # Editor dashboard
│   │   └── post-form.ejs       # Create/edit article form
│   ├── auth/
│   │   ├── login.ejs
│   │   └── register.ejs
│   └── error.ejs               # 404 / 500
│
└── public/
    ├── newshub.css
    └── js/
        └── newshub.js
```

---

## Setup

### 1. Prerequisites
- Node.js ≥ 18
- PostgreSQL running locally (or remote)

### 2. Install dependencies
```bash
npm install
```

### 3. Configure environment
```bash
cp .env.example .env
# Edit .env with your DB credentials and API keys
```

### 4. Create the database
```sql
-- In psql:
CREATE DATABASE newshub;
```

### 5. Run migrations + seed admin
```bash
npm run db:init
```
This creates the `users`, `news`, and `session` tables and seeds the admin account from your `.env`.

### 6. Start the server
```bash
npm run dev       # development (nodemon)
npm start         # production
```

Visit **http://localhost:3000**

---

## Free API Keys (optional — RSS works without keys)

| API | Free Tier | Sign up |
|-----|-----------|---------|
| GNews | 100 req/day | https://gnews.io |
| NewsData.io | 200 req/day | https://newsdata.io |
| MediaStack | 500 req/month | https://mediastack.com |

Add keys to `.env`. All three are optional — the app falls back to RSS feeds (BBC, Reuters, Al Jazeera, NDTV, Times of India, The Hindu) which need no keys.

---

## Routes

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/` | — | Redirect to `/main` or `/login` |
| GET | `/login` | — | Login page |
| POST | `/login` | — | Authenticate |
| GET | `/register` | — | Register page |
| POST | `/register` | — | Create account |
| GET | `/logout` | — | Destroy session |
| GET | `/main` | ✅ | Home — trending news |
| GET | `/category/:slug` | ✅ | Category page |
| GET | `/article?id=` | ✅ | Editor article |
| GET | `/user-profile` | ✅ | Profile page |
| POST | `/user-profile` | ✅ | Update name |
| POST | `/user-profile/pass` | ✅ | Change password |
| GET | `/editor` | 🔐 Admin | Editor dashboard |
| GET | `/editor/new` | 🔐 Admin | New article form |
| POST | `/editor/create` | 🔐 Admin | Create article |
| GET | `/editor/edit/:id` | 🔐 Admin | Edit article form |
| POST | `/editor/update/:id` | 🔐 Admin | Update article |
| POST | `/editor/delete/:id` | 🔐 Admin | Delete article |
| GET | `/api/news/:category` | ✅ | JSON news (AJAX) |

---

## Default Admin Credentials
Set in `.env`:
```
ADMIN_EMAIL=admin@newshub.com
ADMIN_PASSWORD=Admin@123
```
report structure 

front page certificate declaration one page for cerificate issued acknowledgement  last pages declaration  biblio. and references

features  Based on all the files shared throughout our conversation, here's what I've seen in NewsHub:



---



Authentication

- Register with OTP email verification

- Login with email/password

- Google OAuth login

- Forgot password / reset password via email

- Role based access — reader, editor, admin



---



News Main Site

- Live news ticker (breaking news scrolling)

- Hero section with featured article

- Editor's picks section

- Latest news grid

- Category navbar — National, Global, Technology, Education, Sports, Business, Entertainment, Health, Science, Politics

- Category pages

- Single article page

- Dark/light theme toggle

- AI Fact Check button in navbar

- Profile dropdown with role based links

- Mobile responsive hamburger menu

- Footer with category links



---



User Profile

- Edit personal info — name, email, role

- Change password

- Notification preferences — breaking, digest, recommendations, newsletter

- Editor profile section — handle, bio, avatar URL



---



Editor Dashboard

- Dashboard with article stats

- Write new article with draft/submit workflow

- Edit draft and rejected articles

- Article detail view

- Comments on own articles

- Delete request system — request admin to delete published article



---



Admin Panel

- Dashboard with stats — users, articles, comments, editors

- All articles with filters — status, category, search

- Pending approval queue

- Approve/reject articles with rejection note

- Delete articles directly

- Toggle breaking/featured flags

- All users with role filter and search

- User detail page

- Activate/deactivate users

- Change user roles

- Delete users

- Editors list with stats

- Editor profile page

- Comments moderation — hide, unflag, delete

- Delete requests management — approve/deny

- OTP logs with clear expired



---



AI Fact Checker

- Paste text or URL input

- Multi-layer AI chain — Gemini 2.5, Gemini 1.5, Groq, Cohere, HuggingFace, Local ML fallback

- Confidence score with ring animation

- Credibility score

- Red flag detection

- Credibility signals

- Claims to verify with Google search links

- Text statistics — word count, caps, exclamations

- AI verified true sources

- Related articles from NewsAPI, GNews, NewsData, MediaStack, Wikipedia, RSS

- Analysis history per session

- Feedback system — trains local ML model

- Rate limiting — 20 requests per 15 minutes



---



ML Model

- HashingVectorizer + PassiveAggressiveClassifier

- predict.py for inference

- hashing_train.py for incremental learning

- auto_updater.py — fetches live headlines, generates fake variants, retrains on schedule

- Training data across all news categories



---



Infrastructure

- PostgreSQL database

- Express sessions with connect-flash

- Passport.js — local + Google OAuth

- Nodemailer SMTP for OTP and reset emails

- express-ejs-layouts with auth/news/admin layouts

- Rate limiting

- Node cache for news API responses

- Static file serving

- Error page



---



- VAPID web push implementation

modules used   "dependencies": {

    "@google/generative-ai": "^0.24.1",

    "axios": "^1.7.2",

    "bcrypt": "^6.0.0",

    "body-parser": "^2.2.2",

    "connect-flash": "^0.1.1",

    "connect-pg-simple": "^9.0.1",

    "cors": "^2.8.6",

    "crypto": "^1.0.1",

    "dotenv": "^16.4.5",

    "ejs": "^3.1.10",

    "events": "^3.3.0",

    "express": "^4.19.2",

    "express-ejs-layouts": "^2.5.1",

    "express-rate-limit": "^8.5.2",

    "express-session": "^1.18.0",

    "fast-xml-parser": "^5.8.0",

    "morgan": "^1.10.0",

    "node-cache": "^5.1.2",

    "node-fetch": "^3.3.2",

    "nodemailer": "^8.0.7",

    "passport": "^0.7.0",

    "passport-google-oauth2": "^0.2.0",

    "passport-google-oauth20": "^2.0.0",

    "passport-local": "^1.0.0",

    "pg": "^8.12.0",

    "python-shell": "^5.0.0",

    "web-push": "^3.6.7"

  }, API used

GNEWS
NEWSDATA
MEDIASTACK
GROQ_API
COHERE_API
HUGGINGFACE
GEMINI_API
NEWS_API

 python i used 

Uses HashingVectorizer + PassiveAggressiveClassifier so the samemodel file can be incrementally updated later (partial_fit / onlinelearning) without retraining from scratch.RUN ONCE:    python model/train.pyOPTIONAL flags:    python model/train.py --sample       # force built-in samples only    python model/train.py --epochs 5     # repeat training over dataset N times"""import os, sys, re, json, joblib, argparseimport pandas as pdimport numpy as npfrom sklearn.feature_extraction.text import HashingVectorizerfrom sklearn.linear_model import PassiveAggressiveClassifierfrom sklearn.model_selection import train_test_splitfrom sklearn.metrics import accuracy_score, classification_report, confusion_matriximport warnings

from sklearn.model_selection import train_test_splitfrom sklearn.metrics import accuracy_score, classification_report, confusion_matriximport warnings

Uses HashingVectorizer + PassiveAggressiveClassifier so the samemodel file can be incrementally updated later (partial_fit / onlinelearning) without retraining from scratch.RUN ONCE:    python model/train.pyOPTIONAL flags:    python model/train.py --sample       # force built-in samples only    python model/train.py --epochs 5     # repeat training over dataset N times"""import os, sys, re, json, joblib, argparseimport pandas as pdimport numpy as npfrom sklearn.feature_extraction.text import HashingVectorizerfrom sklearn.linear_model import PassiveAggressiveClassifierfrom sklearn.model_selection import train_test_splitfrom sklearn.metrics import accuracy_score, classification_report, confusion_matriximport warnings

Jatinder Bains 17032206327 guru nanak dev university amritsae cet 8th sem prof. anil kumar 2022-2026

NewsHUb AI truthlens 8th sem industrial training project 

my postgres sql commands Change these before deploying to production.

-- ============================================================

--  NewsHub — PostgreSQL Schema

--  Roles: reader | editor | admin

--  Run this file once: psql -d newshub -f schema.sql

-- ============================================================



-- ── Extensions ──────────────────────────────────────────────

CREATE EXTENSION IF NOT EXISTS "pgcrypto";   -- for gen_random_uuid()



-- ── Clean slate (order matters due to FK deps) ──────────────

DROP TABLE IF EXISTS otp_codes          CASCADE;

DROP TABLE IF EXISTS comments           CASCADE;

DROP TABLE IF EXISTS article_tags       CASCADE;

DROP TABLE IF EXISTS tags               CASCADE;

DROP TABLE IF EXISTS articles           CASCADE;

DROP TABLE IF EXISTS categories         CASCADE;

DROP TABLE IF EXISTS saved_articles     CASCADE;

DROP TABLE IF EXISTS user_sessions      CASCADE;

DROP TABLE IF EXISTS users              CASCADE;



-- ============================================================

--  1. USERS

--     Single table for all roles (reader / editor / admin)

--     role column decides access level

-- ============================================================

CREATE TABLE users (

  id                    SERIAL          PRIMARY KEY,

  uuid                  UUID            DEFAULT gen_random_uuid() UNIQUE NOT NULL,



  -- Basic info

  first_name            VARCHAR(100)    NOT NULL,

  last_name             VARCHAR(100)    NOT NULL,

  email                 VARCHAR(255)    UNIQUE NOT NULL,

  password              TEXT,                          -- NULL for Google OAuth users

  google_id             VARCHAR(255)    UNIQUE,



  -- Role: single column drives all access control

  -- reader  → main site only

  -- editor  → main site + own articles dashboard

  -- admin   → everything

  role                  VARCHAR(20)     NOT NULL DEFAULT 'reader'

                        CHECK (role IN ('reader', 'editor', 'admin')),



  -- Status

  email_verified        BOOLEAN         DEFAULT FALSE,

  is_active             BOOLEAN         DEFAULT TRUE,  -- admin can deactivate users



  -- Editor-specific (NULL for readers)

  bio                   TEXT,                          -- editor's public bio

  avatar_url            TEXT,                          -- profile picture URL

  editor_handle         VARCHAR(100)    UNIQUE,        -- e.g. @jatin — for editor profile pages



  -- Notification preferences

  notif_breaking        BOOLEAN         DEFAULT TRUE,

  notif_digest          BOOLEAN         DEFAULT TRUE,

  notif_recommendations BOOLEAN         DEFAULT FALSE,

  notif_newsletter      BOOLEAN         DEFAULT FALSE,



  -- Password reset

  reset_token           TEXT,

  reset_expires         TIMESTAMPTZ,



  created_at            TIMESTAMPTZ     DEFAULT NOW(),

  updated_at            TIMESTAMPTZ     DEFAULT NOW()

);



-- Indexes for common lookups

CREATE INDEX idx_users_email    ON users(email);

CREATE INDEX idx_users_role     ON users(role);

CREATE INDEX idx_users_google   ON users(google_id);





-- ============================================================

--  2. OTP CODES

--     Stores email verification OTPs during registration

--     Deleted after use or expiry

-- ============================================================

CREATE TABLE otp_codes (

  id          SERIAL        PRIMARY KEY,

  email       VARCHAR(255)  NOT NULL,

  otp         VARCHAR(6)    NOT NULL,

  purpose     VARCHAR(30)   NOT NULL DEFAULT 'register'

              CHECK (purpose IN ('register', 'login_2fa', 'email_change')),

  expires_at  TIMESTAMPTZ   NOT NULL DEFAULT (NOW() + INTERVAL '10 minutes'),

  used        BOOLEAN       DEFAULT FALSE,

  created_at  TIMESTAMPTZ   DEFAULT NOW()

);



CREATE INDEX idx_otp_email ON otp_codes(email);



-- Auto-delete expired OTPs (run via cron or pg_cron extension)

-- DELETE FROM otp_codes WHERE expires_at < NOW();





-- ============================================================

--  3. CATEGORIES

--     Matches your navbar: National, Global, Technology, etc.

-- ============================================================

CREATE TABLE categories (

  id          SERIAL        PRIMARY KEY,

  name        VARCHAR(100)  UNIQUE NOT NULL,   -- e.g. 'Technology'

  slug        VARCHAR(100)  UNIQUE NOT NULL,   -- e.g. 'technology'

  description TEXT,

  icon        VARCHAR(50),                     -- emoji or icon class

  sort_order  INT           DEFAULT 0,         -- for navbar ordering

  created_at  TIMESTAMPTZ   DEFAULT NOW()

);



-- Seed default categories

INSERT INTO categories (name, slug, icon, sort_order) VALUES

  ('National',      'national',      '🇮🇳', 1),

  ('Global',        'global',        '🌍', 2),

  ('Technology',    'technology',    '💻', 3),

  ('Education',      'education',    '🎓', 4),

  ('Sports',        'sports',        '⚽', 5),

  ('Business',      'business',      '💼', 6),

  ('Entertainment', 'entertainment', '🎬', 7),

  ('Health',        'health',        '🏥', 8),

  ('Science',       'science',       '🔬', 9),

  ('Politics',      'politics',      '🏛️', 10);





-- ============================================================

--  4. ARTICLES

--     Written by editors (author_id → users.id where role=editor)

--     Approved/rejected by admin

-- ============================================================

CREATE TABLE articles (

  id              SERIAL        PRIMARY KEY,

  uuid            UUID          DEFAULT gen_random_uuid() UNIQUE NOT NULL,



  -- Authorship — JOIN to users WHERE role = 'editor'

  author_id       INT           NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  category_id     INT           REFERENCES categories(id) ON DELETE SET NULL,



  -- Content

  title           VARCHAR(500)  NOT NULL,

  slug            VARCHAR(500)  UNIQUE NOT NULL,   -- URL-friendly title

  summary         TEXT,                            -- short description / teaser

  content         TEXT          NOT NULL,          -- full article body (HTML or markdown)

  cover_image_url TEXT,                            -- hero image

  source_name     VARCHAR(200),                    -- e.g. 'Reuters', 'BBC' (for aggregated news)

  source_url      TEXT,     -- original article link if aggregated

  video_id        TEXT,



  -- Status workflow: draft → pending → published / rejected

  status          VARCHAR(20)   NOT NULL DEFAULT 'draft'

                  CHECK (status IN ('draft', 'pending', 'published', 'rejected', 'archived')),



  -- Admin moderation

  reviewed_by     INT           REFERENCES users(id) ON DELETE SET NULL,  -- admin who approved/rejected

  reviewed_at     TIMESTAMPTZ,

  rejection_note  TEXT,         -- admin's reason if rejected



  -- Flags

  is_breaking     BOOLEAN       DEFAULT FALSE,     -- shows in live ticker

  is_featured     BOOLEAN       DEFAULT FALSE,     -- hero/spotlight slot

  is_external     BOOLEAN       DEFAULT FALSE,     -- aggregated from API vs written by editor



  -- Stats

  views           INT           DEFAULT 0,

  likes           INT           DEFAULT 0,



  published_at    TIMESTAMPTZ,                     -- set when status → published

  created_at      TIMESTAMPTZ   DEFAULT NOW(),

  updated_at      TIMESTAMPTZ   DEFAULT NOW()

);



-- Indexes for common queries

CREATE INDEX idx_articles_author     ON articles(author_id);

CREATE INDEX idx_articles_category   ON articles(category_id);

CREATE INDEX idx_articles_status     ON articles(status);

CREATE INDEX idx_articles_published  ON articles(published_at DESC);

CREATE INDEX idx_articles_breaking   ON articles(is_breaking) WHERE is_breaking = TRUE;

CREATE INDEX idx_articles_featured   ON articles(is_featured) WHERE is_featured = TRUE;





-- ============================================================

--  5. TAGS

--     Many-to-many with articles

-- ============================================================

CREATE TABLE tags (

  id    SERIAL       PRIMARY KEY,

  name  VARCHAR(100) UNIQUE NOT NULL,

  slug  VARCHAR(100) UNIQUE NOT NULL

);



CREATE TABLE article_tags (

  article_id  INT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,

  tag_id      INT NOT NULL REFERENCES tags(id)     ON DELETE CASCADE,

  PRIMARY KEY (article_id, tag_id)

);





-- ============================================================

--  6. COMMENTS

--     Readers (and editors) can comment on published articles

-- ============================================================

CREATE TABLE comments (

  id          SERIAL    PRIMARY KEY,



  article_id  INT       NOT NULL REFERENCES articles(id) ON DELETE CASCADE,

  user_id     INT       NOT NULL REFERENCES users(id)    ON DELETE CASCADE,



  -- Threading: reply to another comment

  parent_id   INT       REFERENCES comments(id) ON DELETE CASCADE,  -- NULL = top-level



  content     TEXT      NOT NULL,



  -- Moderation

  is_approved BOOLEAN   DEFAULT TRUE,   -- set FALSE to hide (admin moderation)

  is_flagged  BOOLEAN   DEFAULT FALSE,  -- user reported this comment



  created_at  TIMESTAMPTZ DEFAULT NOW(),

  updated_at  TIMESTAMPTZ DEFAULT NOW()

);



CREATE INDEX idx_comments_article  ON comments(article_id);

CREATE INDEX idx_comments_user     ON comments(user_id);

CREATE INDEX idx_comments_parent   ON comments(parent_id);





-- ============================================================

--  7. SAVED ARTICLES

--     Readers can bookmark articles

-- ============================================================

CREATE TABLE saved_articles (

  user_id     INT         NOT NULL REFERENCES users(id)    ON DELETE CASCADE,

  article_id  INT         NOT NULL REFERENCES articles(id) ON DELETE CASCADE,

  saved_at    TIMESTAMPTZ DEFAULT NOW(),

  PRIMARY KEY (user_id, article_id)

);



CREATE INDEX idx_saved_user ON saved_articles(user_id);





-- ============================================================

--  USEFUL VIEWS  (pre-built joins you'll use constantly)

-- ============================================================



-- Published articles with author name + category

CREATE OR REPLACE VIEW v_published_articles AS

SELECT a.id a.uuid  a.title  a.slug a.summary a.cover_image_url a.source_name a.is_breaking a.is_featured a.views a.likes a.published_at,

  -- Author info

  u.id            AS author_id,

  u.first_name    AS author_first,

  u.last_name     AS author_last,

  u.editor_handle AS author_handle,

  u.avatar_url    AS author_avatar,

  -- Category info

  c.id            AS category_id,

  c.name          AS category_name,

  c.slug          AS category_slug

FROM articles a

JOIN users      u ON a.author_id    = u.id

JOIN categories c ON a.category_id  = c.id

WHERE a.status = 'published'

ORDER BY a.published_at DESC;





-- Editor's own articles (all statuses — for editor dashboard)

CREATE OR REPLACE VIEW v_editor_articles AS

SELECT

  a.*,

  u.first_name    AS author_first,

  u.last_name     AS author_last,

  u.editor_handle AS author_handle,

  c.name          AS category_name,

  c.slug          AS category_slug,

  -- Reviewer (admin) name

  r.first_name    AS reviewer_first,

  r.last_name     AS reviewer_last

FROM articles a

JOIN users      u ON a.author_id    = u.id

JOIN categories c ON a.category_id  = c.id

LEFT JOIN users r ON a.reviewed_by  = r.id

ORDER BY a.created_at DESC;





-- Comments with commenter details

CREATE OR REPLACE VIEW v_comments AS

SELECT c.id, c.article_id, c.parent_id, c.content,  c.is_approved,  c.is_flagged, c.created_at,
  u.id         AS user_id,

  u.first_name AS user_first,

  u.last_name  AS user_last,

  u.role       AS user_role,

  u.avatar_url AS user_avatar

FROM comments c

JOIN users u ON c.user_id = u.id

WHERE c.is_approved = TRUE

ORDER BY c.created_at ASC;





-- ============================================================

--  EXAMPLE QUERIES

-- ============================================================



-- 1. All published articles in a category (for navbar tabs)

-- SELECT * FROM v_published_articles WHERE category_slug = 'technology';



-- 2. All articles by a specific editor (for their dashboard)

-- SELECT * FROM v_editor_articles WHERE author_id = 5;



-- 3. Pending articles waiting for admin approval

-- SELECT * FROM v_editor_articles WHERE status = 'pending';



-- 4. Comments on an article (threaded)

-- SELECT * FROM v_comments WHERE article_id = 10 AND parent_id IS NULL;



-- 5. Replies to a comment

-- SELECT * FROM v_comments WHERE parent_id = 23;



-- 6. Reader's saved articles

-- SELECT a.* FROM saved_articles s JOIN v_published_articles a ON s.article_id = a.id

-- WHERE s.user_id = 7;



-- 7. Breaking news for ticker

-- SELECT title, slug FROM v_published_articles WHERE is_breaking = TRUE LIMIT 10;



-- 8. All editors list (for admin panel)

-- SELECT id, first_name, last_name, email, editor_handle, created_at

-- FROM users WHERE role = 'editor' AND is_active = TRUE;

what else u need and i want to to also paste screen shorts of project or leave space so that i can do it make the lang. english and look like wriiten by student
1 

Jatinder Bains 17032206327 guru nanak dev university amritsae cet 8th sem prof. anil kumar 2022-2026

NewsHUb AI truthlens 8th sem industrial training project 

packages i used  



```json



