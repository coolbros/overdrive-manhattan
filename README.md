# Overdrive: Manhattan Edition

Open-world 3D driving & AI-character game built in **three playable editions**:

1. **Overdrive: Local Traffic** (`r/manhattan/index.html`) — A single-player spy game. You drive a cab in somebody else's open-world game. He is the Player, he can reload his save, and now you remember it when he does. Five jobs, fifty residents who know only what they saw or were told, and no gun. See [Local Traffic](#local-traffic) below.
2. **Overdrive: Manhattan Edition** (`r/manhattan/sandbox.html`) — Modular **Three.js r188** open world built from real **NYC Open Data** & **OpenStreetMap** geometry (`48,373` real Manhattan buildings, `11,643` road segments, `465` parks incl. Central Park, Hudson & East Rivers with `Water.js` reflections, `45` GPS-placed CC0 NYC landmarks, `2,200` streetlights, `2,800` street trees, Times Square marquees & street clutter, **Ferrari 458**, **Khronos Hyper Concept**, **Mint.gg 19k-tri NYC Yellow Cabs & NYPD Interceptor SUV**, **Polyfork NYC traffic & 11m City Bus**, **Poly Haven 1K CC0 PBR textures**, and **Quaternius rigged characters**).
3. **Overdrive 3D Classic** (`r/outputs/Overdrive.html`) — Single-file zero-dependency WebGL2 Cyberpunk open-world game with stunt ramps, explosive barrels, wanted chases, synthwave beat, Bank heist, and Free Guy awakening mode. *(Original 2D prototype preserved as `Overdrive (2D Classic).html`.)*

The two older editions connect to the local **Qwen 3.5 4B / Qwen 2.5 0.5B** AI backend (`r/outputs/Run Dead Air with Qwen.py`) for live free-text NPC chat, inner monologues, gossip, trust/heat/ego/paranoia/grudge memory, and tool-calling actions.

---

## Quick Start (Zero AI Setup — Sim Minds Mode)

Requires **Node.js** (or **Python 3.10+**). Everything else (Three.js, Draco, `.glb` models, textures, and all 280 Manhattan chunks) is already included in this repo.

```bash
# Start Overdrive: Manhattan Edition
node r/manhattan/server.mjs 8770 8766
# (or fallback: python r/manhattan/server.py --port 8770 --qwen-url http://127.0.0.1:8766)
```

Open **`http://127.0.0.1:8770/`** in Chrome/Edge for **Local Traffic**, or **`http://127.0.0.1:8770/sandbox.html`** for the original free-roam city.

Run the tests with `node --test "r/manhattan/tests/*.test.mjs"` (Node.js 22.15 or newer).

Controls for the original city (`sandbox.html`):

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

## Local Traffic

You are cab 7K61, a background character. A man called Rook is playing a crime game around you, and when an evening goes wrong for him he reloads it. Nobody notices except you. An underground dispatcher does notice that you noticed.

**The opening** ends with a bus, a restart and a locked door. After that there are five jobs: *Wrong Fare*, *The Mole*, *The Passenger*, *Five Stars* and *The Speedrunner*. Any of them can be started from the title page. Between jobs you can drive real fares around.

| Key | Action |
|---|---|
| `WASD` / Arrows | Drive / Walk |
| `Space` / `Shift` | Handbrake / Nitro, or run |
| `E`, `F`, `L`, `T` | Get in or out, talk, lock the doors, roof light. The screen always lists what you can do and its key. |
| `Q` | Mirror (tap to keep it up, hold to glance) |
| `H` | Horn |
| `Tab` | Notebook and map |
| `C` | Glasses, once you have them |
| `Y` | Hold to let time pass faster |
| `Esc` | Pause, controls and settings (captions, high contrast, sound) |
| `F3` or `` ` `` | Developer overlay: who believes what and why, cover, and what Rook remembers |

What is worth knowing before changing it:

- **The game runs without a screen.** Everything that decides anything is in `src/local/`, with no Three.js in it. `src/local/view/` draws it, plays sound and reads keys. The tests play whole missions this way.
- **Nobody knows anything for free.** Each person keeps beliefs with a source (saw it, heard it from someone, heard it on the radio). Those beliefs decide what they will tell the police and what they will answer.
- **A reload restores the world and not the memory.** `sim.meta` survives a reload: your notebook, and the things Rook actually saw.
- **The replay is footage.** It shows recorded positions from the simulation, so it cannot show something that did not happen.
- **No model is needed.** Every line is written and appears at once. If the Qwen server below is running, it may rephrase a line afterwards. It never decides anything, and a rewording that adds a name or a number is thrown away.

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
    │   ├── index.html         # Local Traffic (importmap, zero build)
    │   ├── sandbox.html       # The original free-roam Manhattan
    │   ├── server.mjs         # Fast Node.js static + Qwen proxy server
    │   ├── server.py          # Python fallback server
    │   ├── CREDITS.md         # Licenses & attributions for all 3D assets/data
    │   ├── requirements.txt   # Python GIS/3D rebuild dependencies
    │   ├── src/               # config, qwen, world, vehicles, characters, main, styles
    │   ├── src/local/         # Local Traffic: the simulation, the missions/ and the view/
    │   ├── tests/             # node --test; local-*.test.mjs play Local Traffic without a screen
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
