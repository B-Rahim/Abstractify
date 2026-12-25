import { describe, expect, it } from 'vitest';
import { buildProject } from '../src/index.js';

const problems = (text: string) => buildProject({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text }] }).diagnostics.map((d) => `${d.severity} ${d.code} ${d.span.line}`);

// Flowchart pages and lanes (ADR-0041).
describe('flowchart pages', () => {
  it('accept a clear flow with lanes, without a word', () => {
    expect(problems('page: flowchart\na = lane "A" {\n  s = oval "Start"\n  q = diamond "Ok?"\n}\nb = lane "B" {\n  x = rounded "X"\n}\na.s -> a.q\na.q -> b.x "yes"\na.q -> a.s "no"\n')).toEqual([]);
  });

  it('warn about an answer without a label, at its line', () => {
    expect(problems('page: flowchart\nq = diamond "Ok?"\nx = rounded\ny = rounded\nq -> x "yes"\nq -> y\n')).toEqual(['warning unlabelled-answer 6']);
  });

  it('warn about a step with several ways out, but not about a fork', () => {
    const rest = 'x = rounded\ny = rounded\ns -> x\ns -> y\n';
    expect(problems(`page: flowchart\ns = rounded\n${rest}`)).toEqual(['warning split-without-decision 2']);
    expect(problems(`page: flowchart\ns = bar\n${rest}`)).toEqual([]);
    // Any other page is left alone.
    expect(problems(`s = rounded\n${rest}`)).toEqual([]);
  });

  it('keep lanes at the top level, on a flowchart page', () => {
    expect(problems('page: flowchart\na = lane {\n  b = lane\n}\n')).toEqual(['error misplaced-lane 3']);
    expect(problems('a = lane\n')).toEqual(['warning lane-outside-flowchart 1']);
  });
});
