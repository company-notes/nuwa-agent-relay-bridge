import type { NativePerson } from './Contracts.js';

export enum TextAddressee
{
  Unclear = 1,
  Assistant = 2,
  Other = 3,
  Ambiguous = 4,
}

export class ExplicitAddressing
{
  private readonly names = new Map<string, Set<string>>();

  constructor(private readonly assistantID: string, assistantName: string, members: readonly NativePerson[])
  {
    this.add(assistantID, assistantName);

    for (const member of members)
    {
      if (member.name)
      {
        const name = ExplicitAddressing.normalize(member.name);
        this.add(member.id, name);
        this.add(member.id, name.split('|', 1)[0]!);
      }
    }
  }

  private static normalize(text: string): string
  {
    return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').replace(/\s*\|\s*/gu, '|').trim();
  }

  private add(id: string, name: string): void
  {
    const normalized = ExplicitAddressing.normalize(name);

    if (!normalized)
    {
      return;
    }

    const ids = this.names.get(normalized) ?? new Set<string>();
    ids.add(id);
    this.names.set(normalized, ids);
  }

  private static matches(text: string, name: string, mention: boolean): boolean
  {
    if (!text.startsWith(name))
    {
      return false;
    }

    const suffix = text.slice(name.length);
    return suffix === '' || /^\s*[:,]/u.test(suffix) || (mention && /^\s/u.test(suffix));
  }

  resolve(body: string): TextAddressee
  {
    const normalized = ExplicitAddressing.normalize(body);
    const mention = normalized.startsWith('@');
    const text = mention ? normalized.slice(1).trimStart() : normalized;
    const candidates = [...this.names].sort(([a], [b]) => b.length - a.length);

    for (const [name, ids] of candidates)
    {
      if (!ExplicitAddressing.matches(text, name, mention))
      {
        continue;
      }

      if (ids.size > 1)
      {
        return TextAddressee.Ambiguous;
      }

      return ids.has(this.assistantID) ? TextAddressee.Assistant : TextAddressee.Other;
    }

    return TextAddressee.Unclear;
  }

  referencesAssistant(body: string): boolean
  {
    const text = ExplicitAddressing.normalize(body);

    return [...this.names].some(([name, ids]) => ids.has(this.assistantID) && text.includes(name));
  }
}
