# 我的工作台 v1.3.1

我的工作台是一款 Windows 桌面应用，用来安排任务、记录笔记、管理纪念日和查看 AI 使用额度。记录和备份都保存在本机。

## 获取安装包

仓库目前提供源码。已有 `我的工作台-安装包-1.3.1-x64.exe` 的用户可以直接安装。需要自行生成安装包时，请按文末的[从源码生成安装包](#从源码生成安装包)操作。

适用于 Windows 10 或 Windows 11 的 x64 电脑，运行需要 .NET Framework 4.8 和 Microsoft Edge WebView2 Evergreen Runtime。缺少运行组件时，可从微软下载安装。[.NET Framework 4.8](https://dotnet.microsoft.com/en-us/download/dotnet-framework/net48) · [WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)

## 首次安装

1. 双击安装包，在「选定安装位置」页面选择目标文件夹。
2. 如果想装到 D 盘，点「浏览」并选中 `D:\`。目标路径会自动填成 `D:\MyWorkSpace`，安装时会创建这个文件夹。也可以直接选一个具体的文件夹。
3. 点「安装」。完成后，从桌面或开始菜单打开「我的工作台」。

首次打开时可用演示记录熟悉界面。移除这些示例时，在「设置与备份」中选择「清除演示数据」。

## 日常使用

### 安排和完成任务

- 在「今日总览」的「添加今日任务」输入框填入标题后提交。做完后勾选任务左侧的复选框，首页会更新完成进度。
- 需要设置计划日期、截止日期、优先级或子任务时，进入「任务与项目」，点「新建任务」填写。误删的任务可在该页的「回收站」恢复。

### 记录和查找笔记

- 打开「随手记」，点「新建笔记」，填写标题和内容。停止输入后，工作台会自动保存。想把一条笔记付诸行动，可以点「转为任务」。
- 在工作台窗口内按 `Ctrl+N`，或点右上角「快速记录」。选择「随手记」或「今日任务」，写好后点「保存」。选「随手记」时，新记录会进入收件箱。
- 在工作台窗口内按 `Ctrl+K`，或使用首页搜索框，输入关键词查找任务、笔记、纪念日或 AI 服务商。点击结果可打开对应记录。

### 使用其他页面

| 页面 | 怎么用 |
| --- | --- |
| 家人与纪念日 | 点「新增家人或纪念日」，选择公历或农历，填写日期和提前提醒天数。需要 Windows 提醒时，在「设置与备份」开启「托盘区驻留」和「纪念日系统提醒」，并保持工作台运行。 |
| AI 控制台 | 点「添加 AI 服务商」，设置使用额度和周期，再手动记录每次用量。页面会显示剩余额度和周期倒计时。 |
| 个人资料 | 填写昵称、座右铭或常用网站，完成后点「保存资料」。 |
| 设置与备份 | 调整强调色、字号、启动时打开的页面，以及关闭窗口时是否留在托盘。 |

## 数据、备份和换电脑

在「设置与备份」点「打开数据目录」，即可看到当前电脑上的数据位置。如果安装在 `D:\MyWorkSpace`，数据库就是 `D:\MyWorkSpace\data\workbench.db`，自动备份位于 `D:\MyWorkSpace\data\backups`。

| 场景 | 操作 |
| --- | --- |
| 主动备份 | 在「设置与备份」点「导出备份」，把 `.db` 文件保存到指定位置。 |
| 每日自动备份 | 开启「每日自动备份」。工作台运行期间，每个本地日期会保存一份，可在同一页面设置保留天数。 |
| 恢复备份 | 点「恢复备份」，选择 `.db` 文件并确认。恢复会用备份中的记录替换当前记录，工作台会先为当前数据另存一份备份。 |
| 换电脑 | 在旧电脑导出备份，将 `.db` 文件复制到新电脑。安装并打开工作台后，从「设置与备份」恢复该文件。 |

## 更新和卸载

**覆盖升级**时，先退出工作台。如果它还在系统托盘，右击图标并选「退出」。运行新版安装包，选择原来的安装目录，例如 `D:\MyWorkSpace`。新版会继续使用该目录下的数据和备份。

**卸载**时，退出工作台后运行安装目录下的 `Uninstall 我的工作台.exe`。卸载后可从原安装目录的 `data` 文件夹取回数据库和备份。重装到同一个目录可继续使用这些记录。

## 从源码生成安装包

在 Windows x64 电脑上准备 Git、Node.js 和 .NET Framework 4.8，然后在 PowerShell 中执行以下命令。

```powershell
git clone https://github.com/hongyewanxiaoxiao/WorkSpace.git
cd WorkSpace
npm.cmd ci
npm.cmd run dist:setup
```

如果通过 GitHub 的「Code」菜单下载并解压了源码，在解压后的项目目录运行最后两条命令即可。首次打包需要联网下载依赖和 NSIS 工具。

完成后，在 `release\setup` 中找到 `我的工作台-安装包-1.3.1-x64.exe`，按上面的安装步骤操作。

<details>
<summary>开发者信息</summary>

项目使用 React、TypeScript、Vite、WinForms 和 WebView2，业务数据通过 sql.js 写入本地 SQLite。界面在 `src/`，Windows 宿主在 `windows/`，本地数据库和业务逻辑在 `core/`。

- `npm run typecheck` 检查 TypeScript 类型。
- `npm run build:windows` 将可运行程序及资源输出到 `release/webview2-x64`。
- `npm run build:electron` 后执行 `node scripts/verify-all.js`，可在临时目录验证数据库持久化、备份和迁移。
- 随仓库提供的 WebView2 SDK 版本记录在 `vendor/webview2/source.json`，可用 `scripts/restore-webview2.ps1` 重新下载并校验。

</details>
