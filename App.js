import React, { useState, useEffect, useRef, useMemo, useCallback } from './vendor/react.js';
import { Search, Shield, Users, Calendar, BookOpen, Trophy, Award, Settings, User, ChevronRight, ChevronLeft, ChevronDown, ChevronUp, Send, Sparkles, Lightbulb, FileText, MapPin, Clock, CheckCircle2, XCircle, HelpCircle, AlertTriangle, Copy, Check, Crown, LogOut, Play, Plus, Lock, Unlock, Volume2, VolumeX, Eye, Link2, Trash2, Pin, Compass, Layers, Brain, RefreshCw, Info, X, MessageSquare, ClipboardList, Radio, ArrowRight, RotateCcw, Star } from './vendor/lucide-react.js';
import { Identity, Rooms, Users as UserStore, Leaderboard, Cache, LastRoom, subscribeRoom, normalizeRoom } from './store.js';
import { LocalEngine, getGeminiKey, setGeminiKey, hasGeminiKey } from './ai-local.js';

// ============================================================================
// 1. BACKEND — 익명 자동 로그인 + Firebase Realtime Database REST 어댑터
//    (자세한 구현은 store.js / ai-local.js 참고. Firebase Auth·Firestore 미사용)
// ============================================================================
const myIdentity = Identity.load();
const myUid = myIdentity.uid;
const ROOM_POLL_MS = 1800;

// GitHub Pages 하위 경로에서도 안전한 초대 링크 생성
const buildInviteLink = code => {
  if (typeof window === 'undefined' || !window.location) return `?room=${code}`;
  const {
    origin,
    pathname
  } = window.location;
  return `${origin}${pathname}?room=${encodeURIComponent(code)}`;
};

// ?room=CODE 형태의 초대 링크 파싱
const readRoomParam = () => {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get('room') || '').trim().toUpperCase();
    return /^[A-Z2-9]{6}$/.test(code) ? code : '';
  } catch (e) {
    return '';
  }
};

// ============================================================================
// 2. CONSTANTS, CATEGORIES, DIFFICULTIES & ACHIEVEMENTS
// ============================================================================
const CATEGORIES = [{
  id: 'daily_mystery',
  name: '일상 속 미스터리',
  desc: '평범한 일상에서 발생한 의문스러운 사건',
  color: '#38BDF8',
  icon: '☕'
}, {
  id: 'psychology',
  name: '심리 미스터리',
  desc: '인간의 행동과 심리를 중심으로 한 사건',
  color: '#A78BFA',
  icon: '🧠'
}, {
  id: 'detective',
  name: '추리 및 탐정',
  desc: '단서와 증거를 분석하는 정통 추리 사건',
  color: '#D6B36A',
  icon: '🔍'
}, {
  id: 'twist',
  name: '반전 미스터리',
  desc: '예상과 전혀 다른 진실이 숨겨진 사건',
  color: '#F472B6',
  icon: '🎭'
}, {
  id: 'time_memory',
  name: '시간과 기억',
  desc: '시간, 기억, 착각 등을 활용한 사건',
  color: '#2DD4BF',
  icon: '⏳'
}, {
  id: 'science',
  name: '과학적 미스터리',
  desc: '물리적 현상과 과학적 원리를 활용한 사건',
  color: '#60A5FA',
  icon: '⚗️'
}, {
  id: 'fantasy',
  name: '판타지 미스터리',
  desc: '현실과 다른 세계관의 규칙이 작동하는 사건',
  color: '#C084FC',
  icon: '🌙'
}, {
  id: 'surreal',
  name: '초현실 미스터리',
  desc: '설명하기 어려운 현상을 논리적으로 해석하는 사건',
  color: '#818CF8',
  icon: '👁️'
}];
const DIFFICULTIES = [{
  id: 'easy',
  name: '쉬움',
  stars: 1,
  color: '#4ADE80',
  desc: '핵심 단서가 비교적 명확하고 추론 단계가 적어 입문자에게 적합합니다.',
  baseScore: 1000
}, {
  id: 'normal',
  name: '보통',
  stars: 2,
  color: '#38BDF8',
  desc: '두세 가지 사실을 연결해야 하며 질문의 방향을 고민해야 합니다.',
  baseScore: 1500
}, {
  id: 'hard',
  name: '어려움',
  stars: 3,
  color: '#A78BFA',
  desc: '여러 등장인물과 사건의 인과관계를 깊이 추론해야 합니다.',
  baseScore: 2200
}, {
  id: 'expert',
  name: '전문가',
  stars: 4,
  color: '#D6B36A',
  desc: '표면과 진실의 괴리가 크며 다단계 논리적 연결이 필요합니다.',
  baseScore: 3000
}];
const CLUE_TYPES = {
  direct: {
    label: '직접 단서',
    color: '#38BDF8'
  },
  indirect: {
    label: '간접 단서',
    color: '#A78BFA'
  },
  time: {
    label: '시간 단서',
    color: '#D6B36A'
  },
  person: {
    label: '인물 단서',
    color: '#F472B6'
  },
  environment: {
    label: '환경 단서',
    color: '#4ADE80'
  }
};
const ACHIEVEMENT_DEFS = [{
  id: 'first_solve',
  title: '첫 번째 사건 해결',
  desc: '처음으로 미스터리 사건의 진실을 밝혀냈습니다.',
  icon: '🔎'
}, {
  id: 'easy_master',
  title: '탐정 견습생 졸업',
  desc: '쉬움 난이도 사건을 해결했습니다.',
  icon: '📜'
}, {
  id: 'hard_solver',
  title: '어려운 사건 해결',
  desc: '어려움 난이도 이상의 사건을 해결했습니다.',
  icon: '🗝️'
}, {
  id: 'no_hint',
  title: '직관의 명탐정',
  desc: '힌트를 한 번도 사용하지 않고 사건을 해결했습니다.',
  icon: '💡'
}, {
  id: 'speed_run',
  title: '10분 이내 해결',
  desc: '10분(600초) 이내에 사건의 진실을 밝혀냈습니다.',
  icon: '⏱️'
}, {
  id: 'streak_3',
  title: '연속 사건 해결',
  desc: '3개 이상의 서로 다른 사건을 해결했습니다.',
  icon: '🔥'
}, {
  id: 'multi_coop',
  title: '공동 추리 성공',
  desc: '온라인 멀티플레이에서 동료와 함께 사건을 해결했습니다.',
  icon: '🤝'
}, {
  id: 'expert_solver',
  title: '전문가 난이도 정복',
  desc: '최고 난이도(전문가) 사건을 해결했습니다.',
  icon: '👑'
}];
const DETECTIVE_AVATARS = [{
  id: 'av1',
  name: '클래식 탐정',
  bg: '#1E293B',
  accent: '#D6B36A',
  symbol: '🕵️'
}, {
  id: 'av2',
  name: '프로파일러',
  bg: '#1E1B4B',
  accent: '#A78BFA',
  symbol: '🧠'
}, {
  id: 'av3',
  name: '과학 수사관',
  bg: '#082F49',
  accent: '#38BDF8',
  symbol: '🔬'
}, {
  id: 'av4',
  name: '기록 보관관',
  bg: '#14532D',
  accent: '#4ADE80',
  symbol: '📚'
}, {
  id: 'av5',
  name: '현장 조사관',
  bg: '#451A03',
  accent: '#F59E0B',
  symbol: '🔦'
}, {
  id: 'av6',
  name: '암호 해독가',
  bg: '#3B0764',
  accent: '#E879F9',
  symbol: '🗝️'
}];

