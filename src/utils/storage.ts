const KEYS = {
  nickname: 'kadr_nickname',
  likes: 'kadr_liked_ids',
  saved: 'kadr_saved_ids',
  deleteTokens: 'kadr_delete_tokens',
} as const;

function readStringArray(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

function readTokenMap(key: string): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const safeMap: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (
        k !== '__proto__' &&
        k !== 'constructor' &&
        k !== 'prototype' &&
        typeof v === 'string' &&
        /^[a-f0-9]{48}$/i.test(v)
      ) {
        safeMap[k] = v;
      }
    }
    return safeMap;
  } catch {
    return {};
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
  return new Set(readStringArray(KEYS.likes));
}

export function saveLikedVideoIds(ids: Set<string>): void {
  writeJson(KEYS.likes, Array.from(ids));
}

export function getSavedVideoIds(): Set<string> {
  return new Set(readStringArray(KEYS.saved));
}

export function saveSavedVideoIds(ids: Set<string>): void {
  writeJson(KEYS.saved, Array.from(ids));
}

export function getDeleteTokens(): Record<string, string> {
  return readTokenMap(KEYS.deleteTokens);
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
