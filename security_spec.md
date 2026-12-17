# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Strict Ownership**: Every document in `/locations/{locationId}` and `/hardwareItems/{itemId}` belongs to a single verified user (`ownerId == request.auth.uid`) with `email_verified == true`.
2. **Immutable Provenance**: `ownerId` and `createdAt` can never be changed after creation. `createdAt` and `updatedAt` must equal `request.time`.
3. **Referential Integrity on Assignment**: When a `HardwareItem` references a non-empty `locationId`, that `/locations/{locationId}` document must exist and be owned by `request.auth.uid`.
4. **No Shadow Fields or Oversized Blobs**: Only explicitly declared keys are permitted (`keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update). String lengths and array bounds are strictly enforced to prevent resource exhaustion.
5. **Query Enforcer**: `list` queries are only allowed when Firestore verifies `resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Create**: Create `/hardwareItems/hw1` with `request.auth == null`.
2. **Unverified Email Create**: Create `/hardwareItems/hw1` with `request.auth.token.email_verified == false`.
3. **Identity Spoofing**: Create `/hardwareItems/hw1` with `ownerId: "victim-uid"` while authenticated as `"attacker-uid"`.
4. **ID Poisoning**: Create `/locations/bad..id$123` violating `^[a-zA-Z0-9_-]+$`.
5. **Shadow Field Injection**: Create `/locations/loc1` with all valid fields plus `"isAdmin": true`.
6. **Client Timestamp Spoofing**: Create `/hardwareItems/hw1` with `createdAt: Timestamp(2020-01-01)`.
7. **Cross-Tenant Location Link**: Create `/hardwareItems/hw1` referencing `locationId: "other-users-box"`.
8. **Orphaned Location Link**: Create `/hardwareItems/hw1` referencing `locationId: "nonexistent-box"`.
9. **Owner Hijack on Update**: Update `/hardwareItems/hw1` attempting to mutate `ownerId` or `createdAt`.
10. **Array Overflow**: Update `/hardwareItems/hw1` with `ports` containing 15 strings (max 12) or non-string element `[123]`.
11. **Value Poisoning**: Update `/hardwareItems/hw1` with `quantity: 999999` or `name: <2000 char string>`.
12. **Blanket List Scraping**: Run `list` on `/hardwareItems` without `where('ownerId', '==', auth.uid)`.
