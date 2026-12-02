import React from 'react';
import { WorkbenchProvider, useWorkbench } from './contexts/WorkbenchContext';
import { AppLayout } from './components/layout/AppLayout';
import { DashboardPage } from './pages/DashboardPage';
import { TasksPage } from './pages/TasksPage';
import { NotesPage } from './pages/NotesPage';
import { FamilyPage } from './pages/FamilyPage';
import { AIConsolePage } from './pages/AIConsolePage';
import { ProfilePage } from './pages/ProfilePage';
import { SettingsPage } from './pages/SettingsPage';

const PageRenderer: React.FC = () => {
  const { currentTab } = useWorkbench();

  switch (currentTab) {
    case 'dashboard':
      return <DashboardPage />;
    case 'tasks':
      return <TasksPage />;
    case 'notes':
      return <NotesPage />;
    case 'family':
      return <FamilyPage />;
    case 'ai-console':
      return <AIConsolePage />;
    case 'profile':
      return <ProfilePage />;
    case 'settings':
      return <SettingsPage />;
    default:
      return <DashboardPage />;
  }
};

export const App: React.FC = () => {
  return (
    <WorkbenchProvider>
      <AppLayout>
        <PageRenderer />
      </AppLayout>
    </WorkbenchProvider>
  );
};
