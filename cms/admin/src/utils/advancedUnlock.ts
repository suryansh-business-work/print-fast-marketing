/** The advanced-password unlock token, shared by Settings → Advanced and the Terminal (same sessionStorage entry). */
export const UNLOCK_KEY = 'pf-advanced-unlock';
export const UNLOCK_HEADER = 'X-PF-Advanced';

export interface Unlock {
  token: string;
  expiresAt: string;
}

export function readUnlock(): Unlock | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(UNLOCK_KEY) || 'null') as Unlock | null;
    return v && new Date(v.expiresAt).getTime() > Date.now() ? v : null;
  } catch {
    return null;
  }
}
export const storeUnlock = (u: Unlock) => sessionStorage.setItem(UNLOCK_KEY, JSON.stringify(u));
export const clearUnlock = () => sessionStorage.removeItem(UNLOCK_KEY);
