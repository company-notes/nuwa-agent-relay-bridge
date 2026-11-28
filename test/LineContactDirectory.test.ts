import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BaseClient } from '@evex-dev/linejs/base';

import { LineContactDirectory } from '../src/LineContactDirectory.js';

class ContactScenario
{
  now = 1000;
  readonly names = new Map([['a', 'Bear'], ['b', 'Bear']]);
  readonly requests: string[][] = [];
  unavailable = false;

  readonly base = {
    profile: { mid: 'bot', displayName: '小媧' },
    talk: {
      getContacts: async ({ mids }: { mids: string[] }) =>
      {
        this.requests.push(mids);

        if (this.unavailable)
        {
          throw new Error('Controlled contact lookup failure');
        }

        return mids.filter(id => this.names.has(id)).map(mid => ({ mid, displayName: this.names.get(mid) }));
      },
    },
  } as unknown as BaseClient;

  readonly directory = new LineContactDirectory(this.base, () => this.now);
}

test('people in the same group need one batched lookup and are refreshed after a rename', async () =>
{
  const s = new ContactScenario();
  const expected = [{ id: 'a', name: 'Bear' }, { id: 'b', name: 'Bear' }, { id: 'bot', name: '小媧' }];

  assert.deepEqual(await s.directory.people(['a', 'b', 'bot']), expected);
  assert.deepEqual(await s.directory.people(['a', 'b', 'bot']), expected);
  assert.deepEqual(s.requests, [['a', 'b']]);

  s.names.set('a', 'New Bear');
  s.now += 5 * 60 * 1000 + 1;

  assert.deepEqual(await s.directory.people(['a', 'b']), [{ id: 'a', name: 'New Bear' }, { id: 'b', name: 'Bear' }]);
});

test('a name lookup outage retains native IDs and recovers when the cache expires', async () =>
{
  const s = new ContactScenario();
  s.unavailable = true;

  assert.deepEqual(await s.directory.people(['a', 'unknown']), [{ id: 'a' }, { id: 'unknown' }]);
  s.unavailable = false;
  s.now += 5 * 60 * 1000 + 1;

  assert.deepEqual(await s.directory.people(['a', 'unknown']), [{ id: 'a', name: 'Bear' }, { id: 'unknown' }]);
});
