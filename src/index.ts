import type {
  JupyterFrontEnd,
  JupyterFrontEndPlugin
} from '@jupyterlab/application';
import { Notification } from '@jupyterlab/apputils';
import type { ISessionContext } from '@jupyterlab/apputils';
import { IConsoleTracker } from '@jupyterlab/console';
import { INotebookTracker } from '@jupyterlab/notebook';
import type { Kernel } from '@jupyterlab/services';
import { LabIcon } from '@jupyterlab/ui-components';

import { CapabilityAnnouncer } from './capabilities';
import { CurrentKernel } from './jupyterlab';
import { DisplayModel } from './model';
import { DisplayPanel } from './panel';
import {
  COMM_TARGET,
  PROTOCOL_VERSIONS,
  parseMessage,
  parseOpen
} from './protocol';

/** The id of the panel, in the right area. */
const PANEL_ID = 'r-jupyter-display';

/** A table with a highlighted header: how values are shown. */
const displayIcon = new LabIcon({
  name: '@r-jupyter/jupyterlab-display:display',
  svgstr:
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" viewBox="0 0 24 24">' +
    '<path class="jp-icon3" fill="#616161" d="M3 4h18v16H3zm2 2v3h14V6zm0 5' +
    'v3h6v-3zm8 0v3h6v-3zm-8 5v2h6v-2zm8 0v2h6v-2z"/></svg>'
});

/**
 * Kernel statuses after which the state of the kernel's previous process is
 * gone (PROTOCOL.md, "Lifecycle").
 */
const ENDED: Kernel.Status[] = ['restarting', 'autorestarting', 'dead'];

/**
 * Registers the comm target on a kernel connection, and forgets the
 * kernel's catalogue when it restarts. JupyterLab keeps the targets of a
 * connection across restarts, so once is enough.
 */
function registerTarget(
  kernel: Kernel.IKernelConnection,
  model: DisplayModel
): void {
  kernel.statusChanged.connect((_, status) => {
    if (ENDED.includes(status)) {
      model.removeKernel(kernel.id);
    }
  });
  kernel.disposed.connect(() => {
    model.removeKernel(kernel.id);
  });
  // The callback must not throw: JupyterLab would close the comm.
  kernel.registerCommTarget(COMM_TARGET, (comm, msg) => {
    const result = parseOpen(msg.content.data);
    if (!result.ok) {
      console.warn(
        `${COMM_TARGET}: ignored comm ${comm.commId}: ${result.reason}`
      );
      comm.close(
        result.reason === 'unsupported-version'
          ? { reason: result.reason, versions: PROTOCOL_VERSIONS }
          : { reason: result.reason }
      );
      return;
    }
    const kernelId = kernel.id;
    const commId = comm.commId;
    model.open(
      kernelId,
      commId,
      { send: data => void comm.send(data as never) },
      result.catalogue
    );
    comm.onMsg = msg => {
      const message = parseMessage(msg.content.data);
      if (message?.method === 'state') {
        model.state(kernelId, commId, message.classes);
      } else if (message?.method === 'set-result') {
        model.answered(kernelId, commId, message.request, message.errors);
      }
    };
    comm.onClose = () => {
      model.close(kernelId, commId);
    };
  });
}

/** Registers the comm target on each kernel the session connects to. */
function watch(
  sessionContext: ISessionContext,
  model: DisplayModel,
  registered: WeakSet<Kernel.IKernelConnection>
): void {
  const connect = () => {
    const kernel = sessionContext.session?.kernel;
    // A connection that doesn't handle comms shares the catalogue of the
    // one that does.
    if (kernel && kernel.handleComms && !registered.has(kernel)) {
      registered.add(kernel);
      registerTarget(kernel, model);
    }
  };
  sessionContext.kernelChanged.connect(connect);
  sessionContext.disposed.connect(() => {
    sessionContext.kernelChanged.disconnect(connect);
  });
  connect();
}

const plugin: JupyterFrontEndPlugin<void> = {
  id: '@r-jupyter/jupyterlab-display:plugin',
  description:
    'Shows how R values are represented in notebooks, and changes it',
  autoStart: true,
  optional: [INotebookTracker, IConsoleTracker],
  activate: (
    app: JupyterFrontEnd,
    notebooks: INotebookTracker | null,
    consoles: IConsoleTracker | null
  ) => {
    const current = new CurrentKernel(app.shell);
    const model = new DisplayModel();
    const registered = new WeakSet<Kernel.IKernelConnection>();

    const panel = new DisplayPanel(model, current, (kernelId, settings) => {
      try {
        model.set(kernelId, settings);
      } catch (reason) {
        Notification.error(`Could not ask the kernel: ${reason}`);
      }
    });
    panel.id = PANEL_ID;
    panel.title.icon = displayIcon;
    panel.title.caption = 'Display';
    app.shell.add(panel, 'right', { rank: 900 });

    // Kernels can tell that this frontend speaks the protocol, and open
    // their session comm.
    const announcer = new CapabilityAnnouncer({
      [COMM_TARGET]: { protocols: PROTOCOL_VERSIONS }
    });

    // A kernel shut down, from this page or elsewhere, takes its catalogue.
    const kernels = app.serviceManager.kernels;
    kernels.runningChanged.connect((_, running) => {
      const alive = new Set(running.map(model => model.id));
      for (const kernelId of model.kernels()) {
        if (!alive.has(kernelId)) {
          model.removeKernel(kernelId);
        }
      }
    });

    // The comm target first: the kernel may open a comm as soon as it hears.
    const follow = (sessionContext: ISessionContext) => {
      watch(sessionContext, model, registered);
      announcer.watch(sessionContext);
    };
    for (const tracker of [notebooks, consoles]) {
      tracker?.forEach(widget => follow(widget.sessionContext));
      tracker?.widgetAdded.connect((_, widget) =>
        follow(widget.sessionContext)
      );
    }
  }
};

export default plugin;
