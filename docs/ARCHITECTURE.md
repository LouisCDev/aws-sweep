# Architecture

```mermaid
flowchart LR
  S[EventBridge Scheduler<br/>Mondays 09:00] --> L[Lambda]
  C[CLI on a laptop] --> R
  L --> R[collect, evaluate, render]
  R -->|read only| A[IAM, S3, EC2, CloudWatch Logs APIs]
  L --> N[SNS email report]
  L -. errors .-> W[CloudWatch alarm] --> N
```

## Decisions

- **Collection is separate from rules.** `collect.mjs` calls AWS; `checks.mjs` only reads plain data.
- **Fail visibly.** A denied call is reported, not counted as clean.
- **Read only.** The role can list and describe, publish to one topic and write its own logs. It cannot
  change anything it finds.
- **No report storage.** The findings describe weak points, so they go to email only.

## CI/CD

```mermaid
flowchart LR
  P[push to main] --> T[tests, terraform fmt and validate] --> O[OIDC role] --> U[update Lambda code]
```
