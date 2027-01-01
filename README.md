# orch4matt

[English](README.en.md)

orch4matt 是面向 Matt Pocock Skills 的工程工作流编排工具。仓库目前处于工程基建阶段，产品能力尚未实现。

## 当前已提供

- 单一私有包配置和 MIT 许可证，防止误发布到 npm。
- 精确的 Node.js 与 pnpm 版本，以及可复现的依赖锁文件。
- 跨平台的文本、Markdown、二进制文件和本地生成物约定。
- 可离线重复执行的分层验证：快速只读 `pnpm check`、行为契约 `pnpm rehearse`、完整入口 `pnpm verify`，以及 Contracts 作业和三平台引用矩阵。
- 保留部分暂存内容的 Husky 与 lint-staged 提交钩子、Commitlint 提交信息校验和只读 PR 标题检查。
- 只读的 `Changeset Check`：要求 PR 新增或修改有效的 `.changeset/*.md`，内部维护则必须在 PR 正文提供带具体原因的 `skip-changeset: <reason>`。
- `docs/agents/` 下的 Agent 协作约定。

当前没有可安装的 Skill、CLI、调度器或 npm 发布包。

## 计划中的能力

后续将以 Agent Skill 作为交付单元，为 Codex 和 Claude Code 等宿主提供工程工作流编排。上述能力尚未交付，当前版本不应作为产品使用。

## 开发环境

### 前置要求

- Node.js 26.15.1，记录在 `.nvmrc` 和 `package.json` 中。
- pnpm 12.31.0，记录在 `package.json` 的 `packageManager` 字段中。

### 安装

1. 安装 Node.js 26.15.1，或使用版本管理器读取 `.nvmrc` 后切换到该版本。
2. 使用 Node.js 自带的 npm 安装精确版本的 pnpm：

   ```sh
   npm install --global pnpm@12.31.0
   ```

3. 在仓库根目录执行冻结安装：

   ```sh
   pnpm install --frozen-lockfile
   ```

`pnpm install --frozen-lockfile` 会核对 `package.json` 与 `pnpm-lock.yaml`。两者不一致时安装会失败并说明原因，不会改写锁文件。

### 质量检查

安装依赖后，在仓库根目录先运行快速、离线、只读的质量门：

```sh
pnpm check
```

它依次运行 Prettier 格式检查、markdownlint 文档检查和离线本地引用检查，对应
Quality CI 作业。需要运行 Git、版本、发布和工作流契约时使用 `pnpm rehearse`；
提交前需要完整覆盖时使用 `pnpm verify`，它组合 `check`、`rehearse` 与
`references:test`：

```sh
pnpm rehearse
pnpm verify
```

所有单项入口仍可独立使用：

```sh
pnpm format       # 写入格式修复
pnpm format:check # 只检查格式
pnpm lint         # 只检查 Markdown
pnpm lint:fix     # 修复可自动处理的 lint 问题
pnpm fix          # 依次执行 format 和 lint:fix
pnpm references:local # 检查本地文件、路径和标题锚点
pnpm references:test  # 运行路径敏感的引用检查合约
pnpm git:rehearse    # 在隔离克隆中演练提交钩子和 PR 标题检查
pnpm version:rehearse # 演练版本准备与版本元数据契约
pnpm version:verify   # 检查版本元数据漂移
pnpm release:rehearse # 演练人工发布契约
pnpm workflows:rehearse # 校验必需检查清单和工作流 YAML
```

PR 更新与 `main` 分支推送会运行 Quality、Contracts 和三平台引用矩阵；各作业
职责不重叠，过期 PR 检查会自动取消。完整的检查策略见
[Markdown 质量策略](docs/adr/0002-markdown-quality-strategy.md) 与
[分层验证 ADR](docs/adr/0005-layered-verification-and-workflow-contracts.md)；
本地失败复现、工作流契约、跨平台覆盖和单独的外部链接报告见
[验证指南](docs/verification.md)。
分支、提交、PR 标题与 Squash Merge 规则见
[Git 工作流 ADR](docs/adr/0003-git-workflow.md)。

## 未来 Skill 的安装条件

当前尚无可安装的 Skill。面向 Skill 使用者发布后，安装条件将是受支持的 Agent 宿主，以及与上游兼容且由用户独立安装的 Matt Pocock Skills；具体宿主和版本组合会在发布时记录。Node.js 和 pnpm 是贡献者的开发工具，不会成为 Skill 用户的运行时前提。
