export interface User {
  id: number;
  name: string;
  email: string;
  title: string;
  role: "admin" | "sub";
  modules: string[];
}
export interface Task {
  id: number;
  owner: number;
  title: string;
  date: string;
  time: string;
  done: number | boolean;
}
export type Network =
  | "instagram"
  | "facebook"
  | "linkedin"
  | "youtube"
  | "x"
  | "pinterest";
export type Kind = "image" | "reel" | "story" | "video" | "text";
export interface BrandSettings {
  ig_collaborators?: string;
  yt_tags?: string;
  yt_category?: string;
  th_reply_control?: "everyone" | "accounts_you_follow" | "mentioned_only";
  li_visibility?: "PUBLIC" | "CONNECTIONS";
}
export interface Company {
  id: number;
  name: string;
  settings?: BrandSettings;
}
export interface Account extends Company {
  network: Network;
  company: number;
  enabled: number;
  expires: number;
  sandbox: number;
}
export interface Workspace {
  companies: Company[];
  accounts: Account[];
  ready: Network[];
  live: boolean;
  limit: number;
  callback: string;
}
export interface Asset {
  id: string;
  name: string;
  size: number;
  video: number;
  width: number;
  height: number;
  duration: number;
}
export interface Delivery {
  id: number;
  account: number;
  status: string;
  error: string;
  remote: string;
  updated: number;
}
export interface Post extends Omit<Asset, "id" | "name"> {
  id: number;
  title: string;
  kind: Kind;
  caption: string;
  media: string | null;
  filename: string;
  due: number;
  privacy: string;
  kids: number;
  revision: number;
  author?: string;
  settings?: Record<string, Record<string, unknown>>;
  thumbnail?: string;
  deliveries: Delivery[];
}
export type Scope = { company: number; account: number };

export interface CatalogFile extends Asset {
  title: string;
  kind: Kind | "";
  company: number;
  account: number;
  revision: number;
  kinds: Kind[];
  companies: number[];
  accounts: number[];
  example: string | null;
  uses: number;
  created: number;
}
export interface FolderCounts {
  account_posts: Record<number, number>;
  company_posts: Record<number, number>;
  companies: Record<number, number>;
  accounts: Record<number, number>;
  unfiled: number;
}
