import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';

import { AccessMode } from '../src/AccessPolicy.js';
import { GroupMode } from '../src/GroupPolicy.js';
import { ProcessLock } from '../src/ProcessLock.js';

class ServiceScenario
{
  readonly home = mkdtempSync(join(tmpdir(), 'bridge service '));
  readonly data = join(this.home, 'custom state');
  readonly unit = join(this.home, '.config/systemd/user/nuwa-bridge.service');
  readonly credentials = join(this.data, 'decision.env');
  readonly executable = join(this.home, 'bridge executable.run');
  readonly calls = join(this.home, 'calls');
  readonly bin = join(this.home, 'bin');
  readonly account = 'a'.repeat(32);
  readonly token = 'controlled-private-token';
  readonly environment: NodeJS.ProcessEnv;
  private readonly databaseSnapshot: Buffer;

  constructor(t: TestContext, natural = true)
  {
    t.after(() => rmSync(this.home, { recursive: true, force: true }));

    mkdirSync(this.data, { mode: 0o700 });
    mkdirSync(this.bin);
    writeFileSync(this.executable, '#!/bin/sh\nexit 0\n', { mode: 0o700 });
    writeFileSync(join(this.data, 'config.json'), JSON.stringify({
      session_id: 'bridge', canonical: 'company/line/main', account_id: 'line',
      recipient_session_id: 'assistant', recipient_address: 'company/ava/main',
      access: { mode: AccessMode.Open, allowed_user_ids: [] }, groups: { mode: GroupMode.Open, approved_groups: [] },
      ...(natural ? { conversation: { assistant_name: '小媧', approved_groups: [{ id: 'company' }] } } : {}),
    }));
    writeFileSync(join(this.data, 'oauth.json'), 'oauth sentinel');
    writeFileSync(join(this.data, 'line.json'), 'line sentinel');

    const database = new DatabaseSync(join(this.data, 'delivery.sqlite3'));
    database.exec("CREATE TABLE sentinel (body TEXT); INSERT INTO sentinel VALUES ('retained dialogue');");
    database.close();
    this.databaseSnapshot = readFileSync(join(this.data, 'delivery.sqlite3'));

    for (const command of ['systemctl', 'loginctl', 'sudo'])
    {
      writeFileSync(join(this.bin, command), '#!/bin/sh\n' +
        'test -z "$CLOUDFLARE_ACCOUNT_ID$CLOUDFLARE_API_TOKEN" || exit 3\n' +
        'printf "%s %s\\n" "' + command + '" "$*" >> "$TEST_CALLS"\n' +
        'if [ "$TEST_FAIL" = "' + command + ' $*" ]; then echo private-command-error >&2; exit 1; fi\n' +
        'exit 0\n', { mode: 0o700 });
    }

    this.environment = { ...process.env, HOME: this.home, XDG_CONFIG_HOME: join(this.home, '.config'),
      NUWA_BRIDGE_HOME: this.data, NUWA_BRIDGE_EXECUTABLE: this.executable,
      CLOUDFLARE_ACCOUNT_ID: this.account, CLOUDFLARE_API_TOKEN: this.token,
      LOG_LEVEL: 'debug', LOG_FORMAT: 'json', TEST_CALLS: this.calls, PATH: this.bin + ':/usr/bin:/bin' };
  }

  run(command: string, override: NodeJS.ProcessEnv = {})
  {
    const result = spawnSync(process.execPath, [resolve('dist/src/Main.js'), command], {
      encoding: 'utf8', env: { ...this.environment, ...override },
    });

    const output = result.stdout + result.stderr;
    assert.ok(!output.includes(this.token));
    assert.ok(!output.includes('private-command-error'));

    return { status: result.status, output };
  }

  operations(): string[]
  {
    return existsSync(this.calls) ? readFileSync(this.calls, 'utf8').trim().split('\n') : [];
  }

  assertStatePreserved(): void
  {
    assert.equal(readFileSync(join(this.data, 'oauth.json'), 'utf8'), 'oauth sentinel');
    assert.equal(readFileSync(join(this.data, 'line.json'), 'utf8'), 'line sentinel');
    assert.deepEqual(readFileSync(join(this.data, 'delivery.sqlite3')), this.databaseSnapshot);
  }
}

test('one command installs a boot-enabled user service using the existing account and exported decision credentials', t =>
{
  const s = new ServiceScenario(t);

  assert.equal(s.run('service-install').status, 0);

  const unit = readFileSync(s.unit, 'utf8');
  assert.ok(unit.includes('ExecStart="' + s.executable + '" start'));
  assert.ok(unit.includes('EnvironmentFile=' + s.credentials));
  assert.ok(unit.includes('NUWA_BRIDGE_HOME=' + s.data));
  assert.match(unit, /Restart=on-failure/);
  assert.match(unit, /Environment="LOG_LEVEL=debug"/);
  assert.match(unit, /Environment="LOG_FORMAT=json"/);
  assert.ok(!unit.includes(s.token));

  assert.match(readFileSync(s.credentials, 'utf8'), /CLOUDFLARE_API_TOKEN="controlled-private-token"/);
  assert.equal(statSync(s.credentials).mode & 0o777, 0o600);

  assert.ok(s.operations().some(line => line.startsWith('loginctl enable-linger ')));
  assert.deepEqual(s.operations().filter(line => line.startsWith('systemctl')), [
    'systemctl --user daemon-reload', 'systemctl --user enable --now nuwa-bridge.service',
  ]);

  s.assertStatePreserved();
});

