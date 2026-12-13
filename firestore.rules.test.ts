/**
 * MailPulse Firestore Rules Verification Suite (Phase 0/5 Security TDD)
 * Validates the "Dirty Dozen" adversarial payloads against MailPulse invariants.
 * Run against Firebase Emulator Suite: `npx tsx firestore.rules.test.ts`
 */

export interface AdversarialCase {
  id: number;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update';
  authUid: string | null;
  emailVerified: boolean;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: AdversarialCase[] = [
  {
    id: 1,
    name: 'Unauthenticated profile read',
    path: '/users/user_1',
    operation: 'get',
    authUid: null,
    emailVerified: false,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-user PII profile read',
    path: '/users/victim_uid',
    operation: 'get',
    authUid: 'attacker_uid',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified email write rejected',
    path: '/users/user_1',
    operation: 'create',
    authUid: 'user_1',
    emailVerified: false,
    payload: { uid: 'user_1', email: 'a@b.com', displayName: 'Test', plan: 'starter', privacyConsentAccepted: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow field escalation (isAdmin: true)',
    path: '/users/user_1',
    operation: 'create',
    authUid: 'user_1',
    emailVerified: true,
    payload: { uid: 'user_1', email: 'a@b.com', displayName: 'Test', plan: 'starter', privacyConsentAccepted: true, isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity spoofing (uid mismatch)',
    path: '/users/user_1',
    operation: 'create',
    authUid: 'user_1',
    emailVerified: true,
    payload: { uid: 'other_uid', email: 'a@b.com', displayName: 'Test', plan: 'starter', privacyConsentAccepted: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Immutable createdAt tampering on update',
    path: '/users/user_1',
    operation: 'update',
    authUid: 'user_1',
    emailVerified: true,
    payload: { createdAt: '1999-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Client-forged updatedAt timestamp',
    path: '/users/user_1/preferences/default',
    operation: 'update',
    authUid: 'user_1',
    emailVerified: true,
    payload: { globalTrackingEnabled: false, updatedAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Oversized email string poisoning (>254 chars)',
    path: '/users/user_1/connectedAccounts/acc_1',
    operation: 'create',
    authUid: 'user_1',
    emailVerified: true,
    payload: { userId: 'user_1', provider: 'gmail', accountEmail: `${'a'.repeat(250)}@b.com`, label: 'Work', enabled: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Invalid path ID characters',
    path: '/users/user_1/connectedAccounts/bad.id$1',
    operation: 'create',
    authUid: 'user_1',
    emailVerified: true,
    payload: { userId: 'user_1', provider: 'gmail', accountEmail: 'work@example.com', label: 'Work', enabled: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Invalid provider enum injection',
    path: '/users/user_1/connectedAccounts/acc_1',
    operation: 'create',
    authUid: 'user_1',
    emailVerified: true,
    payload: { userId: 'user_1', provider: 'custom_smtp', accountEmail: 'work@example.com', label: 'Work', enabled: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Out-of-bounds retentionDays (>365)',
    path: '/users/user_1/preferences/default',
    operation: 'update',
    authUid: 'user_1',
    emailVerified: true,
    payload: { retentionDays: 99999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Cross-user connectedAccounts list scraping',
    path: '/users/victim_uid/connectedAccounts',
    operation: 'list',
    authUid: 'attacker_uid',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
];
