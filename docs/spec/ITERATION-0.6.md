# Iteration 0.6 — calculation contracts and normative profiles

## Delivered
- Calculation task and revision domain contracts, validation and snapshot capture.
- SHA-256 hash for stable input payloads.
- Snapshot stores engine ID/version, input/result values, messages, normative profile copy and exact normative document editions.
- Applying a snapshot creates a new revision and does not mutate the source task object.
- Normative registry for SP/GOST/other documents and reusable profiles.
- Dexie schema v3 with calculation tasks, immutable revisions, norm documents and profiles.
- Calculation task draft UI and normative register UI.
- ZIP backup/restore extended to include calculations, revisions, documents and profiles; legacy backups without these arrays restore as empty lists.

## Safety boundaries
- Creating a draft does not execute a structural or PTO calculation.
- No SP/GOST editions or effective dates are prefilled or asserted as current. User-added documents are `unverified` by default.
- A snapshot containing an error-severity message is marked invalid by validation; an engine-version mismatch cannot be applied to a task.
- The current hash covers canonicalized inputs. Result hashing/signatures and cryptographic immutability against a hostile local user are not claimed.

## Not included
- Actual engineering calculation algorithms.
- Normative document downloads, official-source verification or legal compliance claims.
- Full profile editor and normative-document lifecycle automation.
