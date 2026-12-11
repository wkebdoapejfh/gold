// ============================================================================
// STORE — 익명 자동 로그인 · Firebase Realtime Database REST 어댑터 · 로컬 캐시
// ----------------------------------------------------------------------------
// · 계정: localStorage 기반 영구 uid(detective_xxxxxxxx) + 닉네임 (가입/인증 불필요)
// · 동기화: RTDB REST(GET/PUT/PATCH/DELETE/POST) + 1.8초 폴링
// · 경로: the-last-clue/rooms/{code}, /users/{uid}, /leaderboard/{uid}
//   (기존 '한국어 단어 퀴즈'의 scores.json 과 충돌하지 않도록 하위 경로만 사용)
// · 네트워크가 없거나 DB 규칙이 막혀 있어도 싱글 플레이는 로컬 캐시로 계속된다.
// ============================================================================

const RTDB_BASE = 'https://hjng-fe376-default-rtdb.firebaseio.com/the-last-clue';
const IDENTITY_KEY = 'tlc_identity_v1';
const CACHE_KEY = 'tlc_cache_v1';
const LAST_ROOM_KEY = 'tlc_last_room_v1';
const POLL_MS = 1800;
const REQUEST_TIMEOUT_MS = 8000;

// ---------------------------------------------------------------------------
// 1. localStorage helpers (프라이빗 모드 등에서도 죽지 않게 항상 try/catch)
// ---------------------------------------------------------------------------
function lsGet(key, fallback) {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    return JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function lsSet(key, value) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    // 저장 실패는 무시 — 세션 내에서만 유지
  }
}

function lsDel(key) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch (e) {
    // ignore
  }
}

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

function randomKey(len) {
  let out = '';
  for (let i = 0; i < len; i++) out += ID_CHARS[Math.floor(Math.random() * ID_CHARS.length)];
  return out;
}

// ---------------------------------------------------------------------------
// 2. IDENTITY (익명 자동 로그인)
// ---------------------------------------------------------------------------
export const Identity = {
  load() {
    const saved = lsGet(IDENTITY_KEY, null);
    if (saved && saved.uid) return saved;
    const created = {
      uid: `detective_${randomKey(10)}`,
      nickname: '',
      avatarId: 'av1',
      createdAt: Date.now(),
    };
    lsSet(IDENTITY_KEY, created);
    return created;
  },

  save(patch) {
    const current = Identity.load();
    const next = { ...current, ...patch };
    lsSet(IDENTITY_KEY, next);
    return next;
  },

  getNickname() {
    return (Identity.load().nickname || '').trim();
  },

  hasNickname() {
    return Identity.getNickname().length > 0;
  },

  defaultNickname(uid) {
    return `탐정_${String(uid || '').slice(-4).toUpperCase()}`;
  },
};

// ---------------------------------------------------------------------------
// 3. LOCAL CACHE (오프라인/규칙 차단 시 폴백)
// ---------------------------------------------------------------------------
const emptyCache = () => ({
  profile: null,           // { nickname, avatarId, totalScore, solvedCount, expertSolved, multiSolved }
  codex: {},               // { caseId: {...} }
  achievements: [],        // [id]
  history: [],             // [{ id, title, score, ... }]
  notes: {},               // { caseId: text }
});

export const Cache = {
  read(uid) {
    const all = lsGet(CACHE_KEY, {}) || {};
    return { ...emptyCache(), ...(all[uid] || {}) };
  },
  write(uid, patch) {
    const all = lsGet(CACHE_KEY, {}) || {};
    all[uid] = { ...Cache.read(uid), ...patch };
    lsSet(CACHE_KEY, all);
    return all[uid];
  },
  clear() {
    lsDel(CACHE_KEY);
  },
};

// ---------------------------------------------------------------------------
// 4. RTDB REST TRANSPORT
// ---------------------------------------------------------------------------
function rtdbURL(path) {
  const clean = String(path || '').replace(/^\/+/, '');
  return `${RTDB_BASE}/${clean}.json`;
}

