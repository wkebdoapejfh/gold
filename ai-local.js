// ============================================================================
// LOCAL DEDUCTION ENGINE (NO API KEY REQUIRED)
// ----------------------------------------------------------------------------
// Gemini 키가 없어도 내장 사건을 100% 플레이할 수 있게 하는 로컬 판정 엔진.
// 사건 데이터(coreFacts / clues / privateSolution / hints / timeline)만으로
// 질문 판정(answerQuestion) · 정답 판정(evaluateSolution) · 조언(adviseFromNotes)
// · 해설(narrateResolution)을 수행한다. 외부 요청 없음, 결정적(deterministic).
// ============================================================================

const GEMINI_KEY_STORAGE = 'tlc_gemini_key';

export function getGeminiKey() {
  try {
    if (typeof localStorage === 'undefined') return '';
    return localStorage.getItem(GEMINI_KEY_STORAGE) || '';
  } catch (e) {
    return '';
  }
}

export function setGeminiKey(key) {
  try {
    if (typeof localStorage === 'undefined') return;
    const v = String(key || '').trim();
    if (v) localStorage.setItem(GEMINI_KEY_STORAGE, v);
    else localStorage.removeItem(GEMINI_KEY_STORAGE);
  } catch (e) {
    // 저장 실패(프라이빗 모드 등)는 무시 — 키 없이 내장 엔진으로 계속 동작
  }
}

export function hasGeminiKey() {
  return getGeminiKey().length > 20;
}

// ---------------------------------------------------------------------------
// 1. KOREAN TEXT MATCHING UTILITIES
//    형태소 분석기 없이도 동작하도록 "어미·조사 반복 제거 + IDF 가중치 +
//    양방향(질문↔서술) 어휘 겹침 + 문자 바이그램"을 조합한다.
// ---------------------------------------------------------------------------
const SUFFIXES = [
  '으로서', '으로써', '이었다면', '았었다', '었었다', '이었다', '에서는', '에게서',
  '이라고', '이라는', '하면서', '아서', '어서', '하면', '으면', '는데', '니까',
  '지만', '다면', '더라', '습니', '했다', '된다', '이다', '하는', '되는', '적인',
  '이나', '이라', '라고', '라도', '처럼', '마다', '조차', '밖에', '이며', '이면',
  '에서', '에게', '으로', '부터', '까지', '보다', '한테', '이랑', '랑', '께',
  '을', '를', '이', '가', '은', '는', '의', '에', '도', '만', '와', '과', '로',
  '나', '다', '아', '어', '지', '게', '면', '고', '서', '요', '죠', '야', '까',
  '네', '데', '해', '했', '였', '았', '었', '겠', '시', '신', '한', '할', '된',
  '될', '들', '거', '건', '걸',
];

const STOP_WORDS = new Set([
  '사건', '사람', '그', '이', '저', '것', '수', '때', '곳', '일', '등', '및',
  '있다', '없다', '하나', '하다', '되다', '이다', '아니다', '그리고', '하지만',
  '그러나', '때문', '정도', '경우', '사실', '내용', '기록', '확인', '질문',
  '대답', '답변', '플레이어', '탐정', '관련', '가능', '실제', '모두', '어떤',
  '무엇', '왜', '어떻게', '어디', '언제', '누가', '누구', '그런', '이런', '저런',
  '매우', '아주', '정말', '계속', '다시', '먼저', '마지막', '처음', '그것',
  '이것', '저것', '모든', '조금', '많이', '전혀', '같은', '다른', '인가', '일까',
  '걸까', '건가', '거야', '거지', '인지', '관련이야', '있는', '없는', '하는',
  '되는', '그거', '이거', '저거', '혹시', '정도로', '대해', '대한',
]);

// 부정/긍정 표현 — 질문의 극성과 사건 서술의 극성을 비교하는 데 쓴다.
// '없으면/없다면' 같은 조건문은 부정 단정이 아니므로 제외한다.
const NEG_RE = /(없다|없었|없는|없음|없어|아니|않|못하|불가능|불가|사라|비어|꺼져|풀려|부재|금지|실패|끊|안 )/;

