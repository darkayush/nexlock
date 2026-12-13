// What the extension keeps, and where.
//
// chrome.storage.local (on disk, survives restarts). Nothing here decrypts anything:
//   server        address of your NexLock site
//   account       email, user id, salt and the *encrypted* vault key (protectedSVK)
//   refreshToken  this extension's own login session (revocable in Settings -> sessions)
//   seqFloors     highest vault commitment seen, to catch a server rolling the vault back
//
// chrome.storage.session (memory only, wiped when the browser closes or the vault locks,
// and not readable by content scripts):
//   svk / ik      the unlocked vault key and integrity key
//   accessToken   short-lived (15 min) API token

export interface Account {
  userId: string;
  email: string;
  salt: string;
  protectedSVK: string;
}

export interface LocalState {
  server?: string;
  account?: Account;
  refreshToken?: string;
  seqFloors?: Record<string, number>;
  autoLockMinutes?: number;
}

export interface SessionState {
  svk?: string; // base64 raw AES key
  ik?: string; // base64 raw HMAC key
  accessToken?: string;
}

export const DEFAULT_AUTO_LOCK_MINUTES = 15;

export const local = {
  get: () => chrome.storage.local.get(null) as Promise<LocalState>,
  set: (values: Partial<LocalState>) => chrome.storage.local.set(values),
  remove: (keys: (keyof LocalState)[]) => chrome.storage.local.remove(keys),
};

export const session = {
  get: () => chrome.storage.session.get(null) as Promise<SessionState>,
  set: (values: Partial<SessionState>) => chrome.storage.session.set(values),
  clear: () => chrome.storage.session.clear(),
};

export async function getSeqFloor(userId: string): Promise<number> {
  const { seqFloors } = await local.get();
  return seqFloors?.[userId] ?? 0;
}

export async function raiseSeqFloor(userId: string, seq: number): Promise<void> {
  const { seqFloors = {} } = await local.get();
  if (seq > (seqFloors[userId] ?? 0)) await local.set({ seqFloors: { ...seqFloors, [userId]: seq } });
}
