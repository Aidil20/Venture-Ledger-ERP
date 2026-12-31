# VentureLedger ERP — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Multi-Tenant Isolation**: Every document lives under `/users/{uid}/...` and carries `ownerUid` matching `request.auth.uid`. Cross-user reads, lists, or writes are denied.
2. **Verified Cryptographic UID Identity**: Every authenticated read requires `request.auth != null && request.auth.uid == uid`, and every client write requires `request.auth.token.email_verified == true` (`isVerifiedOwner`). Rules never authorize based on `request.auth.token.email`, preventing email spoofing.
3. **Parent Integrity (Master Gate)**: Subcollection records under `/companies/{companyId}` require the parent company document to exist and belong to `request.auth.uid` (consolidated via single `companyOwnedAndActive` `getAfter()` lookup), and `data.companyId == companyId`.
4. **Immutable Audit Fields**: `ownerUid`, `companyId`, and `createdAt` cannot be modified after creation. `allow get` checks `(resource == null || existing().ownerUid == request.auth.uid)` and `allow delete` on `owners` checks `existing().ownerUid == request.auth.uid`.
5. **Temporal Integrity**: `createdAt` must equal `request.time` on creation; `updatedAt` (where applicable) must equal `request.time` on create and update.
6. **Bounded Payloads**: Every string enforces `.size()` limits matching `firebase-blueprint.json`; `journal.lines` (`2..50` items, validated via `isValidJournalLine`) and `closing.allocations` (`1..20` items, validated via `isValidClosingAllocation`) are strictly typed.
7. **Immutable Accounting Ledger**: `journals`, `stockMovements`, and `closings` cannot be overwritten or deleted from client SDKs (append-only ledger integrity, except explicit `dividendPayoutStatus`/`taxPaymentStatus` settlement transitions on `closings`).
8. **Pro Subscription Tamper Protection**: Client company creation only permits `subscription.status == 'TRIAL'` bounded within 15 days; clients are strictly forbidden from modifying `subscription`, and subcollection writes require an active (`TRIAL` or `ACTIVE`) subscription whose `expiresAt > request.time` (expired companies remain readable in Read-Only Grace Mode).

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Cross-Tenant Read**: User B reads `/users/{userA}/companies/{coId}` -> DENIED (`!isOwner(uid)`).
2. **Unauthenticated Write**: Anonymous or unauthenticated caller (`request.auth == null`) attempts to create a company -> DENIED (`!isSignedIn()`).
3. **Shadow Field Injection on Create**: Company create includes ghost field `{ isAdmin: true }` -> DENIED (`hasOnly(...)` gate).
4. **Identity Spoofing on Create**: User A writes `ownerUid: userB` inside `/users/{userA}/companies/{coId}` -> DENIED (`data.ownerUid == request.auth.uid`).
5. **Orphaned Subcollection Write**: User A writes `items/{itemId}` with non-existent `companyId` -> DENIED (`exists(companyPath)`).
6. **ID Poisoning**: Document ID contains 1,500 characters or invalid chars `../../bad` -> DENIED (`isValidId`).
7. **Value Poisoning on Update**: Update `InventoryItem.reorderPoint` with negative number `-10` or string `"hack"` -> DENIED (`isValidInventoryItem`).
8. **Shadow Update**: Update `Company` adding ghost key `{ plan: "enterprise" }` -> DENIED (`affectedKeys().hasOnly(...)`).
9. **Immutable Timestamp Tampering**: Create `Company` with client-forged `createdAt: 2020-01-01` -> DENIED (`createdAt == request.time`).
10. **Ledger Deletion Attempt**: Delete a posted `JournalEntry` or `StockMovement` -> DENIED (`allow update, delete: if false`).
11. **Unbounded Array Injection**: Create `JournalEntry` with `lines` array of 100 items -> DENIED (`data.lines.size() <= 50`).
12. **Blanket List Scraping**: User B queries `collection('companies')` across `/users/{userA}` -> DENIED (`allow list` evaluates `isOwner(uid) && resource.data.ownerUid == request.auth.uid`).
13. **Client Subscription Elevation**: Client attempts to create a company with `subscription.status: 'ACTIVE'`, backdate/extend `expiresAt > +15d`, update `subscription` via client SDK, or write journals after `expiresAt` -> DENIED (`hasActiveSubscription` & `!affectedKeys().hasAny(['subscription'])`).
