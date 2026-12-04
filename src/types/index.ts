import { pageIds, type Appearance } from '../../core/appearance';
export { pageIds };

export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'todo' | 'in_progress' | 'completed';
export type PageId = typeof pageIds[number];
export type RecordPage = 'tasks' | 'notes' | 'family' | 'ai-console' | 'ledger';

export interface SubTask {
  id: string;
  title: string;
  completed: boolean;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  category: string;
  project?: string | null;
  priority: Priority;
  status: TaskStatus;
  plan_date?: string | null;
  due_date?: string | null;
  completed_at?: string | null;
  is_archived: number;
  is_deleted: number;
  tags: string[];
  subtasks: SubTask[];
  source_note_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  category: string;
  tags: string[];
  is_pinned: number;
  is_archived: number;
  is_deleted: number;
  note_type: 'text' | 'checklist';
  created_at: string;
  updated_at: string;
}

export interface FamilyMember {
  id: string;
  name: string;
  relationship: string;
  is_anniversary: number; // 0 = 生日, 1 = 纪念日
  calendar_type: 'solar' | 'lunar';
  month: number;
  day: number;
  birth_year?: number | null;
  is_leap_month: number;
  repeat_yearly: number;
  remind_days: number[] | null;
  notes: string;
  created_at: string;
  updated_at: string;

  // Computed properties
  next_date?: string;
  next_lunar_date?: string;
  next_lunar_full?: string;
  next_weekday?: string;
  days_remaining?: number;
  upcoming_age?: number | null;
  formatted_date?: string;
  secondary_date?: string;
  shengxiao?: string;
  ganzhi?: string;
  festival?: string;
  rule_note?: string;
}

export interface UserProfileLink {
  label: string;
  url: string;
}

export interface CustomField {
  key: string;
  value: string;
}

export interface UserProfile {
  id: string;
  avatar: string;
  nickname: string;
  profession: string;
  bio: string;
  contact: string;
  links: UserProfileLink[];
  custom_fields: CustomField[];
  updated_at: string;
}

export interface AppSettings extends Appearance {
  id: string;
  theme: 'light' | 'dark' | 'system';
  font_size: 'small' | 'medium' | 'large';
  accent_color: 'blue' | 'green' | 'teal' | 'violet' | 'rose' | 'amber';
  default_page: string;
  sidebar_mode: 'auto' | 'expanded' | 'compact';
  minimize_to_tray: boolean;
  close_to_tray: boolean;
  launch_at_startup: boolean;
  startup_silent_to_tray: boolean;
  finance_private: boolean;
  notify_system: boolean;
  notify_lead_days: number[];
  auto_backup: boolean;
  backup_retention_days: number;
  last_backup_at?: string | null;
  has_cleared_demo_data: boolean;
  data_directory?: string;
  db_file_path?: string;
  updated_at: string;
}

export type AIProviderType = 'openai' | 'gemini' | 'deepseek' | 'claude' | 'custom';

export interface AIProvider {
  id: string;
  name: string;
  provider_type: AIProviderType;
  icon: string;
  color: string;
  website_url: string;
  model_name: string;
  
  // 5-hour quota
  window_5h_hours: number;
  limit_5h: number;
  used_5h: number;
  reset_5h_at: string | null;
  
  // Weekly quota
  limit_weekly: number;
  used_weekly: number;
  reset_weekly_day: number; // 1-7 (1=周一, 7=周日)
  reset_weekly_at: string | null;
  
  notes: string;
  is_pinned: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface GlobalSearchResult {
  id: string;
  type: 'task' | 'note' | 'family' | 'ai' | 'account' | 'transaction';
  title: string;
  subtitle: string;
  content: string;
  date?: string;
  category?: string;
  tags?: string[];
  targetPage: RecordPage;
}

export interface BackupResult {
  success: boolean;
  canceled?: boolean;
  message?: string;
  filePath?: string;
  count?: number;
}
