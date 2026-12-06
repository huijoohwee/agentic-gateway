// Browser WebMCP registration adapter (document.modelContext ?? navigator.modelContext) with Tier 1 read-only parity.
import { createGatewayToolRegistry } from './tools.mjs';

export function resolveWebMcpContext(target = globalThis) {
  if (!target) return null;
  if (typeof target.registerTool === 'function') return target;
  const docContext = target.document?.modelContext ?? (target.nodeType === 9 ? target.modelContext : undefined);
  if (docContext && typeof docContext.registerTool === 'function') return docContext;
  const navContext = target.navigator?.modelContext;
  if (navContext && typeof navContext.registerTool === 'function') return navContext;
  return null;
}

export async function registerGatewayWebMcp(target = globalThis, options = {}) {
  const modelContext = resolveWebMcpContext(target);
  if (!modelContext) {
    return Object.freeze({
      supported: false,
      names: Object.freeze([]),
      dispose() {},
    });
  }

  // Strictly enforce Tier 1 offline read-only surface in browser WebMCP.
  const registry = createGatewayToolRegistry({
    profile: options.profile ?? 'all',
    allowDevPresets: options.allowDevPresets === true,
    enableTier2: false,
    enableOpenData: false,
    env: options.env ?? {},
  });

  const controller = new AbortController();
  const forwardAbort = () => controller.abort(options.signal?.reason);
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort(options.signal.reason);
      return Object.freeze({ supported: true, names: Object.freeze([]), dispose() {} });
    }
    options.signal.addEventListener('abort', forwardAbort, { once: true });
  }

  const names = [];
  const handles = [];
  const registrationOptions = {
    signal: controller.signal,
    ...(options.exposedTo !== undefined ? { exposedTo: options.exposedTo } : {}),
  };

  for (const tool of registry.listTools()) {
    if (controller.signal.aborted) break;
    // Preserve the established browser surface; commerce is available by explicit profile selection.
    if (options.profile === undefined && tool.name.startsWith('gateway.commerce.')) continue;
    if (tool.annotations.readOnlyHint !== true || tool.annotations.openWorldHint !== false) continue;

    const handle = await modelContext.registerTool(
      {
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
        execute: async (args = {}, execOpts = {}) => {
          const callSignal = execOpts?.signal
            ? AbortSignal.any([controller.signal, execOpts.signal])
            : controller.signal;
          const envelope = await registry.callTool({ name: tool.name, arguments: args }, { signal: callSignal });
          return options.rawEnvelope === true ? envelope : envelope.structuredContent;
        },
      },
      registrationOptions,
    );
    names.push(tool.name);
    if (handle) handles.push(handle);
  }

  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    options.signal?.removeEventListener('abort', forwardAbort);
    controller.abort(new DOMException('WebMCP registration disposed', 'AbortError'));
    for (const handle of handles) {
      try { handle?.unregister?.(); } catch { /* ignore */ }
      try { handle?.dispose?.(); } catch { /* ignore */ }
    }
    if (typeof modelContext.unregisterTool === 'function') {
      for (const name of names) {
        try { modelContext.unregisterTool(name); } catch { /* ignore */ }
      }
    }
  }

  return Object.freeze({
    supported: true,
    names: Object.freeze(names),
    dispose,
  });
}
