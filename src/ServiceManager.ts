import { spawnSync } from 'node:child_process';
import { accessSync, chmodSync, constants, existsSync, rmSync, statSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

import { BridgeError } from './BridgeError.js';
import { ClefDecisionModel } from './ClefDecisionModel.js';
import { PrivateFile } from './PrivateFile.js';
import { ProcessLock } from './ProcessLock.js';

export class ServiceManager
{
  private static readonly unitName = 'nuwa-bridge.service';

  private readonly unitPath: string;
  private readonly credentialsPath: string;
  private readonly credentials: PrivateFile;

  constructor(private readonly directory: string)
  {
    const configHome = process.env.XDG_CONFIG_HOME;
    this.unitPath = join(configHome && isAbsolute(configHome) ? configHome : join(homedir(), '.config'),
      'systemd', 'user', ServiceManager.unitName);
    this.credentialsPath = join(directory, 'decision.env');
    this.credentials = new PrivateFile(this.credentialsPath);
  }

  private static singleLine(value: string): string
  {
    if (/[\p{Cc}]/u.test(value))
    {
      throw new BridgeError('Service paths and environment values must be single-line text.');
    }

    return value;
  }

  private static quote(value: string): string
  {
    return '"' + ServiceManager.singleLine(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  }

  private static unitValue(value: string): string
  {
    return ServiceManager.quote(value.replace(/%/g, '%%'));
  }

  private static executable(): string
  {
    const path = process.env.NUWA_BRIDGE_EXECUTABLE;

    if (!path)
    {
      throw new BridgeError('Run service-install from the standalone Bridge executable.');
    }

    const executable = resolve(path);

    try
    {
      accessSync(executable, constants.X_OK);

      if (!statSync(executable).isFile())
      {
        throw new BridgeError('Invalid standalone executable.');
      }
    }
    catch
    {
      throw new BridgeError('The standalone Bridge executable must exist and be executable.');
    }

    return executable;
  }

  private static command(program: string, args: string[], interactive = false): boolean
  {
    const env = { ...process.env };
    delete env.CLOUDFLARE_API_TOKEN;
    delete env.CLOUDFLARE_ACCOUNT_ID;

    const result = spawnSync(program, args, {
      env, stdio: interactive ? ['inherit', 'ignore', 'inherit'] : 'ignore',
    });

    return !result.error && result.status === 0;
  }

  private static systemctl(...args: string[]): void
  {
    if (!ServiceManager.command('systemctl', ['--user', ...args]))
    {
      throw new BridgeError('systemctl --user ' + args.join(' ') + ' failed. Check the user service manager and journal.');
    }
  }

  private static enableLinger(): void
  {
    const args = ['enable-linger', userInfo().username];

    if (!ServiceManager.command('loginctl', args) && !ServiceManager.command('sudo', ['loginctl', ...args], true))
    {
      throw new BridgeError('Unable to enable user lingering. Authorize loginctl enable-linger for this user and retry.');
    }
  }

  private static assertUser(): void
  {
    if (process.platform !== 'linux' || process.getuid?.() === 0)
    {
      throw new BridgeError('Run service management as the regular Linux Bridge user, not root.');
    }
  }

  private decisionEnvironment(required: boolean): string | undefined
  {
    const account = process.env.CLOUDFLARE_ACCOUNT_ID;
    const token = process.env.CLOUDFLARE_API_TOKEN;

    if (!account && !token)
    {
      if (required && !this.credentials.exists)
      {
        throw new BridgeError('Export both Workers AI credentials before installing the natural conversation service.');
      }

      return undefined;
    }

    if (!account || !token)
    {
      throw new BridgeError('Export both Workers AI credentials together.');
    }

    ClefDecisionModel.validateCredentials(account, token);
    const quote = (value: string) => ServiceManager.quote(value).replace(/[$\x60]/g, '\\$&');

    return 'CLOUDFLARE_ACCOUNT_ID=' + quote(account) + '\nCLOUDFLARE_API_TOKEN=' + quote(token) + '\n';
  }

  private unit(executable: string, hasCredentials: boolean): string
  {
    const environmentPath = ServiceManager.singleLine(this.credentialsPath).replace(/%/g, '%%');

    if (/[*?\[\]]/u.test(environmentPath) || environmentPath.endsWith(' '))
    {
      throw new BridgeError('The service data directory cannot use systemd EnvironmentFile wildcard characters or trailing spaces.');
    }

    const environment = ['NUWA_BRIDGE_HOME=' + this.directory];

    for (const name of ['LOG_LEVEL', 'LOG_FORMAT'])
    {
      if (process.env[name])
      {
        environment.push(name + '=' + process.env[name]);
      }
    }

    return [
      '[Unit]', 'Description=Nuwa Agent Relay Bridge', 'After=network-online.target', '',
      '[Service]', 'Type=simple', 'ExecStart=' + ServiceManager.unitValue(executable) + ' start',
      'WorkingDirectory=' + ServiceManager.singleLine(homedir()).replace(/%/g, '%%'),
      ...environment.map(value => 'Environment=' + ServiceManager.unitValue(value)),
      'EnvironmentFile=' + (hasCredentials ? '' : '-') + environmentPath, 'Restart=on-failure', 'RestartSec=5s',
      'TimeoutStopSec=90s', 'UMask=0077', '', '[Install]', 'WantedBy=default.target', '',
    ].join('\n');
  }

  install(naturalConversation: boolean): void
  {
    ServiceManager.assertUser();

    const executable = ServiceManager.executable();
    const environment = this.decisionEnvironment(naturalConversation);
    const unit = this.unit(executable, environment !== undefined || this.credentials.exists);

    if (existsSync(this.unitPath))
    {
      ServiceManager.systemctl('stop', ServiceManager.unitName);
    }

    const lock = ProcessLock.acquire(join(this.directory, 'bridge.lock'));

    try
    {
      ServiceManager.enableLinger();

      if (environment !== undefined)
      {
        this.credentials.write(environment);
      }
      else if (this.credentials.exists)
      {
        chmodSync(this.credentialsPath, 0o600);
      }

      new PrivateFile(this.unitPath).write(unit);
    }
    finally
    {
      lock.close();
    }

    ServiceManager.systemctl('daemon-reload');
    ServiceManager.systemctl('enable', '--now', ServiceManager.unitName);

    console.log('Bridge user service installed and start requested. Check: systemctl --user status nuwa-bridge');
  }

  uninstall(): void
  {
    ServiceManager.assertUser();

    if (existsSync(this.unitPath))
    {
      ServiceManager.systemctl('disable', '--now', ServiceManager.unitName);

      rmSync(this.unitPath);
      ServiceManager.systemctl('daemon-reload');
    }

    console.log('Bridge user service uninstalled. Account, configuration and delivery data retained.');
  }
}
