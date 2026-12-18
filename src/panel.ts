import { Signal } from '@lumino/signaling';
import { Widget } from '@lumino/widgets';

import type { CurrentKernel } from './jupyterlab';
import type { DisplayModel } from './model';
import { groups } from './protocol';
import type { IClass, IOption, IProvider, ISetting } from './protocol';

/** What the panel does with a change: asks the current kernel. */
export type ApplySettings = (kernelId: string, settings: ISetting[]) => void;

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function button(
  className: string,
  text: string,
  title: string,
  disabled: boolean,
  onClick: () => void
): HTMLButtonElement {
  const node = element('button', `jp-Button jp-mod-minimal ${className}`, text);
  node.type = 'button';
  node.title = title;
  node.disabled = disabled;
  node.addEventListener('click', onClick);
  return node;
}

/** An R string literal. */
function rString(x: string): string {
  return JSON.stringify(x);
}

/** How a value of an option reads. */
export function formatValue(value: unknown): string {
  if (value === undefined) {
    return '';
  }
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/**
 * The value of an option from what was typed: undefined for nothing typed,
 * which gives it its default again, null for a value that isn't one.
 */
export function readValue(option: IOption, text: string): unknown {
  const trimmed = text.trim();
  if (trimmed === '') {
    return undefined;
  }
  switch (option.type) {
    case 'integer':
    case 'number': {
      const value = Number(trimmed);
      if (
        !Number.isFinite(value) ||
        (option.type === 'integer' && !Number.isInteger(value))
      ) {
        return null;
      }
      return value;
    }
    case 'boolean':
      return trimmed === 'true' ? true : trimmed === 'false' ? false : null;
    default:
      return trimmed;
  }
}

/**
 * The representations of the current widget's kernel: the classes it
 * represents, how, and their settings, which the panel changes. What it
 * shows is the kernel's: it changes when the kernel sends its state.
 */
export class DisplayPanel extends Widget {
  constructor(
    private readonly _model: DisplayModel,
    private readonly _current: CurrentKernel,
    private readonly _apply: ApplySettings
  ) {
    super();
    this.addClass('jp-r-DisplayPanel');
    _model.changed.connect(this._onModelChanged, this);
    _current.changed.connect(this.render, this);
    this.render();
  }

  dispose(): void {
    Signal.clearData(this);
    super.dispose();
  }

  private _onModelChanged(_: DisplayModel, kernelId: string): void {
    if (kernelId === this._current.id) {
      this.render();
    }
  }

  /** Renders the current kernel's catalogue again. */
  render(): void {
    const node = this.node;
    node.replaceChildren();
    node.appendChild(element('h2', 'jp-r-DisplayPanel-title', 'Display'));

    const kernelId = this._current.id;
    const display = this._model.get(kernelId);
    if (kernelId === null || display === null) {
      node.appendChild(
        this._message(
          'No representations to show for this kernel. In an R notebook, ' +
            'jupyter.display shares them once it is loaded, as by ' +
            'library(jupyter).'
        )
      );
      return;
    }
    node.appendChild(
      this._message(
        'How R shows values in this notebook, for this session. Code can ' +
          'make the same choices, with the display_*() functions of ' +
          'jupyter.display.'
      )
    );
    if (display.errors.length > 0) {
      const errors = element('ul', 'jp-r-DisplayPanel-errors');
      for (const error of display.errors) {
        errors.appendChild(element('li', 'jp-r-DisplayPanel-error', error));
      }
      node.appendChild(errors);
    }

    const apply = (settings: ISetting[]) => this._apply(kernelId, settings);
    const { classes } = display.catalogue;
    for (const [group, members] of groups(classes)) {
      const section = element('section', 'jp-r-DisplayGroup');
      section.dataset.group = group;
      section.appendChild(element('h3', 'jp-r-DisplayPanel-subtitle', group));
      const list = element('ul', 'jp-r-DisplayPanel-list');
      for (const cls of members) {
        list.appendChild(this._class(cls, display.pending, apply));
      }
      section.appendChild(list);
      node.appendChild(section);
    }

    const subclasses = classes.filter(cls => !cls.represented);
    if (subclasses.length > 0) {
      const section = element('section', 'jp-r-DisplayGroup');
      section.appendChild(
        element('h3', 'jp-r-DisplayPanel-subtitle', 'Subclasses')
      );
      section.appendChild(
        this._message(
          'Classes with settings of their own. Others follow their class.'
        )
      );
      const list = element('ul', 'jp-r-DisplayPanel-list');
      for (const cls of subclasses) {
        list.appendChild(this._subclass(cls, display.pending, apply));
      }
      section.appendChild(list);
      node.appendChild(section);
    }
  }

  private _message(text: string): HTMLParagraphElement {
    return element('p', 'jp-r-DisplayPanel-message', text);
  }

  /** A represented class: its switch, provider and options. */
  private _class(
    cls: IClass,
    pending: boolean,
    apply: (settings: ISetting[]) => void
  ): HTMLLIElement {
    const item = element('li', 'jp-r-DisplayClass');
    item.dataset.class = cls.class;
    const enabled = cls.enabled !== false;
    item.classList.toggle('jp-mod-off', !enabled);

    const header = element('div', 'jp-r-DisplayClass-header');
    const label = element('label', 'jp-r-DisplayClass-switch');
    const checkbox = element('input', 'jp-r-DisplayClass-enabled');
    checkbox.type = 'checkbox';
    checkbox.checked = enabled;
    checkbox.disabled = pending;
    const call = enabled ? 'display_disable' : 'display_enable';
    label.title = `${enabled ? 'Show as text' : 'Represent'}: ${call}(${rString(cls.class)})`;
    checkbox.addEventListener('change', () =>
      apply([{ class: cls.class, enabled: checkbox.checked }])
    );
    label.append(
      checkbox,
      element('code', 'jp-r-DisplayClass-name', cls.class)
    );
    header.appendChild(label);
    if (cls.optIn && !cls.customized) {
      const optIn = element('span', 'jp-r-DisplayClass-badge', 'opt-in');
      optIn.title =
        'Represented while jupyter.display is attached, unless turned on ' +
        'or off here';
      header.appendChild(optIn);
    }
    if (cls.customized) {
      header.appendChild(this._reset(cls, pending, apply));
    }
    item.appendChild(header);

    item.appendChild(this._providers(cls, pending, apply));
    if (cls.options.length > 0) {
      const options = element('div', 'jp-r-DisplayClass-options');
      for (const option of cls.options) {
        options.appendChild(this._option(cls, option, pending, apply));
      }
      item.appendChild(options);
    }
    return item;
  }

  /** A subclass with settings of its own. */
  private _subclass(
    cls: IClass,
    pending: boolean,
    apply: (settings: ISetting[]) => void
  ): HTMLLIElement {
    const item = element('li', 'jp-r-DisplayClass jp-mod-subclass');
    item.dataset.class = cls.class;
    const header = element('div', 'jp-r-DisplayClass-header');
    header.appendChild(element('code', 'jp-r-DisplayClass-name', cls.class));
    const state =
      cls.enabled === null
        ? `follows ${cls.parent ?? 'its class'}`
        : cls.enabled
          ? 'represented'
          : 'text only';
    header.appendChild(element('span', 'jp-r-DisplayClass-state', state));
    header.appendChild(this._reset(cls, pending, apply));
    item.appendChild(header);
    if (cls.options.length > 0) {
      const options = element('div', 'jp-r-DisplayClass-options');
      for (const option of cls.options) {
        options.appendChild(this._option(cls, option, pending, apply));
      }
      item.appendChild(options);
    }
    return item;
  }

  private _reset(
    cls: IClass,
    pending: boolean,
    apply: (settings: ISetting[]) => void
  ): HTMLButtonElement {
    return button(
      'jp-r-DisplayClass-reset',
      'Reset',
      `Drop the settings of ${cls.class}: display_reset(${rString(cls.class)}), ` +
        'and its options back to their defaults',
      pending,
      () => apply([{ class: cls.class, reset: true }])
    );
  }

  /** The provider in use, and a choice when there are several. */
  private _providers(
    cls: IClass,
    pending: boolean,
    apply: (settings: ISetting[]) => void
  ): HTMLElement {
    const node = element('div', 'jp-r-DisplayClass-provider');
    const current =
      cls.providers.find(p => p.name === cls.provider) ?? cls.providers[0];
    if (cls.providers.length > 1) {
      const select = element('select', 'jp-r-DisplayClass-providers');
      select.disabled = pending;
      for (const provider of cls.providers) {
        const option = element('option', '', providerLabel(provider));
        option.value = provider.name;
        option.selected = provider === current;
        select.appendChild(option);
      }
      select.addEventListener('change', () =>
        apply([{ class: cls.class, provider: select.value }])
      );
      node.appendChild(select);
    } else if (current) {
      node.appendChild(
        element(
          'span',
          'jp-r-DisplayClass-providerName',
          providerLabel(current)
        )
      );
    }
    if (current?.description) {
      node.appendChild(
        element('p', 'jp-r-DisplayClass-description', current.description)
      );
    }
    return node;
  }

  /** An option: its value, which an input changes. */
  private _option(
    cls: IClass,
    option: IOption,
    pending: boolean,
    apply: (settings: ISetting[]) => void
  ): HTMLElement {
    const row = element('label', 'jp-r-DisplayOption');
    row.dataset.option = option.name;
    const name = element('span', 'jp-r-DisplayOption-name', option.name);
    row.title = option.description || option.name;
    row.appendChild(name);

    const input = element('input', 'jp-mod-styled jp-r-DisplayOption-value');
    const numeric = option.type === 'integer' || option.type === 'number';
    input.type = numeric ? 'number' : 'text';
    if (numeric) {
      if (option.minimum !== null) {
        input.min = String(option.minimum);
      }
      if (option.maximum !== null) {
        input.max = String(option.maximum);
      }
      input.step = option.type === 'integer' ? '1' : 'any';
    }
    input.value = formatValue(option.value);
    if (option.default !== undefined) {
      input.placeholder = formatValue(option.default);
    }
    input.disabled = pending;
    input.setAttribute('aria-label', option.description || option.name);
    input.addEventListener('change', () => {
      const value = readValue(option, input.value);
      if (value === null) {
        input.value = formatValue(option.value);
        return;
      }
      apply([
        value === undefined
          ? { class: cls.class, reset_options: [option.name] }
          : { class: cls.class, options: { [option.name]: value } }
      ]);
    });
    row.appendChild(input);
    if (
      option.default !== undefined &&
      formatValue(option.default) !== formatValue(option.value)
    ) {
      row.appendChild(
        element(
          'span',
          'jp-r-DisplayOption-default',
          `default ${formatValue(option.default)}`
        )
      );
    }
    return row;
  }
}

function providerLabel(provider: IProvider): string {
  const types = provider.mimeTypes.join(', ');
  return types ? `${provider.name} (${types})` : provider.name;
}
