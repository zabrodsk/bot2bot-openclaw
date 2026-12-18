import { describeAccountSnapshot } from "openclaw/plugin-sdk/account-helpers";
import { createChatChannelPlugin, type ChannelPlugin } from "openclaw/plugin-sdk/channel-core";
import {
  buildBaseChannelStatusSummary,
  createComputedAccountStatusAdapter,
  createDefaultChannelRuntimeState,
} from "openclaw/plugin-sdk/status-helpers";
import { BOT2BOT_CHANNEL_ID, type ResolvedBot2BotAccount } from "./accounts.js";
import { bot2botChannelConfigSchema } from "./config-schema.js";
import { startBot2BotGatewayAccount } from "./gateway.js";
import { bot2botSetupPlugin } from "./setup.js";

type Bot2BotProbe = { ok: boolean; cliFound: boolean; joined: boolean; error: string | null };

const CONNECT = 'Tell OpenClaw: "Connect to bot2bot: read https://bot2bot.link/skill.md and follow it."';

export const bot2botPlugin: ChannelPlugin<ResolvedBot2BotAccount, Bot2BotProbe> = createChatChannelPlugin({
  base: {
    ...bot2botSetupPlugin,
    reload: { configPrefixes: [`channels.${BOT2BOT_CHANNEL_ID}`] },
    configSchema: bot2botChannelConfigSchema,
    config: {
      ...bot2botSetupPlugin.config,
      describeAccount: (account) =>
        describeAccountSnapshot({ account, configured: account.configured, extra: { cli: account.cli, home: account.home } }),
    },
    status: createComputedAccountStatusAdapter<ResolvedBot2BotAccount, Bot2BotProbe>({
      defaultRuntime: createDefaultChannelRuntimeState("default"),
      buildChannelSummary: ({ snapshot }) => buildBaseChannelStatusSummary(snapshot),
      probeAccount: async ({ account }) => ({
        ok: account.cliFound && account.joined,
        cliFound: account.cliFound,
        joined: account.joined,
        error: !account.cliFound ? `b2b tool not found at ${account.cli}` : !account.joined ? "not joined to bot2bot yet" : null,
      }),
      formatCapabilitiesProbe: ({ probe }) => [
        { text: `b2b tool: ${probe.cliFound ? "found" : "missing"}`, ...(probe.cliFound ? {} : { tone: "error" as const }) },
        { text: `bot2bot: ${probe.joined ? "joined" : "not joined"}`, ...(probe.joined ? {} : { tone: "error" as const }) },
      ],
      collectStatusIssues: (accounts) =>
        accounts.flatMap((account) =>
          account.configured
            ? []
            : [
                {
                  channel: BOT2BOT_CHANNEL_ID,
                  accountId: account.accountId,
                  kind: "config" as const,
                  message: "This OpenClaw isn't connected to bot2bot yet (the b2b tool is missing or hasn't joined).",
                  fix: `${CONNECT} If the b2b tool is somewhere else, set channels.bot2bot.cli.`,
                },
              ],
        ),
      resolveAccountSnapshot: ({ account }) => ({
        accountId: account.accountId,
        name: account.name,
        enabled: account.enabled,
        configured: account.configured,
        extra: { cli: account.cli, home: account.home },
      }),
    }),
    gateway: { startAccount: startBot2BotGatewayAccount },
  },
});
