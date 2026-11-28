import type { MessagingBackend, NativeGroup, NativeIdentity, NativePerson } from './Contracts.js';

export class ParticipantIdentity
{
  constructor(private readonly backend: MessagingBackend) {}

  async resolve(senderID: string, group?: NativeGroup): Promise<NativeIdentity>
  {
    const ids = [...new Set([senderID, ...(group?.memberIDs ?? [])])];
    const people = new Map((await this.backend.people(ids)).map(person => [person.id, person]));
    const identify = (id: string): NativePerson => people.get(id) ?? { id };

    return {
      sender: identify(senderID),
      ...(group ? { group: { id: group.id, name: group.name, members: group.memberIDs.map(identify) } } : {}),
    };
  }
}
