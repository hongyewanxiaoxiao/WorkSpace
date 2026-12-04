import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AIProvider, AppSettings, FamilyMember, Note, PageId, RecordPage, Task, UserProfile, pageIds } from '../types';
import { calculateNextAnniversary, formatDateYMD } from '../lib/lunar';

import { emptyBook, type Book } from '../../core/finance';

import { useShowToast, type ShowToast } from '../components/common/Toast';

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
  book: Book;
  refreshBook: () => Promise<boolean>;
  tasks: Task[];
  refreshTasks: () => Promise<boolean>;
  notes: Note[];
  refreshNotes: () => Promise<boolean>;
  familyMembers: FamilyMember[];
  refreshFamily: () => Promise<boolean>;
  aiProviders: AIProvider[];
  refreshAIProviders: () => Promise<boolean>;
  userProfile: UserProfile | null;
  refreshProfile: () => Promise<boolean>;
  settings: AppSettings | null;
  refreshSettings: () => Promise<boolean>;
  refreshAll: () => Promise<void>;
  showToast: ShowToast;
  searchOpen: boolean;
  searchText: string;
  openSearch: (text?: string) => void;
  closeSearch: () => void;
  quickCaptureOpen: boolean;
  setQuickCaptureOpen: (open: boolean) => void;
}

const WorkbenchContext = createContext<WorkbenchContextType | undefined>(undefined);

export const WorkbenchProvider: React.FC<{ children: React.ReactNode; initial:AppSettings | null }> = ({ children, initial }) => {
  const [ready, setReady] = useState(false);
  const [today, setToday] = useState(() => formatDateYMD(new Date()));
  const [currentTab, setTab] = useState<PageId>(() => pageIds.find(p=>p===initial?.default_page) ?? 'dashboard');
  const [recordTarget, setRecordTarget] = useState<RecordTarget | null>(null);
  const [book, setBook] = useState<Book>(emptyBook);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [family, setFamily] = useState<FamilyMember[]>([]);
  const [aiProviders, setAiProviders] = useState<AIProvider[]>([]);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(initial);
  const showToast = useShowToast();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const draftSavers = useRef(new Set<() => Promise<boolean>>());
  const navigation = useRef(0);
  const reads = useRef(new Map<string, number>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const registerDraftSaver = useCallback((save: () => Promise<boolean>) => {
    draftSavers.current.add(save);
    return () => { draftSavers.current.delete(save); };
  }, []);

  const saveDraft = useCallback(async () => {
    const results = await Promise.all([...draftSavers.current].map(save => save()));
    return results.every(Boolean);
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

  const read = useCallback(async function fetchLatest<T>(name: string, load: () => Promise<T>, apply: (value: T) => void): Promise<boolean> {
    if (!window.electronAPI) return false;
    const request = (reads.current.get(name) ?? 0) + 1;
    reads.current.set(name, request);
    try {
      const value = await load();
      if (!mounted.current || reads.current.get(name) !== request) return false;
      apply(value);
      return true;
    } catch (error) {
      if (mounted.current && reads.current.get(name) === request) {
        console.error(name, error);
        showToast(`${name}未能加载`, 'error', () => void fetchLatest(name, load, apply));
      }
      return false;
    }
  }, [showToast]);

  const refreshBook = useCallback(() => read('记账本', () => window.electronAPI.ledger.get(), setBook), [read]);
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
    await Promise.all([refreshBook(), refreshTasks(), refreshNotes(), refreshFamily(), refreshAIProviders(), refreshProfile(), refreshSettings()]);
  }, [refreshBook, refreshTasks, refreshNotes, refreshFamily, refreshAIProviders, refreshProfile, refreshSettings]);

  const familyMembers = useMemo(() => {
    const now = new Date();
    return family.map(member => ({ ...member, ...calculateNextAnniversary(member, now) }))
      .sort((a, b) => {
        const aPast = a.days_remaining < 0, bPast = b.days_remaining < 0;
        return aPast === bPast ? (aPast ? b.days_remaining - a.days_remaining : a.days_remaining - b.days_remaining) : aPast ? 1 : -1;
      });
  }, [family, today]);

  useEffect(() => {
    let active = true;
    const initialLoad = async () => {
      await Promise.all([
        refreshBook(), refreshTasks(), refreshNotes(), refreshFamily(), refreshAIProviders(), refreshProfile(),
        initial || read<AppSettings>('设置', () => window.electronAPI.settings.get(), initialSettings => {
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
  }, [initial, read, refreshBook, refreshTasks, refreshNotes, refreshFamily, refreshAIProviders, refreshProfile]);

  useEffect(() => {
    let midnight: number;
    const updateDate = () => {
      clearTimeout(midnight);
      const now = new Date();
      setToday(formatDateYMD(now));
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      midnight = window.setTimeout(updateDate, Math.max(50, next.getTime() - now.getTime() + 50));
    };
    const onFocus = () => {
      updateDate();
      void refreshAIProviders();
    };
    const onVisibility = () => {
      updateDate();
      if (!document.hidden && document.documentElement.dataset.hostHidden !== 'true') {
        void refreshAIProviders();
      }
    };
    updateDate();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('workbench-visibility', onVisibility);
    const stopClose = window.electronAPI?.system.onBeforeClose(saveDraft);
    const stopMaintenance = window.electronAPI?.system.onMaintenance(error => {
      updateDate();
      void refreshSettings();
      if (error) showToast(error, 'error');
    });
    return () => {
      clearTimeout(midnight);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('workbench-visibility', onVisibility);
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
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.repeat ||
        event.isComposing || event.defaultPrevented || !ready) return;
      const key = event.key.toLowerCase();
      if (key !== 'k' && key !== 'n') return;
      event.preventDefault();
      if (document.querySelector('[data-modal-open] > .modal-panel:not(.search-dialog,.capture-dialog)')) return;
      if (key === 'k') {
        openSearch();
      } else {
        closeSearch();
        setQuickCaptureOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openSearch, closeSearch, ready]);

  const value = useMemo<WorkbenchContextType>(() => ({
    ready, today, currentTab, setCurrentTab, openRecord, recordTarget, consumeRecordTarget, registerDraftSaver,
    book, refreshBook, tasks, refreshTasks, notes, refreshNotes, familyMembers, refreshFamily, aiProviders, refreshAIProviders,
    userProfile, refreshProfile, settings, refreshSettings, refreshAll, showToast,
    searchOpen, searchText, openSearch, closeSearch, quickCaptureOpen, setQuickCaptureOpen,
  }), [
    ready, today, currentTab, setCurrentTab, openRecord, recordTarget, consumeRecordTarget, registerDraftSaver,
    book, refreshBook, tasks, refreshTasks, notes, refreshNotes, familyMembers, refreshFamily, aiProviders, refreshAIProviders,
    userProfile, refreshProfile, settings, refreshSettings, refreshAll, showToast,
    searchOpen, searchText, openSearch, closeSearch, quickCaptureOpen,
  ]);

  return (
    <WorkbenchContext.Provider value={value}>
      {children}
    </WorkbenchContext.Provider>
  );
};

export function useWorkbench() {
  const context = useContext(WorkbenchContext);
  if (!context) throw new Error('useWorkbench must be used within the workbench');
  return context;
}
