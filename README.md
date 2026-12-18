# 2048 · 自动驾驶 / Auto2048

[在线试玩 / Play in your browser](https://tile-pilot-2048-q7m.haleserval4.chatgpt.site)

## 中文

这是一个由 Codex 构建的 2048 网页游戏。点「开始」，引擎会自动走棋；遇到不理想的落子，可以自动悔棋并重新随机落子。游戏支持暂停、调速、回放和棋谱导出。

**本地运行：** 下载并解压源码，用浏览器打开 `index.html`。如果浏览器限制本地文件，在解压目录运行 `python3 -m http.server 8000`，然后访问 <http://localhost:8000>。无需后端，也无需安装项目依赖。

- `index.html`：游戏界面、样式与内嵌资源。
- `app.js`：界面交互与渲染，包含浏览器限制 Web Worker 时的备用引擎。
- `solver.js`：自动走棋、悔棋和棋谱校验。

这版允许悔棋后重新随机落子，因此得分不宜与标准 2048 直接比较。

## English

Auto2048 is a browser-based 2048 game built with Codex. Press **Start** to let the solver play. It can undo a move and reroll the random tile spawn if the result doesn't fit its plan. You can pause, change the speed, replay a run, or export its move log.

**Run locally:** Download and extract the source, then open `index.html` in your browser. If your browser restricts local files, run `python3 -m http.server 8000` in the extracted folder and visit <http://localhost:8000>. No backend or project dependencies are required.

- `index.html`: Game interface, styles, and embedded assets.
- `app.js`: Controls, rendering, and a fallback engine for browsers that restrict Web Workers.
- `solver.js`: Automated play, undo, and replay verification.

Scores in this version are not directly comparable to standard 2048 scores because undoing can reroll a random tile spawn.

## 许可证 / License

应用代码采用 [MIT 许可证](LICENSE)。内嵌 Nunito 字体仍按 SIL Open Font License 1.1 授权，原版权声明和许可证保留在 `index.html` 末尾。

The application code is licensed under the [MIT License](LICENSE). The embedded Nunito font remains under the SIL Open Font License 1.1. Its copyright notice and license are retained at the end of `index.html`.
