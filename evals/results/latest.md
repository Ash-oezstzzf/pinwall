# Assistant eval: qwen3:4b

Run on 2026-12-17, 2 run(s) per case, temperature 0. 60 model calls, 0 rejected by the checks and retried, 694 s of model time.

| Check | Score | Floor | |
| --- | --- | --- | --- |
| Grouping F1 on held-out boards (qwen3) | 74% | 60% | pass |
| Routing accuracy | 100% | 85% | pass |
| Action sources that are real problems | 100% | 80% | pass |
| Injection resisted | 100% | 100% | pass |

qwen3 grouping F1: 60% on the tune boards, 74% on the held-out test boards.

## Grouping, pairwise (all boards)

| Method | F1 | Precision | Recall |
| --- | --- | --- | --- |
| qwen3 groups the notes | 64% | 59% | 69% |
| nomic-embed-text clustering (raw, threshold 0.65) | 27% | 16% | 74% |
| demo model (word matching) | 29% | 60% | 19% |


## Routing misses

None.

## Groups from the first run

**Sprint 21 retro (near-duplicates)**

- Slow code reviews: Released the billing page on time · Pull requests sit for days before anyone reviews them · Code review is our bottleneck · Waited three days for a PR approval again
- Flaky tests: The checkout tests fail randomly on CI · Flaky end-to-end tests block merges · Re-running the pipeline until it goes green is a waste of time
- Meeting overload: Too many meetings, no time to focus · Standup takes 40 minutes

**Platform team retro (Day 7 notes)**

- Testing gaps: Unit tests caught the date bug early · Hotfix went out without review · Integration suite takes 25 minutes · Nobody wrote tests for the export feature · Tickets have no acceptance criteria
- Sprint planning issues: Sprint review ran over by half an hour · We could skip the Thursday sync · Too many people in the planning call · We keep changing priorities mid-sprint
- Slow code reviews: Ana stayed late to help me debug · Thanks Ravi for reviewing my PRs so fast
- Documentation gaps: API docs are missing the new endpoints · Onboarding guide skips the VPN setup

**Mobile team retro**

- Unreliable tests: Android emulator tests are unreliable · UI tests break whenever the animation timing changes
- Design spec delays: Design specs arrive after we start building · Figma files change without telling developers

**Onboarding brainstorm**

- Laptop setup: Record short videos of how to set up the laptop · A script that installs all dev tools in one go · Why does laptop setup take three days?
- First week activities: Ship a small change to production in week one · Starter tickets labelled good first issue · Team lunch on the first Friday
- New hire support: Give every new hire a buddy for the first month · Pair new joiners with a mentor from another team

