---
title: "Luna HSM 03｜谁能动用一把私钥，读懂 Luna 的角色与多人认证"
date: 2026-12-19 23:56:55
updated: 2026-12-19 23:56:55
description: "梳理管理员与签名者的权限，判断 PED 多人认证能约束哪一步。"
categories: ["密码学与安全"]
tags: ["Luna HSM 实战指南", "HSM", "Thales Luna", "权限", "PED"]
content_type: article
disableNunjucks: true
---

[Luna HSM 实战指南](/posts/luna-hsm/)　/　第 03 篇，共 12 篇

三位保管人中有两位到场，分别拿出自己的 PED Key，完成了角色认证。两位保管人离开机房之后，签名服务又处理了十笔订单。系统是否违反了“双人控制”的要求？

答案取决于双人控制约束的是登录，还是每一笔具体交易。在 Luna 的权限设计里，这两件事可以相隔很远。

## 先分清谁在管理什么

登录整机、管理密码模块、管理应用分区和使用业务密钥是四类不同的工作。某个人即使能通过整机管理界面查看所有分区，也不能仅凭这项能力对其中一把私钥发起签名。

| 范围 | 角色 | 典型职责 |
|---|---|---|
| 整机 | admin / operator | 管理网络、客户端等整机资源，权限按账号配置 |
| 密码模块 | HSM SO（安全主管） | 配置全局策略，创建和管理分区 |
| 密码模块 | Auditor，AU | 配置和核查安全审计日志 |
| 应用分区 | Partition SO（分区主管），PO | 设置分区策略、克隆域，初始化 CO |
| 应用分区 | Crypto Officer，CO | 创建、修改、使用密钥，管理备份和 CU |
| 应用分区 | Crypto User，CU | 使用已有对象签名，只能创建公开对象 |
| V1 分区 | Limited Crypto Officer，LCO | 受限对象管理，与逐密钥授权有关 |

SO 指 Security Officer。V1 分区还涉及 Limited Crypto Officer 和逐密钥授权。具体使用哪种角色，应以当前分区版本、配置和官方权限表为准。

最容易忽略的一点是，**固定私钥签名与派生签名需要的权限集合不同**。固定签名通常只需查找并使用一把已经建好的私钥。派生签名会创建新的私钥对象，即使只保留几毫秒，也涉及私有对象的创建。

评估 CU 能否承担日常签名时，应拆开记录“找到已有私钥”“派生临时私钥”“使用子私钥”“销毁临时对象”的结果。某一步失败后直接把整个服务换成 CO，往往也把删除、备份等管理能力带进了日常调用环境。

## 两把 PED Key 同时出现时，发生了什么

Network A 系列采用口令认证，S 系列使用独立的 PED 设备进行多因素认证。法定人数认证可以把同一角色的认证秘密分给多位持有人。以三取二为例，满足人数才能完成这一角色的认证。

| 常用标签色 | 对应的秘密 | 用途 |
|---|---|---|
| 蓝色 | HSM SO 或 Partition SO | 各自范围的管理认证 |
| 黑色 / 灰色 | CO / CU 或 LCO | 分区操作认证 |
| 红色 | 克隆域秘密 | 控制可参与克隆的分区范围 |
| 白色 / 橙色 | Auditor / Remote PED Vector | 审计认证或远程 PED 连接 |

颜色便于人工识别，保管清册还要记录用途与归属。启用 Activation 后，HSM 可以缓存相应角色的 PED 认证秘密，后续登录可在满足条件时使用挑战口令。Auto-activation 进一步允许凭据缓存在文档规定的重启或短时断电场景下保留。即使不开启激活，一个有效登录也可能服务于多次调用。

![角色认证与逐笔审批分别提供证据，签名服务检查两项条件](/images/luna-hsm/03-authority.png)

要验证系统是否真正逐笔审批，可以做一个简单实验。批准订单 A，保留已经建立的会话，再提交一笔未批准、唯一编号不同的订单 B。检查 B 是否在进入密码接口之前就被拒绝。再把 B 的交易字节和 A 的审批记录拼在一起，验证绑定关系是否仍然成立。

如果有人能直接控制持有登录凭据的进程，仅在同一进程里放一个审批判断还不够。应把密钥调用权限收敛到独立受控的执行端，并明确谁有能力绕过它直接连接分区。逐密钥授权可以限制对某一对象的使用，其授权数据也需要独立管理。

## 能力、策略和密钥用途

设备具备某项能力，管理员可以按策略限制它，密钥还可以通过属性进一步收窄用途。要让一次调用成功，角色、机制、曲线、参数和对象用途都要匹配。

Luna 的 BIP32 与 SLIP-0010 扩展要求允许非 FIPS 算法。计划建立钱包分区时，先检查 HSM 策略 12，再检查适用版本上的分区策略 43。设备层限制更严格时，分区无法自行放宽。

| 作用范围 | 策略与变化 | 官方列出的影响 |
|---|---|---|
| HSM Policy 12 | 变更该策略 | 整机密码材料清零，所有分区销毁 |
| Partition Policy 43 | 从 0 改为 1 | 目标分区清零 |
| BIP32 / SLIP-0010 | 要求允许非 FIPS 算法 | 签名机制可用不代表派生可用 |

**策略变更可能销毁密钥。** 依赖上述变更的方案，应在写入真实密钥之前完成规划，并核实合规要求。对现有设备先做只读调查，不能通过来回切换策略探测功能。

回到开头的十笔订单，设备认证日志能帮助说明某个角色何时取得了使用权限。若还想证明每笔交易都经过两个人确认，就要分别拿出那十份与交易内容绑定的审批证据。

## 参考资料

- [Thales · 分区角色](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_partition/partition_roles/partition_roles.htm)
- [Thales · 模块角色](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_hsm/hsm_roles/hsm_roles.htm)
- [Thales · 激活与自动激活](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_partition/partition_roles/activation.htm)
- [Thales · PED 认证](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_hsm/PED_Auth/PED_Auth.htm)
- [Thales · 逐密钥授权](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_partition/Per_Key_Authorization.htm)
- [Thales · 设备能力与策略](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_hsm/policies/hsm_capabilities_and_policies.htm)
- [Thales · 分区能力与策略](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_partition/policies/partition_capabilities_and_policies.htm)
- [Thales · SLIP-0010 实现与限制](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/extensions/SLIP_10.htm)

---

[上一篇 · 从机架到插槽，Luna 客户端怎样找到分区](/posts/luna-hsm-connection/)　·　[系列目录](/posts/luna-hsm/)　·　[下一篇 · 句柄 102 还能用吗，理解 PKCS#11 的对象与会话](/posts/luna-hsm-handles/)
