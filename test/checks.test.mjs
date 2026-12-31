import test from 'node:test';
import assert from 'node:assert/strict';
import { CHECKS, evaluate, render } from '../src/checks.mjs';

const now = Date.parse('2026-06-01');
const block = { BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true };
const clean = {
  accountSummary: { AccountMFAEnabled: 1 }, users: [], accountPublicAccessBlock: block,
  buckets: [], securityGroups: [], volumes: [], addresses: [], logGroups: [],
};
const rule = (cidr, protocol, from, to) => ({ region: 'r', id: 'sg', rules: [{ cidr, protocol, from, to }] });

test('a tidy account has no findings', () => assert.deepEqual(evaluate(clean, now), []));

test('console users need MFA, key-only users do not', () => {
  const users = [{ name: 'a', hasPassword: true, mfaDevices: 0, accessKeys: [] }, { name: 'b', hasPassword: false, mfaDevices: 0, accessKeys: [] }];
  assert.deepEqual(CHECKS.userMfa({ users }).map((f) => f.resource), ['a']);
});

test('only active keys older than 90 days are reported', () => {
  const accessKeys = [
    { status: 'Active', created: '2026-01-01' },
    { status: 'Inactive', created: '2025-01-01' },
    { status: 'Active', created: '2026-05-01' },
  ];
  assert.equal(CHECKS.oldKeys({ users: [{ name: 'a', accessKeys }] }, now).length, 1);
});

test('admin ports: ranges and all-traffic rules count, HTTPS and private ranges do not', () => {
  const open = (g) => CHECKS.openAdminPorts({ securityGroups: [g] }).length;
  assert.equal(open(rule('0.0.0.0/0', 'tcp', 0, 1024)), 1);
  assert.equal(open(rule('::/0', '-1')), 1);
  assert.equal(open(rule('0.0.0.0/0', 'tcp', 443, 443)), 0);
  assert.equal(open(rule('10.0.0.0/8', 'tcp', 22, 22)), 0);
});

test('an account level block covers individual buckets', () => {
  const buckets = [{ name: 'x' }];
  assert.equal(CHECKS.bucketPublicAccess({ buckets, accountPublicAccessBlock: block }).length, 0);
  assert.equal(CHECKS.bucketPublicAccess({ buckets }).length, 1);
});

test('duplicates are merged and high findings come first', () => {
  const group = rule('0.0.0.0/0', 'tcp', 22, 22);
  group.rules.push({ cidr: '::/0', protocol: 'tcp', from: 22, to: 22 });
  const findings = evaluate({ ...clean, securityGroups: [group], logGroups: [{ region: 'r', name: 'n' }] }, now);
  assert.deepEqual(findings.map((f) => f.severity), ['high', 'low']);
});

test('the report says when a check could not run', () => {
  assert.match(render([], { date: 'd', regions: ['r'], errors: ['IAM users (AccessDenied)'] }), /Could not check/);
});
