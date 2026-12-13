# MailPulse Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Identity Isolation**: Every user profile (`/users/{userId}`), preference (`/users/{userId}/preferences/{prefId}`), notification configuration (`/users/{userId}/notificationSettings/{settingId}`), and connected account (`/users/{userId}/connectedAccounts/{accountId}`) belongs strictly to `{userId}`. Only the authenticated, email-verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`) may read, create, update, or delete their own documents.
2. **No Shadow Fields**: Every document write must satisfy exact `keys().hasAll(...)` and `keys().hasOnly(...)` allowlists matching `firebase-blueprint.json`.
3. **Immutable Ownership & Creation Timestamps**: `uid`, `userId`, and `createdAt` cannot be modified after creation. `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
4. **Bounded Strings & IDs**: All document path IDs (`userId`, `prefId`, `settingId`, `accountId`) must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters. All strings enforce strict `minLength` and `maxLength` bounds.
5. **Valid Enumerations**: `plan` is restricted to `['starter', 'pro', 'team']`. `provider` is restricted to `['gmail', 'outlook', 'yahoo']`.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Expected Result |
|---|---------------|-------------|-----------------|
| 1 | Unauthenticated profile read | `/users/user_1` | PERMISSION_DENIED |
| 2 | Cross-user profile read (PII leak) | `/users/victim_uid` as `attacker_uid` | PERMISSION_DENIED |
| 3 | Unverified email write | `/users/user_1` with `email_verified: false` | PERMISSION_DENIED |
| 4 | Self-assigned privilege / shadow field (`isAdmin: true`) | `/users/user_1` | PERMISSION_DENIED |
| 5 | Identity spoofing (`uid != request.auth.uid`) | `/users/user_1` | PERMISSION_DENIED |
| 6 | Immutable `createdAt` tampering on update | `/users/user_1` | PERMISSION_DENIED |
| 7 | Client-forged `updatedAt` (not `request.time`) | `/users/user_1/preferences/default` | PERMISSION_DENIED |
| 8 | Oversized string resource poisoning (>254 char email) | `/users/user_1/connectedAccounts/acc_1` | PERMISSION_DENIED |
| 9 | Invalid path ID injection (`../../admin`) | `/users/user_1/connectedAccounts/bad.id` | PERMISSION_DENIED |
| 10 | Invalid provider enum (`'imap_hack'`) | `/users/user_1/connectedAccounts/acc_1` | PERMISSION_DENIED |
| 11 | Out-of-bounds retention days (`999999`) | `/users/user_1/preferences/default` | PERMISSION_DENIED |
| 12 | Cross-user list scraping on connectedAccounts | `/users/victim_uid/connectedAccounts` | PERMISSION_DENIED |
