import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AIProvider, AppSettings, FamilyMember, Note, PageId, RecordPage, Task, UserProfile, pageIds } from '../types';
import { calculateNextAnniversary, formatDateYMD } from '../lib/lunar';

interface ToastState {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

interface RecordTarget {
  page: RecordPage;
  id: string;
}

interface WorkbenchContextType {
  ready: boolean;
  today: string;
  currentTab: PageId;
  setCurrentTab: (tab: PageId) => Promise<boolean>;
  openRecord: (page: RecordPage, id: string) => Promise<boolean>;
  recordTarget: RecordTarget | null;
  consumeRecordTarget: (target: RecordTarget) => void;
  registerDraftSaver: (save: () => Promise<boolean>) => () => void;
  tasks: Task[];
  refreshTasks: () => Promise<void>;
  notes: Note[];
  refreshNotes: () => Promise<void>;
  familyMembers: FamilyMember[];
  refreshFamily: () => Promise<void>;
  aiProviders: AIProvider[];
  refreshAIProviders: () => Promise<void>;
  userProfile: UserProfile | null;
  refreshProfile: () => Promise<void>;
  settings: AppSettings | null;
  refreshSettings: () => Promise<void>;
  refreshAll: () => Promise<void>;
  toasts: ToastState[];
  showToast: (message: string, type?: ToastState['type']) => void;
  removeToast: (id: string) => void;
  searchOpen: boolean;
  searchText: string;
  openSearch: (text?: string) => void;
  closeSearch: () => void;
  quickCaptureOpen: boolean;
  setQuickCaptureOpen: (open: boolean) => void;
}

const WorkbenchContext = createContext<WorkbenchContextType | undefined>(undefined);

export const WorkbenchProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [today, setToday] = useState(() => formatDateYMD(new Date()));
  const [currentTab, setTab] = useState<PageId>('dashboard');
  const [recordTarget, setRecordTarget] = useState<RecordTarget | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [family, setFamily] = useState<FamilyMember[]>([]);
  const [aiProviders, setAiProviders] = useState<AIProvider[]>([]);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [toasts, setToasts] = useState<ToastState[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const draftSaver = useRef<(() => Promise<boolean>) | null>(null);
  const navigation = useRef(0);

  const removeToast = useCallback((id: string) => {
    setToasts(previous => previous.filter(toast => toast.id !== id));
  }, []);

  const showToast = useCallback((message: string, type: ToastState['type'] = 'success') => {
    const id = crypto.randomUUID();
    setToasts(previous => [
      ...previous.filter(toast => toast.message !== message || toast.type !== type).slice(-1),
      { id, message, type },
    ]);
    setTimeout(() => removeToast(id), type === 'error' ? 6500 : 3200);
  }, [removeToast]);

  const registerDraftSaver = useCallback((save: () => Promise<boolean>) => {
    draftSaver.current = save;
    return () => {
      if (draftSaver.current === save) draftSaver.current = null;
    };
  }, []);

  const saveDraft = useCallback(async () => {
    const save = draftSaver.current;
    return save ? save() : true;
  }, []);

  const goTo = useCallback(async (page: PageId, target: RecordTarget | null) => {
    const request = ++navigation.current;
    if (!(await saveDraft()) || request !== navigation.current) return false;
    setTab(page);
    setRecordTarget(target);
    return true;
  }, [saveDraft]);

  const setCurrentTab = useCallback((tab: PageId) => goTo(tab, null), [goTo]);
  const openRecord = useCallback((page: RecordPage, id: string) => goTo(page, { page, id }), [goTo]);
  const consumeRecordTarget = useCallback((target: RecordTarget) => {
    setRecordTarget(current => current === target ? null : current);
  }, []);

  const openSearch = useCallback((query = '') => {
    setSearchText(query);
    setQuickCaptureOpen(false);
    setSearchOpen(true);
  }, []);

  const closeSearch = useCallback(() => setSearchOpen(false), []);

  const read = useCallback(async <T,>(name: string, load: () => Promise<T>, apply: (value: T) => void) => {
    if (!window.electronAPI) return;
    try {
      apply(await load());
    } catch (error) {
      console.error(name, error);
      showToast(`${name}未能加载`, 'error');
    }
  }, [showToast]);

  const refreshTasks = useCallback(() =>
    read('任务', () => window.electronAPI.tasks.getAll({ includeArchived: true, includeDeleted: true }), setTasks), [read]);
  const refreshNotes = useCallback(() =>
    read('笔记', () => window.electronAPI.notes.getAll({ includeArchived: true, includeDeleted: true }), setNotes), [read]);
  const refreshFamily = useCallback(() =>
    read('纪念日', () => window.electronAPI.family.getAll(), setFamily), [read]);
  const refreshAIProviders = useCallback(() =>
    read('AI 服务商', () => window.electronAPI.ai.getAll(), setAiProviders), [read]);
  const refreshProfile = useCallback(() =>
    read('个人资料', () => window.electronAPI.profile.get(), setUserProfile), [read]);
  const refreshSettings = useCallback(() =>
    read('设置', () => window.electronAPI.settings.get(), setSettings), [read]);

  const refreshAll = useCallback(async () => {
    await Promise.all([refreshTasks(), refreshNotes(), refreshFamily(), refreshAIProviders(), refreshProfile(), refreshSettings()]);
  }, [refreshTasks, refreshNotes, refreshFamily, refreshAIProviders, refreshProfile, refreshSettings]);

  const familyMembers = useMemo(() => {
    const now = new Date();
    return family.map(member => ({ ...member, ...calculateNextAnniversary(member, now) }))
      .sort((a, b) => (a.days_remaining ?? 999) - (b.days_remaining ?? 999));
  }, [family, today]);

  useEffect(() => {
    let active = true;
    const initialLoad = async () => {
      await Promise.all([
        refreshTasks(), refreshNotes(), refreshFamily(), refreshAIProviders(), refreshProfile(),
        read<AppSettings>('设置', () => window.electronAPI.settings.get(), initialSettings => {
          if (!active) return;
          setSettings(initialSettings);
          const start = pageIds.find(page => page === initialSettings?.default_page);
          if (start) setTab(start);
        }),
      ]);
      if (active) setReady(true);
    };
    void initialLoad();
    return () => { active = false; };
  }, [read, refreshTasks, refreshNotes, refreshFamily, refreshAIProviders, refreshProfile]);

  useEffect(() => {
    const updateDate = () => setToday(formatDateYMD(new Date()));
    const onFocus = () => {
      updateDate();
      void refreshAIProviders();
    };
    const timer = setInterval(updateDate, 5000);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', updateDate);
    const stopClose = window.electronAPI?.system.onBeforeClose(saveDraft);
    const stopMaintenance = window.electronAPI?.system.onMaintenance(error => {
      updateDate();
      void refreshSettings();
      if (error) showToast(error, 'error');
    });
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', updateDate);
      stopClose?.();
      stopMaintenance?.();
    };
  }, [refreshAIProviders, refreshSettings, saveDraft, showToast]);

