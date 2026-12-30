import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { connect } from 'node:net';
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

test('practice: what the host prints is enough to finish and time every job of the clean-user trial', { timeout: 30_000 }, async t => {
  const { practiceMessageChannel } = await import('../tools/rehearse-message-channel.mjs');
  const lines = [];
  let now = Date.UTC(2026, 11, 30, 2);
  const practice = await practiceMessageChannel({ write: line => lines.push(line), clock: () => now });
  t.after(() => practice.close());
  const screen = lines.join('\n');
  const [url] = /http:\/\/127\.0\.0\.1:\d+\/mcp/u.exec(screen);
  const [authorization] = /Bearer [0-9a-f]{48}/u.exec(screen);
  const [turnId] = /turn_[0-9a-f]{32}/u.exec(screen);
  const call = async (name, args, headers = { authorization }) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
    return response.ok ? (await response.json()).result?.structuredContent : response.status;
  };
  const reply = extra => call('gateway.whatsapp_cloud.send', { turnId, draft: { kind: 'text', text: 'Yes, until 18:00.' }, ...extra });

  assert.equal(await call('gateway.whatsapp_business_tools.setup', {}, {}), 401);
  now += 30_000;
  assert.equal((await call('gateway.whatsapp_business_tools.setup', { origin: 'gateway.example.com' })).code, 'WHATSAPP_SETUP_INVALID_ORIGIN');
  now += 10_500;
  const setup = await call('gateway.whatsapp_business_tools.setup', { origin: 'https://gateway.example.com' });
  assert.equal(setup.webhook.url, 'https://gateway.example.com/webhooks/whatsapp-cloud');
  // Reading the templates works, but it does not answer the question about the phone number.
  assert.equal((await call('gateway.whatsapp_cloud.read', { tool: 'templates/list' })).data[0].status, 'APPROVED');
  now += 5_000;
  assert.equal((await call('gateway.whatsapp_cloud.read', { tool: 'phone_numbers/get' })).data[0].status, 'CONNECTED');
  assert.equal((await reply()).code, 'WHATSAPP_SEND_CONFIRMATION_REQUIRED');
  assert.equal(await call('gateway.whatsapp_cloud.send', { to: '15550100001' }), undefined);
  now += 61_000;
  assert.deepEqual(await reply({ confirmSend: true }), { state: 'sent', reason: null, detail: null });
  // Everything else a person tries is counted too, so that detours and mistakes are not lost.
  assert.equal((await reply({ confirmSend: true })).reason, 'already_answered');
  assert.equal((await call('gateway.whatsapp_cloud.describe', {})).provider, 'whatsapp-cloud');
  assert.equal(await call('gateway.whatsapp_cloud.reply', {}), undefined);
  // The host refuses to start the program that this tool needs. A missing program would answer CLI_UNAVAILABLE.
  assert.equal((await call('gateway.alibaba_cloud_core.call', { tool: 'ecs/DescribeRegions', confirmCall: true })).code, 'ALIBABA_CLOUD_CORE_CLI_REQUEST_FAILED');

  assert.deepEqual(await practice.close(), {
    jobs: [
      { feature: 'F1', calls: 2, failed: 1, seconds: 40.5, targetSeconds: 120 },
      { feature: 'F4', calls: 2, failed: 0, seconds: 5, targetSeconds: 60 },
      { feature: 'F2', calls: 3, failed: 2, seconds: 61, targetSeconds: 60 },
    ],
    otherCalls: 4,
    otherFailed: 3,
    outsideConnections: 0,
  });
});

test('practice: the record is printed once, although Ctrl+C arrives twice under npm', { timeout: 30_000 }, async () => {
  const child = execFile(process.execPath, [TOOL, '--practice'], { env: {}, cwd: '/' });
  const ended = new Promise(resolve => { child.once('close', resolve); });
  let output = '';
  await new Promise(resolve => child.stdout.on('data', chunk => {
    output += chunk;
    if (output.includes('Press Ctrl+C')) resolve();
  }));
  // A client that never sends anything keeps the host closing, so that the second signal arrives meanwhile.
  const silent = connect(Number(/127\.0\.0\.1:(\d+)/u.exec(output)[1]), '127.0.0.1');
  await new Promise(resolve => silent.once('connect', resolve));
  child.kill('SIGINT');
  await new Promise(resolve => setTimeout(resolve, 100));
  child.kill('SIGINT');
  await new Promise(resolve => setTimeout(resolve, 100));
  silent.destroy();
  assert.equal(await ended, 0);
  const records = output.match(/^Record: .+$/gmu);
  assert.equal(records?.length, 1);
  assert.equal(JSON.parse(records[0].slice('Record: '.length)).outsideConnections, 0);
});
