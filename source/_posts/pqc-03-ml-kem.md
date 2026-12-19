---
title: "后量子密码学 03｜ML-KEM 如何在公开信道上建立共享秘密"
date: 2026-12-19 08:09:00
updated: 2026-12-19 08:09:00
description: "从 RSA 数字信封过渡到 KEM，推导误差如何抵消，再用 Go 观察隐式拒绝。"
categories: ["密码学与安全"]
tags: ["后量子密码学", "ML-KEM", "Go"]
---

[后量子密码学学习手册](/posts/pqc-handbook/)　/　第 03 章，共 12 章

一个常见的数字信封接口接收三样东西，收件人的 RSA 公钥、已经生成的 AES 密钥和业务数据。把它迁移到 ML-KEM 时，第一个问题就会出现在函数签名上。调用封装接口时，调用者没有地方传入那把预先选好的 AES 密钥。

这是理解密钥封装机制（KEM）最好的切入点。**封装操作会同时产生共享秘密和一段可以发送给接收方的密文。** 业务数据如何加密、接收公钥如何认证，是上层协议的工作。

## 哪一方拿到了什么

![接收方生成密钥，发送方使用可信公钥封装，只传输封装密文。双方分别得到共享秘密。](/images/pqc/kem.svg)

假设接收方为 Bob，发送方为 Alice。封装公钥记为 $ek$，解封装私钥记为 $dk$，共享秘密为 $K$，封装密文为 $c$。正常流程可写成

$$
\begin{aligned}
(ek,dk)&\gets\operatorname{KeyGen}()\\
(K,c)&\gets\operatorname{Encaps}(ek)\\
K'&\gets\operatorname{Decaps}(dk,c)
\end{aligned}
$$

Bob 只发公钥。Alice 只发封装密文。正常情况下，双方得到相同的 32 字节秘密。互联网上任何得到 Bob 公钥的人都可以执行封装，Bob 不能据此确认对面是 Alice。反过来，Alice 也需要可靠地确认拿到的是 Bob 的公钥。

## 有误差，为什么还能得到一致的结果

先暂时忽略压缩、NTT 表示和外层变换，观察 ML-KEM 内部公钥加密组件 K-PKE 的代数结构。以下各项都在相应的模多项式环中运算。

接收方生成秘密向量 $\mathbf{s}$ 和误差向量 $\mathbf{e}$，得到公开向量 $\mathbf{t}$。矩阵 $\mathbf{A}$ 可以由公开种子重建。

$$
\mathbf{t}=\mathbf{A}\mathbf{s}+\mathbf{e}
$$

发送方使用新鲜的短向量 $\mathbf{r}$、两项小误差 $\mathbf{e}_{1}$ 和 $e_{2}$，将内部消息编码成多项式 $m^{*}$。密文的两部分可简化为

$$
\begin{aligned}
\mathbf{u}&=\mathbf{A}^{T}\mathbf{r}+\mathbf{e}_{1}\\
v&=\mathbf{t}^{T}\mathbf{r}+e_{2}+m^{*}
\end{aligned}
$$

接收方知道 $\mathbf{s}$。将公开向量的定义代入，就能看到双方如何抵消同一项。

$$
\begin{aligned}
v-\mathbf{s}^{T}\mathbf{u}
&=m^{*}+\mathbf{e}^{T}\mathbf{r}\\
&\quad+e_{2}-\mathbf{s}^{T}\mathbf{e}_{1}
\end{aligned}
$$

占主要部分的矩阵乘积已经抵消了。若一个比特用靠近零和靠近半个模数的两个区域表示，解码时判断结果更靠近哪个区域即可。实际压缩还会引入舍入误差，参数选择要把整体解码失败概率控制得极低。

这里的内部消息由封装算法产生。标准不允许把 K-PKE 当作独立、通用的业务加密接口直接使用。

## 从恢复消息到隐式拒绝

ML-KEM 还要解决主动网络环境中的一致性问题。封装方从随机内部消息和公钥哈希派生候选秘密与加密所需的随机性。接收方恢复内部消息后，按同样规则重新生成候选密文，并与收到的密文比较。

如果结构合法但内部一致性检查未通过，标准会从私钥中的备用随机值和收到的密文产生替代秘密。这叫**隐式拒绝**。它让调用者无法仅凭“函数返回了多少字节”判断内部密文是否通过校验。

