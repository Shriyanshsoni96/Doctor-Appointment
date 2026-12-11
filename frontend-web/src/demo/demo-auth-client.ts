import type { Account } from '@careloop/shared';
import type { AuthClient, Session } from '@/lib/auth/auth-client';
import { DEMO_CODE, DEMO_PASSWORD } from './accounts';
import { loadDb, saveDb, type DemoDb } from './db';
import { demoToken } from './server';

/**
 * Demo sign-in. The session is per tab (sessionStorage), so a patient and a doctor can be
 * signed in side by side and see each other's changes.
 */
const SESSION_KEY = 'careloop.demo.session';

/** Same error names as Cognito, so the forms show their usual messages. */
function failure(name: string): Error {
  const error = new Error(name);
  error.name = name;
  return error;
}

async function hash(userId: string, password: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${userId}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const byEmail = (db: DemoDb, email: string) => db.accounts.find((a) => a.email === email);

function currentAccount(): Account | undefined {
  const id = sessionStorage.getItem(SESSION_KEY);
  return id ? loadDb().accounts.find((a) => a.id === id && a.status === 'ACTIVE') : undefined;
}

function startSession(account: Account | undefined): void {
  if (account?.status !== 'ACTIVE') throw failure('NotAuthorizedException');
  sessionStorage.setItem(SESSION_KEY, account.id);
}

function checkCode(code: string): void {
  if (code !== DEMO_CODE) throw failure('CodeMismatchException');
}

async function readSession(): Promise<Session | null> {
  const account = currentAccount();
  return account ? { userId: account.id, email: account.email, role: account.role } : null;
}

let pendingSignIn: string | null = null;
let pendingSignUp: { account: Account; passwordHash: string } | null = null;

export const demoAuthClient: AuthClient = {
  async signInWithPassword(email, password) {
    const db = loadDb();
    const account = byEmail(db, email);
    if (!account) throw failure('NotAuthorizedException');
    const changed = db.passwordHashes[account.id];
    const correct = changed
      ? changed === (await hash(account.id, password))
      : password === DEMO_PASSWORD;
    if (!correct) throw failure('NotAuthorizedException');
    startSession(account);
    return 'DONE';
  },

  async signInWithEmailCode(email) {
    pendingSignIn = email;
    return 'CONFIRM_EMAIL_CODE';
  },

  async confirmSignIn(code) {
    checkCode(code);
    startSession(byEmail(loadDb(), pendingSignIn ?? ''));
    return 'DONE';
  },

  async signUp({ email, password, name, phone }) {
    if (byEmail(loadDb(), email)) throw failure('UsernameExistsException');
    const at = new Date().toISOString();
    const id = crypto.randomUUID();
    pendingSignUp = {
      account: {
        id,
        role: 'PATIENT',
        status: 'ACTIVE',
        email,
        name,
        ...(phone ? { phone } : {}),
        unreadNotifications: 0,
        version: 1,
        createdAt: at,
        updatedAt: at,
      },
      passwordHash: await hash(id, password),
    };
    return 'CONFIRM_SIGN_UP';
  },

  async confirmSignUp(email, code) {
    checkCode(code);
    if (pendingSignUp?.account.email !== email) throw failure('ExpiredCodeException');
    const db = loadDb();
    db.accounts.push(pendingSignUp.account);
    db.passwordHashes[pendingSignUp.account.id] = pendingSignUp.passwordHash;
    saveDb(db);
    pendingSignUp = null;
  },

  async resendSignUpCode() {},
  async requestPasswordReset() {},

  async confirmPasswordReset(email, code, newPassword) {
    checkCode(code);
    const db = loadDb();
    const account = byEmail(db, email);
    if (!account) throw failure('CodeMismatchException');
    db.passwordHashes[account.id] = await hash(account.id, newPassword);
    saveDb(db);
  },

  getSession: readSession,
  refreshSession: readSession,

  async getIdToken() {
    const account = currentAccount();
    return account ? demoToken(account.id) : null;
  },

  async signOut() {
    sessionStorage.removeItem(SESSION_KEY);
  },
};
