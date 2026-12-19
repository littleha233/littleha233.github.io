import test from "node:test";
import assert from "node:assert/strict";
import { catalog } from "../../reading/catalog.js";
import { suggest } from "../core.mjs";

function post(slug, title, category = "工程实践") {
  return { slug, title, categories: { toArray: () => [{ name: category }] } };
}

test("课程先按系列分组，再按数字而非字典顺序排序", () => {
  const posts = [
    post("tenth", "网络 第十课：复习"),
    post("note", "年度回顾 2026"),
    post("second", "网络 第2课：实践"),
    post("first", "网络 第一课：入门"),
    post("unix", "Linux 01｜基础"),
    post("bip", "BIP32：简介"),
    { ...post("hidden", "网络 第3课：草稿"), indexing: false },
  ];
  const index = catalog(posts);
  assert.deepEqual([...index.ranks.keys()], ["first", "second", "hidden", "tenth", "note", "unix", "bip"]);
  assert.deepEqual(index.books[0].entries.map(e => e.post.slug), ["first", "second", "tenth"]);
  assert.equal(index.total, 6);
  assert.equal(index.singles, 2);
  assert.equal(index.books.length, 2);
  assert.ok(!index.membership.has("hidden"));
});

test("旧地址和新地址可以混排，导读在前，多级章节按数值排序", () => {
  const index = catalog([
    post("quantum-10-x", "量子计算10：后续"),
    post("note-123", "量子计算1：入门"),
    post("crypto-08-10-x", "十"),
    post("crypto-08-02-x", "二"),
    post("cryptography-wallet-series", "导读"),
  ]);
  assert.deepEqual([...index.ranks.keys()], [
    "note-123", "quantum-10-x", "cryptography-wallet-series", "crypto-08-02-x", "crypto-08-10-x",
  ]);
});

test("已知系列标题优先于正文关键词，其他文章沿用站内分类", () => {
  for (const [title, expected] of [
    ["量子计算11：新课", "量子计算"], ["Luna HSM 13｜新章", "密码学与安全"],
    ["后量子密码学 13｜新章", "密码学与安全"], ["线性代数", "数学"],
    ["生活随笔", "生活感悟"], ["周末杂谈", "工作随记"],
  ]) {
    const body = title.includes("新") ? "工程 部署 部署 测试 Git" : "";
    assert.deepEqual(suggest({ title, body }).categories, [expected]);
  }
});
