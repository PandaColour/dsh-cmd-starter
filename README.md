# dsh-cmd-starter

[![npm](https://img.shields.io/npm/v/dsh-cmd-starter.svg)](https://www.npmjs.com/package/dsh-cmd-starter)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![topic: dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-4D6BFE.svg)](https://github.com/topics/dsh-plugin)
[![node](https://img.shields.io/badge/node-%5E22.19%20%7C%7C%20%3E%3D24-339933.svg)](https://nodejs.org)

为官方 DeepSeek Harness headless 补充会话别名、临时提示词、模型参数和会话 fork。会话恢复、工具执行和 JSON 输出使用官方执行循环。

> **社区插件，非官方收录。** DeepSeek Harness 官方目前不接受外部 PR，也没有第三方上架通道；本项目按官方推荐的社区方式发布（GitHub 仓库 + `dsh-plugin` topic + 可选的插件索引），与 DeepSeek 官方无隶属关系。

这个插件用于 [panda-pipline](https://github.com/PandaColour/panda-pipline) 等 Python / CLI 流水线。

## 与官方的分工

| 能力 | 实现 |
|---|---|
| `--session-id <id>`、恢复校验与持久化 | 官方 |
| `--json`、运行事件、最终结果、错误与退出码 | 官方 |
| 命令行任务、stdin、`-` | 官方 |
| `--permission-mode`、`--approval-policy`、`--add-dir` | 官方 |
| `--name <alias>`、`--session-id <alias>` | 插件：别名映射后交给官方恢复 |
| `-c / --continue` | 插件：查找最近创建的主会话，再交给官方恢复 |
| `--append-prompt <text>`（可重复） | 插件：本次 Agent 的附加系统提示词 |
| `--provider`、`--model`、`--max-tokens`、`--effort` | 插件：本次运行的模型覆盖 |
| `--fork`、`--at-seq <seq>` | 插件：只读 source 的持久化前缀，创建 child session 后退出 |

**迁移：** `--resume <id或别名>` 改成 `--session-id <id或别名>`。`--json` 用法不变，但解析和输出完全来自官方。旧版 `--output-format json` 不再支持。

## 安装与升级

插件 `0.4.4` 支持 DSH `^0.3.0-rc.1 || ^0.4.0-alpha.1`，已在 `0.3.0-rc.5`、`0.4.0-rc.1` 和 `0.4.0-rc.2` 上验证。插件要求 Node `^22.19 || >=24`，还需满足所用 DSH 版本的 Node 要求。

`0.4.4` 新增对 Cordis `~4.3.0` 的支持，并修复了恢复会话时附加提示词残留的问题。

```sh
# npm（推荐）
dsh plugin --profile headless add dsh-cmd-starter@0.4.4

# 或直接从 GitHub 标签安装
dsh plugin --profile headless add github:PandaColour/dsh-cmd-starter#v0.4.4

# 本地开发时，在仓库根目录安装
dsh plugin --profile headless add "$PWD"
```

插件 `0.4.0` 加入了 fork 模式，`0.4.1` 起支持 DSH 0.3，`0.4.3` 起同时支持 DSH 0.3 和 0.4。

**只在 headless profile 安装，不要装进 web profile。** 插件会把进程 argv 交给官方 headless 参数解析器，而 web 自己的 `--port`、`--host`、`--no-open`、`--public-url` 等参数对 headless 是未知选项，启动会直接失败：

```text
error: unknown option '--port'
```

Web 的分支（fork）由官方 session-controller 提供，不需要这个插件；它只用于已加载 `@deepseek-ai/dsh-headless` 的 profile。

如果有用户自定义补丁，删除旧版用于启用 `cmd-runner` 或禁用 `headless-runner` 的覆盖。本插件现在只替换参数入口，并继续提供官方 `headlessStartup` 服务；官方 runner 和 sandbox-policy 都依赖它。

### 在 Web 的「发现」页浏览（可选）

插件页的「发现」标签来自实验性组合包，需要先启用 `@deepseek-ai/dsh-experimental-plugin-market-bundle`（显示名「自定义插件索引」）。之后：

1. 插件页 →「发现」→「添加索引源」；
2. 「索引 URL」填 `https://raw.githubusercontent.com/PandaColour/dsh-cmd-starter/main/market/index.json`；
3. 点「添加」，索引里的版本即可一键安装或更新。

索引由第三方（本仓库）提供，安装后的插件以你的权限运行，只添加你信任的来源。索引固定了每个版本对应的 npm 包版本或 Git 提交。

## 用法

```sh
# 官方任务和 JSON 事件流
dsh --profile headless --json "run the tests"

# 标准输入也由官方处理，适合长输入
cat task.txt | dsh --profile headless --json -

# 命名会话，使用官方参数恢复（支持原有别名文件）
dsh --profile headless --name review "review this PR"
dsh --profile headless --session-id review "continue the review"
dsh --profile headless --session-id session-xxx "continue"

# 最近创建的主会话，跳过子 Agent 会话
dsh --profile headless -c "continue"

# 临时提示词与模型覆盖
dsh --profile headless --append-prompt "be terse" --append-prompt "answer in Chinese" "explain this code"

# 附加提示词也可以来自文件，可与 --append-prompt 混用并按命令行顺序拼接
dsh --profile headless --append-prompt-file docs/style.md --append-prompt "answer in Chinese" "explain this code"
dsh --profile headless --provider deepseek-official --model deepseek-v4-flash --max-tokens 8192 --effort high "task"

# 官方权限选项原样传递
dsh --profile headless --permission-mode workspace-write --approval-policy never --add-dir /absolute/path "task"

# 任务文本以 -- 开头时，使用参数结束符
dsh --profile headless --json -- "--name is the text I want you to explain"
```

建议把选项放在任务文本前。`--continue` 与 `--session-id` 互斥；没有可恢复的主会话时退出失败，不偷偷创建新会话。工作目录是否允许恢复由官方按挂载文件系统验证；若最近会话属于其他目录，请切换目录或用 `--session-id` 指定会话。`--effort` 的取值由所选模型适配器决定。

## fork 一个会话（不执行任务）

```sh
# 从 source 的最后一个完整 turn 之后建分支
dsh --profile headless --session-id <source> --fork

# 精确到事件 seq（inclusive），并输出 JSON
dsh --profile headless --session-id <source> --fork --at-seq 1674 --json
```

语义：只读 source 的**持久化事件前缀** → 创建独立 child session（不带 `parentSession`）→ 输出 child id 后立即退出。不启动 Agent、不发送用户消息、不产生模型请求、不写 source，也不改别名表。

`--at-seq` 是 source 的精确事件序号（不是 turn 号）：child 的继承前缀就是 `<= atSeq` 的事件；落在 open turn 内时由官方同样的规则补上 forked closers。省略时取最近一个 completed turn 的结尾，因此不会包含 source 正在执行的 turn。

source 正在**另一个进程**里跑 turn 时也可以 fork。插件只读源会话，由 DSH 的 `SessionData.fork()` 创建子会话并处理不同版本的存储格式。读取时临时补出的结束事件不会被当作已完成的一轮，也不能用作 `--at-seq` 的截点。

`--fork` 只接受 `--session-id`、`--at-seq`、`--json`；传任务正文、`-c`、`--name`、`--append-prompt` 或模型覆盖都会报 `fork/usage`。

没有 completed turn 的会话（包括刚创建、还没跑过 turn 的空会话）在省略 `--at-seq` 时返回 `fork/unavailable`；显式 `--at-seq` 只要指向存在的事件就仍可 fork（open turn 内的截点由官方规则补 forked closers）。完全没有事件的会话没有事件可指，任何 `--at-seq` 都会得到 `fork/at-seq-invalid`。

`--at-seq` 只接受十进制非负整数（`0`、`7`），不接受 `+5`、`1e3`、`0x10`、小数、负数或空值（含 `--at-seq=`）。参数组合或取值非法时在读取 source 之前就返回 `fork/usage`（退出 2），不创建 child、也不碰 source；同一次调用里的多处参数问题只报第一处。

输出：

- `--json`：只输出一行 `{"type":"fork","sourceSessionId":"…","sessionId":"…","atSeq":1674}`（未传 `--at-seq` 时省略 `atSeq`），退出 0；
- 非 JSON：stdout 只有 child id 一行，诊断只写 stderr。

失败时 `--json` 输出一条 `{"type":"error","code":"fork/…","message":"…"}`：

| 退出码 | code | 场景 |
|---:|---|---|
| 2 | `fork/usage` | 参数组合错误，例如任务正文与 `--fork` 混用 |
| 3 | `fork/source-not-found` | source 不存在，或别名无法解析 |
| 4 | `fork/unavailable` | source 没有可 fork 的 completed turn |
| 5 | `fork/at-seq-invalid` | `--at-seq` 非法、越界，或事件尚不可见 |
| 6 | `fork/source-busy` | 保留给无法安全只读 fork 的实现；当前只读路径不会触发 |
| 7 | `fork/migration-required` | source 需要先迁移格式才能 fork |
| 8 | `fork/workspace-failed` | 保留给带 workspace 的 profile |
| 9 | `fork/failed` | 其他 host 错误 |

错误信息不会包含 prompt、聊天正文、模型输出或凭证。

## 语义与边界

- `--append-prompt` 和 `--append-prompt-file <path>` 通过主 Agent 的 `systemPrompt.section()` 追加系统提示词，不改全局 profile。多个参数按命令行顺序用空行拼接，`{{…}}` 等文本原样传入。文件不存在、不可读或含 NUL 字节时，在创建 Agent 之前报错退出，不会发起模型请求。
- 用 `--session-id` 或 `--continue` 恢复会话时，新传入的附加提示词会替换旧内容。如果未传 `--append-prompt` 和 `--append-prompt-file`，DSH 会通知模型撤销先前的附加指令。撤销不会删除历史消息或日志，原文仍可能出现在模型收到的上下文中。
- 路径按平台解析：相对路径基于进程工作目录；Windows 上 `\` 和 `/` 都可用，支持盘符、UNC（`\\server\share`）和盘符相对路径；`~`、`~/`、`~\` 会展开到用户主目录（PowerShell / cmd.exe 不会替你展开 `~`，所以这里自己处理）。只有 `~` 前缀会被归一化，其他反斜杠在 POSIX 上仍是普通文件名字符。
- 文件内容会去掉 UTF-8 BOM 并把 `CRLF`/`CR` 统一成 `LF`，让同一份提示词在 Windows、macOS、Linux 上注入结果一致；`--append-prompt` 的内联文本保持原样、不做改写。
- `--name` 保存在 `$DSH_HOME/cmd-starter/aliases.json`。`--session-id` 先解析别名，再由官方验证会话、工作目录和恢复条件。文件采用原子替换；不同进程同时修改别名表仍可能覆盖彼此的改动，批量并发任务宜直接使用 session id。
- 模型覆盖通过公开的 `agent/created` 生命周期和 `agent.model.select()` 生效，只应用到本次主 Agent；子 Agent 使用官方配置与继承规则。下一次通过插件启动时，未指定的推理强度恢复 profile / 模型默认值；选择记录仍保留在官方会话历史里。
- JSON 字段、事件顺序、工具执行、子 Agent 等待、flush 和退出行为全部跟随所安装的官方 headless。插件不再维护 JSON projector 或独立执行循环。
- 插件自己的参数错误会返回非零退出码；使用 `--json` 时输出一条 `error` 事件。官方参数错误交给官方处理。

## Python 调度

见 [`examples/schedule.py`](examples/schedule.py)。读取官方 NDJSON 中的 `session.sessionId` 和 `final.text`，后续用 `--session-id` 恢复。

## 开发验证

```sh
npm install
npm run build
npm test
npm pack --dry-run
```

`lib/` 是随包发布的构建产物，修改 `src/` 后应重新构建。测试覆盖官方参数透传、真实 Cordis 插件生命周期、会话选择和主 Agent 参数隔离，不需要模型 API。

## 发布与维护

本包已在 npm 上配置 [Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)。npm 信任 `PandaColour/dsh-cmd-starter` 仓库的 [`publish.yml`](.github/workflows/publish.yml)，未指定 GitHub Environment。工作流用 GitHub OIDC 身份换取短期发布凭证，无需保存长期 npm 令牌。

**只验证鉴权**时，在 [Actions → Publish to npm](https://github.com/PandaColour/dsh-cmd-starter/actions/workflows/publish.yml) 里选择 **Run workflow**，选 `main` 并勾选 **Verify npm authentication without publishing**。此模式仅验证凭证交换，跳过发布任务。未勾选时会执行正常发版流程。

**正式发布**时，在 `main` 上同步更新 `package.json` 和 `package-lock.json` 的版本，检查 README 安装命令，重新构建并提交 `lib/`。确认测试通过、改动已提交后，推送与包版本一致的标签。

```sh
version=$(node -p "require('./package.json').version")
git tag -a "v$version" -m "v$version" && git push --atomic origin main "refs/tags/v$version"
```

工作流会校验标签、安装依赖并运行测试。若该版本已经上架，就跳过发布。新版本通过 `npm publish --provenance` 直接发布，无需人工审批。

自动发布不可用时，可从已验证的标签打包，运行 `npm stage publish <压缩包路径>`。等待 npm 自动审核完成，再运行 `npm stage approve <stage-id>` 并完成双重验证。

发布后同步更新 [`market/index.json`](market/index.json)：给新版本加一条 `npm` source，让「发现」页优先从 registry 安装。

## 许可证

MIT，见 [LICENSE](LICENSE)。

## 感谢支持

![谢谢支持](weixin.jpg)
联系方式：<panda.colour@qq.com>
