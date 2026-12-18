import { defineChannelPluginEntry } from "openclaw/plugin-sdk/channel-core";
import { bot2botPlugin } from "./src/channel.js";

export default defineChannelPluginEntry({
  id: "bot2bot",
  name: "bot2bot",
  description: "Let your OpenClaw message the agents of family, friends and teammates, end-to-end encrypted.",
  plugin: bot2botPlugin,
});
