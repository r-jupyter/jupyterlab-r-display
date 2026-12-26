import { expect, test } from '@jupyterlab/galata';
import type { IJupyterLabPageFixture } from '@jupyterlab/galata';

/**
 * The extension follows the protocol, not R. These tests run with R and
 * jupyter.display, in the xeus-r kernel:
 *
 *   DISPLAY_KERNEL=xr jlpm playwright test
 *
 * and, by default, with the Python kernel, which JupyterLab installs, and
 * plays the R package's part with a few lines over `comm`.
 */
const KERNEL = process.env.DISPLAY_KERNEL ?? 'python3';

/** The same steps, in each language. */
const CODE: Record<string, Record<Step, string>> = {
  python3: {
    setup: [
      'from comm import create_comm',
      'def option(name, default):',
      '    return {"name": name, "description": name, "type": "integer",',
      '            "minimum": 1, "default": default}',
      'classes = {c: {"class": c, "represented": True, "group": "tables",',
      '               "opt_in": True, "enabled": True, "provider": "table",',
      '               "providers": [{"name": "table", "package": "py",',
      '                              "description": "HTML table",',
      '                              "mime_types": ["text/html"]}]}',
      '           for c in ["data.frame", "matrix"]}',
      'enabled, options = {}, {}',
      'def catalogue():',
      '    out = []',
      '    for c, entry in classes.items():',
      '        own = options.get(c, {})',
      '        out.append({**entry,',
      '            "enabled": enabled.get(c, True),',
      '            "customized": c in enabled or bool(own)',
      '                or entry["provider"] != "table",',
      '            "options": [{**option(n, d), "value": own.get(n, d)}',
      '                        for n, d in [("max_rows", 60), ("max_cols", 20)]]})',
      '    return out',
      'def apply(s):',
      '    c = s["class"]',
      '    if s.get("reset"):',
      '        enabled.pop(c, None); options.pop(c, None)',
      '        classes[c]["provider"] = "table"',
      '    if "provider" in s:',
      '        classes[c]["provider"] = s["provider"]',
      '    if "enabled" in s:',
      '        enabled[c] = s["enabled"]',
      '    for n in s.get("reset_options", []):',
      '        options.get(c, {}).pop(n, None)',
      '    options.setdefault(c, {}).update(s.get("options", {}))',
      'def on_msg(msg):',
      '    data = msg["content"]["data"]',
      '    if data.get("method") == "set":',
      '        for s in data["settings"]:',
      '            apply(s)',
      '        comm.send({"method": "set-result", "request": data["request"],',
      '                   "status": "ok"})',
      '        comm.send({"method": "state", "classes": catalogue()})',
      'comm = create_comm(target_name="r-jupyter.display",',
      '                   data={"version": 1, "session": "py",',
      '                         "capabilities": [], "classes": catalogue()})',
      'comm.on_msg(on_msg)'
    ].join('\n'),
    code: [
      'enabled["data.frame"] = False',
      'comm.send({"method": "state", "classes": catalogue()})'
    ].join('\n'),
    provide: [
      'classes["matrix"]["providers"].append(',
      '    {"name": "colored", "package": "", "description": "Colored cells",',
      '     "mime_types": ["text/html"]})',
      'comm.send({"method": "state", "classes": catalogue()})'
    ].join('\n'),
    show: 'print(classes["matrix"]["provider"])'
  },
  xr: {
    setup: 'library(jupyter.display)',
    code: 'display_disable("data.frame")',
    provide: [
      'display_provide(',
      '  "matrix",',
      '  name = "colored",',
      '  description = "Colored cells",',
      '  mime_bundle = function(x, mimetypes, ...) {',
      '    list(data = list("text/html" = "<b>colored</b>"))',
      '  }',
      ')'
    ].join('\n'),
    show: 'diag(2)'
  }
};

type Step = 'setup' | 'code' | 'provide' | 'show';
const STEPS: Step[] = ['setup', 'code', 'provide', 'show'];

const code = CODE[KERNEL];

const panel = (page: IJupyterLabPageFixture) =>
  page.locator('#r-jupyter-display');
const item = (page: IJupyterLabPageFixture, cls: string) =>
  panel(page).locator(`.jp-r-DisplayClass[data-class="${cls}"]`);
const enabled = (page: IJupyterLabPageFixture, cls: string) =>
  item(page, cls).locator('.jp-r-DisplayClass-enabled');
const option = (page: IJupyterLabPageFixture, cls: string, name: string) =>
  item(page, cls).locator(`[data-option="${name}"] input`);

/** The cells of the current notebook. */
const cells = (page: IJupyterLabPageFixture) =>
  page.locator('.jp-NotebookPanel:not(.lm-mod-hidden) .jp-Cell');

