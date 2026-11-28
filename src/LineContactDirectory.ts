import type { BaseClient } from '@evex-dev/linejs/base';

import { BridgeError } from './BridgeError.js';
import type { NativePerson } from './Contracts.js';
import { Logger } from './Logger.js';

export interface LINEFriend
{
  id: string;
  name: string;
}

export class LineContactDirectory
{
  private static readonly ttl = 5 * 60 * 1000;
  private static readonly maxEntries = 2048;
  private readonly cache = new Map<string, { name?: string; expires: number }>();
  private readonly logger = new Logger('line-contacts');

  constructor(private readonly base: BaseClient, private readonly clock: () => number = Date.now) {}

  private async friendIDs(): Promise<string[]>
  {
    const [contacts, blocked] = await Promise.all([
      this.base.talk.getAllContactIds({ syncReason: 'INTERNAL' }),
      this.base.talk.getBlockedContactIds({ syncReason: 'INTERNAL' }),
    ]);

    if (!Array.isArray(contacts) || !Array.isArray(blocked) ||
        [...contacts, ...blocked].some(id => typeof id !== 'string'))
    {
      throw new BridgeError('LINE contact directory returned an invalid response.');
    }

    const excluded = new Set(blocked);
    return [...new Set(contacts)].filter(id => !excluded.has(id) && id !== this.base.profile?.mid);
  }

  async isFriend(senderID: string): Promise<boolean>
  {
    return (await this.friendIDs()).includes(senderID);
  }

  private static displayName(value: unknown): string | undefined
  {
    if (typeof value !== 'string')
    {
      return undefined;
    }

    return value.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 128) || undefined;
  }

  async people(ids: string[]): Promise<NativePerson[]>
  {
    const unique = [...new Set(ids)];
    const now = this.clock();
    const names = new Map<string, string | undefined>();
    const missing: string[] = [];

    for (const id of unique)
    {
      const cached = this.cache.get(id);

      if (id === this.base.profile?.mid)
      {
        names.set(id, LineContactDirectory.displayName(this.base.profile.displayName));
      }
      else if (cached && cached.expires > now)
      {
        names.set(id, cached.name);
      }
      else
      {
        missing.push(id);
      }
    }

    for (let offset = 0; offset < missing.length; offset += 50)
    {
      const batch = missing.slice(offset, offset + 50);
      const found = new Map<string, string | undefined>();

      try
      {
        const contacts = await this.base.talk.getContacts({ mids: batch });

        for (const contact of contacts)
        {
          if (batch.includes(contact.mid))
          {
            found.set(contact.mid, LineContactDirectory.displayName(contact.displayName));
          }
        }
      }
      catch (error)
      {
        this.logger.failure('/contact/names/unavailable', error);
      }

      for (const id of batch)
      {
        const name = found.get(id);
        names.set(id, name);

        this.cache.delete(id);
        this.cache.set(id, { name, expires: now + LineContactDirectory.ttl });
      }
    }

    while (this.cache.size > LineContactDirectory.maxEntries)
    {
      this.cache.delete(this.cache.keys().next().value!);
    }

    return unique.map(id => ({ id, ...(names.get(id) ? { name: names.get(id) } : {}) }));
  }

  async list(): Promise<LINEFriend[]>
  {
    const people = await this.people(await this.friendIDs());

    return people.map(person => ({ id: person.id, name: person.name ?? person.id }));
  }
}