async function request(path, { method = 'GET', body } = {}) {
  if (typeof fetch === 'undefined') throw new Error('fetch unavailable');
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
  try {
    const res = await fetch(rtdbURL(path), {
      method,
      cache: 'no-store',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller ? controller.signal : undefined,
    });
    if (!res.ok) throw new Error(`RTDB ${res.status}`);
    const text = await res.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch (e) {
      return null;
    }
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const rtdbGet = (path) => request(path);
const rtdbPut = (path, value) => request(path, { method: 'PUT', body: value });
const rtdbPatch = (path, value) => request(path, { method: 'PATCH', body: value });
const rtdbDelete = (path) => request(path, { method: 'DELETE' });
const rtdbPost = (path, value) => request(path, { method: 'POST', body: value });

// RTDB 는 빈 배열/빈 객체를 저장하지 않는다 → 읽을 때 항상 배열로 정규화한다.
// 키 기반 맵({uid: {...}}, {clueId: true})은 __key 를 붙여 원래 키를 잃지 않게 한다.
function toArray(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter((v) => v !== null && v !== undefined);
  if (typeof value === 'object') {
    return Object.keys(value)
      .map((k) => {
        const v = value[k];
        if (v && typeof v === 'object') return { __key: k, ...v };
        return { __key: k, value: v };
      })
      .filter((v) => v !== null && v !== undefined);
  }
  return [];
}

function stripKey(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const { __key, ...rest } = obj;
  return rest;
}

export const RoomStatus = { WAITING: 'waiting', PLAYING: 'playing', SOLVED: 'solved' };

// ---------------------------------------------------------------------------
// 5. ROOM NORMALIZATION / SERIALIZATION
// ---------------------------------------------------------------------------
export function normalizeRoom(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const members = toArray(raw.members)
    .map(stripKey)
    .filter((m) => m && m.uid)
    .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0))
    .map((m) => {
      const lastSeen = m.lastSeen || m.joinedAt || 0;
      return {
        uid: m.uid,
        nickname: m.nickname || '탐정',
        avatarId: m.avatarId || 'av1',
        ready: !!m.ready,
        online: m.uid === raw.hostUid ? true : Date.now() - lastSeen < 75000,
        questionCount: m.questionCount || 0,
        joinedAt: m.joinedAt || 0,
        lastSeen,
      };
    });

  const qaList = toArray(raw.qaList)
    .map(stripKey)
    .filter((q) => q && q.id)
    .sort((a, b) => (a._order || 0) - (b._order || 0))
    .map((q) => {
      const { _order, ...rest } = q;
      return rest;
    });

  const proposals = toArray(raw.answerProposals)
    .map(stripKey)
    .filter((p) => p && p.id)
    .sort((a, b) => (a._order || 0) - (b._order || 0))
    .map((p) => {
      const { _order, ...rest } = p;
      return rest;
    });

  const usedHints = toArray(raw.usedHints)
    .map((v) => (typeof v === 'object' && v ? v.__key : v))
    .map((v) => Number(String(v).replace(/^h/, '')))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
  return {
    code: raw.code || '',
    hostUid: raw.hostUid || '',
    hostName: raw.hostName || '탐정',
    maxPlayers: raw.maxPlayers || 4,
    isPrivate: !!raw.isPrivate,
    status: raw.status || RoomStatus.WAITING,
    caseData: raw.caseData || null,
    members,
    qaList,
    discoveredFactIds: toArray(raw.discoveredFactIds)
      .map((v) => (typeof v === 'object' && v ? v.__key : v))
      .filter(Boolean)
      .map(String),
    unlockedClueIds: toArray(raw.unlockedClueIds)
      .map((v) => (typeof v === 'object' && v ? v.__key : v))
      .filter(Boolean)
      .map(String),
    usedHints,
    sharedNotes: typeof raw.sharedNotes === 'string' ? raw.sharedNotes : '',
    evidenceLinks: toArray(raw.evidenceLinks).map(stripKey).filter((l) => l && l.from && l.to),
    answerProposals: proposals,
    wrongAttempts: raw.wrongAttempts || 0,
    solvedResult: raw.solvedResult || null,
    startedAt: raw.startedAt || 0,
    createdAt: raw.createdAt || 0,
    updatedAt: raw.updatedAt || 0,
  };
}

// 방을 저장할 때: members/qaList/answerProposals 는 키 기반 맵으로 저장해
// 동시에 쓰는 플레이어끼리 서로의 기록을 덮어쓰지 않게 한다.
function serializeRoom(room) {
  const members = {};
  (room.members || []).forEach((m) => {
    members[m.uid] = {
      uid: m.uid,
      nickname: m.nickname,
      avatarId: m.avatarId,
      ready: !!m.ready,
      questionCount: m.questionCount || 0,
      joinedAt: m.joinedAt || Date.now(),
      lastSeen: m.lastSeen || Date.now(),
    };
  });

  const qaList = {};
  (room.qaList || []).forEach((q, i) => {
    qaList[q.id] = { ...q, _order: q._order || Date.now() + i };
  });

  const proposals = {};
  (room.answerProposals || []).forEach((p, i) => {
    proposals[p.id] = { ...p, _order: p._order || Date.now() + i };
  });

  const facts = {};
  (room.discoveredFactIds || []).forEach((id) => { facts[id] = true; });

  const clues = {};
  (room.unlockedClueIds || []).forEach((id) => { clues[id] = true; });

  const hints = {};
  // RTDB 는 숫자 키를 배열로 바꾸므로 'h0' 형태의 키를 쓴다.
  (room.usedHints || []).forEach((idx) => { hints[`h${idx}`] = true; });

  return {
    code: room.code,
    hostUid: room.hostUid,
    hostName: room.hostName,
    maxPlayers: room.maxPlayers,
    isPrivate: !!room.isPrivate,
    status: room.status,
    caseData: room.caseData,
    members,
    qaList,
    discoveredFactIds: facts,
    unlockedClueIds: clues,
    usedHints: hints,
    sharedNotes: room.sharedNotes || '',
    evidenceLinks: room.evidenceLinks || [],
    answerProposals: proposals,
    wrongAttempts: room.wrongAttempts || 0,
    createdAt: room.createdAt || Date.now(),
    updatedAt: Date.now(),
  };
}