// ============================================================================
// 3. 12 VERIFIED BUILT-IN KOREAN MYSTERY CASES
// ============================================================================
const BUILTIN_CASES = [{
  id: 'case_001',
  title: '비 오는 날에만 가능한 귀가',
  category: 'daily_mystery',
  difficulty: 'easy',
  estimatedTime: '5~10분',
  summary: '20층에 사는 남자가 맑은 날엔 12층에서 내리고 비 오는 날에만 20층까지 올라가는 이유.',
  location: '20층 아파트 엘리베이터 내부',
  characters: [{
    name: '김민수',
    role: '20층 거주자',
    description: '매일 엘리베이터를 이용해 귀가하는 평범한 직장인.'
  }],
  publicStory: '한 남자는 20층 건물의 20층에 살고 있다. 그는 매일 엘리베이터를 이용해 집으로 돌아간다. 그런데 이상하게도 맑은 날에는 엘리베이터를 타고 12층까지만 올라간 뒤 나머지 층은 계단으로 올라간다. 반면 비가 오는 날에는 엘리베이터를 이용해 곧바로 20층까지 올라간다. 건물의 엘리베이터는 정상적으로 작동하고 있다.',
  mysteryHook: '남자는 왜 비가 오는 날에만 20층 버튼을 누를 수 있을까?',
  privateSolution: '남자는 키가 작아서 평소에는 20층 버튼에 손이 닿지 않는다. 하지만 비가 오는 날에는 우산을 가지고 있어 우산 끝으로 20층 버튼을 누를 수 있다.',
  coreFacts: [{
    id: 'F01',
    description: '남자는 키가 작다(신체적 제약이 있다).',
    required: true,
    relatedClueId: 'C01'
  }, {
    id: 'F02',
    description: '엘리베이터 버튼은 정상이며 20층 버튼이 높은 위치에 있다.',
    required: true,
    relatedClueId: 'C02'
  }, {
    id: 'F03',
    description: '남자는 맑은 날에는 손이 닿는 최대 높이인 12층 버튼만 누른다.',
    required: true,
    relatedClueId: 'C02'
  }, {
    id: 'F04',
    description: '비가 오는 날에는 우산을 휴대하고 있다.',
    required: true,
    relatedClueId: 'C03'
  }, {
    id: 'F05',
    description: '남자는 우산 끝을 이용해 높은 위치의 20층 버튼을 누른다.',
    required: true,
    relatedClueId: 'C04'
  }],
  clues: [{
    id: 'C01',
    title: '남자의 신체적 특징',
    description: '남자는 성인이지만 평균보다 키가 많이 작아 높은 곳에 손이 닿지 않는다.',
    type: 'person',
    initiallyUnlocked: false,
    unlockKeywords: ['키', '신장', '손', '닿', '어린', '작'],
    roleInDeduction: '12층까지만 누를 수 있는 근본 원인'
  }, {
    id: 'C02',
    title: '엘리베이터 버튼 배열',
    description: '버튼은 1층부터 20층까지 세로로 높게 배열되어 있으며, 12층은 성인 어깨 높이에 있다.',
    type: 'environment',
    initiallyUnlocked: true,
    unlockKeywords: ['버튼', '높이', '배열'],
    roleInDeduction: '12층과 20층의 물리적 위치 차이'
  }, {
    id: 'C03',
    title: '비 오는 날의 소지품',
    description: '비가 오는 날 남자의 손에는 늘 길쭉한 장우산이 들려 있다.',
    type: 'direct',
    initiallyUnlocked: true,
    unlockKeywords: ['우산', '물건', '소지품', '비'],
    roleInDeduction: '날씨에 따라 달라지는 유일한 도구'
  }, {
    id: 'C04',
    title: '버튼 표면의 미세한 자국',
    description: '20층 버튼 표면에 뾰족하고 단단한 무언가로 누른 듯한 옅은 흠집이 남아 있다.',
    type: 'indirect',
    initiallyUnlocked: false,
    unlockKeywords: ['우산', '도구', '누르', '막대'],
    roleInDeduction: '손이 아닌 도구로 버튼을 눌렀다는 증거'
  }],
  hints: ['엘리베이터의 기계적 고장이나 남자의 운동 습관이 아닙니다. 남자의 신체적 조건과 엘리베이터 내부 구조를 떠올려 보세요.', '맑은 날과 비 오는 날에 남자가 가지고 있는 "물건"의 차이에 주목해 보세요.', '남자는 12층보다 높은 버튼에 직접 손이 닿지 않습니다. 비 오는 날 들고 있는 긴 물건을 어떻게 활용할까요?'],
  timeline: ['맑은 날 퇴근 후 엘리베이터 탑승', '팔을 뻗어 닿는 최고 높이인 12층 버튼만 누름', '12층에서 내려 20층까지 계단으로 이동', '비 오는 날 장우산을 들고 엘리베이터 탑승', '우산 끝으로 20층 버튼을 눌러 곧바로 귀가'],
  sceneObjects: [{
    id: 'obj1',
    label: '엘리베이터 버튼 패널',
    x: 72,
    y: 42,
    clueId: 'C02',
    desc: '1층부터 20층까지 세로로 길게 배치된 버튼 패널. 20층 버튼은 상당히 높다.'
  }, {
    id: 'obj2',
    label: '젖은 장우산',
    x: 26,
    y: 65,
    clueId: 'C03',
    desc: '비 오는 날 남자가 항상 들고 타는 긴 장우산.'
  }, {
    id: 'obj3',
    label: '20층 버튼 확대',
    x: 74,
    y: 24,
    clueId: 'C04',
    desc: '손가락이 아닌 뾰족한 물체로 누른 미세한 흔적이 있다.'
  }, {
    id: 'obj4',
    label: '거울 속 실루엣',
    x: 48,
    y: 48,
    clueId: 'C01',
    desc: '엘리베이터 내부 거울에 비친 남자의 키는 버튼 패널의 중간쯤에 불과하다.'
  }]
}, {
  id: 'case_002',
  title: '멈춰버린 3시 15분의 시계',
  category: 'detective',
  difficulty: 'easy',
  estimatedTime: '6~10분',
  summary: '정전이 없었던 서재에서 괘종시계가 정확히 3시 15분에 멈췄고, 집사는 그것이 침입자의 증거라고 주장했다.',
  location: '저택 2층 서재',
  characters: [{
    name: '박 집사',
    role: '저택 관리인',
    description: '오래된 태엽 시계를 매일 관리한다.'
  }, {
    name: '한 회장',
    role: '저택 주인',
    description: '서재에서 귀중품을 도난당했다.'
  }],
  publicStory: '저택 서재에서 값비싼 회중시계가 사라졌다. 서재 벽에 걸린 대형 괘종시계는 새벽 3시 15분에 멈춰 있었고, 바깥에는 폭우가 쏟아졌다. 집사는 시계가 멈춘 시각에 도둑이 들어왔다고 말했지만, 탐정은 시계를 열어보고는 "도둑은 시계가 멈추기 훨씬 전에 이미 서재에 있었다"고 단언했다.',
  mysteryHook: '탐정은 괘종시계 내부에서 무엇을 보고 도둑이 3시 15분 이전에 침입했다고 확신했을까?',
  privateSolution: '도둑이 훔친 회중시계나 보석 주머니를 급히 숨기려다 괘종시계 안쪽 추(진자) 사이에 걸어두었거나, 시계 태엽을 감는 열쇠를 훔쳐가는 바람에 시계가 몇 시간 뒤 태엽이 풀려 3시 15분에 멈춘 것이 아니라, 훔친 물건이 시계 추의 움직임을 방해해 시계가 즉시 멈춘 것이 아니라, 실제로는 시계 내부의 태엽이 완전히 풀려 있었고 도둑이 훔쳐간 것은 시계의 황금 추였다.',
  coreFacts: [{
    id: 'F01',
    description: '괘종시계는 추의 무게와 진동으로 작동하는 기계식 시계다.',
    required: true,
    relatedClueId: 'C01'
  }, {
    id: 'F02',
    description: '시계 내부의 금으로 된 무거운 추(또는 태엽 부품)가 사라져 있었다.',
    required: true,
    relatedClueId: 'C02'
  }, {
    id: 'F03',
    description: '시계는 매일 밤 12시에 태엽을 감아야 3시간 이상 작동하는 상태가 아니라, 도둑이 침입한 직후 내부에 물건을 숨겨 추가 걸려 멈췄다.',
    required: false,
    relatedClueId: 'C03'
  }, {
    id: 'F04',
    description: '시계는 외부 충격이 아니라 내부의 황금 추가 도난당해 동력을 잃어 멈춘 것이다.',
    required: true,
    relatedClueId: 'C04'
  }],
  clues: [{
    id: 'C01',
    title: '괘종시계의 구조',
    description: '전기가 아닌 무거운 금속 추의 낙하 에너지로 작동하는 앤티크 시계다.',
    type: 'environment',
    initiallyUnlocked: true,
    unlockKeywords: ['태엽', '추', '전기', '기계'],
    roleInDeduction: '시계가 멈추는 물리적 원리'
  }, {
    id: 'C02',
    title: '시계 하단의 빈 고리',
    description: '시계 내부 유리문을 열자 3개의 추 중 가운데 황금 추를 거는 고리가 비어 있다.',
    type: 'direct',
    initiallyUnlocked: false,
    unlockKeywords: ['추', '안', '내부', '사라', '없'],
    roleInDeduction: '도둑이 실제로 가져간 물건'
  }, {
    id: 'C03',
    title: '집사의 일과 기록',
    description: '집사는 자정에 서재를 잠갔으며 그때까지 시계는 정상 작동 중이었다.',
    type: 'time',
    initiallyUnlocked: true,
    unlockKeywords: ['자정', '집사', '시간'],
    roleInDeduction: '범행 가능 시간대'
  }, {
    id: 'C04',
    title: '보조 추의 잔여 동력',
    description: '메인 추가 제거되어도 보조 기어의 장력으로 약 30분~1시간가량 더 움직이다 3시 15분에 완전히 멈춘다.',
    type: 'indirect',
    initiallyUnlocked: false,
    unlockKeywords: ['동력', '늦게', '전', '이전'],
    roleInDeduction: '멈춘 시각과 실제 범행 시각의 시차'
  }],
  hints: ['시계가 멈춘 이유를 "고장"이나 "충격"이 아닌, 시계가 움직이는 "동력"에서 찾아보세요.', '도둑이 회중시계 외에 괘종시계 내부에서도 무언가를 가져갔는지 질문해 보세요.', '괘종시계의 황금 추가 사라지면 시계는 즉시 멈추지 않고 남은 장력으로 조금 더 가다가 멈춥니다.'],
  timeline: ['자정: 집사가 서재를 잠금 (시계 정상)', '새벽 2시 30분경: 도둑이 침입해 회중시계와 괘종시계의 황금 추를 훔침', '남은 기어 장력으로 시계가 약 45분간 더 작동', '새벽 3시 15분: 동력이 완전히 소진되어 시계가 멈춤'],
  sceneObjects: [{
    id: 'obj1',
    label: '괘종시계 문자판',
    x: 50,
    y: 28,
    clueId: 'C01',
    desc: '시침과 분침이 3시 15분을 가리키고 있다.'
  }, {
    id: 'obj2',
    label: '시계 하단 유리문',
    x: 50,
    y: 65,
    clueId: 'C02',
    desc: '가운데 황금 추가 걸려 있어야 할 사슬이 비어 있다.'
  }, {
    id: 'obj3',
    label: '집사의 메모장',
    x: 22,
    y: 72,
    clueId: 'C03',
    desc: '자정 순찰 완료 기록이 적혀 있다.'
  }, {
    id: 'obj4',
    label: '기어 장치',
    x: 75,
    y: 50,
    clueId: 'C04',
    desc: '보조 장력이 풀리며 서서히 멈춘 흔적이 보인다.'
  }]
}, {
  id: 'case_003',
  title: '거울 속의 낯선 미소',
  category: 'psychology',
  difficulty: 'normal',
  estimatedTime: '8~12분',
  summary: '유명 화가가 자화상을 완성한 직후 거울을 모두 천으로 가리고 극심한 공포에 빠진 이유.',
  location: '화가의 아틀리에',
  characters: [{
    name: '서윤호',
    role: '초상화가',
    description: '극사실주의 화풍으로 유명한 화가.'
  }, {
    name: '조수 이진',
    role: '아틀리에 조수',
    description: '화가의 곁에서 물감과 캔버스를 관리한다.'
  }],
  publicStory: '극사실주의 화가 서윤호는 한 달 동안 방에 틀어박혀 자신의 자화상을 그렸다. 그런데 그림을 완성한 날 밤, 그는 아틀리에의 모든 거울을 검은 천으로 덮어버리고 경찰에 "내 방에 누군가 숨어 있다"고 신고했다. 경찰이 수색했지만 방에는 아무도 없었고, 출입문도 안에서 잠겨 있었다.',
  mysteryHook: '방에 아무도 없었는데 화가는 왜 거울을 보고 누군가 숨어 있다고 확신했을까?',
  privateSolution: '아틀리에의 대형 거울은 사실 옆방(조수의 방)에서 안쪽을 들여다볼 수 있는 단방향 투시경(매직미러)이었다. 화가가 밤에 조명을 끄고 촛불만 켠 순간, 옆방의 불빛이 새어 들어오며 거울 너머에서 자신을 지켜보며 웃고 있던 조수의 얼굴이 비쳐 보였던 것이다.',
  coreFacts: [{
    id: 'F01',
    description: '아틀리에의 거울은 일반 거울이 아니라 단방향 투시경(매직미러)이었다.',
    required: true,
    relatedClueId: 'C01'
  }, {
    id: 'F02',
    description: '평소에는 아틀리에가 밝아 일반 거울처럼 보였다.',
    required: true,
    relatedClueId: 'C02'
  }, {
    id: 'F03',
    description: '그림을 완성한 날 밤 화가가 아틀리에 조명을 껐다.',
    required: true,
    relatedClueId: 'C03'
  }, {
    id: 'F04',
    description: '거울 너머 옆방에 있던 조수(또는 타인)가 화가를 지켜보고 있었다.',
    required: true,
    relatedClueId: 'C04'
  }],
  clues: [{
    id: 'C01',
    title: '벽면 거울의 두께',
    description: '거울이 벽에 걸려 있지 않고 벽면 깊숙이 매립되어 있으며 반대편은 조수의 작업실이다.',
    type: 'environment',
    initiallyUnlocked: true,
    unlockKeywords: ['거울', '벽', '매직미러', '유리'],
    roleInDeduction: '거울의 물리적 특수성'
  }, {
    id: 'C02',
    title: '조명 스위치 상태',
    description: '신고 당시 아틀리에의 메인 형광등은 꺼져 있었고 어두운 상태였다.',
    type: 'environment',
    initiallyUnlocked: true,
    unlockKeywords: ['불', '조명', '어두', '빛'],
    roleInDeduction: '매직미러가 투명해지는 광학 조건'
  }, {
    id: 'C03',
    title: '조수의 작업실 불빛',
    description: '사건 시각 조수의 방 스탠드가 켜져 있었다는 목격담이 있다.',
    type: 'person',
    initiallyUnlocked: false,
    unlockKeywords: ['조수', '옆방', '다른 사람'],
    roleInDeduction: '거울 너머에 있던 인물'
  }, {
    id: 'C04',
    title: '손톱 테스트 흔적',
    description: '거울 표면에 손가락을 대었을 때 반사된 상과 손가락 사이에 틈이 전혀 없다.',
    type: 'direct',
    initiallyUnlocked: false,
    unlockKeywords: ['투시경', '반사', '유리', '너머'],
    roleInDeduction: '단방향 거울의 결정적 증거'
  }],
  hints: ['화가의 환각이나 정신적 착각이 아닙니다. 실제로 누군가의 얼굴을 보았습니다.', '거울 자체가 평범한 거울이 맞는지, 그리고 거울 뒤편에 무엇이 있는지 의심해 보세요.', '아틀리에의 불을 껐을 때, 거울 너머 옆방이 밝았다면 어떤 현상이 일어날까요?'],
  timeline: ['한 달간 밝은 아틀리에에서 거울을 보며 자화상 작업', '완성 직후 휴식을 위해 아틀리에 조명을 끔', '옆방의 불빛 때문에 매직미러가 투명해짐', '거울 너머에서 지켜보던 조수의 미소를 목격하고 경악'],
  sceneObjects: [{
    id: 'obj1',
    label: '검은 천으로 덮인 대형 거울',
    x: 52,
    y: 40,
    clueId: 'C01',
    desc: '벽에 매립된 거울. 뒤편은 조수의 방과 맞닿아 있다.'
  }, {
    id: 'obj2',
    label: '꺼진 조명 스위치',
    x: 18,
    y: 45,
    clueId: 'C02',
    desc: '사건 당시 아틀리에는 어두운 상태였다.'
  }, {
    id: 'obj3',
    label: '완성된 자화상',
    x: 78,
    y: 55,
    clueId: 'C04',
    desc: '화가의 표정이 생생하게 담겨 있다.'
  }, {
    id: 'obj4',
    label: '옆방으로 통하는 문',
    x: 84,
    y: 30,
    clueId: 'C03',
    desc: '조수의 작업실. 문틈으로 미세한 빛이 새어 나온다.'
  }]
}, {
  id: 'case_004',
  title: '마지막 기차의 빈 좌석',
  category: 'twist',
  difficulty: 'normal',
  estimatedTime: '8~12분',
  summary: '모든 승객이 좌석에 앉아 있는 만석 열차에서, 검표원이 한 빈 좌석을 보고도 표가 확인되었다며 지나간 이유.',
  location: '야간 특급열차 4호차',
  characters: [{
    name: '정 검표원',
    role: '열차 승무원',
    description: '철저하게 승차권을 확인하는 베테랑.'
  }, {
    name: '강 노인',
    role: '4호차 창가 승객',
    description: '옆자리에 작은 검은 가방을 올려두고 있다.'
  }],
  publicStory: '만석으로 매진된 야간 특급열차 4호차. 모든 자리에 사람이 앉아 있었지만, 유독 창가 노인의 옆자리(12B)만 사람이 없이 비어 있었다. 입석 승객이 그 자리에 앉으려 하자 노인이 정중히 막아섰고, 잠시 후 온 검표원 역시 빈 좌석의 표를 확인하더니 고개를 숙여 인사하고 조용히 지나갔다.',
  mysteryHook: '사람이 없는 빈 좌석에 표가 있었고, 검표원이 정중히 인사까지 한 이유는 무엇일까?',
  privateSolution: '노인이 옆자리에 올려둔 작은 가방 안에는 세상을 떠난 아내의 유골함(유품)이 들어 있었고, 노인은 아내와 함께 마지막 여행을 하기 위해 아내의 몫으로 옆 좌석 승차권을 정식으로 구매했던 것이다.',
  coreFacts: [{
    id: 'F01',
    description: '노인은 옆자리(12B)의 승차권도 정식으로 구매했다.',
    required: true,
    relatedClueId: 'C01'
  }, {
    id: 'F02',
    description: '옆자리에는 사람이 아니라 노인이 소중히 여기는 물건(유골함)이 놓여 있다.',
    required: true,
    relatedClueId: 'C02'
  }, {
    id: 'F03',
    description: '그 물건은 세상을 떠난 가족(아내)의 유골함이다.',
    required: true,
    relatedClueId: 'C03'
  }, {
    id: 'F04',
    description: '검표원은 사연을 이해하고 고인에 대한 예우로 고개를 숙였다.',
    required: true,
    relatedClueId: 'C04'
  }],
  clues: [{
    id: 'C01',
    title: '두 장의 승차권',
    description: '노인이 검표원에게 내민 표는 12A와 12B, 총 두 장이었다.',
    type: 'direct',
    initiallyUnlocked: true,
    unlockKeywords: ['표', '승차권', '두 장', '구매'],
    roleInDeduction: '좌석이 정당하게 점유되었음'
  }, {
    id: 'C02',
    title: '좌석 위의 검은 보자기 가방',
    description: '12B 좌석 위에는 안전벨트처럼 스카프로 고정된 네모난 검은 가방이 놓여 있다.',
    type: 'environment',
    initiallyUnlocked: true,
    unlockKeywords: ['가방', '물건', '상자'],
    roleInDeduction: '빈자리가 아니라 무언가가 놓인 자리'
  }, {
    id: 'C03',
    title: '노인의 검은 양복과 국화',
    description: '노인은 검은 정장을 입고 있으며 가슴 주머니에 흰 국화 한 송이가 꽂혀 있다.',
    type: 'person',
    initiallyUnlocked: false,
    unlockKeywords: ['장례', '죽', '아내', '유골', '고인'],
    roleInDeduction: '고인과 함께하는 마지막 여행임을 암시'
  }, {
    id: 'C04',
    title: '목적지 역 이름',
    description: '두 장의 표 목적지는 노인이 젊은 시절 아내와 신혼여행을 갔던 바닷가 역이다.',
    type: 'indirect',
    initiallyUnlocked: false,
    unlockKeywords: ['여행', '목적지', '추억'],
    roleInDeduction: '사건의 따뜻한 반전 배경'
  }],
  hints: ['범죄나 유령 이야기가 아닙니다. 노인은 정당하게 돈을 내고 그 자리를 비워두었습니다.', '빈 좌석 위에 놓여 있는 "작은 가방" 안에 무엇이 들어있는지 질문해 보세요.', '노인의 옷차림과 검표원이 정중히 고개를 숙인 행동은 누군가에 대한 예우 때문입니다.'],
  timeline: ['노인이 고인이 된 아내를 위해 나란히 두 좌석을 예매', '열차 탑승 후 12B 좌석에 유골함이 든 가방을 놓음', '검표원이 두 장의 표와 노인의 사연을 확인', '검표원이 묵념하듯 정중히 인사하고 지나감'],
  sceneObjects: [{
    id: 'obj1',
    label: '12B 좌석 위 검은 가방',
    x: 56,
    y: 58,
    clueId: 'C02',
    desc: '네모난 함을 감싼 듯한 검은 가방이 조심스럽게 놓여 있다.'
  }, {
    id: 'obj2',
    label: '승차권 2장',
    x: 32,
    y: 45,
    clueId: 'C01',
    desc: '12A, 12B 좌석 표가 모두 정식으로 발권되어 있다.'
  }, {
    id: 'obj3',
    label: '노인의 옷깃',
    x: 25,
    y: 65,
    clueId: 'C03',
    desc: '검은 정장 깃에 흰 국화가 꽂혀 있다.'
  }, {
    id: 'obj4',
    label: '열차 노선도',
    x: 76,
    y: 28,
    clueId: 'C04',
    desc: '동해 바닷가 종착역을 향하는 야간 열차.'
  }]
}, {
  id: 'case_005',
  title: '어제의 일기장',
  category: 'time_memory',
  difficulty: 'normal',
  estimatedTime: '10~15분',
  summary: '매일 밤 일기를 쓰는 남자가 아침에 일어나 일기장을 펼쳤는데, 분명히 어제 쓴 적 없는 내일 날짜의 일기가 적혀 있었다.',
  location: '국제선 항공기 일등석 / 호텔 방',
  characters: [{
    name: '오태준',
    role: '여행 작가',
    description: '매일 밤 잠들기 전 날짜와 함께 일기를 기록한다.'
  }],
  publicStory: '여행 작가 오태준은 매일 밤 11시에 그날의 일기를 쓴다. 어느 날 아침 눈을 떠 일기장을 펼친 그는 소스라치게 놀랐다. 마지막 페이지에 자신의 필체로 "어제"가 아니라 "내일" 날짜가 적힌 일기가 이미 쓰여 있었고, 심지어 오늘 날짜의 일기는 텅 비어 있었다. 그에게는 몽유병도 없고 누구도 방에 들어오지 않았다.',
  mysteryHook: '왜 오태준의 일기장에는 오늘보다 하루 뒤인 내일 날짜의 일기가 자신의 필체로 적혀 있었을까?',
  privateSolution: '오태준은 어제 밤 동쪽에서 서쪽(또는 서쪽에서 동쪽, 예: 한국에서 미국으로)으로 날짜변경선을 넘어가는 국제선 비행기를 탔다. 출발지 기준으로 밤에 일기를 쓰고 비행기를 탔는데, 날짜변경선을 건너 도착지에 내리자 현지 날짜가 하루 전으로 되돌아가면서 어제 쓴 일기가 "내일 날짜"가 되어버린 것이다.',
  coreFacts: [{
    id: 'F01',
    description: '오태준은 어제 해외로 이동하는 장거리 비행을 했다.',
    required: true,
    relatedClueId: 'C01'
  }, {
    id: 'F02',
    description: '이동 경로가 날짜변경선(태평양)을 동쪽으로 건너는 노선이었다.',
    required: true,
    relatedClueId: 'C02'
  }, {
    id: 'F03',
    description: '날짜변경선을 건너면서 현지 시각의 날짜가 하루 전으로 바뀌었다.',
    required: true,
    relatedClueId: 'C03'
  }, {
    id: 'F04',
    description: '출발지 날짜로 적은 일기가 도착지 기준으로는 "내일" 날짜가 되었다.',
    required: true,
    relatedClueId: 'C04'
  }],
  clues: [{
    id: 'C01',
    title: '침대 옆 캐리어',
    description: '호텔 방 구석에 수하물 태그가 아직 붙어 있는 대형 여행용 캐리어가 놓여 있다.',
    type: 'environment',
    initiallyUnlocked: true,
    unlockKeywords: ['여행', '비행기', '해외', '호텔'],
    roleInDeduction: '방금 장거리 이동을 마쳤음을 암시'
  }, {
    id: 'C02',
    title: '탑승권 조각',
    description: '인천(ICN) 출발 → 로스앤젤레스(LAX) 도착 항공권이 일기장 사이에 끼워져 있다.',
    type: 'direct',
    initiallyUnlocked: false,
    unlockKeywords: ['비행기', '미국', '태평양', '날짜변경선', '시차'],
    roleInDeduction: '날짜변경선 통과 사실 확인'
  }, {
    id: 'C03',
    title: '스마트폰 자동 시간',
    description: '스마트폰 화면의 날짜가 어제보다 하루 전 날짜로 자동 업데이트되어 있다.',
    type: 'time',
    initiallyUnlocked: true,
    unlockKeywords: ['시간', '날짜', '시차', '스마트폰'],
    roleInDeduction: '현지 날짜가 하루 뒤로 밀림'
  }, {
    id: 'C04',
    title: '일기장 필체',
    description: '내일 날짜로 적힌 일기의 내용은 인천공항 라운지에서 겪은 일이다.',
    type: 'indirect',
    initiallyUnlocked: false,
    unlockKeywords: ['내용', '필체', '공항'],
    roleInDeduction: '미래의 일이 아니라 출발지에서의 기록'
  }],
  hints: ['초자연적인 타임슬립이나 기억상실이 아닙니다. 현실의 지리적·시간적 규칙을 떠올려 보세요.', '오태준의 직업이 "여행 작가"라는 점에 주목하세요. 그는 어제 어디로 이동했을까요?', '태평양을 건너 날짜변경선을 통과하면 달력의 날짜가 어떻게 변할까요?'],
  timeline: ['한국 시간 5월 10일 밤: 인천공항에서 5월 10일 일기를 작성', '미국행 비행기 탑승 후 태평양 날짜변경선 통과', '미국 현지 시간 5월 9일 도착 및 호텔 체크인', '다음 날(5월 9일→10일 또는 5월 9일 아침) 일기장을 보고 5월 10일 기록에 깜짝 놀람'],
  sceneObjects: [{
    id: 'obj1',
    label: '펼쳐진 일기장',
    x: 48,
    y: 55,
    clueId: 'C04',
    desc: '내일 날짜가 적힌 페이지에 본인의 필체가 가득하다.'
  }, {
    id: 'obj2',
    label: '수하물 태그가 붙은 캐리어',
    x: 20,
    y: 68,
    clueId: 'C01',
    desc: '막 도착한 듯한 국제선 캐리어.'
  }, {
    id: 'obj3',
    label: '탁자 위 스마트폰',
    x: 72,
    y: 58,
    clueId: 'C03',
    desc: '현지 시간으로 자동 동기화된 날짜가 떠 있다.'
  }, {
    id: 'obj4',
    label: '항공권 티켓',
    x: 64,
    y: 36,
    clueId: 'C02',
    desc: 'ICN -> LAX 직항 노선 탑승권.'
  }]
}, {
  id: 'case_006',
  title: '밀실의 얼음 조각',
  category: 'science',
  difficulty: 'normal',
  estimatedTime: '10~15분',
  summary: '모든 창문과 문이 잠긴 30도 여름 방 안에서, 테이블 위에 물웅덩이만 남고 사라진 흉기의 비밀.',
  location: '과학 연구실 밀실',
  characters: [{
    name: '최 박사',
    role: '물리학자',
    description: '밀실 트릭을 연구하던 괴짜 학자.'
  }],
  publicStory: '한여름 무더운 오후, 창문과 문이 모두 안에서 잠긴 연구실 책상 위에서 귀중한 유리 장식품이 깨진 채 발견되었다. 장식품 옆에는 작은 물웅덩이 하나만 고여 있었고, 방 안 어디에도 장식품을 깰 만한 둔기나 침입의 흔적은 없었다. 최 박사는 "범인은 원격으로 중력과 온도를 이용했다"고 말했다.',
  mysteryHook: '아무도 없는 밀실에서 유리 장식품은 어떻게 깨졌으며, 왜 물웅덩이만 남았을까?',
  privateSolution: '유리 장식품은 원래 천장(또는 선반 위)에 매달린 무거운 얼음 덩어리 아래에 놓여 있었거나, 얼음으로 만든 받침대 위에 아슬아슬하게 올려져 있었다. 여름철 실내 온도로 얼음이 녹아내리면서 장식품이 떨어져 깨졌고, 얼음은 완전히 녹아 물웅덩이만 남긴 것이다.',
  coreFacts: [{
    id: 'F01',
    description: '사건 당시 방 안에 사람은 아무도 없었다.',
    required: true,
    relatedClueId: 'C01'
  }, {
    id: 'F02',
    description: '물웅덩이의 정체는 녹아버린 얼음이다.',
    required: true,
    relatedClueId: 'C02'
  }, {
    id: 'F03',
    description: '유리 장식품은 얼음 받침대(또는 얼음에 묶인 추)에 의해 지탱되고 있었다.',
    required: true,
    relatedClueId: 'C03'
  }, {
    id: 'F04',
    description: '여름철 더위로 얼음이 녹자 균형을 잃고 떨어져 깨졌다.',
    required: true,
    relatedClueId: 'C04'
  }],
  clues: [{
    id: 'C01',
    title: '실내 온도계',
    description: '에어컨이 꺼진 연구실 온도는 섭씨 31도를 가리키고 있다.',
    type: 'environment',
    initiallyUnlocked: true,
    unlockKeywords: ['온도', '더위', '여름', '녹'],
    roleInDeduction: '상변화(융해)가 빠르게 일어나는 환경'
  }, {
    id: 'C02',
    title: '책상 위 맑은 물웅덩이',
    description: '깨진 유리 조각 주변에 아무 화학 성분도 없는 순수한 물이 고여 있다.',
    type: 'direct',
    initiallyUnlocked: true,
    unlockKeywords: ['물', '얼음', '웅덩이'],
    roleInDeduction: '사라진 매개체의 흔적'
  }, {
    id: 'C03',
    title: '선반 끝의 습기 자국',
    description: '책상 바로 위 높은 선반 가장자리에 차가운 물체가 놓여 있던 결로 자국이 있다.',
    type: 'indirect',
    initiallyUnlocked: false,
    unlockKeywords: ['선반', '위', '받침', '떨어'],
    roleInDeduction: '위에서 아래로 낙하했음을 증명'
  }, {
    id: 'C04',
    title: '냉동고의 빈 트레이',
    description: '연구실 구석 미니 냉동고 안에 대형 사각 얼음틀이 비어 있다.',
    type: 'direct',
    initiallyUnlocked: false,
    unlockKeywords: ['얼음', '냉동', '트레이'],
    roleInDeduction: '얼음을 사용한 결정적 물증'
  }],
  hints: ['책상 위에 남은 "물웅덩이"가 사건 발생 전에는 어떤 상태였을지 생각해 보세요.', '여름철 30도가 넘는 방 안에서 시간이 지나면 사라지는 고체는 무엇일까요?', '얼음이 유리 장식품을 받치고 있거나 위에서 떨어뜨리는 장치 역할을 했다면 어떻게 될까요?'],
  timeline: ['최 박사가 선반 끝에 얼음 받침대를 두고 그 위에 유리 장식품을 올려둠', '에어컨을 끄고 방을 잠근 뒤 퇴실', '시간이 지나며 얼음이 녹아 크기가 줄어듦', '균형을 잃은 유리 장식품이 책상으로 추락해 파손되고 얼음은 물이 됨'],
  sceneObjects: [{
    id: 'obj1',
    label: '깨진 유리와 물웅덩이',
    x: 50,
    y: 65,
    clueId: 'C02',
    desc: '유리 파편 주위로 맑은 물이 흥건하다.'
  }, {
    id: 'obj2',
    label: '벽면 온도계 (31°C)',
    x: 22,
    y: 30,
    clueId: 'C01',
    desc: '무더운 실내 온도.'
  }, {
    id: 'obj3',
    label: '높은 선반 가장자리',
    x: 50,
    y: 24,
    clueId: 'C03',
    desc: '물방울이 맺혔다 마른 흔적이 남아 있다.'
  }, {
    id: 'obj4',
    label: '구석 미니 냉동고',
    x: 80,
    y: 70,
    clueId: 'C04',
    desc: '큰 얼음틀이 텅 비어 있다.'
  }]
}, {
  id: 'case_007',
  title: '그림자가 없는 도서관',
  category: 'fantasy',
  difficulty: 'hard',
  estimatedTime: '12~18분',
  summary: '마법 도서관에서 금서를 훔친 범인을 잡기 위해 사서가 모든 촛불을 켰지만, 용의자 중 단 한 명만 그림자가 생기지 않았다.',
  location: '왕립 마법 도서관 중앙 홀',
  characters: [{
    name: '아르카 사서',
    role: '수석 사서',
    description: '도서관의 모든 마법 장치를 관리한다.'
  }, {
    name: '용의자 3인',
    role: '방문 마법사들',
    description: '금서 보관실 근처에 있던 인물들.'
  }],
  publicStory: '왕립 마법 도서관에서 "투명 망토의 서"가 도난당했다. 사서는 중앙 홀에 용의자 3명을 세워두고 사방의 모든 마법 촛불을 환하게 밝혔다. 그런데 그중 한 마법사의 발밑에만 그림자가 전혀 생기지 않았다. 사서는 그를 보고 "당신이 범인이 아니다. 오히려 당신은 진짜 사람이 아니다"라고 외쳤다.',
  mysteryHook: '사방에 촛불이 켜진 도서관에서 왜 한 사람의 그림자만 사라졌으며, 사서는 왜 그가 진짜 사람이 아니라고 했을까?',
  privateSolution: '그림자가 없는 용의자는 진짜 마법사가 아니라, 진짜 범인이 알리바이를 만들기 위해 세워둔 "빛으로 만든 환영(홀로그램/광학 분신)"이었다. 빛으로 이루어진 환영이기 때문에 빛을 가로막지 못해 그림자가 생기지 않았던 것이다.',
  coreFacts: [{
    id: 'F01',
    description: '그림자가 생기려면 물체가 빛을 물리적으로 가로막아야 한다.',
    required: true,
    relatedClueId: 'C01'
  }, {
    id: 'F02',
    description: '그림자가 없는 용의자는 실체가 없는 환영(분신 마법)이다.',
    required: true,
    relatedClueId: 'C02'
  }, {
    id: 'F03',
    description: '진짜 범인은 자신의 부재를 감추기 위해 환영을 세워두고 금서를 훔치러 갔다.',
    required: true,
    relatedClueId: 'C03'
  }, {
    id: 'F04',
    description: '환영은 빛으로 투사된 상이므로 사방의 촛불이 통과해 그림자가 생기지 않는다.',
    required: true,
    relatedClueId: 'C04'
  }],
  clues: [{
    id: 'C01',
    title: '마법 촛불의 배치',
    description: '다른 두 용의자의 발밑에는 선명한 그림자가 드리워져 있다.',
    type: 'environment',
    initiallyUnlocked: true,
    unlockKeywords: ['빛', '촛불', '그림자'],
    roleInDeduction: '정상적인 실체는 그림자를 만듦'
  }, {
    id: 'C02',
    title: '바닥의 미세한 마법진',
    description: '그림자가 없는 용의자의 발밑 바닥에 희미한 투사 수정이 숨겨져 있다.',
    type: 'direct',
    initiallyUnlocked: false,
    unlockKeywords: ['환영', '분신', '가짜', '마법', '투사'],
    roleInDeduction: '환영을 만들어낸 장치'
  }, {
    id: 'C03',
    title: '침묵하는 용의자',
    description: '그 용의자는 사서의 질문에 간단한 고개 끄덕임만 반복하고 말을 하지 않는다.',
    type: 'person',
    initiallyUnlocked: true,
    unlockKeywords: ['말', '반응', '행동', '사람'],
    roleInDeduction: '자아가 없는 분신임을 암시'
  }, {
    id: 'C04',
    title: '금서실의 열린 창문',
    description: '금서 보관실 쪽에서 바람이 불어오지만 그림자 없는 용의자의 옷자락은 흔들리지 않는다.',
    type: 'indirect',
    initiallyUnlocked: false,
    unlockKeywords: ['바람', '실체', '통과', '빛'],
    roleInDeduction: '물리적 실체가 없음을 증명'
  }],
  hints: ['그림자가 생기지 않는 이유는 "어둠 마법"이 아니라 빛의 물리적 성질과 관련이 있습니다.', '그 자리에 서 있는 용의자가 정말로 "물리적인 실체"를 가지고 있는지 질문해 보세요.', '진짜 범인이 자리를 비운 사이, 자신의 모습을 빛으로 투사해 두었다면 어떨까요?'],
  timeline: ['범인이 중앙 홀 바닥에 환영 투사 수정을 설치', '자신의 환영을 세워두고 몰래 금서 보관실로 이동', '도난 경보 후 사서가 촛불을 켜고 용의자들을 조사', '빛이 통과해 그림자가 없는 환영의 정체가 탄로남'],
  sceneObjects: [{
    id: 'obj1',
    label: '그림자 없는 용의자',
    x: 50,
    y: 48,
    clueId: 'C03',
    desc: '미동도 없이 서서 고개만 끄덕인다.'
  }, {
    id: 'obj2',
    label: '마법 촛대들',
    x: 20,
    y: 40,
    clueId: 'C01',
    desc: '강렬한 빛을 내뿜는 도서관 촛대.'
  }, {
    id: 'obj3',
    label: '바닥의 빛나는 수정',
    x: 50,
    y: 76,
    clueId: 'C02',
    desc: '타일 틈에 숨겨진 환영 투사 장치.'
  }, {
    id: 'obj4',
    label: '흔들리지 않는 망토',
    x: 78,
    y: 50,
    clueId: 'C04',
    desc: '강한 바람에도 옷자락이 전혀 움직이지 않는다.'
  }]
}, {
  id: 'case_008',
  title: '사라진 13층의 발자국',
  category: 'surreal',
  difficulty: 'hard',
  estimatedTime: '12~18분',
  summary: '13층이 없는 호텔에서 경비원이 13층 복도를 순찰하고 돌아왔다고 주장했고, CCTV에도 그가 잠시 사라졌다 나타났다.',
  location: '그랜드 미라지 호텔 엘리베이터 및 계단',
  characters: [{
    name: '신입 경비원',
    role: '야간 순찰자',
    description: '오늘 처음 야간 근무를 맡았다.'
  }],
  publicStory: '유명 호텔은 서양 미신 때문에 13층을 없애고 12층 바로 위를 14층으로 표기한다. 그런데 첫 야간 순찰을 마친 신입 경비원이 "13층 복도 끝에서 이상한 소리가 났다"고 보고했다. 더 기묘한 것은, 12층과 14층 계단 CCTV를 확인해 보니 그가 12층에서 올라간 뒤 무려 10분 동안 사라졌다가 14층에 나타났다는 사실이다.',
  mysteryHook: '13층이 없는 호텔에서 경비원은 10분 동안 어디에 있었으며 왜 13층이라고 믿었을까?',
  privateSolution: '12층과 14층 사이에는 투숙객용 엘리베이터가 서지 않는 "설비·기계층(피트층)"이 실제로 존재했다. 비상계단 문에 오래된 "13"이라는 공사 표기가 남아 있었고, 초행길인 신입 경비원이 비상계단을 통해 그 어두운 설비층에 들어가 10분간 헤매다 나온 것이다.',
  coreFacts: [{
    id: 'F01',
    description: '12층과 14층 사이에 실제로 숨겨진 공간(설비층/기계층)이 존재한다.',
    required: true,
    relatedClueId: 'C01'
  }, {
    id: 'F02',
    description: '엘리베이터에는 13층 버튼이 없지만 비상계단으로는 접근할 수 있었다.',
    required: true,
    relatedClueId: 'C02'
  }, {
    id: 'F03',
    description: '설비층의 기계 소음이 경비원이 들은 이상한 소리의 정체다.',
    required: true,
    relatedClueId: 'C03'
  }, {
    id: 'F04',
    description: '초행길인 신입 경비원이 계단 표식을 보고 일반 13층으로 착각했다.',
    required: true,
    relatedClueId: 'C04'
  }],
  clues: [{
    id: 'C01',
    title: '호텔 건축 도면',
    description: '고층 건물의 배관과 공조기를 관리하기 위해 12층과 14층 사이에 천장이 낮은 설비층이 설계되어 있다.',
    type: 'direct',
    initiallyUnlocked: false,
    unlockKeywords: ['설비', '기계', '도면', '공간', '숨겨'],
    roleInDeduction: '물리적으로 존재하는 중간층'
  }, {
    id: 'C02',
    title: '비상계단 CCTV 사각지대',
    description: 'CCTV는 12층과 14층 출입구에만 설치되어 있고 중간 설비층 문에는 없다.',
    type: 'environment',
    initiallyUnlocked: true,
    unlockKeywords: ['계단', 'CCTV', '문', '엘리베이터'],
    roleInDeduction: '10분간 사라진 이유'
  }, {
    id: 'C03',
    title: '경비원의 구두 밑창',
    description: '경비원의 구두에 호텔 카펫에는 없는 시멘트 먼지와 윤활유가 묻어 있다.',
    type: 'indirect',
    initiallyUnlocked: true,
    unlockKeywords: ['먼지', '기름', '바닥', '신발'],
    roleInDeduction: '객실층이 아닌 기계실에 들어갔음'
  }, {
    id: 'C04',
    title: '공사 당시의 페인트 숫자',
    description: '설비층 철문 안쪽에 건축 당시 작업자들이 적어둔 "13F-MECH"라는 글자가 남아 있다.',
    type: 'direct',
    initiallyUnlocked: false,
    unlockKeywords: ['표시', '숫자', '13', '문'],
    roleInDeduction: '신입이 13층이라 믿은 이유'
  }],
  hints: ['유령이나 차원 이동이 아닙니다. 초고층 건물의 실제 건축 구조를 떠올려 보세요.', '경비원이 엘리베이터가 아닌 "계단"을 이용했다는 점과 구두에 묻은 먼지에 주목하세요.', '투숙객에게만 13층이 없을 뿐, 건물 배관과 기계를 위한 "중간층"이 있다면 어떨까요?'],
  timeline: ['신입 경비원이 비상계단으로 12층에서 위로 이동', '중간의 잠기지 않은 설비층 철문(13F 표기)을 열고 진입', '어두운 기계실에서 공조기 소음을 듣고 10분간 헤맴', '다시 계단으로 나와 14층 CCTV에 포착됨'],
  sceneObjects: [{
    id: 'obj1',
    label: '비상계단 철문',
    x: 48,
    y: 45,
    clueId: 'C04',
    desc: '희미하게 "13F-MECH"라 적힌 철문.'
  }, {
    id: 'obj2',
    label: 'CCTV 모니터',
    x: 76,
    y: 30,
    clueId: 'C02',
    desc: '12층과 14층 사이 10분의 공백이 기록됨.'
  }, {
    id: 'obj3',
    label: '경비원의 구두',
    x: 25,
    y: 74,
    clueId: 'C03',
    desc: '회색 시멘트 먼지와 기계 기름 자국.'
  }, {
    id: 'obj4',
    label: '건물 단면도',
    x: 22,
    y: 32,
    clueId: 'C01',
    desc: '12층과 14층 사이 좁은 설비 공간이 표시되어 있다.'
  }]
}, {
  id: 'case_009',
  title: '두 번 울린 결혼식 종소리',
  category: 'twist',
  difficulty: 'hard',
  estimatedTime: '12~18분',
  summary: '결혼식장에서 신부가 신랑의 얼굴을 보고 눈물을 흘리며 식장을 뛰쳐나갔는데, 신랑은 오히려 안도하며 미소를 지었다.',
  location: '성당 결혼식장',
  characters: [{
    name: '윤지아',
    role: '신부',
    description: '면사포를 쓰고 입장했다가 갑자기 뛰쳐나갔다.'
  }, {
    name: '강도현',
    role: '신랑',
    description: '신부가 도망쳤는데도 안도하는 표정을 지었다.'
  }],
  publicStory: '화려한 성당 결혼식장. 종소리가 울리고 신부가 입장해 제단 앞에 섰다. 그런데 신랑과 눈이 마주친 순간, 신부는 갑자기 눈물을 터뜨리며 식장 밖으로 뛰쳐나갔다. 하객들은 충격에 빠졌지만, 제단에 남은 신랑은 쫓아가지 않고 깊은 한숨을 내쉬며 안도의 미소를 지었다. 잠시 후 종소리가 한 번 더 울렸고, 모든 하객이 박수를 쳤다.',
  mysteryHook: '신부가 울며 뛰쳐나갔는데 왜 신랑은 안도했고, 하객들은 잠시 후 박수를 쳤을까?',
  privateSolution: '이곳은 실제 결혼식이 아니라 영화(또는 드라마) 촬영장이었다. 신부 역의 배우가 수차례 NG를 내다가 마침내 완벽한 감정 연기를 해냈고, 신랑 역의 배우는 드디어 촬영이 끝났다는 사실에 안도하며 웃은 것이다. 두 번째 종소리는 감독의 "컷! 오케이!" 사인 직후 울린 것이었다.',
  coreFacts: [{
    id: 'F01',
    description: '이 상황은 실제 결혼식이 아니라 연기(영화/드라마 촬영)였다.',
    required: true,
    relatedClueId: 'C01'
  }, {
    id: 'F02',
    description: '신부와 신랑은 배우들이며, 뛰쳐나가는 장면이 대본의 핵심이었다.',
    required: true,
    relatedClueId: 'C02'
  }, {
    id: 'F03',
    description: '신랑이 안도한 이유는 여러 번의 NG 끝에 드디어 OK 컷이 나왔기 때문이다.',
    required: true,
    relatedClueId: 'C03'
  }, {
    id: 'F04',
    description: '하객들은 보조출연자와 스태프들이었으며 촬영 성공에 박수를 보냈다.',
    required: true,
    relatedClueId: 'C04'
  }],
  clues: [{
    id: 'C01',
    title: '성당 천장의 레일',
    description: '화려한 샹들리에 옆으로 검은색 조명 장비와 마이크 붐대가 살짝 보인다.',
    type: 'environment',
    initiallyUnlocked: false,
    unlockKeywords: ['촬영', '영화', '카메라', '연기', '드라마'],
    roleInDeduction: '실제가 아닌 촬영 현장'
  }, {
    id: 'C02',
    title: '구겨진 대본',
    description: '대기실 의자 위에 "신부, 눈물을 흘리며 퇴장"이라고 형광펜이 칠해진 종이가 있다.',
    type: 'direct',
    initiallyUnlocked: false,
    unlockKeywords: ['대본', '연기', '배우', '가짜'],
    roleInDeduction: '신부의 행동이 연출된 것임'
  }, {
    id: 'C03',
    title: '신랑의 지친 표정',
    description: '신랑은 이미 똑같은 장면을 12번째 반복하며 땀을 흘리고 있었다.',
    type: 'person',
    initiallyUnlocked: true,
    unlockKeywords: ['반복', '지친', 'NG', '안도'],
    roleInDeduction: '안도의 미소가 나온 이유'
  }, {
    id: 'C04',
    title: '하객석 뒤편의 무전기',
    description: '하객석 맨 뒷줄에 앉은 남자가 무전기에 대고 "OK! 수고하셨습니다!"라고 외쳤다.',
    type: 'indirect',
    initiallyUnlocked: true,
    unlockKeywords: ['하객', '박수', '감독', '스태프'],
    roleInDeduction: '박수의 진짜 의미'
  }],
  hints: ['두 사람 사이에 배신이나 숨겨진 비밀 연인이 있는 이야기가 아닙니다.', '하객들이 신부가 도망친 직후에 왜 화를 내지 않고 "박수"를 쳤을지 생각해 보세요.', '이 결혼식 자체가 "실제"가 아니라면 어떤 상황일까요?'],
  timeline: ['영화 클라이맥스 결혼식 장면 촬영 시작', '감정 몰입이 어려워 11번 연속 NG 발생', '12번째 테이크에서 신부 역 배우가 완벽하게 눈물 연기 성공', '신랑 역 배우가 안도하며 웃고, 감독의 컷 사인에 전원 박수'],
  sceneObjects: [{
    id: 'obj1',
    label: '천장 조명과 붐마이크',
    x: 50,
    y: 18,
    clueId: 'C01',
    desc: '성당 천장에 숨겨진 촬영 장비.'
  }, {
    id: 'obj2',
    label: '제단 위의 신랑',
    x: 52,
    y: 52,
    clueId: 'C03',
    desc: '지친 기색이 역력하지만 후련하게 웃고 있다.'
  }, {
    id: 'obj3',
    label: '뒷줄의 무전기',
    x: 80,
    y: 72,
    clueId: 'C04',
    desc: '무전기 너머로 "오케이 컷!" 소리가 들린다.'
  }, {
    id: 'obj4',
    label: '대기실 책자',
    x: 20,
    y: 68,
    clueId: 'C02',
    desc: '씬 #42 대본에 빨간 밑줄이 그어져 있다.'
  }]
}, {
  id: 'case_010',
  title: '완벽한 알리바이의 사진',
  category: 'detective',
  difficulty: 'expert',
  estimatedTime: '15~20분',
  summary: '용의자가 사건 시각에 호주 시드니에 있었다며 오늘 날짜 신문을 들고 찍은 사진을 제출했지만, 탐정은 단 10초 만에 조작을 간파했다.',
  location: '탐정 사무소 증거 분석실',
  characters: [{
    name: '한재석',
    role: '용의자',
    description: '거액의 횡령 사건 용의자.'
  }, {
    name: '유 탐정',
    role: '수사관',
    description: '제출된 알리바이 사진을 분석한다.'
  }],
  publicStory: '7월 15일 서울에서 발생한 비밀 금고 도난 사건. 유력 용의자 한재석은 사건 당일 오후 2시, 자신은 호주 시드니 공원에서 산책 중이었다며 증거 사진을 제출했다. 사진 속 그는 반팔 셔츠를 입고 맑은 햇살 아래 7월 15일자 호주 신문을 들고 활짝 웃고 있었다. 하지만 탐정은 사진을 보자마자 "당신은 그날 시드니에 없었다"고 단언했다.',
  mysteryHook: '날짜가 찍힌 신문까지 들고 있었는데 탐정은 무엇을 보고 사진이 거짓 알리바이라고 확신했을까?',
  privateSolution: '호주 시드니는 남반구에 위치해 있어 7월 15일은 한겨울이다. 그런데 사진 속 용의자는 한여름 복장인 반팔을 입고 있었고, 배경의 나무들도 푸른 여름 풍경이었다. 즉, 그는 서울(북반구 여름)의 공원에서 인터넷으로 출력한 호주 신문이나 합성 배경을 이용해 사진을 조작한 것이다.',
  coreFacts: [{
    id: 'F01',
    description: '사건 발생 날짜는 7월 15일이다.',
    required: true,
    relatedClueId: 'C01'
  }, {
    id: 'F02',
    description: '호주 시드니는 남반구에 있어 7월은 겨울이다.',
    required: true,
    relatedClueId: 'C02'
  }, {
    id: 'F03',
    description: '사진 속 용의자는 반팔 차림이며 배경도 한여름의 모습이다.',
    required: true,
    relatedClueId: 'C03'
  }, {
    id: 'F04',
    description: '계절 모순으로 인해 사진은 남반구가 아닌 북반구(서울 등)에서 조작된 것이다.',
    required: true,
    relatedClueId: 'C04'
  }],
  clues: [{
    id: 'C01',
    title: '신문의 날짜 표기',
    description: '사진 속 신문 상단에 "July 15"라고 선명하게 인쇄되어 있다.',
    type: 'time',
    initiallyUnlocked: true,
    unlockKeywords: ['날짜', '7월', '신문'],
    roleInDeduction: '정확한 시점 특정'
  }, {
    id: 'C02',
    title: '세계 지구본과 위도',
    description: '서울은 북반구, 호주 시드니는 남반구에 위치해 계절이 정반대다.',
    type: 'environment',
    initiallyUnlocked: false,
    unlockKeywords: ['남반구', '겨울', '계절', '날씨', '호주'],
    roleInDeduction: '결정적인 지리적 모순'
  }, {
    id: 'C03',
    title: '용의자의 복장',
    description: '사진 속 한재석은 얇은 반팔 티셔츠를 입고 아이스커피를 들고 있다.',
    type: 'person',
    initiallyUnlocked: true,
    unlockKeywords: ['반팔', '옷', '복장', '여름'],
    roleInDeduction: '겨울 날씨와 맞지 않는 복장'
  }, {
    id: 'C04',
    title: '신문의 인쇄 품질',
    description: '확대해 보니 신문 종이가 일반 신문지가 아니라 A4 용지를 이어 붙인 듯한 광택이 난다.',
    type: 'direct',
    initiallyUnlocked: false,
    unlockKeywords: ['조작', '인쇄', '가짜', '합성'],
    roleInDeduction: '서울에서 만든 가짜 소품'
  }],
  hints: ['사진 합성 기술의 오류가 아니라, 사진 속에 담긴 "상식적인 자연 현상"의 모순을 찾으세요.', '사건이 발생한 날짜인 "7월 15일"과 용의자가 있었다고 주장하는 장소 "호주 시드니"를 연결해 보세요.', '한국이 한여름인 7월에, 남반구에 있는 호주 시드니의 계절과 날씨는 어떨까요?'],
  timeline: ['7월 15일 서울에서 범행 계획 및 실행', '알리바이를 위해 호주 신문 1면을 출력해 서울 공원에서 촬영', '반팔 차림과 한여름 배경이라는 계절 모순을 미처 생각하지 못함', '탐정이 남반구의 겨울을 지적하며 알리바이 붕괴'],
  sceneObjects: [{
    id: 'obj1',
    label: '반팔 차림 용의자 사진',
    x: 48,
    y: 48,
    clueId: 'C03',
    desc: '7월 15일인데 반팔에 선글라스를 끼고 있다.'
  }, {
    id: 'obj2',
    label: '신문 날짜 확대',
    x: 64,
    y: 58,
    clueId: 'C01',
    desc: 'July 15 표기가 선명하다.'
  }, {
    id: 'obj3',
    label: '책상 위 지구본',
    x: 20,
    y: 36,
    clueId: 'C02',
    desc: '적도 아래 남반구에 위치한 시드니.'
  }, {
    id: 'obj4',
    label: '돋보기 분석',
    x: 76,
    y: 34,
    clueId: 'C04',
    desc: '신문지 재질이 일반 프린터 용지처럼 보인다.'
  }]
}, {
  id: 'case_011',
  title: '기억을 잃은 피아니스트',
  category: 'time_memory',
  difficulty: 'expert',
  estimatedTime: '15~20분',
  summary: '사고로 최근 5년의 기억을 잃은 피아니스트가, 자신이 1년 전에 작곡한 곡의 악보를 보지 않고도 완벽하게 연주해 냈다.',
  location: '콘서트홀 무대',
  characters: [{
    name: '차시우',
    role: '천재 피아니스트',
    description: '최근 5년간의 기억을 잃었다고 주장한다.'
  }, {
    name: '임 기자',
    role: '음악 평론가',
    description: '그의 기억상실에 의문을 품고 있다.'
  }],
  publicStory: '유명 피아니스트 차시우는 교통사고로 최근 5년의 기억을 완전히 잃었다. 그는 1년 전 자신이 작곡해 대히트를 친 곡조차 기억하지 못한다고 말했다. 그런데 복귀 자선 무대에서 악보가 바람에 날아가 버리자, 그는 당황하지 않고 그 곡을 처음부터 끝까지 단 하나의 틀림도 없이 완벽하게 연주했다. 평론가는 "그의 기억상실은 거짓이 아니다"라고 옹호했다.',
  mysteryHook: '1년 전 작곡한 곡의 기억을 잃었다면서 어떻게 악보 없이 완벽하게 연주할 수 있었을까?',
  privateSolution: '차시우가 잃은 것은 사건과 사실을 기억하는 "서술 기억(일화 기억)"이었지만, 수천 번 연습해 손가락에 배어 있는 연주 능력은 "절차 기억(근육 기억)"에 저장되어 있었기 때문이다. 혹은 (더 깊은 반전) 사실 그 곡은 1년 전에 새로 작곡한 것이 아니라, 그가 10년 전 어린 시절에 만들어 두었던 미발표곡을 1년 전에 발표한 것이었다.',
  coreFacts: [{
    id: 'F01',
    description: '차시우는 실제로 최근 5년의 기억을 잃은 것이 맞다.',
    required: true,
    relatedClueId: 'C01'
  }, {
    id: 'F02',
    description: '그가 연주한 곡은 1년 전에 발표되었지만, 실제 작곡 시점은 5년보다 훨씬 이전(어린 시절/초기작)이다.',
    required: true,
    relatedClueId: 'C02'
  }, {
    id: 'F03',
    description: '또는 뇌의 절차 기억(손의 근육 기억)은 기억상실의 영향을 받지 않고 남아 있었다.',
    required: false,
    relatedClueId: 'C03'
  }, {
    id: 'F04',
    description: '따라서 1년 전 발표 사실은 몰라도 곡 자체는 기억하고 연주할 수 있었다.',
    required: true,
    relatedClueId: 'C04'
  }],
  clues: [{
    id: 'C01',
    title: '뇌신경과 진단서',
    description: '최근 5년의 일화 기억만 손상되었으며 그 이전의 장기 기억과 운동 능력은 정상이다.',
    type: 'person',
    initiallyUnlocked: true,
    unlockKeywords: ['진단', '기억', '5년', '장기'],
    roleInDeduction: '기억상실의 정확한 범위'
  }, {
    id: 'C02',
    title: '10년 전 낡은 오선지',
    description: '차시우의 옛 노트에서 1년 전 히트곡과 똑같은 멜로디의 초고가 발견되었다.',
    type: 'direct',
    initiallyUnlocked: false,
    unlockKeywords: ['옛날', '이전', '작곡', '10년', '초고'],
    roleInDeduction: '곡의 진짜 작곡 시점'
  }, {
    id: 'C03',
    title: '건반 위의 굳은살',
    description: '수천 번 반복 연습한 손가락은 의식적인 기억과 별개로 멜로디를 따라 움직인다.',
    type: 'indirect',
    initiallyUnlocked: true,
    unlockKeywords: ['손', '근육', '습관', '절차'],
    roleInDeduction: '신체적 기억의 작용'
  }, {
    id: 'C04',
    title: '음반 발매 인터뷰',
    description: '1년 전 인터뷰에서 차시우는 "아주 오래전 서랍 속에 묻어둔 곡을 꺼냈다"고 말했다.',
    type: 'time',
    initiallyUnlocked: false,
    unlockKeywords: ['발표', '발매', '오래전', '인터뷰'],
    roleInDeduction: '발표 시점과 작곡 시점의 차이'
  }],
  hints: ['차시우가 거짓말을 하고 있는 것이 아닙니다. "발표한 시점"과 "작곡한 시점"이 같을까요?', '그가 잃어버린 기억은 "최근 5년"입니다. 만약 그 곡이 5년보다 더 전에 만들어진 것이라면 어떨까요?', '또는 사람의 뇌에서 "기억"과 "몸이 익힌 연주(근육 기억)"의 차이를 떠올려 보세요.'],
  timeline: ['10년 전: 차시우가 해당 곡을 작곡하고 수없이 연습함', '1년 전: 오래된 서랍 속 악보를 꺼내 정식 음반으로 발표', '최근: 교통사고로 최근 5년의 기억을 상실', '무대 위: 1년 전 발표 사실은 잊었지만 10년 전 기억과 손의 감각으로 완벽히 연주'],
  sceneObjects: [{
    id: 'obj1',
    label: '그랜드 피아노 건반',
    x: 50,
    y: 58,
    clueId: 'C03',
    desc: '악보 없이도 능숙하게 움직이는 손길.'
  }, {
    id: 'obj2',
    label: '진단서 파일',
    x: 20,
    y: 38,
    clueId: 'C01',
    desc: '최근 5년 일화 기억 상실 소견.'
  }, {
    id: 'obj3',
    label: '낡은 작곡 노트',
    x: 78,
    y: 66,
    clueId: 'C02',
    desc: '10년 전 날짜가 적힌 동일한 멜로디 악보.'
  }, {
    id: 'obj4',
    label: '음반 자켓 메모',
    x: 74,
    y: 28,
    clueId: 'C04',
    desc: '"오래된 서랍에서 꺼낸 선율"이라는 문구.'
  }]
}, {
  id: 'case_012',
  title: '무중력 실험실의 침묵',
  category: 'science',
  difficulty: 'expert',
  estimatedTime: '15~25분',
  summary: '우주 정거장 밀폐 모듈에서 화재 경보가 울렸지만, 우주인이 소화기를 쓰기도 전에 촛불처럼 작은 불꽃이 스스로 꺼져버린 이유.',
  location: '국제 우주 정거장 실험 모듈',
  characters: [{
    name: '권 우주인',
    role: '과학 담당관',
    description: '무중력 연소 실험을 진행 중이었다.'
  }],
  publicStory: '국제 우주 정거장의 밀폐된 실험 모듈. 공기와 산소가 충분히 공급되고 있었고 환기 팬만 잠시 꺼진 상태였다. 실험 중 작은 불꽃이 튀어 촛불 크기만 한 불이 붙었지만, 우주인이 소화기를 집어 들기도 전에 불꽃은 둥근 공 모양으로 변하더니 몇 초 만에 스스로 완전히 꺼져버렸다.',
  mysteryHook: '산소가 충분한 실내에서 왜 불꽃이 둥근 모양으로 변했다가 곧바로 스스로 꺼졌을까?',
  privateSolution: '무중력 상태에서는 공기의 대류 현상이 일어나지 않는다. 지구에서는 뜨거운 이산화탄소가 위로 올라가고 신선한 산소가 아래에서 공급되지만, 환기 팬이 꺼진 무중력 공간에서는 연소로 발생한 이산화탄소가 불꽃 주변을 둥글게 감싸버려 산소 공급을 스스로 차단하고 질식 소화된 것이다.',
  coreFacts: [{
    id: 'F01',
    description: '우주 정거장은 무중력(미세중력) 상태이며 환기 팬이 꺼져 있었다.',
    required: true,
    relatedClueId: 'C01'
  }, {
    id: 'F02',
    description: '무중력에서는 밀도 차이에 의한 공기의 대류가 일어나지 않는다.',
    required: true,
    relatedClueId: 'C02'
  }, {
    id: 'F03',
    description: '불꽃이 타면서 만든 이산화탄소가 위로 빠져나가지 못하고 불꽃 주변에 머문다.',
    required: true,
    relatedClueId: 'C03'
  }, {
    id: 'F04',
    description: '주변의 이산화탄소 막이 새로운 산소 유입을 막아 불이 스스로 꺼졌다.',
    required: true,
    relatedClueId: 'C04'
  }],
  clues: [{
    id: 'C01',
    title: '환기 팬 제어 패널',
    description: '실험을 위해 공기 순환 팬이 "OFF" 상태로 설정되어 있었다.',
    type: 'environment',
    initiallyUnlocked: true,
    unlockKeywords: ['팬', '환기', '바람', '순환'],
    roleInDeduction: '강제 공기 흐름이 없는 상태'
  }, {
    id: 'C02',
    title: '둥근 구형 불꽃 사진',
    description: '지구처럼 위로 뾰족하지 않고 완벽한 구(공) 모양으로 타오른 불꽃 기록.',
    type: 'direct',
    initiallyUnlocked: true,
    unlockKeywords: ['모양', '둥근', '구', '대류', '중력'],
    roleInDeduction: '대류가 없다는 물리적 증거'
  }, {
    id: 'C03',
    title: '산소 농도 센서',
    description: '모듈 전체의 산소 농도는 21%로 정상이지만, 불꽃 바로 주변만 이산화탄소가 급증했다.',
    type: 'indirect',
    initiallyUnlocked: false,
    unlockKeywords: ['산소', '이산화탄소', '질식', '가스'],
    roleInDeduction: '국소적 산소 고갈'
  }, {
    id: 'C04',
    title: '유체역학 메모',
    description: '"중력이 없으면 뜨거운 공기는 위로 올라가지 않는다."',
    type: 'direct',
    initiallyUnlocked: false,
    unlockKeywords: ['대류', '뜨거운', '위로', '밀도'],
    roleInDeduction: '핵심 과학 원리'
  }],
  hints: ['지구의 촛불은 왜 위로 길쭉한 모양이고, 우주에서는 왜 "둥근 공 모양"일까요?', '환기 팬이 꺼진 무중력 상태에서 불이 탈 때 생기는 "이산화탄소"는 어디로 갈까요?', '대류 현상이 일어나지 않아 이산화탄소가 불꽃을 감싸면 신선한 산소가 공급될 수 있을까요?'],
  timeline: ['공기 순환 팬을 끄고 무중력 연소 실험 시작', '작은 불꽃이 점화되어 대류 없이 구형으로 연소', '생성된 이산화탄소가 빠져나가지 못하고 불꽃 주변을 감쌈', '산소 공급이 차단되어 몇 초 만에 스스로 소화됨'],
  sceneObjects: [{
    id: 'obj1',
    label: '구형 불꽃 챔버',
    x: 50,
    y: 46,
    clueId: 'C02',
    desc: '완벽한 공 모양으로 빛나다 꺼진 불꽃.'
  }, {
    id: 'obj2',
    label: '환기 팬 스위치 (OFF)',
    x: 20,
    y: 35,
    clueId: 'C01',
    desc: '공기 순환이 멈춰 있다.'
  }, {
    id: 'obj3',
    label: '가스 농도 모니터',
    x: 78,
    y: 38,
    clueId: 'C03',
    desc: '중심부 CO2 급증 그래프.'
  }, {
    id: 'obj4',
    label: '실험 노트',
    x: 30,
    y: 74,
    clueId: 'C04',
    desc: '무중력 대류 부재에 관한 물리 메모.'
  }]
}];

