import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { get } from 'node:http';
import { connect } from 'node:net';
import { createGatewayMcpHttpServer } from '../mcp/http.mjs';

/** Close the server while one request is open, then send its answer. The client starts to read only later. */
async function answerWhileClosing(answer, readAfterMs) {
  const handle = await createGatewayMcpHttpServer({ port: 0, env: {} });
  handle.server.removeAllListeners('request');
  const asked = once(handle.server, 'request');
  const request = get(handle.origin);
  const answered = once(request, 'response');
  const [, response] = await asked;
  const closed = handle.close();
  const startedAt = performance.now();
  response.end(answer);
  const [incoming] = await answered;
  await new Promise(resolve => setTimeout(resolve, readAfterMs));
  let received = 0;
  for await (const chunk of incoming) received += chunk.length;
  await closed;
  return { received, closedAfterMs: performance.now() - startedAt };
}

test('an answer that is ready only after the server began to close arrives whole', { timeout: 15_000 }, async () => {
  // Larger than any socket buffer, so the server still holds most of it while the client is not reading.
  const answer = Buffer.alloc(32 * 1024 * 1024);
  assert.equal((await answerWhileClosing(answer, 350)).received, answer.length);
});

test('closing ends soon after the last answer, although the client keeps its connection', { timeout: 15_000 }, async () => {
  const { received, closedAfterMs } = await answerWhileClosing('{}', 0);
  assert.equal(received, 2);
  assert.ok(closedAfterMs < 3000, `closed after ${closedAfterMs} ms`);
});

test('a client that never sends a request is cut off at the limit', { timeout: 15_000 }, async t => {
  const handle = await createGatewayMcpHttpServer({ port: 0, env: {}, drainTimeoutMs: 300 });
  const silent = connect(handle.port, '127.0.0.1');
  t.after(() => silent.destroy());
  silent.on('error', () => {});
  await once(silent, 'connect');
  await new Promise(resolve => setTimeout(resolve, 50));
  const startedAt = performance.now();
  await handle.close();
  const closedAfterMs = performance.now() - startedAt;
  assert.ok(closedAfterMs > 200 && closedAfterMs < 3000, `closed after ${closedAfterMs} ms`);
});
