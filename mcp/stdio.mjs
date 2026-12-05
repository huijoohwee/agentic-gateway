// Newline-delimited UTF-8 JSON-RPC 2.0 stdio transport with bounded concurrency and cancellation.
import { once } from 'node:events';
import { hasModernMetadata, hasValidModernMetadata } from './server.mjs';
import {
  MAX_WIRE_BYTES,
  RPC_CODES,
  RpcError,
  formatRpcError,
  invalidRequest,
  isAbortError,
  isPlainObject,
  isValidRequestId,
  parseError,
  utf8Bytes,
} from './schemas.mjs';

export const MAX_LINE_BYTES = MAX_WIRE_BYTES;
export const MAX_IN_FLIGHT = 8;
export const DEFAULT_TIMEOUT_MS = 30_000;

const idKey = id => `${typeof id}:${String(id)}`;

function isNotification(message, method) {
  return (
    isPlainObject(message) &&
    message.jsonrpc === '2.0' &&
    message.method === method &&
    !Object.hasOwn(message, 'id') &&
    (!Object.hasOwn(message, 'params') || message.params === undefined || isPlainObject(message.params))
  );
}

export function createLineFramer({ onLine, onOversize, maxBytes = MAX_LINE_BYTES }) {
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let discarding = false;

  const emit = raw => {
    const clean = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (!clean.length) return;
    if (utf8Bytes(clean) > maxBytes) onOversize();
    else onLine(clean);
  };

  const processText = incoming => {
    let text = incoming;
    while (text.length > 0) {
      const nl = text.indexOf('\n');
      if (discarding) {
        if (nl === -1) return;
        discarding = false;
        text = text.slice(nl + 1);
        continue;
      }
      if (nl === -1) {
        buffer += text;
        if (utf8Bytes(buffer) > maxBytes) {
          buffer = '';
          discarding = true;
          onOversize();
        }
        return;
      }
      emit(buffer + text.slice(0, nl));
      buffer = '';
      text = text.slice(nl + 1);
    }
  };

  return Object.freeze({
    push(chunk) {
      const text = typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
      processText(text);
    },
    end() {
      const tail = decoder.decode();
      if (tail) processText(tail);
      if (!discarding && buffer.length > 0) emit(buffer);
      buffer = '';
      discarding = false;
    },
  });
}

