# 查找和恢复本地 Paseo 定制

这份索引供维护个人 Paseo 主机的人使用。源码快照来自几条不同的开发分支和一套 0.15.1 桌面安装。先选要恢复的行为，再核对运行中的版本和提交基线。一个分支只代表其中一组改动。对应项目的账号、服务地址和 SSH 配置在新机器上重新配置。

## 按症状找源码

| 要恢复的行为                                                                 | 从哪里取                                                                                                                                                                                                                                              | 适用条件                                                                                               |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 模型菜单选择账号、配置提供方、重连后恢复时间线、子代理状态和归档、开发工作流 | [工作区快照](https://github.com/xilinshancun/paseo/commit/08d8207d9e9fba7e0f1e313a8db1c0e6db30d1d5)                                                                                                                                                   | 73 个文件的组合快照，基线为原有的会话导入修复分支。构建、类型检查和 lint 已通过。                      |
| 恢复桌面 0.15.1 的模型账号菜单，或排查空闲期间的错误切换                     | [桌面移植](https://github.com/xilinshancun/paseo/commit/aca91277f62194d63d083dc8b18665346e65cde3) · [空闲保护](https://github.com/xilinshancun/paseo/commit/be540a5c540b690cd54c427ab94b814758bdb342)                                                 | 两份历史暂存区各自对应一个提交。桌面移植能构建，复核时仍有两项 lint 错误和一处端到端测试参数类型错误。 |
| 通过远端 Codex 启动会话，取消启动并保留草稿                                  | [远端启动和草稿修复](https://github.com/xilinshancun/paseo/commit/dd5dd0636fe0d252764a4ef1d63f1b483607eaf3)                                                                                                                                           | 上一个提交包含远端 MCP 工具路由。需要把开发机上的工具调用送回 Paseo 时，两次提交一起查看。             |
| Codex 关闭标准输入后处理尚未完成的请求                                       | [0.15.1 修复](https://github.com/xilinshancun/paseo/commit/59d9e21452446b5a748c8c51299e801429a83cef)                                                                                                                                                  | 归档的 Codex 传输测试通过 15 项。针对新版代码的修复另见下表。                                          |
| 读取旧 Antigravity 会话的本地历史                                            | [历史回放修复](https://github.com/xilinshancun/paseo/commit/039368cdbd45262bd8507a8cded3271b7286cfca)                                                                                                                                                 | 0.15.1 的 stream-json 驱动。对应回放用例已通过；新对话的模型发现是另一条路径。                         |
| 在多个已配置账号之间选择或接续任务                                           | [账号池插件](https://github.com/xilinshancun/paseo-plugin-account-switcher/tree/archive/local-20261202/configured-pool)                                                                                                                               | 新机器同时需要桌面菜单移植和这个独立插件。插件构建、类型检查和 46 项账号池测试通过。                   |
| 恢复便签、公式显示、DSH 历史读取、模型路由或远端 CLI                         | [主机工具目录和安装说明](https://github.com/xilinshancun/paseo/blob/custom/host-tools-20261202/host-customizations/README.md) · [远端桥接器](https://github.com/xilinshancun/paseo-codex-remote-bridge/tree/ba392eda4bc697931a7c67f802596d0a2465030b) | 目录注明每个组件依赖的版本、摘要和恢复步骤。路由工具附带示例输入，实际用量由操作者在目标账号核验。     |

## Antigravity 模型明明存在，输入框却报不可用

在 0.15.1 中，输入框会通过守护进程查询模型，并可能启动一个临时 CLI 会话读取功能选项。通过 SSH 连接开发机时，这两步都可能比本机慢。在本次 macOS 检查中，原版给模型查询 10 秒，同一远端查询耗时约 5.6 到 13 秒。放宽模型查询后，又在并发打开工作区时复现了 30 秒会话初始化超时。隔离实例连续三次成功读取输入框选项，同工作区的并发 Carbon 会话返回了回复。[0.15.1 修复和回归测试](https://github.com/xilinshancun/paseo/commit/cfb43f67cb84ed543f4d02c8cd4b5988ae05fcbd) · [实测记录](https://github.com/getpaseo/paseo/issues/6052#issuecomment-7367544662)

1. 用 `paseo provider diagnostic antigravity` 查询**发生故障的守护进程**。需要指定实例时加 `--home`。再在该实例上运行 `paseo provider models antigravity`，确认所选模型在目录中。
2. 若日志报模型发现或会话初始化超时，在独立的 0.15.1 副本试用上述修复。该版把模型查询上限调到 30 秒，会话初始化调到 60 秒。模型额度到远端登录账号的用量面板核验。
3. 打开原工作区，在输入框选择同一个模型，再发一条短消息并检查助手回复。同时打开输入框与创建会话，更容易发现两个操作争用远端资源的问题。
4. 正式切换前保留运行中的安装包和本地配置，并安排守护进程切换时段。如果新安装在原工作区验证失败，恢复上一次验收通过的应用版本。上游新版已改用 ACP 驱动，迁移前单独验证现有会话的读取和续写。[上游驱动变更](https://github.com/getpaseo/paseo/pull/10193)

## 哪些问题在上游还有进展

以下对照基于 2026 年 12 月 2 日（纽约时间）的上游代码和跟踪记录。列出的合并记录说明新版相应路径已有改动。要决定是否升级，可用上面对应的场景再测一次。

| 行为                                                                                                  | 上游记录                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 在慢主机上发现 Antigravity 模型并初始化会话                                                           | 老驱动的超时已有 [issue #6052](https://github.com/getpaseo/paseo/issues/6052)。新 ACP 驱动已合并[按需探测 #10992](https://github.com/getpaseo/paseo/pull/10992)，初始化超时有[独立 PR #10711](https://github.com/getpaseo/paseo/pull/10711)。 |
| Codex 启动时标准输入提前关闭                                                                          | [issue #7413](https://github.com/getpaseo/paseo/issues/7413) 已有复现。本次在上游主线补了[修复 PR #11847](https://github.com/getpaseo/paseo/pull/11847)，用真实子进程验证了退出码和诊断。                                                     |
| 会话运行时已关闭，同时修改标题和标签后，订阅客户端漏收标题更新                                        | 本次用两个客户端复现。运行时关闭后在观察窗口内收到零条通知，主动读取能看到新标题。复现记录见 [issue #11846](https://github.com/getpaseo/paseo/issues/11846)。                                                                                 |
| 导入记录所在目录已删除、子代理的后代仍在工作                                                          | 已分别有[导入修复 #7372](https://github.com/getpaseo/paseo/pull/7372) 和[子代理状态修复 #8279](https://github.com/getpaseo/paseo/pull/8279)。                                                                                                 |
| 编辑失败的草稿后重发沿用旧创建标识、重连时后台标签拖慢可见会话的历史补读、打开较长的 Antigravity 历史 | 已分别合并 [#9534](https://github.com/getpaseo/paseo/pull/9534)、[#10368](https://github.com/getpaseo/paseo/pull/10368) 和 [#10428](https://github.com/getpaseo/paseo/pull/10428)。                                                           |
| 取消准备中的提交后保留消息历史、先上传图片再提交提示                                                  | 对应路径已合并 [#9931](https://github.com/getpaseo/paseo/pull/9931) 和 [#11137](https://github.com/getpaseo/paseo/pull/11137)。本地独立附件工作树停在上游提交，工作树干净。取消后将图片放回输入草稿仍需另行验证。                             |
| Markdown 公式、Codex 委派的子代理出现在顶层                                                           | 桌面公式见 [#9559](https://github.com/getpaseo/paseo/pull/9559)。插件公式见[可选公式渲染 #10571](https://github.com/getpaseo/paseo/pull/10571)。子代理层级见[委派身份跟踪 #10769](https://github.com/getpaseo/paseo/issues/10769)。           |

账号路由、主机权限选择和便签属于个人工作流，保存在 fork 或插件仓库。DSH 回放修改作用在 DSH 的 ACP 模块。上游面向新功能和可复用插件接口采用 Discussions，提交可复现缺陷采用 Issues。[上游贡献指南](https://github.com/getpaseo/paseo/blob/main/CONTRIBUTING.md)
