## 2027-01-01 10:37 · 发布时跳过不支持的内容块

用户希望含附件的文稿可以照常发布，暂时跳过不支持的内容，不生成截图或占位符。

- 在 `packages/host/src/publishing/article.ts` 按文稿顺序筛选正文和受支持的图片，跳过附件、裁剪图片、其他图片格式、画布、交互块及文稿引用。未改动文稿本身。保留空稿拦截和已选图片原件的校验。
- 筛选先于体积统计、版本计算与快照。三个渠道和重发都使用筛选后的内容。仅修改跳过的块不会生成新版本。同步[发送范围](../../design-docs/article-publishing.md#发送范围)，移除旧的整篇拒发提示翻译。
- `packages/host/src/publishing/publishing.test.ts` 验证混排顺序、跳过的图片不加载且不占限额、版本一致、跨渠道及重发快照、空稿。13 项测试通过。
- `scripts/fixtures/publishing.mjs` 以[夹有文件的文稿](../../generated/verification/20270101-publishing-blocks/choose.png)验证三个渠道可选、公众号草稿和重发请求保留前后文且不含文件名和文件正文。隔离发布、类型检查、构建和开发包检查通过。只重启桌面开发版，未向外部渠道发送内容。