export function createStdioConnection(server, options = {}) {
  const write = options.write ?? (() => {});
  const maxInFlight = Number.isSafeInteger(options.maxInFlight) && options.maxInFlight > 0
    ? options.maxInFlight
    : MAX_IN_FLIGHT;
  const timeoutMs = Number.isSafeInteger(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : DEFAULT_TIMEOUT_MS;

  const active = new Map();
  const pending = new Set();
  const postInitQueue = [];
  let era = 'unselected';
  let legacyPhase = 'none';
  let closed = false;

  const track = promise => {
    pending.add(promise);
    promise.then(() => pending.delete(promise), () => pending.delete(promise));
  };

  const emit = async message => {
    const line = JSON.stringify(message);
    if (utf8Bytes(line) > MAX_LINE_BYTES) {
      const fallback = formatRpcError(
        message?.id,
        new RpcError(RPC_CODES.INTERNAL_ERROR, `Response exceeded ${MAX_LINE_BYTES} byte stdio cap`, {
          code: 'WIRE_PAYLOAD_TOO_LARGE',
        }),
      );
      await write(fallback);
      return;
    }
    await write(message);
  };

  const emitRpcError = (id, error) => {
    track(emit(formatRpcError(id, error)));
  };

  const cancelRequest = message => {
    const requestId = message?.params?.requestId;
    if (!isValidRequestId(requestId)) return;
    const entry = active.get(idKey(requestId));
    if (!entry) return;
    entry.cancelled = true;
    entry.controller.abort(new DOMException('Cancelled by client', 'AbortError'));
  };

  const drainPostInitQueue = () => {
    while (!closed && legacyPhase !== 'pending' && postInitQueue.length > 0) {
      receive(postInitQueue.shift());
    }
  };

  const receive = message => {
    if (closed) return;

    if (legacyPhase === 'pending' && !isNotification(message, 'notifications/cancelled')) {
      postInitQueue.push(message);
      return;
    }

    if (isNotification(message, 'notifications/cancelled')) {
      if (era === 'modern' && !hasValidModernMetadata(message)) return;
      if (era === 'legacy' && hasModernMetadata(message)) return;
      cancelRequest(message);
      return;
    }

    if (isNotification(message, 'notifications/initialized')) {
      if (era === 'legacy' && legacyPhase === 'responded') legacyPhase = 'ready';
      return;
    }

    if (isPlainObject(message) && message.jsonrpc === '2.0' && typeof message.method === 'string' && !Object.hasOwn(message, 'id')) {
      return;
    }

    if (era === 'unselected') {
      if (isPlainObject(message) && message.method === 'initialize' && Object.hasOwn(message, 'id')) {
        era = 'legacy';
      } else if (hasModernMetadata(message)) {
        era = 'modern';
      }
    } else if (era === 'legacy' && hasModernMetadata(message)) {
      emitRpcError(message?.id, invalidRequest('Modern and legacy MCP cannot be interleaved in one stdio process'));
      return;
    }

    const id = isValidRequestId(message?.id) ? message.id : undefined;
    const key = id === undefined ? null : idKey(id);
    if (key && active.has(key)) {
      emitRpcError(id, invalidRequest('Duplicate in-flight request ID'));
      return;
    }
    if (key && active.size >= maxInFlight) {
      emitRpcError(id, new RpcError(RPC_CODES.SERVER_OVERLOADED, `Too many in-flight requests; limit is ${maxInFlight}`));
      return;
    }

    const reservesInitialize = era === 'legacy' && message?.method === 'initialize' &&
      (legacyPhase === 'none' || legacyPhase === 'failed');
    if (reservesInitialize) legacyPhase = 'pending';

    const controller = new AbortController();
    const entry = { controller, cancelled: false, timedOut: false };
    if (key) active.set(key, entry);

    const timer = setTimeout(() => {
      entry.timedOut = true;
      controller.abort(new DOMException(`Request timed out after ${timeoutMs}ms`, 'AbortError'));
    }, timeoutMs);

    const selectedEra = era === 'legacy' ? 'legacy' : 'modern';
    const task = server.handleRequest(message, {
      era: selectedEra,
      allowInitialize: reservesInitialize,
      legacyReady: legacyPhase === 'ready',
      signal: controller.signal,
    }).then(async response => {
      if (entry.cancelled) {
        if (reservesInitialize) legacyPhase = 'failed';
        return;
      }
      if (response) await emit(response);
      if (reservesInitialize) {
        legacyPhase = response?.result ? 'responded' : 'failed';
      }
    }, async error => {
      if (reservesInitialize) legacyPhase = 'failed';
      if (entry.cancelled) return;
      if (entry.timedOut) {
        await emit(formatRpcError(id, new RpcError(RPC_CODES.INTERNAL_ERROR, `Request timed out after ${timeoutMs}ms`, {
          code: 'MCP_TIMEOUT',
        })));
        return;
      }
      if (!isAbortError(error)) {
        await emit(formatRpcError(id, error));
      }
    }).finally(() => {
      clearTimeout(timer);
      if (key) active.delete(key);
      if (reservesInitialize) drainPostInitQueue();
    });

    track(task);
  };

  const receiveLine = line => {
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      emitRpcError(null, parseError('Parse error'));
      return;
    }
    receive(parsed);
  };

  return Object.freeze({
    receive,
    receiveLine,
    get era() { return era; },
    get inFlight() { return active.size; },
    async idle() {
      while (pending.size > 0) {
        await Promise.allSettled([...pending]);
      }
    },
    async close() {
      closed = true;
      for (const entry of active.values()) {
        entry.cancelled = true;
        entry.controller.abort(new DOMException('Stdio transport closed', 'AbortError'));
      }
      await Promise.allSettled([...pending]);
    },
  });
}

export async function runGatewayMcpStdio(server, options = {}) {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const maxLineBytes = options.maxLineBytes ?? MAX_LINE_BYTES;

  const write = async message => {
    const payload = `${JSON.stringify(message)}\n`;
    if (!output.write(payload)) {
      await once(output, 'drain');
    }
  };

  const connection = createStdioConnection(server, { ...options, write });
  const framer = createLineFramer({
    maxBytes: maxLineBytes,
    onLine: connection.receiveLine,
    onOversize: () => {
      connection.receive({ jsonrpc: 'invalid-oversize-frame' });
    },
  });

  input.setEncoding?.('utf8');
  const onData = chunk => framer.push(chunk);
  try {
    await new Promise((resolve, reject) => {
      const onEnd = () => {
        cleanup();
        resolve();
      };
      const onError = err => {
        cleanup();
        reject(err);
      };
      const cleanup = () => {
        input.off?.('data', onData);
        input.off?.('end', onEnd);
        input.off?.('error', onError);
      };
      input.on('data', onData);
      input.once('end', onEnd);
      input.once('error', onError);
      input.resume?.();
    });
    framer.end();
    await connection.idle();
  } finally {
    await connection.close();
  }
}
