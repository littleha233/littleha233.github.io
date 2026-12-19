---
title: "后量子密码学 08｜Go 与 OpenSSL 如何互验 ML-DSA 签名"
date: 2026-12-19 08:04:00
updated: 2026-12-19 08:04:00
description: "从原始公钥、SPKI 和 PEM 的字节差异开始，定位上下文缺失、换行和参数集不匹配。"
categories: ["密码学与安全"]
tags: ["后量子密码学", "Go", "OpenSSL", "ML-DSA"]
---

[后量子密码学学习手册](/posts/pqc-handbook/)　/　第 08 章，共 12 章

同一把 ML-DSA-65 公钥，在 Go 里量出 1,952 字节，导出到文件变成 1,974 字节，再用文本编辑器看却有 2,726 字节。三个长度都可能正确。问题在于接口各自把什么称作“公钥”。

最有说服力的兼容测试是换一个实现来验证。下面的实验先由 Go 签名、OpenSSL 验签，再换一把临时密钥，让 OpenSSL 签名、Go 验签。两个方向都保留同一个非空上下文。

## 先写清互操作约定

| 项目 | 本文使用的值 |
|---|---|
| 算法与模式 | FIPS 204，ML-DSA-65，Pure |
| 消息 | 下方的 ASCII 文本，不含尾部换行 |
| 上下文 | ASCII 文本 `pqc-lab/approval/v1` |
| 公钥容器 | SubjectPublicKeyInfo，分别使用 DER 和 PEM |
| 签名 | 原始签名字节，长度 3,309 B |

```text
network=lab|amount=10|nonce=7
```

该消息仅用于固定互操作输入，业务系统应采用协议明确定义的序列化方式。

原始公钥只包含算法规定的编码。SubjectPublicKeyInfo（SPKI）还描述算法标识和公钥位串。DER 给出二进制编码，PEM 进一步加入 Base64、首尾标记和换行。PEM 的文本长度可能随格式变化。

这也是为什么“校验公钥指纹”必须先约定指纹覆盖的对象。双方分别计算原始公钥和 SPKI 的哈希，即使底层密钥相同，结果也不相同。更稳妥的约定可以明确使用规范化 SPKI DER、固定哈希算法及完整的可信绑定流程。

## 第一个方向，Go 签名与 OpenSSL 验签

Go 1.27 标准库提供 `crypto/mldsa` 和相应的 X.509 支持。以下是实验中的实际代码片段。`save` 将材料写到测试专用临时目录，`run` 执行 OpenSSL，任何非零状态都会中止正向测试。

```go
msg := []byte("network=lab|amount=10|nonce=7")
save("message", msg)
opts := &mldsa.Options{Context: "pqc-lab/approval/v1"}
ctx := "context-string:" + opts.Context
sk, err := mldsa.GenerateKey(mldsa.MLDSA65())
if err != nil {
    t.Fatal(err)
}
sig, err := sk.Sign(rand.Reader, msg, opts)
if err != nil {
    t.Fatal(err)
}
der, err := x509.MarshalPKIXPublicKey(sk.PublicKey())
if err != nil {
    t.Fatal(err)
}
pub := pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der})
save("go.pub", pub)
save("go.sig", sig)
run("pkeyutl", "-verify", "-rawin", "-pubin", "-inkey", "go.pub",
    "-in", "message", "-sigfile", "go.sig", "-pkeyopt", ctx)
```

这里用 `-rawin` 表达输入消息，并通过 `context-string` 指定应用上下文。不要在没有协议约定时先对输入做一次 SHA-256，也不要在一端默认使用旧版 Dilithium 的编码。

## 反方向，OpenSSL 签名与 Go 验签

OpenSSL 在临时目录生成另一对测试密钥。导出二进制 SPKI 后，Go 先检查解析出的实际类型和参数集，再验证消息。

