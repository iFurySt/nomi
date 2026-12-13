# 桌面文稿右侧滚动条

用户希望去掉正文右侧的滚动槽。文稿树已使用透明轨道，正文此前仍显示系统默认轨道。`packages/ui/src/writing/writing.css` 只对桌面正文滚动区去除轨道底色、边线和阴影，使用 6px 圆角滑块，保留 10px 原生拖动区。触屏及系统强制配色沿用原生样式。已更新 UIUX 规范。

`scripts/check-notes-navigation.mjs` 增加长文浅深色轨道及滑块断言，改动前失败，改动后 `NOMI_CHECK_SEARCH=1 node scripts/check-notes-navigation.mjs` 通过。隔离 Electron 截图确认两种主题下仅显示滑块。构建及差异空白检查通过。确认编辑已保存后正常退出开发版，首次启动时页面加载被阻止，重新打开开发版后文稿页和已保存状态正常，已核对构建产物。未操作正式版。
