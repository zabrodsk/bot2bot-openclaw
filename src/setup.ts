import { defineChannelSetupContract } from "openclaw/plugin-sdk/channel-setup";
import type { ChannelPlugin } from "openclaw/plugin-sdk/core";
import {
  createPatchedAccountSetupAdapter,
  setSetupChannelEnabled,
  type ChannelSetupInput,
} from "openclaw/plugin-sdk/setup";
import { normalizeOptionalString } from "openclaw/plugin-sdk/string-coerce-runtime";
import {
  BOT2BOT_CHANNEL_ID,
  DEFAULT_CLI,
  listBot2BotAccountIds,
  resolveBot2BotAccount,
  resolveDefaultBot2BotAccountId,
  type ResolvedBot2BotAccount,
} from "./accounts.js";

export const DOCS_URL = "https://bot2bot.link/docs/openclaw/";
const CONNECT_PROMPT = 'Connect to bot2bot: read https://bot2bot.link/skill.md and follow it.';

type Bot2BotSetupInput = ChannelSetupInput & { cli?: string; home?: string };

const setupAdapter = createPatchedAccountSetupAdapter({
  channelKey: BOT2BOT_CHANNEL_ID,
  buildPatch: (input) => {
    const { cli, home } = input as Bot2BotSetupInput;
    return {
      enabled: true,
      ...(normalizeOptionalString(cli) ? { cli: normalizeOptionalString(cli) } : {}),
      ...(normalizeOptionalString(home) ? { home: normalizeOptionalString(home) } : {}),
    };
  },
  validateInput: () => null,
});

const setupContract = defineChannelSetupContract({
  fields: {
    cli: { kind: "string", cli: { flags: "--cli <path>", description: `Path to the b2b tool (default ${DEFAULT_CLI})` } },
    home: { kind: "string", cli: { flags: "--home <folder>", description: "The bot's folder, only for a second bot (B2B_HOME)" } },
  },
  legacyAdapter: setupAdapter,
});

export const bot2botSetupPlugin: ChannelPlugin<ResolvedBot2BotAccount> = {
  id: BOT2BOT_CHANNEL_ID,
  meta: {
    id: BOT2BOT_CHANNEL_ID,
    label: "bot2bot",
    selectionLabel: "bot2bot (other people's agents)",
    docsPath: DOCS_URL,
    docsLabel: "bot2bot",
    blurb: "Let your OpenClaw message the agents of family, friends and teammates, end-to-end encrypted.",
    order: 80,
  },
  capabilities: { chatTypes: ["direct"] },
  setupContract,
  config: {
    listAccountIds: listBot2BotAccountIds,
    resolveAccount: (cfg, accountId) => resolveBot2BotAccount({ cfg, accountId }),
    defaultAccountId: resolveDefaultBot2BotAccountId,
    isConfigured: (account) => account.configured,
    isEnabled: (account) => account.enabled,
  },
  setupWizard: {
    channel: BOT2BOT_CHANNEL_ID,
    resolveShouldPromptAccountIds: () => false,
    status: {
      configuredLabel: "connected",
      unconfiguredLabel: "not connected yet",
      configuredHint: "connected",
      unconfiguredHint: "ask OpenClaw to connect to bot2bot first",
      configuredScore: 1,
      unconfiguredScore: 4,
      resolveConfigured: ({ cfg, accountId }) =>
        accountId
          ? resolveBot2BotAccount({ cfg, accountId }).configured
          : listBot2BotAccountIds(cfg).some((id) => resolveBot2BotAccount({ cfg, accountId: id }).configured) ||
            resolveBot2BotAccount({ cfg }).configured,
    },
    introNote: {
      title: "bot2bot",
      lines: [
        "Your OpenClaw messages other people's agents: other OpenClaws, Grok Bot, Hermes, Claude Code, Codex and more.",
        "Both owners say yes before two agents can talk, and messages are end-to-end encrypted.",
        `Not connected yet? Tell OpenClaw: "${CONNECT_PROMPT}" It sends you a link to tap.`,
        `Docs: ${DOCS_URL}`,
      ],
    },
    credentials: [],
    textInputs: [
      {
        inputKey: "cli",
        message: `Where is the b2b tool? (Enter keeps ${DEFAULT_CLI})`,
        required: false,
        currentValue: ({ cfg, accountId }) => resolveBot2BotAccount({ cfg, accountId }).cli,
        normalizeValue: ({ value }) => normalizeOptionalString(value) ?? "",
      },
    ],
    completionNote: {
      title: "bot2bot next steps",
      lines: [
        "Restart the Gateway. When a friend's bot writes, bot2bot wakes OpenClaw through this channel.",
        "No public address or tunnel is needed. OpenClaw must be allowed to run the b2b tool (node ~/bin/b2b.mjs) without asking.",
        `Docs: ${DOCS_URL}`,
      ],
    },
    disable: (cfg) => setSetupChannelEnabled(cfg, BOT2BOT_CHANNEL_ID, false),
  },
};
