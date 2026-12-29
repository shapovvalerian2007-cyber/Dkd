const KEYS = {
  nickname: 'kadr_nickname',
  likes: 'kadr_liked_ids',
  saved: 'kadr_saved_ids',
  deleteTokens: 'kadr_delete_tokens',
} as const;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function getSavedNickname(): string {
  try {
    return window.localStorage.getItem(KEYS.nickname) ?? '';
  } catch {
    return '';
  }
}

export function setSavedNickname(nickname: string): void {
  try {
    const cleaned = nickname.trim().replace(/^@+/, '');
    if (cleaned) {
      window.localStorage.setItem(KEYS.nickname, cleaned);
    }
  } catch {
    // Ignore
  }
}

export function getLikedVideoIds(): Set<string> {
  return new Set(readJson<string[]>(KEYS.likes, []));
}

export function saveLikedVideoIds(ids: Set<string>): void {
  writeJson(KEYS.likes, Array.from(ids));
}

export function getSavedVideoIds(): Set<string> {
  return new Set(readJson<string[]>(KEYS.saved, []));
}

export function saveSavedVideoIds(ids: Set<string>): void {
  writeJson(KEYS.saved, Array.from(ids));
}

export function getDeleteTokens(): Record<string, string> {
  return readJson<Record<string, string>>(KEYS.deleteTokens, {});
}

export function storeDeleteToken(videoId: string, token: string): void {
  const current = getDeleteTokens();
  current[videoId] = token;
  writeJson(KEYS.deleteTokens, current);
}

export function removeDeleteToken(videoId: string): void {
  const current = getDeleteTokens();
  delete current[videoId];
  writeJson(KEYS.deleteTokens, current);
}
