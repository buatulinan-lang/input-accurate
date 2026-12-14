// Security TDD specification tests for MFlash firestore.rules (Dirty Dozen payloads)
// Intended for execution with Firebase Emulator Suite (@firebase/rules-unit-testing).
export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Unauthenticated Read on /inventory/item-1', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unverified Email Admin Spoof on /users/uid1', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Self-Role Escalation on Create /users/{uid} as SUPERADMIN', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Self-Role Escalation on Update /users/{uid} to STORE_LEADER', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'PII Cross-Read by TEKNISI on /users/{otherUid}', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Shadow Field Injection on /catalogRequests/{id}', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'State Shortcutting PO_SUPPLIER created as APPROVED_SL', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Unauthorized Approval by CREW_STORE on /scrapOrders/{id}', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Terminal State Mutation on INVOICED /serviceOrders/{id}', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Identity Spoofing createdByUid mismatch on /scrapOrders/{id}', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Oversized 10KB message or invalid path ID on /notifications', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Client Timestamp Forgery on /purchaseOrders/{id}', expected: 'PERMISSION_DENIED' },
] as const;
