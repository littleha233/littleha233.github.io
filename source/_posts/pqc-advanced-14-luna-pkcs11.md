---
title: "后量子密码学进阶 14｜Luna HSM、PKCS#11 与后量子密码集成"
date: 2026-12-21 12:00:00
updated: 2026-12-21 12:00:00
slug: "pqc-advanced-14-luna-pkcs11"
description: "核对 PKCS #11 v3.2、Luna 固件与备份条件，用模拟接口完成 OpenSSL 到 Go 的真实签名互验。"
categories: ["密码学与安全"]
tags: ["后量子密码学", "后量子密码学进阶", "Luna HSM", "PKCS#11"]
pqc_advanced_order: 14
---

> 《后量子密码学进阶与钱包工程实战》· 第 14 章 · 资料核对至 2026 年 12 月 21 日

升级签名集群后，主机能列出 ML-DSA 机制，测试程序能拿到签名，备用站点也能恢复一批 AES 和 RSA 对象。到这里，能否批准生成第一把长期使用的后量子授权密钥？

还差一次具体的证明。把目标参数集的那一把测试私钥按预定方式备份，在指定型号和版本的备用设备上恢复，再用独立登记的公钥验证一份带业务上下文的挑战签名。**设备能力清单里的一行 ML-DSA，覆盖不了建钥、使用、切换、恢复和退役这条完整路径。**

本章沿用[句柄、会话和对象的基本约定](/posts/luna-hsm-handles/)，重点读 OASIS PKCS #11 v3.2 的对象与机制、Thales Luna Network HSM 7 的版本说明，以及一条可实际运行的 C 到 Go 互操作路径。本文没有连接真实 HSM。厂商文档、标准条款、软件实验和待执行的设备验收分开说明。

## 从一条签名请求追到密钥对象

假设账户 A 需要使用第 7 代 ML-DSA-44 审批密钥，签名输入是已经核准的二进制意图，上下文固定为 `wallet-lab/approval/v2`。这项请求没有理由携带一个可由调用方任意填写的 `CK_OBJECT_HANDLE`。处理它的服务应先从可信清单解析目标逻辑密钥，再在当前设备和会话中找到相应对象。

建议持久化一条逻辑绑定，至少包括环境、租户、用途、密钥代际、供应商、目标分区标识、对象 ID、密钥类型、参数集和公钥指纹。标签可以配合运维搜索，但不能单独承担身份。设备编号和分区归属要按部署环境明确，HA 虚拟槽与具体物理成员也需要可追踪的对应关系。

![客户端按模板和参数查找对象，再用挑战验证可用性并演练恢复。](/images/pqc-advanced/14-hsm.svg)

### 一个可实施的查找顺序

1. 启动时加载经批准的客户端模块，确认实际协商到的接口版本、函数表和运行时库路径。记录构建时头文件版本和运行时库版本。
2. 枚举可用槽位，按可信配置确认目标 token，检查分区角色、策略与可用机制。不要把枚举顺序当作永久映射。
3. 取得适当登录状态的会话，按 `CKA_CLASS`、`CKA_KEY_TYPE`、`CKA_ID` 等受支持的条件查找对象。确保完成查找操作并处理零结果和多结果。
4. 检查参数集、用途和允许的机制。查找匹配公钥，按约定编码复核指纹。公私钥使用相同 ID 是应用约定，需要用实际验签确认配对。
5. 在同一受控会话中完成初始化、签名和结果检查。连接中断、会话重建或成员切换后，按约定重新定位对象。

这个流程里，`CKA_ID` 是字节串。一个工具把十六进制字符串 `01ab` 解成两个字节，另一个工具把它当四个 ASCII 字符，最终查找条件会不同。建议登记层明确字节编码和长度，排错日志只记录经过批准的标识。签名请求不应携带用户 PIN、备份域凭据或任意客户端库路径。

## PKCS #11 v3.2 怎样表达后量子对象

OASIS 于 2026 年 6 月 3 日批准 PKCS #11 v3.2 为正式标准。以下内容以 `os` 版本的规范和对应 C 头文件为准。较早的厂商实现可能依照委员会版本或提供扩展。即便符号名称相同，也要核对数值、结构体布局、函数获取方式和设备实际支持的参数。

### 建钥机制与参数集放在不同位置

