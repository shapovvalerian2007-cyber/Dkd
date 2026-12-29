export function formatCompactCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10000) return `${(n / 1000).toFixed(1).replace('.0', '')}K`;
  if (n < 1_000_000) return `${Math.round(n / 1000)}K`;
  return `${(n / 1_000_000).toFixed(1).replace('.0', '')}M`;
}

export function formatRelativeTime(isoDate: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(isoDate)) / 1000));
  if (diffSec < 60) return 'только что';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} мин назад`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} дн назад`;
  const months = Math.floor(days / 30);
  return `${months} мес назад`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

const AVATAR_SWATCHES = [
  { bg: '#2C1F24', text: '#F9B4C0' },
  { bg: '#1D272E', text: '#9FD3F2' },
  { bg: '#26231B', text: '#E8D19A' },
  { bg: '#1C2822', text: '#9AD9B8' },
  { bg: '#27202B', text: '#D5B4EC' },
  { bg: '#2A211C', text: '#F0BEA0' },
];

export function getNicknameColor(nickname: string): { bg: string; text: string } {
  let hash = 0;
  for (let i = 0; i < nickname.length; i += 1) {
    hash = (hash * 31 + nickname.charCodeAt(i)) >>> 0;
  }
  return AVATAR_SWATCHES[hash % AVATAR_SWATCHES.length];
}

export function getNicknameInitials(nickname: string): string {
  const clean = nickname.replace(/^@+/, '').trim();
  if (!clean) return 'К';
  const parts = clean.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

const RANDOM_ADJECTIVES = [
  'nochnoy',
  'tikhiy',
  'yarkiy',
  'volny',
  'svetly',
  'bystry',
  'teply',
  'severny',
  'urban',
  'retro',
];

const RANDOM_NOUNS = [
  'kadr',
  'luch',
  'ritm',
  'veter',
  'moment',
  'puls',
  'horizont',
  'fokus',
  'efir',
  'shum',
];

export function generateRandomNickname(): string {
  const adj = RANDOM_ADJECTIVES[Math.floor(Math.random() * RANDOM_ADJECTIVES.length)];
  const noun = RANDOM_NOUNS[Math.floor(Math.random() * RANDOM_NOUNS.length)];
  const num = Math.floor(10 + Math.random() * 89);
  return `${adj}_${noun}${num}`;
}

export function isValidNicknameInput(raw: string): boolean {
  const cleaned = raw.trim().replace(/^@+/, '').replace(/\s+/g, '_');
  return /^[\p{L}\p{N}_.-]{2,28}$/u.test(cleaned);
}

export function isSafeMediaUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  return (
    url.startsWith('/api/media/uploads/') ||
    url.startsWith('/src/assets/') ||
    url.startsWith('blob:')
  );
}
