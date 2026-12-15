import logger from "../logger/logger";

// Les routes sont importées statiquement (et non lues dans le dossier au démarrage)
// pour que tout soit inclus dans le .exe compilé avec `bun build --compile`.
import api from "../../routes/api";
import cloudstorage from "../../routes/cloudstorage";
import data from "../../routes/data";
import discovery from "../../routes/discovery";
import eos from "../../routes/eos";
import events from "../../routes/events";
import habanero from "../../routes/habanero";
import lightswitch from "../../routes/lightswitch";
import matchmaking from "../../routes/matchmaking";
import mcp from "../../routes/mcp";
import oauth from "../../routes/oauth";
import storefront from "../../routes/storefront";
import timeline from "../../routes/timeline";

const ROUTES: Record<string, () => void> = {
  api,
  cloudstorage,
  data,
  discovery,
  eos,
  events,
  habanero,
  lightswitch,
  matchmaking,
  mcp,
  oauth,
  storefront,
  timeline,
};

export function loadRoutes(): void {
  for (const [name, register] of Object.entries(ROUTES)) {
    try {
      register();
    } catch (error) {
      logger.error(`Error loading route ${name}: ${(error as Error).message}`);
    }
  }
}