| 目的 | ML-DSA | ML-KEM |
|---|---|---|
| 密钥类型 | `CKK_ML_DSA` | `CKK_ML_KEM` |
| 密钥对生成 | `CKM_ML_DSA_KEY_PAIR_GEN` | `CKM_ML_KEM_KEY_PAIR_GEN` |
| 公钥模板属性 | `CKA_PARAMETER_SET` | `CKA_PARAMETER_SET` |
| 参数枚举示例 | `CKP_ML_DSA_44` | `CKP_ML_KEM_768` |
| 基本操作 | `CKM_ML_DSA` | `CKM_ML_KEM` |
| 主要接口 | `C_Sign`、`C_Verify` | `C_EncapsulateKey`、`C_DecapsulateKey` |

两个建钥机制本身都不带参数。调用 `C_GenerateKeyPair` 时把目标参数集放进公钥模板，由机制为成对生成的私钥确定对应属性。不要把 44 当成机制编号，也不要在 `CK_MECHANISM.pParameter` 里塞一个整数 44。头文件给出的 `CKP_ML_DSA_44` 枚举值与名称里的 44 是两件事。

新建签名密钥时，可以在允许的策略下要求公钥可验证、私钥可签名、敏感且不允许普通提取，按持久化要求设置 token 属性。具体模板还受模块、分区、角色和安全配置约束。生产建钥前应在隔离分区实际读取允许公开的属性并执行挑战签名，确认设备没有因模板不兼容而迫使业务放宽策略。

ML-DSA 的 `CKA_SEED` 和 `CKA_VALUE` 分别可以表达种子和展开私钥。规范对 `C_CreateObject` 导入私钥与 `C_GenerateKeyPair` 生成对象有不同要求。导入时至少要提供两者之一，token 也可能拒绝只给其中一项的请求。对象模型可以描述这些字段，不意味着应用可以从敏感的设备私钥读回它们。设备生成和外部导入还会形成不同的密钥来源证据。

公钥也有两种经常混淆的表示。ML-DSA-44 的原始公钥是 1,312 字节。带有算法标识的 DER SubjectPublicKeyInfo 在本次实验中为 1,334 字节。二者直接计算 SHA-256 得到的摘要不会相同。若厂商可返回 `CKA_PUBLIC_KEY_INFO`，应先核对其算法标识和编码，再按登记格式归一化。只支持 `CKA_VALUE` 时则按该套件原始公钥格式处理。

### 列出机制仍需核对操作能力

`C_GetMechanismList` 返回可见的机制集合，`C_GetMechanismInfo` 提供标志和尺寸范围。对 ML-DSA 密钥对生成，v3.2 规定最小和最大值以公钥字节数表示。把它们解释为 RSA 常见的位数会做出错误的过滤条件。

范围也不表达中间每一档都可用。即使列表和标志都符合预期，特定密钥的用途属性、允许机制、当前分区策略、登录角色或厂商限制仍可能拒绝这次操作。应把能力探针细化到“该分区上这个角色，使用这份模板和这个上下文，能否完成一次预期操作”。

## 一份消息可以通过哪几种机制送入模块

假设应用有原始消息 $M$、可选上下文 $C$，也具备自行计算摘要的能力。最重要的接口评审问题是每一层究竟收到了什么，以及谁负责生成算法需要的消息表示。

| 机制 | 调用方传入 | 需要锁定的条件 |
|---|---|---|
| `CKM_ML_DSA` | 原始消息 | 纯 ML-DSA、上下文和随机化要求 |
| `CKM_HASH_ML_DSA` | 按指定预哈希得到的结果 | `CK_HASH_SIGN_ADDITIONAL_CONTEXT` 中的哈希选择与上下文 |
| `CKM_HASH_ML_DSA_SHA512` 等 | 交给该组合机制处理的消息 | 组合机制选择的预哈希函数、上下文和调用方式 |
| Luna 文档的 `CKM_EXTMU_ML_DSA` | 外部计算的内部消息代表值 | 厂商接口、计算责任边界和配套版本 |

最后一个名称见 Luna 固件和开发资料，本次下载的 OASIS v3.2 标准头文件没有定义这个符号。将它作为供应商能力单独协商，不能假设通用绑定或其他令牌都具备该接口。外部计算内部代表值也不能直接用普通交易哈希替代，需要严格遵守对应公钥、消息模式和上下文的输入构造。

### 一个双重处理的排错案例