test('reinstall reuses saved credentials without shell exports and reloads a running service', t =>
{
  const s = new ServiceScenario(t);
  assert.equal(s.run('service-install').status, 0);

  const previous = readFileSync(s.credentials, 'utf8');

  assert.equal(s.run('service-install', { CLOUDFLARE_ACCOUNT_ID: '', CLOUDFLARE_API_TOKEN: '' }).status, 0);
  assert.equal(readFileSync(s.credentials, 'utf8'), previous);
  assert.ok(s.operations().includes('systemctl --user stop nuwa-bridge.service'));
  assert.equal(s.operations().filter(line => line === 'systemctl --user enable --now nuwa-bridge.service').length, 2);
  s.assertStatePreserved();
});

test('uninstall stops and disables the service but preserves the account, decision credentials and user lingering', t =>
{
  const s = new ServiceScenario(t);
  assert.equal(s.run('service-install').status, 0);
  assert.equal(s.run('service-uninstall').status, 0);
  assert.equal(s.run('service-uninstall').status, 0);

  assert.equal(existsSync(s.unit), false);
  assert.ok(existsSync(s.credentials));
  assert.ok(existsSync(s.executable));

  assert.equal(s.operations().filter(line => line === 'systemctl --user disable --now nuwa-bridge.service').length, 1);
  assert.ok(!s.operations().some(line => line.includes('disable-linger')));
  s.assertStatePreserved();
});

test('an enabled natural conversation cannot silently lose its credentials during installation', t =>
{
  const s = new ServiceScenario(t);
  const result = s.run('service-install', { CLOUDFLARE_ACCOUNT_ID: '', CLOUDFLARE_API_TOKEN: '' });
  assert.notEqual(result.status, 0);
  assert.match(result.output, /Workers AI/);
  assert.equal(existsSync(s.unit), false);
  assert.deepEqual(s.operations(), []);

  assert.equal(s.run('service-install').status, 0);
  const before = readFileSync(s.credentials, 'utf8');
  const operations = s.operations();

  assert.notEqual(s.run('service-install', { CLOUDFLARE_API_TOKEN: '' }).status, 0);
  assert.equal(readFileSync(s.credentials, 'utf8'), before);
  assert.deepEqual(s.operations(), operations);
});

test('a bridge without natural conversation can install without Workers AI credentials', t =>
{
  const s = new ServiceScenario(t, false);
  assert.equal(s.run('service-install', { CLOUDFLARE_ACCOUNT_ID: '', CLOUDFLARE_API_TOKEN: '' }).status, 0);
  assert.equal(existsSync(s.credentials), false);
  assert.match(readFileSync(s.unit, 'utf8'), /EnvironmentFile=-/);
});

test('a foreground bridge prevents a second service from starting', t =>
{
  const s = new ServiceScenario(t);
  const lock = ProcessLock.acquire(join(s.data, 'bridge.lock'));

  try
  {
    const result = s.run('service-install');
    assert.notEqual(result.status, 0);
    assert.match(result.output, /Another bridge process/);
    assert.equal(existsSync(s.unit), false);
    assert.deepEqual(s.operations(), []);
  }
  finally
  {
    lock.close();
  }
});

test('systemd failures are reported and a failed stop cannot remove a running service unit', t =>
{
  const s = new ServiceScenario(t);
  const failed = s.run('service-install', { TEST_FAIL: 'systemctl --user enable --now nuwa-bridge.service' });
  assert.notEqual(failed.status, 0);
  assert.match(failed.output, /systemctl/);

  assert.equal(s.run('service-install').status, 0);
  const result = s.run('service-uninstall', { TEST_FAIL: 'systemctl --user disable --now nuwa-bridge.service' });
  assert.notEqual(result.status, 0);
  assert.ok(existsSync(s.unit));
  s.assertStatePreserved();
});

test('installation falls back to sudo only for enabling user lingering', t =>
{
  const s = new ServiceScenario(t);
  const username = userInfo().username;

  assert.equal(s.run('service-install', { TEST_FAIL: 'loginctl enable-linger ' + username }).status, 0);

  assert.deepEqual(s.operations().slice(0, 2), [
    'loginctl enable-linger ' + username, 'sudo loginctl enable-linger ' + username,
  ]);
  assert.ok(s.operations().includes('systemctl --user enable --now nuwa-bridge.service'));
});

test('reinstallation refreshes exported decision credentials without changing the Bridge account or history', t =>
{
  const s = new ServiceScenario(t);
  assert.equal(s.run('service-install').status, 0);
  const next = 'rotated-test-token';

  const result = s.run('service-install', { CLOUDFLARE_API_TOKEN: next });
  assert.equal(result.status, 0);
  assert.ok(!result.output.includes(next));
  assert.ok(!readFileSync(s.unit, 'utf8').includes(next));

  assert.match(readFileSync(s.credentials, 'utf8'), /CLOUDFLARE_API_TOKEN="rotated-test-token"/);
  assert.equal(statSync(s.credentials).mode & 0o777, 0o600);
  s.assertStatePreserved();
});