// ---------------------------------------------------------------------------
// 6. ROOMS API
// ---------------------------------------------------------------------------
export const Rooms = {
  async get(code) {
    const raw = await rtdbGet(`rooms/${code}`);
    return normalizeRoom(raw);
  },

  async create(room) {
    await rtdbPut(`rooms/${room.code}`, serializeRoom(room));
    return room;
  },

  async remove(code) {
    await rtdbDelete(`rooms/${code}`);
  },

  async patch(code, patch) {
    await rtdbPatch(`rooms/${code}`, { ...patch, updatedAt: Date.now() });
  },

  async setStatus(code, status) {
    await rtdbPatch(`rooms/${code}`, { status, updatedAt: Date.now() });
  },

  async startGame(code) {
    await rtdbPatch(`rooms/${code}`, { status: RoomStatus.PLAYING, startedAt: Date.now(), updatedAt: Date.now() });
  },

  async setSolved(code, solvedResult) {
    await rtdbPatch(`rooms/${code}`, { status: RoomStatus.SOLVED, solvedResult, updatedAt: Date.now() });
  },

  async addMember(code, member) {
    await rtdbPatch(`rooms/${code}/members/${member.uid}`, {
      ...member,
      joinedAt: member.joinedAt || Date.now(),
      lastSeen: Date.now(),
    });
    await rtdbPatch(`rooms/${code}`, { updatedAt: Date.now() });
  },

  async removeMember(code, uid) {
    await rtdbDelete(`rooms/${code}/members/${uid}`);
    await rtdbPatch(`rooms/${code}`, { updatedAt: Date.now() });
  },

  async patchMember(code, uid, patch) {
    await rtdbPatch(`rooms/${code}/members/${uid}`, { ...patch, lastSeen: Date.now() });
  },

  async heartbeat(code, uid) {
    await rtdbPatch(`rooms/${code}/members/${uid}`, { lastSeen: Date.now() });
  },

  async pushQA(code, qa) {
    await rtdbPatch(`rooms/${code}/qaList/${qa.id}`, { ...qa, _order: Date.now() });
    await rtdbPatch(`rooms/${code}`, { updatedAt: Date.now() });
  },

  async setDiscoveredFacts(code, factIds) {
    const map = {};
    (factIds || []).forEach((id) => { map[id] = true; });
    if (Object.keys(map).length) await rtdbPatch(`rooms/${code}/discoveredFactIds`, map);
  },

  async unlockClue(code, clueId) {
    if (!clueId) return;
    await rtdbPut(`rooms/${code}/unlockedClueIds/${clueId}`, true);
  },

  async addHint(code, index) {
    await rtdbPut(`rooms/${code}/usedHints/h${index}`, true);
  },

  async setEvidenceLinks(code, links) {
    await rtdbPatch(`rooms/${code}`, { evidenceLinks: links });
  },

  async setSharedNotes(code, text) {
    await rtdbPatch(`rooms/${code}`, { sharedNotes: text });
  },

  async addProposal(code, proposal) {
    await rtdbPatch(`rooms/${code}/answerProposals/${proposal.id}`, { ...proposal, _order: Date.now() });
  },

  async setWrongAttempts(code, count) {
    await rtdbPatch(`rooms/${code}`, { wrongAttempts: count });
  },

  async setHost(code, hostUid, hostName) {
    await rtdbPatch(`rooms/${code}`, { hostUid, hostName });
  },
};

// ---------------------------------------------------------------------------
// 7. ROOM POLLING (1.8초 간격, 변경이 있을 때만 콜백)
// ---------------------------------------------------------------------------
export function subscribeRoom(code, onData, onError) {
  let stopped = false;
  let timer = null;
  let lastHash = null;
  let missing = 0;

  const tick = async () => {
    if (stopped) return;
    try {
      const raw = await rtdbGet(`rooms/${code}`);
      if (stopped) return;
      if (!raw) {
        missing += 1;
        if (missing >= 2) {
          onData(null);
          stop();
        }
        return;
      }
      missing = 0;
      const room = normalizeRoom(raw);
      const hash = JSON.stringify(room);
      if (hash !== lastHash) {
        lastHash = hash;
        onData(room);
      }
    } catch (err) {
      if (typeof onError === 'function') onError(err);
    }
  };

  const stop = () => {
    stopped = true;
    if (timer) clearInterval(timer);
    timer = null;
  };

  tick();
  timer = setInterval(tick, POLL_MS);
  return stop;
}