上游拿到订单原文后先求 SHA-512，接着调用预哈希组合机制并传入这 64 字节。若下游验证者直接对订单原文按同一组合机制验签，两边对预哈希输入的理解已经不同。此时加大签名缓冲区、改设备会话都无法修复互操作问题。

建议保留一组无敏感信息的固定消息，分别检查空消息、包含零字节的消息、非空上下文和所选模式。记录模式标识、原始输入长度、编码后的上下文长度以及独立验证结果。生产日志避免输出完整交易、内部代表值和未批准的设备属性。尤其要检查 C 字符串是否把终止零字节算进去。

### 对随机化提出硬性要求时

`CKM_ML_DSA` 接受可选的 `CK_SIGN_ADDITIONAL_CONTEXT`。未提供参数时，规范指定空上下文和 `CKH_HEDGE_PREFERRED`。该偏好允许实现签出 hedged 或确定性形式。Luna 的编程指南说明其在该偏好下生成 hedged 签名。若政策要求必须采用某种形式，可按设备支持情况请求 `CKH_HEDGE_REQUIRED` 或 `CKH_DETERMINISTIC_REQUIRED`，不满足时应失败。验证端忽略该选择。

这也说明为什么独立验签不能证明设备内部采用了哪一种随机化路径。实际合规证据还需查看机制参数、模块配置和供应商文档。对同一消息获得两份不同的有效签名，不应让订单系统误认为发生了两笔不同的审批。

## ML-KEM 接入改变了返回值的含义

传统的签名调用向应用返回一个字节串。用 `C_EncapsulateKey` 时，需要区分可以发给对方的密文和本地生成的秘密密钥对象句柄。对方用私钥、密文及目标对象模板调用 `C_DecapsulateKey`，也得到本地对象的句柄。两个句柄不需要相同，不能拿它们做共享秘密的相等性比较。

以 ML-KEM-768 为例，封装公钥 1,184 字节，密文 1,088 字节，共享秘密 32 字节。若目标是密钥不离开模块，先确认设备是否允许按批准的模板创建目标对象，能否在模块内继续执行所选协议规定的派生、认证和密钥确认。只支持建立共享对象，却不能执行后续必需操作时，端到端需求仍未满足。

测试可以在双方各自受控的密钥句柄下完成约定的密钥确认流程，不要为了排查问题临时打开明文导出。解封装 API 返回成功也不能单独证明双方得到了匹配结果，更不能代替对端身份认证。ML-KEM 的隐式拒绝行为应在协议层通过正常的认证确认流程处理。本文的软件实验覆盖的是签名路径，没有测试硬件 KEM。

## 把厂商声明固定在版本上

以下是截至 2026 年 12 月 21 日查到的公开资料。硬件固件、网络设备软件、客户端、备份设备和绑定库是不同组件。版本号必须连同组件名一起进入资产清单。

| 组件或版本 | 官方资料可以支持的结论 | 接入前仍需确认 |
|---|---|---|
| Luna Network HSM 7 固件 7.9.0 | 2025 年 7 月发布，列出 ML-DSA、ML-KEM 等机制。该包要求 Appliance Software 至少 7.9.0，相关功能需 Client 10.9.0 或更新 | 目标分区、模板和功能限制。该版说明列出 ML-DSA、ML-KEM 不支持 wrapping-off |
| Luna 固件 7.9.2 | 发布说明继续列出与老备份设备相关的 PQC 限制 | 按 V0、V1 和目标备份固件分别测试 |
| Luna 固件 7.10.0 | 2026 年 11 月说明称 ML-DSA 签名性能按参数可提高 50% 或更多 | 厂商描述，不是本文的吞吐实测或特定集群的容量承诺 |
| Luna Backup HSM 7 固件 7.9.3 | 独立备份设备版本，发布说明涉及受限恢复与克隆条件 | 型号、克隆域、策略 55 及允许恢复到哪些目标 |
| Entrust nShield Security World 13.9.9 说明 | 其中 v13.9 STS Release 5 条目列出 nCipherKM JCE 的相关增强，包括 ML-DSA 外部代表值、仅种子导入及 ML-KEM 功能 | 对应说明要求相应固件至少 13.8 和 PostQuantum 功能。Java KEM API 路径需核对 JDK 21 或更新版本 |

表中最后一行比较的是另一个产品的 JCE 路径。它不能证明与 Luna 的 PKCS #11 模板、备份对象或导入格式互通。使用 Java 的团队还需要把 JDK、Provider、客户端和设备能力逐层列出。JDK 能解析一种公钥，不代表某个 Provider 能用硬件私钥完成相同模式的签署。

