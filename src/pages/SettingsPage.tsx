import React, { useRef, useState } from 'react';
import { Bell, Database, Download, FolderOpen, Palette, Trash2, Upload } from 'lucide-react';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { useWorkbench } from '../contexts/WorkbenchContext';
import { AppSettings } from '../types';

export function SettingsPage() {
  const { settings, refreshSettings, refreshAll, showToast } = useWorkbench();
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

  const update = (changes: Partial<AppSettings>) => action('settings', async () => {
    await window.electronAPI.settings.update(changes);
    await refreshSettings();
    showToast('设置已保存');
  });

  const backup = (mode: 'export' | 'import') => action(mode, async () => {
    const result = mode === 'export'
      ? await window.electronAPI.backup.exportDialog()
      : await window.electronAPI.backup.importDialog();
    if (result.success) {
      if (mode === 'import') await refreshAll();
      showToast(mode === 'export' ? `已导出备份：${result.filePath}` : result.message || '已恢复备份');
    } else if (result.message !== '操作已取消') {
      showToast(result.message || '备份操作未完成', 'error');
    }
  });

  const clear = () => action('clear', async () => {
    const result = confirmation === 'demo'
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
      <header className="page-heading"><h2>设置与备份</h2></header>
      <div className="settings-form">
        <div className="settings-grid">
          <section className="surface settings-card">
            <div className="section-heading"><span className="section-icon"><Palette size={18} /></span><h3>外观</h3></div>
            <label className="form-field">强调色
              <select value={settings?.accent_color ?? 'blue'} disabled={disabled}
                onChange={event => void update({ accent_color: event.target.value as AppSettings['accent_color'] })}>
                <option value="blue">经典蓝</option><option value="green">森林绿</option><option value="teal">青石色</option>
              </select>
            </label>
            <label className="form-field">界面字号
              <select value={settings?.font_size ?? 'medium'} disabled={disabled}
                onChange={event => void update({ font_size: event.target.value as AppSettings['font_size'] })}>
                <option value="small">紧凑</option><option value="medium">标准</option><option value="large">清晰</option>
              </select>
            </label>
            <label className="form-field">启动默认页面
              <select value={settings?.default_page ?? 'dashboard'} disabled={disabled}
                onChange={event => void update({ default_page: event.target.value })}>
                <option value="dashboard">今日总览</option><option value="tasks">任务与项目</option>
                <option value="notes">随手记</option><option value="family">家人与纪念日</option>
                <option value="ai-console">AI 控制台</option><option value="profile">个人资料</option>
                <option value="settings">设置与备份</option>
              </select>
            </label>
          </section>

          <section className="surface settings-card">
            <div className="section-heading"><span className="section-icon"><Bell size={18} /></span><h3>托盘与通知</h3></div>
            <label className="setting-row"><span><strong>托盘区驻留</strong><small>最小化后双击托盘图标打开工作台</small></span>
              <input type="checkbox" checked={Boolean(settings?.minimize_to_tray)} disabled={disabled}
                onChange={event => void update({ minimize_to_tray: event.target.checked })} />
            </label>
            <label className="setting-row"><span><strong>关闭窗口时留在托盘</strong><small>从托盘菜单选择「退出」可结束程序</small></span>
              <input type="checkbox" checked={Boolean(settings?.close_to_tray) && Boolean(settings?.minimize_to_tray)}
                disabled={disabled || !settings?.minimize_to_tray}
                onChange={event => void update({ close_to_tray: event.target.checked })} />
            </label>
            <label className="setting-row"><span><strong>纪念日系统提醒</strong><small>托盘启用且程序运行时，按记录的提前天数提醒</small></span>
              <input type="checkbox" checked={Boolean(settings?.notify_system)} disabled={disabled}
                onChange={event => void update({ notify_system: event.target.checked })} />
            </label>
          </section>
        </div>

        <section className="surface settings-card">
          <div className="section-heading"><span className="section-icon"><Database size={18} /></span><h3>本地备份</h3></div>
          <label className="setting-row"><span><strong>每日自动备份</strong><small>程序运行时，每个本地日期保存一份</small></span>
            <input type="checkbox" checked={Boolean(settings?.auto_backup)} disabled={disabled}
              onChange={event => void update({ auto_backup: event.target.checked })} />
          </label>
          <label className="form-field w-fit">自动备份保留天数
            <input type="number" aria-label="自动备份保留天数" min={1} max={365}
              key={settings?.backup_retention_days} defaultValue={settings?.backup_retention_days || 7}
              disabled={disabled} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
              onBlur={event => {
                const days = event.currentTarget.valueAsNumber;
                if (Number.isInteger(days) && days >= 1 && days <= 365 && days !== settings?.backup_retention_days) {
                  void update({ backup_retention_days: days });
                } else {
                  event.currentTarget.value = String(settings?.backup_retention_days || 7);
                }
              }} />
          </label>
          <p className="muted">最近备份 {settings?.last_backup_at ? new Date(settings.last_backup_at).toLocaleString('zh-CN') : '尚未执行'}</p>
          {settings?.data_directory && <p className="data-directory">{settings.data_directory}</p>}
          <div className="setting-actions">
            <button type="button" className="button primary" disabled={disabled} onClick={() => void backup('export')}>
              <Download size={16} />{pending === 'export' ? '正在导出…' : '导出备份'}
            </button>
            <button type="button" className="button" disabled={disabled} onClick={() => void backup('import')}>
              <Upload size={16} />{pending === 'import' ? '正在恢复…' : '恢复备份'}
            </button>
            <button type="button" className="button" disabled={!settings} onClick={() => void action('folder', async () => {
              await window.electronAPI.system.openUserDataDir();
            })}><FolderOpen size={16} />打开数据目录</button>
          </div>
        </section>

        <section className="surface settings-card settings-danger">
          <div className="section-heading"><span className="section-icon rose"><Trash2 size={18} /></span><h3>清理数据</h3></div>
          <div className="setting-actions">
            <button type="button" className="button" disabled={disabled} onClick={() => setConfirmation('demo')}>清除演示数据</button>
            <button type="button" className="button danger" disabled={disabled} onClick={() => setConfirmation('all')}>清空工作台记录</button>
          </div>
        </section>
      </div>
      <ConfirmModal isOpen={confirmation !== null} title={confirmation === 'demo' ? '清除演示数据' : '清空工作台记录'}
        message={confirmation === 'demo' ? '删除预置的演示记录。' : '将删除任务、笔记、家人纪念日、AI 配置和历史代码记录。可先导出备份。'}
        confirmText={confirmation === 'demo' ? '清除演示数据' : '确认清空'} isDanger
        onConfirm={clear} onCancel={() => setConfirmation(null)} />
    </div>
  );
}
