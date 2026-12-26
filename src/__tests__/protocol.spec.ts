import { groups, parseClass, parseMessage, parseOpen } from '../protocol';

// What jupyter.display sends, through hera's mock kernel: the opening, then
// the state after display_options("data.frame", max_rows = 100) and
// display_disable("tbl_df").
import sent from './catalogue.json';

describe('parseOpen', () => {
  it("reads jupyter.display's catalogue", () => {
    const result = parseOpen(sent.open);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const { catalogue } = result;
    expect(catalogue.session).toBe('8d3f1c2a');
    expect(catalogue.capabilities).toEqual([]);
    expect(catalogue.classes.map(c => c.class)).toEqual([
      'data.frame',
      'matrix',
      'shiny.tag',
      'shiny.tag.list',
      'gt_tbl',
      'gt_group'
    ]);
    const df = catalogue.classes[0];
    expect(df).toMatchObject({
      represented: true,
      group: 'tables',
      optIn: true,
      enabled: true,
      customized: false,
      provider: 'table'
    });
    expect(df.providers[0]).toMatchObject({
      name: 'table',
      package: 'jupyter.display',
      mimeTypes: ['text/html']
    });
    expect(df.options[0]).toMatchObject({
      name: 'max_rows',
      type: 'integer',
      minimum: 1,
      maximum: null,
      default: 60,
      value: 60
    });
    expect(Array.from(groups(catalogue.classes).keys())).toEqual([
      'tables',
      'tags',
      'gt'
    ]);
  });

  it('refuses versions it does not speak, and invalid data', () => {
    expect(parseOpen({ ...sent.open, version: 2 })).toEqual({
      ok: false,
      reason: 'unsupported-version'
    });
    expect(parseOpen('x')).toEqual({ ok: false, reason: 'invalid' });
    expect(parseOpen({ version: 1, classes: [] })).toEqual({
      ok: false,
      reason: 'invalid'
    });
    expect(parseOpen({ version: 1, session: 's', classes: {} })).toEqual({
      ok: false,
      reason: 'invalid'
    });
  });

  it('ignores classes it cannot read, and fields it does not know', () => {
    const result = parseOpen({
      version: 1,
      session: 's',
      future: true,
      classes: [{ represented: true }, { class: 'x', future: 1 }]
    });
    expect(result.ok && result.catalogue.classes.map(c => c.class)).toEqual([
      'x'
    ]);
  });
});

describe('parseClass', () => {
  it('reads a subclass, which follows its class unless it says otherwise', () => {
    expect(
      parseClass({ class: 'tbl_df', represented: false, customized: true })
    ).toMatchObject({ represented: false, enabled: null, customized: true });
    expect(
      parseClass({ class: 'tbl_df', represented: false, enabled: false })
    ).toMatchObject({ enabled: false, customized: true });
  });
});

describe('parseMessage', () => {
  it('reads the state', () => {
    const message = parseMessage(sent.state);
    expect(message?.method).toBe('state');
    if (message?.method !== 'state') {
      return;
    }
    const df = message.classes.find(c => c.class === 'data.frame');
    expect(df?.customized).toBe(true);
    expect(df?.options[0].value).toBe(100);
    const tbl = message.classes.find(c => c.class === 'tbl_df');
    expect(tbl).toMatchObject({ represented: false, enabled: false });
  });

  it('reads answers, with the settings refused', () => {
    expect(
      parseMessage({
        method: 'set-result',
        request: 'r1',
        status: 'error',
        errors: [{ index: 1, message: 'no' }, { index: 'x' }]
      })
    ).toEqual({
      method: 'set-result',
      request: 'r1',
      status: 'error',
      errors: [{ index: 1, message: 'no' }]
    });
  });

  it('ignores messages it does not know', () => {
    expect(parseMessage({ method: 'other' })).toBeNull();
    expect(parseMessage({ method: 'state' })).toBeNull();
    expect(parseMessage(null)).toBeNull();
  });
});
