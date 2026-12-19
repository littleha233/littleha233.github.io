---
title: "Luna HSM 04｜句柄 102 还能用吗，理解 PKCS#11 的对象与会话"
date: 2026-12-19 23:56:54
updated: 2026-12-19 23:56:54
description: "从进程重启后查不到密钥的问题，理解属性、模板和对象生命周期。"
categories: ["密码学与安全"]
tags: ["Luna HSM 实战指南", "HSM", "Thales Luna", "PKCS11", "句柄"]
content_type: article
disableNunjucks: true
---

[Luna HSM 实战指南](/posts/luna-hsm/)　/　第 04 篇，共 12 篇

一把私钥创建成功，接口返回整数 `102`。开发者把它写进数据库。服务重启后，再把 `102` 传给 `C_SignInit`，得到 `CKR_KEY_HANDLE_INVALID`。

这个错误能证明当前调用不能使用这个句柄。至于私钥是否还在，需要回答另一个问题，创建它的时候，`CKA_TOKEN` 取了什么值？

## 句柄引用的是对象

PKCS#11 把私钥、公钥、证书和数据都建模为对象。应用通过接口取得一个引用，库利用这个引用定位实际对象。密钥句柄的类型是 `CK_OBJECT_HANDLE`。句柄本身不携带能在软件中完成签名的私钥材料。

读下面这行 C 代码时，可以按三个参数分别理解。

```c
CK_RV rv = p->C_SignInit(session, &mechanism, key);
```

`session` 的类型是 `CK_SESSION_HANDLE`，决定这次操作使用哪个会话。`mechanism` 描述算法及参数。`key` 是密钥对象的句柄，决定调用引用哪把钥匙。拿到一个数字，并不会使登录、角色和密钥用途的检查消失。

用文件描述符来联想句柄很方便。程序可以把文件描述符传给读取函数，但如果想让服务在重启后重新找到文件，通常需要保存更稳定的定位信息。这个类比到此为止，PKCS#11 还要考虑令牌身份、共享登录以及私有对象的可见性。

## 关闭会话之后，什么会消失

假设会话 A 查到一把持久化私钥 K，又派生了一把临时子私钥 D。会话 B 也在同一应用中访问该令牌。把下面每一行作为单独的实验来观察。

| 发生的动作 | 结果 |
|---|---|
| 关闭创建 D 的 A | D 被销毁，即使 B 正在使用它。K 仍在令牌里 |
| 将 A 放回会话池 | A 没关闭，D 可能仍在。须显式清理临时对象 |
| 对该令牌执行 `C_Logout` | 按标准，应用的私有对象句柄失效，私有会话对象被销毁 |
| 重新登录或进程重启 | 重新定位 K 并取句柄。旧数字不可作为密钥身份 |

`CKA_TOKEN=true` 表示令牌对象。`CKA_TOKEN=false` 表示会话对象。后者的销毁时间与创建会话关联。它在同一应用的其他会话中可能可见，因此两个线程之间不能仅凭“各有一个会话”推断对象隔离。

![持久对象可重新查找，临时对象随创建会话关闭而销毁](/images/luna-hsm/04-lifetime.png)

## 怎样认出原来的那把密钥

属性是描述对象的一组字段。`CK_ATTRIBUTE` 包含属性类型、指向属性值的指针和值的长度。许多属性放在一起构成模板。建钥模板表达希望得到什么，查找模板则表达哪些对象算匹配。

| 属性 | 要回答的问题 |
|---|---|
| `CKA_CLASS` / `CKA_KEY_TYPE` | 这是公钥还是私钥？属于哪种算法或扩展类型？ |
| `CKA_ID` / `CKA_LABEL` | 应用拿什么关联和查找这个对象？ |
| `CKA_TOKEN` | 创建会话关闭后，对象还应保留吗？ |
| `CKA_PRIVATE` | 访问它是否要求先认证？ |
| `CKA_SENSITIVE` | 是否限制读取密钥的敏感材料？ |
| `CKA_EXTRACTABLE` | 能否通过标准密钥封装机制导出？ |
| `CKA_SIGN` / `CKA_DERIVE` | 允许签名、派生，还是两者都不允许？ |

`CKO_PRIVATE_KEY` 是对象类别，`CKA_PRIVATE` 是访问条件。扩展公钥包含链码，也可以选择仅向已认证的应用开放。类似地，“现在不可导出”和“从创建以来一直不可导出”分别涉及当前属性与 `CKA_NEVER_EXTRACTABLE` 等历史属性。

下面是一份示意性的业务登记记录。它明确了在哪个逻辑令牌上找、用哪种方式找，以及找到后如何认定身份。

```json
{
  "logicalToken": "vault-test-a",
  "keyVersion": 3,
  "class": "CKO_PRIVATE_KEY",
  "keyType": "CKK_EC",
  "idHex": "0001",
  "curve": "secp256k1",
  "expectedPublicKeyRef": "registry/wallet-7/v3"
}
```

这里的 `0001` 要解码成两个字节 `00 01`。若把文本直接传给接口，实际发出的是四个字节 `30 30 30 31`。从日志看输入一样，查询仍然返回零条。

## 一次查找的结束条件

先按可信配置确认令牌，再以类别、类型与二进制 ID 查找私钥。公钥、私钥与证书经常共用一个 ID，标签也可能重复。第一次只取回一个结果时，不能立刻宣告唯一。继续取到零条才能确认枚举完毕，累计发现两条就足以拒绝此次选择。成功启动查找后要执行 `C_FindObjectsFinal`。

找到唯一对象依然只是定位成功。首次建档、迁移或故障切换后，可以通过受控挑战签名与独立留存的公钥确认对应关系。若公钥也从刚刚选中的同一组对象里临时取得，两把一起选错的钥匙同样能通过验签。

这就是为什么数据库里值得保存的是可核实的密钥身份，而数字 102 只适合在仍然有效的运行上下文里使用。

## 参考资料

- [OASIS · PKCS#11 3.1 标准](https://docs.oasis-open.org/pkcs11/pkcs11-spec/v3.1/os/pkcs11-spec-v3.1-os.html)
- [Thales · 对象句柄](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/using/object_handles_and_labels.htm)
- [Thales · 属性默认值](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/design/attribute_defaults.htm)
- [Thales · Application ID](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/sdk/using/application_ids.htm)

---

[上一篇 · 谁能动用一把私钥，读懂 Luna 的角色与多人认证](/posts/luna-hsm-authority/)　·　[系列目录](/posts/luna-hsm/)　·　[下一篇 · 从 C 函数表到 Go，用 PKCS#11 完成第一次签名](/posts/luna-hsm-native/)
