# @lms/contracts

Pure versioned domain declarations shared by host modules, course packs and the frontend. Zod schemas are the runtime authority; inferred TypeScript types are the compile-time view.

- No persistence, transport, React or course content lives here.
- Stable IDs and error codes are part of the public contract.
- Breaking changes require a major version and an ADR reviewed by the lead.
- `evidenceDigestPayload` defines the canonical bytes hashed into an evidence record.
