# orch4matt

[English](README.en.md)

orch4matt 是面向 Matt Pocock Skills 的工程工作流编排工具。仓库目前处于工程基建阶段，产品能力尚未实现。

## 当前已提供

- 单一私有包配置和 MIT 许可证，防止误发布到 npm。
- 精确的 Node.js 与 pnpm 版本，以及可复现的依赖锁文件。
- 跨平台的文本、Markdown、二进制文件和本地生成物约定。
- `docs/agents/` 下的 Agent 协作约定。

当前没有可安装的 Skill、CLI、调度器或 npm 发布包。

## 计划中的能力

后续将以 Agent Skill 作为交付单元，为 Codex 和 Claude Code 等宿主提供工程工作流编排，并逐步补齐统一检查、提交钩子、持续集成及版本发布流程。计划中的能力尚未交付，当前版本不应作为产品使用。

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

## 未来 Skill 的安装条件

当前尚无可安装的 Skill。面向 Skill 使用者发布后，安装条件将是受支持的 Agent 宿主，以及与上游兼容且由用户独立安装的 Matt Pocock Skills；具体宿主和版本组合会在发布时记录。Node.js 和 pnpm 是贡献者的开发工具，不会成为 Skill 用户的运行时前提。
