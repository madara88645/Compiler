# Review center evaluation set

This set contains 30 closed pull requests from [madara88645/Compiler](https://github.com/madara88645/Compiler), collected on 2026-12-12. It exercises triage, overlap and missing-evidence handling. It does not measure a reviewer's accuracy or the safety of merging a change.

## Replay 20 development cases

Open `/review`, select **Import PRs**, load one JSON file and analyze it. Each file forms its own queue of ten. The local test is `python -m pytest tests/test_review_queue.py -q`.

| Queue | Cases | Inspect |
|---|---|---|
| [Scope](../../tests/fixtures/review-scope.json) | #780, #807, #806, #811, #1135, #1100, #1099, #1161, #1237, #1244 | Broad edits, removed definitions, test signals, docs-only changes and shared paths |
| [Overlap](../../tests/fixtures/review-overlap.json) | #1300, #1299, #1297, #1296, #1298, #1272, #1287, #1314, #1311, #1289 | Exact patches, partial evidence, changed lines and distinct edits in the same file |

Each record keeps the PR number, title, head SHA and full changed-file name list as returned by GitHub. Patches are deliberately limited to the removed definition example in `app/llm_engine/client.py` (#780), history changes (#1237 and #1244), small repeated changes (#1300, #1299, #1297, #1314, #1311), one file from #1296 and two test-only edits (#1298 and #1272). Other patches, base revisions, rename history, descriptions, review comments, CI results, authors and merge outcomes are omitted. File status defaults to modified for these fixtures. The public repository's license applies to the supplied excerpts. Review archived data as text. No PR code is executed.

These checks are reproducible with the supplied snapshots.

- [#780](https://github.com/madara88645/Compiler/pull/780) contains 36 paths. The old side of the supplied patch shows the deleted definition `_sanitize_skill_definition_plain` at line 253. Verify moves and behavior separately. Missing patches stay unknown.
- [#807](https://github.com/madara88645/Compiler/pull/807) changes a test file. Only running and inspecting relevant assertions can establish coverage.
- #1100, #1099 and #1135 share the README. The queue does not infer an exact match from a path.
- #1300 and #1314 have matching supplied patches. So do #1297, #1299 and #1311. Check the base and surrounding changes before taking action.
- #1237 and #1244 share four paths and differ in the actual edits. #1296 is a performance claim with incomplete patches.

## Ten cases reserved for independent evaluation

The [blank review sheet](review-holdout.csv) contains immutable head references. No predictions or human labels have been filled in. Do not tune the analyzer against these cases. Before a pilot, have two reviewers make separate copies, check that the PR head matches the recorded SHA and work from the evidence available at that revision. Exclude follow-up discussions and the final merge outcome. Exclude any case where historical inputs cannot be reconstructed or a reviewer has already seen the outcome.

Record an actionable first step, one supporting path or line, confidence, time to first justified action in seconds, and any high-impact omission. Include unknown when evidence is missing. Compare the two sheets and resolve disagreements before evaluating the queue. Alternate GitHub-first and Compiler-first across comparable cases. Report the median review time, false alarms and missed high-impact edits with denominators. Keep reviewer information and private data out of the repository.
