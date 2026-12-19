export const USER_GEMINI_KEY_STORAGE = 'brick_kitchen_user_gemini_key_v1';

export interface StoredUserApiKey {
  key: string;
  rememberInBrowser: boolean;
}

export function loadUserGeminiApiKey(): StoredUserApiKey {
  if (typeof window === 'undefined') {
    return { key: '', rememberInBrowser: false };
  }
  try {
    const sessionVal = window.sessionStorage.getItem(USER_GEMINI_KEY_STORAGE)?.trim() ?? '';
    if (sessionVal) {
      return { key: sessionVal, rememberInBrowser: false };
    }
    const localVal = window.localStorage.getItem(USER_GEMINI_KEY_STORAGE)?.trim() ?? '';
    if (localVal) {
      return { key: localVal, rememberInBrowser: true };
    }
  } catch {
    // ignore storage restrictions
  }
  return { key: '', rememberInBrowser: false };
}

export function saveUserGeminiApiKey(rawKey: string, rememberInBrowser: boolean): string {
  const cleaned = rawKey.trim().replace(/^["']|["']$/g, '').trim();
  if (typeof window === 'undefined') return cleaned;
  try {
    if (!cleaned) {
      window.sessionStorage.removeItem(USER_GEMINI_KEY_STORAGE);
      window.localStorage.removeItem(USER_GEMINI_KEY_STORAGE);
      return '';
    }
    if (rememberInBrowser) {
      window.localStorage.setItem(USER_GEMINI_KEY_STORAGE, cleaned);
      window.sessionStorage.removeItem(USER_GEMINI_KEY_STORAGE);
    } else {
      window.sessionStorage.setItem(USER_GEMINI_KEY_STORAGE, cleaned);
      window.localStorage.removeItem(USER_GEMINI_KEY_STORAGE);
    }
  } catch {
    // ignore quota / privacy errors
  }
  return cleaned;
}

export function clearUserGeminiApiKey(): void {
  saveUserGeminiApiKey('', false);
}

export function buildAiRequestHeaders(userApiKey?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const cleaned = (userApiKey ?? '').trim();
  if (cleaned) {
    headers['X-Gemini-Api-Key'] = cleaned;
  }
  return headers;
}
