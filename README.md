# jupyterlab-r-display

A JupyterLab extension to choose how R values are shown in notebooks of the
[xeus-r](https://github.com/jupyter-xeus/xeus-r) kernel: a panel turns
representations on or off, such as data frames as tables, chooses among those
that packages provide, and sets their options.

## Use

With R and
[jupyter.display](https://paon.science/jupyter.display/), attached with
`library(jupyter.display)`, the **Display** panel, in the right area, shows the
classes the kernel represents, by group: their switch, the provider in use
and what it does, and their options, such as `max_rows`. Subclasses with
settings of their own, such as `tbl_df` after `display_disable("tbl_df")`,
are listed too.

Changes apply to the kernel of the current notebook or console, for its
session, as the `display_*()` functions would: a checkbox turns a class on
or off, a list chooses among providers when there are several, an option takes
a value or, emptied, its default again, and **Reset** drops a class's settings. Changes made in code show in the panel
after the cell runs.

The extension is optional: outputs are the same without it.

## Install

It needs JupyterLab 4, and the xeus-r kernel, 1.0.0 or later, with the R package
jupyter.display, 0.1.0 or later.

It is on conda-forge, and brings the kernel and jupyter.display with it. With
[Pixi](https://pixi.sh), in a project that uses conda-forge:

```sh
pixi add jupyterlab jupyterlab-r-display
```

or with conda or mamba:

```sh
conda install -c conda-forge jupyterlab jupyterlab-r-display
```

See [CONTRIBUTING.md](CONTRIBUTING.md) to build it.

## Why

[jupyter.display](https://github.com/r-jupyter/jupyter.display) represents
everyday R values in standard MIME types: data frames and matrices as HTML
tables, htmltools tags as HTML. JupyterLab renders them without an
extension. The choices that come with them are made in R:

- representations turned on or off, by class or group:
  `display_disable("matrix")`, `display_disable(group = "tags")`;
- their options: `display_options(group = "tables", max_rows = 100)`;
- several providers for a class, such as data frames as plain or interactive
  tables, each with a description of what it offers, among which the user
  picks: `display_use("data.frame", "reactable")`
  ([r-jupyter/jupyter.display#4](https://github.com/r-jupyter/jupyter.display/issues/4)).

These belong in the interface, next to the outputs they change.

## Design

Without the extension, outputs are what they are today. With it, they can be
changed from JupyterLab. The panel is what 0.1.0 has, over the protocol of
[PROTOCOL.md](PROTOCOL.md); the rest is planned, and discussed in
[r-jupyter/roadmap#24](https://github.com/r-jupyter/roadmap/issues/24).

### Where

| Place                      | Shows                                                                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| On an output               | Its class and provider, `data.frame · table ▾`, to pick another provider, or text, for this output, or for every value of the class       |
| A panel of representations | `display_methods()`: classes, providers and their descriptions, switches, and options such as `max_rows`. **Done.**                       |
| JupyterLab's settings      | The choices, kept across sessions                                                                                                         |
| Later, large tables        | A paged table, whose rows R sends on demand: a provider of its own ([r-jupyter/roadmap#2](https://github.com/r-jupyter/roadmap/issues/2)) |

### How

- The metadata of an output names its class, the provider in use, and the
  other providers, with their descriptions.
- R and the extension talk over a versioned comm, `r-jupyter.display`, with
  [hera](https://github.com/r-jupyter/hera): R announces the classes,
  providers and options, and the extension sends back the user's choices,
  which call `display_use()`, `display_enable()`, `display_disable()` and
  `display_options()`.
- When a kernel connects, the extension announces the choices kept in
  JupyterLab's settings, and R applies them.
- Changing one output in place needs R to keep its value for a while, in a
  bounded cache keyed by output, and to update the output by its display id:
  [r-jupyter/hera#19](https://github.com/r-jupyter/hera/issues/19). The
  panel needs neither, and comes first.
- **The extension is optional.** What it shows is informative, and every
  choice it makes can be made in code. Outputs are complete without it, in
  any frontend, and the kernel behaves the same. jupyter.display declares
  the extension as optional (`Config/jupyter/extension-required: false`, to
  be added to [jupyter](https://github.com/r-jupyter/jupyter)), so that
  `jupyter::jupyter_sitrep()` reports the feature as working without it, and
  only mentions the extension.

### Open questions

- **The metadata.** In the bundle's `metadata`, under `r-jupyter.display`,
  or a MIME type of its own.
- **The cache of values.** Its size, and what an output whose value is gone
  offers.
- **Other frontends.** Notebook 7, VS Code and nbconvert show the outputs as
  they are, without the controls.

## Naming

As other r-jupyter extensions: the repository and conda package
`jupyterlab-r-display`, the npm package `@r-jupyter/jupyterlab-display`, and
the R package [jupyter.display](https://github.com/r-jupyter/jupyter.display).

## License

BSD 3-Clause, see [LICENSE](LICENSE).
