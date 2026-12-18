# Fullstack Lab · 五个可运行的全栈案例

[在线体验](https://hangbaturtle.github.io/fullstack-lab/)　·　[预约转商机](https://hangbaturtle.github.io/fullstack-lab/#sync)　·　[下载源码](https://github.com/HangbaTurtle/fullstack-lab/archive/refs/heads/main.zip)　·　[验收记录](验收记录.md)

客户取消预约后，已经签下的项目怎么办？在这套工作室工具里，日历管理会谈，CRM 管理成交。两个应用通过预约 ID 和版本号同步，同一个预约重复导入不会多建商机，取消会谈也不会把已成交项目改回跟进中。

五个应用都用 Node.js、SQLite 和浏览器原生 JavaScript 独立实现，分别借鉴开源产品的一组核心流程。仓库内含后端、前端、数据库初始化、103 项测试以及配套的源码导读。示例数据均为虚构。

## 先看结果

**在线演示**　打开[作品集](https://hangbaturtle.github.io/fullstack-lab/)，点击各项目试用。数据保存在当前页面，刷新后重置。想验证数据库持久化、并发冲突和跨服务同步，请运行本地版。

**Windows**　解压后进入本目录，双击 `start.cmd`。本机需有 [Node.js](https://nodejs.org/) 22.17 或更新版本。本套件在 Windows、Node.js 22.17.1 下验证，不需要安装 npm 依赖或数据库服务。看到 SQLite 的 ExperimentalWarning 后仍可正常启动。

**通用命令**　已下载并解压源码时，在项目根目录执行最后两行。

```sh
git clone https://github.com/HangbaTurtle/fullstack-lab.git
cd fullstack-lab
node --version
node launch.mjs --open
```

打开 [本地导航](http://127.0.0.1:4172/)。单击左侧应用，选择「启动完整应用」。在终端按 Ctrl+C 可停止整套服务。若端口被占用，启动器会退出并显示端口号，避免误连到其他程序。可以进入某个项目目录单独执行 `node server.mjs`。

**想先看交互**　直接打开 [showcase/index.html](showcase/index.html) 也能使用五个缩小的场景和设计笔记。静态版使用内存中的示例，刷新重置，不使用后端。完整功能由上面的启动器提供。

## 五个项目怎么选

| 点击进入本机应用 | 原型与原仓库约略星数 | 用它练什么 | 代码与实验 |
|---|---|---|---|
| [FlowCRM](http://127.0.0.1:4173/) | [Twenty](https://github.com/twentyhq/twenty) · 62.4k | 客户、商机、跟进任务的多视图和冲突处理 | [操作手册](flowcrm/README.md) · [设计实验](flowcrm/LEARN.md) |
| [Slotly](http://127.0.0.1:4174/) | [Cal.diy](https://github.com/calcom/cal.diy) · 50.9k | 时区、区间冲突、并发写和每日接待预算 | [操作手册](slotly/README.md) · [设计实验](slotly/LEARN.md) |
| [Pulse](http://127.0.0.1:4175/) | [Formbricks](https://github.com/formbricks/formbricks) · 13.4k | 动态表单、不可变发布版本和统计口径 | [操作手册](pulse/README.md) · [设计实验](pulse/LEARN.md) |
| [Orbit](http://127.0.0.1:4176/) | [Dub](https://github.com/dubinc/dub.link) · 25.3k | 短链跳转、批量事务、渠道聚合 | [操作手册](orbit/README.md) · [设计实验](orbit/LEARN.md) |
| [Folio](http://127.0.0.1:4177/) | [Reactive Resume](https://github.com/reactive-resume/reactive-resume) · 46.7k | 编辑器、自动保存、历史版本、岗位关键词定位 | [操作手册](folio/README.md) · [设计实验](folio/LEARN.md) |

表中 Star 属于各自的上游仓库，检索日期为 2026-12-19。原作的代码入口见 [原作源码导读](原作源码导读.md)，准备对外展示时阅读 [展示与改造指南](展示与改造指南.md)。复验范围见 [验收记录](验收记录.md)。

## 最值得先做的演示

**一个咨询预约怎样变成一笔可跟进的商机。** 这是套件里跨两个产品完成的改造。单人工作室常遇到同一位客户反复预约、改期，或者已经成交但又取消一场会的情况。系统必须区分日历事实和销售决定。

1. 打开 Slotly。用虚构姓名和 `demo@example.com` 新建一次产品设计咨询，保留确认页面。
2. 打开 FlowCRM，通过左侧「导入预约」找到这一条，点击「导入」。检查新客户、商机、带时间的会谈任务。重复打开导入面板，此时应显示「查看商机」。
3. 在 Slotly 改期，回到 CRM 重新打开导入面板，点击「更新」。会谈任务随预约变化，手动另设的跟进日仍保留。
4. 在 CRM 手动把商机改为已成交，再取消 Slotly 的预约并更新。检查成交状态、历史记录和未完成的会谈任务。
5. 阅读 [联动测试](integration/appointments.test.mjs)，观察同一条预约被并行请求八次时，测试如何检验最终记录数与凭证隔离。

数据在两个应用之间由本机 HTTP 接口传递。导入由用户手动触发。数据库文件各自独立，关闭后会保留业务数据。请先使用虚构数据，避免把真实客户联系方式用作演示。

## 验证方式

```sh
node check.mjs
node verify-assets.mjs
node launch.mjs --smoke
node slotly/tools/race.mjs
```

第一条依次执行五个子项目和集成测试。第二条用独立临时目录验证脚本、静态资源、模块依赖及入口 API。第三条在默认端口启动六个首页并自动退出，运行前先关闭已启动的套件。第四条以多个数据库连接进行抢约实验。其余命令请在子项目的 README 中查看。

## 发布范围

各后端只监听本机，访客与管理后台属于本地演示。没有统一账号、公共网络访问控制、生产备份和邮件发送。案例链接、兑换链接及短链仅在运行服务的电脑上使用。不要把本机地址当作公开演示地址。

GitHub Pages 只发布 [showcase](showcase/) 中的静态文件，使用独立的 `gh-pages` 分支。数据库、访客凭证和个人导出文件均不随项目发布。用 `node build-demo.mjs` 可以生成无需联网运行的单文件展示页。
