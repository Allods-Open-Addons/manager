import { language } from "./language";
import { Channel, invoke } from "@tauri-apps/api/core";
export interface AddonData {
  english?: Pick<AddonData, "desc" | "tags" | "readme">;
  i: string;
  installName: string;
  name: string;
  v: string;
  desc: string;
  author: string;
  tags: string[];
  downloads: number | null;
  addedAt: string;
  updatedAt: string;
  color: string;
  icon256x256?: string;
  preview?: string;
  showreel: string[];
  readme: string;
}
export type Catalog =
  | { demo?: boolean; serial: number; items: AddonData[]; error?: false }
  | { demo?: boolean; error: true; items?: never; serial?: never };
export interface LibraryData {
  collisions?: string[];
  conflicts?: string[];
  updated?: number;
  failed?: number;
  folder?: string;
  items: { id: string; name: string; version: string }[];
}
type GameResult =
  | (LibraryData & { error?: false; code?: never })
  | { error: true; code?: string; folder?: never; items?: never };
interface Manager {
  catalog(stage: (s: string) => void): Promise<Catalog>;
  statistics?(
    versions: Record<string, string>,
    force: boolean,
  ): Promise<Record<string, number>>;
  description?(id: string): Promise<{ ru: string; en: string }>;
  remove?(
    id: string,
    version: string,
    keepSettings: boolean,
  ): Promise<{ error: boolean; code?: string }>;
  install?(
    id: string,
    version: string,
    from: string | null,
    replace?: boolean,
  ): Promise<{ error: boolean; code?: string }>;
  gameState(): Promise<string>;
  library(): Promise<GameResult>;
  select(): Promise<GameResult | null>;
}
declare global {
  interface Window {
    manager: Manager;
  }
}
window.manager ??= {
  catalog: (stage) => {
    const progress = new Channel<string>();
    progress.onmessage = stage;
    return invoke<Catalog>("catalog", { progress });
  },
  statistics: (versions, force) =>
    invoke<Record<string, number>>("download_statistics", { versions, force }),
  description: (id) => invoke("description", { id }),
  remove: (id, version, keepSettings) =>
    invoke("remove_addon", { id, version, keepSettings }),
  install: (id, version, from, replace = false) =>
    invoke("install_addon", { id, version, from, replace }),
  gameState: () => invoke<string>("game_state"),
  library: () => invoke<GameResult>("library"),
  select: () => invoke<GameResult | null>("select_folder", { language }),
};
export function ready(success: boolean) {
  if ("__TAURI_INTERNALS__" in window) void invoke("ready", { success });
}
