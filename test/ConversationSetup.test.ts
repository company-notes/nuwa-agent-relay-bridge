import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Interface } from 'node:readline/promises';

import { ConversationSetup } from '../src/ConversationSetup.js';
import type { ConversationSettings } from '../src/GroupActivationPolicy.js';

class SetupScenario
{
  readonly groups = [
    { id: 'company', name: 'Company', memberIDs: ['bot', 'owner', 'employee'] },
    { id: 'test', name: 'Test group', memberIDs: ['bot', 'owner', 'test-member'] },
  ];

  readonly prompts: string[] = [];

  constructor(private readonly answers: string[]) {}

  readonly input = {
    question: async (prompt: string) =>
    {
      this.prompts.push(prompt);
      assert.ok(this.answers.length, 'Unexpected question: ' + prompt);

      return this.answers.shift()!;
    },
  } as unknown as Interface;

  readonly setup = new ConversationSetup(this.input, async () => this.groups);

  static previous: ConversationSettings = { assistant_name: '小媧', approved_groups: [{ id: 'company' }] };
}

test('opening natural conversation settings displays enabled groups and Enter keeps the existing selection and name', async t =>
{
  const s = new SetupScenario(['']);
  const output = t.mock.method(console, 'log', () => {});

  assert.deepEqual(await s.setup.select(SetupScenario.previous), SetupScenario.previous);
  assert.equal(s.prompts.length, 1);

  const lines = output.mock.calls.map(call => call.arguments.join(' ')).join('\n');

  assert.match(lines, /1\. \[x\] Company/);
  assert.match(lines, /2\. \[ \] Test group/);
  assert.match(lines, /Currently enabled: 1/);
});

test('selecting both group numbers keeps the company enabled and adds the test group', async () =>
{
  const s = new SetupScenario(['1,2', '', 'yes']);

  assert.deepEqual(await s.setup.select(SetupScenario.previous), {
    assistant_name: '小媧', approved_groups: [{ id: 'company' }, { id: 'test' }],
  });
});

test('selecting only the test group replaces the previous selection', async () =>
{
  const s = new SetupScenario(['2', '', 'yes']);

  assert.deepEqual(await s.setup.select(SetupScenario.previous), {
    assistant_name: '小媧', approved_groups: [{ id: 'test' }],
  });
});

test('zero explicitly disables all groups after confirmation', async () =>
{
  const s = new SetupScenario(['0', 'yes']);

  assert.equal(await s.setup.select(SetupScenario.previous), undefined);
  assert.equal(s.prompts.length, 2);
});

test('declining disablement or entering a mixed zero selection does not replace settings', async () =>
{
  for (const answers of [['0', 'no'], ['0,2']])
  {
    const s = new SetupScenario(answers);

    await assert.rejects(s.setup.select(SetupScenario.previous));
  }
});

test('Enter on first setup leaves the feature disabled and preserves an existing selection even when a group is not listed', async () =>
{
  const initial = new SetupScenario(['']);

  assert.equal(await initial.setup.select(), undefined);

  const previous = { assistant_name: '小媧', approved_groups: [{ id: 'unlisted' }] };
  const existing = new SetupScenario(['']);

  assert.deepEqual(await existing.setup.select(previous), previous);
});
