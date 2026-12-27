import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL('../tools/rehearse-message-channel.mjs', import.meta.url));

test('V15: one command prints every outgoing body and turn state, offline and in under a minute', { timeout: 60_000 }, async () => {
  const { rehearseMessageChannel } = await import('../tools/rehearse-message-channel.mjs');
  const lines = [];
  const result = await rehearseMessageChannel({ write: line => lines.push(line) });
  const output = lines.join('\n');
  assert.equal(result.outsideConnections, 0);
  assert.ok(result.elapsedMs < 60_000);
  for (const body of result.requests) assert.ok(output.includes(JSON.stringify(body)));
  assert.deepEqual([...new Set(result.requests.map(body => body.interactive?.type ?? body.type))].sort(), ['button', 'list', 'location_request_message', 'text']);
  assert.ok(result.requests.some(body => body.to) && result.requests.some(body => body.recipient));
  const outcomes = result.turns.map(({ state, reason }) => (reason ? `${state}:${reason}` : state));
  assert.equal(outcomes.filter(outcome => outcome === 'sent').length, result.requests.length - 1);
  assert.deepEqual(outcomes.filter(outcome => outcome !== 'sent'), [
    'withheld:paused', 'withheld:stopped', 'withheld:paused', 'withheld:stopped', 'withheld:window_closed', 'unknown:send_failed',
    'withheld:time_zone_unknown', 'withheld:cap_reached', 'withheld:sending_closed',
  ]);
  // Ada, the hidden sender, Bo before and after a restart, and the late sender twice because one send was lost.
  assert.equal(result.requests.filter(body => /^Notice: /u.test(body.text?.body ?? body.interactive.body.text)).length, 6);
  assert.equal(result.turns.filter(turn => turn.kind === 'answer').length, 1);
  assert.match(output, /passed to a person \(paused\): "Are you there\?"/u);
  assert.match(output, /tries to reply twice\n {2}answer withheld \(already_answered\)/u);
  assert.match(output, /reply after the stop\n {2}answer withheld \(stopped\)/u);
  assert.match(output, /tries to resume the conversation: \{"resumed":false,"state":"stopped"\}/u);
  assert.doesNotMatch(output, /passed to a person \(paused\): "stop"/u);
  for (const { label } of result.turns) assert.ok(label && output.includes(label));
  assert.deepEqual(result.refusals, ['WHATSAPP_INVALID_WEBHOOK', 'message_id_conflict']);
  assert.deepEqual(result.reservations, { '2026-12': result.requests.length });
  assert.equal(result.closed, 'charged_status');
});

test('V15: the command runs on its own with an empty environment', { timeout: 60_000 }, async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [TOOL], { env: {}, cwd: '/' });
  assert.match(stdout, /Outside connections: 0\. Time: \d+ ms\./u);
});
