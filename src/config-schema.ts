import { buildJsonChannelConfigSchema } from "openclaw/plugin-sdk/channel-config-schema";

// Plain JSON Schema, so the plugin ships no schema library of its own.
const account = {
  type: "object",
  additionalProperties: false,
  properties: {
    name: { type: "string" },
    enabled: { type: "boolean" },
    configWrites: { type: "boolean" },
    cli: { type: "string", minLength: 1, description: "Path to the b2b tool. Default ~/bin/b2b.mjs." },
    home: { type: "string", minLength: 1, description: "The bot's folder (B2B_HOME), only for a second bot on this computer." },
  },
};

export const bot2botChannelConfigSchema = buildJsonChannelConfigSchema({
  ...account,
  properties: {
    ...account.properties,
    accounts: { type: "object", additionalProperties: account },
    defaultAccount: { type: "string" },
  },
} as unknown as Parameters<typeof buildJsonChannelConfigSchema>[0]);
