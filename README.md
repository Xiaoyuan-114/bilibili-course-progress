# B站网课进度条

在 B 站多P（分P）网课页面的「视频选集」顶部显示课程总进度和当前分P进度。Edge / Chrome 通用（Manifest V3）。

![预览](docs/preview.png)

## 功能

- **总进度**：`(当前P之前所有P的时长之和 + 当前P已播放时长) / 全部P总时长`，随播放实时更新
- **本P进度**：当前分P的播放进度
- **观看终点**：可手动把某个P设为终点（目标），总进度改为按「第1P到目标P」计算；到达目标P结尾显示 100%，之后的P不计入
- **持久化**：终点按课程（BV号）保存在本机 `chrome.storage.local`，刷新页面、重启浏览器后仍在
- 切换分P、回看、跳转时自动更新
- 仅在多P（分P）视频页面显示；单P视频、合集类视频不显示
- 页面加载约 2.5 秒后出现（避开 B 站播放器初始化，避免窄窗口下网页全屏失效）
- 不采集、不上传任何数据

## 观看终点

- 在进度条下方点「设置」，进入选点模式
- 在右侧视频选集里点击目标P：只选中，不会切换当前播放
- 该行显示「⚑ 选定」标记；目标行点「保存」后生效，标记变为「⚑ 目标」并常驻在选集里
- 点「取消」或按 Esc 放弃这次选择；点「清除」移除目标
- 总进度条按目标范围计算，到达目标P结尾即 100%；目标之后的P不再计入
- 终点只影响统计，到达时不会自动暂停播放

## 安装（Edge / Chrome）

1. 打开 `edge://extensions/` 或 `chrome://extensions/`
2. 开启「开发人员模式」
3. 点击「加载解压缩的扩展」，选择本仓库目录
4. 打开任意多P视频页面，刷新后等待约 2.5 秒，右侧「视频选集」顶部会出现进度条

> Edge 与 Chrome 使用同一套 Chromium 扩展代码（要求 Chromium 111+，用到 `world: "MAIN"` 内容脚本），无需单独的 Chrome 版本。

## 数据来源

- 分P列表优先读取页面内的 `window.__INITIAL_STATE__`（通过 MAIN world 桥接脚本）
- 读不到时，由扩展后台请求 B 站官方分P列表接口 `api.bilibili.com/x/player/pagelist`（结果缓存 10 分钟）
- 不请求、不存储任何账号数据；观看进度只在页面内实时计算，仅在本机保存你设置的终点P

## 已知限制

- 仅支持多P视频；B 站「合集」类型（`ugc_season`）暂不支持
- 总进度采用位置推定口径：默认当前P之前的P均已学完，跳着看或只看部分时与实际完成度会有偏差
- 终点精度为P级：只能标记到某一P结束，不支持标记到某个P内的具体时间点
- B 站页面改版可能需要更新 `src/content.js` 中的 DOM 选择器

## 项目结构

```
manifest.json          MV3 清单
src/content.js         UI 注入、进度计算与轮询
src/page-bridge.js     读取页面 __INITIAL_STATE__ 的 MAIN world 桥接
src/background.js      官方分P列表接口兜底（带缓存）
src/style.css          进度条样式
icons/                 图标
tools/generate-icons.ps1  图标生成脚本
docs/preview.png       效果预览
```

## 开发

- 修改后在扩展管理页对扩展点「重新加载」，再刷新 B 站页面
- 重新生成图标：`powershell -ExecutionPolicy Bypass -File tools/generate-icons.ps1`

## License

[MIT](LICENSE)
