# Security Specification - SheetLens Business CRM

## Data Invariants
1. A Company record must have a valid `name`, `industry`, and `ownerId`.
2. An Activity Log must be associated with a valid Company document that the user has access to.
3. Users can only read and write their own records (`ownerId == request.auth.uid`).
4. Timestamps (`createdAt`, `updatedAt`) must be set by the server.

## The Dirty Dozen Payloads

1. **Identity Spoofing**: Attempt to create a company with `ownerId` of another user.
2. **Status Bypass**: Attempt to update a company's `status` to an invalid value like `SuperPartner`.
3. **Ghost Field Injection**: Adding `isPromoted: true` to a company document.
4. **Orphaned Activity**: Creating an activity for a company that does not exist.
5. **Unauthorized Activity Read**: Reading activities of a company owned by someone else.
6. **Massive ID Injection**: Using a 2KB string as a company ID.
7. **Cross-User Update**: User B trying to update Company A (owned by User A).
8. **Immutable Field Change**: Trying to change `createdAt` on an existing company.
9. **Invalid Email Format**: Setting `email` to a non-email string.
10. **Type Mismatch**: Setting `phone` as a boolean instead of a string.
11. **Excessive String**: Setting `notes` to a 5MB string (denial of wallet).
12. **Future Date Injection**: Setting `createdAt` to a future timestamp from the client.

## Verification
Rules will enforce `ownerId` checks for all operations and strict schema validation through `isValidCompany` and `isValidActivityLog` helpers.
