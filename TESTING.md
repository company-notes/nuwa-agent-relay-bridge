# Testing Nuwa Agent Relay Bridge

## Acceptance model

The product's primary scenario is a real person sending a request in LINE, the intended AI assistant receiving and processing it, and the person seeing the reply in the original chat. Each layer provides its own evidence: Relay acceptance, mailbox receipt, Wake acceptance, AI handling, native submission and visible reply. The complete product test includes the last stage.

Use real SQLite databases in temporary directories for automated tests. Controlled substitutes for LINE and Relay prove the Bridge's behavior at those service boundaries. Live acceptance uses an authorized isolated organization, LINE account and restricted assistant.

## Released behavior: essential scenarios

| Scenario | Expected result |
| --- | --- |
| Private conversations | Two permitted users receive interleaved delayed replies in their own chats; ordinary follow-ups retain the active thread. |
| Topics and quotes | An explicit new topic creates a thread; a valid quote selects its original thread within the same chat. |
| Duplicate input and retry | Persist and reuse the same submission identifier and plan; duplicate native events produce one logical submission. |
| Restart and delivery reconciliation | Preserve pending records, conversation mapping and confirmed delivery; ambiguous native submission remains uncertain. |
| Authorization and routes | Excluded senders, self messages, unknown quote targets, unexpected Relay senders and unrelated threads cannot trigger unauthorized work or delivery. |
| Inbox window | A saturated 100-message window without a known checkpoint requires reconciliation. |
| Contact policy | Friends and Allowlist govern inbound requests and delayed replies; configuration and authorization persist across upgrades. |
| Participant identity | The same person's private and group messages carry the same ID; people with identical names remain distinct. Include the current group name and members even if silent. Rename, restart and retry preserve the accepted identity snapshot; lookup failures leave IDs available. |
| Content | Text and valid public sticker artifact links reach Relay; private media type notices are accurate. |
| Group access and activation | Disabled is the default; a current member of an allowed group can mention the assistant, receive an original-group reply and quote it after restart. Two-member groups accept ordinary messages; larger groups forward native mentions, @All and valid assistant quotes. In enabled natural-conversation groups, unambiguous textual calls or positive semantic decisions activate the assistant; unrelated chatter stays local. Invalid quotes do not establish activation. |
| Stable group identity | Validate the joined-group directory, matching group ID, actual member map and account/sender membership even with a conflicting chat-type label. Ordinary member changes preserve Group ID, settings, active thread, quotes and delayed replies. The Bridge stops sending after it leaves the group. |
| Operator diagnostics | Verify readable interactive-style and JSON service logs, timestamps, severity filtering, message correlation and omission of raw external exceptions and credentials. Verify standalone packaging includes the logger. |
| Service lifecycle | Install from the standalone executable with existing exported credentials and a custom data directory, start and enable the user service, refresh credentials on reinstall, preserve data on uninstall, and report command failures. Exercise missing credentials, disabled natural conversation, foreground lock contention and repeated uninstall. Use real temporary files and the CLI with controlled systemd command boundaries; verify actual logout, boot and restart separately on a Linux host. |
| Process locking | A real child process holds the OS lock; a competing process is rejected. After forced termination a new process acquires the existing lock file. |

## Assistant cutover and group activation

- Switch the designated assistant while preserving account identity, policies and historical evidence. New conversations route to the new assistant. Pending submissions, historical quotes, delayed replies and interrupted configuration migrations obey the cutover contract. Switching back creates another generation. Verify the prior pilot's persisted private and group routes migrate and remain available before cutover.
- Authorize automatic conversation in a verified two-member group; use a direct mention, native @All or assistant quote in larger groups, with optional approved semantic activation. Verify sender membership at intake and Bridge membership at submission; test member joins and departures, group-size transitions, stable Allowlist selection, self messages, duplicate ambient events and @All.

## Natural group conversation

Verify the configuration command displays current group selections, preserves all saved settings on Enter (including temporarily unlisted groups), replaces the selection only with explicit group numbers, and disables all only after explicit zero and confirmation. Invalid or declined selections leave the previous settings intact.

Exercise copied text without native Mention metadata, the configured name and available full display name, punctuation and Unicode-width variants, model failure or absence, another member's name or native mention, shared short and identical full names, native mention disambiguation, and third-person or quoted references. Confirm explicit textual calls bypass the model, retain the original Thread and receive a reply in the original group; disablement blocks pending contextual calls and other groups remain isolated. Verify long explicit requests reach Relay in full while retained text remains bounded, and name changes or restarts preserve accepted identity snapshots.

Exercise a multi-member group with natural conversation enabled with a real assistant introduction, natural follow-up, unrelated human conversation, direct name, explicit mentions of other members, duplicate events and a native mention during model failure. Verify distinct group and assistant-generation isolation, continuation across roster changes, seven-day expiry and startup deletion, bounded text, thirty-turn history, multi-hour and next-day follow-ups after restart, intervening human conversation and timestamp propagation, named local speaker labels with distinct IDs mapped only in accepted Relay context, cooldown recovery, persisted snapshot retry and feature disablement before submission. Upgrade an existing roster-based configuration and SQLite schema; preserve the original thread, pending submission identity, exact transmitted body and retained dialogue, then continue with new members. Exercise the authenticated Workers AI HTTP contract, including malformed probabilities and non-success responses. Synthetic live-provider evaluation uses representative Traditional Chinese dialogue and measures actual probabilities and latency without private production conversations; it supplements the deterministic automated scenarios. Validate real LINE behavior separately.

## Live integration baseline

The [v0.1.13 milestone evidence](https://github.com/company-notes/nuwa-agent-relay-bridge/pull/16#issuecomment-7248933833) records operator-observed LINE replies, exact native/Relay message and thread correlation, classifier probabilities, and measured stage durations. Use the demonstrated textual call, unaddressed background statement, second-person question, and pronoun-free continuation as regression acceptance scenarios. A successful result requires visible replies in the original group and the same Relay Thread, with no standalone response to the background statement. Record new dated observations in the PR or issue for the tested release. The baseline does not replace the remaining live acceptance or establish a general classifier accuracy rate.

## Additional live acceptance

Introduce an identified person privately, then verify recognition of the same ID in another chat without mistaking a second person with the same display name. Verify the receiving platform's actual memory rather than assuming metadata establishes relationships.

Demonstrate native AI context and business-tool permission isolation with separate harmless markers across simultaneous chats. Verify the systemd unit's startup and restart on the target host. Durable receive replay requires its own implementation and acceptance.

## Engineering verification

Follow [CODE_PRINCIPLES.md](CODE_PRINCIPLES.md). Run `npm install --ignore-scripts`, `npm run check` and `npm test`. For a regression, demonstrate the failing scenario (RED), repair it and run the same scenario (GREEN), then run the complete suite. Perform a separate Rule 20 review of logical vertical spacing after functionality passes; rerun validation.

CI builds the standalone Linux x64 and ARM64 executables on native runners and starts each from a separate directory without Node.js on PATH. It verifies version, help and safe unconfigured status behavior. Release immutable versioned executables and SHA256 checksums.

## Live acceptance and performance

Follow the [operating guide](docs/Pilot.md#verify-operation-and-diagnose-failures). Verify real account login, Nuwa OAuth, intended AI handling, original-thread reply and LINE visibility. Exercise private and group continuation, separate chats, membership changes, restart, text and stickers. Record actual native Message IDs, Relay Message IDs and Thread IDs in the acceptance record. Measure request acceptance, Wake, assistant reply and native return separately when timestamps are available. Keep dated results in PRs or issues, and use released artifacts to establish availability.