// ============================================================================
// 4. WEB AUDIO API SOUND EFFECTS (NO EXTERNAL ASSETS NEEDED)
// ============================================================================
const playSound = (type, enabled) => {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    if (type === 'clue') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.15);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    } else if (type === 'solved') {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + idx * 0.11);
        gain.gain.setValueAtTime(0.1, now + idx * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.11);
        osc.stop(now + idx * 0.11 + 0.45);
      });
    } else if (type === 'answer') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    }
  } catch (e) {
    // Ignore audio errors
  }
};

// ============================================================================
// 5. MODULAR AI ENGINE (Gemini 2.5 Flash — 선택 사항) + LOCAL FALLBACK
//    API 키는 코드에 하드코딩하지 않는다. 설정 화면에서 입력한 키를
//    브라우저 localStorage 에만 저장하고, 없으면 ai-local.js 엔진으로 동작한다.
// ============================================================================
const GEMINI_MODEL = 'gemini-2.5-flash';
const geminiURL = () => `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(getGeminiKey())}`;
async function callGeminiJSON(systemPrompt, userPrompt, responseSchema, maxRetries = 3) {
  const payload = {
    contents: [{
      parts: [{
        text: userPrompt
      }]
    }],
    systemInstruction: {
      parts: [{
        text: systemPrompt
      }]
    },
    generationConfig: {
      responseMimeType: 'application/json',
      ...(responseSchema ? {
        responseSchema
      } : {})
    }
  };
  let lastError = null;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const res = await fetch(geminiURL(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error('Empty AI response');
      return JSON.parse(text);
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries - 1) {
        await new Promise(r => setTimeout(r, Math.pow(2, attempt) * 1000));
      }
    }
  }
  throw lastError || new Error('AI API 요청에 실패했습니다.');
}
const GeminiEngine = {
  // ROLE A: CaseGenerator
  async generateCase(categoryObj, difficultyObj) {
    const systemPrompt = `당신은 'THE LAST CLUE(마지막 단서)' 게임의 수석 미스터리 작가(CaseGenerator)입니다.
논리적으로 완벽하고, 바다거북 수프처럼 예/아니요 질문으로 진실에 도달할 수 있는 독창적인 한국어 미스터리 사건을 JSON으로 생성하세요.
잔인하거나 혐오스러운 내용은 절대 금지합니다.`;
    const userPrompt = `카테고리: ${categoryObj.name} (${categoryObj.desc})
난이도: ${difficultyObj.name} (${difficultyObj.desc})
위 조건에 맞는 완전히 새로운 한국어 미스터리 사건 1개를 생성하세요.
- coreFacts는 4~5개 (id: F01~F05)
- clues는 4개 (id: C01~C04, type은 direct/indirect/time/person/environment 중 선택, 2개는 initiallyUnlocked: true, 2개는 false)
- hints는 3단계 (정답을 직접 스포일러하지 않고 점진적으로 유도)
- timeline은 4~5단계
- sceneObjects는 4개 (x: 15~85, y: 20~80 사이의 좌표, 각각 clueId C01~C04와 연결)`;
    const schema = {
      type: 'OBJECT',
      properties: {
        title: {
          type: 'STRING'
        },
        estimatedTime: {
          type: 'STRING'
        },
        summary: {
          type: 'STRING'
        },
        location: {
          type: 'STRING'
        },
        publicStory: {
          type: 'STRING'
        },
        mysteryHook: {
          type: 'STRING'
        },
        privateSolution: {
          type: 'STRING'
        },
        characters: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              name: {
                type: 'STRING'
              },
              role: {
                type: 'STRING'
              },
              description: {
                type: 'STRING'
              }
            },
            required: ['name', 'role', 'description']
          }
        },
        coreFacts: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              id: {
                type: 'STRING'
              },
              description: {
                type: 'STRING'
              },
              required: {
                type: 'BOOLEAN'
              },
              relatedClueId: {
                type: 'STRING'
              }
            },
            required: ['id', 'description', 'required']
          }
        },
        clues: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              id: {
                type: 'STRING'
              },
              title: {
                type: 'STRING'
              },
              description: {
                type: 'STRING'
              },
              type: {
                type: 'STRING'
              },
              initiallyUnlocked: {
                type: 'BOOLEAN'
              },
              roleInDeduction: {
                type: 'STRING'
              }
            },
            required: ['id', 'title', 'description', 'type', 'initiallyUnlocked']
          }
        },
        hints: {
          type: 'ARRAY',
          items: {
            type: 'STRING'
          }
        },
        timeline: {
          type: 'ARRAY',
          items: {
            type: 'STRING'
          }
        },
        sceneObjects: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              id: {
                type: 'STRING'
              },
              label: {
                type: 'STRING'
              },
              x: {
                type: 'NUMBER'
              },
              y: {
                type: 'NUMBER'
              },
              clueId: {
                type: 'STRING'
              },
              desc: {
                type: 'STRING'
              }
            },
            required: ['id', 'label', 'x', 'y', 'clueId', 'desc']
          }
        }
      },
      required: ['title', 'summary', 'location', 'publicStory', 'mysteryHook', 'privateSolution', 'characters', 'coreFacts', 'clues', 'hints', 'timeline', 'sceneObjects']
    };
    const generated = await callGeminiJSON(systemPrompt, userPrompt, schema);
    return {
      ...generated,
      id: `ai_case_${Date.now()}`,
      category: categoryObj.id,
      difficulty: difficultyObj.id,
      isAIGenerated: true
    };
  },
  // ROLE B: CaseValidator
  async validateCase(caseData) {
    const systemPrompt = `당신은 미스터리 사건 검증관(CaseValidator)입니다.
다음 4가지 기준으로 사건을 검증하세요:
1) 논리적 일관성 (공개 이야기와 정답의 모순 없음)
2) 해결 가능성 (예/아니요 질문으로 정답 도달 가능)
3) 모호성 검사 (단일하고 명확한 진실)
4) 콘텐츠 안전성 (잔인·혐오·선정적 내용 없음)`;
    const userPrompt = `검증할 사건 데이터:\n${JSON.stringify({
      title: caseData.title,
      publicStory: caseData.publicStory,
      mysteryHook: caseData.mysteryHook,
      privateSolution: caseData.privateSolution,
      coreFacts: caseData.coreFacts
    })}`;
    const schema = {
      type: 'OBJECT',
      properties: {
        isValid: {
          type: 'BOOLEAN'
        },
        reason: {
          type: 'STRING'
        }
      },
      required: ['isValid', 'reason']
    };
    return await callGeminiJSON(systemPrompt, userPrompt, schema, 2);
  },
  // ROLE C & D: QuestionInterpreter & AnswerEngine
  async answerQuestion(caseData, questionText, qaHistory, discoveredFactIds) {
    const systemPrompt = `당신은 바다거북 수프 추리 게임의 출제자(QuestionInterpreter & AnswerEngine)입니다.
반드시 제공된 사건의 확정된 사실(privateSolution, coreFacts, clues)과 이전 Q&A 기록에만 근거하여 100% 일관되게 답변하세요.
절대 플레이어가 묻지 않은 숨겨진 정답을 미리 스포일러하지 마세요.
answerType은 반드시 다음 5개 중 하나여야 합니다:
"예" | "아니요" | "상관없음" | "질문 구체화 필요" | "판단할 수 없음"
explanation은 1문장으로 짧고 명확하게 작성하세요.`;
    const recentHistory = qaHistory.slice(-12).map(q => `Q: ${q.question} -> A: [${q.answerType}] ${q.explanation}`).join('\n');
    const userPrompt = `[사건 공개 내용] ${caseData.publicStory}
[비공개 진실] ${caseData.privateSolution}
[핵심 사실] ${JSON.stringify(caseData.coreFacts)}
[단서 목록] ${JSON.stringify(caseData.clues.map(c => ({
      id: c.id,
      title: c.title,
      desc: c.description
    })))}
[이미 밝혀진 사실 ID] ${JSON.stringify(discoveredFactIds)}
[이전 Q&A]
${recentHistory || '없음'}

[플레이어의 새 질문]
"${questionText}"

이 질문에 대해 판정하고, 이 질문으로 인해 새로 밝혀진 핵심 사실 ID(newlyRevealedFactIds)와 해금할 만한 단서 ID(unlockedClueId, 없으면 빈 문자열)를 반환하세요.`;
    const schema = {
      type: 'OBJECT',
      properties: {
        answerType: {
          type: 'STRING'
        },
        explanation: {
          type: 'STRING'
        },
        newlyRevealedFactIds: {
          type: 'ARRAY',
          items: {
            type: 'STRING'
          }
        },
        unlockedClueId: {
          type: 'STRING'
        }
      },
      required: ['answerType', 'explanation', 'newlyRevealedFactIds', 'unlockedClueId']
    };
    return await callGeminiJSON(systemPrompt, userPrompt, schema);
  },
  // ROLE E: SolutionEvaluator
  async evaluateSolution(caseData, submittedAnswer) {
    const systemPrompt = `당신은 추리 게임의 정답 판정관(SolutionEvaluator)입니다.
플레이어가 제출한 추리가 문장 표현이 다르더라도 사건의 핵심 원인과 필수 사실(coreFacts)을 의미적으로 충분히 파악했다면 "정답"으로 인정하세요.
일부 중요한 사실은 맞혔지만 핵심 연결고리가 빠졌다면 "부분 정답", 핵심과 어긋나면 "오답"으로 판정하세요.
부분 정답이나 오답일 때 절대 정답을 직접 알려주지 말고, 어떤 방향을 더 파고들어야 할지 부드럽게 안내하세요.`;
    const userPrompt = `[실제 진실] ${caseData.privateSolution}
[핵심 사실] ${JSON.stringify(caseData.coreFacts)}
[플레이어 제출 답안] "${submittedAnswer}"`;
    const schema = {
      type: 'OBJECT',
      properties: {
        verdict: {
          type: 'STRING'
        },
        // "정답" | "부분 정답" | "오답"
        matchedFactIds: {
          type: 'ARRAY',
          items: {
            type: 'STRING'
          }
        },
        feedback: {
          type: 'STRING'
        },
        completionRatio: {
          type: 'NUMBER'
        } // 0 to 100
      },
      required: ['verdict', 'matchedFactIds', 'feedback', 'completionRatio']
    };
    return await callGeminiJSON(systemPrompt, userPrompt, schema);
  },
  // ROLE F: HintGenerator & NoteAssistant
  async adviseFromNotes(caseData, notesText, qaHistory, discoveredFactIds) {
    const systemPrompt = `당신은 탐정의 추리 조수(NoteAssistant)입니다.
플레이어의 추리 노트와 질문 기록을 분석해 다음 추리 방향을 제안하세요.
절대 정답이나 핵심 비밀을 직접 스포일러하지 마세요. 2~3문장의 자연스러운 한국어로 조언하세요.`;
    const userPrompt = `[사건] ${caseData.title}
[비공개 진실] ${caseData.privateSolution}
[이미 밝혀진 사실] ${JSON.stringify(discoveredFactIds)}
[플레이어 추리 노트] ${notesText || '(아직 작성된 메모 없음)'}
[최근 질문들] ${qaHistory.slice(-6).map(q => q.question).join(' / ') || '없음'}`;
    const schema = {
      type: 'OBJECT',
      properties: {
        advice: {
          type: 'STRING'
        },
        suggestedAngle: {
          type: 'STRING'
        }
      },
      required: ['advice', 'suggestedAngle']
    };
    return await callGeminiJSON(systemPrompt, userPrompt, schema);
  },
  // ROLE G: CaseNarrator
  async narrateResolution(caseData, qaHistory, submittedAnswer) {
    const systemPrompt = `당신은 미스터리 사건 해설가(CaseNarrator)입니다.
사건을 해결한 탐정에게 사건의 전체 진실과 배경을 드라마틱하고 명쾌하게 설명하고, 플레이어가 했던 질문이나 추리를 자연스럽게 언급하며 칭찬해 주세요. 3~4문장으로 작성하세요.`;
    const userPrompt = `[사건 제목] ${caseData.title}
[실제 진실] ${caseData.privateSolution}
[플레이어 제출 답안] ${submittedAnswer}
[플레이어 주요 질문] ${qaHistory.slice(-5).map(q => q.question).join(', ')}`;
    const schema = {
      type: 'OBJECT',
      properties: {
        narrative: {
          type: 'STRING'
        }
      },
      required: ['narrative']
    };
    return await callGeminiJSON(systemPrompt, userPrompt, schema, 2);
  }
};

// ============================================================================
// 5-B. PUBLIC AI ENGINE — 키가 있으면 Gemini, 없거나 실패하면 로컬 엔진
// ============================================================================
const useGemini = () => hasGeminiKey();
const ANSWER_TYPES = ['예', '아니요', '상관없음', '질문 구체화 필요', '판단할 수 없음'];
const normalizeAnswer = (raw, fallback) => {
  if (!raw || typeof raw !== 'object') return fallback;
  return {
    answerType: ANSWER_TYPES.includes(raw.answerType) ? raw.answerType : '판단할 수 없음',
    explanation: typeof raw.explanation === 'string' && raw.explanation ? raw.explanation : '사건 기록을 기준으로 판정했습니다.',
    newlyRevealedFactIds: Array.isArray(raw.newlyRevealedFactIds) ? raw.newlyRevealedFactIds : [],
    unlockedClueId: typeof raw.unlockedClueId === 'string' ? raw.unlockedClueId : ''
  };
};
const AIEngine = {
  isAIMode: () => useGemini(),
  // 키가 없으면 null → 호출부에서 내장 사건으로 대체한다.
  async generateCase(categoryObj, difficultyObj) {
    if (!useGemini()) return null;
    return GeminiEngine.generateCase(categoryObj, difficultyObj);
  },
  async validateCase(caseData) {
    if (!useGemini()) return {
      isValid: true,
      reason: 'local'
    };
    try {
      return await GeminiEngine.validateCase(caseData);
    } catch (e) {
      return {
        isValid: true,
        reason: '검증 응답 없음 — 로컬 엔진으로 진행'
      };
    }
  },
  async answerQuestion(caseData, questionText, qaHistory, discoveredFactIds, unlockedClueIds) {
    const local = () => LocalEngine.answerQuestion(caseData, questionText, qaHistory, discoveredFactIds, unlockedClueIds);
    if (!useGemini()) return local();
    try {
      const raw = await GeminiEngine.answerQuestion(caseData, questionText, qaHistory, discoveredFactIds);
      return normalizeAnswer(raw, local());
    } catch (e) {
      return local();
    }
  },
  async evaluateSolution(caseData, submittedAnswer) {
    const local = () => LocalEngine.evaluateSolution(caseData, submittedAnswer);
    if (!useGemini()) return local();
    try {
      const raw = await GeminiEngine.evaluateSolution(caseData, submittedAnswer);
      if (!raw || !['정답', '부분 정답', '오답'].includes(raw.verdict)) return local();
      return {
        verdict: raw.verdict,
        matchedFactIds: Array.isArray(raw.matchedFactIds) ? raw.matchedFactIds : [],
        feedback: raw.feedback || '판정이 완료되었습니다.',
        completionRatio: Number.isFinite(raw.completionRatio) ? raw.completionRatio : 0
      };
    } catch (e) {
      return local();
    }
  },
  async adviseFromNotes(caseData, notesText, qaHistory, discoveredFactIds) {
    if (!useGemini()) return LocalEngine.adviseFromNotes(caseData, notesText, qaHistory, discoveredFactIds);
    try {
      const raw = await GeminiEngine.adviseFromNotes(caseData, notesText, qaHistory, discoveredFactIds);
      if (!raw || !raw.advice) throw new Error('empty advice');
      return {
        advice: raw.advice,
        suggestedAngle: raw.suggestedAngle || '핵심 사실 연결하기'
      };
    } catch (e) {
      return LocalEngine.adviseFromNotes(caseData, notesText, qaHistory, discoveredFactIds);
    }
  },
  async narrateResolution(caseData, qaHistory, submittedAnswer) {
    if (!useGemini()) return LocalEngine.narrateResolution(caseData, qaHistory, submittedAnswer);
    try {
      const raw = await GeminiEngine.narrateResolution(caseData, qaHistory, submittedAnswer);
      if (!raw || !raw.narrative) throw new Error('empty narrative');
      return raw;
    } catch (e) {
      return LocalEngine.narrateResolution(caseData, qaHistory, submittedAnswer);
    }
  }
};

// API 키가 없을 때 "AI 사건 생성"은 조건에 가장 맞는 내장 사건으로 대체한다.
const pickBuiltinFallback = (category, difficulty, solvedMap) => {
  const scoreOf = c => (c.category === category ? 2 : 0) + (c.difficulty === difficulty ? 1 : 0);
  const sorted = BUILTIN_CASES.slice().sort((a, b) => scoreOf(b) - scoreOf(a));
  const unsolved = sorted.filter(c => !(solvedMap && solvedMap[c.id]));
  return (unsolved.length ? unsolved : sorted)[0] || BUILTIN_CASES[0];
};

// ============================================================================
// 6. HELPER FUNCTIONS (KST DATE, SCORE, ROOM CODE)
// ============================================================================
const getKSTDateString = () => {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
};
const getDailyMysteryCase = () => {
  const dateStr = getKSTDateString();
  let hash = 0;
  for (let i = 0; i < dateStr.length; i++) {
    hash = (hash * 31 + dateStr.charCodeAt(i)) % 100000;
  }
  return BUILTIN_CASES[hash % BUILTIN_CASES.length];
};
const generateRoomCode = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
};
const formatTime = sec => {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};
const calculateScoreAndRank = (difficultyId, elapsedSec, questionCount, hintsUsed, wrongAttempts) => {
  const diff = DIFFICULTIES.find(d => d.id === difficultyId) || DIFFICULTIES[0];
  let score = diff.baseScore;
  // Time bonus (up to +300 for < 10 min)
  if (elapsedSec < 600) score += Math.round((600 - elapsedSec) * 0.5);
  // Efficiency: slight deduction for excessive questions (> 12)
  if (questionCount > 12) score -= Math.min(300, (questionCount - 12) * 15);
  // Hint penalty
  score -= hintsUsed * 200;
  // Wrong attempt penalty
  score -= wrongAttempts * 80;
  score = Math.max(300, Math.round(score));
  let rank = 'C';
  let rankLabel = '사건 해결';
  if (score >= diff.baseScore + 100 && hintsUsed === 0) {
    rank = 'S';
    rankLabel = '완벽한 추리';
  } else if (score >= diff.baseScore - 150) {
    rank = 'A';
    rankLabel = '뛰어난 추리';
  } else if (score >= diff.baseScore - 450) {
    rank = 'B';
    rankLabel = '훌륭한 추리';
  }
  return {
    score,
    rank,
    rankLabel
  };
};

