'use strict';

// Quiz interactifs et cartes mémoire du mode étudiant.
// Le modèle renvoie un bloc ```quiz ou ```cards contenant du JSON ; render.js appelle renderStudyBlock().
// Les animations sont dans live.css (section « Mode étudiant »).

const FENCE = '`'.repeat(3);
const QUIZ_EXAMPLE = { title: 'Titre du quiz', questions: [
  { type: 'qcm', question: '...', choices: ['A', 'B', 'C', 'D'], answer: 0, explanation: '...' },
  { type: 'vf', question: '...', answer: true, explanation: '...' },
  { type: 'open', question: '...', answer: 'réponse attendue', explanation: '...' }
] };
const CARDS_EXAMPLE = { title: 'Titre', cards: [{ q: 'Question courte', a: 'Réponse concise' }] };
const STUDY_RULES = `Appuie-toi sur le contenu fourni ; s'il n'y en a pas mais qu'un sujet est indiqué, utilise tes connaissances ; sinon demande-moi le cours ou le PDF.`;
const QUIZ_INSTRUCTION = `Mode étudiant — QUIZ INTERACTIF. Crée un quiz en français d'environ 10 questions (QCM à 4 propositions, vrai/faux et quelques questions ouvertes) de difficulté progressive. Réponds par une courte phrase d'introduction puis UN SEUL bloc de code ${FENCE}quiz contenant uniquement du JSON valide (guillemets doubles, sans virgule finale), de cette forme : ${JSON.stringify(QUIZ_EXAMPLE)}. Pour un qcm, "answer" est l'index (dès 0) de la bonne proposition ; pour un vf, true ou false ; pour une question ouverte, la réponse attendue. Mets les explications dans "explanation" et n'écris aucune correction hors du bloc. ${STUDY_RULES}`;
const CARDS_INSTRUCTION = `Mode étudiant — CARTES MÉMOIRE. Génère une vingtaine de cartes mémoire (flashcards) en français si le contenu le permet, avec des questions courtes et des réponses concises. Réponds par une courte phrase d'introduction puis UN SEUL bloc de code ${FENCE}cards contenant uniquement du JSON valide (guillemets doubles, sans virgule finale), de cette forme : ${JSON.stringify(CARDS_EXAMPLE)}. ${STUDY_RULES}`;

const STUDY_ICONS = {
  quiz: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>',
  cards: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="3" width="13" height="16" rx="3"/><path d="M4 7v11a3 3 0 0 0 3 3h9"/></svg>'
};

// Détecte une demande explicite de quiz / cartes / fiches dans le message.
function detectStudyIntent(text) {
  const t = String(text || '');
  const ask = /(g[ée]n[èe]re|cr[ée]+|fais|fait|donne|pr[ée]pare|propose|r[ée]dige|produis|make|generate|create|teste|interroge)/i.test(t);
  if (!ask) return '';
  if (/(cartes?\s+(?:m[ée]moire|de\s+r[ée]vision)|flash\s?cards?)/i.test(t)) return 'cartes';
  if (/\b(quiz+|qcm|questionnaire|interro(?:gation)?|teste[- ]?moi|interroge[- ]?moi)\b/i.test(t)) return 'quiz';
  if (/fiches?\s+(?:de\s+)?r[ée]vision/i.test(t)) return 'fiches';
  return '';
}

function parseStudyJson(code) {
  const s = String(code || '').trim();
  try { return JSON.parse(s); } catch (e) { /* tentative suivante */ }
  try { return JSON.parse(s.replace(/,\s*([}\]])/g, '$1')); } catch (e) { return null; }
}

function normalizeQuiz(data) {
  const list = data && Array.isArray(data.questions) ? data.questions : [];
  const questions = [];
  for (const item of list) {
    if (!item || !item.question) continue;
    const q = { q: String(item.question), e: item.explanation ? String(item.explanation) : '' };
    const type = String(item.type || '').toLowerCase();
    const choices = Array.isArray(item.choices) ? item.choices.map(String) : null;
    const ans = String(item.answer);
    if (type === 'vf' || typeof item.answer === 'boolean' || (!choices && /^(vrai|faux|true|false)$/i.test(ans))) {
      q.c = ['Vrai', 'Faux'];
      q.a = item.answer === true || /^(vrai|true)$/i.test(ans) ? 0 : 1;
    } else if (choices && choices.length > 1) {
      let a = Number(item.answer);
      if (!Number.isInteger(a)) {
        a = choices.indexOf(ans);
        if (a < 0) a = 'ABCDEFGH'.indexOf(ans.trim().toUpperCase());
      }
      if (a < 0 || a >= choices.length) continue;
      q.c = choices;
      q.a = a;
    } else {
      q.a = item.answer == null ? '' : ans;
    }
    questions.push(q);
  }
  return { title: data && data.title ? String(data.title) : 'Quiz', questions };
}