  useEffect(() => {
    const dates = aiProviders.flatMap(item => [item.reset_5h_at, item.reset_weekly_at])
      .map(date => date ? Date.parse(date) : NaN).filter(Number.isFinite);
    if (dates.length === 0) return;
    const delay = Math.max(500, Math.min(Math.min(...dates) - Date.now() + 100, 2_147_483_647));
    const timer = setTimeout(() => void refreshAIProviders(), delay);
    return () => clearTimeout(timer);
  }, [aiProviders, refreshAIProviders]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.repeat) return;
      if (event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openSearch();
      } else if (event.key.toLowerCase() === 'n') {
        event.preventDefault();
        closeSearch();
        setQuickCaptureOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openSearch, closeSearch]);

  return (
    <WorkbenchContext.Provider value={{
      ready, today, currentTab, setCurrentTab, openRecord, recordTarget, consumeRecordTarget, registerDraftSaver,
      tasks, refreshTasks, notes, refreshNotes, familyMembers, refreshFamily, aiProviders, refreshAIProviders,
      userProfile, refreshProfile, settings, refreshSettings, refreshAll, toasts, showToast, removeToast,
      searchOpen, searchText, openSearch, closeSearch, quickCaptureOpen, setQuickCaptureOpen,
    }}>
      {children}
    </WorkbenchContext.Provider>
  );
};

export function useWorkbench() {
  const context = useContext(WorkbenchContext);
  if (!context) throw new Error('useWorkbench must be used within the workbench');
  return context;
}
