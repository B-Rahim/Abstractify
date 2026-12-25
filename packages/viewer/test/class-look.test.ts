import { describe, expect, it } from 'vitest';
import { ENTITY_RELATIONS, lineLook } from '../../core/src/index';
import { classType, farSize, looseHeads, shownBox } from '../src/class-look';

const row = { text: '+a', name: 'a', method: false, abstract: false, static: false };
const box = (fields: number, methods: number) => ({ fields: Array(fields).fill(row), methods: Array(methods).fill(row), head: 30, fieldsTop: 35, methodsTop: 47, row: 18, divider: 42 });

describe('the look of a class box (ADR-0040)', () => {
  it('follows the shape and the stereotype, whatever its letters', () => {
    expect(classType('class', undefined)).toBe('class');
    expect(classType('interface', undefined)).toBe('interface');
    expect(classType('class', 'Protocol')).toBe('interface');
    expect(classType('class', 'model')).toBe('data');
    expect(classType('class', 'Enumeration')).toBe('data');
    expect(classType('class', 'exception')).toBe('error');
    // A word it does not know, and `abstract`, are plain classes.
    expect(classType('class', 'log formatter')).toBe('class');
    expect(classType('class', 'abstract')).toBe('class');
  });

  it('gives a table its own look, whatever it is called', () => {
    expect(classType('entity', undefined)).toBe('entity');
    expect(classType('link-table', 'error')).toBe('entity');
  });

  it('draws a loose line as the connection it becomes', () => {
    for (const r of [undefined, ...ENTITY_RELATIONS]) for (const d of ['forward', 'both', 'none'] as const) {
      const { source, target } = lineLook(d, r);
      expect(looseHeads(d, r)).toEqual({ source, target });
    }
  });

  it('shows no compartment that has nothing in it', () => {
    expect(shownBox(box(0, 0), 54)).toMatchObject({ head: 54, split: false });
    expect(shownBox(box(0, 2), 88)).toMatchObject({ head: 30, methodsTop: 41, split: false });
    expect(shownBox(box(2, 0), 88)).toMatchObject({ head: 30, fieldsTop: 41, split: false });
    expect(shownBox(box(1, 1), 88)).toMatchObject({ fieldsTop: 35, methodsTop: 47, split: true });
  });

  it('shows the name as large as it fits from far', () => {
    expect(farSize('Order', 200, 300)).toBe(30);
    expect(farSize('ConfigUpdateRequest', 170, 300)).toBe(13);
    expect(farSize('LedController', 170, 300)).toBeGreaterThan(17);
  });
});
