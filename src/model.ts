import { Signal } from '@lumino/signaling';
import type { ISignal } from '@lumino/signaling';

import { setRequest } from './protocol';
import type { ICatalogue, IClass, ISetting, ISettingError } from './protocol';

/** What the model needs of a comm: sending to the kernel. */
export interface ISender {
  send(data: Record<string, unknown>): void;
}

/** A kernel's catalogue, from its newest session comm. */
export interface IKernelDisplay {
  commId: string;
  catalogue: ICatalogue;
  /** Whether a change is waiting for the kernel's answer. */
  pending: boolean;
  /** What the kernel refused in the latest answer, plain text. */
  errors: string[];
}

interface IEntry {
  commId: string;
  sender: ISender;
  catalogue: ICatalogue;
  /** The settings of each request waiting for an answer. */
  pending: Map<string, ISetting[]>;
  errors: string[];
}

/**
 * The catalogue of each kernel, by kernel id. The newest session comm of a
 * kernel replaces it, and messages on earlier ones are ignored (PROTOCOL.md,
 * "Transport").
 */
export class DisplayModel {
  /** Emitted with the id of a kernel whose catalogue changed. */
  get changed(): ISignal<this, string> {
    return this._changed;
  }

  get(kernelId: string | null): IKernelDisplay | null {
    const entry = kernelId === null ? undefined : this._kernels.get(kernelId);
    return entry
      ? {
          commId: entry.commId,
          catalogue: entry.catalogue,
          pending: entry.pending.size > 0,
          errors: entry.errors
        }
      : null;
  }

  /** The kernels with a catalogue. */
  kernels(): string[] {
    return [...this._kernels.keys()];
  }

  /** A new session comm: its catalogue replaces the kernel's. */
  open(
    kernelId: string,
    commId: string,
    sender: ISender,
    catalogue: ICatalogue
  ): void {
    this._kernels.set(kernelId, {
      commId,
      sender,
      catalogue,
      pending: new Map(),
      errors: []
    });
    this._changed.emit(kernelId);
  }

  /** The kernel's state, on its newest comm. */
  state(kernelId: string, commId: string, classes: IClass[]): void {
    const entry = this._latest(kernelId, commId);
    if (!entry) {
      return;
    }
    entry.catalogue = { ...entry.catalogue, classes };
    this._changed.emit(kernelId);
  }

  /** The kernel answered a request. */
  answered(
    kernelId: string,
    commId: string,
    request: string | null,
    errors: ISettingError[]
  ): void {
    const entry = this._latest(kernelId, commId);
    if (!entry || request === null || !entry.pending.has(request)) {
      return;
    }
    const settings = entry.pending.get(request) ?? [];
    entry.pending.delete(request);
    entry.errors = errors.map(error => {
      const target = settings[error.index];
      const what = target?.class ?? target?.group;
      return what ? `${what}: ${error.message}` : error.message;
    });
    this._changed.emit(kernelId);
  }

  /** The kernel's comm closed: its catalogue is gone, if it was the newest. */
  close(kernelId: string, commId: string): void {
    if (this._latest(kernelId, commId)) {
      this.removeKernel(kernelId);
    }
  }

  /** The kernel restarted, died or shut down. */
  removeKernel(kernelId: string): void {
    if (this._kernels.delete(kernelId)) {
      this._changed.emit(kernelId);
    }
  }

  /**
   * Asks the kernel to change settings. Returns false if the kernel has no
   * catalogue. The panel changes when the kernel sends its state.
   */
  set(kernelId: string, settings: ISetting[]): boolean {
    const entry = this._kernels.get(kernelId);
    if (!entry || settings.length === 0) {
      return false;
    }
    const request = `r${++this._requests}`;
    entry.pending.set(request, settings);
    entry.errors = [];
    this._changed.emit(kernelId);
    try {
      entry.sender.send(setRequest(request, settings));
    } catch (reason) {
      entry.pending.delete(request);
      this._changed.emit(kernelId);
      throw reason;
    }
    return true;
  }

  private _latest(kernelId: string, commId: string): IEntry | undefined {
    const entry = this._kernels.get(kernelId);
    return entry?.commId === commId ? entry : undefined;
  }

  private readonly _kernels = new Map<string, IEntry>();
  private readonly _changed = new Signal<this, string>(this);
  private _requests = 0;
}
