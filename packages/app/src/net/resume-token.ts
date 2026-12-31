// Resume-token storage: sessionStorage, not localStorage, so a token never
// outlives the browser tab -- a stale token surviving into a brand new tab
// would be a seat nobody is coming back for. One slot is enough (a tab
// plays at most one match at a time).
const RESUME_TOKEN_KEY = 'bash-fighter:resumeToken';
const RESUME_JOIN_CODE_KEY = 'bash-fighter:resumeJoinCode';

export function loadResumeToken(): string | null {
  try {
    return sessionStorage.getItem(RESUME_TOKEN_KEY);
  } catch {
    return null; // sessionStorage unavailable (privacy mode, SSR, etc.)
  }
}

export function loadResumeJoinCode(): string | null {
  try {
    return sessionStorage.getItem(RESUME_JOIN_CODE_KEY);
  } catch {
    return null;
  }
}

export function saveResumeToken(token: string | null, joinCode?: string | null): void {
  try {
    if (token) {
      sessionStorage.setItem(RESUME_TOKEN_KEY, token);
      if (joinCode) sessionStorage.setItem(RESUME_JOIN_CODE_KEY, joinCode);
      else sessionStorage.removeItem(RESUME_JOIN_CODE_KEY);
    } else {
      sessionStorage.removeItem(RESUME_TOKEN_KEY);
      sessionStorage.removeItem(RESUME_JOIN_CODE_KEY);
    }
  } catch {
    // best-effort only
  }
}

/**
 *  Throw away any stored resume token.
 *
 *  Used by the shareable-lobby-link entry paths: a player who played a
 *  few minutes ago still holds a resume token, and the server honours a
 *  resume over anything else in the hello, so clicking a friend's
 *  ?join=CODE link silently dropped them back into their OWN old match
 *  instead of the friend's lobby (observed on production 2026-09-22,
 *  `resume_succeeded` where a `[codedLobby] joined` was expected).
 *  Following an invite link is an explicit request to go somewhere new,
 *  so the link wins over the old seat.
 */
export function clearStoredResumeToken(): void {
  saveResumeToken(null);
}
