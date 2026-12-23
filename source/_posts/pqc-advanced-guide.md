---
title: "后量子密码学进阶与钱包工程实战"
date: 2026-12-21 00:24:00
updated: 2026-12-24 00:19:00
slug: "pqc-advanced-guide"
description: "从参数与互操作实验出发，用 27 章串联密钥管理、链上授权和企业迁移，附四组实验与迁移模板。"
categories: ["密码学与安全"]
tags: ["后量子密码学", "后量子密码学进阶", "钱包工程", "密码敏捷性"]
pqc_advanced_order: 0
---

把钱包签名换成一种新算法，需要改多少地方？只盯着签名服务，很容易先改一个函数，再把数据库里的签名字段扩到几千字节。第一次在离线设备上恢复密钥，才发现两个库给“私钥”的定义不同。第一次提交智能账户交易，又会遇到另一个问题，程序能验证新的审批，网络仍可能要求原有的交易签名。

这套手册沿着一笔数字资产操作的生命周期展开。**先搞清楚算法交付了哪些字节，再追踪谁有权使用密钥、谁最终接受授权，以及旧路径如何真正失效。** 全系列四部分共 27 章，各章都附有实验或配套案例。

![四部分学习路线与各自的验证目标。](/images/pqc-advanced/00-reading-path.svg)

## 开始之前

[后量子密码学学习手册](/reading/pqc/)已经解释过格、多项式环、KEM 和签名的基本流程，演示过混合 TLS 及 Go 与 OpenSSL 的签名互验。这里不再从量子比特或 LWE 的第一条等式讲起。若有前提生疏，可以按需回读。

| 需要补足的前提 | 回读入口 | 读完应能回答 |
|---|---|---|
| 算法迁移为什么有先后之分 | [量子计算专题](/reading/quantum/) | 长期保密与未来授权面临的时间窗口有何不同 |
| 模块格、签名和密钥建立 | [学习手册第 02—06 章](/reading/pqc/) | 哪些字节可以传输，哪些必须保密 |
| 句柄和设备恢复 | [Luna HSM 实战指南](/reading/luna-hsm/) | 找到对象与恢复权限有何区别 |
| 公链中实际执行授权的层次 | [三条公链的迁移进展](/posts/pqc-btc-eth-sol-2026-12/) | 应用、原生交易和共识如何分别升级 |

## 三条学习路线

**负责签名服务与 HSM。** 先读 01、06、07，对同一份设备验收记录分别回答恢复材料、不可回退状态和并发测量三个问题。随后衔接 11、14、15、24、26。阶段成果是一份能交给另一位工程师独立复跑的恢复清单。

**负责多链钱包、MPC 与资产托管。** 先读 01、02、03。给同一笔双人审批分别做公钥预登记和随包携带的预算，再检查授权组合中是否有遗漏的旧验证路径。随后衔接 08—13、16—21。阶段成果是一张从签名者到最终验证者的权限表。

**负责通信和基础设施迁移。** 先读 04、05，再对照 03、07。做一份能识别套件版本、密钥表示和共享秘密长度的兼容表。随后衔接 22—27。阶段成果是一份写明历史读取、新旧切换和停止旧写入条件的迁移计划。

## 全系列目录

### 第一部分-核心算法进阶

已收录全文与实验。

