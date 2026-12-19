---
title: "后量子密码学 04｜ML-DSA 如何签名与验签"
date: 2026-12-19 08:08:00
updated: 2026-12-19 08:08:00
description: "从 Schnorr 的承诺、挑战和响应出发，理解拒绝采样、提示信息、签名上下文和预哈希。"
categories: ["密码学与安全"]
tags: ["后量子密码学", "ML-DSA", "Go"]
---

[后量子密码学学习手册](/posts/pqc-handbook/)　/　第 04 章，共 12 章

签名设备已经能够接收一个 32 字节摘要，调用私钥签名，再把结果交给服务端验签。换成 ML-DSA 时，这个流程还能不能保留？

可以保留“对确定字节签名”的思路，但需要重新约定设备看见的内容、摘要的含义、签名模式和上下文。要理解这些约定，先从签名方和验证方如何算出同一个挑战开始。

## 与 Schnorr 相似的地方

熟悉 Schnorr 的读者可以沿着三个动作理解 ML-DSA。签名方先生成一次性的承诺，把承诺与消息一起哈希得到挑战，再根据秘密和挑战计算响应。验签方使用公钥和响应重构承诺，检查挑战是否一致。

ML-DSA 将这个思路放到模块格中，采用 Fiat–Shamir with Aborts 构造。签名端需要丢弃不符合界限的候选，还要处理公钥压缩导致的信息缺失。下面的式子先说明正确性，编码、种子展开与采样均由标准实现负责。

## 签名方计算了什么

设 $\mathbf{A}$ 为公开矩阵，$\mathbf{s}_{1}$ 与 $\mathbf{s}_{2}$ 为短秘密向量。公钥关系为

$$
\mathbf{t}=\mathbf{A}\mathbf{s}_{1}+\mathbf{s}_{2}
$$

实际公钥携带重建矩阵所需的种子和 $\mathbf{t}$ 的高位部分。令 $d$ 为拆分参数，可以把完整向量写成

$$
\mathbf{t}=2^{d}\mathbf{t}_{1}+\mathbf{t}_{0}
$$

签名方从秘密、消息代表值和所用随机化模式等输入得到采样材料，为一次尝试产生掩码向量 $\mathbf{y}$。将 $\mathbf{w}=\mathbf{A}\mathbf{y}$ 的高位与消息代表值 $\mu$ 一同送入哈希，得到挑战种子，再从种子生成稀疏挑战多项式 $c$。响应为

$$
\mathbf{z}=\mathbf{y}+c\mathbf{s}_{1}
$$

这里的 $\mu$ 绑定了公钥材料以及经过规定编码的消息。承诺、响应和挑战之间有确定关系，验证者无需获得 $\mathbf{y}$ 或私钥。

## 验签方为什么能够重构承诺

如果验证方有完整的 $\mathbf{t}$，它可以计算

$$
\begin{aligned}
\mathbf{A}\mathbf{z}-c\mathbf{t}
&=\mathbf{A}(\mathbf{y}+c\mathbf{s}_{1})-c\mathbf{t}\\
&=\mathbf{w}-c\mathbf{s}_{2}
\end{aligned}
$$

实际只能得到 $\mathbf{t}_{1}$，因此还会多出一个修正项。

$$
\mathbf{A}\mathbf{z}-c2^{d}\mathbf{t}_{1}
=\mathbf{w}-c\mathbf{s}_{2}+c\mathbf{t}_{0}
$$

这就是签名中需要提示信息（hint）的原因。小的差值也可能使一个系数跨越高位分组的边界。签名者按照标准计算有限的修正提示。验签方在检查响应、提示的形式及大小后，重构承诺的高位，重新生成挑战种子并比较。最终签名编码主要包含挑战种子、响应和提示。

## 为什么签名内部会重试

直接输出所有候选响应会使输出分布受秘密偏移影响。签名过程包含拒绝采样和正确性检查，超出规定范围的候选会被丢弃，随后使用新的掩码重新尝试。

这件事影响工程测试。测单次签名平均值容易遗漏尾部延迟。比较实现时应同时记录吞吐量、P95/P99 延迟、并发和硬件条件。业务服务不应把内部候选或重试细节写入对外错误，更不能为了缩短响应时间跳过检查。门限签名中，多方还需要一致地处理这次尝试是否完成。

## 三种容易混淆的签名输入

