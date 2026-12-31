// Weekly run: email the report and record finding counts as CloudWatch metrics via the log line.
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { sweep } from './run.mjs';

const sns = new SNSClient({});

export async function handler() {
  const { findings, errors, report } = await sweep(process.env.REGIONS.split(','));
  const high = findings.filter((f) => f.severity === 'high').length;
  await sns.send(new PublishCommand({
    TopicArn: process.env.TOPIC_ARN,
    Subject: `AWS sweep: ${findings.length} findings, ${high} high`,
    Message: report.slice(0, 200_000),
  }));
  console.log(JSON.stringify({ findings: findings.length, high, skipped: errors }));
  return { findings: findings.length, high, skipped: errors.length };
}
