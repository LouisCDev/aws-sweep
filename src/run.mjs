import { collect } from './collect.mjs';
import { evaluate, render } from './checks.mjs';

export async function sweep(regions) {
  const { data, errors } = await collect(regions);
  const findings = evaluate(data);
  return { findings, errors, report: render(findings, { date: new Date().toISOString().slice(0, 10), regions, errors }) };
}