| 序号 | 章节 | 本章目标 |
|---|---|---|
| 01 | [ML-DSA-44、65、87 的参数与工程实现](/posts/pqc-advanced-01-ml-dsa/) | 拆解三档签名编码，用 Go 从种子恢复密钥，核对普通签名与外部消息代表值。 |
| 02 | [Falcon-512 与 Falcon-1024 原理及工程实践](/posts/pqc-advanced-02-falcon/) | 从短向量重建解释 666 字节的由来，再用旧 Falcon 验签器检查等长的 FN-DSA 预览样本。 |
| 03 | [ML-DSA、Falcon、SLH-DSA 全面对比](/posts/pqc-advanced-03-signature-comparison/) | 用两份审批、一批固件和一枚恢复根，比较签名尺寸、验签次数、分片预算与混合授权。 |
| 04 | [ML-KEM-512、768、1024 的工程选型](/posts/pqc-advanced-04-ml-kem/) | 推导三档公钥与密文长度，实测 OpenSSL 封装、Go 解封装和消息认证边界。 |
| 05 | [HQC 与编码密码的原理及应用](/posts/pqc-advanced-05-hqc/) | 从两层纠错码推导密文长度，比较项目 v5.1 与历史实现的密钥表示和输出。 |
| 06 | [XMSS、LMS、SLH-DSA 的应用与状态管理](/posts/pqc-advanced-06-hash-signatures/) | 用 Java 消耗真实叶号，再用计数模型演练预留、旧主切换和耗尽。 |
| 07 | [后量子密码算法性能基准测试](/posts/pqc-advanced-07-benchmarks/) | 复算 13 种配置的 2,469 条原生记录和五轮 Go 基准，把测量结果转换为服务容量问题。 |

### 第二部分-钱包与密钥管理

已收录全文与实验。建议先从 08 确定保护边界，再按实际问题选择派生与恢复、成员审批、硬件或离线传输。

