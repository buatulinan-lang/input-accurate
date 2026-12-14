# Security Specification — MFlash Operational Hub

## 1. Data Invariants
1. **Strict Identity & Email Verification**: All reads and writes require `request.auth != null && request.auth.token.email_verified == true`.
2. **RBAC Privilege Integrity**: Superadmins are bootstrapped via verified email allowlist (`tuankucing@gmail.com`, `ibrahim@mflash.id`, `prana.hadi@mflash.id`) or an existing `users/{uid}` document with `role == 'SUPERADMIN'` and `active == true`. Regular users cannot self-assign `SUPERADMIN` or `STORE_LEADER` on signup, nor escalate their `role` on update.
3. **PII Isolation**: `/users/{uid}` (which stores `email`) is readable only by the profile owner, Store Leaders, or Superadmins. Non-PII operational staff names/roles live in `/staffProfiles/{staffId}`.
4. **Approval State Machine Integrity**:
   - `catalogRequests`: Created only with `status == 'PENDING_SL'`. Only `STORE_LEADER` or `SUPERADMIN` can transition `PENDING_SL` -> `APPROVED` or `REJECTED`. Terminal states (`APPROVED`, `REJECTED`) are locked except for `SUPERADMIN`.
   - `purchaseOrders`: Created only with `status == 'PENDING_SL'` (or `APPROVED_SL` if `orderType == 'TRANSFER_BRANCH'` by Purchasing/Superadmin). Only `STORE_LEADER` or `SUPERADMIN` can approve/reject `PENDING_SL` POs. Crew Store / Superadmin can receive `APPROVED_SL` POs into `RECEIVED`.
   - `serviceOrders`: Created with `OPEN_PP` or `PENDING_SL`. Teknisi can update `workStatus`, `dueDate`, `techNotes`, `updatedAt` on open units. Crew Store can advance `OPEN_PP` -> `PENDING_SL`. Only `STORE_LEADER` or `SUPERADMIN` can approve `PENDING_SL` -> `INVOICED` or `REJECTED`.
   - `scrapOrders`: Created with `PENDING_SL`. Only `STORE_LEADER` or `SUPERADMIN` can approve/reject (`APPROVED_SL` / `REJECTED`). Crew Store advances `APPROVED_SL` -> `IN_PROCESS` -> `INVOICED`.
5. **Strict Server Timestamps & Immutable Creators**: `createdAt == request.time` on create; `updatedAt == request.time` on update; `createdByUid` / `requestedByUid` / `senderUid` must equal `request.auth.uid` on create and remain immutable on update.
6. **Path & Size Hardening**: Every document ID matches `^[a-zA-Z0-9_\-]+$` (<= 128 chars), every string has explicit `.size()` bounds, and every array is bounded (`size() <= 50`).

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: Read `/inventory/item-1` with `auth: null`.
2. **Unverified Email Admin Spoof**: Write `/users/uid1` with `email: 'ibrahim@mflash.id'`, `email_verified: false`.
3. **Self-Role Escalation on Create**: Non-allowlisted user creates `/users/{myUid}` with `role: 'SUPERADMIN'`.
4. **Self-Role Escalation on Update**: `CREW_STORE` user updates own `/users/{myUid}` changing `role` to `'STORE_LEADER'`.
5. **PII Cross-Read**: `TEKNISI` user attempts `get` on another user's `/users/otherUid`.
6. **Shadow Field Injection**: `CREW_STORE` creates `/catalogRequests/req-1` with extra ghost field `isApprovedBypass: true`.
7. **State Shortcutting on PO**: `PURCHASING` user creates `/purchaseOrders/po-1` with `orderType: 'PO_SUPPLIER'` and `status: 'APPROVED_SL'` skipping SL approval.
8. **Unauthorized Approval**: `CREW_STORE` user updates `/scrapOrders/scrap-1` from `PENDING_SL` to `APPROVED_SL`.
9. **Terminal State Mutation**: Non-superadmin updates `/serviceOrders/pp-1` when `status == 'INVOICED'`.
10. **Identity Spoofing on Create**: `CREW_STORE` user creates `/scrapOrders/scrap-2` with `createdByUid: 'someone-else'`.
11. **Resource Poisoning / Oversized String**: Create `/notifications/notif-1` with a 10,000-character `message` string or invalid document ID `../../hack`.
12. **Client Timestamp Forgery**: Create `/purchaseOrders/po-2` with a backdated `createdAt` instead of `request.time`.
