// Read-only AWS calls. A failed section is recorded rather than silently treated as clean.
import { DescribeAddressesCommand, DescribeSecurityGroupsCommand, DescribeVolumesCommand, EC2Client, paginateDescribeSecurityGroups, paginateDescribeVolumes } from '@aws-sdk/client-ec2';
import { GetAccountSummaryCommand, GetLoginProfileCommand, IAMClient, ListAccessKeysCommand, ListMFADevicesCommand, paginateListUsers } from '@aws-sdk/client-iam';
import { GetPublicAccessBlockCommand, ListBucketsCommand, S3Client } from '@aws-sdk/client-s3';
import { GetPublicAccessBlockCommand as GetAccountBlockCommand, S3ControlClient } from '@aws-sdk/client-s3-control';
import { CloudWatchLogsClient, paginateDescribeLogGroups } from '@aws-sdk/client-cloudwatch-logs';
import { GetCallerIdentityCommand, STSClient } from '@aws-sdk/client-sts';

const all = async (pages, key) => {
  const out = [];
  for await (const page of pages) out.push(...(page[key] ?? []));
  return out;
};

const missing = (error, ...names) => {
  if (names.includes(error.name)) return undefined;
  throw error;
};

async function users(iam) {
  const list = await all(paginateListUsers({ client: iam }, {}), 'Users');
  return Promise.all(list.map(async ({ UserName }) => {
    const [profile, mfa, keys] = await Promise.all([
      iam.send(new GetLoginProfileCommand({ UserName })).then(() => true, (e) => missing(e, 'NoSuchEntityException', 'NoSuchEntity') ?? false),
      iam.send(new ListMFADevicesCommand({ UserName })),
      iam.send(new ListAccessKeysCommand({ UserName })),
    ]);
    return {
      name: UserName,
      hasPassword: profile,
      mfaDevices: mfa.MFADevices.length,
      accessKeys: keys.AccessKeyMetadata.map((k) => ({ status: k.Status, created: k.CreateDate.toISOString() })),
    };
  }));
}

async function buckets(region) {
  const s3 = new S3Client({ region, followRegionRedirects: true });
  const { Buckets = [] } = await s3.send(new ListBucketsCommand({}));
  return Promise.all(Buckets.map(async ({ Name }) => ({
    name: Name,
    publicAccessBlock: await s3.send(new GetPublicAccessBlockCommand({ Bucket: Name }))
      .then((r) => r.PublicAccessBlockConfiguration, (e) => missing(e, 'NoSuchPublicAccessBlockConfiguration')),
  })));
}

async function regional(region) {
  const ec2 = new EC2Client({ region });
  const logs = new CloudWatchLogsClient({ region });
  const [groups, volumes, addresses, logGroups] = await Promise.all([
    all(paginateDescribeSecurityGroups({ client: ec2 }, {}), 'SecurityGroups'),
    all(paginateDescribeVolumes({ client: ec2 }, {}), 'Volumes'),
    ec2.send(new DescribeAddressesCommand({})),
    all(paginateDescribeLogGroups({ client: logs }, {}), 'logGroups'),
  ]);
  return {
    securityGroups: groups.map((g) => ({
      region,
      id: g.GroupId,
      rules: g.IpPermissions.flatMap((p) => [...(p.IpRanges ?? []).map((r) => r.CidrIp), ...(p.Ipv6Ranges ?? []).map((r) => r.CidrIpv6)]
        .map((cidr) => ({ cidr, protocol: p.IpProtocol, from: p.FromPort, to: p.ToPort }))),
    })),
    volumes: volumes.map((v) => ({ region, id: v.VolumeId, state: v.State, sizeGb: v.Size })),
    addresses: addresses.Addresses.map((a) => ({ region, ip: a.PublicIp, associated: Boolean(a.AssociationId) })),
    logGroups: logGroups.map((g) => ({ region, name: g.logGroupName, retentionDays: g.retentionInDays })),
  };
}

export async function collect(regions) {
  const iam = new IAMClient({});
  const errors = [];
  const safe = async (label, work, fallback) => {
    try {
      return await work();
    } catch (error) {
      errors.push(`${label} (${error.name})`);
      return fallback;
    }
  };
  const { Account } = await new STSClient({}).send(new GetCallerIdentityCommand({}));
  const data = {
    accountSummary: await safe('root MFA', async () => (await iam.send(new GetAccountSummaryCommand({}))).SummaryMap, { AccountMFAEnabled: 1 }),
    users: await safe('IAM users', () => users(iam), []),
    accountPublicAccessBlock: await safe('account S3 block', () => new S3ControlClient({ region: regions[0] })
      .send(new GetAccountBlockCommand({ AccountId: Account }))
      .then((r) => r.PublicAccessBlockConfiguration, (e) => missing(e, 'NoSuchPublicAccessBlockConfiguration')), undefined),
    buckets: await safe('S3 buckets', () => buckets(regions[0]), []),
    securityGroups: [], volumes: [], addresses: [], logGroups: [],
  };
  for (const region of regions) {
    const found = await safe(`region ${region}`, () => regional(region), {});
    for (const [key, value] of Object.entries(found)) data[key].push(...value);
  }
  return { data, errors };
}
