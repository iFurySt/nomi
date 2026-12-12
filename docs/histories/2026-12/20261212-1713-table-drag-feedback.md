# Duo 与 macOS 文稿表格的拖动反馈

用户希望半透明行列随手指或鼠标自由移动，并用高亮线标出松手后的插入位置。保留现有重排规则。

- 原先拖列时忽略纵向位移，拖行时忽略横向位移。桌面测试复现了鼠标下移 92 像素而列预览原地不动。两端在 `packages/ui/src/writing/tableDrag.ts` 共用预览位移与落点线的计算，保持按下时的抓取位置。
- `TableControls.tsx` 和 `apps/ios/Reader/tableEditing.js` 分别沿用原有目标判定。Duo 在 `ManuscriptPreview.swift` 中改用一条连续高亮线，显示在半透明预览上方。拖行显示横线，拖列显示竖线，回到原位置时隐藏。保留菜单、触感事件、取消和保存行为。同步更新 iOS README、桌面说明与 UIUX 参考。
- 桌面类型检查、构建和 `scripts/check-notes.mjs` 的表格拖动专项通过。检查斜拖位移、插入线位置、松手后清理、重排与持久化。确认保存后仅重启开发版，核对文稿表格可见。
- Duo 模拟器折叠正向、左横、右横，展开正向、倒置、左横、右横均通过 WebKit 行列斜拖、落点、取消、放下和触感事件检查。另测上下左右四条边界、拖回原位、列宽与表格编辑。外屏正向用 XCUITest 在隔离文稿中先拖行再拖列，重开核对顺序。已安装到配对 Duo，未在真机操作文稿或验证实际触感。

[模拟器连续录屏](../../generated/verification/mobile-documents/duo-table-drag-free.mp4)展示先把 Coffee 移到 Tea 上方，再把 Cost 移到 Item 左侧。
