---
title: "Luna HSM 07｜一笔以太坊交易，究竟把哪 32 字节交给 HSM"
date: 2026-12-19 23:56:51
updated: 2026-12-19 23:56:51
description: "从类型 2 交易复算摘要，处理原始 ECDSA 签名并恢复发送方。"
categories: ["密码学与安全"]
tags: ["Luna HSM 实战指南", "HSM", "Thales Luna", "Ethereum", "ECDSA"]
content_type: article
disableNunjucks: true
---

[Luna HSM 实战指南](/posts/luna-hsm/)　/　第 07 篇，共 12 篇

看到接口 `Sign(key, data)`，以太坊开发中最值得追问的是 `data` 从哪一步开始算。它可以是一段业务 JSON、一笔尚未签名的交易、待签摘要，甚至是已经签完的交易哈希。它们可能都被叫作“交易数据”，只有其中一种适合直接交给本例的 `CKM_ECDSA`。

用一笔可复算的类型 2 交易，可以把这条路径上的每个字节对齐。

## 把字段固定下来

这里采用本地测试链的示例 ID，收款地址由 20 个 `22` 字节组成，转账金额为 1 wei。测试用私钥公开，不承载资产。示例只在本地编码、签名和验签，没有广播步骤。

| 字段 | 值 |
| --- | --- |
| chainId、nonce | 31337、7 |
| maxPriorityFeePerGas | 1,000,000,000 wei |
| maxFeePerGas | 20,000,000,000 wei |
| gasLimit | 21,000 |
| to | `0x2222222222222222222222222222222222222222` |
| value、data、accessList | 1、空字节串、空列表 |

EIP-1559 规定了这九个字段的顺序。把九项做 RLP 编码，再在编码结果前放一个交易类型字节 `0x02`。金额 1 和链 ID 31337 都以整数编码，`data` 的空字节串与 `accessList` 的空列表具有不同的 RLP 表示。

```python
import rlp
from eth_hash.auto import keccak

fields = [
    31337, 7, 10**9, 20 * 10**9, 21_000,
    bytes.fromhex("22" * 20), 1, b"", [],
]
preimage = b"\x02" + rlp.encode(fields)
digest = keccak(preimage)
```

实际得到的编码与摘要如下，第一行以类型字节开头，第二行是 32 字节摘要。每两个十六进制字符表示一个字节。

```text
02ea827a6907843b9aca008504a817c8008252089422222222222222222222222222222222222222220180c0
1b10d4ddaff02a32c50bd54d46a1fbab8b7a6ae679741cc94930dd5de3965d97
```

如果两套系统的摘要不一致，先逐字节比较第一行。漏掉类型字节、把空列表写成空串、把地址当成文本、用标准 SHA3-256 代替以太坊的 Keccak-256，都会在签名前引入差异。

## 交给 HSM 时还需要哈希吗

本例使用 secp256k1 私钥与 `CKM_ECDSA`。应用传入第二行解码得到的 32 个字节，既不传这 64 个字符本身，也不再使用带 SHA-256 的组合机制。后一种做法会改变签名实际对应的摘要。

还要把钱包预登记的公钥与本次使用的私钥对应起来。选择一把同曲线但错误的私钥，设备完全可能正常返回签名。必须在应用侧独立检查发送方。

## 64 字节如何变成交易里的三个字段

标准 PKCS#11 原始 ECDSA 签名按大端顺序拼接 `r` 和 `s`。在本例中两者各占 32 字节。某些上层封装会转换成 ASN.1 DER，接入前要确认实际边界。把 DER 直接对半切开，得到的通常是错误的整数。

以太坊交易还需要恢复位。处理时可按下面的顺序完成。

1. 检查返回值长度和两个标量的取值范围。
2. 按 EIP-2 处理低 s 约束。若将高 s 转成低 s，应以转换后的签名重新确定恢复位。
3. 在同一待签摘要上分别尝试两个 `yParity` 候选，与事先登记的公钥比较。只有唯一匹配时才能继续。
4. 把 `yParity`、`r`、`s` 追加到原来的九个字段后，执行 RLP 编码并加上类型前缀。再从最终交易恢复一次发送方。

类型 2 交易有独立的链 ID 和恢复位字段。把旧式交易中带链 ID 的 `v` 填到 `yParity` 里，会产生错误编码。实际发往节点的已签名字节再做 Keccak-256，得到的才是通常在浏览器中查询的交易哈希。

随文实验刻意把软件签名器产生的恢复位丢掉，只留下 64 字节。经过上述处理，恢复出的发送方为 `0x19E7E376E7C213B7E7e7e46cc70A5dD086DAff2A`。最终字节与 `eth-account` 对同一测试输入的结果一致。实机 ECDSA 签名可能使用不同的随机数，因此跨设备验收以公钥、输入、签名有效性及规范编码为准。

## 为什么同一个接口还能签 EIP-712

EIP-712 按域分隔符与结构体哈希构造待签摘要。它可以复用相同的底层 ECDSA 接口，前面的解析和授权逻辑却完全不同。例如一个合约钱包的转账授权，与由中继账户提交的外层交易，各有自己的签名者和待签内容。

因此，业务接口至少需要知道请求属于哪一种消息，取得原始字段并重新计算摘要。一个只接受任意 32 字节的通用接口，无法回答用户同意的是代币转账、授权额度，还是另一份结构化协议。

## 配套实验

[下载配套实验（ZIP）](/files/luna-hsm/luna-hsm-examples.zip)

- 类型 2 交易编码与验签　`evm/type2.py`
- 实验步骤与预期结果　`README.md`

## 参考资料

- [Thales · 以太坊钱包集成指南](https://thalesdocs.com/gphsm/integrations/guides/ethereum_blockchain/index.html)
- [EIP-1559](https://eips.ethereum.org/EIPS/eip-1559)
- [EIP-2](https://eips.ethereum.org/EIPS/eip-2)
- [EIP-712](https://eips.ethereum.org/EIPS/eip-712)
- [Thales · CKM_ECDSA](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/mechanisms/CKM_ECDSA.htm)
- [Thales · Geth · 签名源码](https://github.com/ThalesGroup/go-ethereum/blob/hsm_wallet_integration_v1.10.26/accounts/hsmwallet/crypto.go)
- [eth-account · 交易签名与恢复](https://eth-account.readthedocs.io/en/stable/eth_account.html)

---

[上一篇 · 单线程能签，并发后为什么丢失登录状态](/posts/luna-hsm-concurrency/)　·　[系列目录](/posts/luna-hsm/)　·　[下一篇 · 从一把主密钥到一组地址，Luna 如何实现 BIP32](/posts/luna-hsm-bip32/)
