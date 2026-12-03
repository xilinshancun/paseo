# 迁移 Paseo 主机上的定制

这份归档配合 Paseo 桌面版 0.15.1 使用。一台新 Mac 可以从这里取回便签插件、公式渲染补丁和 DSH 历史恢复工具。下表也给出了配套仓库中远端启动器和宿主补丁的固定版本。先按需选组件，再在新机器上配置本地账号、路径和 SSH 主机别名。

| 需要的行为                                                 | 取回什么                                                                                                                                                                   | 怎样判断适用                                                                                                                                                                                          |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 在侧边栏写便签                                             | [Quick Notes 插件源码](quick-notes/OVERVIEW.zh-CN.md)                                                                                                                      | 客户端和守护进程均需 Paseo 0.13.2 或更新版本。在本分支的仓库根目录运行 `paseo plugin install "$PWD/host-customizations/quick-notes"` 安装目录；列表能在重新打开页面后显示你刚写的测试便签，即可验收。 |
| Markdown 显示 LaTeX                                        | [桌面渲染器补丁](latex-renderer)                                                                                                                                           | 针对 0.15.1 中一个确定的 JS 文件，先检查原文件摘要。                                                                                                                                                  |
| 从 DeepSeek Harness（DSH）恢复历史                         | [DSH 的 ACP 启动器](dsh-history-replay)                                                                                                                                    | ACP 是 Paseo 和 DSH 之间的会话协议。补丁对应 macOS 上 DSH 0.2.1-rc.3 的 ACP 模块；它给读取历史的请求补上逐条回放。                                                                                    |
| 从 Mac 使用开发机上的 Codex、Claude 或 Antigravity         | [远端启动器与安装说明](https://github.com/xilinshancun/paseo-codex-remote-bridge/tree/ba392eda4bc697931a7c67f802596d0a2465030b)                                            | 由安装器生成与本机匹配的启动命令和服务。远端机器需自行登录对应的 CLI。Antigravity 的这份链接是归档基线。                                                                                              |
| 在模型菜单选择账号、通过远端执行工具，或恢复受影响的旧会话 | [四个支持 0.15.1 的源码补丁和对应测试](https://github.com/xilinshancun/paseo-codex-remote-bridge/blob/ba392eda4bc697931a7c67f802596d0a2465030b/docs/paseo-integrations.md) | 可按需选择模型账号菜单、远端 Codex MCP 路由、Codex 标准输入关闭处理、Antigravity 本地历史。补丁从干净的 0.15.1 源码构建。                                                                             |
| 让已有的多个 Codex 账号供同一工作流选择                    | [账号池插件补丁及许可证](https://github.com/xilinshancun/paseo-codex-remote-bridge/tree/ba392eda4bc697931a7c67f802596d0a2465030b/integrations/account-switcher)            | 按配套说明构建插件，由插件生成启动器。每台机器重新绑定其自有账号。                                                                                                                                    |
| 选择有余量且支持所需权限的模型                             | [路由模版和单写者预约工具](routing)                                                                                                                                        | 模版使用虚构数据。实际选择前需查询当前登录账号的模型、权限、所有适用限额和套餐资格。                                                                                                                  |

## 在隔离副本验证公式渲染

进入 `host-customizations/latex-renderer`，运行 `npm ci`。把待测 0.15.1 的 `Contents/Resources/app-dist` 复制到临时目录，把环境变量 `PASEO_RENDERER_DIST` 指向这份副本。

1. 运行 `node patch.mjs status`。输出 `original` 表示文件与补丁预期的原版一致。`app changed` 或找不到目标文件表示需要重新核对版本。
2. 运行 `node patch.mjs prepare` 生成备份和候选文件。安装 Playwright 的 Chromium 后运行 `npm test`。测试用一条包含行内公式、表格、代码和普通金额的消息检查浅色与深色主题。
3. 在同一副本里运行 `node patch.mjs apply`、`node patch.mjs status`、`node patch.mjs rollback`。两次状态预期依次为 `patched` 和回滚后的 `original`，最后用 `node patch.mjs status` 检查。正式安装需要保留原文件、候选文件和依据两者计算的 `state.json`。更新应用后重新核对摘要。

## 检查 DSH 会话恢复

若新主机使用不同版本，先用 DSH 原生提供方试读一条测试会话。如果原生能回放历史，直接使用新版；若原生仍有缺失，复核新版模块后再移植补丁。以下步骤适用于表中版本并校验模块摘要。

进入 `host-customizations/dsh-history-replay`，使用 Node.js 24 运行下面的测试。它会在临时工作区创建一条 DSH 会话，写入一条虚构的“示例便签”。

```sh
npm ci
npm test
```

若需检查自己的一条测试会话，可另行运行 `node verify.mjs ./dsh /absolute/test-workspace TEST_SESSION_ID`，并替换工作区路径和会话 ID。验证程序把指定的 v4 会话复制到临时目录，在两个新 ACP 进程中分别执行读取历史和恢复会话。它按原记录核对用户消息、助手消息和工具调用，并检查原文件摘要。成功时输出 `PASS`。启动器如报告模块摘要不匹配会中止。

已为 `dsh` 设置原始启动命令且继承 `acp` 的 Paseo 主机可运行 `./manage status` 查看当前启动命令，`./manage apply` 切换到本目录的启动器。保留本地 `backup/provider-command.json`，需要恢复时运行 `./manage rollback`。每台主机都要从自己的原始配置生成这份备份。

## 在新主机重建路由

[routing/providers.example.json](routing/providers.example.json) 保留了三种额外的提供方配置。Cursor 通过 ACP 启动，Reclaude 提供 Claude CLI 命令，DeepSeek 使用已配置相应模型后端的独立 Codex 主目录。先安装目标 CLI，按照提供方要求在本机设置登录、组织、网关和代理，再把需要的项目合入本机的 `agents.providers`。示例模型 ID 需用自己账号的实际目录核对。新机器上的禁用列表和代理地址也需重新选择。

[routing/profiles.example.json](routing/profiles.example.json) 是启动预设示例。先用 `paseo provider models antigravity` 核对这台主机列出的模型，再将需要的条目合入已有配置的 `daemon.agentProfiles`。为只读审查选用支持强制只读权限的渠道，并核对它的模式设置。

运行 `python3 routing/eligible.py < routing/example.json`（从本文件所在目录执行）可演练一次长任务选择。示例里第一候选人的周额度剩 6%，工具会返回第二候选人。输入按优先级排列，`verified` 表示操作者已检查实际账号的有效资格、独立身份及其用量。未取得用量时填 `false`。短任务允许使用仍有余额的低余量账号。这个工具只评估输入，本机的用量查询、账号注册表以及派工入口需要另行配置。

定时派工可以用 `python3 routing/writer_reservation.py --help` 查看单写者预约命令。给 `--state-dir` 传入任务专用的本地目录；`claim` 占用日期和时间范围，`bind` 记录执行者，`inspect` 查看归属。只有提供匹配且足够新的结束状态证据，已绑定执行者的预约才可退役。项目任务描述、日期记录和运行中的会话归属保存在原主机。

## 归档范围

便签内容、聊天记录、已登录账号、服务密钥、原机的权限选择和守护进程状态保存在各自的工作目录。迁移上述源码后再通过对应提供方登录。重建菜单版本请从表中的源码补丁开始；历史安装包、一次性切换脚本及针对正在执行任务的重启清单都依赖当时的机器状态。
