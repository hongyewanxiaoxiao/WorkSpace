const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { desktop } = require('./upgrade-driver');

async function verifyAIProviders(app) {
  const openPage = async () => {
    await app.click('.nav-button[aria-label="AI 控制台"]');
    await app.until(() => document.querySelectorAll('[data-provider-card]').length === 4);
  };
  const templates = {
    openai: 'OpenAI',
    deepseek: 'DeepSeek (深度求索)',
    gemini: 'Gemini',
    claude: 'Claude (Anthropic)',
  };
  await app.run(async names => {
    for (const [type, name] of Object.entries(names)) {
      await electronAPI.ai.create({
        id: `brand_fixture_${type}`, provider_type: type, name,
        model_name: `验收模型 ${type}`, website_url: 'https://example.com',
      });
    }
  }, templates);
  await app.client.send('Page.reload');
  await openPage();
  const cards = await app.until(() => {
    const rows = [...document.querySelectorAll('[data-provider-card]')].map(card => {
      const logo = card.querySelector('.ai-provider-mark img');
      return {
        name: card.querySelector('h3').textContent, brand: logo.parentElement.dataset.brand,
        loaded: logo.complete && logo.naturalWidth > 0, local: !/^https?:/.test(logo.currentSrc) || new URL(logo.currentSrc).origin === location.origin,
        text: card.textContent,
      };
    });
    return rows.length && rows.every(row => row.loaded) && rows;
  });
  const models = await app.run(async () => (await electronAPI.ai.getAll()).map(item => item.model_name));
  assert.deepEqual(Object.fromEntries(cards.map(({ brand, name }) => [brand, name])), templates);
  assert(cards.every(row => row.local && row.text.includes('官网入口') && models.every(model => !row.text.includes(model))));

  await app.run(async () => {
    await electronAPI.ai.update('brand_fixture_openai', {
      name: 'OpenAI / ChatGPT Plus', notes: 'o1 系列模型包含周额度窗口；GPT-4o 具备 3~5 小时滚动重置机制。',
    });
    await electronAPI.ai.update('brand_fixture_gemini', { name: 'Google Gemini (Advanced)' });
    await electronAPI.ai.update('brand_fixture_deepseek', { notes: '手写的供应商值班备注' });
    await electronAPI.ai.update('brand_fixture_claude', { name: '团队的 Claude' });
  });
  // A reload exercises the same read path for a previously saved or restored profile.
  await app.client.send('Page.reload');
  await openPage();
  const retained = await app.run(async () => {
    const find = type => document.querySelector(`[data-provider-card="brand_fixture_${type}"]`);
    const result = await electronAPI.search.global('ChatGPT Plus');
    return {
      names: ['openai', 'gemini', 'claude'].map(type => find(type).querySelector('h3').textContent),
      search: result.find(item => item.id === 'brand_fixture_openai')?.title,
      note: find('deepseek').textContent.includes('手写的供应商值班备注'),
      oldNoteHidden: !find('openai').textContent.includes('o1 系列模型'),
    };
  });
  assert.deepEqual(retained, { names: ['OpenAI', 'Gemini', '团队的 Claude'], search: 'OpenAI', note: true, oldNoteHidden: true });
  await app.click('[data-provider-card="brand_fixture_openai"] button[title="编辑配置"]');
  assert.equal(await app.run(() => document.querySelector('#provider-name').value), 'OpenAI');
  assert(await app.run(() => {
    const dialog = document.querySelector('.form-dialog[role="dialog"]');
    return Boolean(dialog.querySelector('[data-brand="openai"] img') && dialog.querySelector('#provider-model').value);
  }));
  await app.click('[aria-label="关闭服务商编辑器"]');
  await app.click('.ai-console-page .page-heading button');
  await app.click('.form-dialog[role="dialog"] button', 'Gemini');
  assert.equal(await app.run(() => document.querySelector('#provider-name').value), 'Gemini');
  await app.click('[aria-label="关闭服务商编辑器"]');
  return { templates, retained, originalLogoFilesDecoded: cards.length };
}

(async () => {
  const host = process.argv[2] ?? 'webview2';
  const destination = fs.realpathSync(process.argv[3] ?? 'release');
  const profile = fs.mkdtempSync(path.join(destination, `brand-${host}-`));
  const app = await desktop(profile, { electron: host === 'electron' });
  try { console.log(JSON.stringify({ host, ...await verifyAIProviders(app) }, null, 2)); }
  finally { await app.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
