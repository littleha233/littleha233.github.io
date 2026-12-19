---
title: "后量子密码学 07｜在 TLS 1.3 中验证混合密钥交换"
date: 2026-12-19 08:05:00
updated: 2026-12-19 08:05:00
description: "通过两次 TLS 握手和一个失败用例，区分密钥交换组、证书、身份认证和对称套件。"
categories: ["密码学与安全"]
tags: ["后量子密码学", "TLS", "Go"]
---

[后量子密码学学习手册](/posts/pqc-handbook/)　/　第 07 章，共 12 章

下面两行摘自两次 TLS 1.3 握手的实验结果。它们都协商出同一个混合密钥交换组，也用了相同的对称加密套件，但证书签名算法不同。

```text
X25519MLKEM768    Ed25519      TLS_AES_128_GCM_SHA256
X25519MLKEM768    ML-DSA-65    TLS_AES_128_GCM_SHA256
```

如果监控只记录最后一列，就无法判断连接有没有使用后量子密钥建立。只记录第一列，也无法确认服务器身份认证是否已经升级。要读懂这份日志，需要把 TLS 握手拆成不同的密码职责。

## 密钥交换组决定什么

RFC 10024 定义了三个 TLS 1.3 混合组。以 X25519MLKEM768 为例，客户端同时准备 ML-KEM-768 封装公钥和临时 X25519 公开值。服务端对客户端公钥封装，返回密文和自己的临时 X25519 公开值。

![混合 TLS 握手。客户端发出密钥材料，服务端返回两部分密钥材料，随后验证身份和握手记录。](/images/pqc/tls.svg)

| 字段 | ML-KEM 部分 | X25519 部分 | 合计 |
|---|---:|---:|---:|
| 客户端的 key_exchange | 封装公钥 1,184 B | 公开值 32 B | 1,216 B |
| 服务端的 key_exchange | 封装密文 1,088 B | 公开值 32 B | 1,120 B |

这些数值只覆盖该组的密钥交换字段。ClientHello 可能还包含其他组、扩展以及协议头，证书链的开销也应另外计算。

在这个特定组中，先放 ML-KEM 共享秘密，再放 X25519 共享秘密，一共 64 字节。组合值进入 TLS 1.3 的密钥调度，由协议派生握手密钥和应用流量密钥。组名里 X25519 写在前面，线上的排列顺序却不能据此推断。其他混合组也可能使用不同顺序。

组合方案希望在适当的安全模型和协议绑定下，即使其中一个组成算法失去保护能力，另一个仍能保护建立的秘密。这里还依赖准确的编码、输入校验、派生与握手记录绑定。把两份独立密钥简单异或或允许对端任意删除一项，都无法直接获得标准协议的保证。

## 证书和 Finished 各自证明什么

证书把身份与公钥关联起来，签发方使用自己的密钥签署证书。CertificateVerify 证明当前握手对端拥有相应的私钥，并将身份认证绑定到握手记录。Finished 进一步用从握手秘密派生的密钥认证握手记录。三者承担不同职责。

生产环境中，签发叶子证书的 CA 可以与叶子公钥使用不同算法。抓到一张 ML-DSA 签发的证书，不足以推断叶子密钥也使用 ML-DSA。握手签名和证书签名也要分别识别。恢复会话、预共享密钥和全新证书握手还要分开统计。

因此，混合密钥建立配合传统证书，对缓解“今天记录、以后解密”的被动收集风险仍有价值。若目标包含抵抗未来主动冒充，还要迁移身份认证和信任链。

## 在内存中完成真实握手

[实验包](/files/pqc/pqc-labs.zip) 的 `tls_test.go` 通过 `net.Pipe` 连接客户端和服务端，使用真实 TLS 库，不监听端口。程序为每轮生成短期测试证书，只将对应测试证书加入这一进程的信任池，并检查域名。没有关闭证书校验。

```bash
go test -count=1 -run '^TestTLS$' -v
```

实验固定客户端只接受混合组。服务端先后使用 Ed25519 和 ML-DSA-65 自签测试证书，最后只提供传统 X25519，验证双方没有共同组时握手失败。以下为连接建立后的关键检查，完整的创建证书与并发握手逻辑见源码。

```go
state := client.ConnectionState()
if !state.HandshakeComplete || len(state.VerifiedChains) == 0 || state.CurveID != tls.X25519MLKEM768 ||
    state.PeerCertificates[0].SignatureAlgorithm != tc.certType || state.Version != tls.VersionTLS13 {
    t.Fatal("unexpected TLS parameters")
}
t.Logf("group=%v; self-signed certificate=%v; suite=%v", state.CurveID,
    state.PeerCertificates[0].SignatureAlgorithm, tls.CipherSuiteName(state.CipherSuite))
```

这里的 `CurveID` 是 Go 为兼容历史语义保留的字段名，表示实际密钥交换机制。`PeerCertificates[0].SignatureAlgorithm` 描述证书上的签名。实验用自签证书简化了诊断，生产链路仍需独立观察 CertificateVerify。

## 避免把兼容性问题留到上线

大一些的握手报文容易暴露旧代理、网关和分片处理的兼容问题。灰度阶段应按客户端版本、代理路径和网络类型，分别统计实际协商组、完整握手成功率、握手字节、往返次数、超时与恢复会话占比。

如果业务允许传统兼容，需记录哪些流量允许、截止时间以及为什么发生。已要求混合组的通道遇到协商失败时，应按既定策略拒绝。自动重试时悄悄移除混合组，会让安全要求在网络异常时失效。

还有一个容易遗漏的边界。若两台签名设备分别用 TLS 连接同一台消息代理，代理可能终止两条 TLS 连接。即使两段都协商了混合组，端到端保密仍取决于应用消息是否另外保护，以及应用信封的收件人公钥由谁认证。

## 对照阅读

- [RFC 9846](https://www.rfc-editor.org/rfc/rfc9846.html) 的 TLS 1.3 握手、认证消息和密钥调度。
- [RFC 9954](https://www.rfc-editor.org/rfc/rfc9954.html) 的混合交换框架和 [RFC 10024](https://www.rfc-editor.org/rfc/rfc10024.html) 的具体组定义。
- [Go 1.27 发行说明](https://go.dev/doc/go1.27)及 [crypto/tls](https://pkg.go.dev/crypto/tls)。

---

[上一章 · Falcon、HQC 与其他候选算法如何取舍](/posts/pqc-06-alternatives/)　·　[全系列目录](/posts/pqc-handbook/)　·　[下一章 · Go 与 OpenSSL 如何互验 ML-DSA 签名](/posts/pqc-08-interop/)
