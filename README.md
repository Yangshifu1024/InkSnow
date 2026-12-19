# 《墨雪江湖（InkSnow）》

阳光青野、桃花酒肆、少年豪气、轻松幽默的 Q 版武侠 2.5D 等距网页 MMORPG（`main` 主线采用 PixiJS 8 等距渲染引擎与统一 Low-Poly Flat-Shading 美术风格）。

## 全栈技术架构

- **工程工作区**：`pnpm` Monorepo + TypeScript 5.7（`@inksnow/*`）
- **共享层**（[packages/shared](./packages/shared)）：`@inksnow/shared` — 核心类型、配表常数、战斗/成长公式、2:1 等距地图与 A* 寻路、协议契约
- **服务端**（[apps/server](./apps/server)）：`@inksnow/server` — **Colyseus 0.16** 权威地图房间（`20Hz` 仿真 / `15Hz` 二进制增量同步 / `StateView` 视野裁剪）+ **Express + JWT** 认证 + **SQLite (WAL) + Drizzle ORM**
- **客户端**（[apps/client](./apps/client)）：`@inksnow/client` — **PixiJS 8** 纯 2D 等距渲染引擎 + **Howler.js** 音频 + **React 19 + Zustand + Tailwind CSS**

## 快速启动

```bash
# 1. 安装依赖
pnpm install

# 2. 开发模式（同时启动 shared 监听、服务端 3001 与客户端 5173）
pnpm dev

# 3. 类型检查与全量测试
pnpm typecheck
pnpm test

# 4. 生产构建并单端口启动（http://localhost:3001 同时提供前后端与 WebSocket）
pnpm build
pnpm start
```

## 文档中心

- **全仓唯一项目交接文档**：[docs/HANDOFF.md](./docs/HANDOFF.md)（所有后续交接仅原地更新此文档）
- **全部设定与研发文档索引**：[docs/README.md](./docs/README.md)
