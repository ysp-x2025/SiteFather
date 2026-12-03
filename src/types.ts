export interface AuthUser {
  id: number;
  telegram_id: string;
  username: string | null;
  first_name: string;
  created_at: string;
}

export interface WebsiteSummary {
  id: number;
  owner_id: number;
  display_name: string;
  description: string;
  slug: string;
  pages_id: string;
  cf_project_name: string | null;
  cf_deployment_id: string | null;
  icon_url: string | null;
  hosting_url: string;
  target_pages_url: string;
  hosting_provider: 'cloudflare_pages' | 'local';
  status: 'published' | 'paused' | 'draft';
  created_at: string;
  updated_at: string;
}

export interface WebsiteFile {
  id: number;
  website_id: number;
  file_path: string;
  storage_key: string;
  file_size: number;
  mime_type: string;
  created_at: string;
}

export interface WebsiteVersion {
  id: number;
  website_id: number;
  version_number: number;
  storage_location: string;
  created_at: string;
}

export interface WebsiteDetail extends WebsiteSummary {
  files: WebsiteFile[];
  versions: WebsiteVersion[];
  settings: Record<string, string>;
  preview_url: string;
}

export interface HealthInfo {
  ok: boolean;
  service: string;
  botConfigured: boolean;
  allowBrowserDevAuth: boolean;
  botUsername: string;
  storageDriver: string;
  cloudflarePagesConfigured: boolean;
  hostingProvider: 'cloudflare_pages' | 'local';
}