function quizHtml(quiz) {
  const items = quiz.questions.map((q, i) => {
    const body = q.c
      ? `<div class="quiz-choices">${q.c.map((c, j) => `<button type="button" class="quiz-choice" data-c="${j}"><span class="quiz-letter">${String.fromCharCode(65 + j)}</span><span>${renderInline(c)}</span></button>`).join('')}</div>`
      : '<button type="button" class="quiz-reveal">Voir la réponse</button>';
    // --i : rang de la question, pour l'apparition en cascade (live.css).
    return `<div class="quiz-q" data-i="${i}" style="--i:${Math.min(i, 12)}"><div class="quiz-qtext"><b>${i + 1}.</b> ${renderInline(q.q)}</div>${body}<div class="quiz-feedback" hidden></div></div>`;
  }).join('');
  return `<div class="quiz-block" data-quiz="${escapeHtml(JSON.stringify(quiz))}"><div class="quiz-head"><span class="quiz-title">${escapeHtml(quiz.title)}</span><span class="quiz-score">0 / ${quiz.questions.length}</span></div><div class="quiz-progress"><span style="width:0%"></span></div>${items}<div class="quiz-result" hidden></div></div>`;
}

// Cartes mémoire en paquet : une carte à la fois, retournement 3D,
// « Je sais » / « À revoir », progression et bilan final.
function cardsHtml(data, order) {
  const all = data.cards.filter(c => c && c.q && c.a).map(c => ({ q: String(c.q), a: String(c.a) }));
  const cards = order ? order.map(i => all[i]).filter(Boolean) : all;
  const deck = { title: data.title || 'Cartes mémoire', cards };
  return `<div class="cards-block" data-deck="${escapeHtml(JSON.stringify(deck))}" data-index="0" data-known="[]">`
    + `<div class="quiz-head"><span class="quiz-title">${escapeHtml(deck.title)}</span><span class="quiz-score">Carte 1 / ${cards.length}</span></div>`
    + `<div class="quiz-progress"><span style="width:0%"></span></div>`
    + `<div class="fc-stage"><button type="button" class="flashcard" aria-label="Retourner la carte"><span class="fc-inner">`
    + `<span class="fc-face fc-front"><span class="fc-num">Question</span><span class="fc-q">${renderInline(cards[0].q)}</span><span class="fc-hint">Toucher pour retourner</span></span>`
    + `<span class="fc-face fc-back"><span class="fc-num">Réponse</span><span class="fc-a">${renderInline(cards[0].a)}</span></span>`
    + `</span></button></div>`
    + `<div class="fc-actions" hidden><button type="button" class="fc-review">À revoir</button><button type="button" class="fc-know">Je sais ✓</button></div>`
    + `<div class="fc-result" hidden></div></div>`;
}

