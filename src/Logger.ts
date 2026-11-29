import pino from 'pino';
import pretty from 'pino-pretty';

import { BridgeError } from './BridgeError.js';

interface LogFields
{
  native_message_id?: string;
  relay_message_id?: string;
  relay_thread_id?: string;
  reason?: string;
  member_count?: number;
  chat_type?: string;
  probability?: number;
  elapsed_ms?: number;
  bridge_address?: string;
}

export class Logger
{
  private static readonly root = Logger.createRoot();

  private readonly logger: pino.Logger;

  constructor(moduleName: string)
  {
    this.logger = Logger.root.child({ module: moduleName });
  }

  private static createRoot(): pino.Logger
  {
    const format = process.env.LOG_FORMAT ?? (process.stdout.isTTY ? 'pretty' : 'json');
    const level = process.env.LOG_LEVEL ?? 'info';

    if (format !== 'pretty' && format !== 'json')
    {
      throw new BridgeError('LOG_FORMAT must be pretty or json.');
    }

    const options: pino.LoggerOptions = {
      level, base: undefined, timestamp: pino.stdTimeFunctions.isoTime, messageKey: 'event',
    };

    if (format === 'pretty')
    {
      return pino(options, pretty({
        sync: true, colorize: Boolean(process.stdout.isTTY), messageKey: 'event',
        translateTime: 'SYS:yyyy-mm-dd HH:MM:ss.l o', ignore: 'pid,hostname',
      }));
    }

    return pino({
      ...options, formatters: { level: label => ({ level: label }) },
    }, pino.destination({ dest: 1, sync: true }));
  }

  debug(event: string, fields: LogFields = {}): void
  {
    this.logger.debug(fields, event);
  }

  info(event: string, fields: LogFields = {}): void
  {
    this.logger.info(fields, event);
  }

  warning(event: string, fields: LogFields = {}): void
  {
    this.logger.warn(fields, event);
  }

  failure(event: string, error: unknown): void
  {
    const errorType = error instanceof Error ? error.name : 'UnknownError';
    const detail = error instanceof BridgeError ? error.message : undefined;

    this.logger.error({ errorType, ...(detail ? { detail } : {}) }, event);
  }
}
