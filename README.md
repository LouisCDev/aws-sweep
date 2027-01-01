# AWS Sweep

A read-only check of an AWS account for the security and cost mistakes that are easy to leave behind.
Run it from a terminal, or let it email a report every Monday.

Case study: https://louisl.dev/aws-sweep

## Architecture

![aws-sweep architecture on AWS](docs/architecture.png)

## Checks

| Severity | Check |
|---|---|
| High | Root account or console user without MFA |
| High | SSH or RDP open to the internet |
| High | S3 bucket not blocking public access |
| Medium | Account-wide S3 Block Public Access off |
| Medium | Active access key older than 90 days |
| Low | Unattached EBS volume or Elastic IP |
| Low | CloudWatch log group with no retention |

A section that cannot be read is listed under "Could not check" and is never reported as passing.

## Use it

```
npm ci
node src/cli.mjs us-east-1 us-east-2
```

It exits with code 2 when there is a high severity finding and 3 when part of the scan could not run, so it can gate a pipeline.

Example output (made-up account):

```
AWS account sweep, 2026-01-01
Regions: us-east-1
Findings: 1 high, 0 medium, 1 low

[HIGH] user-mfa  example-user: Console password without MFA
[LOW] log-retention  us-east-1//aws/lambda/example: Logs are kept forever
```

## Tests

`npm test`. The rules are pure functions, so no AWS account is needed.

## Deploy

1. Copy `terraform/terraform.tfvars.example` to `terraform/terraform.tfvars` and fill it in.
2. `terraform -chdir=terraform init && terraform -chdir=terraform apply`
3. Set the repository variable `AWS_ROLE_ARN`.
4. Push to `main`.

## Cost

Lambda, EventBridge Scheduler and SNS email at one run a week are within the AWS free allowances, and
the configuration reads used here are not billed.

## Limits and future work

It covers a short list of common mistakes and is not a replacement for Security Hub or a full audit.
It reads only the Regions you name. Bucket policies are not analyzed. Terraform state is local.
Next: GitHub Actions usage as a reusable action, and suppressions for accepted findings.
