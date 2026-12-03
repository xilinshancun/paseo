# 在远端 Antigravity 启动后恢复 Mac 项目的实时文件

Paseo 0.15.1 运行在 Mac 上，Antigravity CLI（`agy`）运行在 Linux 开发机上。Mac 启动器通过 SSH 传输会话消息，并用 SFTP 将所选项目提供给 Linux。Linux 助手用 SSHFS 挂载项目，再用 bubblewrap 让会话在 Mac 项目的原路径下工作。本目录是已部署脚本的可移植整理版。[通用工作区启动器与安装说明](https://github.com/xilinshancun/paseo-codex-remote-bridge/blob/ba392eda4bc697931a7c67f802596d0a2465030b/docs/antigravity.md)

## 一条会话如何看到正在修改的文件

以 Git 的 `.git/HEAD` 为例。启动时 Linux 助手从挂载的 Mac 目录读取文件，在内存中保留一份快照，再把快照只读挂到本次会话的私有挂载命名空间中。这样 `agy` 的启动读操作可以在 Linux 上完成。

当 `agy` 输出第一行，助手先撤下临时文件挂载，再把这一行交给 Mac。此后会话读写的又是同一份 Mac 文件。在此期间另一端对原文件的修改会保留；撤下快照不会将旧内容写回。恢复失败会中止启动。这个交接时序依赖 Paseo 在收到初始化输出后才开始本轮交互。[Linux 助手](linux_host.py)

部署源码选择 `.git/config`、`.git/HEAD`、`.git/packed-refs` 和 `.agents/skills` 下最多 24 个目录条目的 `SKILL.md`。仅非空、至多 2 MiB 的普通文件能进入快照。符号链接、缺失条目和以文件形式存在的 worktree `.git` 会跳过相应条目。没有可用快照时，直接启动实时挂载上的会话。Linux 助手还为 SSHFS 配置目录与属性缓存。

## 对照本机配置

| 位置  | 保存的行为                                                                                                                 | 新主机需要提供                                                                                                                                                                                                                            |
| ----- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mac   | 源自部署的线程式标准输入转发、SSH 连接复用、选择项目的 SFTP 沙箱、图片转发和旧本地会话恢复。非交互的模型探测调用远端 CLI。 | 将 [bridge.example.json](bridge.example.json) 复制成同目录的 `bridge.json`，填写已核验的 SSH 主机别名和程序位置。`remote_agy` 和 `remote_helper` 相对远端初始工作目录。SSH 如需复用，请在本机对应的 Host 配置中设置自己的 `ControlPath`。 |
| Linux | 元数据快照、单次会话的私有挂载、恢复成功后才转发首行。附件目录检查和平台路径解析沿用通用启动器。                           | 需要普通 SSH 账号可用的 FUSE、带标准输入输出模式的 SSHFS、bubblewrap 用户命名空间及 Python 3.12+。将 [linux_host.py](linux_host.py) 放在该账号的专用目录，保留可执行权限。                                                                |

Mac 端把 [mac_launcher.py](mac_launcher.py)、[workspace.sb](workspace.sb) 与自己的 `bridge.json` 放在同一目录。在测试主机上，将 Paseo 的 `agents.providers.antigravity.command` 指向 `mac_launcher.py` 的绝对路径。已部署账号、SSH 连接路径、项目内容和登录态都需要在目标环境自行配置；模型探测等待时间由 Paseo 的提供方插件管理。

## 验证初始化和文件恢复

在 Linux 上将本目录的三个 Python 文件放入同一个临时目录，运行 `python3 test_workspace.py -v`。该用例使用虚构项目和测试进程，不需要登录模型。测试应显示四项通过。在 Mac 上同一命令能验证 SSH 参数和文件选取，只有支持 Linux 匿名内存文件和用户命名空间的系统才能执行后两项。

此次在 Linux Python 3.12 和 bubblewrap 0.9 的实测中，宿主在测试进程启动期间修改 `.git/HEAD`，测试进程在初始化完成前仍读到快照。首行输出抵达后，它读到宿主的新值，随后写入的新内容也出现在宿主文件里。该用例验证 Linux 助手的交接行为；新主机的登录、真实 SSHFS 挂载和模型回复仍需在自己的测试工作区分别核对。