合规也要单独核验。FIPS 204 是算法标准，PKCS #11 是接口规范，CMVP 模块验证有自己的证书、硬件及固件版本、安全策略与批准运行模式。应以具体模块记录核对采购要求，不可把产品功能页推导成“该配置下所有操作均已获验证”。

## 用标准头文件跑一次真实的软件签名

实验目标是尽早发现 C 类型、长度协商、上下文传递和公钥编码中的集成错误。`p11/adapter.c` 直接使用 OASIS v3.2 的三个头文件，构造仅含 `C_SignInit` 与 `C_Sign` 两个有效函数指针的本地测试替身。它不加载厂商库，没有实现完整 token、会话登录和对象存储。

以下 C 代码从可执行文件中截取。会话 1、密钥句柄 9 和无效句柄 8 都是测试常量。这里特意使用与普通审批不同的 `wallet-lab/p11/v2` 上下文，输入消息为 `TEST-ONLY`。

```c
CK_FUNCTION_LIST ops = {.C_SignInit=begin,.C_Sign=finish};
CK_BYTE ctx[] = "wallet-lab/p11/v2", data[] = "TEST-ONLY";
CK_SIGN_ADDITIONAL_CONTEXT opt = {CKH_HEDGE_PREFERRED, ctx, sizeof(ctx)-1};
CK_MECHANISM mech = {CKM_ML_DSA, &opt, sizeof(opt)};
CK_ULONG len = 0;
REQUIRE(ops.C_SignInit(1,&mech,8) == CKR_KEY_HANDLE_INVALID);
REQUIRE(ops.C_SignInit(1,&mech,9) == CKR_OK);
REQUIRE(ops.C_Sign(1,data,sizeof(data)-1,NULL,&len) == CKR_OK && len == 2420);
CK_BYTE sig[2420];
len--;
REQUIRE(ops.C_Sign(1,data,sizeof(data)-1,sig,&len) == CKR_BUFFER_TOO_SMALL);
REQUIRE(len == sizeof(sig));
REQUIRE(ops.C_Sign(1,data,sizeof(data)-1,sig,&len) == CKR_OK);
REQUIRE(ops.C_Sign(1,data,sizeof(data)-1,sig,&len) == CKR_OPERATION_NOT_INITIALIZED);
```

第一次调用传空输出指针查询长度。第二次只提供 2,419 字节，要求接口报告空间不足并更新所需长度。第三次提供足够空间完成签名。随后不重新初始化又调用一次，必须收到操作未初始化。测试替身按这个顺序模拟状态，实际厂商库仍需单独验证。

进入真正计算时，C 程序用 OpenSSL 的 EVP 接口生成临时 ML-DSA-44 密钥，通过 `OSSL_SIGNATURE_PARAM_CONTEXT_STRING` 传递字节上下文并调用 `EVP_DigestSign`。再用 `i2d_PUBKEY` 导出 DER 公钥。另一个 Go 进程解析公钥并验证相同消息，最后用空上下文再验一次，预期拒绝。

```bash
cd labs2
sh p11/run.sh
```

在 Linux amd64、GCC 14.2、OpenSSL 3.5.10 和 Go 1.27.5 上得到如下输出，前置头文件摘要检查也已通过。

```text
MOCK PKCS#11 calls + real OpenSSL ML-DSA-44 -> Go: DER=1334 sig=2420 context=OK empty=denied
```

为了让错误更容易定位，替身只接受显式非空上下文和一种偏好，这比标准允许的范围窄得多。不要把这个限制移植到通用驱动。也不能把本次结果写成 Luna 签名成功、通过 PKCS #11 一致性认证或实测硬件性能。

## 最危险的部分成功发生在备份阶段

Luna 固件 7.9.2 和 7.10.0 的发布说明都描述了一个值得放进演练脚本的情况。当目标为固件 7.7.3 或更旧的 Luna Backup HSM 7 时，非 PQC 对象可以正常备份和恢复，但部分 PQC 对象可能被跳过。

| 源分区和对象 | 上述旧备份设备条件下的文档行为 |
|---|---|
| V0 的 ML-KEM、ML-DSA 公私钥及 HSS/LMS 公钥 | 备份设备逐个识别，不能识别的新类型无法备份 |
| V1 的上述对象 | 以加密 blob 保存，资料说明可以备份 |
| HSS/LMS 私钥 | 不允许克隆或纳入相关加密 blob，不能据此备份 |

