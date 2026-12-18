/**
 * The display protocol, PROTOCOL.md. The kernel and this extension are
 * released separately: a change that an older side would misunderstand gets
 * a new version.
 */

/** The comm target the kernel opens its session comm to. */
export const COMM_TARGET = 'r-jupyter.display';

/** The versions of the protocol this extension speaks. */
export const PROTOCOL_VERSIONS = [1];

/** What gives a class a representation. */
export interface IProvider {
  name: string;
  /** The package it comes from, or ''. */
  package: string;
  /** What it offers, plain text, or ''. */
  description: string;
  /** The MIME types it adds to text/plain. */
  mimeTypes: string[];
}

/** An option of a class's representation. */
export interface IOption {
  name: string;
  /** Plain text, or ''. */
  description: string;
  /** "integer", "number", "string" or "boolean", or '' when unknown. */
  type: string;
  minimum: number | null;
  maximum: number | null;
  /** The values it can take, when they are few. */
  choices: unknown[] | null;
  /** Undefined when the kernel didn't say. */
  default: unknown;
  value: unknown;
}

/** A class of the catalogue. */
export interface IClass {
  class: string;
  /** False for a subclass that only has settings. */
  represented: boolean;
  /** The represented class a subclass follows, when the kernel knows it. */
  parent: string | null;
  group: string | null;
  optIn: boolean;
  /** Null for a subclass that follows its parent. */
  enabled: boolean | null;
  /** Whether it has settings of its own. */
  customized: boolean;
  /** The provider in use, or null. */
  provider: string | null;
  providers: IProvider[];
  options: IOption[];
}

/** What the kernel offers, and its settings. */
export interface ICatalogue {
  /** Identifies the kernel's process. */
  session: string;
  capabilities: string[];
  classes: IClass[];
}

/** A change of settings, for a class or a group (PROTOCOL.md, "set"). */
export interface ISetting {
  class?: string;
  group?: string;
  enabled?: boolean;
  provider?: string;
  options?: Record<string, unknown>;
  reset_options?: string[];
  reset?: boolean;
}

/** A setting the kernel refused. */
export interface ISettingError {
  /** Its index in the request's settings, from 0. */
  index: number;
  message: string;
}

/** What to do with the data of a comm_open. */
export type ParseResult =
  | { ok: true; catalogue: ICatalogue }
  | { ok: false; reason: 'unsupported-version' | 'invalid' };

/** A message the kernel sends on the session comm. */
export type CommMessage =
  | { method: 'state'; classes: IClass[] }
  | {
      method: 'set-result';
      request: string | null;
      status: string;
      errors: ISettingError[];
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function string(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function number(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((x): x is string => typeof x === 'string')
    : [];
}

/** The elements of an array that parse, the others ignored. */
function each<T>(value: unknown, parse: (x: unknown) => T | null): T[] {
  const out: T[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    const parsed = parse(item);
    if (parsed !== null) {
      out.push(parsed);
    }
  }
  return out;
}

function parseProvider(value: unknown): IProvider | null {
  if (!isRecord(value) || !string(value.name)) {
    return null;
  }
  return {
    name: value.name as string,
    package: string(value.package) ?? '',
    description: string(value.description) ?? '',
    mimeTypes: strings(value.mime_types)
  };
}

function parseOption(value: unknown): IOption | null {
  if (!isRecord(value) || !string(value.name)) {
    return null;
  }
  return {
    name: value.name as string,
    description: string(value.description) ?? '',
    type: string(value.type) ?? '',
    minimum: number(value.minimum),
    maximum: number(value.maximum),
    choices: Array.isArray(value.choices) ? value.choices : null,
    default: value.default ?? undefined,
    value: value.value ?? undefined
  };
}

/** Reads a class, or returns null for one that can't be shown. */
export function parseClass(value: unknown): IClass | null {
  if (!isRecord(value) || !string(value.class)) {
    return null;
  }
  const represented = value.represented !== false;
  return {
    class: value.class as string,
    represented,
    parent: string(value.parent),
    group: string(value.group),
    optIn: value.opt_in === true,
    enabled: typeof value.enabled === 'boolean' ? value.enabled : null,
    customized: value.customized === true || !represented,
    provider: string(value.provider),
    providers: each(value.providers, parseProvider),
    options: each(value.options, parseOption)
  };
}

function parseClasses(value: unknown): IClass[] | null {
  return Array.isArray(value) ? each(value, parseClass) : null;
}

/**
 * Reads the data the kernel opens the session comm with. Fields this
 * extension doesn't know are ignored, and so are classes it can't read.
 */
export function parseOpen(data: unknown): ParseResult {
  if (!isRecord(data)) {
    return { ok: false, reason: 'invalid' };
  }
  const { version } = data;
  if (typeof version !== 'number' || !PROTOCOL_VERSIONS.includes(version)) {
    return { ok: false, reason: 'unsupported-version' };
  }
  const session = string(data.session);
  const classes = parseClasses(data.classes);
  if (session === null || classes === null) {
    return { ok: false, reason: 'invalid' };
  }
  return {
    ok: true,
    catalogue: {
      session,
      capabilities: strings(data.capabilities),
      classes
    }
  };
}

/**
 * Reads a message the kernel sends, or returns null for one this extension
 * doesn't know, or an invalid one, which it ignores.
 */
export function parseMessage(data: unknown): CommMessage | null {
  if (!isRecord(data)) {
    return null;
  }
  switch (data.method) {
    case 'state': {
      const classes = parseClasses(data.classes);
      return classes === null ? null : { method: 'state', classes };
    }
    case 'set-result': {
      const status = string(data.status);
      if (status === null) {
        return null;
      }
      return {
        method: 'set-result',
        request: string(data.request),
        status,
        errors: each(data.errors, error =>
          isRecord(error) &&
          number(error.index) !== null &&
          string(error.message) !== null
            ? { index: error.index as number, message: error.message as string }
            : null
        )
      };
    }
    default:
      return null;
  }
}

/** The request that changes settings. */
export function setRequest(
  request: string,
  settings: ISetting[]
): Record<string, unknown> {
  return { method: 'set', request, settings };
}

/** The groups of the catalogue, in order, with their represented classes. */
export function groups(classes: IClass[]): Map<string, IClass[]> {
  const out = new Map<string, IClass[]>();
  for (const cls of classes) {
    if (!cls.represented) {
      continue;
    }
    const group = cls.group ?? cls.class;
    const members = out.get(group) ?? [];
    members.push(cls);
    out.set(group, members);
  }
  return out;
}