// ---------------------------------------------------------------------------
// 8. USER DATA (프로필 / 도감 / 업적 / 전적 / 노트)
// ---------------------------------------------------------------------------
export const Users = {
  async fetchAll(uid) {
    const raw = await rtdbGet(`users/${uid}`);
    const local = Cache.read(uid);
    if (!raw) return local;

    const profile = raw.profile ? { ...local.profile, ...raw.profile } : local.profile;
    const codex = raw.codex ? { ...local.codex, ...raw.codex } : local.codex;
    let achievements = local.achievements;
    if (raw.achievements && Array.isArray(raw.achievements.list)) achievements = raw.achievements.list;
    else if (Array.isArray(raw.achievements)) achievements = raw.achievements;
    const history = raw.history
      ? toArray(raw.history).map(stripKey).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
      : local.history;
    const notes = { ...local.notes };
    if (raw.notes && typeof raw.notes === 'object') {
      Object.keys(raw.notes).forEach((caseId) => {
        const v = raw.notes[caseId];
        if (typeof v === 'string') notes[caseId] = v;
        else if (v && typeof v.text === 'string') notes[caseId] = v.text;
      });
    }

    const merged = { profile, codex, achievements, history, notes };
    Cache.write(uid, merged);
    return merged;
  },

  async saveProfile(uid, patch) {
    const local = Cache.read(uid);
    Cache.write(uid, { profile: { ...(local.profile || {}), ...patch } });
    await rtdbPatch(`users/${uid}/profile`, { ...patch, updatedAt: Date.now() });
  },

  async saveCodexEntry(uid, caseId, entry) {
    const local = Cache.read(uid);
    Cache.write(uid, { codex: { ...local.codex, [caseId]: entry } });
    await rtdbPatch(`users/${uid}/codex/${caseId}`, entry);
  },

  async saveAchievements(uid, list) {
    Cache.write(uid, { achievements: list });
    await rtdbPut(`users/${uid}/achievements`, { list });
  },

  async addHistory(uid, entry) {
    const local = Cache.read(uid);
    const withId = { ...entry, id: entry.id || `h_${Date.now()}_${randomKey(4)}` };
    const history = [withId, ...(local.history || [])].slice(0, 60);
    Cache.write(uid, { history });
    await rtdbPost(`users/${uid}/history`, withId);
    return withId;
  },

  async saveNote(uid, caseId, text) {
    const local = Cache.read(uid);
    Cache.write(uid, { notes: { ...local.notes, [caseId]: text } });
    await rtdbPatch(`users/${uid}/notes/${caseId}`, { text, updatedAt: Date.now() });
  },

  getCachedNote(uid, caseId) {
    const local = Cache.read(uid);
    return local.notes && typeof local.notes[caseId] === 'string' ? local.notes[caseId] : '';
  },

  async fetchNote(uid, caseId) {
    const cached = Users.getCachedNote(uid, caseId);
    try {
      const raw = await rtdbGet(`users/${uid}/notes/${caseId}`);
      if (raw && typeof raw.text === 'string') {
        if (raw.text !== cached) {
          const local = Cache.read(uid);
          Cache.write(uid, { notes: { ...local.notes, [caseId]: raw.text } });
        }
        return raw.text || cached;
      }
      return cached;
    } catch (e) {
      return cached;
    }
  },
};

// ---------------------------------------------------------------------------
// 9. LEADERBOARD
// ---------------------------------------------------------------------------
export const Leaderboard = {
  async list() {
    const raw = await rtdbGet('leaderboard');
    return toArray(raw)
      .map((e) => (typeof e === 'object' ? stripKey(e) : e))
      .filter((e) => e && (e.uid || e.nickname));
  },

  async publish(uid, entry) {
    await rtdbPatch(`leaderboard/${uid}`, { ...entry, updatedAt: Date.now() });
  },
};

// ---------------------------------------------------------------------------
// 10. LAST ROOM (새로고침 후 재접속)
// ---------------------------------------------------------------------------
export const LastRoom = {
  get() {
    const v = lsGet(LAST_ROOM_KEY, '');
    return typeof v === 'string' ? v : '';
  },
  set(code) {
    lsSet(LAST_ROOM_KEY, code || '');
  },
  clear() {
    lsDel(LAST_ROOM_KEY);
  },
};

export default { Identity, Rooms, Users, Leaderboard, Cache, LastRoom, subscribeRoom, normalizeRoom };
