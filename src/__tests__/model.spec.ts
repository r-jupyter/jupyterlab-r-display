import { DisplayModel } from '../model';
import { parseOpen } from '../protocol';
import type { ICatalogue } from '../protocol';

import sent from './catalogue.json';

function catalogue(): ICatalogue {
  const result = parseOpen(sent.open);
  if (!result.ok) {
    throw new Error('invalid fixture');
  }
  return result.catalogue;
}

function sender() {
  const sent: Record<string, unknown>[] = [];
  return { sent, send: (data: Record<string, unknown>) => sent.push(data) };
}

describe('DisplayModel', () => {
  it('keeps the catalogue of each kernel, from its newest comm', () => {
    const model = new DisplayModel();
    model.open('k1', 'old', sender(), catalogue());
    model.open('k1', 'new', sender(), catalogue());
    model.state('k1', 'old', []);
    expect(model.get('k1')?.catalogue.classes).toHaveLength(6);
    model.state('k1', 'new', []);
    expect(model.get('k1')?.catalogue.classes).toEqual([]);
    expect(model.get('k2')).toBeNull();
    expect(model.get(null)).toBeNull();

    model.close('k1', 'old');
    expect(model.get('k1')).not.toBeNull();
    model.close('k1', 'new');
    expect(model.get('k1')).toBeNull();
  });

  it('sends settings, and waits for the answer', () => {
    const model = new DisplayModel();
    const comm = sender();
    model.open('k1', 'c1', comm, catalogue());
    const changes: string[] = [];
    model.changed.connect((_, kernelId) => changes.push(kernelId));

    expect(model.set('k1', [{ class: 'matrix', enabled: false }])).toBe(true);
    expect(comm.sent).toEqual([
      {
        method: 'set',
        request: 'r1',
        settings: [{ class: 'matrix', enabled: false }]
      }
    ]);
    expect(model.get('k1')?.pending).toBe(true);

    model.answered('k1', 'c1', 'other', []);
    expect(model.get('k1')?.pending).toBe(true);
    model.answered('k1', 'c1', 'r1', []);
    expect(model.get('k1')?.pending).toBe(false);
    expect(changes).toEqual(['k1', 'k1']);

    expect(model.set('k2', [{ class: 'matrix' }])).toBe(false);
    expect(model.set('k1', [])).toBe(false);
  });

  it('tells which settings the kernel refused', () => {
    const model = new DisplayModel();
    model.open('k1', 'c1', sender(), catalogue());
    model.set('k1', [
      { class: 'matrix', enabled: false },
      { group: 'tags', provider: 'x' }
    ]);
    model.answered('k1', 'c1', 'r1', [{ index: 1, message: 'No provider x.' }]);
    expect(model.get('k1')?.errors).toEqual(['tags: No provider x.']);

    // A new change clears them.
    model.set('k1', [{ class: 'matrix', enabled: true }]);
    expect(model.get('k1')?.errors).toEqual([]);
  });

  it('is not waiting when sending fails', () => {
    const model = new DisplayModel();
    model.open(
      'k1',
      'c1',
      {
        send: () => {
          throw new Error('closed');
        }
      },
      catalogue()
    );
    expect(() => model.set('k1', [{ class: 'matrix' }])).toThrow('closed');
    expect(model.get('k1')?.pending).toBe(false);
  });
});