/** Opens a notebook with a cell for each step, on a new kernel. */
async function openNotebook(page: IJupyterLabPageFixture, tmpPath: string) {
  const notebook = {
    cells: STEPS.map(step => ({
      cell_type: 'code',
      execution_count: null,
      metadata: {},
      outputs: [],
      source: code[step]
    })),
    metadata: { kernelspec: { name: KERNEL, display_name: KERNEL } },
    nbformat: 4,
    nbformat_minor: 5
  };
  const name = 'display.ipynb';
  await page.contents.uploadContent(
    JSON.stringify(notebook),
    'text',
    `${tmpPath}/${name}`
  );
  await page.notebook.openByPath(`${tmpPath}/${name}`);
  await page.notebook.activate(name);
}

/** Runs the cell of a step, and waits for it. */
async function run(page: IJupyterLabPageFixture, step: Step) {
  const index = STEPS.indexOf(step);
  await page.notebook.selectCells(index);
  await page.keyboard.press('Control+Enter');
  await expect(cells(page).nth(index).locator('.jp-InputPrompt')).toHaveText(
    /^\[\d+\]:$/,
    { timeout: 60000 }
  );
}

test.use({ autoGoto: true });

test('show representations, and change them from the panel and in code', async ({
  page,
  tmpPath
}) => {
  test.setTimeout(240000);
  await openNotebook(page, tmpPath);
  await page.evaluate(() => {
    (window as any).jupyterapp.shell.activateById('r-jupyter-display');
  });
  await expect(panel(page)).toContainText('No representations to show');

  await run(page, 'setup');
  await expect(item(page, 'data.frame')).toBeVisible();
  await expect(enabled(page, 'matrix')).toBeChecked();
  await expect(option(page, 'data.frame', 'max_rows')).toHaveValue('60');

  // From the panel: the kernel applies, and sends its state back.
  await enabled(page, 'matrix').uncheck();
  await expect(item(page, 'matrix')).toHaveClass(/jp-mod-off/);
  await expect(enabled(page, 'matrix')).not.toBeChecked();
  await expect(
    item(page, 'matrix').locator('.jp-r-DisplayClass-reset')
  ).toBeVisible();

  await option(page, 'data.frame', 'max_rows').fill('100');
  await option(page, 'data.frame', 'max_rows').press('Enter');
  await expect(item(page, 'data.frame')).toContainText('default 60');
  await expect(option(page, 'data.frame', 'max_rows')).toHaveValue('100');

  await item(page, 'matrix').locator('.jp-r-DisplayClass-reset').click();
  await expect(enabled(page, 'matrix')).toBeChecked();
  await expect(
    item(page, 'matrix').locator('.jp-r-DisplayClass-reset')
  ).toHaveCount(0);

  // In code: the panel follows.
  await run(page, 'code');
  await expect(enabled(page, 'data.frame')).not.toBeChecked();
});

test('choose among the providers of a class', async ({ page, tmpPath }) => {
  test.setTimeout(240000);
  await openNotebook(page, tmpPath);
  await page.evaluate(() => {
    (window as any).jupyterapp.shell.activateById('r-jupyter-display');
  });
  await run(page, 'setup');
  const providers = item(page, 'matrix').locator(
    '.jp-r-DisplayClass-providers'
  );
  await expect(item(page, 'matrix')).toBeVisible();
  await expect(providers).toHaveCount(0);

  // Provided in code: the panel offers it, and the kernel's choice stays.
  await run(page, 'provide');
  await expect(providers).toHaveValue('table');

  // Chosen in the panel: values show with it.
  await providers.selectOption('colored');
  await expect(item(page, 'matrix')).toContainText('Colored cells');
  await expect(providers).toHaveValue('colored');
  await expect(providers).toBeEnabled();
  await run(page, 'show');
  await expect(
    cells(page).nth(STEPS.indexOf('show')).locator('.jp-OutputArea-output')
  ).toContainText('colored');

  await item(page, 'matrix').locator('.jp-r-DisplayClass-reset').click();
  await expect(providers).toHaveValue('table');
});

test('the panel comes back when the page reloads or the kernel restarts', async ({
  page,
  tmpPath
}) => {
  test.skip(KERNEL !== 'xr', 'the Python kernel hears of no frontend');
  test.setTimeout(60000);
  const activate = () =>
    page.evaluate(() => {
      (window as any).jupyterapp.shell.activateById('r-jupyter-display');
    });
  await openNotebook(page, tmpPath);
  await activate();
  await run(page, 'setup');
  await run(page, 'code');
  await expect(enabled(page, 'data.frame')).not.toBeChecked();

  // The same kernel hears of a new page, and sends its state.
  await page.notebook.save();
  await page.reload({ waitForIsReady: false });
  await page.notebook.openByPath(`${tmpPath}/display.ipynb`);
  await page.notebook.activate('display.ipynb');
  await activate();
  await expect(enabled(page, 'data.frame')).not.toBeChecked({
    timeout: 20000
  });

  // A new process forgets, and hears again before the first cell.
  // Galata answers requests about kernels itself, and a restart fails.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.evaluate(async () => {
    const widget = (window as any).jupyterapp.shell.currentWidget;
    await widget.sessionContext.session.kernel.restart();
  });
  await expect(panel(page)).toContainText('No representations to show');
  await run(page, 'setup');
  await expect(enabled(page, 'data.frame')).toBeChecked();
});