在不支持的对象上，可能出现 `CKR_ATTRIBUTE_TYPE_INVALID` 或 `CKR_KEY_TYPE_INCONSISTENT`。其余对象仍然可能完成，所以验收条件不能写成“目录存在，且恢复出任意一把钥匙”。还要区分普通包装导出、设备间克隆和专门备份流程。某一种方式受限，不能单靠另一份通用编程指南判定本机的其他方式都开放。

设 $S$ 为业务清单要求可恢复的对象身份集合，$T$ 为目标站点完成独立挑战后确认可用的身份集合。恢复报告至少输出

$$
D=S\setminus T
$$

只要 $D$ 仍有成员，依赖这些对象的业务动作就不能标记为已恢复。对明确不能备份的有状态签名私钥，应在设计阶段选择其他连续性安排，例如预先登记独立备用签名身份，并验证消费端能切换信任。不要等到灾备当天才发现一个永远无法通过的恢复目标。

## 签名服务如何处理不支持、超时和切换

**算法不支持。** 先按密钥政策决定是否允许软件生成独立的测试或低风险用途密钥。硬件限定的资产签名任务应明确返回能力不足。禁止把同一个逻辑 ID 静默映射到软件私钥，更不能让负责路由的客户端在失败时自行选择传统签名。

**签名超时。** 客户端断开不代表设备未执行。保存请求 ID、意图摘要、代际、当前执行状态及已验证结果。恢复后先查持久化结果和外部执行状态。即使可以安全地重新生成签名，也要保证同一订单只能获得一次业务执行效果。有状态哈希签名还应额外考虑索引消耗。

**HA 切换。** 先对每个物理成员做相同参数和上下文的能力探针，确认目标对象可用，再模拟断开一个成员。重建会话、重新定位密钥、独立验签并检查原业务序号。对必须经由某一特定硬件边界的任务，不能把全组能力的并集当作任一成员的保证。

**容量评估。** 分别测会话获取、设备排队、签名调用、结果验签与持久化。若平均每次占用一个会话 20 毫秒，目标每秒 400 次，仅按平均占用就需要约 8 个并发会话。这是 Little 定律的演算示例，实际还应保留尾延迟和单成员失效的余量。增加会话数是否能提高吞吐，必须由设备负载测试回答。

## 用同一份验收表对比两次固件升级

假设测试机在升级前可以用空上下文签署小消息，升级后也能完成相同操作。这样的冒烟测试容易漏掉业务真正依赖的差异。更有价值的做法是把申请单上的每一种业务用途变成一行，逐行录入升级前后实际观测。下表为待执行的设备验收示例，没有填入未经测量的结果。

| 测试对象 | 正向动作 | 必须保留的拒绝或异常证据 |
|---|---|---|
| 新建的审批密钥 | 非空上下文签署，另一库验证 | 验证端换上下文不能通过 |
| 受限的历史对象 | 读取允许公开的属性 | 未批准的密钥用途仍然不可用 |
| 已经备份的测试对象 | 在备用分区恢复，复核原公钥 | 缺失对象和恢复错误没有被吞掉 |
| 同一逻辑密钥的多个副本 | 每个成员单独完成挑战 | 某个成员不可用时能定位故障范围 |

特别注意“可退回旧固件”与“可由旧环境继续管理新对象”的区别。假设升级后第一天就创建并发放了新套件身份。即使设备支持某种软件回退，旧客户端也可能无法查找、使用或备份这些对象。上线顺序宜先验证目标对象能在预定备用环境中恢复，再开启新建身份，最后开放依赖该身份的业务入口。

验收记录还应区分软件返回的错误类别和底层原始返回码。应用可以把多种错误统一映射为“当前不能签署”，便于上层安全停机。运维侧仍要能区分机制缺失、模板不一致、对象消失与设备暂时离线，否则故障处理人员很容易反复重试一个永久不支持的请求。

## 复盘与思考

把接口支持、实际启用、业务授权、备份可恢复和合规结论分别记录。接入工程最有价值的交付，是一份可以在另一台指定设备上重复验证的对象清单和测试报告。

**问题一。开发机编译通过，运行环境找不到封装函数，首先查什么？**

