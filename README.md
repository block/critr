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
4. **Export Direction Pack** — One click writes a self-contained folder to `~/moodboards/<board-slug>/` containing:
   - `DIRECTION.md` — Structured Keep / Avoid guardrails, extracted swatches, per-reference notes, and raw transcripts
   - `tokens.json` — Machine-readable swatches, audio references, principles, and callout coordinates
   - `contact-sheet.png` — Numbered visual overview of references, crops, and video keyframes
   - `refs/` — Original source files, cropped detail PNGs, and extracted video keyframes

## Prerequisites

- **Node.js** 20+
- **ffmpeg / ffprobe** (for media probing, audio conversion, image crops, and video keyframes)
- **whisper-cpp** (`whisper-cli`) + a local Whisper model for on-device voice transcription

On macOS with Homebrew:

```bash
brew install ffmpeg whisper-cpp
mkdir -p ~/.critr/models
curl -L -o ~/.critr/models/ggml-base.en.bin \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin
```

> Existing `ggml-tiny.en.bin` installations still work. Critr prefers `ggml-base.en.bin` when both are available. You can override binary or model locations with `FFMPEG_BIN`, `FFPROBE_BIN`, `WHISPER_BIN`, and `WHISPER_MODEL_PATH`.
>
> **Find More** works out of the box with no API keys. Optionally set `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` to use an LLM for search-angle synthesis, or `ARENA_ACCESS_TOKEN` to include Are.na v3 results.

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

## Storage & Privacy

- All boards and uploaded media are stored locally in `~/moodboards/.workspace/`.
- Exported Direction Packs are written locally to `~/moodboards/<board-slug>/`.
- Voice transcription runs 100% locally via `whisper-cli`; nothing is sent to external APIs.

## License & Governance

- [LICENSE](./LICENSE) — Apache License, Version 2.0
- [GOVERNANCE.md](./GOVERNANCE.md) — Project governance
- [CODEOWNERS](./CODEOWNERS) — Project leads
