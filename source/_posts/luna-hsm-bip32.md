---
title: "Luna HSM 08｜从一把主密钥到一组地址，Luna 如何实现 BIP32"
date: 2026-12-19 23:56:50
updated: 2026-12-19 23:56:50
description: "以具体钱包地址为例，理解链码、相对路径与双句柄扩展。"
categories: ["密码学与安全"]
tags: ["Luna HSM 实战指南", "HSM", "Thales Luna", "BIP32", "派生"]
content_type: article
disableNunjucks: true
---

[Luna HSM 实战指南](/posts/luna-hsm/)　/　第 08 篇，共 12 篇

钱包地址表里保存了一条路径 `m/44'/60'/0'/0/7`。软件钱包和 HSM 都按这条路径派生，结果却得到两个不同的地址。检查种子和曲线均无异常。

遇到这种差异时，值得先问一句，传给设备的父密钥句柄代表哪一级节点？

## 先理解扩展密钥

一把普通 secp256k1 私钥足以完成 ECDSA 签名。BIP32 还需要链码，用来确定从当前节点向下派生时的结果。扩展私钥包含私钥与链码，扩展公钥包含公钥与链码。序列化格式还会携带版本、深度、父指纹和子索引等信息。

这解释了一个常见的迁移问题。若老系统只保存了一把普通 EC 私钥，导入设备之后可以继续签名，却不能凭空恢复它原来所在的整棵派生树。缺失的链码和节点身份，无法通过把对象标签改成“master”补齐。

BIP32 由种子生成主节点时，使用固定标识 `Bitcoin seed` 作为 HMAC-SHA512 的密钥，将种子作为消息。结果分为左右各 32 字节，左半部分经有效性检查后成为主私钥，右半部分作为主链码。下一级使用父链码作为 HMAC 的密钥，输入数据则由硬化标志决定。

| 路径类型 | HMAC 输入中索引前面的数据 | 能否只凭父扩展公钥派生子公钥 |
| --- | --- | --- |
| 普通派生 | 父压缩公钥 | 可以 |
| 硬化派生 | 零字节与父私钥的固定长度编码 | 不可以 |

两种输入最后都追加四字节大端索引。对有效的 secp256k1 私钥派生，父私钥与 HMAC 左半部分表示的整数按曲线阶做模加，右半部分成为子链码。实际实现还必须处理标准规定的无效输出。生产代码应使用通过测试的实现，不能将几个固定向量能通过的教学脚本推广为通用钱包库。

## 路径有起点

![从主节点到账号节点后分出两条地址路径，账户句柄只需要传入剩余的相对路径](/images/luna-hsm/08-path.png)

以 BIP44 风格的示例为例，前三级分别代表用途、币种和账户。撇号表示硬化。这条路径的最后两段表示外部链和地址索引。

| 输入句柄所处的节点 | 应传给设备的相对路径 |
| --- | --- |
| `m` | `44'/60'/0'/0/7` |
| `m/44'/60'/0'` | `0/7` |
| `m/44'/60'/0'/0` | `7` |

Luna 使用相对路径。设备接收到的是一组索引值，最高位标识是否硬化。以主节点为起点时，对应五个数值。

```text
0x8000002c  0x8000003c  0x80000000  0x00000000  0x00000007
```

从账户句柄开始却重复传整个数组，等于在账户节点下面又走了一遍前三层。设备可以成功返回一个结构完全合法的子密钥，业务却永远对不上原地址。签名前应验证期望的子公钥，不能只检查返回码。

## Luna 的双句柄扩展

Thales 对传统 BIP32 扩展给出的最低要求是固件和客户端均为 7.3.0。主派生使用的种子是 128 至 512 位的 `CKK_GENERIC_SECRET` 对象。派生得到的扩展密钥使用 `CKK_BIP32` 类型。

| 步骤 | 传入与返回 |
|---|---|
| `CKM_BIP32_MASTER_DERIVE` | 种子句柄和公私钥模板，返回主密钥对句柄 |
| `CKM_BIP32_CHILD_DERIVE` | 父密钥句柄、相对路径及模板，按需返回子密钥句柄 |
| `CKM_ECDSA` | 子私钥签名。建议主私钥仅用于派生 |

普通的 `C_DeriveKey` 看起来只返回一个密钥句柄。Luna 扩展需要同时表达公钥与私钥模板，并可返回两个对象句柄，因此将这些内容放入机制参数中。以下是按 SDK 字段整理的调用片段，假设已有会话、账户私钥句柄和经校验的模板。

```c
CK_ULONG path[] = {0, 7};
CK_BIP32_CHILD_DERIVE_PARAMS params = {0};
params.pPublicKeyTemplate = pub;
params.ulPublicKeyAttributeCount = pub_count;
params.pPrivateKeyTemplate = priv;
params.ulPrivateKeyAttributeCount = priv_count;
params.pulPath = path;
params.ulPathLen = sizeof(path) / sizeof(path[0]);

CK_MECHANISM m = {CKM_BIP32_CHILD_DERIVE, &params, sizeof(params)};
CK_RV rv = p->C_DeriveKey(session, &m, account_key, NULL, 0, NULL);
if (rv != CKR_OK) {
    return rv;
}
CK_OBJECT_HANDLE child_pub = params.hPublicKey;
CK_OBJECT_HANDLE child_priv = params.hPrivateKey;
```

最后三项常规参数按扩展约定留空。`ulPathLen` 表达层数。路径每级的业务值是 32 位索引，实际数组类型、对齐与指针宽度仍要遵循目标 SDK。使用 Go 封装时应核实它能否传递嵌套模板、保持内存有效，并把更新后的两个句柄取回来。这段厂商扩展示意需要用目标头文件和实机验证。

## 长期保存什么

若账户下的地址很多，可以把受保护的根或账户节点持久化，末级签名时才派生临时对象。根节点限制为必要的派生用途，末级私钥限制为签名用途，应用验证派生公钥后再提交签名。结束时清理临时公私钥，不能把会话放回池里就当作销毁完毕。

另一项取舍是是否将账户扩展公钥发给地址服务。这样可以在普通分支离线计算收款地址，也会让持有方观察整段地址范围。需要对根版本、允许的相对路径、地址索引和账户扩展公钥的分发范围一起做设计。只记录一条字符串路径，仍然缺少最关键的起点。

## 配套实验

[下载配套实验（ZIP）](/files/luna-hsm/luna-hsm-examples.zip)

- 两种曲线的公开派生向量　`hd/vectors.py`
- 实验步骤与预期结果　`README.md`

## 参考资料

- [Thales · BIP32 机制与接口](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/extensions/BIP32.htm)
- [Thales · 子派生机制](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/mechanisms/CKM_BIP32_CHILD_DERIVE.htm)
- [BIP32 · 分层确定性钱包](https://github.com/bitcoin/bips/blob/master/bip-0032.mediawiki)
- [BIP44](https://github.com/bitcoin/bips/blob/master/bip-0044.mediawiki)
- [SLIP-0010 · 规范与测试向量](https://github.com/satoshilabs/slips/blob/master/slip-0010.md)

---

[上一篇 · 一笔以太坊交易，究竟把哪 32 字节交给 HSM](/posts/luna-hsm-ethereum/)　·　[系列目录](/posts/luna-hsm/)　·　[下一篇 · Ed25519 派生成功之后，怎样验证 Solana 签名](/posts/luna-hsm-ed25519/)
