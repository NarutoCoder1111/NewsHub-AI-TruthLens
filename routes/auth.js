// routes/auth.js
import express from 'express';
import passport from 'passport';
import bcrypt from 'bcrypt';
import nodemailer from 'nodemailer';
import crypto from 'crypto';
import dotenv from 'dotenv';
import pool from '../config/db.js';


dotenv.config();

const router = express.Router();

// ── OTP store (in-memory) ──
const otpStore = new Map();

// ── Nodemailer transporter ──
const transporter = nodemailer.createTransport({
  host:   process.env.SMTP_HOST,
  port:   parseInt(process.env.SMTP_PORT),
  secure: false,                         // false for port 587
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

// ── Verify transporter on startup ──
transporter.verify((err, success) => {
  if (err) {
    console.error('SMTP connection failed:', err.message);
  } else {
    console.log('SMTP ready to send emails');
  }
});

// ─────────────────────────────────────────────
//  HELPERS
// ─────────────────────────────────────────────

function generateOTP() {
  return crypto.randomInt(100000, 999999).toString();
}

async function sendOTPEmail(email, otp) {
  await transporter.sendMail({
    from: `"NewsHub" <${process.env.EMAIL_USER}>`,
    to: email,
    subject: 'Your NewsHub Verification Code',
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;background:#f4f1ed;border-radius:12px;">
        <div style="background:#C0392B;border-radius:10px;padding:20px 24px;margin-bottom:24px;">
          <h2 style="color:#fff;margin:0;font-size:22px;">NewsHub</h2>
        </div>
        <h3 style="color:#1a1a1a;">Verify your email</h3>
        <p style="color:#555;line-height:1.6;">Use the code below to complete your registration. It expires in <strong>10 minutes</strong>.</p>
        <div style="background:#fff;border:2px dashed #C0392B;border-radius:10px;padding:20px;text-align:center;margin:24px 0;">
          <span style="font-size:36px;font-weight:700;letter-spacing:10px;color:#C0392B;">${otp}</span>
        </div>
        <p style="color:#999;font-size:13px;">If you didn't request this, you can safely ignore this email.</p>
      </div>
    `,
  });
}

async function sendResetEmail(email, resetUrl) {
  await transporter.sendMail({
    from: `"NewsHub" <${process.env.EMAIL_USER}>`,
    to: email,
    subject: 'Reset your NewsHub password',
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;background:#f4f1ed;border-radius:12px;">
        <div style="background:#C0392B;border-radius:10px;padding:20px 24px;margin-bottom:24px;">
          <h2 style="color:#fff;margin:0;">NewsHub</h2>
        </div>
        <h3>Reset your password</h3>
        <p style="color:#555;line-height:1.6;">Click the button below to set a new password. This link expires in <strong>1 hour</strong>.</p>
        <a href="${resetUrl}" style="display:inline-block;margin:20px 0;padding:14px 28px;background:#C0392B;color:#fff;border-radius:8px;text-decoration:none;font-weight:600;">Reset Password</a>
        <p style="color:#999;font-size:13px;">If you didn't request this, ignore this email.</p>
      </div>
    `,
  });
}

// ─────────────────────────────────────────────
//  GET /auth/login
// ─────────────────────────────────────────────
router.get('/login', (req, res) => {
  if (req.isAuthenticated()) {
    if (req.user.role === 'admin')  return res.redirect('/admin/dashboard');
    if (req.user.role === 'editor') return res.redirect('/editor/dashboard');
    return res.redirect('/major/main');
  }
  res.render('auth/login', {
                            // auth pages have no layout
    error:   req.flash('error')[0]   || null,
    success: req.flash('success')[0] || null,
  });
});
 
// ─────────────────────────────────────────────────────────────────────────────
//  POST /auth/login
// ─────────────────────────────────────────────────────────────────────────────
router.post('/login', (req, res, next) => {
  passport.authenticate('local', (err, user, info) => {
    if (err) return next(err);
    if (!user) {
      req.flash('error', info?.message || 'Invalid email or password.');
      return res.redirect('/auth/login');     // ✅ /auth prefix
    }
    req.logIn(user, (err) => {
      if (err) return next(err);
      if (user.role === 'admin')  return res.redirect('/admin/dashboard');
      if (user.role === 'editor') return res.redirect('/editor/dashboard');
      return res.redirect('/major/main');
    });
  })(req, res, next);
});
 
// ─────────────────────────────────────────────────────────────────────────────
//  GET /auth/register
// ─────────────────────────────────────────────────────────────────────────────
router.get('/register', (req, res) => {
  if (req.isAuthenticated()) return res.redirect('/major/main');
  res.render('auth/register', {

    error:  req.flash('error')[0] || null,
  });
});
 
// ─────────────────────────────────────────────
//  POST /auth/send-otp  (AJAX)
// ─────────────────────────────────────────────
router.post('/send-otp', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.json({ success: false, message: 'Email is required.' });

  try {
    // Check existing user
    const existing = await pool.query(
      `SELECT id FROM users WHERE email = $1`, [email]
    );
    if (existing.rows.length > 0) {
      return res.json({ success: false, message: 'An account with this email already exists.' });
    }

    const otp = generateOTP();
    otpStore.set(email, { otp, expiresAt: Date.now() + 10 * 60 * 1000 });

    await sendOTPEmail(email, otp);
    res.json({ success: true });
  } catch (err) {
    console.error('OTP send error:', err);
    res.json({ success: false, message: 'Failed to send OTP. Please try again.' });
  }
});

// ─────────────────────────────────────────────
//  POST /auth/register/verify
// ─────────────────────────────────────────────
router.post('/register/verify', async (req, res) => {
  const {
    otp, email, firstName, lastName, password, role,
    notif_breaking, notif_digest, notif_recommendations
  } = req.body;

  // Validate OTP
  const stored = otpStore.get(email);
  if (!stored) {
    req.flash('error', 'OTP expired or not found. Please try again.');
    return res.redirect('/auth/register');
  }
  if (Date.now() > stored.expiresAt) {
    otpStore.delete(email);
    req.flash('error', 'OTP has expired. Please request a new one.');
    return res.redirect('/auth/register');
  }
  if (stored.otp !== otp) {
    req.flash('error', 'Incorrect OTP. Please try again.');
    return res.redirect('/auth/register');
  }

  try {
    // Check duplicate
    const existing = await pool.query(
      `SELECT id FROM users WHERE email = $1`, [email]
    );
    if (existing.rows.length > 0) {
      req.flash('error', 'An account with this email already exists.');
      return res.redirect('/auth/login');
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const userRole = role === 'editor' ? 'editor' : 'reader';

    // Insert new user — matches schema columns exactly
    const result = await pool.query(
      `INSERT INTO users
        (first_name, last_name, email, password, role,
         email_verified, notif_breaking, notif_digest, notif_recommendations)
       VALUES ($1, $2, $3, $4, $5, TRUE, $6, $7, $8)
       RETURNING *`,
      [
        firstName,
        lastName,
        email,
        hashedPassword,
        userRole,
        notif_breaking        === '1',
        notif_digest          === '1',
        notif_recommendations === '1',
      ]
    );

    const user = result.rows[0];
    otpStore.delete(email);

    // Log in immediately
    req.logIn(user, (err) => {
      if (err) {
        req.flash('error', 'Account created but login failed. Please sign in.');
        return res.redirect('/auth/login');
      }
      if (user.role === 'editor') return res.redirect('/editor/dashboard');
      if (user.role === 'admin')  return res.redirect('/admin/dashboard');
      return res.redirect('/major/main');
    });

  } catch (err) {
    console.error('Register error:', err);
    req.flash('error', 'Something went wrong. Please try again.');
    res.redirect('/auth/register');
  }
});

// ─────────────────────────────────────────────
//  GOOGLE OAUTH
// ─────────────────────────────────────────────
router.get('/google',
  passport.authenticate('google', { scope: ['profile', 'email'] })
);

router.get('/google/callback',
  passport.authenticate('google', { failureRedirect: '/auth/login', failureFlash: true }),
  (req, res) => {
    if (req.user.role === 'editor') return res.redirect('/editor/dashboard');
    if (req.user.role === 'admin')  return res.redirect('/admin/dashboard');
    res.redirect('/major/main');
  }
);

// ─────────────────────────────────────────────
//  GET /auth/forgot-password
// ─────────────────────────────────────────────
router.get('/forgot-password', (req, res) => {
  res.render('auth/forgot-password', {
    error:   req.flash('error')[0]   || null,
    success: req.flash('success')[0] || null,
  });
});

// ─────────────────────────────────────────────
//  POST /auth/forgot-password
// ─────────────────────────────────────────────
router.post('/forgot-password', async (req, res) => {
 
  console.log('BASE_URL is:', process.env.BASE_URL); // ← add this
  // ...rest of code
  const { email } = req.body;
  try {
    const result = await pool.query(
      `SELECT id FROM users WHERE email = $1`, [email]
    );

    // Don't reveal if email exists
    if (result.rows.length === 0) {
      req.flash('success', 'If that email exists, a reset link has been sent.');
      return res.redirect('/auth/forgot-password');
    }

    const token  = crypto.randomBytes(32).toString('hex');
    const expiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    // Save token to DB — schema uses reset_token and reset_expires
    await pool.query(
      `UPDATE users SET reset_token = $1, reset_expires = $2 WHERE email = $3`,
      [token, expiry, email]
    );

    const resetUrl = `${process.env.BASE_URL}/auth/reset-password/${token}`;
    await sendResetEmail(email, resetUrl);

    req.flash('success', 'A password reset link has been sent to your email.');
    res.redirect('/auth/forgot-password');
  } catch (err) {
    console.error('Forgot password error:', err);
    req.flash('error', 'Something went wrong. Please try again.');
    res.redirect('/auth/forgot-password');
  }
});

// ─────────────────────────────────────────────
//  GET /auth/reset-password/:token
// ─────────────────────────────────────────────
router.get('/reset-password/:token', async (req, res) => {
  try {
    // schema columns: reset_token, reset_expires
    const result = await pool.query(
      `SELECT id FROM users
       WHERE reset_token = $1 AND reset_expires > NOW()`,
      [req.params.token]
    );

    if (result.rows.length === 0) {
      req.flash('error', 'Reset link is invalid or has expired.');
      return res.redirect('/auth/forgot-password');
    }

    res.render('auth/reset-password', {
      token: req.params.token,
      error: req.flash('error')[0] || null,
    });
  } catch (err) {
    res.redirect('/auth/forgot-password');
  }
});

// ─────────────────────────────────────────────
//  POST /auth/reset-password/:token
// ─────────────────────────────────────────────
router.post('/reset-password/:token', async (req, res) => {
  const { password, confirmPassword } = req.body;

  if (password !== confirmPassword) {
    req.flash('error', 'Passwords do not match.');
    return res.redirect(`/auth/reset-password/${req.params.token}`);
  }

  try {
    const result = await pool.query(
      `SELECT id FROM users
       WHERE reset_token = $1 AND reset_expires > NOW()`,
      [req.params.token]
    );

    if (result.rows.length === 0) {
      req.flash('error', 'Reset link is invalid or has expired.');
      return res.redirect('/auth/forgot-password');
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const userId = result.rows[0].id;

    // Clear token after use
    await pool.query(
      `UPDATE users
       SET password = $1, reset_token = NULL, reset_expires = NULL, updated_at = NOW()
       WHERE id = $2`,
      [hashedPassword, userId]
    );

    req.flash('success', 'Password updated! Please sign in.');
    res.redirect('/auth/login');
  } catch (err) {
    console.error('Reset password error:', err);
    req.flash('error', 'Something went wrong.');
    res.redirect('/auth/forgot-password');
  }
});

// ─────────────────────────────────────────────
//  GET /auth/logout
// ─────────────────────────────────────────────
router.get('/logout', (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);
    req.flash('success', 'You have been logged out.');
    res.redirect('/auth/login');
  });
});

export default router;