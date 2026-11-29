import type { NativeMessage } from './Contracts.js';
import type { ConversationDecision, DecisionInput } from './ConversationDecision.js';
import { ConversationWindow } from './ConversationWindow.js';
import { ConversationHistory } from './ConversationHistory.js';
import { GroupMode, GroupPolicy, type GroupApproval, type GroupMembership, type GroupSettings } from './GroupPolicy.js';
import { BridgeError } from './BridgeError.js';
import { Logger } from './Logger.js';
import { ExplicitAddressing, TextAddressee } from './ExplicitAddressing.js';

export interface ConversationSettings
{
  assistant_name: string;
  approved_groups: GroupApproval[];
}

interface Activation
{
  context?: string;
}

export class GroupActivationPolicy
{
  static readonly threshold = 0.8;
  private static readonly cooldown = 30_000;
  private readonly enabled: ReadonlySet<string>;
  private readonly logger = new Logger('group-activation');
  private retryAt = 0;

  constructor(private readonly history: ConversationHistory, groupSettings: GroupSettings,
    private readonly settings?: ConversationSettings, private readonly decision?: ConversationDecision,
    private readonly clock: () => number = Date.now)
  {
    this.enabled = GroupActivationPolicy.enabledGroups(settings, groupSettings);
    this.history.reconcile(this.enabled);
    this.prune();
  }

  static enabledGroups(settings: ConversationSettings | undefined, groupSettings: GroupSettings): ReadonlySet<string>
  {
    if (!settings || groupSettings.mode === GroupMode.Disabled)
    {
      return new Set();
    }

    GroupActivationPolicy.validate(settings);
    const allowed = new Set(groupSettings.approved_groups.map(group => group.id));

    return new Set(settings.approved_groups.filter(group => GroupPolicy.allows(group.id, groupSettings.mode, allowed))
      .map(group => group.id));
  }

  static validate(settings: ConversationSettings): void
  {
    if (!settings || typeof settings.assistant_name !== 'string' || !settings.assistant_name.trim() ||
        settings.assistant_name.length > 64 || /[\p{Cc}\p{Cf}]/u.test(settings.assistant_name))
    {
      throw new BridgeError('Invalid conversation assistant name.');
    }

    GroupPolicy.validate({ mode: GroupMode.Allowlist, approved_groups: settings.approved_groups });
  }

  prune(): void
  {
    this.history.prune(this.clock());
  }

  authorizesContext(groupID: string): boolean
  {
    return this.enabled.has(groupID);
  }

  async activate(groupID: string, membership: GroupMembership, message: NativeMessage, addressed: boolean, accountID: string): Promise<Activation | undefined>
  {
    const direct = addressed || membership.memberCount === 2;

    if (!this.authorizesContext(groupID))
    {
      return direct ? {} : this.skip(message, 'not_enabled');
    }

    const name = this.settings!.assistant_name;
    const now = this.clock();
    this.history.prune(now);

    const window = direct ? undefined : this.history.window(groupID, message.messageID);
    this.history.append(groupID, message.messageID, message.body, now, message.senderID, message.identity?.sender.name);

    if (!window)
    {
      return {};
    }

    if (message.mentionsOther || message.replyToID)
    {
      return this.skip(message, 'addressed_elsewhere');
    }

    const addressing = new ExplicitAddressing(accountID, name, message.identity?.group?.members ?? []);
    const addressee = addressing.resolve(message.body);

    if (addressee === TextAddressee.Other || addressee === TextAddressee.Ambiguous)
    {
      return this.skip(message, addressee === TextAddressee.Ambiguous ? 'ambiguous_text_address' : 'addressed_elsewhere');
    }

    if (addressee !== TextAddressee.Assistant)
    {
      if (!this.decision || now < this.retryAt)
      {
        return this.skip(message, 'decision_unavailable');
      }

      if (message.body.length > ConversationWindow.maxText)
      {
        return this.skip(message, 'message_too_long');
      }

      if (!window.hasAssistant && !addressing.referencesAssistant(message.body))
      {
        return this.skip(message, 'no_assistant_context');
      }
    }

    const { input, speakers } = window.snapshot(name, message.senderID, message.body, now, message.identity?.sender.name);

    if (addressee === TextAddressee.Assistant)
    {
      this.logger.info('/group/conversation/addressed', {
        native_message_id: message.messageID, reason: 'explicit_text',
      });
    }
    else if (!await this.classify(message, input))
    {
      return undefined;
    }

    return { context: JSON.stringify({ history: input.history, speakers, currentSpeaker: input.latest.speaker, currentTime: input.latest.time }) };
  }

  private async classify(message: NativeMessage, input: DecisionInput): Promise<boolean>
  {
    const start = this.clock();

    try
    {
      const probability = await this.decision!.probabilityOfAddress(input);

      if (!Number.isFinite(probability) || probability < 0 || probability > 1)
      {
        throw new BridgeError('Invalid decision probability.');
      }

      const forward = probability >= GroupActivationPolicy.threshold;
      this.logger.info('/group/conversation/decided', {
        native_message_id: message.messageID, reason: forward ? 'addressed' : 'not_addressed',
        probability, elapsed_ms: Math.max(0, this.clock() - start),
      });

      return forward;
    }
    catch (error)
    {
      this.retryAt = this.clock() + GroupActivationPolicy.cooldown;
      this.logger.failure('/group/conversation/failed', error);

      return false;
    }
  }

  private skip(message: NativeMessage, reason: string): undefined
  {
    this.logger.info('/group/conversation/skipped', { native_message_id: message.messageID, reason });
    return undefined;
  }

  recordReply(groupID: string, body: string, nativeID: string): void
  {
    if (this.authorizesContext(groupID))
    {
      const now = this.clock();
      this.history.prune(now);

      this.history.append(groupID, nativeID, body, now);
    }
  }
}
