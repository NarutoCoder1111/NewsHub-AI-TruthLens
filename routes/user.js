import express from 'express';
import bcrypt  from 'bcrypt';
import dotenv  from 'dotenv';
import { isAuth } from '../middleware/isAuth.js';
import pool from '../config/db.js';

dotenv.config();

const router = express.Router();

// ─────────────────────────────────────────────
//  GET /profile
// ─────────────────────────────────────────────
router.get('/', isAuth, async (req, res) => {
  try {
    const result = await pool.query(`SELECT * FROM users WHERE id=$1`, [req.user.id]);
    if (result.rows.length === 0) return res.redirect('/auth/register');

    res.render('major/profile', {
      layout:  false,           // standalone page, no layout wrapper
      user:    result.rows[0],
      success: req.flash('success')[0] || null,
      error:   req.flash('error')[0]   || null,
    });
  } catch (err) {
    console.error('Profile load error:', err);
    res.redirect('/auth/login');
  }
});

// ─────────────────────────────────────────────
//  POST /profile/update-info
// ─────────────────────────────────────────────
router.post('/update-info', isAuth, async (req, res) => {
  const { firstName, lastName, email, role, bio, avatar_url, editor_handle } = req.body;

  try {
    // Check email not taken by another user
    if (email !== req.user.email) {
      const existing = await pool.query(
        `SELECT id FROM users WHERE email=$1 AND id != $2`, [email, req.user.id]
      );
      if (existing.rows.length > 0) {
        req.flash('error', 'That email is already in use by another account.');
        return res.redirect('/profile');
      }
    }

    // Admins keep their role; others can switch reader/editor
    const allowedRole = req.user.role === 'admin'
      ? 'admin'
      : (role === 'editor' ? 'editor' : 'reader');

    // Build query depending on role
    if (allowedRole === 'editor') {
      await pool.query(`
        UPDATE users
        SET first_name=$1, last_name=$2, email=$3, role=$4,
            bio=$5, avatar_url=$6, editor_handle=$7, updated_at=NOW()
        WHERE id=$8
      `, [firstName, lastName, email, allowedRole,
          bio || null, avatar_url || null, editor_handle || null,
          req.user.id]);
    } else {
      await pool.query(`
        UPDATE users
        SET first_name=$1, last_name=$2, email=$3, role=$4, updated_at=NOW()
        WHERE id=$5
      `, [firstName, lastName, email, allowedRole, req.user.id]);
    }

    req.flash('success', 'Profile updated successfully!');
    res.redirect('/profile');
  } catch (err) {
    console.error('Update info error:', err);
    req.flash('error', 'Failed to update profile. Please try again.');
    res.redirect('/profile');
  }
});

// ─────────────────────────────────────────────
//  POST /profile/update-password
// ─────────────────────────────────────────────
router.post('/update-password', isAuth, async (req, res) => {


  const { currentPassword, newPassword, confirmNewPassword } = req.body;

  if (newPassword !== confirmNewPassword) {
    req.flash('error', 'New passwords do not match.');
    return res.redirect('/profile#section-security');
  }

  if (newPassword.length < 8) {
    req.flash('error', 'New password must be at least 8 characters.');
    return res.redirect('/profile#section-security');
  }

  try {
    const result = await pool.query(`SELECT password FROM users WHERE id=$1`, [req.user.id]);
    const dbUser = result.rows[0];

    if (!dbUser.password) {
      req.flash('error', 'Your account uses Google sign-in. Password cannot be changed here.');
      return res.redirect('/profile#section-security');
    }

    const isMatch = await bcrypt.compare(currentPassword, dbUser.password);
    if (!isMatch) {
      req.flash('error', 'Current password is incorrect.');
      return res.redirect('/profile#section-security');
    }

    const hashed = await bcrypt.hash(newPassword, 12);
    await pool.query(
      `UPDATE users SET password=$1, updated_at=NOW() WHERE id=$2`,
      [hashed, req.user.id]
    );

    req.flash('success', 'Password updated successfully!');
    res.redirect('/profile#section-security');
  } catch (err) {
    console.error('Update password error:', err);
    req.flash('error', 'Failed to update password. Please try again.');
    res.redirect('/profile#section-security');
  }
});

// ─────────────────────────────────────────────
//  POST /profile/update-notifications
// ─────────────────────────────────────────────
router.post('/update-notifications', isAuth, async (req, res) => {
  const { notif_breaking, notif_digest, notif_recommendations, notif_newsletter } = req.body;

  try {
    await pool.query(`
      UPDATE users
      SET notif_breaking=$1, notif_digest=$2,
          notif_recommendations=$3, notif_newsletter=$4,
          updated_at=NOW()
      WHERE id=$5
    `, [
      notif_breaking        === 'on',
      notif_digest          === 'on',
      notif_recommendations === 'on',
      notif_newsletter      === 'on',
      req.user.id,
    ]);

    req.flash('success', 'Notification preferences saved!');
    res.redirect('/profile#section-notifications');
  } catch (err) {
    console.error('Update notifications error:', err);
    req.flash('error', 'Failed to save preferences.');
    res.redirect('/profile#section-notifications');
  }
});

export default router;
