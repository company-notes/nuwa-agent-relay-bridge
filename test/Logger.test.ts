import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';

class LogScenario
{
  static run(format: string, level: string): string
  {
    const source = `
      import { Logger } from './dist/src/Logger.js';
      const logger = new Logger('bridge');
      logger.debug('/group/roster/verified', { member_count: 3 });
      logger.info('/native/message/received', { native_message_id: 'native-1', elapsed_ms: 12 });
      logger.warning('/native/message/blocked', { native_message_id: 'native-2' });
      logger.failure('/relay/failed', new Error('private token and body'));
    `;

    const result = spawnSync(process.execPath, ['--input-type=module', '-e', source], {
      encoding: 'utf8', env: { ...process.env, LOG_FORMAT: format, LOG_LEVEL: level },
    });

    assert.equal(result.status, 0, result.stderr);

    return result.stdout + result.stderr;
  }
}

test('a service operator can correlate structured message and failure logs by time and level', () =>
{
  const output = LogScenario.run('json', 'info');
  const records = output.trim().split('\n').map(line => JSON.parse(line));

  assert.equal(records.length, 3);
  assert.match(records[0].time, /^\d{4}-\d{2}-\d{2}T/);

  assert.equal(records[0].level, 'info');
  assert.equal(records[0].module, 'bridge');
  assert.equal(records[0].event, '/native/message/received');
  assert.equal(records[0].native_message_id, 'native-1');
  assert.equal(records[0].elapsed_ms, 12);

  assert.equal(records[1].level, 'warn');
  assert.equal(records[2].level, 'error');
  assert.equal(records[2].event, '/relay/failed');

  assert.ok(!output.includes('/group/roster/verified'));
  assert.ok(!output.includes('private token and body'));
});

test('a terminal operator sees readable events and can filter out routine messages', () =>
{
  const output = LogScenario.run('pretty', 'info');

  assert.match(output, /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}/);
  assert.match(output, /INFO/);
  assert.match(output, /WARN/);
  assert.match(output, /ERROR/);
  assert.match(output, /bridge/);
  assert.match(output, /\/native\/message\/received/);
  assert.match(output, /native-1/);
  assert.ok(!output.includes('private token and body'));

  const filtered = LogScenario.run('json', 'error');
  assert.ok(!filtered.includes('/native/message/received'));
  assert.match(filtered, /\/relay\/failed/);
  assert.ok(!filtered.includes('/native/message/blocked'));

  const debug = LogScenario.run('json', 'debug');
  assert.match(debug, /\/group\/roster\/verified/);
});