| 调用方式 | 密码库收到的对象 | 验证方必须知道什么 |
|---|---|---|
| Pure ML-DSA | 协议定义的消息字节 | 参数集、原始字节及上下文 |
| 应用先算摘要，再调用 Pure | 作为普通消息的一串摘要字节 | 摘要如何计算、业务域及序列化约定 |
| HashML-DSA | 由规定的预哈希接口处理的消息 | 预哈希函数、规定的标识与域分离方式 |

Pure 模式在内部编码中包含模式字节、上下文长度和上下文。HashML-DSA 使用不同的模式字节，还包含预哈希函数标识。把应用摘要交给 Pure 接口，不能自动得到同一原文的 HashML-DSA 签名。

有些接口还允许从外部提供 $\mu$，也称 External Mu。它将规定的消息代表值计算移到模块外，仍须完整遵守公钥绑定、消息编码等规则。普通 32 字节交易哈希不能直接填进这个接口。采用这种分工时，还要明确哪一侧负责保证设备显示的内容与 $\mu$ 相符。

## 观察一次验签失败

以下节选使用 Go 1.27 的 `crypto/mldsa`。测试对原始字节使用非空上下文，并逐项改变消息、上下文、公钥、签名或长度。

```go
func TestSignature(t *testing.T) {
    sk, err := mldsa.GenerateKey(mldsa.MLDSA65())
    if err != nil {
        t.Fatal(err)
    }
    msg := []byte("network=lab|amount=10|nonce=7")
    opts := &mldsa.Options{Context: "pqc-lab/approval/v1"}
    sig, err := sk.Sign(rand.Reader, msg, opts)
    if err != nil {
        t.Fatal(err)
    }
    pk := sk.PublicKey()
    if err := mldsa.Verify(pk, msg, sig, opts); err != nil {
        t.Fatal(err)
    }
    if len(pk.Bytes()) != 1952 || len(sig) != 3309 {
        t.Fatal("unexpected length")
    }
    other, err := mldsa.GenerateKey(mldsa.MLDSA65())
    if err != nil {
        t.Fatal(err)
    }
    bad := bytes.Clone(sig)
    bad[0] ^= 1
    for name, check := range map[string]error{
        "message":   mldsa.Verify(pk, []byte("network=lab|amount=11|nonce=7"), sig, opts),
        "context":   mldsa.Verify(pk, msg, sig, &mldsa.Options{Context: "pqc-lab/release/v1"}),
        "key":       mldsa.Verify(other.PublicKey(), msg, sig, opts),
        "signature": mldsa.Verify(pk, msg, bad, opts),
        "truncated": mldsa.Verify(pk, msg, sig[1:], opts),
    } {
        if check == nil {
            t.Errorf("accepted alteration: %s", name)
        }
    }
    t.Logf("ML-DSA-65 pk=%d sig=%d; verified, 5 negative checks", len(pk.Bytes()), len(sig))
}
```

协议上下文可以隔离“批准转账”和“签发配置”。同一业务内的网络、资产、接收地址、最小单位金额、有效期和防重放序号仍要进入明确的签名语义。上下文不会替系统记住某条订单是否已执行。

## 选参数时怎样读表

| 参数集 | 类别 | 公钥 B | 展开私钥 B | 签名 B |
|---|---:|---:|---:|---:|
| ML-DSA-44 | 2 | 1,312 | 2,560 | 2,420 |
| ML-DSA-65 | 3 | 1,952 | 4,032 | 3,309 |
| ML-DSA-87 | 5 | 2,592 | 4,896 | 4,627 |

名称中的数字对应矩阵行数和列数。例如 ML-DSA-65 的矩阵有 6 行、5 列。计划使用哪一个参数集，还取决于协议约束、信任根寿命和验证成本。上面的代码选 65 是为了展示中间档位的互操作行为。

## 对照阅读

- [FIPS 204](https://csrc.nist.gov/pubs/fips/204/final) 第 3 至 6 节及表 2，尤其是内部签名和验签算法。
- [RFC 9881](https://www.rfc-editor.org/rfc/rfc9881.html) 对证书、密钥编码和 External Mu 的说明。
- [OpenSSL ML-DSA 签名接口](https://docs.openssl.org/3.5/man7/EVP_SIGNATURE-ML-DSA/)与 [Go crypto/mldsa](https://pkg.go.dev/crypto/mldsa)。
- [完整测试代码](/files/pqc/pqc-labs.zip) 中执行 `go test -run '^TestSignature$' -v`。

---

[上一章 · ML-KEM 如何在公开信道上建立共享秘密](/posts/pqc-03-ml-kem/)　·　[全系列目录](/posts/pqc-handbook/)　·　[下一章 · 哈希签名如何从一片叶子走到树根](/posts/pqc-05-hash-signatures/)
