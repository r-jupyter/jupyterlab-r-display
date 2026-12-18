import type { JupyterFrontEnd } from '@jupyterlab/application';
import type { ISessionContext } from '@jupyterlab/apputils';
import { Signal } from '@lumino/signaling';
import type { ISignal } from '@lumino/signaling';
import type { Widget } from '@lumino/widgets';

/** The session context of a widget, if it has one, as notebooks do. */
function sessionContextOf(widget: Widget | null): ISessionContext | null {
  const context = (widget as { sessionContext?: ISessionContext } | null)
    ?.sessionContext;
  return context?.kernelChanged !== undefined ? context : null;
}

/**
 * The kernel of the current widget of the shell: a notebook, a console, or
 * any other widget with a session context. The panel shows that kernel's
 * catalogue.
 */
export class CurrentKernel {
  constructor(shell: JupyterFrontEnd.IShell) {
    this._shell = shell;
    shell.currentChanged?.connect(this._onCurrentChanged, this);
    this._onCurrentChanged();
  }

  /** The id of the current widget's kernel, or null. */
  get id(): string | null {
    return this._id;
  }

  /** Emitted when the current widget's kernel changes. */
  get changed(): ISignal<this, void> {
    return this._changed;
  }

  private _onCurrentChanged(): void {
    const context = sessionContextOf(this._shell.currentWidget);
    if (context !== this._context) {
      this._context?.kernelChanged.disconnect(this._refresh, this);
      this._context = context;
      this._context?.kernelChanged.connect(this._refresh, this);
    }
    this._refresh();
  }

  private _refresh(): void {
    const id = this._context?.session?.kernel?.id ?? null;
    if (id !== this._id) {
      this._id = id;
      this._changed.emit();
    }
  }

  private readonly _shell: JupyterFrontEnd.IShell;
  private readonly _changed = new Signal<this, void>(this);
  private _context: ISessionContext | null = null;
  private _id: string | null = null;
}