| 输入 | 本地 Go 实验中的表现 | 协议应如何处理 |
|---|---|---|
| 正常密文 | 32 字节，双方一致 | 继续协议要求的密钥确认和认证 |
| 合法长度，翻转一个比特 | 仍返回 32 字节，双方不同 | 上层认证不能通过，拒绝会话或消息 |
| 少一个字节 | 输入检查直接返回错误 | 拒绝，避免将内部诊断直接暴露给对端 |

一条实际连接中不能把双方秘密打印出来比对。TLS 会借助握手记录和 Finished 消息等机制确认双方拥有一致的密钥材料。独立的信封协议也必须明确身份、上下文绑定和认证失败的处理。

## 用 Go 验证这三个分支

以下代码取自 [实验包](/files/pqc/pqc-labs.zip) 中的 `primitives_test.go`。测试在同一进程内模拟双方，因此可以直接比较两个秘密。

```go
func TestKEM(t *testing.T) {
    dk, err := mlkem.GenerateKey768()
    if err != nil {
        t.Fatal(err)
    }
    ekBytes := dk.EncapsulationKey().Bytes()
    ek, err := mlkem.NewEncapsulationKey768(ekBytes)
    if err != nil {
        t.Fatal(err)
    }
    sender, ct := ek.Encapsulate()
    receiver, err := dk.Decapsulate(ct)
    if err != nil || !hmac.Equal(sender, receiver) {
        t.Fatal("KEM consistency", err)
    }
    if len(ekBytes) != 1184 || len(ct) != 1088 || len(sender) != 32 {
        t.Fatal("unexpected encoding length")
    }
    altered := bytes.Clone(ct)
    altered[0] ^= 1
    other, err := dk.Decapsulate(altered)
    if err != nil || len(other) != 32 || hmac.Equal(sender, other) {
        t.Fatal("expected implicit rejection", err)
    }
    if _, err := dk.Decapsulate(ct[:len(ct)-1]); err == nil {
        t.Fatal("accepted truncated ciphertext")
    }
    t.Logf("ML-KEM-768 ek=%d ct=%d secret=%d; altered: different; truncated: error",
        len(ekBytes), len(ct), len(sender))
}
```

运行 `go test -run '^TestKEM$' -v`。公钥先序列化再解析，这一步能检查实际接入中的字节边界。测试使用的接口来自 Go 标准库，全套实验使用 Go 1.27。

## 选择参数与迁移现有信封

| 参数集 | 类别 | 封装公钥 B | 展开私钥 B | 封装密文 B |
|---|---:|---:|---:|---:|
| ML-KEM-512 | 1 | 800 | 1,632 | 768 |
| ML-KEM-768 | 3 | 1,184 | 2,400 | 1,088 |
| ML-KEM-1024 | 5 | 1,568 | 3,168 | 1,568 |

FIPS 203 建议默认考虑 ML-KEM-768。三个参数集的共享秘密都是 32 字节。库内部可能保存种子，因此不要把一个导出 API 的结果长度直接等同于表中的展开私钥长度。

已有系统如果让多个收件人读取同一份大文件，重复加密整个文件会带来额外开销。可选用已有审查和互操作基础的多收件人信封协议，为每个收件人独立封装，按协议派生包装密钥，再保护同一个内容密钥。包格式必须绑定接收者标识、算法、版本和相关上下文。

此外，若所有历史信封都发往同一把长期解封装密钥，日后这把密钥失守仍可能影响旧密文。PQC 升级和前向保密是两个需要分别设计的目标。

## 对照阅读

- [FIPS 203](https://csrc.nist.gov/pubs/fips/203/final) 第 5 至 8 节，特别是算法 18 与表 3。
- [NIST SP 800-227](https://csrc.nist.gov/pubs/sp/800/227/final) 对 KEM 应用、身份认证和密钥确认的讨论。
- [Go crypto/mlkem](https://pkg.go.dev/crypto/mlkem) 对密钥、密文与种子编码的定义。

---

[上一章 · 从二维格点到多项式环](/posts/pqc-02-lattices/)　·　[全系列目录](/posts/pqc-handbook/)　·　[下一章 · ML-DSA 如何签名与验签](/posts/pqc-04-ml-dsa/)
