---
title: "页面浏览量"
image: "https://cwd.js.org/icon.png"
---

> Documentation Index
> Fetch the complete documentation index at: https://cwd.js.org/llms.txt
> Use this file to discover all available pages before exploring further.

# 页面浏览量

前端组件支持在网站中显示当前页面的访问量，使用方法: 在指定位置写入以下 html 标签。

```html
<div>已有 <span id="cwd-page-pv">0</span> 人阅读本文！</div>
```

---

*最低支持版本：0.1.9*

## 访问统计与去重

Widget 默认开启访问统计和 30 分钟去重，无需添加配置。页面首次可见时，组件会尝试上报访问，即使页面没有放置浏览量标签。

从上一次成功上报起，同一浏览器 30 分钟内刷新或重新打开同一站点的同一篇文章，只计一次。重复访问不会延长这段时间，其他文章独立计数。该指标仍是页面浏览量，不能用来推算独立访客数。

如需修改默认行为，可在初始化参数中设置以下选项。

- `analytics.dedupInterval` 默认为 `30`，单位为分钟。设为 `0` 时，每次加载都计数。
- `analytics.enabled` 默认为 `true`。设为 `false` 时，组件停止上报和查询 PV，页面上的占位文字保持原样。

- 去重记录保存在浏览器的 `localStorage`，同源标签页共享，按 API 地址和站点 ID 隔离，每组最多保留最近 200 个页面。清除或禁用存储后可能重复计数。
- 上报成功后直接展示返回的 PV。命中去重或旧后端未返回 PV 时，只有页面包含 `#cwd-page-pv` 才会单独查询。

升级后端时会自动按 UTC 日期、站点和域名合并历史重复行并创建唯一索引。空域名和缺失域名合并计数。导入旧备份时也会先汇总同组记录，再覆盖对应的日统计。

Source: https://cwd.js.org/config/views-display/index.mdx
