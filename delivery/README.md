# 分角色修复交付

版本 2026.11.11-fixed5。生成导播、A、B、OBS 四份完整目录和维护源码；Windows 10/11 x64 内置运行组件，普通工作人员无需安装 Python 或 Node。Mac 仍需 Python 3.10+。

## 维护者生成

开发机器需要 Python 3.10+ 与 Node.js 20+。打包时仅调用一次 `generate_sync_keys.cjs`，生成 ECDSA P-256 角色密钥及 AES-GCM 读取密钥；每角色配置只有自己的私钥和全员公钥/读取密钥。整组私钥不写入源码留存目录，不打印密钥。重新打包后必须整套分发。

```sh
python3 delivery/build_handoff.py --output /path/to/旧雨杯第二季S2-修复交付-20261106
```

干净 clone 首次打包会从 Python.org 和 PyPI 下载固定版本的 Windows x64 Python 3.13.17 和 `yt-dlp` 2026.10.21，校验 SHA-256 后随每个角色分发。如果已有兼容的运行库目录，可用 `--windows-runtime /path/to/runtime` 离线打包。

每次默认生成新频道。`--channel` 仅供维护者指定本场唯一频道。输出必须在源工程之外，默认拒绝覆盖已有目录。运行时各角色的比赛频道.txt仍可统一更换频道，但不更换签名身份；跨场换工作人员时建议重新生成整套包。

## 核验与运行

```sh
python3 delivery/verify_handoff.py /path/to/旧雨杯第二季S2-修复交付-20261106
python3 -m unittest discover -s tests -p 'test_handoff*.py' -v
node --test tests/fix-delivery-config.test.js
```

Windows 各角色只双击最外层启动-Windows.bat。Mac 双击启动-Mac.command。核验器检查文件哈希、引用、签名角色配置和服务目录身份；可传入四个实际端口 `--ports 8770 8771 8772 8773`。不联网发送 MQTT，不能替代 Windows 实机、OBS、真实来源两小时或跨机验收。

完整操作与验收表见 docs/比赛使用指南/主办方Windows使用指南.md，打包时附到维护留存目录和导播帮助页。抽签随导播/OBS包提供，跨机抽签必须现场另测。

启动后产生的缓存不纳入校验。修改频道或代码会改变原始交付哈希，维护者应保留原包及改动记录。
