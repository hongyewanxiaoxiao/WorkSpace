import React, { useRef, useState } from 'react';
import { ExternalLink, Globe, Key, Plus, Save, Trash2, UserRound } from 'lucide-react';
import { useWorkbench } from '../contexts/WorkbenchContext';
import { UserProfile } from '../types';

const avatars = ['👨‍💻', '👩‍💻', '👤', '🚀', '🐱', '🐶', '🦊', '🌿', '💡', '⭐', '🎯', '☕'];
const empty: Omit<UserProfile, 'id' | 'updated_at'> = {
  avatar: '👤', nickname: '', profession: '', bio: '', contact: '', links: [], custom_fields: [],
};

export function ProfilePage() {
  const { userProfile, refreshProfile, showToast } = useWorkbench();
  const [draft, setForm] = useState<typeof empty | null>(null);
  const form = draft ?? userProfile ?? empty;
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await window.electronAPI.profile.update({
        ...form, nickname: form.nickname.trim(),
        links: form.links.map(link => ({ label: link.label.trim(), url: link.url.trim() })).filter(link => link.label || link.url),
        custom_fields: form.custom_fields.filter(item => item.key.trim() || item.value.trim()),
      });
      if (await refreshProfile()) {
        setForm(current => current === form ? null : current);
        showToast('个人资料已保存');
      }
    } catch (error) {
      showToast(`保存失败：${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const savedLinks = userProfile?.links.filter(link => link.url) ?? [];

  const open = async (url: string) => {
    try {
      await window.electronAPI.system.openExternal(url);
    } catch (error) {
      showToast(`无法打开网址：${error instanceof Error ? error.message : String(error)}`, 'error');
    }
  };

  return (
    <form className="page-container settings-form profile-page" onSubmit={save}>
      <header className="page-heading">
        <h2>个人资料</h2>
        <button type="submit" className="button primary" disabled={saving}><Save size={16} />{saving ? '保存中…' : '保存资料'}</button>
      </header>

      <section className="surface settings-card">
        <div className="section-heading"><span className="section-icon"><UserRound size={18} /></span><h3>基本资料</h3></div>
        <div className="profile-avatar-list" aria-label="头像">
          {[...new Set([form.avatar, ...avatars])].map(avatar => (
            <button key={avatar} type="button" className="avatar-option" aria-label={`选择头像 ${avatar}`}
              aria-pressed={form.avatar === avatar} onClick={() => setForm({ ...form, avatar })}>{avatar}</button>
          ))}
        </div>
        <div className="settings-grid">
          <label className="form-field">昵称<input value={form.nickname} onChange={event => setForm({ ...form, nickname: event.target.value })} /></label>
          <label className="form-field">职业或身份<input value={form.profession} onChange={event => setForm({ ...form, profession: event.target.value })} /></label>
          <label className="form-field">联系方式<input value={form.contact} onChange={event => setForm({ ...form, contact: event.target.value })} /></label>
        </div>
        <label className="form-field">自我介绍<textarea rows={3} value={form.bio} onChange={event => setForm({ ...form, bio: event.target.value })} /></label>
      </section>

      <section className="surface settings-card">
        <div className="section-heading">
          <span className="section-icon"><Globe size={18} /></span><h3>常用网站</h3>
          <button className="button small" type="button" onClick={() => setForm({ ...form, links: [...form.links, { label: '', url: '' }] })}>
            <Plus size={15} />添加链接
          </button>
        </div>
        {savedLinks.length > 0 && (
          <div className="setting-actions" aria-label="已保存的快捷链接">
            {savedLinks.map((link, index) => (
              <button className="button small" type="button" key={index} title={link.url} onClick={() => void open(link.url)}>
                <ExternalLink size={15} /><span className="saved-link-label">{link.label || link.url}</span>
              </button>
            ))}
          </div>
        )}
        {form.links.map((link, index) => (
          <div className="profile-edit-row" key={index}>
            <input aria-label={`链接 ${index + 1} 名称`} placeholder="名称" value={link.label}
              onChange={event => setForm({ ...form, links: form.links.map((item, at) => at === index ? { ...item, label: event.target.value } : item) })} />
            <input aria-label={`链接 ${index + 1} 网址`} placeholder="https://…" value={link.url}
              onChange={event => setForm({ ...form, links: form.links.map((item, at) => at === index ? { ...item, url: event.target.value } : item) })} />
            <button type="button" className="icon-button" aria-label={`删除链接 ${index + 1}`}
              onClick={() => setForm({ ...form, links: form.links.filter((_, at) => at !== index) })}><Trash2 size={16} /></button>
          </div>
        ))}
      </section>
      <section className="surface settings-card">
        <div className="section-heading">
          <span className="section-icon"><Key size={18} /></span><h3>自定义资料</h3>
          <button className="button small" type="button" onClick={() => setForm({ ...form, custom_fields: [...form.custom_fields, { key: '', value: '' }] })}>
            <Plus size={15} />添加资料项
          </button>
        </div>
        {form.custom_fields.map((field, index) => (
          <div className="profile-edit-row" key={index}>
            <input aria-label={`资料 ${index + 1} 名称`} placeholder="名称" value={field.key}
              onChange={event => setForm({ ...form, custom_fields: form.custom_fields.map((item, at) => at === index ? { ...item, key: event.target.value } : item) })} />
            <input aria-label={`资料 ${index + 1} 内容`} placeholder="内容" value={field.value}
              onChange={event => setForm({ ...form, custom_fields: form.custom_fields.map((item, at) => at === index ? { ...item, value: event.target.value } : item) })} />
            <button type="button" className="icon-button" aria-label={`删除资料项 ${index + 1}`}
              onClick={() => setForm({ ...form, custom_fields: form.custom_fields.filter((_, at) => at !== index) })}><Trash2 size={16} /></button>
          </div>
        ))}
      </section>
    </form>
  );
}