function renderDeckCard(block) {
  const deck = JSON.parse(block.dataset.deck);
  const index = Number(block.dataset.index) || 0;
  const known = JSON.parse(block.dataset.known || '[]');
  const stage = block.querySelector('.fc-stage');
  const actions = block.querySelector('.fc-actions');
  const result = block.querySelector('.fc-result');
  block.querySelector('.quiz-progress span').style.width = Math.round(index * 100 / deck.cards.length) + '%';
  if (index >= deck.cards.length) {
    stage.innerHTML = '';
    actions.hidden = true;
    block.querySelector('.quiz-score').textContent = known.length + ' / ' + deck.cards.length + ' sues';
    const pct = Math.round(known.length * 100 / deck.cards.length);
    const note = pct >= 80 ? 'Excellent, tu maîtrises !' : pct >= 50 ? 'Bon début, encore un tour sur celles à revoir.' : 'Reprends le paquet tranquillement, ça va rentrer.';
    result.innerHTML = `<div class="quiz-final"><b>${known.length} / ${deck.cards.length} cartes sues (${pct} %)</b><span>${note}</span></div>`
      + `<div class="fc-result-actions"><button type="button" class="fc-restart">Recommencer</button>`
      + (known.length < deck.cards.length ? '<button type="button" class="fc-restart-review">Revoir seulement les ratées</button>' : '')
      + '<button type="button" class="fc-shuffle">Mélanger</button></div>';
    result.hidden = false;
    return;
  }
  result.hidden = true;
  const card = deck.cards[index];
  block.querySelector('.quiz-score').textContent = 'Carte ' + (index + 1) + ' / ' + deck.cards.length;
  stage.innerHTML = `<button type="button" class="flashcard" aria-label="Retourner la carte"><span class="fc-inner">`
    + `<span class="fc-face fc-front"><span class="fc-num">Question</span><span class="fc-q">${renderInline(card.q)}</span><span class="fc-hint">Toucher pour retourner</span></span>`
    + `<span class="fc-face fc-back"><span class="fc-num">Réponse</span><span class="fc-a">${renderInline(card.a)}</span></span>`
    + `</span></button>`;
  actions.hidden = true;
}

// Écran de création pendant l'écriture du bloc : nombre de questions (ou cartes) déjà rédigées,
// barre de progression et squelette animé. assistant.js le conserve entre deux mises à jour
// (seuls le compteur et la barre changent), pour que l'animation ne redémarre pas.
function studyLoadingHtml(code, kind) {
  const quiz = kind === 'quiz';
  const count = (String(code || '').match(quiz ? /"question"\s*:/g : /"q"\s*:/g) || []).length;
  const expected = quiz ? 10 : 20;
  const pct = Math.max(6, Math.min(94, Math.round(count * 100 / expected)));
  const detail = count
    ? count + ' ' + (quiz ? (count > 1 ? 'questions' : 'question') : (count > 1 ? 'cartes' : 'carte'))
    : 'Préparation…';
  const skeleton = quiz
    ? '<div class="fs-study-skeleton" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>'
    : '<div class="fs-study-deck" aria-hidden="true"><i></i><i></i><i></i></div>';
  return `<div class="fs-study-loading" data-kind="${kind}" role="status" aria-busy="true">`
    + `<div class="fs-study-head"><span class="fs-study-icon">${STUDY_ICONS[kind]}</span>`
    + `<span class="fs-study-title">${quiz ? 'Création du quiz' : 'Création des cartes mémoire'}</span>`
    + `<span class="fs-study-count">${detail}</span></div>`
    + `<div class="fs-study-bar"><span style="width:${pct}%"></span></div>${skeleton}</div>`;
}

// Retourne le HTML interactif, un écran de création (bloc encore ouvert) ou '' (bloc de code classique).
function renderStudyBlock(code, lang, open) {
  const kind = String(lang || '').toLowerCase();
  if (kind !== 'quiz' && kind !== 'cards') return '';
  const data = parseStudyJson(code);
  if (kind === 'quiz') {
    const quiz = data ? normalizeQuiz(data) : null;
    if (quiz && quiz.questions.length) return quizHtml(quiz);
  } else if (data && Array.isArray(data.cards) && data.cards.some(c => c && c.q && c.a)) {
    return cardsHtml(data);
  }
  if (!open) return '';
  return studyLoadingHtml(code, kind);
}

// Relance une petite animation CSS sur un élément (ex. le score qui « saute »).
function replayAnimation(element, className) {
  if (!element) return;
  element.classList.remove(className);
  void element.offsetWidth;
  element.classList.add(className);
}

