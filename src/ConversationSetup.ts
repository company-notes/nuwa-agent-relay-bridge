import type { Interface } from 'node:readline/promises';

import type { LINEGroup } from './LineGroupDirectory.js';
import { Selection } from './Selection.js';
import { GroupActivationPolicy, type ConversationSettings } from './GroupActivationPolicy.js';
import { BridgeError } from './BridgeError.js';

export class ConversationSetup
{
  constructor(private readonly input: Interface, private readonly groups: () => Promise<LINEGroup[]>) {}

  async select(previous?: ConversationSettings): Promise<ConversationSettings | undefined>
  {
    console.log('Natural group conversation recognizes explicit textual calls locally and sends bounded recent text to Cloudflare Workers AI when semantic addressee classification is needed.');
    console.log('Enabled groups use cloud processing, contextual forwarding and local retention of up to 30 recent turns for seven days. Inform group members of this behavior.');

    const groups = await this.groups();
    const enabled = new Set(previous?.approved_groups.map(group => group.id));
    const numbers: number[] = [];

    groups.forEach((group, index) =>
    {
      const checked = enabled.has(group.id);

      if (checked)
      {
        numbers.push(index + 1);
      }

      console.log(`${index + 1}. [${checked ? 'x' : ' '}] ${group.name} (${group.memberIDs.length} members)`);
    });

    const current = numbers.join(',') || 'none';
    console.log('Currently enabled: ' + current);

    if (enabled.size > numbers.length)
    {
      console.log(`${enabled.size - numbers.length} previously enabled group(s) are not currently listed.`);
    }

    console.log('Enter all group numbers to enable, separated by commas (replaces the current selection).');
    console.log('Press Enter to keep current settings. Enter 0 to disable all.');

    const selection = (await this.input.question(`Selection [${current}]: `)).trim();

    if (!selection)
    {
      return previous;
    }

    if (selection === '0')
    {
      await this.confirm('Disable natural conversation for all groups (type yes): ');
      return undefined;
    }

    const selected = Selection.parse(groups, selection);

    const name = (await this.input.question('Assistant chat name [' + (previous?.assistant_name ?? '小媧') + ']: ')).trim()
      || previous?.assistant_name || '小媧';
    const settings = { assistant_name: name, approved_groups: selected.map(group => ({ id: group.id })) };

    GroupActivationPolicy.validate(settings);

    await this.confirm('Enable natural conversation for the selected groups (type yes): ');
    return settings;
  }

  private async confirm(prompt: string): Promise<void>
  {
    const confirmation = (await this.input.question(prompt)).trim();

    if (confirmation !== 'yes')
    {
      throw new BridgeError('Natural group conversation setup was not confirmed.');
    }
  }
}
