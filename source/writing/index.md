---
title: 写作指南
layout: page
menu_id: writing
description: 使用 Hexo 和 Stellar 记录工作与研究。
---

## 新建草稿

```bash
cd /Users/meng/codex/nicola-von-blog
npx hexo new draft my-topic
npm run dev -- --draft
```

草稿位于 `source/_drafts/my-topic.md`。本地打开 `http://localhost:1313/` 预览。草稿默认不参与正式构建。

## 文章信息

```yaml
---
title: "我的工程笔记"
date: 2026-09-14 10:00:00
description: "一句话说明这篇笔记的内容。"
categories: ["工程实践"]
tags: ["Go", "系统设计"]
---
```

用 `##`、`###` 组织层级，Stellar 会生成目录。代码块注明语言，可显示语法高亮与复制按钮。

## 分类与系列

[阅读索引](/reading/) 按分类列出系列和单篇笔记。优先沿用[已有分类](/categories/)，用标签补充技术关键词。分类中用逗号分隔的多个名称表示上下级。

工作台在「检查并预览」时为未填分类的文章匹配一个分类，手动填写优先。直接添加的 Markdown 也会在构建时自动归类，无法判断时放入「工作随记」。发布前请核对分类。

新系列统一使用「系列名 第1课：标题」「系列名 第2课：标题」或「系列名 01｜标题」。中文课号如「第十课」也可识别。保持系列名和分类一致，后续章节会自动加入目录并按编号排序。没有系列编号的文章按单篇收录。

## 图片与附件

图片放在 `source/images/`，用 `![图片说明](/images/diagram.png)` 引用。PDF 放在 `source/files/`，用 `[下载资料](/files/example.pdf)` 引用。

## 发布文章

```bash
npx hexo publish my-topic
npm run build
npm run check
git add source/_posts/my-topic.md
git commit -m "post: 新的工程笔记"
git push -u origin HEAD
```

发布后的文章位于 `source/_posts/`。**Hexo 的草稿存放在 `_drafts`，不要沿用 Hugo 的 `draft: true` 作为唯一的草稿开关。**

工作分支合入 `main` 后，GitHub Actions 会用相同的锁定依赖与配置生成站点并部署 Pages。自动部署成功后，公网地址为 https://littleha233.github.io/ 。

## 本地预览与主题配置

```bash
npm ci
npm run dev
```

站点信息位于 `_config.yml`，Stellar 主题设置位于 `_config.stellar.yml`。本地与公网使用同一套主题文件。正式构建保留公网 canonical 地址，所有内部页面和资源使用相对路径。
