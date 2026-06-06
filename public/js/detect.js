/* ════════════════════════════════════════════════════
   TruthLens — Frontend JS  (public/js/main.js)
   ════════════════════════════════════════════════════ */

(function () {
  'use strict';

  const html = document.documentElement;
  const themeBtn = document.getElementById('themeToggle');
  const saved = localStorage.getItem('tl_theme') || 'dark';
  html.setAttribute('data-theme', saved);
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      html.setAttribute('data-theme', next);
      localStorage.setItem('tl_theme', next);
    });
  }

  const btnText = document.getElementById('btnText');
  const btnUrl = document.getElementById('btnUrl');
  const textWrapper = document.getElementById('textWrapper');
  const urlWrapper = document.getElementById('urlWrapper');
  const inputType = document.getElementById('inputType');
  const newsTextarea = document.getElementById('newsTextarea');
  const newsUrl = document.getElementById('newsUrl');

  function switchToText() {
    if (!btnText) return;
    btnText.classList.add('active'); btnUrl.classList.remove('active');
    textWrapper.classList.remove('hidden'); urlWrapper.classList.add('hidden');
    inputType.value = 'text'; newsTextarea.name = 'newsInput';
    if (newsUrl) newsUrl.name = 'newsInputUrl';
  }
  function switchToUrl() {
    if (!btnUrl) return;
    btnUrl.classList.add('active'); btnText.classList.remove('active');
    urlWrapper.classList.remove('hidden'); textWrapper.classList.add('hidden');
    inputType.value = 'url'; newsTextarea.name = 'newsInputText';
    if (newsUrl) newsUrl.name = 'newsInput';
  }
  if (btnText) btnText.addEventListener('click', switchToText);
  if (btnUrl)  btnUrl.addEventListener('click', switchToUrl);

  const charCount = document.getElementById('charCount');
  if (newsTextarea && charCount) {
    newsTextarea.addEventListener('input', () => {
      const n = newsTextarea.value.length;
      charCount.textContent = n.toLocaleString();
      charCount.style.color = n > 4500 ? 'var(--accent-fake)' : '';
    });
  }

  const detectForm = document.getElementById('detectForm');
  const loadingOverlay = document.getElementById('loadingOverlay');
  const loaderStep = document.getElementById('loaderStep');
  const submitBtn = document.getElementById('submitBtn');
  const STEPS = [
    'Connecting to AI engine…','Reading news content…','Cross-referencing claims…',
    'Detecting manipulation patterns…','Scoring credibility…',
    'Fetching related articles…','Preparing your results…',
  ];
  if (detectForm && loadingOverlay) {
    detectForm.addEventListener('submit', () => {
      loadingOverlay.classList.remove('hidden');
      if (submitBtn) submitBtn.disabled = true;
      let i = 0;
      (function cycle() {
        if (loaderStep) loaderStep.textContent = STEPS[i++ % STEPS.length];
        setTimeout(cycle, 950);
      })();
    });
  }

  document.querySelectorAll('.ring-fill').forEach(ring => {
    ring.getBoundingClientRect();
    ring.style.transition = 'stroke-dashoffset 1.4s cubic-bezier(0.22, 1, 0.36, 1)';
  });

  const badge = document.getElementById('apiBadge');
  if (badge) {
    fetch('/api/health').then(r => r.json()).then(data => {
      const aiEngines = [
        data.gemini && 'Gemini', data.groq && 'Groq',
        data.cohere && 'Cohere', data.huggingface && 'HuggingFace',
      ].filter(Boolean);
      const newsSources = [
        data.newsApi && 'NewsAPI', data.gnews && 'GNews', data.newsdata && 'NewsData',
      ].filter(Boolean);
      if (aiEngines.length >= 2) {
        badge.textContent = `● ${aiEngines.length} AI engines + ${newsSources.length || 'free'} news sources`;
        badge.classList.add('ready');
      } else if (aiEngines.length === 1) {
        badge.textContent = `◑ ${aiEngines[0]} ready · Local ML fallback active`;
        badge.classList.add('ready');
      } else {
        badge.textContent = '◑ Offline ML mode · Add API keys for better results';
        badge.classList.add('partial');
      }
    }).catch(() => { badge.textContent = '? Status unknown'; badge.classList.add('error'); });
  }

  document.querySelectorAll('.feedback-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const correctLabel = btn.dataset.label;
      const text = btn.dataset.text;
      btn.disabled = true; btn.textContent = 'Sending…';
      try {
        const res = await fetch('/feedback', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, correct_label: correctLabel }),
        });
        const data = await res.json();
        const msg = document.getElementById('feedbackMsg');
        if (msg) {
          msg.textContent = data.success ? `✓ Thanks! Model learned: this is ${correctLabel}.` : `✕ Failed: ${data.error}`;
          msg.className = data.success ? 'feedback-success' : 'feedback-error';
          msg.classList.remove('hidden');
        }
        document.querySelectorAll('.feedback-btn').forEach(b => { b.disabled = true; });
      } catch { btn.textContent = 'Failed'; }
    });
  });

  document.querySelectorAll('.alert').forEach(alert => {
    setTimeout(() => {
      alert.style.transition = 'opacity 0.5s'; alert.style.opacity = '0';
      setTimeout(() => alert.remove(), 500);
    }, 6000);
  });

})();
