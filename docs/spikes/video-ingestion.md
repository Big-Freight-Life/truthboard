# Video Ingestion Spike

Environment: Node and npm versions, AI SDK version, model identifiers, date run.

Questions, each answered with retrieved evidence (not memory):
1. What public metadata can we read without credentials (title, author, channel URL, publish date)?
2. Can we obtain the channel id needed for "video belongs to the linked channel" (spec 4a)?
3. Did we actually RETRIEVE a transcript or captions? How, and do the host's terms permit it?
4. Can a video-capable model analyze the video? What exactly did it receive (URL or media)?
5. How do private, deleted, age-restricted, no-caption and non-English videos fail?
6. Can we record (a) an artifact-bound hash of the exact media or transcript analyzed, (b) a
   segment/time mapping from each excerpt back to it, and (c) a retention policy? (spec 4a)

## Results
| Host | Case | Metadata fields | Channel id obtained (how) | Transcript retrieved (sha256) | Model input (URL/media) | Segment mapping sample (3 lines) | Failure behavior | Cost per minute |
|---|---|---|---|---|---|---|---|---|

## Terms of service findings
Quote the relevant clauses (automated retrieval of captions; sending video to a third-party model).

## Decision (per host)
- Transcript-only: allowed | not allowed. Evidence:
- Audiovisual: ENABLED only if ALL are shown: exact-media or immutable-handle hash, segment/time
  mapping, defined retention policy, and terms permit it. Otherwise DISABLED.
- Retention policy for any stored media-derived artifact:
- Changes required to spec 4a / 13:
