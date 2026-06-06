/* ═══════════════════════════════════════════════════
   NewsHub — Frontend JS  (public/js/newshub.js)
   • Theme toggle
   • Mobile menu
   • Profile dropdown
   • Sticky header shadow
   • Live date
   • Ticker pause on hover
   • Category nav show on mobile
   ═══════════════════════════════════════════════════ */

(function () {
  'use strict';

  // ── Theme ──────────────────────────────────────────
  const html       = document.documentElement;
  const themeBtn   = document.getElementById('themeToggle');
  const savedTheme = localStorage.getItem('nh_theme') || 'light';
  html.setAttribute('data-theme', savedTheme);

  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      html.setAttribute('data-theme', next);
      localStorage.setItem('nh_theme', next);
    });
  }

  // ── Live date ──────────────────────────────────────
  const dateEl = document.getElementById('headerDate');
  if (dateEl) {
    dateEl.textContent = new Date().toLocaleDateString('en-IN', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    });
  }

  // ── Mobile hamburger ───────────────────────────────
  const hamburger  = document.getElementById('hamburger');
  const mobileMenu = document.getElementById('mobileMenu');
  const catNav     = document.getElementById('categoryNav');

  if (hamburger && mobileMenu) {
    hamburger.addEventListener('click', (e) => {
      e.stopPropagation();
      mobileMenu.classList.toggle('open');
      // Also show category nav on mobile
      if (catNav) catNav.style.display = 'block';
    });

    document.addEventListener('click', (e) => {
      if (!hamburger.contains(e.target) && !mobileMenu.contains(e.target)) {
        mobileMenu.classList.remove('open');
      }
    });
  }

  // ── Profile dropdown ───────────────────────────────
  const profileDropdown = document.getElementById('profileDropdown');
  const profileBtn      = document.getElementById('profileBtn');
  const dropdownMenu    = document.getElementById('dropdownMenu');

  if (profileBtn && profileDropdown) {
    profileBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      profileDropdown.classList.toggle('open');
      profileBtn.setAttribute(
        'aria-expanded',
        profileDropdown.classList.contains('open')
      );
    });

    document.addEventListener('click', (e) => {
      if (!profileDropdown.contains(e.target)) {
        profileDropdown.classList.remove('open');
        profileBtn.setAttribute('aria-expanded', 'false');
      }
    });

    // Close on Escape
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        profileDropdown.classList.remove('open');
        profileBtn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  // ── Sticky header shadow ───────────────────────────
  const header = document.getElementById('siteHeader');
  if (header) {
    window.addEventListener('scroll', () => {
      header.style.boxShadow = window.scrollY > 10
        ? '0 4px 20px rgba(0,0,0,.12)'
        : '';
    }, { passive: true });
  }

  // ── Ticker pause on hover ──────────────────────────
  const tickerTrack = document.querySelector('.ticker-track');
  if (tickerTrack) {
    tickerTrack.addEventListener('mouseenter', () => {
      tickerTrack.style.animationPlayState = 'paused';
    });
    tickerTrack.addEventListener('mouseleave', () => {
      tickerTrack.style.animationPlayState = 'running';
    });
  }

  // ── Highlight active category nav link ────────────
  const currentPath = window.location.pathname;
  document.querySelectorAll('.cat-link').forEach(link => {
    if (link.getAttribute('href') === currentPath) {
      link.classList.add('active');
    }
  });

  // ── Image error fallback ───────────────────────────
  document.querySelectorAll('img').forEach(img => {
    img.addEventListener('error', () => {
      const wrap = img.closest('.news-card-img, .hero-img-wrap, .side-img, .editor-img, .cat-feat-img');
      if (wrap) wrap.classList.add('no-img');
      img.style.display = 'none';
    });
  });

  // ── Flash message auto-dismiss ─────────────────────
  document.querySelectorAll('.flash-top').forEach(flash => {
    setTimeout(() => {
      flash.style.transition = 'opacity 0.5s ease';
      flash.style.opacity    = '0';
      setTimeout(() => flash.remove(), 500);
    }, 5000);
  });

})();
