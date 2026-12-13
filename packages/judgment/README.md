# Judgment

Server-side Jev judgments use `jev-1.14.0` and the versioned questions in `questions/`. Build state from already masked text with the dedicated state builders. Pass the hidden terms locally so the builders can reject them. Use the deterministic core summary checks for hidden terms. Store the complete answers and their probabilities with the model and question-set version. Noul provides P(yes), with P(no) equal to its complement. Box returns coordinates.

The SDK sends only POST requests to the System One endpoint through egress. Offline tests use synthetic fixtures and injected transport. The V1 live spike and live suite require Ray's approval, budget and credentials. The separate text generation interface is in `ai.ts`.

After Ray approves the V1 budget and configures the credential locally, opt in with
`TRUTHBOARD_JEV_LIVE=1 npm run test:live --workspace @truthboard/judgment`.
Use only synthetic inputs. Before any real candidate evidence is connected, construct
inputs from the approved masked view and its full local hidden-term set. The text
checks are a backstop and cannot infer every identifier in arbitrary prose.