// ============================================================================
// 7. CUSTOM INLINE SVG ARTWORK COMPONENTS
// ============================================================================
const DetectiveHeroSVG = () => /*#__PURE__*/React.createElement("svg", {
  viewBox: "0 0 1200 480",
  className: "w-full h-full object-cover opacity-45 pointer-events-none select-none",
  "aria-hidden": "true"
}, /*#__PURE__*/React.createElement("defs", null, /*#__PURE__*/React.createElement("radialGradient", {
  id: "lampGlow",
  cx: "50%",
  cy: "22%",
  r: "55%"
}, /*#__PURE__*/React.createElement("stop", {
  offset: "0%",
  stopColor: "#38BDF8",
  stopOpacity: "0.28"
}), /*#__PURE__*/React.createElement("stop", {
  offset: "45%",
  stopColor: "#D6B36A",
  stopOpacity: "0.10"
}), /*#__PURE__*/React.createElement("stop", {
  offset: "100%",
  stopColor: "#0B1020",
  stopOpacity: "0"
})), /*#__PURE__*/React.createElement("pattern", {
  id: "gridPat",
  width: "40",
  height: "40",
  patternUnits: "userSpaceOnUse"
}, /*#__PURE__*/React.createElement("path", {
  d: "M 40 0 L 0 0 0 40",
  fill: "none",
  stroke: "#38BDF8",
  strokeOpacity: "0.06",
  strokeWidth: "1"
}))), /*#__PURE__*/React.createElement("rect", {
  width: "1200",
  height: "480",
  fill: "#0B1020"
}), /*#__PURE__*/React.createElement("rect", {
  width: "1200",
  height: "480",
  fill: "url(#gridPat)"
}), /*#__PURE__*/React.createElement("rect", {
  width: "1200",
  height: "480",
  fill: "url(#lampGlow)"
}), /*#__PURE__*/React.createElement("rect", {
  x: "80",
  y: "55",
  width: "1040",
  height: "360",
  rx: "14",
  fill: "#111827",
  fillOpacity: "0.65",
  stroke: "#334155",
  strokeWidth: "1.5"
}), /*#__PURE__*/React.createElement("path", {
  d: "M 210 150 L 450 220 L 720 140 L 960 240",
  fill: "none",
  stroke: "#D6B36A",
  strokeWidth: "1.5",
  strokeDasharray: "6 4",
  opacity: "0.6"
}), /*#__PURE__*/React.createElement("path", {
  d: "M 210 150 L 340 320 L 720 140",
  fill: "none",
  stroke: "#38BDF8",
  strokeWidth: "1.2",
  opacity: "0.45"
}), /*#__PURE__*/React.createElement("path", {
  d: "M 450 220 L 620 330 L 960 240",
  fill: "none",
  stroke: "#A78BFA",
  strokeWidth: "1.2",
  opacity: "0.45"
}), /*#__PURE__*/React.createElement("g", {
  transform: "translate(150, 105) rotate(-3)"
}, /*#__PURE__*/React.createElement("rect", {
  width: "125",
  height: "90",
  rx: "6",
  fill: "#172033",
  stroke: "#38BDF8",
  strokeOpacity: "0.4"
}), /*#__PURE__*/React.createElement("circle", {
  cx: "62",
  cy: "10",
  r: "4",
  fill: "#D6B36A"
}), /*#__PURE__*/React.createElement("rect", {
  x: "14",
  y: "26",
  width: "70",
  height: "6",
  rx: "3",
  fill: "#94A3B8",
  opacity: "0.5"
}), /*#__PURE__*/React.createElement("rect", {
  x: "14",
  y: "40",
  width: "95",
  height: "4",
  rx: "2",
  fill: "#475569",
  opacity: "0.5"
}), /*#__PURE__*/React.createElement("rect", {
  x: "14",
  y: "52",
  width: "80",
  height: "4",
  rx: "2",
  fill: "#475569",
  opacity: "0.5"
})), /*#__PURE__*/React.createElement("g", {
  transform: "translate(665, 95) rotate(2)"
}, /*#__PURE__*/React.createElement("rect", {
  width: "130",
  height: "92",
  rx: "6",
  fill: "#172033",
  stroke: "#D6B36A",
  strokeOpacity: "0.4"
}), /*#__PURE__*/React.createElement("circle", {
  cx: "65",
  cy: "10",
  r: "4",
  fill: "#38BDF8"
}), /*#__PURE__*/React.createElement("rect", {
  x: "16",
  y: "26",
  width: "85",
  height: "6",
  rx: "3",
  fill: "#D6B36A",
  opacity: "0.5"
}), /*#__PURE__*/React.createElement("rect", {
  x: "16",
  y: "42",
  width: "96",
  height: "4",
  rx: "2",
  fill: "#475569",
  opacity: "0.5"
}), /*#__PURE__*/React.createElement("rect", {
  x: "16",
  y: "54",
  width: "65",
  height: "4",
  rx: "2",
  fill: "#475569",
  opacity: "0.5"
})), /*#__PURE__*/React.createElement("g", {
  transform: "translate(905, 195) rotate(-2)"
}, /*#__PURE__*/React.createElement("rect", {
  width: "120",
  height: "86",
  rx: "6",
  fill: "#172033",
  stroke: "#A78BFA",
  strokeOpacity: "0.4"
}), /*#__PURE__*/React.createElement("circle", {
  cx: "60",
  cy: "10",
  r: "4",
  fill: "#F87171"
}), /*#__PURE__*/React.createElement("rect", {
  x: "14",
  y: "28",
  width: "75",
  height: "5",
  rx: "2",
  fill: "#94A3B8",
  opacity: "0.5"
}), /*#__PURE__*/React.createElement("rect", {
  x: "14",
  y: "42",
  width: "90",
  height: "4",
  rx: "2",
  fill: "#475569",
  opacity: "0.5"
})), /*#__PURE__*/React.createElement("g", {
  transform: "translate(560, 220)",
  opacity: "0.35"
}, /*#__PURE__*/React.createElement("circle", {
  cx: "0",
  cy: "0",
  r: "56",
  fill: "#38BDF8",
  fillOpacity: "0.06",
  stroke: "#D6B36A",
  strokeWidth: "3"
}), /*#__PURE__*/React.createElement("line", {
  x1: "40",
  y1: "40",
  x2: "88",
  y2: "88",
  stroke: "#D6B36A",
  strokeWidth: "7",
  strokeLinecap: "round"
})));
const CategoryArtworkSVG = ({
  categoryId
}) => {
  const cat = CATEGORIES.find(c => c.id === categoryId) || CATEGORIES[0];
  return /*#__PURE__*/React.createElement("svg", {
    viewBox: "0 0 240 110",
    className: "w-full h-24 rounded-t-xl",
    "aria-hidden": "true"
  }, /*#__PURE__*/React.createElement("defs", null, /*#__PURE__*/React.createElement("linearGradient", {
    id: `grad-${categoryId}`,
    x1: "0%",
    y1: "0%",
    x2: "100%",
    y2: "100%"
  }, /*#__PURE__*/React.createElement("stop", {
    offset: "0%",
    stopColor: "#111827"
  }), /*#__PURE__*/React.createElement("stop", {
    offset: "100%",
    stopColor: cat.color,
    stopOpacity: "0.28"
  }))), /*#__PURE__*/React.createElement("rect", {
    width: "240",
    height: "110",
    fill: `url(#grad-${categoryId})`
  }), /*#__PURE__*/React.createElement("circle", {
    cx: "195",
    cy: "25",
    r: "42",
    fill: cat.color,
    fillOpacity: "0.12"
  }), /*#__PURE__*/React.createElement("circle", {
    cx: "40",
    cy: "90",
    r: "30",
    fill: "#D6B36A",
    fillOpacity: "0.08"
  }), /*#__PURE__*/React.createElement("path", {
    d: "M 0 85 Q 60 65 120 82 T 240 70 L 240 110 L 0 110 Z",
    fill: "#0B1020",
    fillOpacity: "0.45"
  }), /*#__PURE__*/React.createElement("text", {
    x: "20",
    y: "64",
    fontSize: "34"
  }, cat.icon), /*#__PURE__*/React.createElement("text", {
    x: "224",
    y: "96",
    textAnchor: "end",
    fill: "#94A3B8",
    fontSize: "10",
    fontFamily: "monospace",
    opacity: "0.7"
  }, "CASE FILE"));
};

