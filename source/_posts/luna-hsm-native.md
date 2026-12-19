---
title: "Luna HSM 05｜从 C 函数表到 Go，用 PKCS#11 完成第一次签名"
date: 2026-12-19 23:56:53
updated: 2026-12-19 23:56:53
description: "通过 SoftHSM 实验跑通建钥、重新登录、查找、签名和独立验签。"
categories: ["密码学与安全"]
tags: ["Luna HSM 实战指南", "HSM", "Thales Luna", "C", "Go"]
content_type: article
disableNunjucks: true
---

[Luna HSM 实战指南](/posts/luna-hsm/)　/　第 05 篇，共 12 篇

打开一份旧的 HSM 工程，看到 `dlopen`、`C_GetFunctionList` 和一连串函数指针，很容易把它当作“跑在硬件里的 C 程序”。沿着动态库的加载位置追下去，通常会发现这些代码运行在应用主机上。

理解这一层之后，C 项目和 Go 项目的差异就清楚了。两种语言可以经由同一个客户端库，向同一分区提交同一类签名请求。

## 从动态库拿到函数表

PKCS#11 规定了密码令牌的编程接口，Cryptoki 是这套接口的名称。C 头文件给出类型和函数声明，厂商提供客户端动态库。Thales 的 Linux 示例演示了怎样载入库、查找 `C_GetFunctionList` 并取得函数表。

下面只展示几个入口，省略错误处理。函数表的存活时间必须包含所有使用它的调用。

```c
void *dl = dlopen(module, RTLD_NOW | RTLD_LOCAL);
CK_C_GetFunctionList get_list =
    (CK_C_GetFunctionList)dlsym(dl, "C_GetFunctionList");
CK_FUNCTION_LIST_PTR p = NULL;
CK_RV rv = get_list(&p);
```

此时还没有打开分区。如果程序因处理器架构或符号不匹配而在此处失败，修改分区策略没有帮助。Luna 另有 Functionality Module（FM）开发机制，涉及专用 SDK、构建、设备策略和装载流程。判断一段 C 代码跑在哪里，要看谁加载它、它依赖哪个运行环境，以及最终部署到了什么位置。

## Go 在哪里接上这条路径

Thales 公开的 Geth 集成示例中，Go 调用 `SignInit`，经 cgo 转到 C 辅助函数，辅助函数再调用厂商提供的 `C_SignInit`。同一种操作在不同层次可以有不同的写法。

| 入口 | 代码中通常看到的形式 |
|---|---|
| C 函数表 | p11->`C_SignInit`(session, &mechanism, key) |
| Go 封装 | c.p.SignInit(session, mechanisms, key) |
| Java Provider | signature.initSign(privateKey) |

cgo 允许 Go 进程在本地调用 C 代码，无需额外启动一个 C 服务。这也意味着错误的动态库、原生内存生命周期问题和错误的结构体布局，都可能直接影响 Go 进程。

生产部署要固定经审核的动态库路径和版本，不能让外部请求选择加载哪个库。厂商扩展中有些结构体包含指针和输出句柄，仅仅定义一个同名的 Go 结构体并不能保证 ABI 一致。

## 一次单签最小需要什么

下面是从启动到签名的一条典型路径。它假定建钥工作已经完成。建钥通常用 `C_GenerateKeyPair` 创建持久化对象，登记公钥和密钥身份。日常查询失败时，不应该自动重新建钥。

| 阶段 | 核心 API | 检查点 |
|---|---|---|
| 加载 | `C_Initialize` | 初始化客户端库，核对加载路径 |
| 定位 | `C_GetSlotList` / `C_GetTokenInfo` | 确认目标分区 |
| 登录 | `C_OpenSession` / `C_Login` | 核对实际角色与登录范围 |
| 查找 | `C_FindObjectsInit` / `C_FindObjects` | 按类别、ID、类型筛选，结果唯一 |
| 收尾 | `C_FindObjectsFinal` | 结束已成功启动的查找 |
| 签名 | `C_SignInit` / `C_Sign` | 指定机制、私钥句柄，提交待签数据 |
| 验收 | 应用独立验签 | 核对预期公钥与原始待签数据 |

以下是实验中实际用到的签名函数。输入固定为 32 字节摘要，输出按本实验选用的 P-256 曲线预留 64 字节。

```c
static CK_RV sign_digest(CK_FUNCTION_LIST_PTR p, CK_SESSION_HANDLE s,
                         CK_OBJECT_HANDLE key, CK_BYTE digest[32], CK_BYTE sig[64]) {
    CK_MECHANISM mech = {CKM_ECDSA, NULL, 0};
    CK_ULONG n = 64;
    CK_RV rv = p->C_SignInit(s, &mech, key);
    if (rv != CKR_OK) return rv;
    rv = p->C_Sign(s, digest, 32, sig, &n);
    if (rv != CKR_OK) return rv;
    return n == 64 ? CKR_OK : CKR_FUNCTION_FAILED;
}
```

`C_SignInit` 在这条会话上建立待执行的签名操作，`C_Sign` 提交数据并取得结果。函数中的固定长度是本实验的接口约定。其他曲线、RSA、EdDSA 或更高层的 DER 封装需要单独处理。

## 用软件令牌把流程跑通

随文实验使用 SoftHSM 2 和 p11-kit 头文件，在临时目录创建隔离的软件令牌。选择 P-256 是为了能用 Go 标准库独立验签。这个实验不依赖 Luna 的硬件扩展，也不会连接任何网络设备。

备好依赖后，在 Linux 的示例目录执行以下命令。

```bash
bash p11/run.sh
```

程序用 C 生成带二进制 ID 的令牌密钥对，取出公钥后注销并关闭会话。重新登录后先查找错误的文本 ID，预期结果为零。再以正确的二进制 ID 查询，取得唯一对象并签名。最后故意生成第二把相同 ID 的私钥，验证歧义时不会继续选取第一把。

Go 端取得 `CKA_EC_POINT` 的编码结果，先解开本实验所用的 DER OCTET STRING，再解析未压缩点。对签名则按原始定长格式分出两个整数。

```go
func verify(point, sig, digest []byte) bool {
	var raw []byte
	tail, err := asn1.Unmarshal(point, &raw)
	if err != nil || len(tail) != 0 || len(sig) != 64 || len(digest) != 32 {
		return false
	}
	curve := elliptic.P256()
	x, y := elliptic.Unmarshal(curve, raw)
	if x == nil {
		return false
	}
	pub := &ecdsa.PublicKey{Curve: curve, X: x, Y: y}
	r := new(big.Int).SetBytes(sig[:32])
	s := new(big.Int).SetBytes(sig[32:])
	return ecdsa.Verify(pub, digest, r, s)
}
```

正确消息应验签成功。把金额从 7 改为 8，或者把签名截短到 63 字节，都必须失败。这样一次运行同时覆盖了密钥定位和签名结果的外部核对。

换到真实 Luna 时，保留这种分层测试方法。先读实际分区信息，再用已批准的测试密钥跑固定输入，不要直接把本例的临时建钥脚本改成连接生产模块。

## 配套实验

[下载配套实验（ZIP）](/files/luna-hsm/luna-hsm-examples.zip)

- C 实现　`p11/lab.c`
- Go 调用与验签　`p11/main.go`
- 实验步骤与预期结果　`README.md`

## 参考资料

- [Thales · 官方 C 示例](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/pkcs11/pkcs11_sample.htm)
- [Thales · Geth · PKCS#11 绑定源码](https://github.com/ThalesGroup/go-ethereum/blob/hsm_wallet_integration_v1.10.26/accounts/hsmwallet/pkcs11/pkcs11.go)
- [Thales · Geth · 签名源码](https://github.com/ThalesGroup/go-ethereum/blob/hsm_wallet_integration_v1.10.26/accounts/hsmwallet/crypto.go)
- [Go · cgo](https://go.dev/wiki/cgo)
- [Thales · PKCS#11 接口指南](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/pkcs11/pkcs11.htm)
- [Thales · FM 开发](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/FM_SDK/preface.htm)
- [SoftHSM 2 源码](https://github.com/softhsm/SoftHSMv2)
- [Go · ECDSA 接口](https://pkg.go.dev/crypto/ecdsa)

---

[上一篇 · 句柄 102 还能用吗，理解 PKCS#11 的对象与会话](/posts/luna-hsm-handles/)　·　[系列目录](/posts/luna-hsm/)　·　[下一篇 · 单线程能签，并发后为什么丢失登录状态](/posts/luna-hsm-concurrency/)
