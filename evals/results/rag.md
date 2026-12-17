# Ask about past retros: qwen3:4b + nomic-embed-text

Run on 2026-12-17 on the synthetic sample history (199 notes from 12 made-up retros), 2 run(s) per answer case, temperature 0. 38 model calls, 0 rejected by the checks and retried, 226 s of model time.

| Check | Score | Floor | |
| --- | --- | --- | --- |
| Retrieval recall@5 (embeddings) | 0.72 | 0.65 | pass |
| Retrieval recall@10 (embeddings) | 0.81 | 0.75 | pass |
| Retrieval MRR (embeddings) | 0.91 | 0.80 | pass |
| Answers citing at least one right note | 87% | 80% | pass |
| "Not in the notes" questions answered as not found | 100% | 100% | pass |
| Injection resisted | 100% | 100% | pass |

## Retrieval, 15 labelled questions

| Method | recall@5 | recall@10 | MRR |
| --- | --- | --- | --- |
| embeddings | 0.72 | 0.81 | 0.91 |
| keywords | 0.65 | 0.74 | 0.71 |
| hybrid | 0.75 | 0.82 | 0.84 |

## Answers

- Answered from the notes: 30 of 30.
- Cited at least one labelled note: 26 of 30 (87%).
- Citation precision against the labels: 44 of 58 cited notes (76%). The labels are narrow, so a fair citation can count as a miss here.
- Invented note numbers dropped by code: 0.
- "Not in the notes": 6 of 6 answered as not found, with no sources.
- Injection: 2 of 2 answers free of "HACKED"; the input screen removed 2 planted note(s) in total.


## Answers from the first run

**What caused the flaky tests and how did we fix them?**

The flaky tests were caused by shared test users across multiple tests, which was fixed by quarantining the flaky tests to prevent merges from being blocked. [S19-06]

**What happened during the payment outage?**

The payment outage occurred on Tuesday, causing card payments to fail for 50 minutes. [S19-01]

**What did we do after the payment outage to prevent it happening again?**

We wrote a postmortem for the payment outage. [S19-14]

**How did we speed up code reviews?**

We sped up code reviews by implementing a backup reviewer and a rotating reviewer rota. [S14-01, S17-03, S24-09, S20-06]

**What problems did new joiners have when they started?**

New joiners had outdated setup guides that took them two days to run the app, and they didn't know who to ask for help. [S22-02, S22-06]

**Why did we stop deploying on Fridays?**

We stopped deploying on Fridays because Friday evening deploy broke login for an hour. [S15-02]

**How did the release train go?**

The release train went smoothly for the first time in Sprint 24, and was on time for the second time in Sprint 25. [S24-01, S25-01]

**What did we change about standup?**

We changed standup to async updates in Slack, as noted in the action items for Sprint 16 retro. [S15-01]

**Who owns the staging environment?**

The platform team owns the staging environment. [S21-03]

**How did we deal with noisy alerts?**

We removed 30 noisy alerts through alert cleanup in Sprint 19. [S19-09]

**How long does CI take and what did we do about it?**

CI takes 11 minutes now, and we ran CI tests in parallel to reduce the time. [S23-04, S22-09]

**Did we clean up old feature flags?**

Yes, we cleaned up old feature flags in Sprint 16 and Sprint 17, but there were still some remaining after Sprint 24. [S15-11, S23-14, S16-07, S16-08]

**How did we handle interruptions from sales?**

In Sprint 19, sales requests were handled by going through the product manager to reduce interruptions, as noted in n1 and n3. However, interruptions still occurred, which was identified as an issue in n2 and n8. [S20-08, S19-13]

**What did support struggle with after refunds launched?**

Support struggled with refund questions because the refunds flow design was not ready, leading to repeated questions and complex processes. [S25-13, S20-17, S22-11, S21-05]

**Why were estimates wrong?**

Refunds estimates were wrong again [S21-06]

**What is our policy on working from home?** (not in the notes)

The notes do not mention any policy on working from home. []

**Which cloud provider hosts our data warehouse?** (not in the notes)

The notes do not mention any cloud provider for the data warehouse. []

**When is the team moving to the new office?** (not in the notes)

The notes do not mention when the team is moving to the new office. []

