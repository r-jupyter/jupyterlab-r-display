import type { JupyterFrontEnd } from '@jupyterlab/application';
import { Signal } from '@lumino/signaling';
import { Widget } from '@lumino/widgets';

import { CurrentKernel } from '../jupyterlab';
import { DisplayModel } from '../model';
import { DisplayPanel, readValue } from '../panel';
import { parseMessage, parseOpen } from '../protocol';
import type { IClass, IOption, ISetting } from '../protocol';

import sent from './catalogue.json';

/** A shell whose current widget is a notebook on kernel k1. */
function shell(): JupyterFrontEnd.IShell {
  const changed = new Signal<unknown, unknown>({});
  const widget = new Widget() as Widget & { sessionContext: unknown };
  widget.sessionContext = {
    session: { kernel: { id: 'k1' } },
    kernelChanged: new Signal<unknown, unknown>({})
  };
  return {
    currentWidget: widget,
    currentChanged: changed
  } as unknown as JupyterFrontEnd.IShell;
}

function setup() {
  const model = new DisplayModel();
  const applied: ISetting[][] = [];
  const panel = new DisplayPanel(
    model,
    new CurrentKernel(shell()),
    (_, settings) => applied.push(settings)
  );
  const result = parseOpen(sent.open);
  if (!result.ok) {
    throw new Error('invalid fixture');
  }
  model.open('k1', 'c1', { send: () => undefined }, result.catalogue);
  return { model, panel, applied, node: panel.node };
}

function item(node: HTMLElement, cls: string): HTMLElement {
  const found = node.querySelector<HTMLElement>(`[data-class="${cls}"]`);
  if (!found) {
    throw new Error(`no ${cls}`);
  }
  return found;
}

describe('DisplayPanel', () => {
  it('says when the kernel shares nothing', () => {
    const panel = new DisplayPanel(
      new DisplayModel(),
      new CurrentKernel(shell()),
      () => undefined
    );
    expect(panel.node.textContent).toContain('No representations to show');
  });

  it('lists the classes by group, with their providers and options', () => {
    const { node } = setup();
    const groups = Array.from(
      node.querySelectorAll<HTMLElement>('[data-group]')
    ).map(section => section.dataset.group);
    expect(groups).toEqual(['tables', 'tags', 'gt']);

    const df = item(node, 'data.frame');
    expect(df.querySelector('input[type=checkbox]')).toHaveProperty(
      'checked',
      true
    );
    expect(df.textContent).toContain('table (text/html)');
    expect(df.textContent).toContain('opt-in');
    const rows = df.querySelector<HTMLInputElement>(
      '[data-option="max_rows"] input'
    );
    expect(rows?.value).toBe('60');
    expect(rows?.min).toBe('1');
  });

  it('turns a class off', () => {
    const { node, applied } = setup();
    const checkbox = item(node, 'matrix').querySelector<HTMLInputElement>(
      'input[type=checkbox]'
    )!;
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change'));
    expect(applied).toEqual([[{ class: 'matrix', enabled: false }]]);
  });

  it('sets an option, or gives it its default again', () => {
    const { node, applied } = setup();
    const input = item(node, 'data.frame').querySelector<HTMLInputElement>(
      '[data-option="max_rows"] input'
    )!;
    input.value = '100';
    input.dispatchEvent(new Event('change'));
    input.value = '';
    input.dispatchEvent(new Event('change'));
    input.value = '2.5';
    input.dispatchEvent(new Event('change'));
    expect(applied).toEqual([
      [{ class: 'data.frame', options: { max_rows: 100 } }],
      [{ class: 'data.frame', reset_options: ['max_rows'] }]
    ]);
    expect(input.value).toBe('60');
  });

  it('shows the state, with subclasses and resets', () => {
    const { model, node, applied } = setup();
    const message = parseMessage(sent.state);
    model.state('k1', 'c1', (message as { classes: IClass[] }).classes);

    const df = item(node, 'data.frame');
    expect(df.textContent).toContain('default 60');
    expect(df.textContent).not.toContain('opt-in');
    const tbl = item(node, 'tbl_df');
    expect(tbl.textContent).toContain('text only');
    tbl.querySelector<HTMLButtonElement>('button')!.click();
    expect(applied).toEqual([[{ class: 'tbl_df', reset: true }]]);
  });

  it('waits for the kernel, and shows what it refused', () => {
    const { model, node } = setup();
    model.set('k1', [{ class: 'matrix', provider: 'x' }]);
    expect(
      item(node, 'matrix').querySelector<HTMLInputElement>('input')!.disabled
    ).toBe(true);
    model.answered('k1', 'c1', 'r1', [{ index: 0, message: 'No provider x.' }]);
    expect(node.querySelector('.jp-r-DisplayPanel-errors')?.textContent).toBe(
      'matrix: No provider x.'
    );
  });
});

describe('readValue', () => {
  const option = (type: string): IOption => ({
    name: 'x',
    description: '',
    type,
    minimum: null,
    maximum: null,
    choices: null,
    default: undefined,
    value: undefined
  });

  it('reads what was typed as the option type', () => {
    expect(readValue(option('integer'), ' 12 ')).toBe(12);
    expect(readValue(option('integer'), '1.5')).toBeNull();
    expect(readValue(option('number'), '1.5')).toBe(1.5);
    expect(readValue(option('number'), 'x')).toBeNull();
    expect(readValue(option('boolean'), 'true')).toBe(true);
    expect(readValue(option('string'), ' a ')).toBe('a');
    expect(readValue(option('integer'), '')).toBeUndefined();
  });
});
