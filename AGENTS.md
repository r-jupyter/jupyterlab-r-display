# AGENTS.md

Instructions for coding agents and contributors.

## What this is

The JupyterLab extension `@r-jupyter/jupyterlab-display` (Python package
`jupyterlab_r_display`): a panel that shows how the kernel represents
values, the classes, their providers and options, and changes their
settings. The R package
[jupyter.display](https://github.com/r-jupyter/jupyter.display) speaks the
protocol of [PROTOCOL.md](PROTOCOL.md). Created from the JupyterLab
extension template (`.copier-answers.yml`), through jupyterlab-r-conflicted.

- `src/protocol.ts`: the comm target, the parsing of the kernel's messages,
  and the request that changes settings.
- `src/model.ts`: the catalogue of each kernel, from its newest comm, and
  the requests waiting for the kernel's answer.
- `src/panel.ts`: the panel.
- `src/jupyterlab.ts`: the kernel of the current widget, whose catalogue
  shows.
- `src/capabilities.ts`: tells kernels that the frontend speaks the
  protocol, on a comm of its own, by the frontend capabilities protocol.
  Kernels open the session comm only then, so its target is registered
  first. The same file in all of r-jupyter's extensions.
- `src/index.ts`: the plugin; registers the comm target on the kernels of
  notebooks and consoles, and forgets a kernel's catalogue when it restarts
  or shuts down.

## Build and check

With [pixi](https://pixi.sh): `pixi run build`, `pixi run test` (Jest),
`pixi run lint`, and `pixi run ui-test` (Playwright, `ui-tests/`), which runs
with the Python kernel playing the R package's part, or with R through
`DISPLAY_KERNEL=xr` (see `CONTRIBUTING.md`). Releases: `RELEASE.md`.

`src/__tests__/catalogue.json` is what jupyter.display sends, through
hera's mock kernel: generate it again when the R package's catalogue
changes.

## Invariants

- The extension is optional, and informative: every choice it makes can be
  made in code, with the `display_*()` functions, and outputs never depend
  on it.
- What the panel shows is the kernel's: it changes when the kernel sends its
  state, never on a click alone.
- The protocol is PROTOCOL.md, here: a change that an older side would
  misunderstand gets a new version (`PROTOCOL_VERSIONS` in
  `src/protocol.ts`), and PROTOCOL.md changes first, with jupyter.display.
- The protocol never gives `null` a meaning: xeus-r reads comm messages
  with jsonlite's simplification.
- No R here. The extension doesn't parse or write R: what to show comes from
  the kernel. Tooltips name the R functions that make the same choice.
- The comm target callback must not throw: JupyterLab would close the comm.