比对运行时加载的客户端路径、接口版本、函数表与语言绑定。v3.2 头文件里声明了函数，并不意味着旧的函数表暴露了该入口。随后再查具体分区的机制和角色。

**问题二。两个节点都能签 44 档，是否说明 65 档可在 HA 下使用？**

还需要验证目标参数、相同对象、上下文、设备策略与故障切换。机制名相同无法覆盖这些差异。

**问题三。为什么本地 OpenSSL 到 Go 互验仍值得做？**

它把公钥编码、上下文长度和调用状态等问题从真实硬件排队、认证和网络故障中分离出来。等硬件可用后，保留相同输入和独立验证器，替换实际密码服务提供方，就能更容易确定哪一层发生了变化。

## 实验附件与参考资料

[第 08—15 章完整实验与运行记录](/files/pqc-advanced/pqc-advanced-labs-08-15.zip)。解压后先读 `labs2/README.md`。编译和执行入口为 `p11/run.sh`，检查标准头文件摘要后运行测试替身和独立验证进程。

- [Luna 实战 · 句柄](/posts/luna-hsm-handles/)。回读 slot、session、对象与句柄的生命周期。
- [OASIS PKCS #11 v3.2](https://docs.oasis-open.org/pkcs11/pkcs11-spec/v3.2/os/pkcs11-spec-v3.2-os.html)。2026-06-03 正式标准。第 6.67、6.68 节及操作状态规则。
- [OASIS v3.2 · pkcs11t.h](https://docs.oasis-open.org/pkcs11/pkcs11-spec/v3.2/os/include/pkcs11-v3.2/pkcs11t.h)。类型、属性常量、签名上下文结构体。
- [Luna Network HSM · Firmware 7.9.0](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/CRN/Luna/firmware/7-9-0.htm)。最低配套版本、机制与该版本包装限制。
- [Luna HSM Firmware 7.9.2](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/CRN/Luna/firmware/7-9-2.htm)。备份限制与版本说明。
- [Luna HSM Firmware 7.10.0](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/CRN/Luna/firmware/7-10-0.htm)。2026 年 11 月发布，备份分区差异和厂商性能描述。
- [Luna HSM Client 10.9.0](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/CRN/Luna/client/10-9-0.htm)。客户端配套能力及版本说明。
- [Luna · ML-DSA Programming Guide](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/extensions/pqc/ML-DSA_programming_guide.htm)。机制参数、密钥模板和外部代表值。
- [Luna · ML-KEM Programming Guide](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/extensions/pqc/ML-KEM_programming_guide.htm)。封装及解封装、对象模板。
- [Luna Network HSM 7 · SDK Reference](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/PDF_Network/SDK%20Reference.pdf)。PQC 章节、LMS/HSS 与 ML-DSA 备份示例。
- [Luna Backup HSM 7 Firmware 7.9.3](https://www.thalesdocs.com/gphsm/luna/7/docs/pci/Content/CRN/Luna/backup_b7xx/7-9-3.htm)。备份设备版本、受限恢复与克隆条件。
- [Entrust nShield · Security World 13.9.9](https://nshielddocs.entrust.com/security-world-docs/release-notes/release-notes.html)。该版说明中 v13.9 STS Release 5 的 nCipherKM JCE、固件与许可要求。
- [NIST CMVP · Validated Modules](https://csrc.nist.gov/projects/cryptographic-module-validation-program/validated-modules/search)。查找特定模块证书与安全策略的入口。
- [OpenSSL 3.5 EVP_SIGNATURE-ML-DSA](https://docs.openssl.org/3.5/man7/EVP_SIGNATURE-ML-DSA/)。对照上下文和代表值接口。
- [FIPS 204 · ML-DSA](https://csrc.nist.gov/pubs/fips/204/final)。正式标准，表 1、2 和第 5—7 节，发布页同时核对勘误。
- [FIPS 203 · ML-KEM](https://csrc.nist.gov/pubs/fips/203/final)。正式标准，表 2、3 和第 7、8 节，发布页同时核对勘误。
- [Go crypto/x509](https://pkg.go.dev/crypto/x509)。MarshalPKIXPublicKey 接受的类型。

---

[上一篇 · 13 传统签名与后量子签名的混合授权设计](/posts/pqc-advanced-13-hybrid-authorization/) · [返回总目录](/posts/pqc-advanced-guide/) · [下一篇 · 15 后量子冷钱包与离线签名系统](/posts/pqc-advanced-15-offline-signing/)
