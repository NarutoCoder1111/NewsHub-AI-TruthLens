import passport from 'passport';
import { Strategy as LocalStrategy } from 'passport-local';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import bcrypt from 'bcrypt';
import pool from './db.js';

// ─────────────────────────────────────────────
//  LOCAL STRATEGY
// ─────────────────────────────────────────────
passport.use(new LocalStrategy(
  { usernameField: 'email', passwordField: 'password' },
  async (email, password, done) => {
    try {
      const result = await pool.query(
        `SELECT * FROM users WHERE email = $1`, [email]
      );
      const user = result.rows[0];

      if (!user) return done(null, false, { message: 'No account found with that email.' });
      if (!user.password) return done(null, false, { message: 'This account uses Google sign-in.' });

      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) return done(null, false, { message: 'Incorrect password.' });

      return done(null, user);
    } catch (err) {
      return done(err);
    }
  }
));

// ─────────────────────────────────────────────
//  GOOGLE STRATEGY — already working, keep as is
// ─────────────────────────────────────────────
passport.use(new GoogleStrategy(
  {
    clientID:     process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL:  process.env.GOOGLE_CALLBACK_URL || '/auth/google/callback',
  },
  async (accessToken, refreshToken, profile, done) => {
    try {
      const email = profile.emails[0].value;

      let result = await pool.query(`SELECT * FROM users WHERE email = $1`, [email]);
      let user = result.rows[0];

      if (user) {
        if (!user.google_id) {
          await pool.query(
            `UPDATE users SET google_id=$1, email_verified=TRUE WHERE email=$2`,
            [profile.id, email]
          );
        }
        return done(null, user);
      }

      const newUser = await pool.query(`
        INSERT INTO users (google_id, first_name, last_name, email, email_verified, role)
        VALUES ($1, $2, $3, $4, TRUE, 'reader')
        RETURNING *
      `, [profile.id, profile.name.givenName, profile.name.familyName, email]);

      return done(null, newUser.rows[0]);
    } catch (err) {
      return done(err);
    }
  }
));

// ─────────────────────────────────────────────
//  SERIALIZE / DESERIALIZE
// ─────────────────────────────────────────────
passport.serializeUser((user, done) => {
  done(null, user.id);
});

passport.deserializeUser(async (id, done) => {
  try {
    const result = await pool.query(`SELECT * FROM users WHERE id = $1`, [id]);
    done(null, result.rows[0]);
  } catch (err) {
    done(err);
  }
});

export default passport;