import { defineSetupPluginEntry } from "openclaw/plugin-sdk/channel-core";
import { bot2botSetupPlugin } from "./src/setup.js";

export default defineSetupPluginEntry(bot2botSetupPlugin);
