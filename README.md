# Overdrive: Manhattan Edition

Open-world 3D driving & AI-character game built in **two playable editions**:

1. **Overdrive: Manhattan Edition** (`r/manhattan/`) — Modular **Three.js r188** open world built from real **NYC Open Data** & **OpenStreetMap** geometry (`48,373` real Manhattan buildings, `11,643` road segments, `465` parks incl. Central Park, Hudson & East Rivers with `Water.js` reflections, `45` GPS-placed CC0 NYC landmarks, `2,200` streetlights, `2,800` street trees, Times Square marquees & street clutter, **Ferrari 458**, **Khronos Hyper Concept**, **Mint.gg 19k-tri NYC Yellow Cabs & NYPD Interceptor SUV**, **Polyfork NYC traffic & 11m City Bus**, **Poly Haven 1K CC0 PBR textures**, and **Quaternius rigged characters**).
2. **Overdrive 3D Classic** (`r/outputs/Overdrive.html`) — Single-file zero-dependency WebGL2 Cyberpunk open-world game with stunt ramps, explosive barrels, wanted chases, synthwave beat, Bank heist, and Free Guy awakening mode. *(Original 2D prototype preserved as `Overdrive (2D Classic).html`.)*

Both editions connect to the local **Qwen 3.5 4B / Qwen 2.5 0.5B** AI backend (`r/outputs/Run Dead Air with Qwen.py`) for live free-text NPC chat, inner monologues, gossip, trust/heat/ego/paranoia/grudge memory, and tool-calling actions.

---

## Quick Start (Zero AI Setup — Sim Minds Mode)

Requires **Node.js** (or **Python 3.10+**). Everything else (Three.js, Draco, `.glb` models, textures, and all 280 Manhattan chunks) is already included in this repo.

```bash
# Start Overdrive: Manhattan Edition
node r/manhattan/server.mjs 8770 8766
# (or fallback: python r/manhattan/server.py --port 8770 --qwen-url http://127.0.0.1:8766)
```

Open **`http://127.0.0.1:8770/`** in Chrome/Edge and click **Enter Manhattan**.

Run the tests with `node --test "r/manhattan/tests/*.test.mjs"` (Node.js 22.15 or newer).

| Key | Action |
|---|---|
| `WASD` / Arrows | Drive / Walk |
| `Shift` | Nitro Boost / Sprint |
| `Space` | Drift / Handbrake |
| `E` | Enter / Exit Car |
| `C` | Cycle Vehicle (Ferrari 458 → Yellow Cab → NYPD SUV → Taxi Van → City Bus → Hyper Concept) |
| `V` | Cycle Camera (Chase → Wide → Helicopter) |
| `N` | Cycle Lighting (Dusk → Night → Day) |
| `T` | Talk to nearest NPC (`Juno`, `Silk`, `Mira`, `Guy`) |
| Mouse Drag / Wheel | Orbit / Zoom Camera |

Top-right buttons teleport straight to **Times Sq**, **Wall St**, **Central Pk**, **Brooklyn Br**, and **Hudson R.**

---

## Enable Live Local Qwen AI

The multi-GB `.gguf` model weights and `llama-server.exe` binary exceed GitHub's 100 MB file limit, so they are intentionally excluded via `.gitignore`.

Follow **[QWEN_SETUP.md](./QWEN_SETUP.md)** (written for both humans and AI coding agents like Antigravity) to install the runtime + model in ~2 minutes, then run:

```bat
r\outputs\Play Overdrive Manhattan (Qwen 4B).cmd
```

*(For the single-file WebGL2 version: `r\outputs\Play Overdrive with Qwen 4B.cmd`.)*

---

## Rebuilding Manhattan GIS Chunks (Optional)

All pre-built chunks (`r/manhattan/assets/city/chunks/`) and raw downloaded GeoJSON/DEM files (`r/manhattan/assets/raw/`) are already committed. To rebuild from scratch:

```powershell
python -m venv r\manhattan\.venv
r\manhattan\.venv\Scripts\pip install -r r\manhattan\requirements.txt
r\manhattan\.venv\Scripts\python r\manhattan\tools\build_manhattan.py
```

---

## Repository Structure

```text
├── README.md
├── QWEN_SETUP.md              # Step-by-step LLM setup (agent- & human-friendly)
└── r/
    ├── manhattan/
    │   ├── index.html         # Three.js r188 entry (importmap, zero build)
    │   ├── server.mjs         # Fast Node.js static + Qwen proxy server
    │   ├── server.py          # Python fallback server
    │   ├── CREDITS.md         # Licenses & attributions for all 3D assets/data
    │   ├── requirements.txt   # Python GIS/3D rebuild dependencies
    │   ├── src/               # config, qwen, world, vehicles, characters, main, styles
    │   ├── vendor/three/      # Vendored Three.js r188 + Draco WASM decoders
    │   ├── tools/             # Fetchers & build_manhattan.py GIS-to-GLB pipeline
    │   └── assets/            # 280 city chunks, 45 landmarks, vehicles, chars, props, PBR textures, raw GIS
    └── outputs/
        ├── Overdrive.html                         # Single-file WebGL2 Cyberpunk edition
        ├── Overdrive (2D Classic).html            # Original 2D prototype
        ├── Dead Air.html                          # Original prototype
        ├── Run Dead Air with Qwen.py              # Local Qwen proxy & prompt/GBNF server (:8766)
        ├── Play Overdrive Manhattan (Qwen 4B).cmd # Windows launcher for Manhattan + Qwen 4B
        └── Play Overdrive with Qwen 4B.cmd        # Windows launcher for WebGL2 edition + Qwen 4B
```

## Credits & Licenses

See [r/manhattan/CREDITS.md](./r/manhattan/CREDITS.md) for full CC0 / CC BY 4.0 / Apache 2.0 / NYC Open Data attribution for all included 3D models, textures, and GIS datasets.
