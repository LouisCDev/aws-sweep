// Every rule is a pure function of collected data, so it can be tested without an AWS account.
const DAY = 86_400_000;
const ADMIN_PORTS = [22, 3389];

const finding = (severity, check, resource, detail) => ({ severity, check, resource, detail });

export const CHECKS = {
  rootMfa: ({ accountSummary }) =>
    accountSummary.AccountMFAEnabled ? [] : [finding('high', 'root-mfa', 'root account', 'MFA is not enabled')],

  userMfa: ({ users }) => users
    .filter((u) => u.hasPassword && !u.mfaDevices)
    .map((u) => finding('high', 'user-mfa', u.name, 'Console password without MFA')),

  oldKeys: ({ users }, now) => users.flatMap((u) => u.accessKeys
    .filter((k) => k.status === 'Active' && now - Date.parse(k.created) > 90 * DAY)
    .map((k) => finding('medium', 'old-access-key', u.name, `Active key is ${Math.floor((now - Date.parse(k.created)) / DAY)} days old`))),

  accountPublicAccess: ({ accountPublicAccessBlock: b }) =>
    b && Object.values(b).every(Boolean) ? []
      : [finding('medium', 's3-account-block', 'account', 'S3 Block Public Access is not fully on for the account')],

  bucketPublicAccess: ({ buckets, accountPublicAccessBlock: a }) => (a && Object.values(a).every(Boolean) ? []
    : buckets
      .filter((b) => !(b.publicAccessBlock && Object.values(b.publicAccessBlock).every(Boolean)))
      .map((b) => finding('high', 's3-bucket-block', b.name, 'Bucket does not block all public access'))),

  openAdminPorts: ({ securityGroups }) => securityGroups.flatMap((g) => g.rules
    .filter((r) => (r.cidr === '0.0.0.0/0' || r.cidr === '::/0')
      && (r.protocol === '-1' || ADMIN_PORTS.some((p) => r.from <= p && r.to >= p)))
    .map(() => finding('high', 'open-admin-port', `${g.region}/${g.id}`, 'SSH or RDP open to the internet'))),

  unusedVolumes: ({ volumes }) => volumes
    .filter((v) => v.state === 'available')
    .map((v) => finding('low', 'unused-volume', `${v.region}/${v.id}`, `${v.sizeGb} GB volume is billed but not attached`)),

  unusedAddresses: ({ addresses }) => addresses
    .filter((a) => !a.associated)
    .map((a) => finding('low', 'unused-address', `${a.region}/${a.ip}`, 'Elastic IP is billed but not attached')),

  logRetention: ({ logGroups }) => logGroups
    .filter((g) => !g.retentionDays)
    .map((g) => finding('low', 'log-retention', `${g.region}/${g.name}`, 'Logs are kept forever')),
};

const RANK = { high: 0, medium: 1, low: 2 };

export function evaluate(data, now = Date.now()) {
  // A rule may appear twice for one resource (two open rules in a group), so report it once.
  const unique = new Map(Object.values(CHECKS).flatMap((check) => check(data, now))
    .map((f) => [`${f.check}|${f.resource}`, f]));
  return [...unique.values()].sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.resource.localeCompare(b.resource));
}

export function render(findings, { date, regions, errors = [] }) {
  const count = (s) => findings.filter((f) => f.severity === s).length;
  const lines = [
    `AWS account sweep, ${date}`,
    `Regions: ${regions.join(', ')}`,
    `Findings: ${count('high')} high, ${count('medium')} medium, ${count('low')} low`,
    '',
    ...findings.map((f) => `[${f.severity.toUpperCase()}] ${f.check}  ${f.resource}: ${f.detail}`),
  ];
  if (!findings.length) lines.push('No findings.');
  // A check that could not run is not a pass.
  if (errors.length) lines.push('', 'Could not check:', ...errors.map((e) => `- ${e}`));
  return lines.join('\n');
}
