import { Picker } from '../components/common/Picker';
import { Checkbox } from '../components/common/Checkbox';
import React, { useRef, useState } from 'react';
import { Bell, Database, Download, FolderOpen, Monitor, Trash2, Upload } from 'lucide-react';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { useWorkbench } from '../contexts/WorkbenchContext';
import { useAppearance } from '../appearance/Appearance';
import { AppSettings } from '../types';

export function SettingsPage() {
  const { settings, refreshSettings, refreshAll, showToast } = useWorkbench();
  const { flush } = useAppearance();
  const [pending, setPending] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<'demo' | 'all' | null>(null);
  const running = useRef(false);

  const action = async (name: string, work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setPending(name);
    try {
      await work();
    } catch (error) {
      showToast(`操作未完成：${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      running.current = false;
      setPending(null);
    }
  };

  const update = (changes: Partial<AppSettings>, onFailure?: () => void) =>
    action('settings', async () => {
      try {
        await window.electronAPI.settings.update(changes);
        if (await refreshSettings()) showToast('设置已保存');
      } catch (error) {
        onFailure?.();
        throw error;
      }
    });

  const backup = (mode: 'export' | 'database' | 'import') =>
    action(mode, async () => {
      if (!(await flush())) return;
      const result =
        mode !== 'import'
          ? await window.electronAPI.backup.exportDialog(mode === 'export' ? 'full' : 'database')
          : await window.electronAPI.backup.importDialog();
      if (result.success) {
        if (mode === 'import') await refreshAll();
        showToast(mode !== 'import' ? `已导出备份：${result.filePath}` : result.message || '已恢复备份');
      } else if (!result.canceled && result.message !== '操作已取消') {
        showToast(result.message || '备份操作未完成', 'error');
      }
    });

  const clear = () =>
    action('clear', async () => {
      if (!(await flush())) return;
      const result =
        confirmation === 'demo'
          ? await window.electronAPI.settings.clearDemoData()
          : await window.electronAPI.settings.resetAll();
      if (!result.success) throw new Error(result.message);
      await refreshAll();
      setConfirmation(null);
      showToast(result.message);
    });

  const disabled = Boolean(pending) || !settings;

  return (
    <div className="page-container settings-page">
      <header className="page-heading">
        <h2>设置与备份</h2>
      </header>
      <div className="settings-form settings-columns">
        <div className="settings-column">
          <section className="surface settings-card">
            <div className="section-heading">
              <span className="section-icon">
                <Monitor size={18} />
              </span>
              <h3>启动与导航</h3>
            </div>
            <label className="form-field">
              启动默认页面
              <Picker
                aria-label="启动默认页面"
                value={settings?.default_page ?? 'dashboard'}
                disabled={disabled}
                onValueChange={(value) => void update({ default_page: value })}
              >
                <option value="dashboard">今日总览</option>
                <option value="tasks">任务与项目</option>
                <option value="notes">随手记</option>
                <option value="family">家人与纪念日</option>
                <option value="ledger">记账本</option>
                <option value="ai-console">AI 控制台</option>
                <option value="profile">个人资料</option>
                <option value="settings">设置与备份</option>
              </Picker>
            </label>

            <label className="setting-row">
              <span>
                <strong>开机自动启动</strong>
                <small>登录 Windows 时启动工作台</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={!!settings?.launch_at_startup}
                disabled={disabled}
                onChange={(event) => void update({ launch_at_startup: event.target.checked })}
              />
            </label>
            <label className="setting-row">
              <span>
                <strong>开机时静默启动到托盘</strong>
                <small>开启自动启动和托盘驻留后生效</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={Boolean(settings?.startup_silent_to_tray && settings?.launch_at_startup && settings?.minimize_to_tray)}
                disabled={disabled || !settings?.launch_at_startup || !settings?.minimize_to_tray}
                onChange={(event) => void update({ startup_silent_to_tray: event.target.checked })}
              />
            </label>
          </section>
          <section className="surface settings-card">
            <div className="section-heading">
              <span className="section-icon">
                <Database size={18} />
              </span>
              <h3>本地备份</h3>
            </div>
            <label className="setting-row">
              <span>
                <strong>每日自动备份</strong>
                <small>程序运行时，每个本地日期保存一份</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={Boolean(settings?.auto_backup)}
                disabled={disabled}
                onChange={(event) => void update({ auto_backup: event.target.checked })}
              />
            </label>
            <label className="form-field w-fit">
              自动备份保留天数
              <input
                type="number"
                aria-label="自动备份保留天数"
                min={1}
                max={365}
                key={settings?.backup_retention_days}
                defaultValue={settings?.backup_retention_days || 7}
                disabled={disabled}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
                }}
                onBlur={(event) => {
                  const input = event.currentTarget;
                  const days = input.valueAsNumber;
                  const fallback = String(settings?.backup_retention_days || 7);
                  if (
                    Number.isInteger(days) &&
                    days >= 1 &&
                    days <= 365 &&
                    days !== settings?.backup_retention_days
                  ) {
                    void update({ backup_retention_days: days }, () => { input.value = fallback; });
                  } else {
                    input.value = fallback;
                  }
                }}
              />
            </label>
            <p className="muted">完整备份包含工作台记录、设置和当前自定义壁纸。每日自动备份保存数据库。</p>
            <p className="muted">
              最近备份{' '}
              {settings?.last_backup_at
                ? new Date(settings.last_backup_at).toLocaleString('zh-CN')
                : '尚未执行'}
            </p>
            {settings?.data_directory && <p className="data-directory">{settings.data_directory}</p>}
            <div className="setting-actions">
              <button
                type="button"
                className="button primary"
                disabled={disabled}
                onClick={() => void backup('export')}
              >
                <Download size={16} />
                {pending === 'export' ? '正在导出…' : '导出完整备份'}
              </button>
              <button
                type="button"
                className="button"
                disabled={disabled}
                onClick={() => void backup('database')}
              >
                仅导出数据库
              </button>
              <button
                type="button"
                className="button"
                disabled={disabled}
                onClick={() => void backup('import')}
              >
                <Upload size={16} />
                {pending === 'import' ? '正在恢复…' : '恢复备份'}
              </button>
              <button
                type="button"
                className="button"
                disabled={disabled}
                onClick={() =>
                  void action('folder', async () => {
                    await window.electronAPI.system.openUserDataDir();
                  })
                }
              >
                <FolderOpen size={16} />
                打开数据目录
              </button>
            </div>
          </section>
        </div>
        <div className="settings-column">
          <section className="surface settings-card">
            <div className="section-heading">
              <span className="section-icon">
                <Bell size={18} />
              </span>
              <h3>托盘与通知</h3>
            </div>
            <label className="setting-row">
              <span>
                <strong>托盘区驻留</strong>
                <small>最小化后双击托盘图标打开工作台</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={Boolean(settings?.minimize_to_tray)}
                disabled={disabled}
                onChange={(event) => void update({ minimize_to_tray: event.target.checked })}
              />
            </label>
            <label className="setting-row">
              <span>
                <strong>关闭窗口时留在托盘</strong>
                <small>从托盘菜单选择「退出」可结束程序</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={Boolean(settings?.close_to_tray) && Boolean(settings?.minimize_to_tray)}
                disabled={disabled || !settings?.minimize_to_tray}
                onChange={(event) => void update({ close_to_tray: event.target.checked })}
              />
            </label>

            <label className="setting-row">
              <span>
                <strong>纪念日系统提醒</strong>
                <small>托盘启用且程序运行时，按记录的提前天数提醒</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={Boolean(settings?.notify_system)}
                disabled={disabled}
                onChange={(event) => void update({ notify_system: event.target.checked })}
              />
            </label>
            <fieldset className="reminder-presets">
              <legend>默认提前提醒</legend>
              <div>
                {[14, 7, 3, 1, 0].map((day) => (
                  <label key={day}>
                    <Checkbox
                      checked={!!settings?.notify_lead_days.includes(day)}
                      disabled={disabled}
                      onChange={(e) => {
                        const current = settings?.notify_lead_days ?? [];
                        void update({
                          notify_lead_days: e.target.checked
                            ? [...current, day].sort((a, b) => b - a)
                            : current.filter((n) => n !== day),
                        });
                      }}
                    />
                    {day ? day + ' 天' : '当天'}
                  </label>
                ))}
              </div>
            </fieldset>
          </section>
          <section className="surface settings-card settings-danger">
            <div className="section-heading">
              <span className="section-icon rose">
                <Trash2 size={18} />
              </span>
              <h3>清理数据</h3>
            </div>
            <div className="setting-actions">
              {settings && !settings.has_cleared_demo_data && (
                <button type="button" className="button" disabled={disabled} onClick={() => setConfirmation('demo')}>
                  清除演示数据
                </button>
              )}
              <button
                type="button"
                className="button danger"
                disabled={disabled}
                onClick={() => setConfirmation('all')}
              >
                清空工作台记录
              </button>
            </div>
          </section>
        </div>
      </div>
      <ConfirmModal
        isOpen={confirmation !== null}
        title={confirmation === 'demo' ? '清除演示数据' : '清空工作台记录'}
        message={
          confirmation === 'demo'
            ? '删除预置的演示记录。'
            : '将删除任务、笔记、家人纪念日、AI 配置、全部账本账户与流水、预算和历史代码记录。可先导出备份。'
        }
        confirmText={confirmation === 'demo' ? '清除演示数据' : '确认清空'}
        isDanger
        onConfirm={clear}
        onCancel={() => setConfirmation(null)}
      />
    </div>
  );
}
