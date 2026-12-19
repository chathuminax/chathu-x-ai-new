# ChathuX AI Security Specification

## Data Invariants
1. A `/users/{userId}` document can only be read, created, or updated by the owning verified user (`request.auth.uid == userId`) or an Admin (`isAdmin()`). It contains PII (`email`, `phoneNumber`).
2. A `/users/{userId}/chats/{chatId}` document must have `ownerId == userId == request.auth.uid` on create and `ownerId` is immutable on update.
3. A `/users/{userId}/chats/{chatId}/messages/{messageId}` document must belong to an existing parent chat document under `/users/{userId}/chats/{chatId}` owned by `request.auth.uid`.
4. All document IDs (`userId`, `chatId`, `messageId`) must match `^[a-zA-Z0-9_\-]+$` with length `<= 128`.
5. Only the three allowed ChathuX AI model IDs are permitted: `gemini-3.5-flash-lite`, `gemini-3.5-flash-lite-girl`, `gemini-4-hydrogen`.
6. All `createdAt` and `updatedAt` fields must equal `request.time`.
7. Unverified email users (where neither `email_verified == true` nor a valid `phone_number` claim exists) are denied access.
8. `/admins/{adminUid}` cannot be written from client SDKs.

## Dirty Dozen Payloads
1. Create `/users/victim` with `uid: "victim"` as `attacker` -> DENIED (owner mismatch).
2. Read `/users/victim` as `attacker` -> DENIED (PII isolation).
3. Create `/users/u1` with extra ghost field `isAdmin: true` -> DENIED (`hasOnly` rejects shadow field).
4. Create `/users/u1` with unverified email token -> DENIED (`isVerifiedUser()` fails).
5. Create `/users/u1/chats/c1` with `ownerId: "victim"` -> DENIED (identity spoofing).
6. Create `/users/u1/chats/bad..id` with illegal path characters -> DENIED (`isValidId` fails).
7. Create `/users/u1/chats/c1` with `model: "unknown-model"` -> DENIED (enum guard fails).
8. Update `/users/u1/chats/c1` changing `ownerId` or `createdAt` -> DENIED (immutable fields).
9. Create `/users/u1/chats/c1/messages/m1` when parent chat `c1` does not exist -> DENIED (`exists` Master Gate fails).
10. Create `/users/u1/chats/c1/messages/m1` with `text` > 16000 chars -> DENIED (size boundary fails).
11. Update `/users/u1/chats/c1/messages/m1` as non-admin owner -> DENIED (messages are immutable once created).
12. Write `/admins/u1` from client SDK -> DENIED (system-only collection).
