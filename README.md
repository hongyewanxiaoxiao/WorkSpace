# 我的工作台 (My Workbench) v1.3.1

> 一款专为个人打造的 Windows 本地高效桌面工作台。  
> 今日总览、任务与项目、随手记、家人与纪念日、AI 控制台、个人资料和设置与备份共七个页面。工作台数据保存在本机 SQLite 数据库。

---

## 🌟 核心功能一览

1. **今日总览 (Dashboard)**
   - 宽幅风景图随程序提供。首页搜索和 Ctrl+K 可直接打开本地任务、笔记、纪念日或 AI 服务商。
   - 顶部实时公历、农历（如`2026年11月1日 星期日 农历九月廿三`）与问候语。
   - 今日任务直接交互勾选完成，自动同步任务总数与进度条。
   - 既往遗留待处理区域，保留原计划日期与截止日期，支持一键顺延至今日。
   - 14天内家人纪念日倒计时、置顶备忘卡片快速直达。
   - 内置快速添加输入框，随时记录今日事项。

2. **任务与项目 (Tasks & Projects)**
   - 支持标题、详细说明、分类（工作/生活/学习等/自定义）、所属项目、优先级（紧急/高/中/低）、计划日期、截止日期、子任务清单、多标签。
   - 状态联动：待办、进行中、已完成（带完成时间回顾）。
   - 回收站机制：删除进入回收站，支持随时单项恢复或彻底删除，提供清空回收站。

3. **随手记与备忘 (Notes & Scratchpad)**
   - 分类体系：收件箱、普通笔记、灵感、链接、办事清单、购物清单及自定义分类。
   - 自由文本编辑与清单模式，内置置顶与归档。
   - 输入暂停后自动保存。切换笔记、离开页面或正常退出前先保存最新内容。失败时可以重试。
   - 支持清单勾选、归档查询和回收站恢复。
   - **一键转为行动任务**：随手记记录后，点击“转为任务”即可生成待办，自动保留源备忘引用。
   - **全局速记弹窗 (Ctrl + N)**：任何界面下均可一键呼出，输入即存入收件箱。

4. **家人与纪念日 (Family & Anniversaries)**
   - 资料项：称呼/姓名、与我的关系、生日/纪念日类型、公历或农历、出生年份（可选）、提前提醒天数、喜好与礼物备忘。
   - **高精度天文历法算法**：
     - 农历闰月生日自动匹配；若当年无该闰月，智能顺延至正常月份并附带提示。
     - 公历 2月29日 生日在平年自动按 2月28日 提醒。
     - 出生年份未填时，仅提醒生日、不推测年龄；填入年份时自动推算下一次周岁年龄。
     - 动态倒计时（“🎂 就是今天！”、“还有 X 天”）。

   - 打开「托盘区驻留」和「纪念日系统提醒」后，可按记录设置接收 Windows 托盘通知。

5. **AI 控制台**
   - 手动记录服务商用量，配置小时窗口和每周额度，在周期结束后自动更新。

6. **个人资料 (Profile)**
   - 自定义个人头像徽标、昵称、专注职业、座右铭与联系方式。
   - 常用工作与生活网站快捷链接导航。
   - 自定义资料项（键值对，记录常用设备配置等）。

7. **设置与数据可靠性 (Settings & Backup)**
   - 界面风格：三套强调色（经典蓝 / 森林绿 / 青石色）与字号调节（紧凑 / 标准 / 清晰）。
   - Windows 托盘驻留与点击关闭时最小化到托盘防误触。
   - 一键在 Windows 文件资源管理器中定位本地用户数据目录。
   - **一键导出完整备份 (`.db` 文件)**。
   - 导入前检查工作台数据库的结构与完整性。恢复前生成 `workbench_pre_restore_*.db` 快照，旧库升级前生成 `workbench_pre_upgrade_*.db` 快照。
   - **每日自动备份**：软件运行期间自动备份当日数据至 `backups/` 目录，并按设定保留天数（默认 7 天）自动轮转清理旧文件。
   - **一键清除演示数据**：清除所有初始附带的测试示例，清除后系统标记永久不再重新出现。

---

## 技术架构

- 前端采用 React、TypeScript、Tailwind CSS 和 Vite，界面及资源随安装包提供。
- Windows x64 宿主使用 .NET Framework 4.8 WinForms，通过 Microsoft Edge WebView2 Evergreen Runtime 显示界面。受限原生接口处理数据文件、备份对话框和托盘。
- `core/` 保存共享业务、SQLite schema、迁移和日历提醒。`sql.js` 在本地运行，写入用同目录临时文件和原子替换。
- `windows/` 是 WebView2 宿主，`src/` 是界面和 WebView2 适配器，`scripts/` 包含构建和验证脚本。`electron/` 保留旧版宿主用于兼容性验证。

## 安装、升级和回退

运行环境为 Windows 10 或 Windows 11 x64，需 .NET Framework 4.8 和 Microsoft Edge WebView2 Evergreen Runtime。系统已有运行时时，程序可离线安装和使用。缺少运行时的电脑可从微软下载 x64 Evergreen 独立安装程序。[Microsoft Edge WebView2 下载](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)

首次安装时，在「浏览」中选择磁盘根目录（例如 `D:\`），目标会填为 `D:\MyWorkSpace`，文件夹在安装时创建。默认位置为 `%LOCALAPPDATA%\Programs\my-workbench`，安装器会创建桌面和开始菜单快捷方式。

从托盘退出旧版后，运行 `release/setup/我的工作台-安装包-1.3.1-x64.exe`，选择原安装目录即可升级。

安装目录的 `data\workbench.db` 和 `data\backups` 会随同目录升级、卸载和重装保留。首次启动时若缺少主库，程序会从 `%APPDATA%\my-workbench` 复制旧库和备份。旧 schema 升级前将原始库另存为 `workbench_pre_upgrade_*.db`。

回退前可以在设置页导出完整备份。退出 v1.3.1 后，使用 `release/setup/我的工作台-安装包-1.3.0-x64.exe` 安装到同一目录。

## 构建与验证

在 Windows x64 上安装 Node.js 和 .NET Framework 4.8 后执行以下命令。

```powershell
npm ci
npm run typecheck
npm run build:windows
npm run dist:setup
npm run build:electron
node scripts/verify-all.js
```

- `npm run build:windows` 输出 `release/webview2-x64/我的工作台.exe` 和伴随资源。该目录可以独立启动，数据放在目录内的 `data`。
- `npm run dist:setup` 生成 `release/setup/我的工作台-安装包-1.3.1-x64.exe`。首次构建由打包器下载所需的 NSIS 工具。安装包使用系统的 WebView2 Runtime。
- `scripts/verify-all.js` 使用临时目录检查持久化、旧库迁移、备份还原、损坏库拒绝、写入失败回滚和日期边界。
- `vendor/webview2/source.json` 记录了用于构建的 Microsoft.Web.WebView2 SDK 1.0.2903.40。需要重新下载 SDK 时，可运行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/restore-webview2.ps1`。