function updateQuizScore(block, quiz) {
  const done = block.querySelectorAll('.quiz-q.answered');
  let good = 0;
  done.forEach(el => { if (el.dataset.ok === '1') good++; });
  const total = quiz.questions.length;
  const score = block.querySelector('.quiz-score');
  score.textContent = good + ' / ' + total;
  replayAnimation(score, 'fs-bump');
  const bar = block.querySelector('.quiz-progress span');
  if (bar) bar.style.width = Math.round(done.length * 100 / total) + '%';
  if (done.length < total) return;
  const pct = Math.round(good * 100 / total);
  const note = pct >= 80 ? 'Excellent travail !' : pct >= 50 ? 'Pas mal, continue à réviser.' : 'Relis ton cours et réessaie.';
  const result = block.querySelector('.quiz-result');
  result.innerHTML = `<div class="quiz-final"><b>Score : ${good} / ${total} (${pct} %)</b><span>${note}</span></div><button type="button" class="quiz-retry">Recommencer</button>`;
  result.hidden = false;
  result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// Gère les clics sur les quiz et cartes ; renvoie true si le clic a été traité.
function handleQuizClick(event) {
  const deckBlock = event.target.closest('.cards-block');
  if (deckBlock) {
    const deck = JSON.parse(deckBlock.dataset.deck);
    const index = Number(deckBlock.dataset.index) || 0;
    const known = JSON.parse(deckBlock.dataset.known || '[]');
    if (event.target.closest('.flashcard')) {
      const card = deckBlock.querySelector('.flashcard');
      card.classList.toggle('flipped');
      deckBlock.querySelector('.fc-actions').hidden = !card.classList.contains('flipped');
      return true;
    }
    if (event.target.closest('.fc-know') || event.target.closest('.fc-review')) {
      const knew = !!event.target.closest('.fc-know');
      if (knew && !known.includes(index)) known.push(index);
      deckBlock.dataset.known = JSON.stringify(known);
      deckBlock.dataset.index = String(index + 1);
      // Sens d'arrivée de la carte suivante (live.css).
      deckBlock.dataset.dir = knew ? 'know' : 'review';
      renderDeckCard(deckBlock);
      return true;
    }
    if (event.target.closest('.fc-restart')) {
      deckBlock.outerHTML = cardsHtml(deck);
      return true;
    }
    if (event.target.closest('.fc-restart-review')) {
      const missed = deck.cards.map((c, i) => i).filter(i => !known.includes(i));
      deckBlock.outerHTML = cardsHtml(deck, missed);
      return true;
    }
    if (event.target.closest('.fc-shuffle')) {
      const order = deck.cards.map((c, i) => i).sort(() => Math.random() - 0.5);
      deckBlock.outerHTML = cardsHtml(deck, order);
      return true;
    }
    return true;
  }
  const block = event.target.closest('.quiz-block');
  if (!block) return false;
  let quiz;
  try { quiz = JSON.parse(block.dataset.quiz); } catch (e) { return true; }
  if (event.target.closest('.quiz-retry')) {
    const shuffled = { title: quiz.title, questions: [...quiz.questions].sort(() => Math.random() - 0.5) };
    block.outerHTML = quizHtml(shuffled);
    return true;
  }
  const qEl = event.target.closest('.quiz-q');
  if (!qEl || qEl.classList.contains('answered')) return true;
  const q = quiz.questions[Number(qEl.dataset.i)];
  if (!q) return true;
  const feedback = qEl.querySelector('.quiz-feedback');
  const explain = q.e ? `<div class="quiz-explain">${renderInline(q.e)}</div>` : '';
  const choice = event.target.closest('.quiz-choice');
  const reveal = event.target.closest('.quiz-reveal');
  const self = event.target.closest('.quiz-self');
  if (choice) {
    const picked = Number(choice.dataset.c);
    const ok = picked === q.a;
    qEl.classList.add('answered');
    qEl.dataset.ok = ok ? '1' : '0';
    qEl.querySelectorAll('.quiz-choice').forEach(b => {
      const j = Number(b.dataset.c);
      if (j === q.a) b.classList.add('correct');
      else if (j === picked) b.classList.add('wrong');
      b.disabled = true;
    });
    feedback.innerHTML = `<b>${ok ? '✓ Bonne réponse !' : '✗ Mauvaise réponse.'}</b>${explain}`;
    feedback.hidden = false;
  } else if (reveal) {
    reveal.hidden = true;
    feedback.innerHTML = `<div><b>Réponse attendue :</b> ${renderInline(q.a)}</div>${explain}<div class="quiz-selfrow"><button type="button" class="quiz-self" data-ok="1">Je savais</button><button type="button" class="quiz-self" data-ok="0">À revoir</button></div>`;
    feedback.hidden = false;
    return true;
  } else if (self) {
    qEl.classList.add('answered');
    qEl.dataset.ok = self.dataset.ok;
    const row = qEl.querySelector('.quiz-selfrow');
    if (row) row.remove();
  } else {
    return true;
  }
  updateQuizScore(block, quiz);
  return true;
}
