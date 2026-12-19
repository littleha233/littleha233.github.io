---
title: "Luna HSM 09｜Ed25519 派生成功之后，怎样验证 Solana 签名"
date: 2026-12-19 23:56:49
updated: 2026-12-19 23:56:49
description: "分开验证 SLIP-0010、对象兼容性和消息编码。"
categories: ["密码学与安全"]
tags: ["Luna HSM 实战指南", "HSM", "Thales Luna", "Solana", "Ed25519"]
content_type: article
disableNunjucks: true
---

[Luna HSM 实战指南](/posts/luna-hsm/)　/　第 09 篇，共 12 篇

假设设备成功返回了一个 Ed25519 子密钥句柄，钱包也算出了一个格式正确的 Solana 地址。接下来调用签名接口，服务却无法得到链上可用的签名。

排查这类问题时，最好把派生、公私钥类型和消息编码拆开。三个环节都能单独验证，混在一条完整交易里调试反而更慢。

## 相同的机制名，不同的派生规则

Luna 通过 SLIP-0010 扩展支持多种曲线。Network HSM 7 文档列出的起点是固件 7.8.7 和客户端 10.7.1。该扩展复用 `CKM_BIP32_MASTER_DERIVE` 和 `CKM_BIP32_CHILD_DERIVE`。在相应的派生模板中指定 `CKA_ECDSA_PARAMS` 选择所需曲线。省略曲线参数时沿用原来的 secp256k1 BIP32 行为。

最容易读错的地方是两份手册对同一个属性的描述。传统 BIP32 页面说显式指定曲线会导致模板错误。SLIP-0010 页面解释了在支持扩展的版本中如何用这个字段进入新行为。判断示例是否适用时，需要同时对照机制、模板、固件和客户端版本。

| 曲线 | 允许的派生 | 路径示意 |
|---|---|---|
| secp256k1 / P-256 | 硬化和非硬化 | `m/0'/1` |
| Ed25519 | 只允许硬化 | `m/0'/1'` |

Ed25519 的 SLIP-0010 主派生使用 `ed25519 seed` 标识。子派生时，使用父链码，把零字节、父节点的 32 字节秘密值和硬化索引作为 HMAC 输入。输出左半部分直接提供下一级的秘密值，右半部分提供链码。这里没有沿用 secp256k1 的标量模加步骤。

因此，将已有 EVM 地址服务的“下发账户扩展公钥，在线计算任意子地址”直接照搬到这条 Ed25519 派生路径上并不可行。可选的业务设计是在受控环境里预先生成一批公钥，附带根版本和路径，再向地址服务分发已经校验的结果。

## 实验一，先对齐公钥

使用公开测试种子 `000102030405060708090a0b0c0d0e0f`，按十六进制解码为 16 字节。路径 `m/0'/1'` 对应的 32 字节原始公钥如下。

```text
1932a5270f335bed617d5b935c80aedb1a35bd9fc1e31acafd5372c30f5c1187
```

SLIP-0010 向量中的公钥字段前面还带一个 `00` 序列化前缀。设备属性、库返回值和标准测试向量可能使用不同的外层编码。先确认格式，再比较原始公钥。随意去掉第一个字节，会在公钥本来就以零开头时制造非常隐蔽的错误。

只允许在专用实验环境使用公开种子。若安全策略禁止导入，改为在测试设备内生成根，记录已知路径公钥并通过重复派生及恢复验证一致性。这种结果能证明内部一致性，不能替代对公开向量的逐字节核验。

## 实验二，用普通 Ed25519 密钥签固定消息

Solana 交易使用 Ed25519 对序列化的 Message 签名。最外层交易还有一个签名数组。若把签名数组连同 Message 一起再次送去签名，消息就变了。

随文程序构造了一条仅供本地测试的 legacy 消息，使用占位区块哈希和一条 System Program 转账指令。其长度可以逐项核对。

| 部分 | 字节数 |
| --- | --- |
| 消息头 | 3 |
| 三个账户的数量前缀与公钥 | 97 |
| recent blockhash | 32 |
| 指令数量、程序索引、账户索引以及指令数据 | 18 |
| 合计 | 150 |

对这 150 字节直接签名，得到 64 字节结果。原消息验签通过。改一个字节、换成 SHA-256 摘要，或者在消息前加入签名数组，三个用例都应失败。版本化消息还需包含对应的版本前缀并按其格式解析，不能把 legacy 的固定偏移量当成通用规则。

Thales 的 `CKM_EDDSA` 页面说明，省略机制参数时选择纯 Ed25519，设置 `phFlag=true` 会选择 Ed25519ph。提前在业务侧做一次哈希，或随意切换预哈希模式，都会改变协议语义。

## 实验三，用派生子密钥签同一份消息

最后保持消息、机制参数和独立验签程序不变，只换成派生子密钥，并使用对应的子公钥验签。

这一步需要格外留意。Luna 的 SLIP-0010 页面沿用了 `CKK_BIP32` 的描述，`CKM_EDDSA` 页面列出的密钥类型则是 `CKK_EC_EDWARDS`。仅凭两份页面还无法断言派生对象在某一个版本组合上能否直接用于签名。

实机记录至少应包括两种对象可读的 `CKA_KEY_TYPE`、曲线参数、`CKA_SIGN`、角色、策略，以及 `C_SignInit` 和 `C_Sign` 各自的返回码。若普通密钥可以签、派生密钥不能签，优先把差异缩小到对象兼容性和用途。若两者都能签但链上验证失败，回到那 150 字节逐项检查。

能列出机制、能派生出预期公钥、能用派生密钥生成正确签名，各自证明的事情不同。只有第三项经过目标设备验证，才能把这条路径写进上线能力清单。

## 配套实验

[下载配套实验（ZIP）](/files/luna-hsm/luna-hsm-examples.zip)

- Ed25519 派生与消息验签　`hd/vectors.py`
- 实验步骤与预期结果　`README.md`

## 参考资料

- [Thales · SLIP-0010 实现与限制](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/extensions/SLIP_10.htm)
- [Thales · CKM_EDDSA](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/mechanisms/CKM_EDDSA.htm)
- [Thales · 固件 7.8.7 说明](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/CRN/Luna/firmware/7-8-7.htm)
- [Solana 消息](https://solana.com/developers/docs/core/transactions/transaction-structure)
- [SLIP-0010 · 规范与测试向量](https://github.com/satoshilabs/slips/blob/master/slip-0010.md)

---

[上一篇 · 从一把主密钥到一组地址，Luna 如何实现 BIP32](/posts/luna-hsm-bip32/)　·　[系列目录](/posts/luna-hsm/)　·　[下一篇 · 有了两台 HSM，为什么还要做恢复演练](/posts/luna-hsm-recovery/)