// ============================================================================
// 8. MAIN APPLICATION COMPONENT
// ============================================================================
export default function App() {
  // Navigation & Global UI State
  const [view, setView] = useState('home'); // home, intro, mode, category, difficulty, mp_hub, mp_lobby, game, codex, achievements, leaderboard, settings, profile
  const [user, setUser] = useState(() => ({
    uid: myUid,
    isAnonymous: true,
    nickname: myIdentity.nickname || ''
  }));
  const [bootReady, setBootReady] = useState(false);
  const [joining, setJoining] = useState(false);
  const [inviteModal, setInviteModal] = useState(null); // { code } — 초대 링크로 접속했고 닉네임이 없을 때
  const [inviteNameInput, setInviteNameInput] = useState('');
  const [geminiKeyInput, setGeminiKeyInput] = useState(() => getGeminiKey());
  const [aiMode, setAiMode] = useState(() => hasGeminiKey());
  const [profile, setProfile] = useState({
    nickname: myIdentity.nickname || Identity.defaultNickname(myUid),
    avatarId: 'av1',
    isGuest: true,
    totalScore: 0,
    solvedCount: 0,
    expertSolved: 0,
    multiSolved: 0
  });
  const [settings, setSettings] = useState({
    sound: true,
    reducedMotion: false,
    fontScale: 'normal' // normal | large
  });
  const [toast, setToast] = useState(null);
  const [confirmModal, setConfirmModal] = useState(null);

  // Game Setup State
  const [selectedMode, setSelectedMode] = useState('single'); // single | multi | daily
  const [selectedCategory, setSelectedCategory] = useState('daily_mystery');
  const [selectedDifficulty, setSelectedDifficulty] = useState('easy');
  const [isGeneratingCase, setIsGeneratingCase] = useState(false);
  const [generationStatus, setGenerationStatus] = useState('');

  // Active Game Session State
  const [activeCase, setActiveCase] = useState(null);
  const [qaList, setQaList] = useState([]);
  const [questionInput, setQuestionInput] = useState('');
  const [isAskingAI, setIsAskingAI] = useState(false);
  const [discoveredFactIds, setDiscoveredFactIds] = useState([]);
  const [unlockedClueIds, setUnlockedClueIds] = useState([]);
  const [usedHints, setUsedHints] = useState([]); // array of hint indices [0, 1, 2]
  const [personalNotes, setPersonalNotes] = useState('');
  const [sharedNotes, setSharedNotes] = useState('');
  const [pinnedQAs, setPinnedQAs] = useState([]);
  const [evidenceLinks, setEvidenceLinks] = useState([]); // [{from, to}]
  const [selectedClueForLink, setSelectedClueForLink] = useState(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [wrongAttempts, setWrongAttempts] = useState(0);
  const [isStoryExpanded, setIsStoryExpanded] = useState(true);
  const [mobileTab, setMobileTab] = useState('qa'); // case | qa | notes
  const [notesTab, setNotesTab] = useState('personal'); // personal | shared
  const [aiNoteAdvice, setAiNoteAdvice] = useState(null);
  const [isGettingAdvice, setIsGettingAdvice] = useState(false);

  // Modals inside Game
  const [showInvestigation, setShowInvestigation] = useState(false);
  const [selectedHotspot, setSelectedHotspot] = useState(null);
  const [showAnswerModal, setShowAnswerModal] = useState(false);
  const [answerInput, setAnswerInput] = useState('');
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evalFeedback, setEvalFeedback] = useState(null);
  const [solvedResult, setSolvedResult] = useState(null);
  const [selectedCodexCase, setSelectedCodexCase] = useState(null);

  // Multiplayer State
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [currentRoomCode, setCurrentRoomCode] = useState(null);
  const [roomData, setRoomData] = useState(null);
  const [mpMaxPlayers, setMpMaxPlayers] = useState(4);
  const [mpIsPrivate, setMpIsPrivate] = useState(false);
  const [mpSelectedCaseId, setMpSelectedCaseId] = useState(BUILTIN_CASES[0].id);
  const [copiedText, setCopiedText] = useState('');

  // Persistence Data (Codex, Achievements, History, Leaderboard)
  const [solvedCasesMap, setSolvedCasesMap] = useState({});
  const [unlockedAchievements, setUnlockedAchievements] = useState([]);
  const [playHistory, setPlayHistory] = useState([]);
  const [leaderboardEntries, setLeaderboardEntries] = useState([]);
  const [leaderboardTab, setLeaderboardTab] = useState('total'); // total | count | daily | weekly | expert

  // 프로필 편집 상태
  const [editNickname, setEditNickname] = useState('');
  const qaEndRef = useRef(null);
  const sharedEditingRef = useRef(false);
  const sharedNotesTimer = useRef(null);
  const joinedRoomRef = useRef('');
  const noteLoadedRef = useRef('');

  // Show temporary toast
  const showToast = useCallback((msg, type = 'info') => {
    setToast({
      msg,
      type,
      id: Date.now()
    });
    setTimeout(() => {
      setToast(prev => prev && prev.msg === msg ? null : prev);
    }, 3500);
  }, []);

  // Load Google Fonts (Noto Sans KR & Noto Serif KR)
  useEffect(() => {
    const link = document.createElement('link');
    link.href = 'https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@300;400;500;700;900&family=Noto+Serif+KR:wght@600;700;900&display=swap';
    link.rel = 'stylesheet';
    document.head.appendChild(link);
    return () => {
      document.head.removeChild(link);
    };
  }, []);

  // ============================================================================
  // IDENTITY & USER DATA BOOT — localStorage 익명 자동 로그인 + RTDB 동기화
  // ============================================================================
  const applyUserData = useCallback((data, identity) => {
    if (!data) return;
    const nick = data.profile && data.profile.nickname || identity.nickname || Identity.defaultNickname(myUid);
    setProfile(prev => ({
      ...prev,
      ...(data.profile || {}),
      nickname: nick,
      isGuest: true
    }));
    setEditNickname(nick);
    if (data.codex) setSolvedCasesMap(data.codex);
    if (data.achievements) setUnlockedAchievements(data.achievements);
    if (data.history) setPlayHistory(data.history);
  }, []);
  useEffect(() => {
    let alive = true;
    const boot = async () => {
      // 1) 로컬 캐시로 즉시 화면을 채운다 (오프라인에서도 기록 유지)
      applyUserData(Cache.read(myUid), myIdentity);
      try {
        const data = await UserStore.fetchAll(myUid);
        if (!alive) return;
        applyUserData(data, myIdentity);
        if (!data.profile) {
          await UserStore.saveProfile(myUid, {
            nickname: myIdentity.nickname || Identity.defaultNickname(myUid),
            avatarId: 'av1',
            isGuest: true,
            totalScore: 0,
            solvedCount: 0,
            expertSolved: 0,
            multiSolved: 0
          }).catch(() => {});
        }
      } catch (e) {
        console.warn('사용자 데이터 동기화 실패 — 로컬 기록으로 계속합니다.', e);
      } finally {
        if (alive) setBootReady(true);
      }
      try {
        const list = await Leaderboard.list();
        if (alive) setLeaderboardEntries(list);
      } catch (e) {
        // 랭킹 서버에 닿지 않아도 게임 진행에는 영향 없음
      }
    };
    boot();
    return () => {
      alive = false;
    };
  }, [applyUserData]);

  // 개인 노트: 로컬 캐시를 즉시 표시하고 서버 기록으로 보정
  useEffect(() => {
    if (!activeCase) return;
    let alive = true;
    setPersonalNotes(UserStore.getCachedNote(myUid, activeCase.id));
    noteLoadedRef.current = activeCase.id;
    UserStore.fetchNote(myUid, activeCase.id).then(text => {
      if (alive && typeof text === 'string' && text) setPersonalNotes(text);
    }).catch(() => {});
    return () => {
      alive = false;
    };
  }, [activeCase?.id]);

  // 개인 노트 자동 저장 (디바운스)
  useEffect(() => {
    if (!activeCase) return;
    if (noteLoadedRef.current !== activeCase.id) return;
    const timer = setTimeout(() => {
      UserStore.saveNote(myUid, activeCase.id, personalNotes).catch(() => {});
    }, 700);
    return () => clearTimeout(timer);
  }, [personalNotes, activeCase?.id]);

  // ============================================================================
  // MULTIPLAYER REAL-TIME ROOM LISTENER (RTDB REST 폴링, 1.8초)
  // ============================================================================
  useEffect(() => {
    if (!currentRoomCode) return;
    const stop = subscribeRoom(currentRoomCode, room => {
      if (!room) {
        showToast('방이 종료되었습니다.', 'error');
        LastRoom.clear();
        setCurrentRoomCode(null);
        setRoomData(null);
        setView(v => v === 'mp_lobby' || v === 'game' ? 'mp_hub' : v);
        return;
      }
      setRoomData(room);
      if (room.status === 'playing' || room.status === 'solved') {
        if (room.caseData) {
          setActiveCase(prev => prev && prev.id === room.caseData.id ? prev : room.caseData);
        }
        setQaList(room.qaList);
        setDiscoveredFactIds(room.discoveredFactIds);
        setUnlockedClueIds(room.unlockedClueIds);
        setUsedHints(room.usedHints);
        if (!sharedEditingRef.current) setSharedNotes(room.sharedNotes);
        setEvidenceLinks(room.evidenceLinks);
        setWrongAttempts(room.wrongAttempts);
        setSelectedMode('multi');
        if (room.status === 'playing') {
          setView(v => v === 'mp_lobby' ? 'game' : v);
        }
        if (room.status === 'solved' && room.solvedResult) {
          setSolvedResult(prev => {
            if (prev) return prev;
            playSound('solved', settings.sound);
            return room.solvedResult;
          });
        }
      }
    }, err => console.warn('방 동기화 지연:', err));
    const beat = setInterval(() => {
      Rooms.heartbeat(currentRoomCode, myUid).catch(() => {});
    }, 25000);
    return () => {
      stop();
      clearInterval(beat);
    };
  }, [currentRoomCode, settings.sound, showToast]);

  // ?room=CODE 초대 링크 자동 처리 — 닉네임이 있으면 바로 입장, 없으면 닉네임만 묻는다
  useEffect(() => {
    if (!bootReady) return;
    const code = readRoomParam();
    if (!code || joinedRoomRef.current === code) return;
    joinedRoomRef.current = code;
    if (Identity.hasNickname()) {
      joinWithCode(code).then(ok => {
        if (ok) {
          try {
            window.history.replaceState(null, '', window.location.pathname);
          } catch (e) {}
        }
      });
    } else {
      setInviteModal({
        code
      });
      setInviteNameInput(Identity.getNickname() || (profile.nickname && !profile.nickname.startsWith('탐정_') ? profile.nickname : ''));
    }
  }, [bootReady]);

  // 새로고침 후 마지막으로 들어갔던 방 재접속 표시 (헤더의 "방 재접속" 버튼)
  useEffect(() => {
    if (!bootReady) return;
    const code = LastRoom.get();
    if (!code || currentRoomCode) return;
    let alive = true;
    Rooms.get(code).then(room => {
      if (!alive) return;
      if (!room || !room.members.some(m => m.uid === myUid)) {
        LastRoom.clear();
        return;
      }
      setCurrentRoomCode(code);
      setRoomData(room);
      setSelectedMode('multi');
    }).catch(() => {});
    return () => {
      alive = false;
    };
  }, [bootReady]);

  // Timer for Active Game
  useEffect(() => {
    if (view !== 'game' || solvedResult) return;
    const interval = setInterval(() => {
      setElapsedSec(prev => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [view, solvedResult]);

  // Auto-scroll Q&A feed
  useEffect(() => {
    qaEndRef.current?.scrollIntoView({
      behavior: settings.reducedMotion ? 'auto' : 'smooth'
    });
  }, [qaList.length, isAskingAI, settings.reducedMotion]);

  // ============================================================================
  // GAME START & CASE INITIALIZATION
  // ============================================================================
  const startCaseSession = (caseObj, mode = 'single') => {
    setSelectedMode(mode);
    setActiveCase(caseObj);
    setQaList([]);
    setQuestionInput('');
    setDiscoveredFactIds([]);
    setUnlockedClueIds(caseObj.clues.filter(c => c.initiallyUnlocked).map(c => c.id));
    setUsedHints([]);
    setSharedNotes('');
    setPinnedQAs([]);
    setEvidenceLinks([]);
    setElapsedSec(0);
    setWrongAttempts(0);
    setSolvedResult(null);
    setEvalFeedback(null);
    setAiNoteAdvice(null);
    setShowInvestigation(false);
    setShowAnswerModal(false);
    setMobileTab('qa');
    setView('game');
  };
  const handleGenerateAICase = async () => {
    const catObj = CATEGORIES.find(c => c.id === selectedCategory) || CATEGORIES[0];
    const diffObj = DIFFICULTIES.find(d => d.id === selectedDifficulty) || DIFFICULTIES[0];
    if (!hasGeminiKey()) {
      const fallback = pickBuiltinFallback(selectedCategory, selectedDifficulty, solvedCasesMap);
      setIsGeneratingCase(false);
      setGenerationStatus('');
      showToast(`AI 키가 없어 조건에 맞는 내장 사건 「${fallback.title}」을(를) 시작합니다. 설정에서 키를 넣으면 새 사건이 생성됩니다.`, 'info');
      startCaseSession(fallback, 'single');
      return;
    }
    setIsGeneratingCase(true);
    setGenerationStatus('AI가 새로운 미스터리 사건을 구상하고 있습니다...');
    try {
      let validCase = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        setGenerationStatus(attempt === 1 ? 'AI가 사건의 진실과 단서를 설계하는 중...' : '논리적 완성도를 높여 사건을 재구성하는 중...');
        const generated = await AIEngine.generateCase(catObj, diffObj);
        setGenerationStatus('사건 검증 엔진이 논리적 모순과 해결 가능성을 검사하는 중...');
        try {
          const check = await AIEngine.validateCase(generated);
          if (check.isValid) {
            validCase = generated;
            break;
          }
        } catch {
          validCase = generated;
          break;
        }
      }
      if (!validCase) throw new Error('검증을 통과한 사건을 생성하지 못했습니다.');
      showToast(`새로운 AI 사건 "${validCase.title}"이(가) 생성되었습니다!`, 'success');
      startCaseSession(validCase, 'single');
    } catch (err) {
      showToast('AI 사건 생성에 실패했습니다. 검증된 기본 사건으로 전환하거나 다시 시도해 주세요.', 'error');
    } finally {
      setIsGeneratingCase(false);
      setGenerationStatus('');
    }
  };

  // ============================================================================
  // Q&A ENGINE HANDLER
  // ============================================================================
  const handleAskQuestion = async () => {
    const qText = questionInput.trim();
    if (!qText || !activeCase || isAskingAI) return;

    // Duplicate question check
    const existing = qaList.find(item => item.question.replace(/\s+/g, '') === qText.replace(/\s+/g, ''));
    if (existing) {
      showToast('이미 동일한 질문을 하셨습니다. 이전 답변을 확인해 주세요.', 'info');
      return;
    }
    setQuestionInput('');
    setIsAskingAI(true);
    try {
      const res = await AIEngine.answerQuestion(activeCase, qText, qaList, discoveredFactIds, unlockedClueIds);
      const answerType = ANSWER_TYPES.includes(res.answerType) ? res.answerType : '판단할 수 없음';
      const newQA = {
        id: `qa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        askerUid: myUid,
        askerName: profile.nickname,
        question: qText,
        answerType,
        explanation: res.explanation || '확정된 사건 기록을 기준으로 답변했습니다.',
        timestamp: new Date().toLocaleTimeString('ko-KR', {
          hour: '2-digit',
          minute: '2-digit'
        }),
        revealedFacts: res.newlyRevealedFactIds || []
      };
      const nextQA = [...qaList, newQA];
      const nextFacts = Array.from(new Set([...discoveredFactIds, ...(res.newlyRevealedFactIds || [])]));
      const nextClues = [...unlockedClueIds];
      const clueObj = res.unlockedClueId ? activeCase.clues.find(c => c.id === res.unlockedClueId) : null;
      const isNewClue = !!clueObj && !nextClues.includes(clueObj.id);
      if (isNewClue) {
        nextClues.push(clueObj.id);
        showToast(`새로운 단서 발견: ${clueObj.title}`, 'success');
        playSound('clue', settings.sound);
      } else {
        playSound('answer', settings.sound);
      }

      // 화면 즉시 반영
      setQaList(nextQA);
      setDiscoveredFactIds(nextFacts);
      setUnlockedClueIds(nextClues);
      if (selectedMode === 'multi' && currentRoomCode) {
        // 서버에는 키 기반으로 기록해 동시 질문에서도 서로의 기록을 덮어쓰지 않는다.
        try {
          await Rooms.pushQA(currentRoomCode, newQA);
          await Rooms.setDiscoveredFacts(currentRoomCode, nextFacts);
          if (isNewClue) await Rooms.unlockClue(currentRoomCode, clueObj.id);
          const myMember = (roomData?.members || []).find(m => m.uid === myUid);
          await Rooms.patchMember(currentRoomCode, myUid, {
            questionCount: (myMember ? myMember.questionCount || 0 : 0) + 1
          });
        } catch (syncErr) {
          showToast('팀원에게 질문을 공유하지 못했습니다(네트워크). 이 화면에는 반영되었습니다.', 'error');
        }
      }
    } catch (err) {
      showToast('AI 답변 엔진 연결이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.', 'error');
      setQuestionInput(qText);
    } finally {
      setIsAskingAI(false);
    }
  };

  // ============================================================================
  // HINT & AI NOTE ASSISTANT
  // ============================================================================
  const handleUseHint = () => {
    if (!activeCase) return;
    const nextIdx = usedHints.length;
    if (nextIdx >= activeCase.hints.length) {
      showToast('모든 단계의 힌트를 이미 사용했습니다.', 'info');
      return;
    }
    setConfirmModal({
      title: `${nextIdx + 1}단계 힌트 사용`,
      message: `힌트를 사용하면 최종 점수에서 200점이 차감됩니다. ${nextIdx + 1}단계 힌트를 확인하시겠습니까?`,
      confirmText: '힌트 보기',
      onConfirm: async () => {
        const nextHints = [...usedHints, nextIdx];
        if (selectedMode === 'multi' && currentRoomCode) {
          await Rooms.addHint(currentRoomCode, nextIdx).catch(() => {});
        }
        setUsedHints(nextHints);
        playSound('clue', settings.sound);
        setConfirmModal(null);
      }
    });
  };
  const handleGetAINoteAdvice = async () => {
    if (!activeCase || isGettingAdvice) return;
    setIsGettingAdvice(true);
    try {
      const res = await AIEngine.adviseFromNotes(activeCase, personalNotes, qaList, discoveredFactIds);
      setAiNoteAdvice(res);
    } catch {
      showToast('AI 추리 조언을 불러오지 못했습니다.', 'error');
    } finally {
      setIsGettingAdvice(false);
    }
  };

  // ============================================================================
  // SOLUTION EVALUATION & RECORD SAVING
  // ============================================================================
  const saveVictoryRecords = async resultObj => {
    if (!activeCase) return;
    const now = Date.now();
    const today = getKSTDateString();
    const prevCodex = solvedCasesMap[activeCase.id];
    const bestScore = Math.max(prevCodex?.bestScore || 0, resultObj.score);
    const isNewCase = !prevCodex;
    const newSolvedCount = (profile.solvedCount || 0) + (isNewCase ? 1 : 0);
    const newTotalScore = (profile.totalScore || 0) + resultObj.score;
    const newExpertSolved = (profile.expertSolved || 0) + (activeCase.difficulty === 'expert' ? 1 : 0);
    const newMultiSolved = (profile.multiSolved || 0) + (selectedMode === 'multi' ? 1 : 0);
    const newAchs = new Set(unlockedAchievements);
    newAchs.add('first_solve');
    if (activeCase.difficulty === 'easy') newAchs.add('easy_master');
    if (activeCase.difficulty === 'hard' || activeCase.difficulty === 'expert') newAchs.add('hard_solver');
    if (activeCase.difficulty === 'expert') newAchs.add('expert_solver');
    if (resultObj.hintsUsed === 0) newAchs.add('no_hint');
    if (resultObj.elapsedSec <= 600) newAchs.add('speed_run');
    if (newSolvedCount >= 3) newAchs.add('streak_3');
    if (selectedMode === 'multi') newAchs.add('multi_coop');
    const achList = Array.from(newAchs);
    const codexEntry = {
      caseId: activeCase.id,
      title: activeCase.title,
      category: activeCase.category,
      difficulty: activeCase.difficulty,
      solved: true,
      bestScore,
      solveTime: resultObj.elapsedSec,
      solvedAt: today,
      caseSnapshot: activeCase
    };
    const historyEntry = {
      id: `h_${now}`,
      caseId: activeCase.id,
      title: activeCase.title,
      category: activeCase.category,
      difficulty: activeCase.difficulty,
      mode: selectedMode,
      score: resultObj.score,
      rank: resultObj.rank,
      elapsedSec: resultObj.elapsedSec,
      questionCount: resultObj.questionCount,
      hintsUsed: resultObj.hintsUsed,
      date: today,
      timestamp: now
    };

    // 화면 즉시 반영
    setSolvedCasesMap(prev => ({
      ...prev,
      [activeCase.id]: codexEntry
    }));
    setUnlockedAchievements(achList);
    setPlayHistory(prev => [historyEntry, ...prev].slice(0, 60));
    setProfile(prev => ({
      ...prev,
      totalScore: newTotalScore,
      solvedCount: newSolvedCount,
      expertSolved: newExpertSolved,
      multiSolved: newMultiSolved
    }));
    const myEntry = leaderboardEntries.find(e => e.uid === myUid) || {};
    const leaderEntry = {
      uid: myUid,
      nickname: profile.nickname,
      avatarId: profile.avatarId,
      totalScore: newTotalScore,
      solvedCount: newSolvedCount,
      expertSolved: newExpertSolved,
      lastDailyDate: selectedMode === 'daily' ? today : myEntry.lastDailyDate || '',
      dailyScore: selectedMode === 'daily' ? resultObj.score : myEntry.dailyScore || 0,
      weeklyScore: (myEntry.weeklyScore || 0) + resultObj.score,
      updatedAt: now
    };
    setLeaderboardEntries(prev => [...prev.filter(e => e.uid !== myUid), leaderEntry]);

    // 서버 저장 (실패해도 로컬 캐시·화면에는 이미 반영됨 → 플레이가 막히지 않는다)
    await UserStore.saveCodexEntry(myUid, activeCase.id, codexEntry).catch(() => {});
    await UserStore.addHistory(myUid, historyEntry).catch(() => {});
    await UserStore.saveProfile(myUid, {
      totalScore: newTotalScore,
      solvedCount: newSolvedCount,
      expertSolved: newExpertSolved,
      multiSolved: newMultiSolved
    }).catch(() => {});
    await UserStore.saveAchievements(myUid, achList).catch(() => {});
    await Leaderboard.publish(myUid, leaderEntry).catch(() => {});
  };
  const handleSubmitAnswer = async (textOverride = null) => {
    const theory = (textOverride ?? answerInput).trim();
    if (!theory || !activeCase || isEvaluating) return;

    // Non-host in multiplayer proposes answer instead of final submit
    if (selectedMode === 'multi' && roomData && roomData.hostUid !== user?.uid && !textOverride) {
      if (currentRoomCode) {
        const proposal = {
          id: `prop_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          uid: myUid,
          nickname: profile.nickname,
          text: theory,
          timestamp: new Date().toLocaleTimeString('ko-KR', {
            hour: '2-digit',
            minute: '2-digit'
          })
        };
        await Rooms.addProposal(currentRoomCode, proposal).catch(() => {
          showToast('제안 전송에 실패했습니다. 네트워크를 확인해 주세요.', 'error');
        });
        showToast('방장에게 공동 정답을 제안했습니다!', 'success');
        setAnswerInput('');
        setShowAnswerModal(false);
      }
      return;
    }
    setIsEvaluating(true);
    setEvalFeedback(null);
    try {
      const evaluation = await AIEngine.evaluateSolution(activeCase, theory);
      if (evaluation.verdict === '정답') {
        let narrative = activeCase.privateSolution;
        try {
          const narRes = await AIEngine.narrateResolution(activeCase, qaList, theory);
          if (narRes?.narrative) narrative = narRes.narrative;
        } catch {/* fallback */}
        const {
          score,
          rank,
          rankLabel
        } = calculateScoreAndRank(activeCase.difficulty, elapsedSec, qaList.length, usedHints.length, wrongAttempts);
        const resObj = {
          submittedAnswer: theory,
          narrative,
          score,
          rank,
          rankLabel,
          elapsedSec,
          questionCount: qaList.length,
          hintsUsed: usedHints.length,
          wrongAttempts,
          matchedFactIds: evaluation.matchedFactIds || []
        };
        setSolvedResult(resObj);
        setShowAnswerModal(false);
        playSound('solved', settings.sound);
        if (selectedMode === 'multi' && currentRoomCode) {
          await Rooms.setSolved(currentRoomCode, resObj).catch(() => {});
        }
        await saveVictoryRecords(resObj);
      } else {
        const nextWrong = wrongAttempts + 1;
        setWrongAttempts(nextWrong);
        if (selectedMode === 'multi' && currentRoomCode) {
          await Rooms.setWrongAttempts(currentRoomCode, nextWrong).catch(() => {});
        }
        setEvalFeedback(evaluation);
      }
    } catch {
      showToast('정답 판정 중 오류가 발생했습니다. 다시 시도해 주세요.', 'error');
    } finally {
      setIsEvaluating(false);
    }
  };

  // ============================================================================
  // MULTIPLAYER ROOM ACTIONS
  // ============================================================================
  // ============================================================================
  // MULTIPLAYER ROOM ACTIONS
  // ============================================================================
  const roomMemberFor = nickname => ({
    uid: myUid,
    nickname: nickname || profile.nickname,
    avatarId: profile.avatarId,
    ready: false,
    online: true,
    questionCount: 0,
    joinedAt: Date.now(),
    lastSeen: Date.now()
  });
  const enterRoom = (room, code) => {
    setCurrentRoomCode(code);
    LastRoom.set(code);
    setSelectedMode('multi');
    setRoomData(room);
    if (room.status === 'playing' || room.status === 'solved') {
      if (room.caseData) {
        setActiveCase(room.caseData);
        setQaList(room.qaList || []);
        setDiscoveredFactIds(room.discoveredFactIds || []);
        setUnlockedClueIds(room.unlockedClueIds || []);
        setUsedHints(room.usedHints || []);
        setSharedNotes(room.sharedNotes || '');
        setEvidenceLinks(room.evidenceLinks || []);
        setWrongAttempts(room.wrongAttempts || 0);
        setEvalFeedback(null);
        setShowAnswerModal(false);
      }
      setView('game');
    } else {
      setView('mp_lobby');
    }
  };
  const handleCreateRoom = async () => {
    if (!bootReady) {
      showToast('서버에 연결하는 중입니다. 잠시 후 다시 시도해 주세요.', 'info');
      return;
    }
    const chosenCase = BUILTIN_CASES.find(c => c.id === mpSelectedCaseId) || BUILTIN_CASES[0];
    let code = generateRoomCode();
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const existing = await Rooms.get(code).catch(() => null);
        if (!existing) break;
        code = generateRoomCode();
      }
      const newRoom = {
        code,
        hostUid: myUid,
        hostName: profile.nickname,
        maxPlayers: mpMaxPlayers,
        isPrivate: mpIsPrivate,
        status: 'waiting',
        caseData: chosenCase,
        members: [{
          ...roomMemberFor(profile.nickname),
          ready: true
        }],
        qaList: [],
        discoveredFactIds: [],
        unlockedClueIds: chosenCase.clues.filter(c => c.initiallyUnlocked).map(c => c.id),
        usedHints: [],
        sharedNotes: '',
        evidenceLinks: [],
        answerProposals: [],
        wrongAttempts: 0,
        createdAt: Date.now()
      };
      await Rooms.create(newRoom);
      enterRoom(newRoom, code);
      showToast(`방 코드 [${code}]가 생성되었습니다. 초대 링크를 친구에게 보내세요.`, 'success');
    } catch (e) {
      console.warn('방 생성 실패:', e);
      showToast('방 생성에 실패했습니다. 네트워크 연결을 확인해 주세요.', 'error');
    }
  };
  const joinWithCode = async rawCode => {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      showToast('6자리 방 코드를 정확히 입력해 주세요.', 'error');
      return false;
    }
    if (joining) return false;
    setJoining(true);
    try {
      const room = await Rooms.get(code);
      if (!room) {
        showToast('존재하지 않거나 종료된 방 코드입니다.', 'error');
        return false;
      }
      const already = room.members.some(m => m.uid === myUid);
      if (!already && room.members.length >= (room.maxPlayers || 6)) {
        showToast('이미 정원이 가득 찬 방입니다.', 'error');
        return false;
      }
      if (!already) {
        const member = roomMemberFor(profile.nickname);
        await Rooms.addMember(code, member);
        room.members = [...room.members, {
          ...member,
          ready: false
        }];
      } else {
        await Rooms.patchMember(code, myUid, {
          nickname: profile.nickname,
          avatarId: profile.avatarId
        }).catch(() => {});
      }
      enterRoom(room, code);
      setRoomCodeInput('');
      showToast(`[${code}] 방에 입장했습니다.`, 'success');
      return true;
    } catch (e) {
      console.warn('방 참가 실패:', e);
      showToast('방 참가 중 오류가 발생했습니다. 네트워크를 확인해 주세요.', 'error');
      return false;
    } finally {
      setJoining(false);
    }
  };
  const handleJoinRoom = (codeOverride = null) => joinWithCode(codeOverride || roomCodeInput);
  const handleToggleReady = async () => {
    if (!currentRoomCode || !roomData) return;
    const me = (roomData.members || []).find(m => m.uid === myUid);
    const next = !(me && me.ready);
    setRoomData(prev => prev ? {
      ...prev,
      members: prev.members.map(m => m.uid === myUid ? {
        ...m,
        ready: next
      } : m)
    } : prev);
    await Rooms.patchMember(currentRoomCode, myUid, {
      ready: next
    }).catch(() => {});
  };
  const handleStartMultiplayerGame = async () => {
    if (!currentRoomCode || !roomData) return;
    if (roomData.hostUid !== myUid) return;
    const others = (roomData.members || []).filter(m => m.uid !== roomData.hostUid);
    const allReady = others.every(m => m.ready);
    if (!allReady) {
      showToast('모든 참가자가 준비 완료 상태여야 시작할 수 있습니다.', 'error');
      return;
    }
    try {
      await Rooms.startGame(currentRoomCode);
      if (roomData.caseData) setActiveCase(roomData.caseData);
      setView('game');
    } catch (e) {
      showToast('게임 시작에 실패했습니다. 다시 시도해 주세요.', 'error');
    }
  };
  const handleLeaveRoom = async () => {
    const code = currentRoomCode;
    const room = roomData;
    setCurrentRoomCode(null);
    setRoomData(null);
    LastRoom.clear();
    setView('mp_hub');
    if (!code) return;
    try {
      await Rooms.removeMember(code, myUid);
      const remaining = (room && room.members ? room.members : []).filter(m => m.uid !== myUid);
      if (remaining.length === 0) {
        await Rooms.remove(code);
      } else if (room && room.hostUid === myUid) {
        const nextHost = remaining[0];
        await Rooms.setHost(code, nextHost.uid, nextHost.nickname);
      }
    } catch (e) {
      // 정리 실패는 무시 (다른 참가자에게는 영향 없음)
    }
  };

  // 초대 링크(?room=CODE) 복사 — 클립보드 API가 막힌 환경은 execCommand 로 대체
  const copyInviteLink = code => {
    if (!code) return;
    const link = buildInviteLink(code);
    const done = () => {
      setCopiedText('초대 링크');
      showToast('초대 링크가 복사되었습니다. 친구에게 붙여넣기로 보내세요.', 'success');
      setTimeout(() => setCopiedText(''), 2200);
    };
    const fallbackCopy = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = link;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (!ok) throw new Error('copy failed');
        done();
      } catch (e) {
        showToast(`자동 복사가 막혀 있습니다. 아래 링크를 길게 눌러 복사하세요: ${link}`, 'error');
      }
    };
    try {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(link).then(done).catch(fallbackCopy);
      } else {
        fallbackCopy();
      }
    } catch (e) {
      fallbackCopy();
    }
  };

  // 초대 링크로 접속했을 때: 닉네임 저장 후 바로 입장
  const handleAcceptInvite = async () => {
    const nick = (inviteNameInput || '').trim() || Identity.defaultNickname(myUid);
    setInviteNameInput(nick);
    Identity.save({
      nickname: nick
    });
    setProfile(prev => ({
      ...prev,
      nickname: nick
    }));
    setEditNickname(nick);
    UserStore.saveProfile(myUid, {
      nickname: nick,
      avatarId: profile.avatarId
    }).catch(() => {});
    const code = inviteModal ? inviteModal.code : '';
    if (!code) return;
    const ok = await joinWithCode(code);
    if (ok) {
      setInviteModal(null);
      try {
        window.history.replaceState(null, '', window.location.pathname);
      } catch (e) {}
    }
  };

  // ============================================================================
  // EVIDENCE BOARD & HOTSPOT INSPECTION
  // ============================================================================
  const handleInspectHotspot = async obj => {
    setSelectedHotspot(obj);
    if (obj.clueId && !unlockedClueIds.includes(obj.clueId)) {
      const nextClues = [...unlockedClueIds, obj.clueId];
      const clueObj = activeCase.clues.find(c => c.id === obj.clueId);
      if (selectedMode === 'multi' && currentRoomCode) {
        await Rooms.unlockClue(currentRoomCode, obj.clueId).catch(() => {});
        setUnlockedClueIds(nextClues);
      } else {
        setUnlockedClueIds(nextClues);
      }
      if (clueObj) {
        showToast(`현장 조사로 단서 발견: ${clueObj.title}`, 'success');
        playSound('clue', settings.sound);
      }
    }
  };
  const handleEvidenceCardClick = async clueId => {
    if (!selectedClueForLink) {
      setSelectedClueForLink(clueId);
      return;
    }
    if (selectedClueForLink === clueId) {
      setSelectedClueForLink(null);
      return;
    }
    const exists = evidenceLinks.some(l => l.from === selectedClueForLink && l.to === clueId || l.from === clueId && l.to === selectedClueForLink);
    const nextLinks = exists ? evidenceLinks.filter(l => !(l.from === selectedClueForLink && l.to === clueId || l.from === clueId && l.to === selectedClueForLink)) : [...evidenceLinks, {
      from: selectedClueForLink,
      to: clueId
    }];
    setSelectedClueForLink(null);
    if (selectedMode === 'multi' && currentRoomCode) {
      await Rooms.setEvidenceLinks(currentRoomCode, nextLinks).catch(() => {});
      setEvidenceLinks(nextLinks);
    } else {
      setEvidenceLinks(nextLinks);
    }
  };

  // ============================================================================
  // PROFILE & AUTH ACTIONS
  // ============================================================================
  const handleSaveProfile = async () => {
    const nick = editNickname.trim() || Identity.defaultNickname(myUid);
    setProfile(prev => ({
      ...prev,
      nickname: nick
    }));
    Identity.save({
      nickname: nick,
      avatarId: profile.avatarId
    });
    try {
      await UserStore.saveProfile(myUid, {
        nickname: nick,
        avatarId: profile.avatarId
      });
      showToast('프로필이 저장되었습니다.', 'success');
    } catch (e) {
      showToast('닉네임을 이 기기에 저장했습니다 (서버 연결은 나중에 재시도).', 'info');
    }
  };
  const handleCopyDetectiveId = () => copyToClipboard(myUid, '탐정 ID');

  // Gemini API 키 저장/삭제 — 브라우저 localStorage 에만 보관한다.
  const handleSaveGeminiKey = () => {
    const key = geminiKeyInput.trim();
    if (!key) {
      showToast('API 키를 입력해 주세요. 비워두면 내장 엔진으로 플레이합니다.', 'info');
      return;
    }
    setGeminiKey(key);
    setAiMode(true);
    showToast('AI 키가 저장되었습니다. 이제 새 사건 생성과 고급 판정이 켜집니다.', 'success');
  };
  const handleClearGeminiKey = () => {
    setGeminiKey('');
    setGeminiKeyInput('');
    setAiMode(false);
    showToast('키를 삭제했습니다. 내장 엔진으로 플레이합니다.', 'info');
  };

  // Copy helper
  const copyToClipboard = (text, label) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedText(label);
      showToast(`${label}이(가) 복사되었습니다.`, 'success');
      setTimeout(() => setCopiedText(''), 2000);
    }).catch(() => {
      showToast('복사에 실패했습니다.', 'error');
    });
  };

  // Answer type badge renderer
  const renderAnswerBadge = type => {
    switch (type) {
      case '예':
        return /*#__PURE__*/React.createElement("span", {
          className: "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#4ADE80]/15 text-[#4ADE80] border border-[#4ADE80]/30"
        }, /*#__PURE__*/React.createElement(CheckCircle2, {
          className: "w-3.5 h-3.5"
        }), " \uC608");
      case '아니요':
        return /*#__PURE__*/React.createElement("span", {
          className: "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#F87171]/15 text-[#F87171] border border-[#F87171]/30"
        }, /*#__PURE__*/React.createElement(XCircle, {
          className: "w-3.5 h-3.5"
        }), " \uC544\uB2C8\uC694");
      case '상관없음':
        return /*#__PURE__*/React.createElement("span", {
          className: "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#94A3B8]/15 text-[#94A3B8] border border-[#94A3B8]/30"
        }, /*#__PURE__*/React.createElement(Info, {
          className: "w-3.5 h-3.5"
        }), " \uC0C1\uAD00\uC5C6\uC74C");
      case '질문 구체화 필요':
        return /*#__PURE__*/React.createElement("span", {
          className: "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#D6B36A]/15 text-[#D6B36A] border border-[#D6B36A]/30"
        }, /*#__PURE__*/React.createElement(AlertTriangle, {
          className: "w-3.5 h-3.5"
        }), " \uC9C8\uBB38 \uAD6C\uCCB4\uD654 \uD544\uC694");
      default:
        return /*#__PURE__*/React.createElement("span", {
          className: "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#A78BFA]/15 text-[#A78BFA] border border-[#A78BFA]/30"
        }, /*#__PURE__*/React.createElement(HelpCircle, {
          className: "w-3.5 h-3.5"
        }), " \uD310\uB2E8\uD560 \uC218 \uC5C6\uC74C");
    }
  };
  const dailyCase = useMemo(() => getDailyMysteryCase(), []);
  const currentAvatar = DETECTIVE_AVATARS.find(a => a.id === profile.avatarId) || DETECTIVE_AVATARS[0];

  // Sorted leaderboard by tab
  const sortedLeaderboard = useMemo(() => {
    const arr = [...leaderboardEntries];
    if (leaderboardTab === 'total') arr.sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0));else if (leaderboardTab === 'count') arr.sort((a, b) => (b.solvedCount || 0) - (a.solvedCount || 0));else if (leaderboardTab === 'daily') {
      const today = getKSTDateString();
      return arr.filter(e => e.lastDailyDate === today).sort((a, b) => (b.dailyScore || 0) - (a.dailyScore || 0));
    } else if (leaderboardTab === 'weekly') arr.sort((a, b) => (b.weeklyScore || 0) - (a.weeklyScore || 0));else if (leaderboardTab === 'expert') arr.sort((a, b) => (b.expertSolved || 0) - (a.expertSolved || 0));
    return arr;
  }, [leaderboardEntries, leaderboardTab]);

  // ============================================================================
  // 9. RENDER VIEWS
  // ============================================================================
  return /*#__PURE__*/React.createElement("div", {
    className: `min-h-screen bg-[#0B1020] text-[#F1F5F9] flex flex-col selection:bg-[#38BDF8]/30 ${settings.fontScale === 'large' ? 'text-[17px]' : 'text-[15px]'}`,
    style: {
      fontFamily: "'Noto Sans KR', sans-serif"
    }
  }, /*#__PURE__*/React.createElement("style", null, `
        .font-serif-kr { font-family: 'Noto Serif KR', serif; }
        .dossier-card {
          background: linear-gradient(180deg, rgba(23,32,51,0.95) 0%, rgba(17,24,39,0.98) 100%);
          border: 1px solid rgba(148,163,184,0.14);
          box-shadow: 0 10px 30px -12px rgba(0,0,0,0.65);
        }
        .dossier-card:hover { border-color: rgba(56,189,248,0.35); }
        @keyframes fadeUp {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .animate-fade-up { animation: ${settings.reducedMotion ? 'none' : 'fadeUp 0.35s ease-out forwards'}; }
        ::-webkit-scrollbar { width: 6px; height: 6px; }
        ::-webkit-scrollbar-track { background: #0B1020; }
        ::-webkit-scrollbar-thumb { background: #334155; border-radius: 3px; }
      `), /*#__PURE__*/React.createElement("header", {
    className: "sticky top-0 z-40 bg-[#0B1020]/90 backdrop-blur-md border-b border-slate-800/80"
  }, /*#__PURE__*/React.createElement("div", {
    className: "max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-2"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => setView('home'),
    className: "flex items-center gap-3 text-left group focus:outline-none",
    "aria-label": "\uBA54\uC778 \uD654\uBA74\uC73C\uB85C \uC774\uB3D9"
  }, /*#__PURE__*/React.createElement("div", {
    className: "w-9 h-9 rounded-lg bg-gradient-to-br from-[#172033] to-[#0B1020] border border-[#D6B36A]/50 flex items-center justify-center shadow-lg group-hover:border-[#38BDF8] transition-colors"
  }, /*#__PURE__*/React.createElement(Search, {
    className: "w-5 h-5 text-[#D6B36A] group-hover:text-[#38BDF8] transition-colors"
  })), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "font-serif-kr font-bold tracking-wider text-sm sm:text-base text-[#F1F5F9] leading-tight"
  }, "THE LAST CLUE"), /*#__PURE__*/React.createElement("div", {
    className: "text-[11px] text-[#D6B36A] tracking-widest"
  }, "\uB9C8\uC9C0\uB9C9 \uB2E8\uC11C"))), /*#__PURE__*/React.createElement("nav", {
    className: "hidden md:flex items-center gap-1"
  }, [{
    id: 'intro',
    label: '게임 소개',
    icon: Info
  }, {
    id: 'codex',
    label: '사건 도감',
    icon: BookOpen
  }, {
    id: 'achievements',
    label: '업적 및 기록',
    icon: Award
  }, {
    id: 'leaderboard',
    label: '랭킹',
    icon: Trophy
  }, {
    id: 'settings',
    label: '설정',
    icon: Settings
  }].map(item => /*#__PURE__*/React.createElement("button", {
    key: item.id,
    onClick: () => setView(item.id),
    className: `px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 transition-all ${view === item.id ? 'bg-[#172033] text-[#38BDF8] border border-[#38BDF8]/30' : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#111827]'}`
  }, /*#__PURE__*/React.createElement(item.icon, {
    className: "w-4 h-4"
  }), item.label))), /*#__PURE__*/React.createElement("div", {
    className: "flex items-center gap-2"
  }, currentRoomCode && view !== 'game' && view !== 'mp_lobby' && /*#__PURE__*/React.createElement("button", {
    onClick: () => setView(roomData?.status === 'playing' ? 'game' : 'mp_lobby'),
    className: "px-3 py-1.5 rounded-lg bg-[#A78BFA]/20 border border-[#A78BFA]/40 text-[#A78BFA] text-xs font-semibold flex items-center gap-1.5 animate-pulse"
  }, /*#__PURE__*/React.createElement(Radio, {
    className: "w-3.5 h-3.5"
  }), " \uBC29 \uC7AC\uC811\uC18D (", currentRoomCode, ")"), /*#__PURE__*/React.createElement("button", {
    onClick: () => setView('profile'),
    className: "flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#172033] border border-slate-700/70 hover:border-[#D6B36A]/60 transition-all"
  }, /*#__PURE__*/React.createElement("span", {
    className: "text-base"
  }, currentAvatar.symbol), /*#__PURE__*/React.createElement("span", {
    className: "text-xs sm:text-sm font-medium max-w-[90px] truncate"
  }, profile.nickname)))), /*#__PURE__*/React.createElement("div", {
    className: "md:hidden flex items-center justify-around border-t border-slate-800/70 bg-[#111827]/95 py-1.5 px-2 text-[11px]"
  }, [{
    id: 'home',
    label: '홈',
    icon: Compass
  }, {
    id: 'codex',
    label: '도감',
    icon: BookOpen
  }, {
    id: 'achievements',
    label: '기록',
    icon: Award
  }, {
    id: 'leaderboard',
    label: '랭킹',
    icon: Trophy
  }, {
    id: 'settings',
    label: '설정',
    icon: Settings
  }].map(item => /*#__PURE__*/React.createElement("button", {
    key: item.id,
    onClick: () => setView(item.id),
    className: `flex flex-col items-center gap-0.5 px-2 py-1 rounded ${view === item.id ? 'text-[#38BDF8]' : 'text-[#94A3B8]'}`
  }, /*#__PURE__*/React.createElement(item.icon, {
    className: "w-4 h-4"
  }), /*#__PURE__*/React.createElement("span", null, item.label))))), /*#__PURE__*/React.createElement("main", {
    className: "flex-1 flex flex-col"
  }, view === 'home' && /*#__PURE__*/React.createElement("div", {
    className: "animate-fade-up"
  }, /*#__PURE__*/React.createElement("section", {
    className: "relative overflow-hidden border-b border-slate-800/80"
  }, /*#__PURE__*/React.createElement("div", {
    className: "absolute inset-0"
  }, /*#__PURE__*/React.createElement(DetectiveHeroSVG, null)), /*#__PURE__*/React.createElement("div", {
    className: "relative max-w-5xl mx-auto px-4 py-16 sm:py-24 text-center"
  }, /*#__PURE__*/React.createElement("div", {
    className: "inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#172033]/90 border border-[#D6B36A]/40 text-[#D6B36A] text-xs font-medium tracking-wider mb-6"
  }, /*#__PURE__*/React.createElement(Sparkles, {
    className: "w-3.5 h-3.5"
  }), " AI \uAE30\uBC18 \uC778\uD130\uB799\uD2F0\uBE0C \uBBF8\uC2A4\uD130\uB9AC \uCD94\uB9AC \uAC8C\uC784"), /*#__PURE__*/React.createElement("h1", {
    className: "font-serif-kr text-4xl sm:text-6xl font-black tracking-tight text-[#F1F5F9] drop-shadow-lg mb-3"
  }, "THE LAST CLUE"), /*#__PURE__*/React.createElement("p", {
    className: "font-serif-kr text-lg sm:text-xl text-[#D6B36A] mb-4"
  }, "\uB9C8\uC9C0\uB9C9 \uB2E8\uC11C"), /*#__PURE__*/React.createElement("p", {
    className: "text-base sm:text-lg text-[#F1F5F9]/90 font-medium mb-2"
  }, "\"\uB2F9\uC2E0\uC740 \uC0AC\uAC74\uC758 \uC9C4\uC2E4\uC744 \uBC1D\uD600\uB0BC \uC218 \uC788\uC2B5\uB2C8\uAE4C?\""), /*#__PURE__*/React.createElement("p", {
    className: "text-xs sm:text-sm text-[#94A3B8] max-w-xl mx-auto mb-10"
  }, "\uBAA8\uB4E0 \uC0AC\uAC74\uC5D0\uB294 \uC9C4\uC2E4\uC774 \uC788\uB2E4. \uD558\uC9C0\uB9CC \uC9C4\uC2E4\uC774 \uC5B8\uC81C\uB098 \uBCF4\uC774\uB294 \uAC83\uC740 \uC544\uB2C8\uB2E4."), /*#__PURE__*/React.createElement("div", {
    className: "flex flex-col sm:flex-row items-center justify-center gap-4 max-w-2xl mx-auto"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => {
      setSelectedMode('single');
      setView('category');
    },
    className: "w-full sm:w-auto flex-1 px-6 py-4 rounded-xl bg-gradient-to-r from-[#38BDF8] to-[#0284C7] text-[#0B1020] font-bold shadow-lg shadow-[#38BDF8]/20 hover:scale-[1.02] hover:brightness-110 transition-all flex items-center justify-center gap-2"
  }, /*#__PURE__*/React.createElement(Play, {
    className: "w-5 h-5 fill-current"
  }), " \uC2F1\uAE00\uD50C\uB808\uC774 \uC2DC\uC791"), /*#__PURE__*/React.createElement("button", {
    onClick: () => {
      setSelectedMode('multi');
      setView('mp_hub');
    },
    className: "w-full sm:w-auto flex-1 px-6 py-4 rounded-xl bg-[#172033] border border-[#A78BFA]/50 text-[#F1F5F9] font-bold hover:bg-[#A78BFA]/15 hover:border-[#A78BFA] hover:scale-[1.02] transition-all flex items-center justify-center gap-2"
  }, /*#__PURE__*/React.createElement(Users, {
    className: "w-5 h-5 text-[#A78BFA]"
  }), " \uC628\uB77C\uC778 \uBA40\uD2F0\uD50C\uB808\uC774"), /*#__PURE__*/React.createElement("button", {
    onClick: () => startCaseSession(dailyCase, 'daily'),
    className: "w-full sm:w-auto flex-1 px-6 py-4 rounded-xl bg-[#172033] border border-[#D6B36A]/50 text-[#D6B36A] font-bold hover:bg-[#D6B36A]/15 hover:border-[#D6B36A] hover:scale-[1.02] transition-all flex items-center justify-center gap-2"
  }, /*#__PURE__*/React.createElement(Calendar, {
    className: "w-5 h-5"
  }), " \uC624\uB298\uC758 \uBBF8\uC2A4\uD130\uB9AC")))), /*#__PURE__*/React.createElement("section", {
    className: "max-w-7xl mx-auto px-4 py-12 grid grid-cols-1 lg:grid-cols-3 gap-6"
  }, /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-6 flex flex-col justify-between"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between mb-3"
  }, /*#__PURE__*/React.createElement("span", {
    className: "text-xs font-bold uppercase tracking-wider text-[#D6B36A] flex items-center gap-1.5"
  }, /*#__PURE__*/React.createElement(Calendar, {
    className: "w-4 h-4"
  }), " \uC624\uB298\uC758 \uBBF8\uC2A4\uD130\uB9AC (", getKSTDateString(), ")"), /*#__PURE__*/React.createElement("span", {
    className: "text-xs px-2 py-0.5 rounded bg-[#D6B36A]/15 text-[#D6B36A]"
  }, "\uC804 \uC138\uACC4 \uACF5\uD1B5 \uC0AC\uAC74")), /*#__PURE__*/React.createElement("h3", {
    className: "font-serif-kr text-xl font-bold mb-2"
  }, dailyCase.title), /*#__PURE__*/React.createElement("p", {
    className: "text-sm text-[#94A3B8] line-clamp-3 mb-4"
  }, dailyCase.publicStory)), /*#__PURE__*/React.createElement("button", {
    onClick: () => startCaseSession(dailyCase, 'daily'),
    className: "w-full py-2.5 rounded-xl bg-[#D6B36A]/20 hover:bg-[#D6B36A]/30 border border-[#D6B36A]/40 text-[#D6B36A] font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
  }, "\uC624\uB298\uC758 \uC0AC\uAC74 \uC870\uC0AC\uD558\uAE30 ", /*#__PURE__*/React.createElement(ArrowRight, {
    className: "w-4 h-4"
  }))), /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-6"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between mb-4"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "font-bold text-base flex items-center gap-2"
  }, /*#__PURE__*/React.createElement(Sparkles, {
    className: "w-4 h-4 text-[#38BDF8]"
  }), " \uCD5C\uADFC \uC778\uAE30 \uC0AC\uAC74"), /*#__PURE__*/React.createElement("button", {
    onClick: () => setView('codex'),
    className: "text-xs text-[#38BDF8] hover:underline"
  }, "\uC804\uCCB4 \uBCF4\uAE30")), /*#__PURE__*/React.createElement("div", {
    className: "space-y-3"
  }, BUILTIN_CASES.slice(0, 3).map(c => {
    const diff = DIFFICULTIES.find(d => d.id === c.difficulty);
    return /*#__PURE__*/React.createElement("button", {
      key: c.id,
      onClick: () => startCaseSession(c, 'single'),
      className: "w-full text-left p-3 rounded-xl bg-[#0B1020]/70 hover:bg-[#111827] border border-slate-800 hover:border-[#38BDF8]/40 transition-all flex items-center justify-between gap-3"
    }, /*#__PURE__*/React.createElement("div", {
      className: "min-w-0"
    }, /*#__PURE__*/React.createElement("div", {
      className: "font-semibold text-sm truncate"
    }, c.title), /*#__PURE__*/React.createElement("div", {
      className: "text-xs text-[#94A3B8] truncate"
    }, c.summary)), /*#__PURE__*/React.createElement("span", {
      className: "shrink-0 text-[11px] px-2 py-0.5 rounded font-semibold",
      style: {
        backgroundColor: `${diff.color}20`,
        color: diff.color
      }
    }, diff.name));
  }))), /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-6 flex flex-col justify-between"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h3", {
    className: "font-bold text-base flex items-center gap-2 mb-4"
  }, /*#__PURE__*/React.createElement(ClipboardList, {
    className: "w-4 h-4 text-[#4ADE80]"
  }), " \uCD5C\uADFC \uD574\uACB0\uD55C \uC0AC\uAC74 & \uC774\uC6A9 \uBC29\uBC95"), playHistory.length > 0 ? /*#__PURE__*/React.createElement("div", {
    className: "space-y-2 mb-4"
  }, playHistory.slice(0, 2).map(h => /*#__PURE__*/React.createElement("div", {
    key: h.id,
    className: "p-2.5 rounded-lg bg-[#0B1020]/70 border border-slate-800 flex items-center justify-between text-xs"
  }, /*#__PURE__*/React.createElement("span", {
    className: "font-medium truncate"
  }, h.title), /*#__PURE__*/React.createElement("span", {
    className: "text-[#D6B36A] font-bold shrink-0"
  }, h.rank, "\uB4F1\uAE09 \xB7 ", h.score, "\uC810")))) : /*#__PURE__*/React.createElement("p", {
    className: "text-xs text-[#94A3B8] mb-4 bg-[#0B1020]/60 p-3 rounded-lg border border-slate-800"
  }, "\uC544\uC9C1 \uD574\uACB0\uD55C \uC0AC\uAC74\uC774 \uC5C6\uC2B5\uB2C8\uB2E4. \uCCAB \uBC88\uC9F8 \uBBF8\uC2A4\uD130\uB9AC\uC5D0 \uB3C4\uC804\uD574 \uBCF4\uC138\uC694!"), /*#__PURE__*/React.createElement("ol", {
    className: "text-xs text-[#94A3B8] space-y-1.5 list-decimal list-inside"
  }, /*#__PURE__*/React.createElement("li", null, "\uC0AC\uAC74 \uC124\uBA85\uC744 \uC77D\uACE0 \uC758\uBB38\uC810\uC744 \uD30C\uC545\uD558\uC138\uC694."), /*#__PURE__*/React.createElement("li", null, "AI \uCD9C\uC81C\uC790\uC5D0\uAC8C \uC608/\uC544\uB2C8\uC694\uB85C \uB2F5\uD560 \uC218 \uC788\uB294 \uC9C8\uBB38\uC744 \uB358\uC9C0\uC138\uC694."), /*#__PURE__*/React.createElement("li", null, "\uD604\uC7A5 \uC870\uC0AC\uC640 \uCD94\uB9AC \uB178\uD2B8\uB85C \uB2E8\uC11C\uB97C \uC5F0\uACB0\uD55C \uB4A4 \uC815\uB2F5\uC744 \uC81C\uCD9C\uD558\uC138\uC694."))), /*#__PURE__*/React.createElement("button", {
    onClick: () => setView('intro'),
    className: "mt-4 w-full py-2 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700 text-xs text-[#F1F5F9] transition-colors"
  }, "\uC0C1\uC138 \uAC8C\uC784 \uAC00\uC774\uB4DC \uBCF4\uAE30")))), view === 'intro' && /*#__PURE__*/React.createElement("div", {
    className: "max-w-4xl mx-auto px-4 py-10 animate-fade-up w-full"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => setView('home'),
    className: "text-sm text-[#94A3B8] hover:text-[#38BDF8] flex items-center gap-1 mb-6"
  }, /*#__PURE__*/React.createElement(ChevronLeft, {
    className: "w-4 h-4"
  }), " \uBA54\uC778\uC73C\uB85C \uB3CC\uC544\uAC00\uAE30"), /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-6 sm:p-8 space-y-6"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h2", {
    className: "font-serif-kr text-2xl sm:text-3xl font-bold text-[#D6B36A] mb-2"
  }, "THE LAST CLUE \uAC8C\uC784 \uC18C\uAC1C"), /*#__PURE__*/React.createElement("p", {
    className: "text-sm text-[#94A3B8]"
  }, "THE LAST CLUE(\uB9C8\uC9C0\uB9C9 \uB2E8\uC11C)\uB294 AI \uCD9C\uC81C\uC790\uAC00 \uC81C\uC2DC\uD558\uB294 \uAE30\uBB18\uD55C \uC0AC\uAC74\uC744 \uB450\uACE0, \uD50C\uB808\uC774\uC5B4\uAC00 \uC790\uC720\uB86D\uAC8C \uC9C8\uBB38\uD558\uACE0 \uD604\uC7A5\uC744 \uC870\uC0AC\uD558\uBA70 \uC228\uACA8\uC9C4 \uC9C4\uC2E4\uC744 \uBC1D\uD600\uB0B4\uB294 \uCC28\uC138\uB300 \uC778\uD130\uB799\uD2F0\uBE0C \uCD94\uB9AC \uAC8C\uC784\uC785\uB2C8\uB2E4.")), /*#__PURE__*/React.createElement("div", {
    className: "grid sm:grid-cols-2 gap-4"
  }, [{
    title: '1. AI 출제자와 실시간 질의응답',
    desc: '질문을 입력하면 AI가 확정된 사건 사실관계에 기반해 [예 / 아니요 / 상관없음 / 질문 구체화 필요 / 판단할 수 없음]으로 일관성 있게 답변합니다.'
  }, {
    title: '2. 사건 현장 조사 & 증거 보드',
    desc: '텍스트에만 의존하지 않고, 현장 도면의 단서를 직접 클릭해 조사하고 증거 보드에서 단서 간 연결고리를 그려보세요.'
  }, {
    title: '3. 의미 기반 AI 정답 판정',
    desc: '단순 키워드 일치가 아닌 AI 의미 분석으로 정답, 부분 정답, 오답을 정교하게 판정합니다.'
  }, {
    title: '4. 최대 6인 온라인 협력 추리',
    desc: '방 코드를 공유해 친구들과 질문·답변·단서를 실시간으로 공유하고, 개인 추리 노트는 비공개로 유지할 수 있습니다.'
  }].map((item, idx) => /*#__PURE__*/React.createElement("div", {
    key: idx,
    className: "p-4 rounded-xl bg-[#0B1020]/70 border border-slate-800"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "font-bold text-[#38BDF8] mb-1.5 text-sm"
  }, item.title), /*#__PURE__*/React.createElement("p", {
    className: "text-xs text-[#94A3B8] leading-relaxed"
  }, item.desc)))), /*#__PURE__*/React.createElement("div", {
    className: "flex justify-end"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => {
      setSelectedMode('single');
      setView('category');
    },
    className: "px-6 py-3 rounded-xl bg-[#38BDF8] text-[#0B1020] font-bold text-sm hover:brightness-110"
  }, "\uC9C0\uAE08 \uBC14\uB85C \uCD94\uB9AC \uC2DC\uC791\uD558\uAE30")))), view === 'category' && /*#__PURE__*/React.createElement("div", {
    className: "max-w-6xl mx-auto px-4 py-8 animate-fade-up w-full"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between mb-6"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("button", {
    onClick: () => setView('home'),
    className: "text-xs text-[#94A3B8] hover:text-[#38BDF8] flex items-center gap-1 mb-2"
  }, /*#__PURE__*/React.createElement(ChevronLeft, {
    className: "w-4 h-4"
  }), " \uBA54\uC778\uC73C\uB85C"), /*#__PURE__*/React.createElement("h2", {
    className: "font-serif-kr text-2xl sm:text-3xl font-bold"
  }, "\uC0AC\uAC74 \uCE74\uD14C\uACE0\uB9AC \uBC0F \uB09C\uC774\uB3C4 \uC120\uD0DD"))), /*#__PURE__*/React.createElement("div", {
    className: "mb-8"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "text-sm font-bold text-[#D6B36A] uppercase tracking-wider mb-3"
  }, "1. \uC0AC\uAC74 \uCE74\uD14C\uACE0\uB9AC \uC120\uD0DD"), /*#__PURE__*/React.createElement("div", {
    className: "grid grid-cols-2 md:grid-cols-4 gap-3"
  }, CATEGORIES.map(cat => /*#__PURE__*/React.createElement("button", {
    key: cat.id,
    onClick: () => setSelectedCategory(cat.id),
    className: `text-left p-4 rounded-xl border transition-all ${selectedCategory === cat.id ? 'bg-[#172033] border-[#38BDF8] shadow-lg shadow-[#38BDF8]/10' : 'bg-[#111827]/80 border-slate-800 hover:border-slate-600'}`
  }, /*#__PURE__*/React.createElement("div", {
    className: "text-2xl mb-2"
  }, cat.icon), /*#__PURE__*/React.createElement("div", {
    className: "font-bold text-sm mb-1",
    style: {
      color: selectedCategory === cat.id ? cat.color : '#F1F5F9'
    }
  }, cat.name), /*#__PURE__*/React.createElement("div", {
    className: "text-xs text-[#94A3B8] leading-snug"
  }, cat.desc))))), /*#__PURE__*/React.createElement("div", {
    className: "mb-8"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "text-sm font-bold text-[#D6B36A] uppercase tracking-wider mb-3"
  }, "2. \uB09C\uC774\uB3C4 \uC120\uD0DD"), /*#__PURE__*/React.createElement("div", {
    className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
  }, DIFFICULTIES.map(diff => /*#__PURE__*/React.createElement("button", {
    key: diff.id,
    onClick: () => setSelectedDifficulty(diff.id),
    className: `text-left p-4 rounded-xl border transition-all ${selectedDifficulty === diff.id ? 'bg-[#172033] border-[#D6B36A] shadow-lg' : 'bg-[#111827]/80 border-slate-800 hover:border-slate-600'}`
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between mb-1.5"
  }, /*#__PURE__*/React.createElement("span", {
    className: "font-bold text-base",
    style: {
      color: diff.color
    }
  }, diff.name), /*#__PURE__*/React.createElement("span", {
    className: "text-xs text-[#D6B36A]"
  }, '★'.repeat(diff.stars))), /*#__PURE__*/React.createElement("p", {
    className: "text-xs text-[#94A3B8] leading-relaxed"
  }, diff.desc))))), /*#__PURE__*/React.createElement("div", {
    className: "grid grid-cols-1 lg:grid-cols-2 gap-6"
  }, /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-6 border-[#38BDF8]/30 flex flex-col justify-between"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#38BDF8]/15 text-[#38BDF8] text-xs font-bold mb-3"
  }, /*#__PURE__*/React.createElement(Sparkles, {
    className: "w-3.5 h-3.5"
  }), " GEMINI AI \uC0AC\uAC74 \uC0DD\uC131 \uC5D4\uC9C4"), /*#__PURE__*/React.createElement("h3", {
    className: "font-serif-kr text-xl font-bold mb-2"
  }, "\uC644\uC804\uD788 \uC0C8\uB85C\uC6B4 AI \uBBF8\uC2A4\uD130\uB9AC \uC0DD\uC131"), /*#__PURE__*/React.createElement("p", {
    className: "text-xs text-[#94A3B8] leading-relaxed mb-4"
  }, "\uC120\uD0DD\uD55C \uCE74\uD14C\uACE0\uB9AC(", CATEGORIES.find(c => c.id === selectedCategory)?.name, ")\uC640 \uB09C\uC774\uB3C4(", DIFFICULTIES.find(d => d.id === selectedDifficulty)?.name, ")\uC5D0 \uB9DE\uCDB0 AI\uAC00 \uC989\uC11D\uC5D0\uC11C \uC0AC\uAC74, \uD575\uC2EC \uC0AC\uC2E4, \uB2E8\uC11C, \uD78C\uD2B8, \uD604\uC7A5 \uB3C4\uBA74\uC744 \uC0DD\uC131\uD558\uACE0 \uB17C\uB9AC\uC801 \uC77C\uAD00\uC131\uC744 \uAC80\uC99D\uD569\uB2C8\uB2E4.")), /*#__PURE__*/React.createElement("button", {
    onClick: handleGenerateAICase,
    disabled: isGeneratingCase,
    className: "w-full py-3.5 rounded-xl bg-gradient-to-r from-[#38BDF8] to-[#A78BFA] text-[#0B1020] font-bold text-sm hover:brightness-110 disabled:opacity-60 flex items-center justify-center gap-2 transition-all"
  }, isGeneratingCase ? /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(RefreshCw, {
    className: "w-4 h-4 animate-spin"
  }), " ", generationStatus) : /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(Sparkles, {
    className: "w-4 h-4"
  }), " AI \uC0C8 \uC0AC\uAC74 \uC0DD\uC131 \uBC0F \uC2DC\uC791")), !aiMode && /*#__PURE__*/React.createElement("p", {
    className: "mt-2 text-[11px] text-[#94A3B8] text-center"
  }, "AI \uD0A4\uAC00 \uC5C6\uC73C\uBA74 \uC870\uAC74\uC5D0 \uB9DE\uB294 \uB0B4\uC7A5 \uC0AC\uAC74\uC73C\uB85C \uB300\uCCB4\uB429\uB2C8\uB2E4. (\uC124\uC815 \u2192 AI \uACE0\uAE09 \uBAA8\uB4DC)")), /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-6"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "font-serif-kr text-xl font-bold mb-1"
  }, "\uAC80\uC99D\uB41C \uAE30\uBCF8 \uC0AC\uAC74 \uD30C\uC77C \uC120\uD0DD"), /*#__PURE__*/React.createElement("p", {
    className: "text-xs text-[#94A3B8] mb-4"
  }, "\uC0AC\uC804 \uAC80\uC99D\uB41C 12\uAC1C\uC758 \uC624\uB9AC\uC9C0\uB110 \uBBF8\uC2A4\uD130\uB9AC \uC0AC\uAC74\uC744 \uBC14\uB85C \uD50C\uB808\uC774\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4."), /*#__PURE__*/React.createElement("div", {
    className: "space-y-2.5 max-h-64 overflow-y-auto pr-1"
  }, BUILTIN_CASES.slice().sort((a, b) => {
    const aMatch = (a.category === selectedCategory ? 2 : 0) + (a.difficulty === selectedDifficulty ? 1 : 0);
    const bMatch = (b.category === selectedCategory ? 2 : 0) + (b.difficulty === selectedDifficulty ? 1 : 0);
    return bMatch - aMatch;
  }).map(c => {
    const cat = CATEGORIES.find(x => x.id === c.category);
    const diff = DIFFICULTIES.find(x => x.id === c.difficulty);
    const isSolved = !!solvedCasesMap[c.id];
    return /*#__PURE__*/React.createElement("button", {
      key: c.id,
      onClick: () => startCaseSession(c, 'single'),
      className: "w-full text-left p-3 rounded-xl bg-[#0B1020]/70 hover:bg-[#111827] border border-slate-800 hover:border-[#D6B36A]/50 transition-all flex items-center justify-between gap-2"
    }, /*#__PURE__*/React.createElement("div", {
      className: "min-w-0"
    }, /*#__PURE__*/React.createElement("div", {
      className: "flex items-center gap-2"
    }, /*#__PURE__*/React.createElement("span", {
      className: "font-bold text-sm truncate"
    }, c.title), isSolved && /*#__PURE__*/React.createElement(CheckCircle2, {
      className: "w-3.5 h-3.5 text-[#4ADE80] shrink-0"
    })), /*#__PURE__*/React.createElement("div", {
      className: "text-[11px] text-[#94A3B8]"
    }, cat?.name, " \xB7 \uC608\uC0C1 ", c.estimatedTime)), /*#__PURE__*/React.createElement("span", {
      className: "shrink-0 text-[11px] px-2 py-0.5 rounded font-semibold",
      style: {
        backgroundColor: `${diff.color}20`,
        color: diff.color
      }
    }, diff.name));
  }))))), view === 'mp_hub' && /*#__PURE__*/React.createElement("div", {
    className: "max-w-5xl mx-auto px-4 py-8 animate-fade-up w-full"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => setView('home'),
    className: "text-xs text-[#94A3B8] hover:text-[#38BDF8] flex items-center gap-1 mb-4"
  }, /*#__PURE__*/React.createElement(ChevronLeft, {
    className: "w-4 h-4"
  }), " \uBA54\uC778\uC73C\uB85C"), /*#__PURE__*/React.createElement("h2", {
    className: "font-serif-kr text-2xl sm:text-3xl font-bold mb-2"
  }, "\uC628\uB77C\uC778 \uD611\uB825 \uBA40\uD2F0\uD50C\uB808\uC774"), /*#__PURE__*/React.createElement("p", {
    className: "text-sm text-[#94A3B8] mb-8"
  }, "\uCD5C\uB300 6\uBA85\uC758 \uD0D0\uC815\uC774 \uD558\uB098\uC758 \uC0AC\uAC74 \uD30C\uC77C\uC744 \uC2E4\uC2DC\uAC04\uC73C\uB85C \uACF5\uC720\uD558\uBA70 \uC9C4\uC2E4\uC744 \uCD94\uC801\uD569\uB2C8\uB2E4."), /*#__PURE__*/React.createElement("div", {
    className: "grid grid-cols-1 md:grid-cols-2 gap-6"
  }, /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-6 space-y-4"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "font-bold text-lg text-[#38BDF8] flex items-center gap-2"
  }, /*#__PURE__*/React.createElement(Plus, {
    className: "w-5 h-5"
  }), " \uC0C8 \uC870\uC0AC\uC2E4(\uBC29) \uC0DD\uC131"), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("label", {
    className: "block text-xs text-[#94A3B8] mb-1.5"
  }, "\uC870\uC0AC\uD560 \uC0AC\uAC74 \uC120\uD0DD"), /*#__PURE__*/React.createElement("select", {
    value: mpSelectedCaseId,
    onChange: e => setMpSelectedCaseId(e.target.value),
    className: "w-full px-3 py-2.5 rounded-xl bg-[#0B1020] border border-slate-700 text-sm text-[#F1F5F9]"
  }, BUILTIN_CASES.map(c => /*#__PURE__*/React.createElement("option", {
    key: c.id,
    value: c.id
  }, "[", DIFFICULTIES.find(d => d.id === c.difficulty)?.name, "] ", c.title)))), /*#__PURE__*/React.createElement("div", {
    className: "grid grid-cols-2 gap-3"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("label", {
    className: "block text-xs text-[#94A3B8] mb-1.5"
  }, "\uCD5C\uB300 \uC778\uC6D0 (2~6\uBA85)"), /*#__PURE__*/React.createElement("select", {
    value: mpMaxPlayers,
    onChange: e => setMpMaxPlayers(Number(e.target.value)),
    className: "w-full px-3 py-2.5 rounded-xl bg-[#0B1020] border border-slate-700 text-sm text-[#F1F5F9]"
  }, [2, 3, 4, 5, 6].map(n => /*#__PURE__*/React.createElement("option", {
    key: n,
    value: n
  }, n, "\uBA85")))), /*#__PURE__*/React.createElement("div", {
    className: "flex items-end"
  }, /*#__PURE__*/React.createElement("label", {
    className: "flex items-center gap-2 cursor-pointer p-2.5 rounded-xl bg-[#0B1020] border border-slate-700 w-full text-sm"
  }, /*#__PURE__*/React.createElement("input", {
    type: "checkbox",
    checked: mpIsPrivate,
    onChange: e => setMpIsPrivate(e.target.checked),
    className: "accent-[#38BDF8]"
  }), /*#__PURE__*/React.createElement("span", null, "\uBE44\uACF5\uAC1C \uBC29")))), /*#__PURE__*/React.createElement("button", {
    onClick: handleCreateRoom,
    className: "w-full py-3.5 rounded-xl bg-[#38BDF8] text-[#0B1020] font-bold text-sm hover:brightness-110 transition-all"
  }, "\uBC29 \uC0DD\uC131 \uBC0F \uCF54\uB4DC \uBC1C\uAE09")), /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-6 flex flex-col justify-between space-y-4"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h3", {
    className: "font-bold text-lg text-[#A78BFA] flex items-center gap-2 mb-4"
  }, /*#__PURE__*/React.createElement(Users, {
    className: "w-5 h-5"
  }), " \uBC29 \uCF54\uB4DC\uB85C \uCC38\uAC00"), /*#__PURE__*/React.createElement("label", {
    className: "block text-xs text-[#94A3B8] mb-1.5"
  }, "6\uC790\uB9AC \uBC29 \uCF54\uB4DC \uC785\uB825"), /*#__PURE__*/React.createElement("input", {
    type: "text",
    maxLength: 6,
    value: roomCodeInput,
    onChange: e => setRoomCodeInput(e.target.value.toUpperCase()),
    placeholder: "\uC608: A7K9P2",
    className: "w-full px-4 py-3.5 rounded-xl bg-[#0B1020] border border-slate-700 text-center text-xl font-mono tracking-[0.35em] uppercase text-[#F1F5F9] focus:border-[#A78BFA] focus:outline-none"
  }), /*#__PURE__*/React.createElement("p", {
    className: "text-xs text-[#94A3B8] mt-3"
  }, "\uBC29\uC7A5\uC5D0\uAC8C \uC804\uB2EC\uBC1B\uC740 6\uC790\uB9AC \uCF54\uB4DC\uB97C \uC785\uB825\uD558\uBA74 \uC989\uC2DC \uB300\uAE30\uC2E4 \uB610\uB294 \uC9C4\uD589 \uC911\uC778 \uC870\uC0AC\uC2E4\uB85C \uD569\uB958\uD569\uB2C8\uB2E4.")), /*#__PURE__*/React.createElement("button", {
    onClick: () => handleJoinRoom(),
    className: "w-full py-3.5 rounded-xl bg-[#A78BFA] text-[#0B1020] font-bold text-sm hover:brightness-110 transition-all"
  }, "\uC870\uC0AC\uC2E4 \uCC38\uAC00\uD558\uAE30")))), view === 'mp_lobby' && roomData && /*#__PURE__*/React.createElement("div", {
    className: "max-w-4xl mx-auto px-4 py-8 animate-fade-up w-full"
  }, /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-6 sm:p-8 space-y-6"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "text-xs text-[#A78BFA] font-bold uppercase tracking-wider mb-1"
  }, "\uC628\uB77C\uC778 \uC870\uC0AC \uB300\uAE30\uC2E4"), /*#__PURE__*/React.createElement("h2", {
    className: "font-serif-kr text-2xl font-bold"
  }, roomData.caseData?.title)), /*#__PURE__*/React.createElement("div", {
    className: "flex items-center gap-2"
  }, /*#__PURE__*/React.createElement("div", {
    className: "px-4 py-2 rounded-xl bg-[#0B1020] border border-[#D6B36A]/50 font-mono text-lg font-bold tracking-widest text-[#D6B36A]"
  }, roomData.code), /*#__PURE__*/React.createElement("button", {
    onClick: () => copyToClipboard(roomData.code, '방 코드'),
    className: "p-2.5 rounded-xl bg-[#111827] border border-slate-700 hover:border-[#38BDF8] text-[#F1F5F9]",
    title: "\uBC29 \uCF54\uB4DC \uBCF5\uC0AC"
  }, copiedText === '방 코드' ? /*#__PURE__*/React.createElement(Check, {
    className: "w-4 h-4 text-[#4ADE80]"
  }) : /*#__PURE__*/React.createElement(Copy, {
    className: "w-4 h-4"
  })))), /*#__PURE__*/React.createElement("div", {
    className: "rounded-xl bg-[#0B1020]/70 border border-[#38BDF8]/30 p-4 space-y-2"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between gap-2"
  }, /*#__PURE__*/React.createElement("div", {
    className: "text-xs font-bold text-[#38BDF8] flex items-center gap-1.5"
  }, /*#__PURE__*/React.createElement(Link2, {
    className: "w-4 h-4"
  }), " \uCD08\uB300 \uB9C1\uD06C\uB85C \uCE5C\uAD6C \uBD80\uB974\uAE30"), /*#__PURE__*/React.createElement("button", {
    onClick: () => copyInviteLink(roomData.code),
    className: "px-3.5 py-2 rounded-lg bg-[#38BDF8] text-[#0B1020] text-xs font-black flex items-center gap-1.5 hover:brightness-110"
  }, copiedText === '초대 링크' ? /*#__PURE__*/React.createElement(Check, {
    className: "w-3.5 h-3.5"
  }) : /*#__PURE__*/React.createElement(Copy, {
    className: "w-3.5 h-3.5"
  }), copiedText === '초대 링크' ? '복사됨' : '초대 링크 복사')), /*#__PURE__*/React.createElement("div", {
    className: "text-[11px] text-[#94A3B8] break-all font-mono bg-[#0B1020] border border-slate-800 rounded-lg px-3 py-2 select-all"
  }, buildInviteLink(roomData.code)), /*#__PURE__*/React.createElement("p", {
    className: "text-[11px] text-[#94A3B8]"
  }, "\uB9C1\uD06C\uB97C \uB204\uB974\uBA74 6\uC790\uB9AC \uCF54\uB4DC\uAC00 \uC790\uB3D9 \uC785\uB825\uB418\uACE0, \uB2C9\uB124\uC784\uB9CC \uC815\uD558\uBA74 \uBC14\uB85C \uC774 \uB300\uAE30\uC2E4\uB85C \uB4E4\uC5B4\uC635\uB2C8\uB2E4.")), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between mb-3"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "text-sm font-bold text-[#94A3B8]"
  }, "\uCC38\uAC00 \uD0D0\uC815 (", roomData.members?.length || 0, " / ", roomData.maxPlayers, ")"), /*#__PURE__*/React.createElement("span", {
    className: "text-xs text-[#94A3B8]"
  }, "\uBAA8\uB4E0 \uD0D0\uC815\uC774 \uC900\uBE44 \uC644\uB8CC\uB418\uBA74 \uBC29\uC7A5\uC774 \uC2DC\uC791\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4.")), /*#__PURE__*/React.createElement("div", {
    className: "grid grid-cols-1 sm:grid-cols-2 gap-3"
  }, (roomData.members || []).map(m => {
    const av = DETECTIVE_AVATARS.find(a => a.id === m.avatarId) || DETECTIVE_AVATARS[0];
    const isHost = m.uid === roomData.hostUid;
    return /*#__PURE__*/React.createElement("div", {
      key: m.uid,
      className: "p-3.5 rounded-xl bg-[#0B1020]/80 border border-slate-800 flex items-center justify-between"
    }, /*#__PURE__*/React.createElement("div", {
      className: "flex items-center gap-3"
    }, /*#__PURE__*/React.createElement("div", {
      className: "w-10 h-10 rounded-full flex items-center justify-center text-xl border border-slate-700",
      style: {
        backgroundColor: av.bg
      }
    }, av.symbol), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "font-bold text-sm flex items-center gap-1.5"
    }, m.nickname, isHost && /*#__PURE__*/React.createElement(Crown, {
      className: "w-3.5 h-3.5 text-[#D6B36A]"
    })), /*#__PURE__*/React.createElement("div", {
      className: `text-[11px] flex items-center gap-1 ${m.online ? 'text-[#4ADE80]' : 'text-slate-500'}`
    }, /*#__PURE__*/React.createElement("span", {
      className: `w-1.5 h-1.5 rounded-full ${m.online ? 'bg-[#4ADE80]' : 'bg-slate-600'}`
    }), " ", m.online ? '접속 중' : '자리 비움'))), /*#__PURE__*/React.createElement("span", {
      className: `text-xs px-2.5 py-1 rounded-full font-bold ${m.ready || isHost ? 'bg-[#4ADE80]/15 text-[#4ADE80] border border-[#4ADE80]/30' : 'bg-slate-800 text-[#94A3B8]'}`
    }, isHost ? '방장' : m.ready ? '준비 완료' : '대기 중'));
  }))), /*#__PURE__*/React.createElement("div", {
    className: "flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-800"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: handleLeaveRoom,
    className: "px-4 py-2.5 rounded-xl bg-[#F87171]/10 border border-[#F87171]/30 text-[#F87171] text-sm font-semibold hover:bg-[#F87171]/20"
  }, "\uBC29 \uB098\uAC00\uAE30"), /*#__PURE__*/React.createElement("div", {
    className: "flex items-center gap-3"
  }, roomData.hostUid !== user?.uid && /*#__PURE__*/React.createElement("button", {
    onClick: handleToggleReady,
    className: "px-6 py-2.5 rounded-xl bg-[#A78BFA] text-[#0B1020] font-bold text-sm hover:brightness-110"
  }, roomData.members?.find(m => m.uid === user?.uid)?.ready ? '준비 취소' : '준비 완료'), roomData.hostUid === user?.uid && /*#__PURE__*/React.createElement("button", {
    onClick: handleStartMultiplayerGame,
    className: "px-6 py-2.5 rounded-xl bg-[#38BDF8] text-[#0B1020] font-bold text-sm hover:brightness-110 flex items-center gap-2"
  }, /*#__PURE__*/React.createElement(Play, {
    className: "w-4 h-4 fill-current"
  }), " \uACF5\uB3D9 \uCD94\uB9AC \uC2DC\uC791"))))), view === 'game' && activeCase && /*#__PURE__*/React.createElement("div", {
    className: "flex-1 flex flex-col max-w-[1600px] w-full mx-auto px-2 sm:px-4 py-3 gap-3"
  }, /*#__PURE__*/React.createElement("div", {
    className: "lg:hidden flex rounded-xl bg-[#111827] p-1 border border-slate-800"
  }, [{
    id: 'case',
    label: '사건 정보'
  }, {
    id: 'qa',
    label: `질문 (${qaList.length})`
  }, {
    id: 'notes',
    label: '추리 노트'
  }].map(t => /*#__PURE__*/React.createElement("button", {
    key: t.id,
    onClick: () => setMobileTab(t.id),
    className: `flex-1 py-2 rounded-lg text-xs font-bold transition-all ${mobileTab === t.id ? 'bg-[#172033] text-[#38BDF8] shadow' : 'text-[#94A3B8]'}`
  }, t.label))), /*#__PURE__*/React.createElement("div", {
    className: "flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3 min-h-[calc(100vh-140px)]"
  }, /*#__PURE__*/React.createElement("aside", {
    className: `${mobileTab === 'case' ? 'flex' : 'hidden'} lg:flex lg:col-span-3 flex-col gap-3`
  }, /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-4 flex flex-col gap-3 flex-1 overflow-y-auto max-h-[calc(100vh-120px)]"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-start justify-between gap-2"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center gap-1.5 mb-1"
  }, /*#__PURE__*/React.createElement("span", {
    className: "text-[11px] px-2 py-0.5 rounded bg-[#38BDF8]/15 text-[#38BDF8] font-semibold"
  }, CATEGORIES.find(c => c.id === activeCase.category)?.name), /*#__PURE__*/React.createElement("span", {
    className: "text-[11px] px-2 py-0.5 rounded bg-[#D6B36A]/15 text-[#D6B36A] font-semibold"
  }, DIFFICULTIES.find(d => d.id === activeCase.difficulty)?.name)), /*#__PURE__*/React.createElement("h2", {
    className: "font-serif-kr text-lg font-bold leading-snug"
  }, activeCase.title)), /*#__PURE__*/React.createElement("div", {
    className: "text-right shrink-0"
  }, /*#__PURE__*/React.createElement("div", {
    className: "text-xs font-mono text-[#D6B36A] flex items-center gap-1"
  }, /*#__PURE__*/React.createElement(Clock, {
    className: "w-3.5 h-3.5"
  }), " ", formatTime(elapsedSec)))), /*#__PURE__*/React.createElement("div", {
    className: "rounded-xl bg-[#0B1020]/80 border border-slate-800 p-3"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => setIsStoryExpanded(!isStoryExpanded),
    className: "w-full flex items-center justify-between text-xs font-bold text-[#D6B36A] mb-1.5"
  }, /*#__PURE__*/React.createElement("span", {
    className: "flex items-center gap-1.5"
  }, /*#__PURE__*/React.createElement(FileText, {
    className: "w-3.5 h-3.5"
  }), " \uC0AC\uAC74 \uAC1C\uC694"), isStoryExpanded ? /*#__PURE__*/React.createElement(ChevronUp, {
    className: "w-4 h-4"
  }) : /*#__PURE__*/React.createElement(ChevronDown, {
    className: "w-4 h-4"
  })), isStoryExpanded && /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("p", {
    className: "text-xs text-[#F1F5F9]/90 leading-relaxed mb-2"
  }, activeCase.publicStory), /*#__PURE__*/React.createElement("div", {
    className: "p-2 rounded-lg bg-[#D6B36A]/10 border border-[#D6B36A]/30 text-xs font-semibold text-[#D6B36A]"
  }, "\uC758\uBB38\uC810: ", activeCase.mysteryHook))), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h4", {
    className: "text-xs font-bold text-[#94A3B8] mb-1.5"
  }, "\uB4F1\uC7A5\uC778\uBB3C"), /*#__PURE__*/React.createElement("div", {
    className: "space-y-1.5"
  }, (activeCase.characters || []).map((ch, idx) => /*#__PURE__*/React.createElement("div", {
    key: idx,
    className: "p-2 rounded-lg bg-[#0B1020]/60 border border-slate-800/80 text-xs"
  }, /*#__PURE__*/React.createElement("span", {
    className: "font-bold text-[#F1F5F9]"
  }, ch.name), /*#__PURE__*/React.createElement("span", {
    className: "text-[#38BDF8] ml-1.5"
  }, "(", ch.role, ")"), /*#__PURE__*/React.createElement("p", {
    className: "text-[11px] text-[#94A3B8] mt-0.5"
  }, ch.description))))), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between mb-1.5"
  }, /*#__PURE__*/React.createElement("h4", {
    className: "text-xs font-bold text-[#94A3B8]"
  }, "\uBC1C\uACAC\uD55C \uB2E8\uC11C (", unlockedClueIds.length, "/", activeCase.clues.length, ")")), /*#__PURE__*/React.createElement("div", {
    className: "space-y-1.5"
  }, activeCase.clues.map(clue => {
    const unlocked = unlockedClueIds.includes(clue.id);
    return /*#__PURE__*/React.createElement("div", {
      key: clue.id,
      className: `p-2 rounded-lg border text-xs ${unlocked ? 'bg-[#172033] border-[#38BDF8]/30' : 'bg-[#0B1020]/40 border-slate-800/60 opacity-60'}`
    }, /*#__PURE__*/React.createElement("div", {
      className: "font-semibold flex items-center gap-1.5"
    }, unlocked ? /*#__PURE__*/React.createElement(Unlock, {
      className: "w-3 h-3 text-[#4ADE80]"
    }) : /*#__PURE__*/React.createElement(Lock, {
      className: "w-3 h-3 text-[#94A3B8]"
    }), unlocked ? clue.title : '미발견 단서 (현장 조사 또는 질문 필요)'), unlocked && /*#__PURE__*/React.createElement("p", {
      className: "text-[11px] text-[#94A3B8] mt-0.5"
    }, clue.description));
  }))), usedHints.length > 0 && /*#__PURE__*/React.createElement("div", {
    className: "space-y-1.5"
  }, /*#__PURE__*/React.createElement("h4", {
    className: "text-xs font-bold text-[#D6B36A]"
  }, "\uC5F4\uB78C\uD55C \uD78C\uD2B8"), usedHints.map(idx => /*#__PURE__*/React.createElement("div", {
    key: idx,
    className: "p-2.5 rounded-lg bg-[#D6B36A]/10 border border-[#D6B36A]/30 text-xs text-[#F1F5F9]"
  }, /*#__PURE__*/React.createElement("span", {
    className: "font-bold text-[#D6B36A] mr-1"
  }, idx + 1, "\uB2E8\uACC4:"), activeCase.hints[idx]))), /*#__PURE__*/React.createElement("div", {
    className: "mt-auto pt-2 grid grid-cols-2 gap-2"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => setShowInvestigation(true),
    className: "py-2.5 px-3 rounded-xl bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 border border-[#38BDF8]/40 text-[#38BDF8] font-bold text-xs flex items-center justify-center gap-1.5 transition-all"
  }, /*#__PURE__*/React.createElement(Eye, {
    className: "w-4 h-4"
  }), " \uC0AC\uAC74 \uD604\uC7A5 \uC870\uC0AC"), /*#__PURE__*/React.createElement("button", {
    onClick: handleUseHint,
    disabled: usedHints.length >= activeCase.hints.length,
    className: "py-2.5 px-3 rounded-xl bg-[#D6B36A]/15 hover:bg-[#D6B36A]/25 border border-[#D6B36A]/40 text-[#D6B36A] font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-40 transition-all"
  }, /*#__PURE__*/React.createElement(Lightbulb, {
    className: "w-4 h-4"
  }), " \uD78C\uD2B8 (", usedHints.length, "/3)")))), /*#__PURE__*/React.createElement("section", {
    className: `${mobileTab === 'qa' ? 'flex' : 'hidden'} lg:flex lg:col-span-6 flex-col dossier-card rounded-2xl overflow-hidden max-h-[calc(100vh-120px)]`
  }, /*#__PURE__*/React.createElement("div", {
    className: "px-4 py-3 bg-[#111827] border-b border-slate-800 flex items-center justify-between gap-2"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center gap-2 min-w-0"
  }, /*#__PURE__*/React.createElement(MessageSquare, {
    className: "w-4 h-4 text-[#38BDF8] shrink-0"
  }), /*#__PURE__*/React.createElement("span", {
    className: "font-bold text-sm truncate"
  }, "AI \uCD9C\uC81C\uC790 \uC2EC\uBB38\uC2E4"), selectedMode === 'multi' && roomData && /*#__PURE__*/React.createElement("span", {
    className: "text-[11px] px-2 py-0.5 rounded-full bg-[#A78BFA]/20 text-[#A78BFA] font-semibold shrink-0"
  }, "\uACF5\uB3D9 \uCD94\uB9AC (", roomData.members?.length, "\uBA85)")), /*#__PURE__*/React.createElement("div", {
    className: "flex items-center gap-3 text-xs text-[#94A3B8] shrink-0"
  }, /*#__PURE__*/React.createElement("span", null, "\uD575\uC2EC \uC0AC\uC2E4 ", /*#__PURE__*/React.createElement("strong", {
    className: "text-[#4ADE80]"
  }, discoveredFactIds.length, "/", activeCase.coreFacts.length)), /*#__PURE__*/React.createElement("span", null, "\uC9C8\uBB38 ", /*#__PURE__*/React.createElement("strong", {
    className: "text-[#38BDF8]"
  }, qaList.length)))), /*#__PURE__*/React.createElement("div", {
    className: "flex-1 overflow-y-auto p-4 space-y-3 bg-[#0B1020]/50"
  }, qaList.length === 0 ? /*#__PURE__*/React.createElement("div", {
    className: "h-full flex flex-col items-center justify-center text-center py-12 px-4"
  }, /*#__PURE__*/React.createElement("div", {
    className: "w-14 h-14 rounded-2xl bg-[#172033] border border-[#38BDF8]/30 flex items-center justify-center mb-4"
  }, /*#__PURE__*/React.createElement(Search, {
    className: "w-7 h-7 text-[#38BDF8]"
  })), /*#__PURE__*/React.createElement("h3", {
    className: "font-bold text-base mb-1"
  }, "\uCCAB \uBC88\uC9F8 \uC9C8\uBB38\uC744 \uB358\uC838\uBCF4\uC138\uC694"), /*#__PURE__*/React.createElement("p", {
    className: "text-xs text-[#94A3B8] max-w-sm leading-relaxed"
  }, "\uC608/\uC544\uB2C8\uC694\uB85C \uB2F5\uD560 \uC218 \uC788\uB294 \uC9C8\uBB38\uC744 \uC785\uB825\uD558\uBA74 AI \uCD9C\uC81C\uC790\uAC00 \uC0AC\uAC74\uC758 \uD655\uC815\uB41C \uC9C4\uC2E4\uC5D0 \uB530\uB77C \uC77C\uAD00\uC131 \uC788\uAC8C \uB2F5\uBCC0\uD569\uB2C8\uB2E4.")) : qaList.map(item => /*#__PURE__*/React.createElement("div", {
    key: item.id,
    className: "animate-fade-up rounded-xl bg-[#172033]/90 border border-slate-800 p-3.5 space-y-2"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-start justify-between gap-2"
  }, /*#__PURE__*/React.createElement("div", {
    className: "text-xs text-[#94A3B8] flex items-center gap-2"
  }, /*#__PURE__*/React.createElement("span", {
    className: "font-bold text-[#F1F5F9]"
  }, item.askerName), /*#__PURE__*/React.createElement("span", null, "\xB7 ", item.timestamp)), /*#__PURE__*/React.createElement("button", {
    onClick: () => {
      if (!pinnedQAs.some(p => p.id === item.id)) {
        setPinnedQAs(prev => [...prev, item]);
        showToast('추리 노트에 질문을 고정했습니다.', 'info');
      }
    },
    className: "text-[#94A3B8] hover:text-[#D6B36A]",
    title: "\uB178\uD2B8\uC5D0 \uACE0\uC815"
  }, /*#__PURE__*/React.createElement(Pin, {
    className: "w-3.5 h-3.5"
  }))), /*#__PURE__*/React.createElement("p", {
    className: "text-sm font-medium text-[#F1F5F9]"
  }, "Q. ", item.question), /*#__PURE__*/React.createElement("div", {
    className: "pt-2 border-t border-slate-800/80 flex items-start gap-2.5"
  }, /*#__PURE__*/React.createElement("div", {
    className: "shrink-0 mt-0.5"
  }, renderAnswerBadge(item.answerType)), /*#__PURE__*/React.createElement("p", {
    className: "text-xs text-[#94A3B8] leading-relaxed"
  }, item.explanation)))), isAskingAI && /*#__PURE__*/React.createElement("div", {
    className: "rounded-xl bg-[#172033]/60 border border-[#38BDF8]/30 p-3.5 flex items-center gap-3 text-xs text-[#38BDF8]"
  }, /*#__PURE__*/React.createElement(RefreshCw, {
    className: "w-4 h-4 animate-spin"
  }), "AI \uCD9C\uC81C\uC790\uAC00 \uC0AC\uAC74 \uAE30\uB85D\uACFC \uB300\uC870\uD558\uC5EC \uB2F5\uBCC0\uC744 \uBD84\uC11D\uD558\uACE0 \uC788\uC2B5\uB2C8\uB2E4..."), /*#__PURE__*/React.createElement("div", {
    ref: qaEndRef
  })), /*#__PURE__*/React.createElement("div", {
    className: "p-3 bg-[#111827] border-t border-slate-800"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-end gap-2"
  }, /*#__PURE__*/React.createElement("textarea", {
    rows: 2,
    value: questionInput,
    onChange: e => setQuestionInput(e.target.value),
    onKeyDown: e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleAskQuestion();
      }
    },
    placeholder: "AI \uCD9C\uC81C\uC790\uC5D0\uAC8C \uC9C8\uBB38\uD558\uC138\uC694... (Enter \uC804\uC1A1, Shift+Enter \uC904\uBC14\uAFC8)",
    className: "flex-1 px-3.5 py-2.5 rounded-xl bg-[#0B1020] border border-slate-700 focus:border-[#38BDF8] focus:outline-none text-sm text-[#F1F5F9] resize-none"
  }), /*#__PURE__*/React.createElement("button", {
    onClick: handleAskQuestion,
    disabled: isAskingAI || !questionInput.trim(),
    className: "px-4 py-3 rounded-xl bg-[#38BDF8] text-[#0B1020] font-bold hover:brightness-110 disabled:opacity-40 transition-all shrink-0",
    "aria-label": "\uC9C8\uBB38 \uC804\uC1A1"
  }, /*#__PURE__*/React.createElement(Send, {
    className: "w-5 h-5"
  }))))), /*#__PURE__*/React.createElement("aside", {
    className: `${mobileTab === 'notes' ? 'flex' : 'hidden'} lg:flex lg:col-span-3 flex-col gap-3`
  }, /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-4 flex flex-col gap-3 flex-1 max-h-[calc(100vh-120px)] overflow-y-auto"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "font-bold text-sm flex items-center gap-1.5 text-[#D6B36A]"
  }, /*#__PURE__*/React.createElement(ClipboardList, {
    className: "w-4 h-4"
  }), " \uD0D0\uC815 \uCD94\uB9AC \uB178\uD2B8"), /*#__PURE__*/React.createElement("span", {
    className: "text-[10px] text-[#4ADE80]"
  }, "\uC790\uB3D9 \uC800\uC7A5\uB428")), selectedMode === 'multi' && /*#__PURE__*/React.createElement("div", {
    className: "flex rounded-lg bg-[#0B1020] p-1 border border-slate-800 text-xs"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => setNotesTab('personal'),
    className: `flex-1 py-1 rounded font-semibold ${notesTab === 'personal' ? 'bg-[#172033] text-[#38BDF8]' : 'text-[#94A3B8]'}`
  }, "\uAC1C\uC778 \uB178\uD2B8 (\uBE44\uACF5\uAC1C)"), /*#__PURE__*/React.createElement("button", {
    onClick: () => setNotesTab('shared'),
    className: `flex-1 py-1 rounded font-semibold ${notesTab === 'shared' ? 'bg-[#172033] text-[#A78BFA]' : 'text-[#94A3B8]'}`
  }, "\uACF5\uB3D9 \uB178\uD2B8")), notesTab === 'personal' ? /*#__PURE__*/React.createElement("textarea", {
    value: personalNotes,
    onChange: e => setPersonalNotes(e.target.value),
    placeholder: "\uBC1C\uACAC\uD55C \uC0AC\uC2E4\uACFC \uAC00\uC124\uC744 \uC790\uC720\uB86D\uAC8C \uAE30\uB85D\uD558\uC138\uC694. \uAC1C\uC778 \uB178\uD2B8\uB294 \uB2E4\uB978 \uD50C\uB808\uC774\uC5B4\uC5D0\uAC8C \uACF5\uAC1C\uB418\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.",
    className: "w-full h-36 p-3 rounded-xl bg-[#0B1020]/80 border border-slate-800 focus:border-[#D6B36A]/60 focus:outline-none text-xs leading-relaxed text-[#F1F5F9] resize-none"
  }) : /*#__PURE__*/React.createElement("textarea", {
    value: sharedNotes,
    onFocus: () => {
      sharedEditingRef.current = true;
    },
    onBlur: () => {
      sharedEditingRef.current = false;
    },
    onChange: e => {
      const next = e.target.value;
      setSharedNotes(next);
      if (selectedMode === 'multi' && currentRoomCode) {
        clearTimeout(sharedNotesTimer.current);
        sharedNotesTimer.current = setTimeout(() => {
          Rooms.setSharedNotes(currentRoomCode, next).catch(() => {});
        }, 700);
      }
    },
    placeholder: "\uD300\uC6D0\uB4E4\uACFC \uD568\uAED8 \uACF5\uC720\uD558\uB294 \uACF5\uB3D9 \uCD94\uB9AC \uBA54\uBAA8\uC785\uB2C8\uB2E4.",
    className: "w-full h-36 p-3 rounded-xl bg-[#0B1020]/80 border border-[#A78BFA]/40 focus:outline-none text-xs leading-relaxed text-[#F1F5F9] resize-none"
  }), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("button", {
    onClick: handleGetAINoteAdvice,
    disabled: isGettingAdvice,
    className: "w-full py-2 rounded-xl bg-[#A78BFA]/15 hover:bg-[#A78BFA]/25 border border-[#A78BFA]/40 text-[#A78BFA] text-xs font-bold flex items-center justify-center gap-1.5 transition-all"
  }, isGettingAdvice ? /*#__PURE__*/React.createElement(RefreshCw, {
    className: "w-3.5 h-3.5 animate-spin"
  }) : /*#__PURE__*/React.createElement(Brain, {
    className: "w-3.5 h-3.5"
  }), "AI \uCD94\uB9AC \uBC29\uD5A5 \uC870\uC5B8 \uBC1B\uAE30"), aiNoteAdvice && /*#__PURE__*/React.createElement("div", {
    className: "mt-2 p-2.5 rounded-xl bg-[#A78BFA]/10 border border-[#A78BFA]/30 text-xs text-[#F1F5F9] space-y-1"
  }, /*#__PURE__*/React.createElement("p", {
    className: "leading-relaxed"
  }, aiNoteAdvice.advice), /*#__PURE__*/React.createElement("div", {
    className: "text-[11px] text-[#A78BFA] font-semibold"
  }, "\uCD94\uCC9C \uAD00\uC810: ", aiNoteAdvice.suggestedAngle))), pinnedQAs.length > 0 && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h4", {
    className: "text-xs font-bold text-[#94A3B8] mb-1.5"
  }, "\uACE0\uC815\uD55C \uD575\uC2EC \uC9C8\uBB38"), /*#__PURE__*/React.createElement("div", {
    className: "space-y-1.5"
  }, pinnedQAs.map(p => /*#__PURE__*/React.createElement("div", {
    key: p.id,
    className: "p-2 rounded-lg bg-[#0B1020]/70 border border-slate-800 text-[11px] flex items-start justify-between gap-2"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("span", {
    className: "text-[#38BDF8] font-bold"
  }, "[", p.answerType, "]"), " ", p.question), /*#__PURE__*/React.createElement("button", {
    onClick: () => setPinnedQAs(prev => prev.filter(x => x.id !== p.id)),
    className: "text-slate-500 hover:text-[#F87171]"
  }, /*#__PURE__*/React.createElement(X, {
    className: "w-3 h-3"
  })))))), selectedMode === 'multi' && roomData?.answerProposals?.length > 0 && /*#__PURE__*/React.createElement("div", {
    className: "p-2.5 rounded-xl bg-[#D6B36A]/10 border border-[#D6B36A]/30 space-y-2"
  }, /*#__PURE__*/React.createElement("div", {
    className: "text-xs font-bold text-[#D6B36A]"
  }, "\uD300\uC6D0\uC758 \uC815\uB2F5 \uC81C\uC548 (", roomData.answerProposals.length, ")"), roomData.answerProposals.slice(-2).map(prop => /*#__PURE__*/React.createElement("div", {
    key: prop.id,
    className: "text-xs bg-[#0B1020]/80 p-2 rounded-lg space-y-1"
  }, /*#__PURE__*/React.createElement("div", {
    className: "text-[11px] text-[#94A3B8]"
  }, prop.nickname, " \xB7 ", prop.timestamp), /*#__PURE__*/React.createElement("p", {
    className: "text-[#F1F5F9]"
  }, prop.text), roomData.hostUid === user?.uid && /*#__PURE__*/React.createElement("button", {
    onClick: () => handleSubmitAnswer(prop.text),
    className: "text-[11px] text-[#4ADE80] font-bold hover:underline"
  }, "\uC774 \uC81C\uC548\uC73C\uB85C \uCD5C\uC885 \uC81C\uCD9C\uD558\uAE30 \u2192")))), /*#__PURE__*/React.createElement("div", {
    className: "mt-auto pt-2"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => {
      setEvalFeedback(null);
      setShowAnswerModal(true);
    },
    className: "w-full py-3.5 rounded-xl bg-gradient-to-r from-[#D6B36A] to-[#B48A3E] text-[#0B1020] font-black text-sm shadow-lg hover:brightness-110 transition-all flex items-center justify-center gap-2"
  }, /*#__PURE__*/React.createElement(Shield, {
    className: "w-4 h-4"
  }), selectedMode === 'multi' && roomData?.hostUid !== user?.uid ? '방장에게 정답 제안하기' : '최종 정답 제출하기')))))), view === 'codex' && /*#__PURE__*/React.createElement("div", {
    className: "max-w-7xl mx-auto px-4 py-8 animate-fade-up w-full"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between mb-6"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h2", {
    className: "font-serif-kr text-2xl sm:text-3xl font-bold"
  }, "\uC0AC\uAC74 \uB3C4\uAC10"), /*#__PURE__*/React.createElement("p", {
    className: "text-sm text-[#94A3B8]"
  }, "\uD574\uACB0\uD55C \uC0AC\uAC74\uC758 \uAE30\uB85D\uC744 \uC5F4\uB78C\uD558\uAC70\uB098 \uBBF8\uD574\uACB0 \uC0AC\uAC74\uC5D0 \uB3C4\uC804\uD558\uC138\uC694.")), /*#__PURE__*/React.createElement("div", {
    className: "text-sm font-bold text-[#D6B36A]"
  }, "\uD574\uACB0\uB960: ", Object.keys(solvedCasesMap).length, " / ", BUILTIN_CASES.length)), /*#__PURE__*/React.createElement("div", {
    className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5"
  }, BUILTIN_CASES.map(c => {
    const record = solvedCasesMap[c.id];
    const cat = CATEGORIES.find(x => x.id === c.category);
    const diff = DIFFICULTIES.find(x => x.id === c.difficulty);
    return /*#__PURE__*/React.createElement("div", {
      key: c.id,
      className: "dossier-card rounded-2xl overflow-hidden flex flex-col"
    }, /*#__PURE__*/React.createElement(CategoryArtworkSVG, {
      categoryId: c.category
    }), /*#__PURE__*/React.createElement("div", {
      className: "p-5 flex-1 flex flex-col justify-between"
    }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "flex items-center justify-between gap-2 mb-2"
    }, /*#__PURE__*/React.createElement("span", {
      className: "text-xs font-semibold text-[#94A3B8]"
    }, cat?.name), /*#__PURE__*/React.createElement("span", {
      className: "text-[11px] px-2 py-0.5 rounded font-bold",
      style: {
        backgroundColor: `${diff.color}20`,
        color: diff.color
      }
    }, diff.name)), /*#__PURE__*/React.createElement("h3", {
      className: "font-serif-kr text-lg font-bold mb-1.5 flex items-center gap-2"
    }, c.title, record ? /*#__PURE__*/React.createElement(CheckCircle2, {
      className: "w-4 h-4 text-[#4ADE80]"
    }) : /*#__PURE__*/React.createElement(Lock, {
      className: "w-4 h-4 text-slate-500"
    })), /*#__PURE__*/React.createElement("p", {
      className: "text-xs text-[#94A3B8] line-clamp-2 mb-4"
    }, c.summary), record && /*#__PURE__*/React.createElement("div", {
      className: "text-xs bg-[#0B1020]/70 rounded-lg p-2.5 mb-4 flex items-center justify-between border border-slate-800"
    }, /*#__PURE__*/React.createElement("span", {
      className: "text-[#D6B36A] font-bold"
    }, "\uCD5C\uACE0 ", record.bestScore, "\uC810"), /*#__PURE__*/React.createElement("span", {
      className: "text-[#94A3B8]"
    }, formatTime(record.solveTime || 0), " \xB7 ", record.solvedAt))), /*#__PURE__*/React.createElement("div", {
      className: "flex gap-2"
    }, /*#__PURE__*/React.createElement("button", {
      onClick: () => startCaseSession(c, 'single'),
      className: "flex-1 py-2 rounded-xl bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 border border-[#38BDF8]/30 text-[#38BDF8] text-xs font-bold"
    }, record ? '다시 플레이' : '사건 조사 시작'), record && /*#__PURE__*/React.createElement("button", {
      onClick: () => setSelectedCodexCase(c),
      className: "px-3 py-2 rounded-xl bg-[#111827] border border-slate-700 text-xs text-[#F1F5F9] hover:border-[#D6B36A]"
    }, "\uC9C4\uC2E4 \uC5F4\uB78C"))));
  }))), view === 'achievements' && /*#__PURE__*/React.createElement("div", {
    className: "max-w-6xl mx-auto px-4 py-8 animate-fade-up w-full space-y-8"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h2", {
    className: "font-serif-kr text-2xl sm:text-3xl font-bold mb-2"
  }, "\uC5C5\uC801 \uBC0F \uC218\uC0AC \uAE30\uB85D"), /*#__PURE__*/React.createElement("p", {
    className: "text-sm text-[#94A3B8]"
  }, "\uD0D0\uC815\uC73C\uB85C\uC11C \uB2EC\uC131\uD55C \uC5C5\uC801\uACFC \uACFC\uAC70 \uC0AC\uAC74 \uD574\uACB0 \uC774\uB825\uC744 \uD655\uC778\uD558\uC138\uC694.")), /*#__PURE__*/React.createElement("div", {
    className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
  }, ACHIEVEMENT_DEFS.map(ach => {
    const unlocked = unlockedAchievements.includes(ach.id);
    return /*#__PURE__*/React.createElement("div", {
      key: ach.id,
      className: `p-4 rounded-2xl border transition-all ${unlocked ? 'dossier-card border-[#D6B36A]/50' : 'bg-[#111827]/50 border-slate-800/80 opacity-55'}`
    }, /*#__PURE__*/React.createElement("div", {
      className: "flex items-center justify-between mb-2"
    }, /*#__PURE__*/React.createElement("span", {
      className: "text-2xl"
    }, ach.icon), unlocked ? /*#__PURE__*/React.createElement("span", {
      className: "text-[10px] px-2 py-0.5 rounded-full bg-[#4ADE80]/15 text-[#4ADE80] font-bold"
    }, "\uB2EC\uC131") : /*#__PURE__*/React.createElement(Lock, {
      className: "w-3.5 h-3.5 text-slate-500"
    })), /*#__PURE__*/React.createElement("h3", {
      className: "font-bold text-sm mb-1"
    }, ach.title), /*#__PURE__*/React.createElement("p", {
      className: "text-xs text-[#94A3B8]"
    }, ach.desc));
  })), /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-6"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "font-bold text-lg mb-4"
  }, "\uCD5C\uADFC \uC0AC\uAC74 \uD574\uACB0 \uAE30\uB85D"), playHistory.length === 0 ? /*#__PURE__*/React.createElement("p", {
    className: "text-sm text-[#94A3B8] py-6 text-center"
  }, "\uC544\uC9C1 \uD574\uACB0 \uAE30\uB85D\uC774 \uC5C6\uC2B5\uB2C8\uB2E4.") : /*#__PURE__*/React.createElement("div", {
    className: "overflow-x-auto"
  }, /*#__PURE__*/React.createElement("table", {
    className: "w-full text-left text-xs sm:text-sm"
  }, /*#__PURE__*/React.createElement("thead", {
    className: "text-[#94A3B8] border-b border-slate-800"
  }, /*#__PURE__*/React.createElement("tr", null, /*#__PURE__*/React.createElement("th", {
    className: "py-2.5 px-2"
  }, "\uC0AC\uAC74\uBA85"), /*#__PURE__*/React.createElement("th", {
    className: "py-2.5 px-2"
  }, "\uBAA8\uB4DC"), /*#__PURE__*/React.createElement("th", {
    className: "py-2.5 px-2"
  }, "\uB4F1\uAE09"), /*#__PURE__*/React.createElement("th", {
    className: "py-2.5 px-2"
  }, "\uC810\uC218"), /*#__PURE__*/React.createElement("th", {
    className: "py-2.5 px-2"
  }, "\uC2DC\uAC04 / \uC9C8\uBB38"), /*#__PURE__*/React.createElement("th", {
    className: "py-2.5 px-2"
  }, "\uB0A0\uC9DC"))), /*#__PURE__*/React.createElement("tbody", {
    className: "divide-y divide-slate-800/60"
  }, playHistory.map(h => /*#__PURE__*/React.createElement("tr", {
    key: h.id,
    className: "hover:bg-[#111827]/50"
  }, /*#__PURE__*/React.createElement("td", {
    className: "py-3 px-2 font-semibold"
  }, h.title), /*#__PURE__*/React.createElement("td", {
    className: "py-3 px-2 text-[#94A3B8]"
  }, h.mode === 'multi' ? '멀티' : h.mode === 'daily' ? '일일' : '싱글'), /*#__PURE__*/React.createElement("td", {
    className: "py-3 px-2 font-bold text-[#D6B36A]"
  }, h.rank), /*#__PURE__*/React.createElement("td", {
    className: "py-3 px-2 font-mono"
  }, h.score), /*#__PURE__*/React.createElement("td", {
    className: "py-3 px-2 text-[#94A3B8]"
  }, formatTime(h.elapsedSec || 0), " / ", h.questionCount, "\uD68C"), /*#__PURE__*/React.createElement("td", {
    className: "py-3 px-2 text-[#94A3B8]"
  }, h.date)))))))), view === 'leaderboard' && /*#__PURE__*/React.createElement("div", {
    className: "max-w-5xl mx-auto px-4 py-8 animate-fade-up w-full space-y-6"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h2", {
    className: "font-serif-kr text-2xl sm:text-3xl font-bold mb-2"
  }, "\uBA85\uD0D0\uC815 \uB7AD\uD0B9"), /*#__PURE__*/React.createElement("p", {
    className: "text-sm text-[#94A3B8]"
  }, "\uC804 \uC138\uACC4 \uD0D0\uC815\uB4E4\uC758 \uC2E4\uC2DC\uAC04 \uCD94\uB9AC \uAE30\uB85D\uC785\uB2C8\uB2E4.")), /*#__PURE__*/React.createElement("div", {
    className: "flex flex-wrap gap-2"
  }, [{
    id: 'total',
    label: '전체 점수'
  }, {
    id: 'count',
    label: '해결 사건 수'
  }, {
    id: 'daily',
    label: '일일 미스터리'
  }, {
    id: 'weekly',
    label: '주간 기록'
  }, {
    id: 'expert',
    label: '전문가 난이도'
  }].map(tab => /*#__PURE__*/React.createElement("button", {
    key: tab.id,
    onClick: () => setLeaderboardTab(tab.id),
    className: `px-4 py-2 rounded-xl text-xs font-bold transition-all ${leaderboardTab === tab.id ? 'bg-[#D6B36A] text-[#0B1020]' : 'bg-[#172033] text-[#94A3B8] hover:text-[#F1F5F9]'}`
  }, tab.label))), /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-4 sm:p-6"
  }, sortedLeaderboard.length === 0 ? /*#__PURE__*/React.createElement("p", {
    className: "text-sm text-[#94A3B8] text-center py-10"
  }, "\uC544\uC9C1 \uB4F1\uB85D\uB41C \uB7AD\uD0B9 \uAE30\uB85D\uC774 \uC5C6\uC2B5\uB2C8\uB2E4. \uCCAB \uBC88\uC9F8 \uAE30\uB85D\uC758 \uC8FC\uC778\uACF5\uC774 \uB418\uC5B4\uBCF4\uC138\uC694!") : /*#__PURE__*/React.createElement("div", {
    className: "space-y-2.5"
  }, sortedLeaderboard.slice(0, 20).map((entry, idx) => {
    const av = DETECTIVE_AVATARS.find(a => a.id === entry.avatarId) || DETECTIVE_AVATARS[0];
    const isMe = entry.uid === user?.uid;
    return /*#__PURE__*/React.createElement("div", {
      key: entry.uid,
      className: `p-3.5 rounded-xl flex items-center justify-between border ${isMe ? 'bg-[#38BDF8]/10 border-[#38BDF8]/40' : 'bg-[#0B1020]/70 border-slate-800'}`
    }, /*#__PURE__*/React.createElement("div", {
      className: "flex items-center gap-3"
    }, /*#__PURE__*/React.createElement("span", {
      className: `w-7 text-center font-mono font-black text-base ${idx === 0 ? 'text-[#D6B36A]' : idx === 1 ? 'text-slate-300' : idx === 2 ? 'text-amber-600' : 'text-[#94A3B8]'}`
    }, idx + 1), /*#__PURE__*/React.createElement("span", {
      className: "text-xl"
    }, av.symbol), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "font-bold text-sm"
    }, entry.nickname, " ", isMe && /*#__PURE__*/React.createElement("span", {
      className: "text-[10px] text-[#38BDF8]"
    }, "(\uB098)")), /*#__PURE__*/React.createElement("div", {
      className: "text-[11px] text-[#94A3B8]"
    }, "\uD574\uACB0 \uC0AC\uAC74 ", entry.solvedCount || 0, "\uAC74"))), /*#__PURE__*/React.createElement("div", {
      className: "text-right font-mono font-bold text-[#D6B36A]"
    }, leaderboardTab === 'count' && `${entry.solvedCount || 0}건`, leaderboardTab === 'total' && `${entry.totalScore || 0}점`, leaderboardTab === 'daily' && `${entry.dailyScore || 0}점`, leaderboardTab === 'weekly' && `${entry.weeklyScore || 0}점`, leaderboardTab === 'expert' && `${entry.expertSolved || 0}건`));
  })))), view === 'profile' && /*#__PURE__*/React.createElement("div", {
    className: "max-w-4xl mx-auto px-4 py-8 animate-fade-up w-full space-y-6"
  }, /*#__PURE__*/React.createElement("h2", {
    className: "font-serif-kr text-2xl sm:text-3xl font-bold"
  }, "\uD0D0\uC815 \uD504\uB85C\uD544 \uBC0F \uACC4\uC815"), /*#__PURE__*/React.createElement("div", {
    className: "grid grid-cols-1 md:grid-cols-2 gap-6"
  }, /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-6 space-y-5"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center gap-4"
  }, /*#__PURE__*/React.createElement("div", {
    className: "w-16 h-16 rounded-2xl flex items-center justify-center text-3xl border border-[#D6B36A]/50",
    style: {
      backgroundColor: currentAvatar.bg
    }
  }, currentAvatar.symbol), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "font-bold text-lg"
  }, profile.nickname), /*#__PURE__*/React.createElement("div", {
    className: "text-xs text-[#94A3B8]"
  }, "\uAC8C\uC2A4\uD2B8 \uBAA8\uB4DC \xB7 \uC774 \uAE30\uAE30\uC5D0 \uC790\uB3D9 \uC800\uC7A5"), /*#__PURE__*/React.createElement("div", {
    className: "text-[11px] font-mono text-slate-500 mt-0.5"
  }, "ID: ", user?.uid?.slice(0, 12), "..."))), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("label", {
    className: "block text-xs text-[#94A3B8] mb-1.5"
  }, "\uD0D0\uC815 \uB2C9\uB124\uC784"), /*#__PURE__*/React.createElement("input", {
    type: "text",
    value: editNickname,
    onChange: e => setEditNickname(e.target.value),
    className: "w-full px-3.5 py-2.5 rounded-xl bg-[#0B1020] border border-slate-700 text-sm text-[#F1F5F9]"
  })), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("label", {
    className: "block text-xs text-[#94A3B8] mb-2"
  }, "\uC544\uBC14\uD0C0 \uC120\uD0DD"), /*#__PURE__*/React.createElement("div", {
    className: "grid grid-cols-6 gap-2"
  }, DETECTIVE_AVATARS.map(av => /*#__PURE__*/React.createElement("button", {
    key: av.id,
    onClick: () => setProfile(prev => ({
      ...prev,
      avatarId: av.id
    })),
    className: `p-2 rounded-xl text-xl border transition-all ${profile.avatarId === av.id ? 'border-[#38BDF8] bg-[#38BDF8]/15' : 'border-slate-800 bg-[#0B1020]'}`,
    title: av.name
  }, av.symbol)))), /*#__PURE__*/React.createElement("button", {
    onClick: handleSaveProfile,
    className: "w-full py-3 rounded-xl bg-[#38BDF8] text-[#0B1020] font-bold text-sm hover:brightness-110"
  }, "\uD504\uB85C\uD544 \uC800\uC7A5")), /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-6 space-y-4"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "font-bold text-base text-[#D6B36A]"
  }, "\uB0B4 \uAE30\uB85D\uACFC \uACC4\uC815"), /*#__PURE__*/React.createElement("p", {
    className: "text-xs text-[#94A3B8] leading-relaxed"
  }, "\uBCC4\uB3C4 \uD68C\uC6D0\uAC00\uC785 \uC5C6\uC774 \uC774 \uBE0C\uB77C\uC6B0\uC800\uC5D0 \uC790\uB3D9 \uC0DD\uC131\uB41C \uD0D0\uC815 ID\uB85C \uAE30\uB85D\uC774 \uC800\uC7A5\uB429\uB2C8\uB2E4. \uB2C9\uB124\uC784\uACFC \uC544\uBC14\uD0C0\uB294 \uB2E4\uB978 \uD0D0\uC815\uC5D0\uAC8C \uBCF4\uC774\uB294 \uC774\uB984\uC785\uB2C8\uB2E4."), /*#__PURE__*/React.createElement("div", {
    className: "p-4 rounded-xl bg-[#0B1020] border border-slate-800 text-xs space-y-1.5"
  }, /*#__PURE__*/React.createElement("div", null, "\uCD1D \uC810\uC218: ", /*#__PURE__*/React.createElement("strong", {
    className: "text-[#D6B36A]"
  }, profile.totalScore || 0, "\uC810")), /*#__PURE__*/React.createElement("div", null, "\uD574\uACB0\uD55C \uC0AC\uAC74: ", /*#__PURE__*/React.createElement("strong", {
    className: "text-[#4ADE80]"
  }, profile.solvedCount || 0, "\uAC74")), /*#__PURE__*/React.createElement("div", null, "\uBA40\uD2F0\uD50C\uB808\uC774 \uD574\uACB0: ", /*#__PURE__*/React.createElement("strong", {
    className: "text-[#A78BFA]"
  }, profile.multiSolved || 0, "\uAC74"))), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("label", {
    className: "block text-xs text-[#94A3B8] mb-1.5"
  }, "\uD0D0\uC815 ID (\uC774 \uAE30\uAE30\uC758 \uAE30\uB85D \uD0A4)"), /*#__PURE__*/React.createElement("div", {
    className: "flex items-center gap-2"
  }, /*#__PURE__*/React.createElement("code", {
    className: "flex-1 px-3 py-2.5 rounded-xl bg-[#0B1020] border border-slate-800 text-[11px] font-mono text-slate-400 truncate"
  }, myUid), /*#__PURE__*/React.createElement("button", {
    onClick: handleCopyDetectiveId,
    className: "px-3 py-2.5 rounded-xl bg-[#172033] border border-slate-700 text-xs font-bold text-[#F1F5F9] hover:border-[#38BDF8] flex items-center gap-1.5"
  }, copiedText === '탐정 ID' ? /*#__PURE__*/React.createElement(Check, {
    className: "w-3.5 h-3.5 text-[#4ADE80]"
  }) : /*#__PURE__*/React.createElement(Copy, {
    className: "w-3.5 h-3.5"
  }), "\uBCF5\uC0AC"))), /*#__PURE__*/React.createElement("p", {
    className: "text-[11px] text-[#94A3B8] leading-relaxed"
  }, "\uAE30\uB85D\uC740 \uC774 \uAE30\uAE30\uC758 \uBE0C\uB77C\uC6B0\uC800 \uC800\uC7A5\uC18C\uC640 \uD074\uB77C\uC6B0\uB4DC(Firebase Realtime DB)\uC5D0 \uD568\uAED8 \uBCF4\uAD00\uB429\uB2C8\uB2E4. \uBE0C\uB77C\uC6B0\uC800 \uB370\uC774\uD130\uB97C \uC9C0\uC6B0\uBA74 \uC774 \uAE30\uAE30\uC758 \uD0D0\uC815 ID\uB3C4 \uC0AC\uB77C\uC9C0\uB2C8 \uC8FC\uC758\uD558\uC138\uC694.")))), view === 'settings' && /*#__PURE__*/React.createElement("div", {
    className: "max-w-3xl mx-auto px-4 py-8 animate-fade-up w-full space-y-6"
  }, /*#__PURE__*/React.createElement("h2", {
    className: "font-serif-kr text-2xl sm:text-3xl font-bold"
  }, "\uD658\uACBD \uC124\uC815"), /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-6 space-y-5"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "font-bold text-sm"
  }, "\uD6A8\uACFC\uC74C"), /*#__PURE__*/React.createElement("div", {
    className: "text-xs text-[#94A3B8]"
  }, "\uB2E8\uC11C \uBC1C\uACAC \uBC0F \uC0AC\uAC74 \uD574\uACB0 \uC2DC \uC0AC\uC6B4\uB4DC \uD6A8\uACFC\uB97C \uC7AC\uC0DD\uD569\uB2C8\uB2E4.")), /*#__PURE__*/React.createElement("button", {
    onClick: () => setSettings(s => ({
      ...s,
      sound: !s.sound
    })),
    className: `px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${settings.sound ? 'bg-[#4ADE80]/20 text-[#4ADE80]' : 'bg-slate-800 text-[#94A3B8]'}`
  }, settings.sound ? /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(Volume2, {
    className: "w-4 h-4"
  }), " \uCF1C\uC9D0") : /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(VolumeX, {
    className: "w-4 h-4"
  }), " \uAEBC\uC9D0"))), /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between border-t border-slate-800 pt-4"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "font-bold text-sm"
  }, "\uC560\uB2C8\uBA54\uC774\uC158 \uAC10\uC18C (\uC811\uADFC\uC131)"), /*#__PURE__*/React.createElement("div", {
    className: "text-xs text-[#94A3B8]"
  }, "\uD654\uBA74 \uC804\uD658 \uBC0F \uC6C0\uC9C1\uC784 \uD6A8\uACFC\uB97C \uCD5C\uC18C\uD654\uD569\uB2C8\uB2E4.")), /*#__PURE__*/React.createElement("button", {
    onClick: () => setSettings(s => ({
      ...s,
      reducedMotion: !s.reducedMotion
    })),
    className: `px-4 py-2 rounded-xl text-xs font-bold ${settings.reducedMotion ? 'bg-[#38BDF8]/20 text-[#38BDF8]' : 'bg-slate-800 text-[#94A3B8]'}`
  }, settings.reducedMotion ? '활성화' : '비활성화')), /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between border-t border-slate-800 pt-4"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "font-bold text-sm"
  }, "\uAE00\uC790 \uD06C\uAE30"), /*#__PURE__*/React.createElement("div", {
    className: "text-xs text-[#94A3B8]"
  }, "\uC77D\uAE30 \uD3B8\uD55C \uD14D\uC2A4\uD2B8 \uD06C\uAE30\uB97C \uC120\uD0DD\uD558\uC138\uC694.")), /*#__PURE__*/React.createElement("div", {
    className: "flex gap-2"
  }, ['normal', 'large'].map(sz => /*#__PURE__*/React.createElement("button", {
    key: sz,
    onClick: () => setSettings(s => ({
      ...s,
      fontScale: sz
    })),
    className: `px-3.5 py-1.5 rounded-lg text-xs font-bold ${settings.fontScale === sz ? 'bg-[#D6B36A] text-[#0B1020]' : 'bg-slate-800 text-[#94A3B8]'}`
  }, sz === 'normal' ? '보통' : '크게'))))), /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl p-6 space-y-4"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-start justify-between gap-3"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "font-bold text-sm flex items-center gap-1.5"
  }, /*#__PURE__*/React.createElement(Sparkles, {
    className: "w-4 h-4 text-[#38BDF8]"
  }), " AI \uACE0\uAE09 \uBAA8\uB4DC (Gemini API \uD0A4 \xB7 \uC120\uD0DD \uC0AC\uD56D)"), /*#__PURE__*/React.createElement("div", {
    className: "text-xs text-[#94A3B8] mt-1 leading-relaxed"
  }, "\uD0A4 \uC5C6\uC774\uB3C4 \uB0B4\uC7A5 12\uAC1C \uC0AC\uAC74\uC740 \uC9C8\uBB38\xB7\uD310\uC815\xB7\uD78C\uD2B8\xB7\uD574\uC124\uAE4C\uC9C0 100% \uD50C\uB808\uC774\uB429\uB2C8\uB2E4. \uD0A4\uB97C \uB123\uC73C\uBA74 \uC0C8\uB85C\uC6B4 \uC0AC\uAC74 \uBB34\uD55C \uC0DD\uC131\uACFC \uB354 \uC815\uAD50\uD55C \uC758\uBBF8 \uD310\uC815\uC774 \uCF1C\uC9D1\uB2C8\uB2E4.")), /*#__PURE__*/React.createElement("span", {
    className: `shrink-0 text-[11px] px-2 py-1 rounded-full font-bold ${aiMode ? 'bg-[#4ADE80]/15 text-[#4ADE80] border border-[#4ADE80]/30' : 'bg-slate-800 text-[#94A3B8]'}`
  }, aiMode ? 'AI 모드 사용 중' : '내장 엔진 사용 중')), /*#__PURE__*/React.createElement("input", {
    type: "password",
    value: geminiKeyInput,
    onChange: e => setGeminiKeyInput(e.target.value),
    placeholder: "AIza... (Google AI Studio \uD0A4 \xB7 \uBE44\uC6CC\uB450\uBA74 \uB0B4\uC7A5 \uC5D4\uC9C4)",
    autoComplete: "off",
    className: "w-full px-3.5 py-2.5 rounded-xl bg-[#0B1020] border border-slate-700 text-sm font-mono text-[#F1F5F9]"
  }), /*#__PURE__*/React.createElement("div", {
    className: "flex flex-wrap items-center gap-2"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: handleSaveGeminiKey,
    className: "px-4 py-2 rounded-xl bg-[#38BDF8] text-[#0B1020] text-xs font-black hover:brightness-110"
  }, "\uD0A4 \uC800\uC7A5"), /*#__PURE__*/React.createElement("button", {
    onClick: handleClearGeminiKey,
    className: "px-4 py-2 rounded-xl bg-slate-800 text-[#94A3B8] text-xs font-bold hover:text-white"
  }, "\uD0A4 \uC0AD\uC81C (\uB0B4\uC7A5 \uC5D4\uC9C4\uC73C\uB85C)"), /*#__PURE__*/React.createElement("span", {
    className: "text-[11px] text-[#94A3B8]"
  }, "\uD0A4\uB294 \uC774 \uBE0C\uB77C\uC6B0\uC800\uC5D0\uB9CC \uC800\uC7A5\uB418\uACE0 \uC11C\uBC84\uB85C \uBCF4\uB0B4\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4."))))), showInvestigation && activeCase && /*#__PURE__*/React.createElement("div", {
    className: "fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
  }, /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-fade-up"
  }, /*#__PURE__*/React.createElement("div", {
    className: "px-5 py-4 bg-[#111827] border-b border-slate-800 flex items-center justify-between"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h3", {
    className: "font-serif-kr text-lg font-bold text-[#D6B36A] flex items-center gap-2"
  }, /*#__PURE__*/React.createElement(Eye, {
    className: "w-5 h-5"
  }), " \uC0AC\uAC74 \uD604\uC7A5 \uC870\uC0AC & \uC99D\uAC70 \uBCF4\uB4DC"), /*#__PURE__*/React.createElement("p", {
    className: "text-xs text-[#94A3B8]"
  }, activeCase.location, " \u2014 \uBE5B\uB098\uB294 \uC9C0\uC810\uC744 \uD074\uB9AD\uD574 \uB2E8\uC11C\uB97C \uC870\uC0AC\uD558\uACE0, \uC544\uB798 \uC99D\uAC70 \uBCF4\uB4DC\uC5D0\uC11C \uB450 \uB2E8\uC11C\uB97C \uC5F0\uACB0\uD574 \uBCF4\uC138\uC694.")), /*#__PURE__*/React.createElement("button", {
    onClick: () => setShowInvestigation(false),
    className: "p-2 rounded-lg hover:bg-slate-800 text-[#94A3B8]"
  }, /*#__PURE__*/React.createElement(X, {
    className: "w-5 h-5"
  }))), /*#__PURE__*/React.createElement("div", {
    className: "flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-2 gap-6"
  }, /*#__PURE__*/React.createElement("div", {
    className: "space-y-3"
  }, /*#__PURE__*/React.createElement("h4", {
    className: "text-xs font-bold text-[#38BDF8] uppercase tracking-wider"
  }, "\uD604\uC7A5 \uB3C4\uBA74 \uC870\uC0AC"), /*#__PURE__*/React.createElement("div", {
    className: "relative rounded-xl overflow-hidden border border-slate-700 bg-[#0B1020] aspect-[4/3]"
  }, /*#__PURE__*/React.createElement("svg", {
    viewBox: "0 0 100 100",
    className: "w-full h-full"
  }, /*#__PURE__*/React.createElement("defs", null, /*#__PURE__*/React.createElement("pattern", {
    id: "sceneGrid",
    width: "10",
    height: "10",
    patternUnits: "userSpaceOnUse"
  }, /*#__PURE__*/React.createElement("path", {
    d: "M 10 0 L 0 0 0 10",
    fill: "none",
    stroke: "#38BDF8",
    strokeOpacity: "0.12",
    strokeWidth: "0.4"
  }))), /*#__PURE__*/React.createElement("rect", {
    width: "100",
    height: "100",
    fill: "url(#sceneGrid)"
  }), /*#__PURE__*/React.createElement("rect", {
    x: "8",
    y: "8",
    width: "84",
    height: "84",
    fill: "none",
    stroke: "#475569",
    strokeWidth: "0.8",
    strokeDasharray: "2 2"
  }), /*#__PURE__*/React.createElement("text", {
    x: "50",
    y: "14",
    textAnchor: "middle",
    fill: "#64748B",
    fontSize: "3.5"
  }, activeCase.location), (activeCase.sceneObjects || []).map(obj => {
    const isUnlocked = unlockedClueIds.includes(obj.clueId);
    return /*#__PURE__*/React.createElement("g", {
      key: obj.id,
      onClick: () => handleInspectHotspot(obj),
      className: "cursor-pointer"
    }, /*#__PURE__*/React.createElement("circle", {
      cx: obj.x,
      cy: obj.y,
      r: "5.5",
      fill: isUnlocked ? '#4ADE80' : '#38BDF8',
      fillOpacity: "0.22"
    }), /*#__PURE__*/React.createElement("circle", {
      cx: obj.x,
      cy: obj.y,
      r: "2.6",
      fill: isUnlocked ? '#4ADE80' : '#38BDF8',
      stroke: "#0B1020",
      strokeWidth: "0.6"
    }), /*#__PURE__*/React.createElement("text", {
      x: obj.x,
      y: obj.y + 8,
      textAnchor: "middle",
      fill: "#F1F5F9",
      fontSize: "3.2",
      fontWeight: "bold"
    }, obj.label));
  }))), selectedHotspot ? /*#__PURE__*/React.createElement("div", {
    className: "p-3.5 rounded-xl bg-[#172033] border border-[#38BDF8]/40 text-xs space-y-1"
  }, /*#__PURE__*/React.createElement("div", {
    className: "font-bold text-[#38BDF8]"
  }, selectedHotspot.label), /*#__PURE__*/React.createElement("p", {
    className: "text-[#F1F5F9] leading-relaxed"
  }, selectedHotspot.desc)) : /*#__PURE__*/React.createElement("div", {
    className: "p-3 rounded-xl bg-[#0B1020]/60 border border-slate-800 text-xs text-[#94A3B8]"
  }, "\uD604\uC7A5 \uB3C4\uBA74 \uC704\uC758 \uD30C\uB780\uC0C9 \uC870\uC0AC \uD3EC\uC778\uD2B8\uB97C \uD074\uB9AD\uD558\uBA74 \uC138\uBD80 \uB2E8\uC11C\uB97C \uD655\uC778\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4.")), /*#__PURE__*/React.createElement("div", {
    className: "space-y-3"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between"
  }, /*#__PURE__*/React.createElement("h4", {
    className: "text-xs font-bold text-[#D6B36A] uppercase tracking-wider"
  }, "\uC99D\uAC70 \uBCF4\uB4DC (\uB2E8\uC11C \uC5F0\uACB0)"), /*#__PURE__*/React.createElement("span", {
    className: "text-[11px] text-[#94A3B8]"
  }, "\uB2E8\uC11C 2\uAC1C\uB97C \uCC28\uB840\uB85C \uD074\uB9AD\uD574 \uC5F0\uACB0")), /*#__PURE__*/React.createElement("div", {
    className: "grid grid-cols-1 sm:grid-cols-2 gap-3"
  }, activeCase.clues.map(clue => {
    const unlocked = unlockedClueIds.includes(clue.id);
    const isSelected = selectedClueForLink === clue.id;
    const typeInfo = CLUE_TYPES[clue.type] || CLUE_TYPES.direct;
    return /*#__PURE__*/React.createElement("button", {
      key: clue.id,
      disabled: !unlocked,
      onClick: () => handleEvidenceCardClick(clue.id),
      className: `text-left p-3 rounded-xl border transition-all ${!unlocked ? 'bg-[#0B1020]/40 border-slate-800 opacity-50 cursor-not-allowed' : isSelected ? 'bg-[#38BDF8]/15 border-[#38BDF8] ring-2 ring-[#38BDF8]/40' : 'bg-[#172033] border-slate-700 hover:border-[#D6B36A]'}`
    }, /*#__PURE__*/React.createElement("div", {
      className: "flex items-center justify-between mb-1"
    }, /*#__PURE__*/React.createElement("span", {
      className: "text-[10px] px-1.5 py-0.5 rounded font-bold",
      style: {
        backgroundColor: `${typeInfo.color}20`,
        color: typeInfo.color
      }
    }, typeInfo.label), /*#__PURE__*/React.createElement("span", {
      className: "text-[10px] font-mono text-[#94A3B8]"
    }, clue.id)), /*#__PURE__*/React.createElement("div", {
      className: "font-bold text-xs mb-1"
    }, unlocked ? clue.title : '잠긴 단서'), /*#__PURE__*/React.createElement("p", {
      className: "text-[11px] text-[#94A3B8] leading-snug"
    }, unlocked ? clue.description : '현장 조사나 질문으로 해금하세요.'));
  })), /*#__PURE__*/React.createElement("div", {
    className: "p-3 rounded-xl bg-[#0B1020]/70 border border-slate-800 space-y-1.5"
  }, /*#__PURE__*/React.createElement("div", {
    className: "text-xs font-bold text-[#94A3B8] flex items-center gap-1.5"
  }, /*#__PURE__*/React.createElement(Link2, {
    className: "w-3.5 h-3.5 text-[#D6B36A]"
  }), " \uC5F0\uACB0\uB41C \uCD94\uB9AC \uACE0\uB9AC (", evidenceLinks.length, ")"), evidenceLinks.length === 0 ? /*#__PURE__*/React.createElement("p", {
    className: "text-[11px] text-slate-500"
  }, "\uC544\uC9C1 \uC5F0\uACB0\uB41C \uB2E8\uC11C\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.") : evidenceLinks.map((l, i) => {
    const c1 = activeCase.clues.find(c => c.id === l.from);
    const c2 = activeCase.clues.find(c => c.id === l.to);
    return /*#__PURE__*/React.createElement("div", {
      key: i,
      className: "text-xs text-[#D6B36A] flex items-center gap-2"
    }, /*#__PURE__*/React.createElement("span", null, "\u2022 ", c1?.title), /*#__PURE__*/React.createElement(ArrowRight, {
      className: "w-3 h-3"
    }), /*#__PURE__*/React.createElement("span", null, c2?.title));
  })))))), showAnswerModal && activeCase && /*#__PURE__*/React.createElement("div", {
    className: "fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
  }, /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl max-w-xl w-full p-6 space-y-4 animate-fade-up"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "font-serif-kr text-xl font-bold text-[#D6B36A]"
  }, selectedMode === 'multi' && roomData?.hostUid !== user?.uid ? '공동 정답 제안' : '최종 진실 제출'), /*#__PURE__*/React.createElement("button", {
    onClick: () => setShowAnswerModal(false),
    className: "text-[#94A3B8] hover:text-white"
  }, /*#__PURE__*/React.createElement(X, {
    className: "w-5 h-5"
  }))), /*#__PURE__*/React.createElement("p", {
    className: "text-xs text-[#94A3B8]"
  }, "\uC0AC\uAC74 ", /*#__PURE__*/React.createElement("strong", null, "\"", activeCase.title, "\""), "\uC758 \uC228\uACA8\uC9C4 \uC9C4\uC2E4\uACFC \uD575\uC2EC \uC6D0\uC778\uC744 \uC790\uC720\uB85C\uC6B4 \uBB38\uC7A5\uC73C\uB85C \uC124\uBA85\uD574 \uC8FC\uC138\uC694. AI\uAC00 \uC758\uBBF8\uB97C \uBD84\uC11D\uD574 \uD310\uC815\uD569\uB2C8\uB2E4."), /*#__PURE__*/React.createElement("textarea", {
    rows: 5,
    value: answerInput,
    onChange: e => setAnswerInput(e.target.value),
    placeholder: "\uC0AC\uAC74\uC758 \uC9C4\uC2E4\uC744 \uAD6C\uCCB4\uC801\uC73C\uB85C \uC791\uC131\uD558\uC138\uC694...",
    className: "w-full p-3.5 rounded-xl bg-[#0B1020] border border-slate-700 focus:border-[#D6B36A] focus:outline-none text-sm text-[#F1F5F9]"
  }), evalFeedback && /*#__PURE__*/React.createElement("div", {
    className: `p-3.5 rounded-xl border text-xs space-y-1 ${evalFeedback.verdict === '부분 정답' ? 'bg-[#D6B36A]/15 border-[#D6B36A]/40 text-[#D6B36A]' : 'bg-[#F87171]/15 border-[#F87171]/40 text-[#F87171]'}`
  }, /*#__PURE__*/React.createElement("div", {
    className: "font-bold text-sm"
  }, "\uD310\uC815 \uACB0\uACFC: ", evalFeedback.verdict, " (\uC9C4\uC2E4 \uADFC\uC811\uB3C4 ", evalFeedback.completionRatio || 0, "%)"), /*#__PURE__*/React.createElement("p", {
    className: "text-[#F1F5F9] leading-relaxed"
  }, evalFeedback.feedback)), /*#__PURE__*/React.createElement("div", {
    className: "flex justify-end gap-2 pt-2"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => setShowAnswerModal(false),
    className: "px-4 py-2.5 rounded-xl bg-slate-800 text-xs font-bold text-[#94A3B8] hover:text-white"
  }, "\uB354 \uC870\uC0AC\uD558\uAE30"), /*#__PURE__*/React.createElement("button", {
    onClick: () => handleSubmitAnswer(),
    disabled: isEvaluating || !answerInput.trim(),
    className: "px-6 py-2.5 rounded-xl bg-[#D6B36A] text-[#0B1020] text-xs font-black hover:brightness-110 disabled:opacity-50 flex items-center gap-2"
  }, isEvaluating ? /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(RefreshCw, {
    className: "w-4 h-4 animate-spin"
  }), " AI \uD310\uC815 \uC911...") : '제출하기')))), solvedResult && activeCase && /*#__PURE__*/React.createElement("div", {
    className: "fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
  }, /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto p-6 sm:p-8 space-y-6 border-[#D6B36A]/60 animate-fade-up"
  }, /*#__PURE__*/React.createElement("div", {
    className: "text-center space-y-2 border-b border-slate-800 pb-5"
  }, /*#__PURE__*/React.createElement("div", {
    className: "inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#4ADE80]/15 text-[#4ADE80] text-xs font-bold"
  }, /*#__PURE__*/React.createElement(CheckCircle2, {
    className: "w-4 h-4"
  }), " CASE CLOSED \xB7 \uC0AC\uAC74 \uD574\uACB0"), /*#__PURE__*/React.createElement("h2", {
    className: "font-serif-kr text-2xl sm:text-3xl font-black text-[#F1F5F9]"
  }, activeCase.title), /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-center gap-4 pt-2"
  }, /*#__PURE__*/React.createElement("div", {
    className: "px-5 py-2 rounded-2xl bg-[#D6B36A]/20 border border-[#D6B36A]/50"
  }, /*#__PURE__*/React.createElement("div", {
    className: "text-[11px] text-[#D6B36A]"
  }, "\uD3C9\uAC00 \uB4F1\uAE09"), /*#__PURE__*/React.createElement("div", {
    className: "text-3xl font-black text-[#D6B36A]"
  }, solvedResult.rank), /*#__PURE__*/React.createElement("div", {
    className: "text-[11px] text-[#F1F5F9]"
  }, solvedResult.rankLabel)), /*#__PURE__*/React.createElement("div", {
    className: "px-5 py-2 rounded-2xl bg-[#38BDF8]/15 border border-[#38BDF8]/40"
  }, /*#__PURE__*/React.createElement("div", {
    className: "text-[11px] text-[#38BDF8]"
  }, "\uCD5C\uC885 \uC810\uC218"), /*#__PURE__*/React.createElement("div", {
    className: "text-3xl font-mono font-black text-[#38BDF8]"
  }, solvedResult.score), /*#__PURE__*/React.createElement("div", {
    className: "text-[11px] text-[#94A3B8]"
  }, "\uC2DC\uAC04 ", formatTime(solvedResult.elapsedSec), " \xB7 \uC9C8\uBB38 ", solvedResult.questionCount, "\uD68C")))), /*#__PURE__*/React.createElement("div", {
    className: "p-4 rounded-xl bg-[#0B1020]/80 border border-[#D6B36A]/30 space-y-2"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "text-xs font-bold text-[#D6B36A] uppercase tracking-wider"
  }, "\uC0AC\uAC74\uC758 \uC804\uB9D0 (AI \uD574\uC124)"), /*#__PURE__*/React.createElement("p", {
    className: "text-sm text-[#F1F5F9] leading-relaxed"
  }, solvedResult.narrative), /*#__PURE__*/React.createElement("div", {
    className: "pt-2 border-t border-slate-800 text-xs text-[#94A3B8]"
  }, /*#__PURE__*/React.createElement("strong", {
    className: "text-[#4ADE80]"
  }, "\uACF5\uC2DD \uC9C4\uC2E4:"), " ", activeCase.privateSolution)), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h3", {
    className: "text-xs font-bold text-[#38BDF8] uppercase tracking-wider mb-2"
  }, "\uC2E4\uC81C \uC0AC\uAC74 \uC9C4\uD589 \uC21C\uC11C"), /*#__PURE__*/React.createElement("ol", {
    className: "space-y-1.5 text-xs text-[#F1F5F9]"
  }, (activeCase.timeline || []).map((step, i) => /*#__PURE__*/React.createElement("li", {
    key: i,
    className: "flex items-start gap-2 bg-[#111827]/70 p-2.5 rounded-lg border border-slate-800"
  }, /*#__PURE__*/React.createElement("span", {
    className: "font-mono font-bold text-[#D6B36A]"
  }, i + 1, "."), /*#__PURE__*/React.createElement("span", null, step))))), /*#__PURE__*/React.createElement("div", {
    className: "flex flex-wrap justify-end gap-3 pt-2"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => {
      setSolvedResult(null);
      setView('codex');
    },
    className: "px-5 py-2.5 rounded-xl bg-[#172033] border border-slate-700 text-sm font-bold hover:border-[#38BDF8]"
  }, "\uC0AC\uAC74 \uB3C4\uAC10 \uBCF4\uAE30"), /*#__PURE__*/React.createElement("button", {
    onClick: () => {
      setSolvedResult(null);
      setView('category');
    },
    className: "px-6 py-2.5 rounded-xl bg-[#38BDF8] text-[#0B1020] text-sm font-black hover:brightness-110"
  }, "\uC0C8\uB85C\uC6B4 \uC0AC\uAC74 \uB3C4\uC804")))), selectedCodexCase && /*#__PURE__*/React.createElement("div", {
    className: "fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
  }, /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl max-w-xl w-full p-6 space-y-4"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "font-serif-kr text-xl font-bold text-[#D6B36A]"
  }, selectedCodexCase.title), /*#__PURE__*/React.createElement("button", {
    onClick: () => setSelectedCodexCase(null),
    className: "text-[#94A3B8] hover:text-white"
  }, /*#__PURE__*/React.createElement(X, {
    className: "w-5 h-5"
  }))), /*#__PURE__*/React.createElement("p", {
    className: "text-xs text-[#94A3B8] leading-relaxed"
  }, selectedCodexCase.publicStory), /*#__PURE__*/React.createElement("div", {
    className: "p-3.5 rounded-xl bg-[#4ADE80]/10 border border-[#4ADE80]/30 text-xs text-[#F1F5F9]"
  }, /*#__PURE__*/React.createElement("strong", {
    className: "text-[#4ADE80] block mb-1"
  }, "\uBC1D\uD600\uC9C4 \uC9C4\uC2E4:"), selectedCodexCase.privateSolution), /*#__PURE__*/React.createElement("div", {
    className: "flex justify-end"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => setSelectedCodexCase(null),
    className: "px-4 py-2 rounded-xl bg-slate-800 text-xs font-bold"
  }, "\uB2EB\uAE30")))), inviteModal && /*#__PURE__*/React.createElement("div", {
    className: "fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
  }, /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl max-w-md w-full p-6 space-y-4 animate-fade-up"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex items-center justify-between"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "font-serif-kr text-xl font-bold text-[#38BDF8]"
  }, "\uCD08\uB300 \uBC1B\uC558\uC2B5\uB2C8\uB2E4"), /*#__PURE__*/React.createElement("button", {
    onClick: () => setInviteModal(null),
    className: "text-[#94A3B8] hover:text-white",
    "aria-label": "\uB2EB\uAE30"
  }, /*#__PURE__*/React.createElement(X, {
    className: "w-5 h-5"
  }))), /*#__PURE__*/React.createElement("p", {
    className: "text-xs text-[#94A3B8] leading-relaxed"
  }, "\uBC29 \uCF54\uB4DC ", /*#__PURE__*/React.createElement("strong", {
    className: "text-[#D6B36A] font-mono text-sm"
  }, inviteModal.code), " \uB85C \uCD08\uB300\uB418\uC5C8\uC2B5\uB2C8\uB2E4. \uC0AC\uC6A9\uD560 \uB2C9\uB124\uC784\uB9CC \uC815\uD558\uBA74 \uBC14\uB85C \uB300\uAE30\uC2E4\uB85C \uB4E4\uC5B4\uAC11\uB2C8\uB2E4. (\uAC00\uC785\xB7\uBE44\uBC00\uBC88\uD638 \uC5C6\uC74C)"), /*#__PURE__*/React.createElement("input", {
    type: "text",
    value: inviteNameInput,
    onChange: e => setInviteNameInput(e.target.value),
    onKeyDown: e => {
      if (e.key === 'Enter') handleAcceptInvite();
    },
    maxLength: 16,
    placeholder: "\uC608: \uCD94\uB9AC\uCC9C\uC7AC",
    className: "w-full px-3.5 py-3 rounded-xl bg-[#0B1020] border border-slate-700 text-sm text-[#F1F5F9] focus:border-[#38BDF8] focus:outline-none"
  }), /*#__PURE__*/React.createElement("div", {
    className: "flex justify-end gap-2"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => setInviteModal(null),
    className: "px-4 py-2.5 rounded-xl bg-slate-800 text-xs font-bold text-[#94A3B8] hover:text-white"
  }, "\uB098\uC911\uC5D0"), /*#__PURE__*/React.createElement("button", {
    onClick: handleAcceptInvite,
    disabled: joining || !bootReady,
    className: "px-6 py-2.5 rounded-xl bg-[#38BDF8] text-[#0B1020] text-xs font-black hover:brightness-110 disabled:opacity-50 flex items-center gap-2"
  }, joining ? /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(RefreshCw, {
    className: "w-4 h-4 animate-spin"
  }), " \uC785\uC7A5 \uC911...") : '입장하기')))), confirmModal && /*#__PURE__*/React.createElement("div", {
    className: "fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
  }, /*#__PURE__*/React.createElement("div", {
    className: "dossier-card rounded-2xl max-w-sm w-full p-5 space-y-4"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "font-bold text-base text-[#D6B36A]"
  }, confirmModal.title), /*#__PURE__*/React.createElement("p", {
    className: "text-xs text-[#94A3B8] leading-relaxed"
  }, confirmModal.message), /*#__PURE__*/React.createElement("div", {
    className: "flex justify-end gap-2"
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => setConfirmModal(null),
    className: "px-4 py-2 rounded-lg bg-slate-800 text-xs text-[#94A3B8]"
  }, "\uCDE8\uC18C"), /*#__PURE__*/React.createElement("button", {
    onClick: confirmModal.onConfirm,
    className: "px-4 py-2 rounded-lg bg-[#D6B36A] text-[#0B1020] text-xs font-bold"
  }, confirmModal.confirmText || '확인')))), toast && /*#__PURE__*/React.createElement("div", {
    className: `fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-2xl border text-xs font-bold flex items-center gap-2 animate-fade-up ${toast.type === 'success' ? 'bg-[#172033] border-[#4ADE80]/60 text-[#4ADE80]' : toast.type === 'error' ? 'bg-[#172033] border-[#F87171]/60 text-[#F87171]' : 'bg-[#172033] border-[#38BDF8]/60 text-[#38BDF8]'}`
  }, /*#__PURE__*/React.createElement("span", null, toast.msg)));
}