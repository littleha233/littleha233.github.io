---
title: "Luna HSM 10｜有了两台 HSM，为什么还要做恢复演练"
date: 2026-12-19 23:56:48
updated: 2026-12-19 23:56:48
description: "比较克隆、封装、SKS 与高可用，从一个旧地址倒推恢复材料。"
categories: ["密码学与安全"]
tags: ["Luna HSM 实战指南", "HSM", "Thales Luna", "高可用", "备份"]
content_type: article
disableNunjucks: true
---

[Luna HSM 实战指南](/posts/luna-hsm/)　/　第 10 篇，共 12 篇

两台设备组成了高可用组。一台断电，另一台继续签名。几天后运维人员误删了一把私钥，第二台设备上的同一把密钥也消失了。

这两个现象可以同时发生。高可用组需要让多个成员保持一致，删除也可能是一次应当同步的状态变更。要找回昨天的对象，仍然需要一个独立保留的恢复点。

## 从一个旧地址倒推

设想一年后只剩一台全新的兼容设备。业务方发来一个曾经收款的地址，要求证明钱包仍能动用它。恢复工作涉及以下几类信息。

| 对象或信息 | 恢复演练中需确认的内容 |
|---|---|
| 密码对象 | 可恢复的持久私钥、种子或扩展根对象，按设计选取 |
| 认证与域 | 授权角色、域秘密、PED 法定人数及保管人可用 |
| 钱包元数据 | 算法、派生规则、根版本、路径、地址索引和预期公钥 |
| 外部 SKS | 对应 SMK、对象密文、版本与完整性记录均可获得 |

如果仅恢复出账户级扩展私钥，它能负责该账户下面允许的路径，不能承诺恢复整棵树的其他分支。备份清单要明确它覆盖哪些历史钱包。地址分配记录也很重要，恢复密钥却丢失索引分配表，可能导致重复分配或遗漏旧地址。

## 不可导出为什么还可以备份

PKCS#11 的 Wrap 使用封装密钥保护目标密钥，能否执行取决于可导出属性、封装密钥用途和策略。Luna Cloning 则在允许的设备或分区间使用受控协议复制对象。克隆需要匹配的克隆域秘密，还要满足策略、版本与协议要求。两个分区恰好使用相同名称或相同登录口令，并不能证明共享了这个域。

对传统 V0 分区，策略 0 和 1 分别涉及私钥克隆与私钥封装导出，两者互斥。设备级策略也可能进一步限制操作。把 `CKA_EXTRACTABLE` 设为假能够限制标准封装导出，但不能只靠这一个属性判断设备间受控备份是否可用。

密码认证环境需要保护域秘密，多因素认证环境则要把相应的红色域钥匙和必要的保管人纳入计划。若备份设备保存完好，而激活恢复所需的人或凭据已不可获得，同样会失去恢复能力。

## V1 分区多了一把主密钥

V1 的 Scalable Key Storage（SKS）允许模块把对象保护为密文存放在外部。使用时，兼容分区依靠对应的 SKS Master Key（SMK）处理这些对象。它与钱包里的 HD 主密钥处在两个层次。

![SKS 主密钥和对象密文共同决定能否取回钱包根，再按登记信息复现地址](/images/luna-hsm/10-recovery.png)

如果钱包的扩展根以外部 SKS 密文保存，那么只恢复 SMK 没有对应密文，拿不回这个根。只有对象密文却缺失相应的 SMK，也无法按该路径恢复。密文的标识、版本和完整性记录需要与备份点对应。

Thales 对一种连接方式有特别说明。Backup HSM 直接连接到 Network HSM 整机时，对 V1 分区通过该路径只能备份或恢复 SMK。不能把“备份操作成功”直接读成“所有外部对象均已备份”。SLIP-0010 的 Ed25519 对象还不能克隆到低于 7.8.7 的固件，备份恢复也受这项限制。

## 高可用组和设备集群

传统 Luna HA Group 由客户端库协调，向应用呈现虚拟插槽，映射物理成员的会话和对象。密码运算可分发给可用成员，密钥管理请求有专门的同步处理方式。成员内部的原生句柄不需要相同。

| 比较项 | 客户端 HA Group | 设备 Cluster |
|---|---|---|
| 协调方 | 客户端库 | 多台 Network 设备 |
| 应用入口 | 虚拟插槽，成员是应用分区 | Keyring，经成员设备接入 |
| 对象处理 | 根据分区模式同步对象 | 使用 SKS，成员共享对应 SMK |
| 上线前检查 | 成员机制、策略、同步状态 | 软件包、版本、迁移及恢复条件 |

评估方案时，先画清楚谁负责调度、密文存在哪、谁持有恢复所需的秘密，以及成员变更时谁负责同步。用“已经有多台机器”回答不了这些问题。

## 两场演练应当分别做

第一场是可用性演练。使用已登记公钥验证基准签名，隔离一个测试成员，对新消息再次签名并验签，记录恢复时间、会话变化和未知结果。恢复成员后还要检查对象是否一致。

第二场是恢复演练。在与原设备隔离的环境中，只使用受控备份、所需认证材料和灾前登记信息重建钱包。从多个历史地址中抽样，对新的随机挑战消息签名，用灾前公钥验签。ECDSA 的两次签名字节可以不同，比较签名字节是否完全一致没有必要。

最后记录恢复耗时、可恢复到的最近时点、缺失的依赖和实际参与人。能否在没有原设备帮助的情况下重新为旧地址签名，才是这场演练要交付的答案。

## 参考资料

- [Thales · 克隆域](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_partition/key_cloning/domains_planning.htm)
- [Thales · 分区能力与策略](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_partition/policies/partition_capabilities_and_policies.htm)
- [Thales · 分区版本](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_partition/behavior_of_V0_and_V1_partitions.htm)
- [Thales · SKS 原理](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_partition/scalable_key_storage-1_what-is.htm)
- [Thales · 高可用组](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_partition/ha/ha.htm)
- [Thales · 集群](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_cluster/clusters_keyrings.htm)
- [Thales · 分区备份与恢复](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_partition/backup_restore/backup_restore.htm)
- [Thales · SLIP-0010 实现与限制](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/extensions/SLIP_10.htm)

---

[上一篇 · Ed25519 派生成功之后，怎样验证 Solana 签名](/posts/luna-hsm-ed25519/)　·　[系列目录](/posts/luna-hsm/)　·　[下一篇 · 从链上一笔转账，能追溯到哪一次审批](/posts/luna-hsm-audit/)
