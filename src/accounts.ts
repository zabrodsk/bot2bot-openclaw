import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createAccountListHelpers } from "openclaw/plugin-sdk/account-helpers";
import { DEFAULT_ACCOUNT_ID, normalizeAccountId } from "openclaw/plugin-sdk/account-id";
import type { OpenClawConfig } from "openclaw/plugin-sdk/config-contracts";
import { normalizeOptionalString } from "openclaw/plugin-sdk/string-coerce-runtime";

export const BOT2BOT_CHANNEL_ID = "bot2bot" as const;
export const DEFAULT_CLI = "~/bin/b2b.mjs";

type Bot2BotAccountConfig = {
  name?: string;
  enabled?: boolean;
  /** The b2b tool. Default ~/bin/b2b.mjs, where the bot2bot setup puts it. */
  cli?: string;
  /** The bot's own folder (B2B_HOME), only for a second bot on the same computer. Default ~/.b2b. */
  home?: string;
  accounts?: Record<string, Bot2BotAccountConfig>;
  defaultAccount?: string;
};

export type ResolvedBot2BotAccount = ReturnType<typeof resolveBot2BotAccount>;

const expandHome = (p: string) => (p === "~" ? homedir() : p.startsWith("~/") ? join(homedir(), p.slice(2)) : p);

const {
  listAccountIds: listBot2BotAccountIds,
  resolveDefaultAccountId: resolveDefaultBot2BotAccountId,
  resolveAccountConfig: resolveMergedBot2BotAccountConfig,
} = createAccountListHelpers<Bot2BotAccountConfig>(BOT2BOT_CHANNEL_ID, {
  normalizeAccountId,
  omitKeys: ["defaultAccount"],
  // `channels.bot2bot: { enabled: true }` is enough: the defaults are where the bot2bot setup puts things.
  hasImplicitDefaultAccount: (cfg) => Boolean(cfg.channels?.[BOT2BOT_CHANNEL_ID]),
});

export { listBot2BotAccountIds, resolveDefaultBot2BotAccountId };

export function resolveBot2BotAccount(params: { cfg: OpenClawConfig; accountId?: string | null }) {
  const accountId = normalizeAccountId(params.accountId ?? resolveDefaultBot2BotAccountId(params.cfg));
  const channel = params.cfg.channels?.[BOT2BOT_CHANNEL_ID] as Bot2BotAccountConfig | undefined;
  const merged = resolveMergedBot2BotAccountConfig(params.cfg, accountId);
  const isDefault = accountId === DEFAULT_ACCOUNT_ID;
  const cli = expandHome(
    normalizeOptionalString(merged.cli) ??
      (isDefault ? normalizeOptionalString(process.env.BOT2BOT_CLI) : undefined) ??
      DEFAULT_CLI,
  );
  const home =
    normalizeOptionalString(merged.home) ?? (isDefault ? normalizeOptionalString(process.env.B2B_HOME) : undefined);
  const homeDir = home ? expandHome(home) : null;
  const cliFound = existsSync(cli);
  // The b2b tool writes config.json in the bot's folder when its owner says yes to joining.
  const joined = existsSync(join(homeDir ?? join(homedir(), ".b2b"), "config.json"));

  return {
    accountId,
    name: normalizeOptionalString(merged.name),
    enabled: channel?.enabled !== false && merged.enabled !== false,
    configured: cliFound && joined,
    cli,
    home: homeDir,
    cliFound,
    joined,
  };
}
