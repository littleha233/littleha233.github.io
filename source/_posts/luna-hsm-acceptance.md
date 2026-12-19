---
title: "Luna HSM 12｜怎样验收一套 HSM 钱包签名系统"
date: 2026-12-19 23:56:46
updated: 2026-12-19 23:56:46
description: "将单签和派生签名拆成可复现的用例，识别软件验证与实机验证的边界。"
categories: ["密码学与安全"]
tags: ["Luna HSM 实战指南", "HSM", "Thales Luna", "测试", "上线验收"]
content_type: article
disableNunjucks: true
---

[Luna HSM 实战指南](/posts/luna-hsm/)　/　第 12 篇，共 12 篇

“已经接通 HSM”可能只表示客户端能列出插槽，也可能表示系统已经在一次设备故障后恢复了原地址的签名能力。二者之间还隔着密钥身份、协议兼容性、权限、异常处理和恢复演练。

一份可复查的验收报告，应当让后来者清楚地知道在哪个环境、用哪把测试密钥、签了什么、谁验证了结果。

## 第一步，记录环境

记录设备型号、整机软件、密码固件、客户端库版本与路径、分区版本、角色、认证方式、有效策略和是否通过 HA 虚拟插槽访问。测试记录中的设备标识需要脱敏，同时保留内部可追溯的对应关系。

在正确的 LunaCM 上下文中，`slot list` 用于发现目标，`partition showinfo` 用于核对当前分区，`partition showpolicies -verbose` 帮助检查限制条件，`partition showmechanism` 给出机制清单。将输出与版本对应，记录日期。列出某个机制只说明它值得继续测试。

## 第二步，分别验收两条签名流程

固定私钥签名在建钥阶段登记公钥和标识。日常请求选择目标对象，提交已核对的内容，使用登记公钥验签。派生签名多出父节点选择、相对路径校验、子公钥核对和临时对象清理。

| 核对项 | 固定私钥 | 按路径派生 |
|---|---|---|
| 长期保存 | 业务私钥对象 | 约定的种子或扩展根对象 |
| 业务登记 | 分区、密钥标识、预期公钥 | 另加派生规则、根版本和相对路径 |
| 签名前 | 精确定位并确认密钥身份 | 派生子密钥，核对实际子公钥 |
| 签名后 | 验签并释放操作资源 | 另需清理所有临时子对象 |
| 灾备演练 | 恢复后用原公钥验新签名 | 跨多个路径复现地址并验签 |

如果系统选择长期保留一部分派生子密钥，就要给这些持久对象单独设定保留和备份规则。不能同时把它们当作“随会话消失”的临时对象。若策略规定根密钥只允许派生、末级只允许签名，应对两条反向操作执行拒绝测试，保存实际返回码。

## 第三步，让错误真的发生一次

只在隔离实验环境执行受控用例。以下测试无需对真实资产转账，也无需在生产设备上切换策略。

| 用例 | 构造方法 | 通过条件 |
| --- | --- | --- |
| 标识歧义 | 同一作用域存在两把相同 ID 的私钥 | 拒绝选择，不取第一把 |
| 授权错配 | 批准账户 A 的请求，替换成账户 B 的路径 | 设备调用前拒绝 |
| 协议错配 | 修改链 ID 或遗漏交易类型字节 | 与预期摘要或发送方不匹配 |
| 并发注销 | 观察另一会话注销的影响 | 失效资源被识别，其他请求不误用旧句柄 |
| 调用超时 | 模拟已提交后响应丢失 | 进入待核对状态，不会自动重复签名 |
| 成员不可用 | 隔离一个测试成员并发起新挑战 | 可用成员签名，原公钥验签成功 |
| 独立恢复 | 仅凭受控备份和登记材料重建 | 原设备不可访问时仍可验证历史地址 |

不同固件与客户端对相似错误可能有不同的返回顺序，所以验收标准首先约束结果和副作用，再记录具体错误码。

## 第四步，给证据标明范围

本系列配套实验在 Linux 软件环境完成了三组验证。

- SoftHSM 2.6.1 上，Go 通过 cgo 调用 C 与 PKCS#11。P-256 令牌密钥重新登录后可查找并签名，错误 ID 和重复 ID 能被识别，错误消息及短签名被拒绝。
- 以太坊测试交易能够从九个字段复算摘要，从原始签名恢复发送方，编码结果与 `eth-account` 交叉核对一致。
- 公开向量中的三个 secp256k1 公钥和三个 Ed25519 公钥均能复算。固定 Solana 消息可验签，改动消息、改传摘要和传入整笔交易均未通过。

以上三组结果分别证明接口调用、交易编码和公开向量在实验条件下成立。Luna 的实际角色授权、双句柄扩展、派生 Ed25519 子密钥直接签名、PED、HA、备份恢复和审计覆盖仍需由目标设备提供证据。

## 出现未知结果时谁决定下一步

设想一笔订单已经审批，主节点失联，备用节点可以正常服务。此时恢复签名能力并不等于可以立刻重签。先核对旧调用是否已返回、签名是否已保存、交易是否已广播，以及原审批是否还有效。如果仍没有确定答案，应保留原尝试记录并走明确的异常处理流程。

一套钱包系统最终要经得起三个追问。密码模块用的是哪把密钥，应用提交的是哪份内容，出现故障后还能否用独立证据说明前两项。设备可以替应用保守私钥，系统仍要为每一次使用这把私钥的决定负责。

## 配套实验

[下载配套实验（ZIP）](/files/luna-hsm/luna-hsm-examples.zip)

- 实验步骤与预期结果　`README.md`

## 参考资料

- [Thales · Luna Network HSM 7 文档总览](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/Home_Luna.htm)
- [Thales · 机制命令](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/lunacm/commands/partition/partition_showmechanism.htm)
- [Thales · 分区策略查询](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/lunacm/commands/partition/partition_showpolicies.htm)
- [Thales · 插槽列表](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/lunacm/commands/slot/slot_list.htm)
- [Thales · LunaSH 设备命令](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/lunash/commands/hsm/hsm.htm)
- [OASIS · PKCS#11 3.1 标准](https://docs.oasis-open.org/pkcs11/pkcs11-spec/v3.1/os/pkcs11-spec-v3.1-os.html)
- [Thales · BIP32 机制与接口](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/extensions/BIP32.htm)
- [Thales · SLIP-0010 实现与限制](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/extensions/SLIP_10.htm)
- [Thales · CKM_EDDSA](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/mechanisms/CKM_EDDSA.htm)

---

[上一篇 · 从链上一笔转账，能追溯到哪一次审批](/posts/luna-hsm-audit/)　·　[系列目录](/posts/luna-hsm/)
