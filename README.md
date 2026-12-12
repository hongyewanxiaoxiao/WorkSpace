# 我的工作台 v1.5.7

我的工作台是一款 Windows 桌面应用，用来安排任务、记录笔记和收支、管理纪念日和查看 AI 使用额度。记录和备份都保存在本机。

## 获取安装包

在 [GitHub Releases](https://github.com/hongyewanxiaoxiao/WorkSpace/releases/latest) 下载 Windows x64 安装包、WebView2 便携版或 Electron 兼容版。使用便携版或兼容版时，解压后双击其中的 `我的工作台.exe`。需要自行打包时，请按文末的[从源码生成安装包](#从源码生成安装包)操作。

适用于 Windows 10 或 Windows 11 的 x64 电脑。WebView2 版需要 .NET Framework 4.8 和 Microsoft Edge WebView2 Evergreen Runtime。缺少运行组件时，可从微软下载安装。[.NET Framework 4.8](https://dotnet.microsoft.com/en-us/download/dotnet-framework/net48) · [WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)

## 首次安装

1. 双击安装包，在「选定安装位置」页面选择目标文件夹。
2. 默认安装到 `%LOCALAPPDATA%\Programs\my-workbench`。如果想装到 D 盘，点「浏览」并选中 `D:\`。目标路径会自动填成 `D:\MyWorkSpace`，安装时会创建这个文件夹。也可以直接选一个具体的文件夹。
3. 点「安装」。完成后，从桌面或开始菜单打开「我的工作台」。

首次安装并打开工作台时，会建立空白数据库。升级旧数据库时，程序会先保存升级前的快照，再清理预置示例并保留用户录入的记录。

## 日常使用

### 安排和完成任务

- 在「今日总览」的「添加今日任务」输入框填入标题后提交。做完后勾选任务左侧的复选框，首页会更新完成进度。
- 需要设置计划日期、截止日期、优先级或子任务时，进入「任务与项目」，点「新建任务」填写。任务可以归档，误删的任务可在该页的「回收站」恢复。

### 记录和查找笔记

- 打开「随手记」，点「新建笔记」，填写标题和内容。停止输入后，工作台会自动保存。想把一条笔记付诸行动，可以点「转为任务」。
- 在工作台窗口内按 `Ctrl+N`，或点右上角「快速记录」。选择「随手记」或「今日任务」，写好后按 `Ctrl+Enter` 或点「保存」。随手记会进入收件箱。中途点「记一笔」后，在同一窗口重新打开快速记录可继续编辑草稿。
- 在工作台窗口内按 `Ctrl+K`，或使用首页搜索框，输入关键词查找任务、笔记、纪念日、AI 服务商、账户或账单。点击结果可打开对应记录，也可以用上下方向键选择，按回车打开。

### 使用其他页面

| 页面 | 怎么用 |
| --- | --- |
| 记账本 | 添加资金账户，点「记一笔」记录收入、支出或转账。在「统计与预算」查看分类支出、月度预算和收支趋势。首页和记账本共用金额隐私开关。 |
| 家人与纪念日 | 点「新增家人或纪念日」，选择公历或农历，填写日期和提前提醒天数。可沿用设置页的默认提醒，也可单独指定。需要 Windows 提醒时，在「设置与备份」开启「托盘区驻留」和「纪念日系统提醒」，并保持工作台运行。 |
| AI 控制台 | 点「添加 AI 服务商」，设置小时周期和每周额度，再手动记录每次用量。页面会显示剩余额度和周期倒计时。 |
| 个人资料 | 填写昵称、座右铭或常用网站，完成后点「保存资料」。 |
| 顶栏外观 | 调整明暗主题、强调色、字号和玻璃参数。可以导入 256 MB 以内的 PNG、JPEG、WebP、AVIF、GIF、MP4 或 WebM，按窗口比例拖动和缩放取景。已导入的壁纸可用「重新裁切」调整。 |
| 设置与备份 | 选择启动时打开的页面、登录时自动启动，以及关闭窗口时是否留在托盘。开启轻量模式或系统减弱动作时，动态壁纸会暂停。 |

## 数据、备份和换电脑

在「设置与备份」点「打开数据目录」，即可看到当前电脑上的数据位置。如果安装在 `D:\MyWorkSpace`，数据库就是 `D:\MyWorkSpace\data\workbench.db`，自动备份位于 `D:\MyWorkSpace\data\backups`，本地壁纸位于 `D:\MyWorkSpace\data\backgrounds`。

| 场景 | 操作 |
| --- | --- |
| 主动备份 | 在「设置与备份」点「导出完整备份」，可将数据库、当前本地壁纸和校验清单保存为 `.workbench.zip`。「仅导出数据库」生成 `.db` 文件。 |
| 每日自动备份 | 开启「每日自动备份」。工作台运行期间，每个本地日期会保存一份，可在同一页面设置保留天数。 |
| 恢复备份 | 点「恢复备份」，选择 `.workbench.zip` 或 `.db` 文件并确认。恢复会用备份中的记录替换当前记录，工作台会先为当前数据另存一份备份。 |
| 换电脑 | 在旧电脑导出完整备份，将 `.workbench.zip` 文件复制到新电脑。安装并打开工作台后，从「设置与备份」恢复该文件。 |

## 更新和卸载

**覆盖升级**时，先退出工作台。如果它还在系统托盘，右击图标并选「退出」。运行新版安装包，选择原来的安装目录，例如 `D:\MyWorkSpace`。新版会继续使用该目录下的数据和备份。

**卸载**时，退出工作台后运行安装目录下的 `Uninstall 我的工作台.exe`。卸载后可从原安装目录的 `data` 文件夹取回数据库和备份。重装到同一个目录可继续使用这些记录。

v1.5.7 沿用第 7 版数据库结构。升级旧库时会自动保存 `workbench_pre_upgrade_*.db` 快照。回退到 v1.5.4 或更早版本时，可在单独目录安装旧版，并复制与旧版兼容的升级前快照作为 `data/workbench.db`。

## 从源码生成安装包

在 Windows x64 电脑上准备 Git、Node.js 和 .NET Framework 4.8，然后在 PowerShell 中执行以下命令。

```powershell
git clone https://github.com/hongyewanxiaoxiao/WorkSpace.git
cd WorkSpace
npm.cmd ci
npm.cmd run dist:setup
```

如果通过 GitHub 的「Code」菜单下载并解压了源码，在解压后的项目目录运行最后两条命令即可。首次打包需要联网下载依赖和 NSIS 工具。

完成后，在 `release\setup` 中找到 `我的工作台-安装包-1.5.7-x64.exe`，按上面的安装步骤操作。

<details>
<summary>开发者信息</summary>

项目使用 React 18、TypeScript、Tailwind CSS 4、Base UI、Vite、WinForms 和 WebView2，业务数据通过 sql.js 写入本地 SQLite。界面在 `src/`，Windows 宿主在 `windows/`，业务逻辑在 `core/`，Electron 兼容宿主在 `electron/`。

- `npm run typecheck` 检查 TypeScript 类型。
- `npm run build:windows` 将可运行程序及资源输出到 `release/webview2-x64`。
- `npm run build:electron` 后执行 `node scripts/verify-all.js` 和 `node scripts/verify-upgrade-data.js`，可在隔离目录验证业务逻辑、持久化、备份和迁移。
- `npm run dist:electron` 生成 Electron 兼容版。`node scripts/verify-desktop.js release/legacy-electron/win-unpacked` 验证其桌面流程。
- `node scripts/verify-motion.js webview2 <测试目录>`、`node scripts/verify-wallpaper-crop.js webview2 <测试目录>` 和 `node scripts/verify-ai-brand.js webview2 <测试目录>` 分别检查鼠标命中与过渡、壁纸裁切、AI 服务商标识。宿主参数也可选 `electron`。
- `node scripts/verify-optics.js webview2 ffmpeg controls` 检查下拉、复选框、开关和滑条。`node scripts/verify-webview.js <ffmpeg路径> [截图目录]` 检查 Windows 主版的媒体、账本与托盘。
- `node scripts/verify-hosts.js` 检查双宿主的数据目录互斥、关闭交接和旧壁纸迁移。`node scripts/verify-upgrade-desktop.js <ffmpeg路径>` 实测带视频的备份恢复。`node scripts/verify-frontend-audit.js <测试目录>` 检查异步编辑和保存重试。
- 随仓库提供的 WebView2 SDK 版本记录在 `vendor/webview2/source.json`，可用 `scripts/restore-webview2.ps1` 重新下载并校验。
- 默认湖景为 Farwestern（Gregg M. Erickson）的公版摄影。[Moraine Lake Panorama](https://commons.wikimedia.org/wiki/File:Moraine_Lake_Panorama.jpg)
- AI 控制台使用各服务的标识。[OpenAI](https://openai.com/brand/) · [DeepSeek](https://fe-static.deepseek.com/chat/favicon.svg) · [Gemini](https://gemini.google.com/app) · [Claude](https://claude.com/icon.png)
- 程序图标源文件为 `public/icon.svg`。可用装有 PySide6 的 Python 运行 `python scripts/generate-icons.py` 重新生成 PNG 和 ICO。

</details>