| 序号 | 章节 | 本章目标 |
|---|---|---|
| 08 | [后量子钱包的整体架构设计](/posts/pqc-advanced-08-wallet-architecture/) | 以一笔测试出款区分内部审批、账户授权和网络执行，观察 32 次并发提交如何只消费一次。 |
| 09 | [后量子密码与助记词、HD 钱包、密钥派生](/posts/pqc-advanced-09-hd-wallets/) | 分开验证 BIP39 口令转换和私有派生路径，设计无公开派生能力时的地址分配与恢复流程。 |
| 10 | [后量子地址格式、公钥编码与账户模型](/posts/pqc-advanced-10-address-encoding/) | 从三类链上账户出发，为实验地址规定唯一编码，验证网络、算法、用途及完整公钥的绑定。 |
| 11 | [后量子私钥的存储、备份、恢复与轮换](/posts/pqc-advanced-11-key-lifecycle/) | 用密封种子、公钥见证和最低代际识别可解密却不能继续使用的备份。 |
| 12 | [Threshold ML-DSA 与后量子 MPC 的研究进展](/posts/pqc-advanced-12-threshold-ml-dsa/) | 对照三项门限研究，让独立标准库验证九份签名，分开计算协议消息与最终输出。 |
| 13 | [传统签名与后量子签名的混合授权设计](/posts/pqc-advanced-13-hybrid-authorization/) | 比较逐人双签与两侧分别计票，穷举四个签名位置，并验证成员轮换对在途订单的影响。 |
| 14 | [Luna HSM、PKCS#11 与后量子密码集成](/posts/pqc-advanced-14-luna-pkcs11/) | 核对 PKCS #11 v3.2、Luna 固件与备份条件，用模拟接口完成 OpenSSL 到 Go 的真实签名互验。 |
| 15 | [后量子冷钱包与离线签名系统](/posts/pqc-advanced-15-offline-signing/) | 让 213 字节请求和九帧签名回执经过真实图像编解码，分别检查分片、意图和一次性执行。 |

### 第三部分-公链与区块链应用

[查看公链迁移状态核对表](#公链迁移状态核对表) · 2026 年 12 月 22 日

已收录全文与实验。先选一条链追踪付款权限，再沿共识、证明与跨链交付检查结算依据。

| 序号 | 章节 | 本章目标 |
|---|---|---|
| 16 | [Bitcoin 后量子地址与资产迁移方案](/posts/pqc-advanced-16-bitcoin/) | 从四笔 UTXO 推导迁移顺序，实测 Taproot 花费与控制块长度，区分 P2MR、签名提案和主网规则。 |
| 17 | [Ethereum 账户抽象与后量子智能账户](/posts/pqc-advanced-17-ethereum/) | 串联账户权限、用户操作和外层交易，用 Go 与 ethers 交叉校验摘要及双签 ABI 成本。 |
| 18 | [Solana 后量子交易与多签钱包实践](/posts/pqc-advanced-18-solana/) | 区分金库审批与原生签名，复算带类型签名者地址，拆出 3,890 字节的提案交易。 |
| 19 | [后量子密码与区块链共识、验证者签名](/posts/pqc-advanced-19-consensus/) | 重组一张三片投票，复算两期权益并验证缺失一期证明时的报告边界。 |
| 20 | [后量子密码与零知识证明、区块链扩容](/posts/pqc-advanced-20-zk-scaling/) | 用一份可验证的 Groth16 证明区分计算、外部授权和可用性，追踪递归与结算依赖。 |
| 21 | [跨链桥、预言机及多链托管的抗量子迁移](/posts/pqc-advanced-21-bridges-oracles/) | 把锁仓事件、见证轮换、报价精度和目标链履约串成一次可复查的并发实验。 |

### 第四部分-企业级工程实践

[查看企业工程状态核对表](#企业工程状态核对表) · 2026 年 12 月 22 日

把前面得到的验签能力带到证书、传输、固件和真实的迁移决策中。

| 序号 | 章节 | 本章目标 |
|---|---|---|
| 22 | [后量子 PKI、X.509 与数字证书体系](/posts/pqc-advanced-22-pki-x509/) | 从一条三层证书链分清主体与签发者的算法，复验名称、用途、路径和换根顺序。 |
| 23 | [后量子 TLS、SSH、VPN 与服务间通信](/posts/pqc-advanced-23-secure-transport/) | 用三组双向 TLS 和两组 SSH 拆分协商与认证开销，再设计 IPsec 联调。 |
| 24 | [后量子代码签名、固件签名与安全启动](/posts/pqc-advanced-24-secure-boot/) | 从发布清单到试启动，验证双签、镜像完整性、失败恢复与信任根更替。 |
| 25 | [Go、Java、Rust、OpenSSL 后量子密码开发实践](/posts/pqc-advanced-25-developer-toolchains/) | 固定十七字节消息与公钥容器，跑通四端 ML-DSA-44 的十六组双向判定。 |
| 26 | [后量子密码测试向量、互操作与合规验证](/posts/pqc-advanced-26-conformance/) | 复核四十五条公开验签样本，区分回归、互操作、算法验证与模块验证。 |
| 27 | [企业级密码敏捷性与后量子迁移实施方案](/posts/pqc-advanced-27-enterprise-migration/) | 沿一笔在途订单推进双签切换，处理重签、并发消费、灾备恢复和旧权限退出。 |

## 第一部分的动手顺序

先解压文末的实验附件，在 `labs` 目录读说明。已有 Python 3.12 的机器无需第三方库就能复算存档。若要重新生成密钥并运行 Go 核心测试，使用 Go 1.27.5。

```bash
python3 report.py results
go test -count=1 -v .
```

| 待验证的问题 | 实验入口 | 应观察到的证据 |
|---|---|---|
| 种子恢复和外部消息代表值 | `sign_test.go` | 恢复后公钥相同，错误上下文被拒绝 |
| 旧 Falcon 与预览版的边界 | `compare.py` 与 `fnpreview` | 两组样本自验成功，旧 padded 拒绝 |
| 是否真的要求两种签名 | `TestHybrid` | 缺签、混用版本与代际错配均失败 |
| 两个实现能否建立同一秘密 | `interop_test.go` | OpenSSL 封装，Go 解封装并比对 |
| 旧 HQC 能否凭密文长度识别 | `compare.py` 与 `native/probe.c` | 密文等长，密钥与输出语义不同 |
| 恢复后能否继续签发 | `Stateful.java` 与 `ledger.py` | 真实叶号和单独的故障模型各有记录 |
| 性能数据能否独立复算 | `results` 与 `report.py` | 两组实测统计分开，传输模型单列 |

实验全部使用临时生成的测试密钥，无需提供钱包、助记词、真实资产或生产 HSM。各章的性能值来自同一批存档，帧净载荷、订单速率、设备总数等均为模型假设。

## 怎样读一项仍在变化的结论

截至 2026 年 12 月 20 日，FIPS 203、204、205 已正式发布。Falcon 已入选，FN-DSA 的 FIPS 206 仍在制定。HQC 已入选，第一部分对照的是项目规范 v5.1。对于有状态签名，RFC 描述的算法与 SP 800-208 的运行要求要分开阅读。一个实现通过自测，也不等于取得正式模块验证。

多算法地址、后量子 HD 钱包和门限签名应逐项核对规范、公开实现和部署证据。评估公链功能时，同样要保留提案版本、执行环境与生效范围。阅读时区分标准发布、软件支持、隔离实验和生产启用。

学完第一部分，可以用一道综合题自检。给定两名审批人、一台可以恢复的离线设备和一条有长度上限的回传链路，写出要保留的密钥材料、验证者实际检查的字节、最坏情况下的回执预算和系统必须停签的条件。四项都能给出可验证的依据，才适合继续讨论钱包架构。

## 第二部分的联合演练

把收款目标和审批成员分开登记。先读 09—11，运行 `TestJourney`，从一条固定路径恢复成员 A，用另一把独立公钥核对收款地址。接着读 13，查看为什么更换没有投票的成员 B 仍可能让 A 与 C 的旧票失效。最后读 14、15，列出同一流程搬上硬件和离线设备后还需要哪些证据。

若要把这条流程扩展为门限签名，先阅读 12。对照 `results/threshold.txt` 和 `results/go.txt`，分别计算交互协议的数据量与最终回执的数据量。两组实验的信任模型和运行边界不同，不能用九帧最终回执推断一次多方签署的扫码成本。

## 第三部分的联合演练

选择一笔模拟调拨做两遍评审。第一遍从 16、17、18 选对应网络，标注谁能移动资产、交易如何编码、手续费由谁承担、广播后用什么标识对账。第二遍读 19—21，让源链的证明晚到一期、付款凭证换一次名册，再让目标端回执丢失。分别写出哪些事实还能确认、哪些业务操作必须暂停。

| 方向 | 阅读顺序 | 可交付的练习 |
|---|---|---|
| 多链交易构建 | 10、15、16—18 | 收款身份、签名对象、单位、手续费和找零验收表 |
| 结算与风险 | 19、20、21 | 区块、证明、数据恢复和跨链消费的证据链 |
| 签名基础设施 | 11、13、14、19、21 | 密钥轮换时在途订单、历史名册与防回退演练 |

## 第四部分的联合演练

选一台虚构的离线签名设备，假设它上次开机时只有旧根。先用 22、23 回答谁有权把更新送进来、当前握手实际保护了哪一段。接着读 24，在试启动时中断更新，核对还能启动哪个镜像。读 25、26，把同一份消息交给四种实现，用一条公开向量确认上下文没有在语言边界丢失。

最后用 27 的三份模板完成一次桌面演练。假设新策略已经启用，旧离线机交回一份审批，备用站却只有昨天的订单快照。请分别列出可以复用的证据、必须重新取得的授权和不能重复执行的业务结果。至此再回到 08 的架构图，逐条标出执行这些判断的组件。

## 公链迁移状态核对表

本表对应第三部分，核对日为 2026 年 12 月 22 日。用它复核旧文章时先确认目标网络、规范版本、已激活规则和具体账户。表中所说的上线来自公开资料，不表示实验曾连接相应网络。所有实验均为本地测试。

| 方案与一手入口 | 当日能确认的范围 | 再次评审时需要什么证据 |
|---|---|---|
| [BIP141](https://bips.dev/141/) · [Taproot](https://bips.dev/341/) · [Tapscript](https://bips.dev/342/) | 既有主网规则，用于体积与脚本验证基线 | 核对节点策略、脚本类型及签名哈希模式 |
| [P2MR](https://bips.dev/360/) · [退出时间表](https://bips.dev/361/) | 规范草案与信息类提案，不能给出主网截止日期 | 分别查共识变更、激活点和钱包支持 |
| [分类草案](https://github.com/duncan0k/pubkey-exposure-classification/blob/main/bip-0362.md) · [SHRINCS](https://github.com/bitcoin/bips/pull/2407) · [Signet](https://shrincsnet.com/) | 作者分类稿、签名提案评审与单独实验网络 | 核对 PR、版本、网络参数和被验证的操作 |
| [ERC-1271](https://eips.ethereum.org/EIPS/eip-1271) · [ERC-4337](https://eips.ethereum.org/EIPS/eip-4337) · [EIP-7702](https://eips.ethereum.org/EIPS/eip-7702) | 合约验签、用户操作和已有账户委托各有权限边界 | 检查链、EntryPoint 版本、被委托代码及升级和恢复权限 |
| [8141](https://eips.ethereum.org/EIPS/eip-8141) · [7851](https://eips.ethereum.org/EIPS/eip-7851) · [8151](https://eips.ethereum.org/EIPS/eip-8151) · [8565](https://eips.ethereum.org/EIPS/eip-8565) · [版本记录](https://pq.ethereum.org/briefs/eip8565/) | 草案、升级计划与开发网分别记录。12 月 21 日 VOUCH 已单列 | 对比联合开发网使用的旧版与部署前规范 |
| [登记](https://pq.ethereum.org/briefs/eip8483/) · [Orbit](https://pq.ethereum.org/briefs/pq-orbit/) · [Gasper](https://pq.ethereum.org/briefs/eip8530/) | 登记与 Orbit 有开发网进展，PQ Gasper 是另一条提案路径 | 分别核对密钥登记、投票规则、聚合实现和分叉生效条件 |
| [聚合](https://pq.ethereum.org/briefs/eip8288/) · [LeanDA](https://pq.ethereum.org/briefs/eip8479/) · [leanVM](https://pq.ethereum.org/briefs/leanvm/) | 证明帧不等于递归聚合，数据可用性另有方案 | 核对外层验证器、公开输入和批次数据的恢复条件 |
| [基金会公告](https://solana.com/news/solana-accelerates-post-quantum-roadmap-to-february-including-consensus) · [SIMD-0385](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0385-transaction-v1.md) | 公告记录 Squads 主网应用与 v1，范围不延伸到原生 v2 | 查目标程序、金库配置和部署版本 |
| [0742](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0742-increase-txv1-size-limit.md) · [0759](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0759-typed-transaction-signers.md) · [合入记录](https://github.com/solana-foundation/solana-improvement-documents/pull/759) · [升级说明](https://solana.com/upgrades/post-quantum-transaction-signing) · [Edgenet](https://edgenet.solana.com/) | 所读提案文本为 Draft 和 Idea。v2 存在专用集群，主网日期是目标 | 按集群检查版本、尺寸限制、费用、交易标识和索引器支持 |
| [评审页](https://github.com/solana-foundation/solana-improvement-documents/pull/772) · [固定提交](https://raw.githubusercontent.com/AshwinSekar/solana-improvement-documents/b2008b0bed42c6287f2eb4270df25211b48d83f1/proposals/0772-post-quantum-consensus-safety.md) | SIMD-0772 草案，实验采用 b2008b0 的三片投票和两期规则 | 复核最终文稿、门控时点、来源身份与连续证明 |
| [VAA](https://docs.wormhole.com/protocol/infrastructure/vaas/) · [Guardians](https://docs.wormhole.com/protocol/infrastructure/guardians/) | 现有见证消息设计，用于说明源链最终性与事件索引 | 复核源链一致性级别、消息验证合约和名册有效期 |
| [报价](https://docs.chain.link/data-feeds/overview) · [数据接口](https://docs.chain.link/data-feeds/api-reference) · [排序器](https://docs.chain.link/data-feeds/l2-sequencer-feeds) | 现有产品接口，用于区分时效、精度与可用性 | 核查各网络的代理地址、资产方向、心跳和恢复等待期 |

### 容易随时间失效的假设

- 规范站和开发仓库的默认分支可能变化。本批不把提案编号、合入状态、客户端实现和主网激活视为同一件事。SIMD-0772 特别保留针对本次实验的不可变提交链接。
- 第 16 章的大签名见证是预期失败样本。第 17 章使用自定义双签容器。第 18 章固定消息的零资源掩码只用于布局核算。第 19 章的名册和历史由测试程序给出。第 20 章的证明没有包含 ML-DSA 验签。第 21 章的付款、见证和报价全部使用自定义类型。
- 下次更新时应当保留本次日期和实验记录，新增一份按目标软件版本、网络和激活区块区分的验证记录。只更新路线图日期不足以证明功能已经交付。

## 企业工程状态核对表

本表按 2026 年 12 月 22 日的资料区分协议状态和测试证据。使用时补上本单位的系统版本、责任人、证据和下次复核时间。草案入口随发布进度更新，复查时应先比对正文所读的版本。

| 用途与依据 | 可以确认 | 尚须独立确认 |
|---|---|---|
| [RFC 9881 · X.509 与 ML-DSA](https://www.rfc-editor.org/rfc/rfc9881.html)、[RFC 9909 · X.509 与 SLH-DSA](https://www.rfc-editor.org/rfc/rfc9909.html)、[RFC 9935 · X.509 与 ML-KEM](https://www.rfc-editor.org/rfc/rfc9935.html) | 已有 X.509 算法标识及编码规则 | 终端解析、链选择、用途与吊销。实验只签发 ML-DSA 体系的后量子证书 |
| [RFC 10073 · Composite ML-DSA](https://www.rfc-editor.org/rfc/rfc10073.html)、[RFC 10082 · Composite ML-DSA in CMS](https://www.rfc-editor.org/rfc/rfc10082.html) | X.509 和 CMS 的指定复合方案已有 RFC | 固件实验使用自定义两份签名，没有实现复合算法容器 |
| [RFC 9846 · TLS 1.3](https://www.rfc-editor.org/rfc/rfc9846.html)、[RFC 10024 · TLS 1.3 混合密钥协商](https://www.rfc-editor.org/rfc/rfc10024.html) | TLS 协议和混合交换已有 RFC，本地验证了一组混合交换 | 生产恢复模式、硬件卸载、代理分段和旧客户端 |
| [IETF · Use of ML-DSA in TLS 1.3](https://datatracker.ietf.org/doc/draft-ietf-tls-mldsa/) | 核对版本 06，Internet-Draft。本地 Go 双端完成 ML-DSA 身份认证 | 与目标网关及其他实现的互通，最终发布状态 |
| [RFC 10042 · SSH 混合密钥交换](https://www.rfc-editor.org/rfc/rfc10042.html)、[SSH Support of ML-DSA](https://datatracker.ietf.org/doc/draft-sfluhrer-ssh-mldsa/) | 混合交换已有 RFC。身份算法参照个人草案 08，实测为 Go 双端 | 目标 OpenSSH 主机、用户凭据、跳板机和令牌 |
| [RFC 9370 · Multiple Key Exchanges in IKEv2](https://www.rfc-editor.org/rfc/rfc9370.html)、[IETF · ML-KEM in IKEv2](https://datatracker.ietf.org/doc/draft-ietf-ipsecme-ikev2-mlkem/) | 多次交换框架已有 RFC，ML-KEM 具体接入查第 09 版文稿 | 需要实搭 IPsec，验证初建、重协商、分片与切换 |
| [NIST SP 800-193](https://csrc.nist.gov/pubs/sp/800/193/final)、[RFC 9124 · Manifest Information Model](https://www.rfc-editor.org/rfc/rfc9124.html)、[The Update Framework · Specification](https://theupdateframework.github.io/specification/latest/) | 平台韧性指南、清单信息模型与项目规范 | 设备信任根、计数存储、恢复介质和断电测试 |
| [FIPS 204 · ML-DSA](https://csrc.nist.gov/pubs/fips/204/final)、[NIST · ACVP-Server](https://github.com/usnistgov/ACVP-Server) | 正式算法标准和公开测试数据。45 例 external pure 验签回归 | 全部模式、认证申请、当前实现及操作环境范围 |
| [NIST · CAVP](https://csrc.nist.gov/projects/cryptographic-algorithm-validation-program)、[NIST CMVP · Validated Modules](https://csrc.nist.gov/projects/cryptographic-module-validation-program/validated-modules/search) | 算法与模块验证各有依据 | 逐项比对证书、状态、安全策略、运行环境和批准服务 |
| [NIST IR 8547 · Final](https://csrc.nist.gov/pubs/ir/8547/final)、[UK NCSC · PQC Migration Timelines](https://www.ncsc.gov.uk/guidance/pqc-migration-timelines) | 正式过渡报告与英国指导节点 | 适用辖区、组织义务、客户承诺和业务特定截止日 |

### 一条可以复用的验收记录

先固定用途、双方实现和输入，再记录实际协商或验签判定。最后补上该结果无法推出的结论。[第四批实验包](/files/pqc-advanced/pqc-advanced-labs-22-27.zip)的 `labs4/templates/` 目录提供密码资产清单（`inventory.csv`）、切换演练检查表（`cutover.md`）和验证证据记录表（`evidence.csv`）。测试密钥与公开样本只用于功能验证。

## 实验附件与参考资料

[下载第 22—27 章实验包](/files/pqc-advanced/pqc-advanced-labs-22-27.zip)。`labs4/README.md` 提供双向认证、固件、四端互验、公开向量与切换测试的运行方法，另附盘点与验收模板。

[下载第 16—21 章实验包](/files/pqc-advanced/pqc-advanced-labs-16-21.zip)。先读 `labs3/README.md`，用 Go 运行六项本地测试，其中两项还需要 Node.js 交叉验证。

[下载第 08—15 章实验包](/files/pqc-advanced/pqc-advanced-labs-08-15.zip)，从 `labs2/README.md` 开始。Go、Python、C 和研究原型的运行条件各自列明。

[下载第 01—07 章实验包](/files/pqc-advanced/pqc-advanced-labs-01-07.zip)，环境、运行命令、样本与限制见 `labs/README.md`。

- [NIST 后量子标准化主流程](https://csrc.nist.gov/projects/post-quantum-cryptography/post-quantum-cryptography-standardization)。入选与制定状态，区别于正式发布。
- [后量子密码学学习手册](/reading/pqc/)。前置原理、混合 TLS 与签名互验。
- [量子计算专题](/reading/quantum/)。量子计算基础与威胁模型。
- [Luna HSM 实战指南](/reading/luna-hsm/)。设备和存量钱包恢复。
- [BTC、ETH、SOL 的抗量子迁移走到了哪一步？](/posts/pqc-btc-eth-sol-2026-12/)。关联文章，应用、交易和共识。

---

[全系列目录](#全系列目录) · [下一篇 · 01 ML-DSA-44、65、87 的参数与工程实现](/posts/pqc-advanced-01-ml-dsa/)
