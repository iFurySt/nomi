## 2026-12-13 13:38 · macOS 搜索补充邻近词命中

Codex · GPT-6 · macOS arm64 · Electron

用户希望在可用时借助系统分词补充搜索，保持旧实现并对比开销。按[执行计划](../../exec-plans/completed/20261213-optional-search-tokenizer.md)仅处理查询，未改动文稿、索引结构、同步和偏好存储。

- `apps/desktop/native/selection.mm` 在工作线程独立建立 NLTokenizer。主进程 `search-tokenizer.ts` 只接受工作台主框架的有界输入，预加载与平台接口按可选能力暴露。没有原生模块或调用失败均沿用原有结果。
- `packages/core/src/search-query.ts`、`Shell.tsx` 和 `note-search.ts` 保留即时命中，排除过期请求、重复文稿和跨行分散词。补充组复用现有高亮和打开机制。Web 继续使用原有搜索，移动端见[同日的 iOS 接入记录](20261213-1407-ios-search-tokenizer.md)。
- 通过 `pnpm check`、`pnpm build`、559 项单测、`NOMI_CHECK_SEARCH=1 node scripts/check-notes-navigation.mjs` 和 `node scripts/check-desktop-dev.mjs`。另以隔离 Electron 验证真实分词、错误页面和超限输入回退，检查原有语言识别。开发版确认保存后正常重启并核对文稿和搜索入口。
- 本机只读快照的对照测试显示词项和倒排关联总数完全相同。新增消耗发生在查询阶段。未把用户内容、查询样本或资料库统计写入仓库，新增候选的相关性仍需实际使用反馈。
- 后续在同一只读快照上对照接入前后的 Electron 原生 IPC 和 iOS 模拟器搜索引擎。固定抽取标题、正文、两字短词及删去连接词的查询，关闭个性化排序。分开测量原始结果与补充完成时间，采样进程物理内存占用，按来源文稿核对前十及全部结果。两端均保留原始命中顺序，省略连接词时找回了部分来源文稿。该测试不代表真实查询分布，也未人工标注全部候选的相关性。
