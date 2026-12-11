# 导入文稿清单的勾选与居中

含 HTML 的 Markdown 块在原文预览里使用 GFM 的静态复选框。现在复用文稿保存和撤销流程，只更新被点击项的标记。按渲染位置反查原文，保留空格、公式和同名条目。顶层清单水平居中，复选框对齐首行文字。

隔离 Electron 专项 `NOMI_CHECK_PROTECTED_TASKS=1 node scripts/check-notes.mjs` 验证居中、勾选第二个同名条目、重开后的状态、取消勾选，以及前后原文逐字相同。
