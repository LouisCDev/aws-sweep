#!/usr/bin/env node
// Usage: node src/cli.mjs [region ...]    Exit code 2 means high severity findings, 3 means the scan was incomplete.
import { sweep } from './run.mjs';

const regions = process.argv.slice(2);
const result = await sweep(regions.length ? regions : [process.env.AWS_REGION || 'us-east-1']);
console.log(result.report);
process.exitCode = result.findings.some((f) => f.severity === 'high') ? 2 : result.errors.length ? 3 : 0;