function normalizeText(input) {
  return String(input == null ? '' : input)
    .toLowerCase()
    .replace(/[^0-9a-z\uac00-\ud7a3\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stemWord(word) {
  let w = word;
  for (let pass = 0; pass < 3; pass++) {
    let cut = false;
    for (const p of SUFFIXES) {
      if (w.length > p.length && w.endsWith(p)) {
        w = w.slice(0, w.length - p.length);
        cut = true;
        break;
      }
    }
    if (!cut) break;
    if (STOP_WORDS.has(w)) break;
  }
  return w;
}

function tokenize(input) {
  const norm = normalizeText(input);
  if (!norm) return [];
  const out = [];
  for (const raw of norm.split(' ')) {
    if (!raw) continue;
    const w = stemWord(raw);
    if (!w || w.length < 1) continue;
    if (STOP_WORDS.has(w)) continue;
    if (STOP_WORDS.has(raw)) continue;
    out.push(w);
  }
  return out;
}

function bigrams(input) {
  const s = normalizeText(input).replace(/\s+/g, '');
  const set = new Set();
  if (s.length < 2) return set;
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  return set;
}

function prefixSet(tokens) {
  const set = new Set();
  tokens.forEach((t) => { if (t.length >= 2) set.add(t.slice(0, 2)); });
  return set;
}

function dice(a, b) {
  if (!a.size || !b.size) return 0;
  let hit = 0;
  a.forEach((x) => { if (b.has(x)) hit += 1; });
  return (2 * hit) / (a.size + b.size);
}

function polarityOf(text) {
  return NEG_RE.test(normalizeText(text)) ? 'neg' : 'pos';
}

// ---------------------------------------------------------------------------
// 2. CASE MODEL — 사건 데이터를 비교 가능한 서술문(statement) 집합으로 변환
// ---------------------------------------------------------------------------
function splitSentences(text) {
  // (lookbehind 미지원 구형 브라우저에서도 안전하도록 정규식 분리만 사용)
  return String(text || '')
    .split(/[.!?]+|·|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 1);
}

function buildModel(caseData) {
  const stmts = [];
  const push = (text, meta) => {
    if (!text || String(text).trim().length < 2) return;
    stmts.push({
      text: String(text),
      tokens: tokenize(text),
      big: bigrams(text),
      pref: prefixSet(tokenize(text)),
      polarity: polarityOf(text),
      kind: meta.kind || 'fact',
      clueId: meta.clueId || '',
      factId: meta.factId || '',
      required: !!meta.required,
      label: meta.label || '',
    });
  };

  (caseData.privateSolution ? splitSentences(caseData.privateSolution) : []).forEach((s) => {
    push(s, { kind: 'solution' });
  });

  (caseData.coreFacts || []).forEach((f) => {
    push(f.description, { kind: 'fact', factId: f.id, required: f.required, clueId: f.relatedClueId || '' });
  });

  (caseData.clues || []).forEach((c) => {
    push(`${c.title} ${c.description}`, { kind: 'clue', clueId: c.id, label: c.title });
  });

  (caseData.sceneObjects || []).forEach((o) => {
    push(`${o.label} ${o.desc}`, { kind: 'scene', clueId: o.clueId || '', label: o.label });
  });

  (caseData.characters || []).forEach((c) => {
    push(`${c.name} ${c.role} ${c.description}`, { kind: 'person', label: c.name });
  });

  (caseData.timeline || []).forEach((t) => {
    push(t, { kind: 'timeline' });
  });

  // 힌트의 "~이 아닙니다" 문장은 오답 유도(lead)다. 접속어로 쪼개 정밀도를 높인다.
  (caseData.hints || []).forEach((h) => {
    splitSentences(h).forEach((s) => {
      if (!/아니|아닙니다|아니다|아님/.test(s)) return;
      const cleaned = s.replace(/아닙니다|아니다|아님|않습니다|않는다/g, ' ');
      cleaned
        .split(/[,·]|이나|또는|및|그리고/)
        .map((piece) => piece.trim())
        .filter((piece) => piece.length >= 2)
        .forEach((piece) => push(piece, { kind: 'lead' }));
    });
  });

  // 문서 빈도(IDF) 기반 가중치 — 흔한 단어의 영향력을 줄인다.
  const df = new Map();
  stmts.forEach((st) => {
    new Set(st.tokens).forEach((t) => df.set(t, (df.get(t) || 0) + 1));
  });
  const weightOf = (token) => {
    const d = df.get(token) || 1;
    let idf = 1;
    if (d > 9) idf = 0.3;
    else if (d > 6) idf = 0.45;
    else if (d > 4) idf = 0.6;
    else if (d > 2) idf = 0.8;
    else if (d > 1) idf = 0.9;
    return (token.length >= 2 ? 1 : 0.5) * idf;
  };

  return { stmts, df, weightOf };
}

// 질문↔서술 양방향 어휘 겹침 + 문자 바이그램 유사도
function matchScore(qTokens, qBig, qSet, model, stmt, qPrefix) {
  const stmtSet = new Set(stmt.tokens);
  const stmtPref = stmt.pref || prefixSet(stmt.tokens);
  const qPref = qPrefix || prefixSet(qTokens);
  // 한국어 어미 변화(고장/고장난, 사라/사라진)를 흡수하기 위해 앞 2글자 일치도 인정한다.
  const hitInStmt = (t) => stmtSet.has(t) || (t.length >= 2 && stmtPref.has(t.slice(0, 2)));
  const hitInQ = (t) => qSet.has(t) || (t.length >= 2 && qPref.has(t.slice(0, 2)));

  let qW = 0;
  let qH = 0;
  let matched = 0;
  for (const t of qTokens) {
    const w = model.weightOf(t);
    qW += w;
    if (hitInStmt(t)) {
      qH += w;
      matched += 1;
    }
  }
  const qCov = qW ? qH / qW : 0;

  let sW = 0;
  let sH = 0;
  for (const t of stmt.tokens) {
    const w = model.weightOf(t);
    sW += w;
    if (hitInQ(t)) sH += w;
  }
  const sCov = sW ? sH / sW : 0;

  const diceScore = dice(qBig, stmt.big);
  const score = 0.6 * qCov + 0.25 * Math.min(1, sCov * 0.9) + 0.15 * diceScore;
  return { score, matched, qCov, sCov };
}

const STRONG = 0.5;
const PARTIAL = 0.33;

function bestStatement(ctx, filter) {
  let best = null;
  for (const st of ctx.model.stmts) {
    if (filter && !filter(st)) continue;
    const m = matchScore(ctx.qTokens, ctx.qBig, ctx.qSet, ctx.model, st, ctx.qPrefix);
    if (m.matched < 1) continue;
    if (!best || m.score > best.score) {
      best = { stmt: st, score: m.score, matched: m.matched, qCov: m.qCov, sCov: m.sCov };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// 3. ANSWER ENGINE
// ---------------------------------------------------------------------------
const OPEN_ENDED = /(왜|어째서|어떻게|이유|방법|알려|설명|궁금)/;

function explanationFor(kind, answerType, clueTitle) {
  const tail = clueTitle ? ` 단서 「${clueTitle}」이(가) 단서 목록에 추가되었습니다.` : '';
  switch (answerType) {
    case '예':
      if (kind === 'clue') return `예. 확인되지 않던 단서가 이 질문으로 드러났습니다.${tail}`;
      if (kind === 'lead') return '예. 다만 그 부분은 사건의 핵심 원인과는 다른 층위입니다.';
      if (kind === 'scene') return `예. 현장 기록상 그 점은 사실입니다.${tail}`;
      return `예. 사건 기록상 그 점은 사실로 확인됩니다.${tail}`;
    case '아니요':
      return kind === 'lead'
        ? '아니요. 그 방향은 사건 기록과 어긋납니다. 다른 축을 살펴보세요.'
        : '아니요. 사건 기록은 그 반대를 가리킵니다.';
    case '상관없음':
      return '상관없음. 사건의 진실과 직접 관계없는 요소입니다.';
    case '질문 구체화 필요':
      return '질문 구체화 필요. 인물·사물·시점 중 하나를 명시해 예/아니요로 답할 수 있게 해 주세요.';
    default:
      return '판단할 수 없음. 사건 기록에 그 내용이 없어 확정할 수 없습니다.';
  }
}

function makeCtx(caseData, questionText) {
  const q = String(questionText || '').trim();
  const qTokens = tokenize(q);
  const qSet = new Set(qTokens);
  return {
    q,
    qTokens,
    qBig: bigrams(q),
    qSet,
    qPrefix: prefixSet(qTokens),
    model: buildModel(caseData),
  };
}

function pickClueToUnlock(caseData, ctx, lockedSet, best, unlocked) {
  const lockedClues = (caseData.clues || []).filter(
    (c) => !c.initiallyUnlocked && !lockedSet.has(c.id) && !unlocked.includes(c.id)
  );
  if (!lockedClues.length) return null;

  let bestClue = null;
  for (const clue of lockedClues) {
    const stmt = ctx.model.stmts.find((s) => s.kind === 'clue' && s.clueId === clue.id);
    const m = stmt ? matchScore(ctx.qTokens, ctx.qBig, ctx.qSet, ctx.model, stmt, ctx.qPrefix) : { score: 0 };
    const kw = (clue.unlockKeywords || []).map(normalizeText).filter(Boolean);
    const kwHit = kw.filter((k) => ctx.qSet.has(k) || [...ctx.qSet].some((t) => t.includes(k) || k.includes(t))).length;
    const direct = best && best.stmt.clueId === clue.id ? 1 : 0;
    const linkedToFact = best && best.stmt.factId
      ? ((caseData.coreFacts || []).find((f) => f.id === best.stmt.factId) || {}).relatedClueId === clue.id
      : false;
    const score = (direct ? 0.42 : 0)
      + (linkedToFact ? 0.3 : 0)
      + m.score * 0.32
      + Math.min(1, kwHit / 2) * 0.3;
    if (!bestClue || score > bestClue.score) bestClue = { clue, score };
  }
  return bestClue && bestClue.score >= 0.36 ? bestClue.clue : null;
}

export const LocalEngine = {
  answerQuestion(caseData, questionText, qaHistory, discoveredFactIds, unlockedClueIds) {
    const ctx = makeCtx(caseData, questionText);
    const discovered = Array.isArray(discoveredFactIds) ? discoveredFactIds.slice() : [];
    const unlocked = Array.isArray(unlockedClueIds) ? unlockedClueIds.slice() : [];

    const vague = {
      answerType: '질문 구체화 필요',
      explanation: explanationFor('fact', '질문 구체화 필요'),
      newlyRevealedFactIds: [],
      unlockedClueId: '',
    };

    if (ctx.q.length < 3 || ctx.qTokens.length === 0) return vague;

    const best = bestStatement(ctx);
    const negInQuestion = polarityOf(ctx.q) === 'neg';

    // 사건 어휘와 전혀 겹치지 않는 질문
    if (!best || best.score < PARTIAL) {
      const anyOverlap = ctx.model.stmts.some((st) => {
        const set = new Set(st.tokens);
        return ctx.qTokens.some((t) => set.has(t));
      });
      if (!anyOverlap) {
        if (OPEN_ENDED.test(ctx.q)) return vague;
        return {
          answerType: '상관없음',
          explanation: explanationFor('fact', '상관없음'),
          newlyRevealedFactIds: [],
          unlockedClueId: '',
        };
      }
      if (OPEN_ENDED.test(ctx.q)) return vague;
      return {
        answerType: '판단할 수 없음',
        explanation: explanationFor('fact', '판단할 수 없음'),
        newlyRevealedFactIds: [],
        unlockedClueId: '',
      };
    }

    let answerType;
    if (best.stmt.kind === 'lead') {
      answerType = best.score >= 0.42 ? '아니요' : '판단할 수 없음';
    } else if (best.score >= STRONG) {
      answerType = (best.stmt.polarity === 'neg') === negInQuestion ? '예' : '아니요';
    } else if (OPEN_ENDED.test(ctx.q)) {
      return vague;
    } else if (best.score >= STRONG - 0.06) {
      answerType = best.stmt.polarity === 'neg' ? '아니요' : '예';
    } else {
      return {
        answerType: '판단할 수 없음',
        explanation: explanationFor(best.stmt.kind, '판단할 수 없음'),
        newlyRevealedFactIds: [],
        unlockedClueId: '',
      };
    }

    // 밝혀진 사실 — 최적 서술문 + 질문이 직접 겨냥한 다른 핵심 사실(최대 2개)
    const revealed = [];
    if (best.stmt.factId && best.score >= 0.4 && !discovered.includes(best.stmt.factId)) {
      revealed.push(best.stmt.factId);
    }
    (caseData.coreFacts || []).forEach((f) => {
      if (revealed.length >= 2) return;
      if (discovered.includes(f.id) || revealed.indexOf(f.id) >= 0) return;
      const st = ctx.model.stmts.find((s) => s.kind === 'fact' && s.factId === f.id);
      if (!st) return;
      const m = matchScore(ctx.qTokens, ctx.qBig, ctx.qSet, ctx.model, st, ctx.qPrefix);
      if (m.score >= 0.58) revealed.push(f.id);
    });

    // 단서 해금 (아직 잠긴 단서 중 질문과 가장 잘 맞는 하나)
    let unlockedClueId = '';
    let clueTitle = '';
    if (answerType === '예' || answerType === '아니요') {
      const clue = pickClueToUnlock(caseData, ctx, new Set(unlocked), best, unlocked);
      if (clue) {
        unlockedClueId = clue.id;
        clueTitle = clue.title;
        (caseData.coreFacts || []).forEach((f) => {
          if (f.relatedClueId === clue.id && !discovered.includes(f.id) && revealed.indexOf(f.id) < 0) {
            revealed.push(f.id);
          }
        });
      }
    }

    return {
      answerType,
      explanation: explanationFor(best.stmt.kind, answerType, clueTitle),
      newlyRevealedFactIds: revealed,
      unlockedClueId,
    };
  },

  // -------------------------------------------------------------------------
  // SOLUTION EVALUATOR — 사건 자체의 진실 문장을 기준선으로 자기보정한다.
  // -------------------------------------------------------------------------
  evaluateSolution(caseData, submittedAnswer) {
    const answer = String(submittedAnswer || '');
    const ansTokens = tokenize(answer);
    const ansSet = new Set(ansTokens);
    const ansBig = bigrams(answer);
    const model = buildModel(caseData);

    const facts = caseData.coreFacts || [];
    const required = facts.filter((f) => f.required);
    const optional = facts.filter((f) => !f.required);

    const factTokens = (fact) => tokenize(fact.description).filter((t) => (model.df.get(t) || 0) <= 9);

    const coverage = (tokens, set) => {
      if (!tokens.length) return 0;
      let total = 0;
      let hit = 0;
      for (const t of tokens) {
        const w = model.weightOf(t);
        total += w;
        if (set.has(t) || [...set].some((a) => a.includes(t) || t.includes(a))) hit += w;
      }
      return total ? hit / total : 0;
    };

    const factHit = (fact, set) => {
      const toks = factTokens(fact);
      if (!toks.length) return Math.min(1, dice(ansBig, bigrams(fact.description)) * 1.4);
      return Math.min(1, coverage(toks, set) / 0.6);
    };

    const solutionTokens = new Set(tokenize(caseData.privateSolution || ''));
    const keyTokens = [...solutionTokens]
      .filter((t) => (model.df.get(t) || 0) <= 10)
      .sort((a, b) => model.weightOf(b) - model.weightOf(a))
      .slice(0, 12);

    // 기준선: 사건의 진실 문장 자신이 필수 사실을 얼마나 덮는가
    let selfSum = 0;
    let selfWeight = 0;
    required.forEach((f) => { selfSum += factHit(f, solutionTokens); selfWeight += 1; });
    optional.forEach((f) => { selfSum += factHit(f, solutionTokens) * 0.4; selfWeight += 0.4; });
    const selfRatio = selfWeight ? selfSum / selfWeight : 0;

    let reqSum = 0;
    let reqWeight = 0;
    const matchedFactIds = [];
    required.forEach((f) => {
      const s = factHit(f, ansSet);
      if (s >= 0.5) matchedFactIds.push(f.id);
      reqSum += s;
      reqWeight += 1;
    });
    optional.forEach((f) => {
      const s = factHit(f, ansSet);
      if (s >= 0.5) matchedFactIds.push(f.id);
      reqSum += s;
      reqWeight += 0.4;
    });

    const rawFactRatio = reqWeight ? reqSum / reqWeight : 0;
    const factRatio = selfRatio > 0.4
      ? Math.min(1, rawFactRatio / (selfRatio * 0.9))
      : Math.min(1, rawFactRatio);

    let solHit = 0;
    keyTokens.forEach((t) => {
      if (ansSet.has(t) || [...ansSet].some((a) => a.includes(t) || t.includes(a))) solHit += 1;
    });
    const solRatio = keyTokens.length ? solHit / keyTokens.length : 0;

    const completionRatio = Math.round(
      Math.max(0, Math.min(100, (factRatio * 0.6 + solRatio * 0.4) * 100))
    );

    // 핵심 축(가장 무거운 키워드 2개 이상)이 없으면 정답으로 인정하지 않는다.
    const gatePassed = solHit >= Math.min(2, Math.max(1, keyTokens.length));

    let verdict;
    if (completionRatio >= 62 && factRatio >= 0.6 && gatePassed) verdict = '정답';
    else if (completionRatio >= 26 || factRatio >= 0.3) verdict = '부분 정답';
    else verdict = '오답';

    const missingFacts = required.filter((f) => !matchedFactIds.includes(f.id));
    const missingClues = [];
    missingFacts.forEach((f) => {
      const clue = (caseData.clues || []).find((c) => c.id === f.relatedClueId);
      if (clue && !missingClues.some((c) => c.id === clue.id)) missingClues.push(clue);
    });

    let feedback;
    if (verdict === '정답') {
      feedback = '핵심 원인과 필수 사실을 모두 짚어냈습니다. 사건이 해결되었습니다.';
    } else if (verdict === '부분 정답') {
      const parts = [`진실에 ${completionRatio}% 근접했습니다.`];
      if (missingClues.length) {
        parts.push(`아직 확인하지 않은 단서가 있습니다: ${missingClues.slice(0, 2).map((c) => `「${c.title}」`).join(', ')}.`);
      }
      if (missingFacts.length) {
        parts.push('빠진 고리는 "무엇이 원인이었는지 + 어떤 물건이나 조건이 결정적이었는지"입니다.');
      }
      feedback = parts.join(' ');
    } else {
      feedback = `진실 근접도 ${completionRatio}%. 사건의 인물·사물·시간 중 어느 축에서 모순이 생겼는지 다시 확인해 보세요.${
        missingClues.length ? ` 미확인 단서: ${missingClues.slice(0, 2).map((c) => `「${c.title}」`).join(', ')}.` : ''
      }`;
    }

    return { verdict, matchedFactIds, feedback, completionRatio };
  },

  // -------------------------------------------------------------------------
  // NOTE ASSISTANT (스포일러 없는 방향 제시)
  // -------------------------------------------------------------------------
  adviseFromNotes(caseData, notesText, qaHistory, discoveredFactIds) {
    const discovered = Array.isArray(discoveredFactIds) ? discoveredFactIds : [];
    const facts = caseData.coreFacts || [];
    const remaining = facts.filter((f) => f.required && !discovered.includes(f.id));
    const asked = (qaHistory || []).length;

    const angles = [];
    remaining.forEach((f) => {
      const clue = (caseData.clues || []).find((c) => c.id === f.relatedClueId);
      if (clue && clue.roleInDeduction) angles.push(clue.roleInDeduction);
    });
    const uniqueAngles = [...new Set(angles)].slice(0, 2);

    const first = asked === 0
      ? '아직 질문 기록이 없습니다. 인물의 신체·소지품·시간 순서 중 하나를 골라 예/아니요 질문부터 시작해 보세요.'
      : `지금까지 ${asked}번의 질문으로 ${discovered.length}개의 핵심 사실을 확인했습니다.`;

    const second = uniqueAngles.length
      ? `아직 풀리지 않은 축은 "${uniqueAngles.join('", "')}"입니다. 이 축을 직접 겨냥한 질문을 던져 보세요.`
      : '필수 사실은 거의 드러났습니다. 이제 각 사실을 하나의 원인으로 연결해 정답을 정리해 보세요.';

    const third = notesText && notesText.trim().length > 10
      ? '노트에 적은 가설 중 사건 기록과 어긋나는 부분이 있는지 한 번 더 대조해 보세요.'
      : '추리 노트에 "원인 → 결과"를 한 줄씩 적어 두면 빠진 고리가 눈에 띕니다.';

    return {
      advice: `${first} ${second} ${third}`,
      suggestedAngle: uniqueAngles[0] || '지금까지 확인한 사실들을 하나의 인과관계로 연결하기',
    };
  },

  // -------------------------------------------------------------------------
  // CASE NARRATOR (해결 해설)
  // -------------------------------------------------------------------------
  narrateResolution(caseData, qaHistory, submittedAnswer) {
    const timeline = (caseData.timeline || []).slice(0, 6);
    const asked = (qaHistory || []).length;
    const solution = String(caseData.privateSolution || '').trim();
    const ideas = [];

    ideas.push(`당신은 「${caseData.title}」의 진실에 도달했습니다.`);
    if (solution) ideas.push(solution);
    if (timeline.length) {
      ideas.push(`사건은 ${timeline.join(' → ')}의 순서로 진행되었습니다.`);
    }
    ideas.push(
      asked > 0
        ? `${asked}번의 질문으로 흩어진 단서를 하나의 원인으로 묶어낸 추리였습니다.`
        : '첫 질문 없이도 단서만으로 진실을 꿰뚫어 본 추리였습니다.'
    );

    return { narrative: ideas.join(' ') };
  },
};

export default LocalEngine;
