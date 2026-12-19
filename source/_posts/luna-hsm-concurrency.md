---
title: "Luna HSM 06｜单线程能签，并发后为什么丢失登录状态"
date: 2026-12-19 23:56:52
updated: 2026-12-19 23:56:52
description: "用两条请求的交错执行解释共享登录、会话池和签名超时。"
categories: ["密码学与安全"]
tags: ["Luna HSM 实战指南", "HSM", "Thales Luna", "并发", "稳定性"]
content_type: article
disableNunjucks: true
---

[Luna HSM 实战指南](/posts/luna-hsm/)　/　第 06 篇，共 12 篇

一个签名服务上线前跑了几千次串行测试，没有出现错误。并发打开以后，少量请求开始返回 `CKR_USER_NOT_LOGGED_IN`。监控显示每条请求都执行过登录，而且两个线程用的是不同的会话。

这并不矛盾。会话保存的操作状态，与应用对某个令牌的登录状态，有不同的作用范围。

## 两条请求如何互相影响

按 PKCS#11 的通用模型，同一应用访问同一令牌的会话共享登录状态。假设应用为每条请求安排一次“打开、登录、签名、注销、关闭”，并把已经登录视为可以继续处理，下面这段时序就可能出现。

| 时刻 | 请求 A，使用会话 1 | 请求 B，使用会话 2 |
| --- | --- | --- |
| 1 | 登录成功 | 尚未开始 |
| 2 | 查找私钥并签名 | 打开会话，发现应用已登录 |
| 3 | 签名完成，执行 `C_Logout` | 刚刚取得私钥句柄 |
| 4 | 关闭会话 | 初始化签名，发现权限或句柄已失效 |

B 的失败可以表现为未登录，也可能表现为无效的密钥句柄。排查时若只查看 B 的日志，很难想到触发点在 A 的清理代码里。Luna 还提供 Application ID 等机制，部署时应结合客户端配置确认实际共享范围。

另一个问题正好相反。两条请求如果共用同一条会话，A 做完 `C_SignInit` 尚未提交消息，B 又启动签名操作，便可能得到 `CKR_OPERATION_ACTIVE`。只给每个函数单独加锁，仍然允许另一条请求插到两个函数之间。

## 会话池应该借出多长时间

一种容易验证的实现是由进程内的管理组件负责库生命周期和令牌登录，请求独占借出的会话直到整段操作结束。查找从 `C_FindObjectsInit` 延续到 `C_FindObjectsFinal`，签名从 `C_SignInit` 延续到成功完成或明确终止，派生还要覆盖子对象清理。

下面用 Go 风格的伪代码表示资源归属。`Release` 根据最终状态决定归还或淘汰会话。

```go
lease, err := pool.Acquire(ctx)
if err != nil {
    return nil, err
}
reusable := false
defer func() { lease.Release(reusable) }()

sig, err := signAndVerify(lease.Session(), approvedInput)
if err != nil {
    return nil, err
}
if err := lease.ClearTemporaryObjects(); err != nil {
    return nil, err
}
reusable = true
return sig, nil
```

这段代码有一个重要前提，`signAndVerify` 返回时底层调用已经结束。如果它在另一个 goroutine 中调用 C，而当前 goroutine 只是等到上下文超时，那么原生调用仍可能运行。此时不能把会话交给下一个请求，也不能在原调用未退出时随意执行关闭。应由拥有调用的执行单元完成收尾，清理不确定的会话进入隔离状态。

## 从第一条错误码开始查

| 返回值或现象 | 优先核对 |
|---|---|
| `CKR_SESSION_HANDLE_INVALID` | 会话是否关闭、客户端是否刚刚重建 |
| `CKR_USER_NOT_LOGGED_IN` | 目标 Token 的登录状态，其他线程是否注销 |
| `CKR_KEY_HANDLE_INVALID` | 注销后复用旧句柄、对象已销毁或目标令牌错误 |
| `CKR_KEY_FUNCTION_NOT_PERMITTED` | 对象是否允许签名或派生，角色和策略是否允许 |
| `CKR_MECHANISM_INVALID` | 目标固件、分区机制和策略限制 |
| `CKR_TEMPLATE_INCONSISTENT` | 模板属性是否互相冲突，是否混用曲线参数 |
| `CKR_OPERATION_ACTIVE` | 同会话还有前一项操作未完成 |
| 查找成功但返回零个对象 | 分区、认证、类别和 `CKA_ID` 字节编码 |

认证故障尤其需要集中处置。Luna Network HSM 7 文档明确警告，连续十次错误的 Partition SO 登录会使目标分区清零。这个数字只适用于所述角色和场景，绝不能用来设置业务自动重试预算。

## 超时之后，到底签没签

当客户端在发出签名请求后失联，调用者只知道没有取得确定答复。设备可能还没处理，可能已经签完，也可能结果已经被另一个组件保存。重新提交同一摘要也可能产生字节不同的有效 ECDSA 签名。

因此应让业务请求有独立的幂等标识，把“已收到请求”“已向设备提交”“结果待核对”“签名已保存”和“交易已广播”分别记录。超时时先保留证据，核对结果存储与广播状态，再按业务规则决定是否允许重签。设备调用超时和链上转账失败属于不同事件。

压测时记录排队时间、原生调用耗时、会话淘汰次数和未知结果数。若延迟主要来自排队，才值得进一步比较不同池大小。盲目增加会话数量，可能只是把同一条队列挪到了设备前面。

## 参考资料

- [OASIS · PKCS#11 3.1 标准](https://docs.oasis-open.org/pkcs11/pkcs11-spec/v3.1/os/pkcs11-spec-v3.1-os.html)
- [Thales · Application ID](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/using/application_ids.htm)
- [Thales · 应用端 HA](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/design/ha.htm)
- [Thales · 分区登录与失败处理](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_partition/partition_roles/partition_login.htm)
- [Thales · 对象句柄](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/using/object_handles_and_labels.htm)

---

[上一篇 · 从 C 函数表到 Go，用 PKCS#11 完成第一次签名](/posts/luna-hsm-native/)　·　[系列目录](/posts/luna-hsm/)　·　[下一篇 · 一笔以太坊交易，究竟把哪 32 字节交给 HSM](/posts/luna-hsm-ethereum/)
