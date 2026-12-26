# The display protocol

> [!NOTE]
> A draft, for discussion in
> [r-jupyter/roadmap#24](https://github.com/r-jupyter/roadmap/issues/24).
> jupyter.display and this extension implement the session comm.

How a Jupyter kernel tells the frontend which representations it can give
values, and how the frontend changes them: for one output, for every value
of a class, and for the session. This document is the contract between
kernels and the frontends that implement it, starting with this JupyterLab
extension. They are released separately.

The protocol knows no language: it is made of
[comm](https://jupyter-client.readthedocs.io/en/latest/messaging.html#custom-messages)
messages with JSON data, and of the metadata of outputs. The R package
[jupyter.display](https://github.com/r-jupyter/jupyter.display) speaks it.
It says what can be chosen, not how to show the choice.

## The extension is optional

What the protocol adds is informative: it shows the choices a kernel offers,
and makes them from the frontend. Every choice can also be made in code,
such as with jupyter.display's `display_use()`, `display_disable()` and
`display_options()`. So:

- **Outputs never depend on the protocol.** They are standard MIME types,
  complete without it, in any frontend.
- **The kernel behaves the same** whether a frontend speaks the protocol or
  not. It opens the session comm only when one does, and code never waits
  for it.
- **A frontend without it is not missing anything that matters.** Tools
  that check a notebook's setup, such as `jupyter::jupyter_sitrep()`, report
  the feature as working, and may mention the extension, never as an error.

## Terms

- A **class** is a kind of value the kernel represents, such as R's
  `data.frame`. A **subclass**, such as `tbl_df`, follows its class unless
  it has settings of its own.
- A **provider** gives a class a representation, such as an HTML table, or
  an interactive one. A class has one or more providers, and uses one of
  them. Each has a name, unique for its class, and a description of what it
  offers.
- A **group** is a name for classes represented the same way, such as
  `tables` for `data.frame` and `matrix`, so that they are set together.
- **Settings** are, for a class: whether it is represented (`enabled`), the
  provider it uses, and the values of its options, such as `max_rows`.

## Transport

The kernel opens one comm to the target `r-jupyter.display`: the **session
comm**. It carries the catalogue of classes and providers from the kernel,
and the user's choices from the frontend. Both sides send messages on it.

- **The kernel opens it**, so it needs no comm target of its own: once
  jupyter.display is loaded, and again when a frontend announces the
  protocol (below). A new session comm replaces the previous one: the
  kernel closes the old one, and the frontend uses the newest.
- **The kernel never waits for the frontend.** Code never blocks on a reply.
  Messages from the frontend are handled when the kernel handles comm
  messages, which may be after the cell that runs.
- **Every frontend connected to the kernel** receives the comm and the
  kernel's messages. A change made in one frontend reaches the others
  through the kernel's `state` message.
- **No cell output** is made by the comm. Outputs carry metadata (below),
  and change through the standard `update_display_data` message.

## Discovery and versions

A frontend announces the protocol, by the
[frontend capabilities protocol](https://github.com/r-jupyter/jupyterlab-frontend-capabilities/blob/main/PROTOCOL.md),
under the name of its comm target, `r-jupyter.display`, with the versions it
speaks. jupyterlab-r-display does it itself, for each kernel it connects to. The kernel opens the
session comm with the highest version both speak, and doesn't open one when
there is none, or when no frontend announced the protocol: without the
extension, outputs are what they always were.

A frontend that doesn't know the version of a session comm closes it with
`{"reason": "unsupported-version", "versions": [...]}`, the versions it
speaks.

Fields a side doesn't know are ignored, so adding an optional field doesn't
need a new version. A change that an older side would misunderstand does.

A field is absent or has a value: the protocol never gives `null` a
meaning, and a side may read `null` as absent. Kernels may read JSON with
simplification, as xeus-r reads comm messages with jsonlite, so that an
array of objects arrives as a table.

## Version 1

### Opening the session comm

The kernel opens the comm with the catalogue and the current settings:

```json
{
  "version": 1,
  "session": "8d3f1c2a",
  "capabilities": ["render"],
  "classes": [
    {
      "class": "data.frame",
      "group": "tables",
      "represented": true,
      "opt_in": true,
      "enabled": true,
      "customized": true,
      "provider": "table",
      "providers": [
        {
          "name": "table",
          "package": "jupyter.display",
          "description": "HTML table, with the dimensions and column types; the first and last rows and columns of large ones",
          "mime_types": ["text/html"]
        },
        {
          "name": "reactable",
          "package": "reactable.display",
          "description": "Interactive table: sort, filter and page through the rows",
          "mime_types": ["text/html"]
        }
      ],
      "options": [
        {
          "name": "max_rows",
          "description": "The most rows a table shows",
          "type": "integer",
          "minimum": 1,
          "default": 60,
          "value": 100
        }
      ]
    },
    {
      "class": "tbl_df",
      "parent": "data.frame",
      "represented": false,
      "customized": true,
      "enabled": false
    }
  ]
}
```

| Field          | Type             | Meaning                                                                                                                                        |
| -------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`      | integer          | The protocol version, `1`.                                                                                                                     |
| `session`      | string           | Identifies the kernel's process: it changes when the kernel restarts. Outputs carry it (below).                                                |
| `capabilities` | array of strings | What the kernel can do beyond settings. `"render"`: it can change one output (below), which needs display ids, and the values of outputs kept. |
| `classes`      | array            | The classes represented, and the subclasses that have settings of their own.                                                                   |
| `kept`         | object           | Optional, with `"render"`: how many outputs the kernel keeps the values of, `{"outputs": 50}` (see "Rendering an output again").               |

Each class:

| Field         | Type    | Meaning                                                                                                                                                                                                                            |
| ------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `class`       | string  | The class.                                                                                                                                                                                                                         |
| `represented` | boolean | `true` for a class the kernel has providers for; `false` for a subclass that only has settings.                                                                                                                                    |
| `parent`      | string  | Optional, for a subclass: the represented class it follows, when the kernel knows it.                                                                                                                                              |
| `group`       | string  | Optional: the class's group.                                                                                                                                                                                                       |
| `opt_in`      | boolean | Optional: whether, without settings, the class is represented only when the user asked for it, such as by attaching jupyter.display.                                                                                               |
| `enabled`     | boolean | Optional for a subclass: whether values of the class get their representation, or text only. Absent when the subclass follows its parent.                                                                                          |
| `customized`  | boolean | Whether the class has settings of its own, which a `reset` drops. Always `true` for a subclass listed.                                                                                                                             |
| `provider`    | string  | Optional for a subclass: the name of the provider in use.                                                                                                                                                                          |
| `providers`   | array   | For a represented class: its providers, with `name`, `package`, `description` (plain text, one sentence) and `mime_types`, those it adds to `text/plain`.                                                                          |
| `options`     | array   | Optional: the class's options, with `name`, `description`, `type` (`"integer"`, `"number"`, `"string"`, `"boolean"`), `minimum`, `maximum`, `choices`, `default` and `value`, the current one. For a subclass, only those it sets. |

A frontend shows the catalogue as it is: it never infers providers or
options.

### The kernel's state

When settings change, in code or through the frontend, or a provider is
registered, the kernel sends the catalogue again on the session comm:

```json
{ "method": "state", "classes": [ ... ] }
```

`classes` is the whole catalogue, as in the opening. It is the truth: a
frontend replaces what it shows with it.

### Changing settings

The frontend asks the kernel to change settings:

```json
{
  "method": "set",
  "request": "a91",
  "settings": [
    { "class": "data.frame", "provider": "reactable" },
    { "class": "matrix", "enabled": false },
    { "class": "data.frame", "options": { "max_rows": 200 } },
    { "class": "data.frame", "reset_options": ["max_cols"] },
    { "group": "tags", "enabled": false },
    { "class": "tbl_df", "reset": true }
  ]
}
```

Each setting names a `class`, which may be a subclass the catalogue doesn't
list yet, or a `group`, and any of:

| Field           | Type             | Meaning                                                              |
| --------------- | ---------------- | -------------------------------------------------------------------- |
| `enabled`       | boolean          | Represent the class, or text only.                                   |
| `provider`      | string           | Use this provider.                                                   |
| `options`       | object           | Option values, by name.                                              |
| `reset_options` | array of strings | Options that go back to their default, applied before `options`.     |
| `reset`         | boolean          | `true`: drop the class's settings, before applying the other fields. |

The kernel applies them in order, then answers on the session comm:

```json
{ "method": "set-result", "request": "a91", "status": "ok" }
```

or, for settings it refuses, such as an unknown provider or an option out of
range, `"status": "error"` with `"errors": [{"index": 1, "message": "..."}]`,
the indices of the refused settings in `settings`, from 0, and plain text
messages. A refused setting changes nothing.
The others are applied. A `state` message follows either way.

`request` is chosen by the frontend, and only returned.

The kernel applies settings as the code of the session does, such as
jupyter.display's `display_use()`, `display_disable()` and
`display_options()`: the last change wins, whether it came from code or from
the frontend. Values shown already keep their representation, unless the
frontend asks to render them again.

### Settings kept by the frontend

A frontend may keep settings across sessions, such as in JupyterLab's
settings. It sends them in a `set` message when it receives a session comm
whose `session` it hasn't seen, with `"source": "frontend-settings"`, so that
the kernel can tell them from a choice made now. They then apply as any
other, and code that runs later wins over them.

### Outputs

The kernel gives the outputs it represents metadata, at the top level of
the bundle's `metadata`, under `r-jupyter.display`:

```json
{
  "data": { "text/plain": "...", "text/html": "<table ...>" },
  "metadata": {
    "r-jupyter.display": {
      "version": 1,
      "session": "8d3f1c2a",
      "output": "o17",
      "class": "tbl_df",
      "classes": ["tbl_df", "tbl", "data.frame"],
      "represented_as": "data.frame",
      "provider": "table"
    }
  },
  "transient": { "display_id": "r-jupyter.display/8d3f1c2a/o17" }
}
```

| Field            | Type             | Meaning                                                                                        |
| ---------------- | ---------------- | ---------------------------------------------------------------------------------------------- |
| `version`        | integer          | The protocol version.                                                                          |
| `session`        | string           | The session comm's `session` when the output was made.                                         |
| `output`         | string           | The output's id, unique in its session, chosen by the kernel.                                  |
| `class`          | string           | The value's most specific class.                                                               |
| `classes`        | array of strings | All its classes, most specific first, so that the frontend can offer settings for any of them. |
| `represented_as` | string           | The represented class whose providers apply.                                                   |
| `provider`       | string           | The provider that made the output, or `"text"` for text only.                                  |

With the capability `"render"`, the output has a display id, in
`transient`, so that the kernel can change it in place. Outputs are saved
with the notebook, and their metadata with them: a frontend only offers to
change an output whose `session` is the current one.

### Rendering an output again

With the capability `"render"`, the frontend asks the kernel to represent
the value of an output again, with another provider, or as text:

```json
{
  "method": "render",
  "request": "b12",
  "output": "o17",
  "provider": "reactable"
}
```

`provider` is a provider of the output's `represented_as` class, or
`"text"`. The kernel renders the value it kept for the output, and updates
the output with an `update_display_data` message on its display id, with new
metadata. It then answers:

```json
{ "method": "render-result", "request": "b12", "status": "ok" }
```

or `"status": "gone"`, when it no longer has the value, or `"error"`, with a
plain text `message`. This changes one output only: the settings of the
class are unchanged.

The kernel keeps the values of recent outputs, as many as `kept.outputs` in
the opening says. A frontend may offer to change only the outputs it
expects the kernel to have, and must handle `"gone"`.

## Lifecycle

- **Scope.** The settings belong to the kernel's process. A restarted
  kernel starts with its defaults, and a new `session`.
- **Closing the session comm**, by either side, ends the protocol for that
  comm. A frontend without the extension closes it at once: the kernel
  ignores that, as other frontends may use it.
- **Pages opened later** announce the protocol, and the kernel opens a new
  session comm, which all frontends use from then on.
- **Outputs of an earlier session**, in a saved notebook, are shown as they
  are, without the controls that change them.

## Open questions

- **The last value of a cell** is an `execute_result`. The messaging
  specification gives a display id to `display_data`; whether frontends
  update an `execute_result` by its display id is to be checked, in
  JupyterLab first. Otherwise the kernel shows represented values as
  `display_data`, or `"render"` changes earlier outputs only.
- **The metadata's place**: at the top level of `metadata`, which frontends
  pass on as it is, or under the MIME type, as `isolated` is.
- **Settings of a group** in `set`: sent as a group, or as its classes,
  which the catalogue lists.
- **How many values to keep**, and whether large ones count more.

## Planned

Not part of version 1, and subject to change: providers whose
representation is served by the frontend, with rows sent on demand over a
comm of their own, for large tables; a description of each MIME type a
provider gives; and settings for other kinds of values than classes.

## In jupyter.display

[r-jupyter/jupyter.display#5](https://github.com/r-jupyter/jupyter.display/pull/5)
speaks the session comm: the catalogue, `state` and `set`. Its own providers
are named after their representation, such as `"table"`, and other packages
add theirs with `display_provide()`
([r-jupyter/jupyter.display#4](https://github.com/r-jupyter/jupyter.display/issues/4)).
Still to come:

- Output metadata, and `"render"`: output ids, a bounded cache of the values
  shown, and display ids,
  [r-jupyter/hera#19](https://github.com/r-jupyter/hera/issues/19).