```go
run("genpkey", "-algorithm", "ML-DSA-65", "-out", "test.pem")
run("pkey", "-in", "test.pem", "-pubout", "-outform", "DER", "-out", "ossl.der")
run("pkeyutl", "-sign", "-rawin", "-inkey", "test.pem", "-in", "message", "-out", "ossl.sig", "-pkeyopt", ctx)
parsed, err := x509.ParsePKIXPublicKey(read("ossl.der"))
if err != nil {
    t.Fatal(err)
}
pk, ok := parsed.(*mldsa.PublicKey)
if !ok || pk.Parameters() != mldsa.MLDSA65() {
    t.Fatal("unexpected algorithm")
}
osslSig := read("ossl.sig")
if err := mldsa.Verify(pk, msg, osslSig, opts); err != nil {
    t.Fatal(err)
}
if mldsa.Verify(pk, msg, osslSig, nil) == nil {
    t.Fatal("missing context accepted")
}
if mldsa.Verify(pk, bytes.Join([][]byte{msg, []byte("\n")}, nil), osslSig, opts) == nil {
    t.Fatal("newline accepted")
}
```

这一步对工程排错很有价值。若两边都不检查参数集，错误可能迟至验签时才显现，日志里只留下一个笼统的失败。测试同时验证漏传上下文和消息末尾多一个换行都不能通过。

## 运行并解释结果

准备 Go 1.27 与 OpenSSL 3.5，解压[实验包](/files/pqc/pqc-labs.zip)后进入含 `go.mod` 的目录。

```bash
go version
openssl version
go test -count=1 -run '^TestOpenSSL$' -v
```

在 Go 1.27.5 和 OpenSSL 3.5.10 下，两边互验通过。同一把 Go 公钥的原始编码为 1,952 B，SPKI DER 为 1,974 B，Go 生成的 PEM 为 2,726 B。少传上下文或增加换行均被拒绝。测试不依赖两次签名输出相同的字节。随机化签名可以不同，只要各自通过对应验证。

如果 macOS 的系统命令指向 LibreSSL，且 Homebrew 已安装 `openssl@3`，可显式选择可执行文件。

```bash
export OPENSSL_BIN="$(brew --prefix openssl@3)/bin/openssl"
"$OPENSSL_BIN" version
go test -count=1 -run '^TestOpenSSL$' -v
```

## 把一次实验变成回归测试

自签自验主要验证一套实现内部一致。跨库互验可以检查接口和编码。标准已知答案测试还能独立检查给定输入应产生的规定输出。三者能发现的问题不同。

发布时可固化无敏感信息的消息、公钥、上下文、签名和预期结果，另保留现场生成密钥的双向测试。对错误测试，明确区分“验签判为无效”和“运行环境根本没有相应算法”。配置错误不能被误计为成功拒绝。

私钥编码需要另一份约定。某些接口保存的是可重建私钥的种子，长度可能远小于标准展开私钥。种子具有与完整私钥相同的保密要求。实验只互换公钥和签名，私钥始终留在生成它的实现一侧。

## 对照阅读

- [Go crypto/mldsa](https://pkg.go.dev/crypto/mldsa) 与 [Go crypto/x509](https://pkg.go.dev/crypto/x509)。
- [OpenSSL pkeyutl](https://docs.openssl.org/3.5/man1/openssl-pkeyutl/) 和 [ML-DSA 参数](https://docs.openssl.org/3.5/man7/EVP_SIGNATURE-ML-DSA/)。
- [RFC 9881](https://www.rfc-editor.org/rfc/rfc9881.html)、[RFC 9909](https://www.rfc-editor.org/rfc/rfc9909.html) 和 [RFC 9935](https://www.rfc-editor.org/rfc/rfc9935.html) 分别描述 ML-DSA、SLH-DSA 与 ML-KEM 在 X.509 中的表示。

---

[上一章 · 在 TLS 1.3 中验证混合密钥交换](/posts/pqc-07-hybrid-tls/)　·　[全系列目录](/posts/pqc-handbook/)　·　[下一章 · 门限签名、多签和抗量子授权的区别](/posts/pqc-09-threshold/)
