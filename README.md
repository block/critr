<p align="center">
  <img src="public/critr-icon.png" alt="Critr icon" width="144" />
</p>

<h1 align="center">Critr</h1>

<p align="center"><em>Show, don't prompt. Voice-critiqued moodboards for AI agents.</em></p>

**Critr** is a local-first creative direction studio for turning visual, motion, and audio references—plus spoken critique—into structured **Direction Packs** that AI coding and design agents can read directly.

## What It Does

1. **Pin-Up Wall** — Drop images, short videos, GIFs, or audio clips onto a board (or paste with `⌘V` / clip from a URL). Color palettes are automatically extracted from each visual reference.
2. **Voice Critique + Attention Binding** — Hit **Record Critique** and talk naturally while hovering cards, dragging highlight boxes around specific details, scrubbing video moments, or triggering audio clips. Local Whisper transcribes your speech and automatically binds each remark to the exact reference, cropped detail, or video timestamp you were interacting with.
3. **Find More** — Synthesize combined search angles from your praised notes and board palette, pull fresh curated visual references (Cosmos, Openverse CC, Wikimedia Archive, plus optional Are.na v3), rank them by perceptual palette harmony and concept match, and **`+ Pin`** or **`× Pass`** hits straight onto your wall.
4. **Export Direction Pack** — One click writes a self-contained folder to `~/moodboards/<board-slug>--<board-id>/` containing:
   - `DIRECTION.md` — Structured Keep / Avoid guardrails, extracted swatches, per-reference notes, and raw transcripts
   - `tokens.json` — Machine-readable swatches, audio references, principles, and callout coordinates
   - `contact-sheet.png` — Numbered visual overview of references, crops, and video keyframes
   - `refs/` — Original source files, cropped detail PNGs, and extracted video keyframes

## Prerequisites

- **Node.js** 20+
- **ffmpeg / ffprobe** (for media probing, audio conversion, image crops, and video keyframes)
- **Python 3** (for generating the sample board, standard library only)
- **whisper-cpp** (`whisper-cli`) + a local Whisper model for on-device voice transcription

On macOS with Homebrew:

```bash
brew install ffmpeg whisper-cpp python
mkdir -p ~/.critr/models
curl -L -o ~/.critr/models/ggml-base.en.bin \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin
```

> Existing `ggml-tiny.en.bin` installations still work. Critr prefers `ggml-base.en.bin` when both are available. You can override binary or model locations with `FFMPEG_BIN`, `FFPROBE_BIN`, `PYTHON_BIN`, `WHISPER_BIN`, and `WHISPER_MODEL_PATH`.
>
> **Find More** works out of the box with no API keys. Optionally set `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` to use an LLM for search-angle synthesis. To include Are.na results, see [Add Are.na to Find More](#add-arena-to-find-more).

## Getting Started

```bash
npm install
npm run build
npm start
```

Then open **http://localhost:4321**.

For frontend hot-reload during development, run the API server and Vite dev server in two terminals:

```bash
npm start
npm run dev
```

### Development checks

The client and server share TypeScript models. Vite builds the browser app, and
`tsx` runs the local server and Node tests without a separate compilation step.

```bash
npm run check
npm test
npm run build
```

`npm run check` runs Biome formatting, import, and lint checks followed by strict TypeScript checking. Run `npm run check:fix` to apply safe fixes, `npm run format` for formatting alone, or `npm run lint` for linting alone.

CI runs these checks on pull requests and pushes to `main`. See [AGENTS.md](AGENTS.md) for the module and function limits enforced by Biome.

The test suite uses FFmpeg and a temporary loopback server. It does not require
a Whisper model or API keys.

For browser tests, build the app with `npm run build`, install Chromium once with
`npx playwright install chromium`, then run `npm run test:e2e`. To use an existing
Chrome installation, set `PLAYWRIGHT_CHANNEL=chrome`. Each test uses a fresh
temporary home and a loopback server on an automatically assigned port.

Tailwind CSS is integrated through Vite. Use the studio theme in `src/tailwind.css`
for utilities and keep shared component states and animations in `src/styles/`.
Preflight is intentionally omitted to preserve native form and dialog styles.

### Add Are.na to Find More

1. Sign in to Are.na and create a token on the [Personal Access Tokens page](https://www.are.na/developers/personal-access-tokens).
2. If Critr is running, stop it. In a Bash or Zsh terminal, open the Critr folder and run the first command below. Paste your token and press Enter. The terminal hides the token as you paste it. Then run the second command to start Critr with the token.

   ```bash
   read -rs ARENA_ACCESS_TOKEN
   ARENA_ACCESS_TOKEN="$ARENA_ACCESS_TOKEN" npm start
   ```

3. Open a board, select **Find More**, and use the **Auto** preset. Critr can now include Are.na references in its results.

These commands set the token for that server run. Repeat step 2 when you restart Critr.

If you are an agent helping with setup, share the link and commands above and let the person enter the token directly in their own terminal.

## Storage & Privacy

- All boards and uploaded media are stored locally in `~/moodboards/.workspace/`.
- Exported Direction Packs are written locally to `~/moodboards/<board-slug>--<board-id>/`.
- Voice transcription runs 100% locally via `whisper-cli`; nothing is sent to external APIs.

## License & Governance

- [LICENSE](./LICENSE) — Apache License, Version 2.0
- [GOVERNANCE.md](./GOVERNANCE.md) — Project governance
- [CODEOWNERS](./CODEOWNERS) — Project leads
