"""Overdrive: Manhattan Edition — Live Multi-Agent DQN Citizen-World Service.

Adapted directly from bestcoder99/Deep-Q-Network (agents.py / "Agent World"):
  - Exact 4 -> 32 -> 32 -> 4 ReLU Deep Q-Network with target network & replay buffer
  - Exact survival state vector: [money, food, energy, health]
  - Exact action space: ["rest", "work", "buy_food", "ally"]
  - Exact city economy mechanics: shared foodAvailability market, P2P trades,
    interaction trust scores (agentsInteracted), and mutual alliances (alliesList)
  - Zero PyTorch dependency: runs in pure Python + NumPy (~15 ms startup warm-train!)

Serves HTTP JSON on 127.0.0.1:8768 (proxied by server.mjs / server.py):
  GET  /health-world     -> simulation telemetry & DQN training metrics
  GET  /world-state      -> live stats + Q-values + assigned Manhattan venue for active citizens
  GET  /economy-history  -> rolling 60-tick economy & DQN loss history + checkpoint status
  GET  /agent/<id>       -> deep inspection record for one citizen
  POST /world-action     -> player intervention (tip, feed, befriend, restock_food, player_buy, player_work, save, reset)
"""
from __future__ import annotations

import argparse
import collections
import http.server
import json
import math
import os
import random
import tempfile
import threading
import time
import urllib.parse

import numpy as np

ROOT = os.path.dirname(os.path.abspath(__file__))
VENUES_PATH = os.path.join(ROOT, "assets", "data", "venues_manhattan.json")
CHECKPOINT_PATH = os.path.join(ROOT, "assets", "data", "dqn_checkpoint.npz")
EXPECTED_PARAM_SHAPES = {
    "W1": (4, 32),
    "b1": (32,),
    "W2": (32, 32),
    "b2": (32,),
    "W3": (32, 4),
    "b3": (4,),
}
ECONOMY_HISTORY_LEN = 60
CHECKPOINT_INTERVAL_TICKS = 20
DEFAULT_LR = 0.003
WARM_START_LR_MAX = 0.008
WARM_START_LR_MIN = 0.001
LIVE_LR = 0.0004
ANCHOR_REPLAY_SIZE = 2200
ANCHOR_BATCH_RATIO = 0.5
WARM_START_STEPS = 2500
NORM_VERSION = 2
DEFAULT_EPSILON = 0.08
MIN_EPSILON = 0.05
EPSILON_DECAY = 0.995
CLERK_JOBS = ("Barista", "Grocery Clerk", "Bodega Owner", "Line Cook", "Pizza Chef", "Baker", "Pharmacist")

ACTIONS = ["rest", "work", "buy_food", "ally"]
ACTION_LABELS = {
    "rest": "RESTING",
    "work": "WORKING",
    "buy_food": "BUYING FOOD",
    "ally": "ALLYING",
}

FIRST_NAMES = [
    "Maya", "Liam", "Sofia", "Noah", "Chloe", "Mateo", "Zoe", "Ethan",
    "Priya", "Lucas", "Aria", "Leo", "Nadia", "Caleb", "Elena", "Owen",
    "Tessa", "Julian", "Hana", "Devon", "Mila", "Omar", "Clara", "Isaac",
    "Ruby", "Eli", "Naomi", "Sam", "Kira", "Miles", "Anya", "Dylan",
    "Lila", "Tariq", "Grace", "Ben", "Iris", "Nico", "Eva", "Marco",
    "Sora", "Jack", "Leila", "Finn", "Tara", "Gabe", "Rosa", "Max",
]
LAST_NAMES = [
    "Rivera", "Chen", "Patel", "Brooks", "Kim", "Diaz", "Hayes", "Rossi",
    "Foster", "Singh", "Reed", "Park", "Cruz", "Bennett", "Shah", "Cohen",
    "Price", "Ng", "Santos", "Ward", "Lopez", "Gray", "Lin", "Ellis",
    "Morgan", "Vega", "Cho", "Grant", "Ali", "Ford", "Kwan", "West",
]
JOBS = [
    ("Bank Teller", "bank"),
    ("Barista", "cafe"),
    ("Grocery Clerk", "grocery"),
    ("Bodega Owner", "bodega"),
    ("Software Dev", "office"),
    ("Architect", "office"),
    ("Financial Analyst", "office"),
    ("Line Cook", "diner"),
    ("Pizza Chef", "pizza"),
    ("Baker", "bakery"),
    ("Pharmacist", "pharmacy"),
    ("Bike Courier", "bodega"),
    ("Designer", "office"),
    ("Receptionist", "hotel"),
    ("Trader", "bank"),
    ("Reporter", "office"),
]
OUTFIT_COLORS = [
    "#38bdf8", "#34d399", "#fbbf24", "#fb7185", "#a78bfa",
    "#2dd4bf", "#f97316", "#60a5fa", "#4ade80", "#f472b6",
]

# Times Square origin fallback venues in case venues_manhattan.json hasn't been generated yet
FALLBACK_VENUES = [
    {"id": "fb-bank", "name": "Free City Bank", "type": "bank", "x": 80.0, "z": -50.0, "sidewalkX": 80.0, "sidewalkZ": -50.0},
    {"id": "fb-groc", "name": "Midtown Market Grocery", "type": "grocery", "x": 67.0, "z": 100.0, "sidewalkX": 67.0, "sidewalkZ": 100.0},
    {"id": "fb-bodega", "name": "45th St Corner Bodega", "type": "bodega", "x": -96.0, "z": 22.0, "sidewalkX": -96.0, "sidewalkZ": 22.0},
    {"id": "fb-cafe", "name": "Bluebird Coffee", "type": "cafe", "x": -46.0, "z": -100.0, "sidewalkX": -46.0, "sidewalkZ": -100.0},
    {"id": "fb-office", "name": "One Astor Office Tower", "type": "office", "x": -118.0, "z": 72.0, "sidewalkX": -118.0, "sidewalkZ": 72.0},
    {"id": "fb-park", "name": "Duffy Square Plaza", "type": "park", "x": 38.0, "z": -116.0, "sidewalkX": 38.0, "sidewalkZ": -116.0},
    {"id": "fb-pizza", "name": "Broadway Dollar Slice", "type": "pizza", "x": -58.0, "z": 127.0, "sidewalkX": -58.0, "sidewalkZ": 127.0},
    {"id": "fb-diner", "name": "Starlight Diner 24H", "type": "diner", "x": 54.0, "z": 194.0, "sidewalkX": 54.0, "sidewalkZ": 194.0},
]

# Named AI protagonists synced with src/config.js NPC_CAST
NAMED_CAST = [
    {"id": "juno", "name": "Juno", "job": "Street Racer & Courier", "color": "#ff5ca8", "anchor": (50.0, -66.0), "strategy": "adaptive"},
    {"id": "silk", "name": "Silk", "job": "Parts Broker & Fixer", "color": "#c084fc", "anchor": (-58.0, 66.0), "strategy": "adaptive"},
    {"id": "mira", "name": "Mira", "job": "Radio DJ — Morrow FM", "color": "#ffba5c", "anchor": (-76.0, -133.0), "strategy": "adaptive"},
    {"id": "guy", "name": "Guy", "job": "Bank Teller (Waking Up)", "color": "#5ef2df", "anchor": (-2140.0, 5600.0), "strategy": "adaptive"},
]


class NumpyDQN:
    """Exact 4 -> 32 -> 32 -> 4 ReLU MLP matching bestcoder99/Deep-Q-Network with Adam."""

    def __init__(self, in_dim: int = 4, h1: int = 32, h2: int = 32, out_dim: int = 4, seed: int = 42, lr: float = DEFAULT_LR):
        rng = np.random.default_rng(seed)
        self.lr = lr
        self.beta1 = 0.9
        self.beta2 = 0.999
        self.eps = 1e-8
        self.t = 0
        self.params = {
            "W1": (rng.standard_normal((in_dim, h1)) * math.sqrt(2.0 / in_dim)).astype(np.float32),
            "b1": np.zeros((h1,), dtype=np.float32),
            "W2": (rng.standard_normal((h1, h2)) * math.sqrt(2.0 / h1)).astype(np.float32),
            "b2": np.zeros((h2,), dtype=np.float32),
            "W3": (rng.standard_normal((h2, out_dim)) * math.sqrt(2.0 / h2)).astype(np.float32),
            "b3": np.zeros((out_dim,), dtype=np.float32),
        }
        self.m = {k: np.zeros_like(v) for k, v in self.params.items()}
        self.v = {k: np.zeros_like(v) for k, v in self.params.items()}

    def copy_from(self, other: "NumpyDQN") -> None:
        for k in self.params:
            self.params[k] = other.params[k].copy()

    def forward(self, x: np.ndarray) -> np.ndarray:
        h1 = np.maximum(0.0, x @ self.params["W1"] + self.params["b1"])
        h2 = np.maximum(0.0, h1 @ self.params["W2"] + self.params["b2"])
        return h2 @ self.params["W3"] + self.params["b3"]

    def train_step(self, states: np.ndarray, actions: np.ndarray, targets: np.ndarray) -> float:
        p = self.params
        n = states.shape[0]
        # Forward with cached activations
        z1 = states @ p["W1"] + p["b1"]
        a1 = np.maximum(0.0, z1)
        z2 = a1 @ p["W2"] + p["b2"]
        a2 = np.maximum(0.0, z2)
        q = a2 @ p["W3"] + p["b3"]

        idx = np.arange(n)
        diff = q[idx, actions] - targets
        loss = float(np.mean(diff * diff))

        dq = np.zeros_like(q)
        dq[idx, actions] = (2.0 / n) * diff

        gW3 = a2.T @ dq
        gb3 = dq.sum(axis=0)
        da2 = dq @ p["W3"].T
        dz2 = da2 * (z2 > 0)
        gW2 = a1.T @ dz2
        gb2 = dz2.sum(axis=0)
        da1 = dz2 @ p["W2"].T
        dz1 = da1 * (z1 > 0)
        gW1 = states.T @ dz1
        gb1 = dz1.sum(axis=0)

        grads = {"W1": gW1, "b1": gb1, "W2": gW2, "b2": gb2, "W3": gW3, "b3": gb3}
        self.t += 1
        b1, b2 = self.beta1, self.beta2
        lr_t = self.lr * math.sqrt(1.0 - b2 ** self.t) / (1.0 - b1 ** self.t)
        for k, g in grads.items():
            # Gradient clip for rock-solid live stability
            g = np.clip(g, -5.0, 5.0)
            self.m[k] = b1 * self.m[k] + (1.0 - b1) * g
            self.v[k] = b2 * self.v[k] + (1.0 - b2) * (g * g)
            self.params[k] -= lr_t * self.m[k] / (np.sqrt(self.v[k]) + self.eps)
        return loss


_LOG_MONEY_DENOM = math.log1p(250.0)


def norm_state(money: float, food: float, energy: float, health: float) -> np.ndarray:
    """Normalize [money, food, energy, health] smoothly to [0..1.125] for sharp ReLU gradients."""
    m = min(max(money, 0.0), 500.0)
    return np.array([
        math.log1p(m) / _LOG_MONEY_DENOM,
        min(max(food, 0.0), 12.0) / 10.0,
        min(max(energy, 0.0), 100.0) / 100.0,
        min(max(health, 0.0), 10.0) / 10.0,
    ], dtype=np.float32)


def evaluate_state_buckets(money: float, food: float, energy: float, health: float) -> tuple[str, str, str, str]:
    """Discrete state evaluation preserved from dqn_agents_ref.py."""
    m = "low_money" if money < 15 else ("medium_money" if money < 30 else "high_money")
    f = "low_food" if food < 3 else ("medium_food" if food < 7 else "high_food")
    e = "low_energy" if energy < 30 else ("medium_energy" if energy < 70 else "high_energy")
    h = "low_health" if health < 3 else ("medium_health" if health < 7 else "high_health")
    return m, f, e, h


def load_venues() -> list[dict]:
    if os.path.isfile(VENUES_PATH):
        try:
            with open(VENUES_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
            venues = data.get("venues") or []
            if venues:
                return venues
        except Exception as exc:
            print(f"[agent_world] warn: could not read venues_manhattan.json ({exc}), using fallbacks")
    return list(FALLBACK_VENUES)


def pick_nearby_venue(venues: list[dict], types: tuple[str, ...], ax: float, az: float, max_radius: float, rng: random.Random) -> dict:
    pool = [v for v in venues if v.get("type") in types and (v["x"] - ax) ** 2 + (v["z"] - az) ** 2 <= max_radius ** 2]
    if not pool:
        pool = [v for v in venues if v.get("type") in types]
    if not pool:
        pool = venues
    return rng.choice(pool)


class ManhattanAgentWorld:
    def __init__(
        self,
        num_agents: int = 120,
        retrain: bool = False,
        checkpoint_path: str = CHECKPOINT_PATH,
    ):
        self.lock = threading.RLock()
        self.rng = random.Random(2026)
        self.venues = load_venues()
        self.checkpoint_path = checkpoint_path
        self._checkpoint_saved = False
        self.model = NumpyDQN(4, 32, 32, 4, seed=42, lr=DEFAULT_LR)
        self.target_model = NumpyDQN(4, 32, 32, 4, seed=42, lr=DEFAULT_LR)
        self.target_model.copy_from(self.model)
        self._replay_cap = 8000
        self.replay: list[tuple] = []
        self.anchor_replay: list[tuple] = []
        self._replay_pos = 0
        self.economy_history = collections.deque(maxlen=ECONOMY_HISTORY_LEN)
        self.batch_size = 128
        self.gamma = 0.90
        self.target_update_freq = 100
        self.training_steps = 0
        self.last_loss = 0.0
        self.epsilon = DEFAULT_EPSILON

        self.num_agents = num_agents
        self.tick_count = 0
        self.sim_day = 1
        self.food_availability = 240
        self.num_trades = 0
        self.num_known_trades = 0
        self.player_shifts = 0
        self.agents: list[dict] = []
        self.agent_by_id: dict[str, dict] = {}
        self.last_step_at = time.time()

        self._init_agents()
        loaded = False if retrain else self.load_checkpoint()
        if loaded:
            # Keep a dedicated immutable anchor buffer of canonical survival regimes so
            # live online updates can adapt smoothly without catastrophic forgetting.
            self._populate_synthetic_replay(count=ANCHOR_REPLAY_SIZE, seed=7, target="anchor")
            self._refresh_agent_q_values()
            sanity = self.check_sanity_states()
            if not all(v["ok"] for v in sanity.values()):
                print(f"[agent_world] warn: loaded checkpoint failed sanity check {sanity}, retraining", flush=True)
                self._reset_dqn()
                self._warm_start_dqn()
                self.save_checkpoint(require_sanity=True)
            else:
                self.model.lr = LIVE_LR
        else:
            self._warm_start_dqn()
            self.save_checkpoint(require_sanity=True)
        self._record_economy_snapshot()

    @property
    def checkpoint_saved(self) -> bool:
        return self._checkpoint_saved

    @checkpoint_saved.setter
    def checkpoint_saved(self, value: bool) -> None:
        self._checkpoint_saved = bool(value)

    def _replay_append(self, item: tuple) -> None:
        if len(self.replay) < self._replay_cap:
            self.replay.append(item)
        else:
            self.replay[self._replay_pos] = item
            self._replay_pos = (self._replay_pos + 1) % self._replay_cap

    def _replay_clear(self) -> None:
        self.replay.clear()
        self.anchor_replay.clear()
        self._replay_pos = 0

    def _reset_dqn(self) -> None:
        self.model = NumpyDQN(4, 32, 32, 4, seed=42, lr=DEFAULT_LR)
        self.target_model = NumpyDQN(4, 32, 32, 4, seed=42, lr=DEFAULT_LR)
        self.target_model.copy_from(self.model)
        self._replay_clear()
        self.training_steps = 0
        self.last_loss = 0.0
        self.epsilon = DEFAULT_EPSILON

    def _refresh_agent_q_values(self) -> None:
        states = np.stack([norm_state(a["money"], a["food"], a["energy"], a["health"]) for a in self.agents])
        qs = self.model.forward(states)
        for a, q in zip(self.agents, qs):
            a["qValues"] = {ACTIONS[k]: round(float(q[k]), 2) for k in range(4)}

    def check_sanity_states(self) -> dict[str, dict]:
        """Verify learned Q-values pick rational survival actions on canonical edge states."""
        cases = [
            ("tired_full", (46.0, 10.0, 0.0, 8.0), "rest"),
            ("hungry_rich", (50.0, 1.0, 70.0, 8.0), "buy_food"),
            ("broke_fresh", (6.0, 6.0, 80.0, 9.0), "work"),
            ("surplus_ally", (60.0, 8.0, 75.0, 8.5), "ally"),
        ]
        results: dict[str, dict] = {}
        for label, st, expected in cases:
            q = self.model.forward(norm_state(*st)[None, :])[0]
            chosen = ACTIONS[int(np.argmax(q))]
            results[label] = {
                "state": list(st),
                "expected": expected,
                "chosen": chosen,
                "ok": chosen == expected,
                "qValues": {ACTIONS[k]: round(float(q[k]), 2) for k in range(4)},
            }
        return results

    def _format_sanity_summary(self, sanity: dict[str, dict]) -> str:
        passed = sum(1 for v in sanity.values() if v["ok"])
        parts = []
        for label, v in sanity.items():
            qv = v["qValues"]
            chosen = v["chosen"]
            exp = v["expected"]
            others = [val for act, val in qv.items() if act != chosen]
            margin = qv[chosen] - (max(others) if others else 0.0)
            status = "ok" if v["ok"] else f"FAIL(exp={exp})"
            parts.append(f"{label}={chosen}:{status}[m={margin:+.1f}]")
        return f"{passed}/{len(sanity)} " + " ".join(parts)

    def save_checkpoint(self, require_sanity: bool = False) -> bool:
        """Atomically persist DQN weights & training metadata to dqn_checkpoint.npz."""
        with self.lock:
            if require_sanity:
                sanity = self.check_sanity_states()
                if not all(v["ok"] for v in sanity.values()):
                    print(
                        f"[agent_world] warn: skipping checkpoint save (sanity failed: "
                        f"{self._format_sanity_summary(sanity)})",
                        flush=True,
                    )
                    return False
            snapshot = {
                "W1": self.model.params["W1"].astype(np.float32, copy=True),
                "b1": self.model.params["b1"].astype(np.float32, copy=True),
                "W2": self.model.params["W2"].astype(np.float32, copy=True),
                "b2": self.model.params["b2"].astype(np.float32, copy=True),
                "W3": self.model.params["W3"].astype(np.float32, copy=True),
                "b3": self.model.params["b3"].astype(np.float32, copy=True),
                "training_steps": np.array(self.training_steps, dtype=np.int64),
                "last_loss": np.array(self.last_loss, dtype=np.float32),
                "epsilon": np.array(self.epsilon, dtype=np.float32),
                "norm_version": np.array(NORM_VERSION, dtype=np.int64),
            }
            ckpt_path = self.checkpoint_path

        ckpt_dir = os.path.dirname(ckpt_path) or "."
        tmp_path = ""
        try:
            os.makedirs(ckpt_dir, exist_ok=True)
            fd, tmp_path = tempfile.mkstemp(prefix=".dqn_ckpt_", suffix=".tmp", dir=ckpt_dir)
            with os.fdopen(fd, "wb") as f:
                np.savez(f, **snapshot)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp_path, ckpt_path)
            tmp_path = ""
            with self.lock:
                self._checkpoint_saved = True
            return True
        except Exception as exc:
            print(f"[agent_world] warn: could not save checkpoint ({exc})", flush=True)
            if tmp_path:
                try:
                    if os.path.exists(tmp_path):
                        os.remove(tmp_path)
                except OSError:
                    pass
            return False

    def load_checkpoint(self) -> bool:
        """Load persisted DQN weights if present, valid, and matching expected shapes."""
        with self.lock:
            if not os.path.isfile(self.checkpoint_path):
                return False
            try:
                with np.load(self.checkpoint_path, allow_pickle=False) as data:
                    loaded_params: dict[str, np.ndarray] = {}
                    for k, shape in EXPECTED_PARAM_SHAPES.items():
                        if k not in data.files:
                            raise ValueError(f"missing key {k}")
                        arr = np.asarray(data[k], dtype=np.float32)
                        if arr.shape != shape:
                            raise ValueError(f"shape mismatch for {k}: got {arr.shape}, expected {shape}")
                        if not np.all(np.isfinite(arr)):
                            raise ValueError(f"non-finite values in {k}")
                        loaded_params[k] = arr.copy()
                    steps = int(np.asarray(data["training_steps"]).item()) if "training_steps" in data.files else 0
                    loss = float(np.asarray(data["last_loss"]).item()) if "last_loss" in data.files else 0.0
                    eps = float(np.asarray(data["epsilon"]).item()) if "epsilon" in data.files else DEFAULT_EPSILON
                    norm_ver = int(np.asarray(data["norm_version"]).item()) if "norm_version" in data.files else 1
                if norm_ver != NORM_VERSION:
                    print(
                        f"[agent_world] warn: checkpoint norm_version={norm_ver} != {NORM_VERSION}, retraining",
                        flush=True,
                    )
                    return False
                if not math.isfinite(loss):
                    loss = 0.0
                if not math.isfinite(eps):
                    eps = DEFAULT_EPSILON
                for k, arr in loaded_params.items():
                    self.model.params[k] = arr.copy()
                    self.target_model.params[k] = arr.copy()
                self.model.m = {k: np.zeros_like(v) for k, v in self.model.params.items()}
                self.model.v = {k: np.zeros_like(v) for k, v in self.model.params.items()}
                self.model.t = 0
                self.training_steps = max(0, steps)
                self.last_loss = max(0.0, loss)
                self.epsilon = max(MIN_EPSILON, min(1.0, eps))
                self.checkpoint_saved = True
                return True
            except Exception as exc:
                print(f"[agent_world] warn: could not load checkpoint ({exc}), warm-starting", flush=True)
                return False

    def _init_agents(self) -> None:
        self.agents = []
        self.agent_by_id = {}
        self.tick_count = 0
        self.sim_day = 1
        self.food_availability = 260
        self.num_trades = 0
        self.num_known_trades = 0
        self.player_shifts = 0
        self.economy_history.clear()
        rng = self.rng

        used_names = {c["name"] for c in NAMED_CAST}

        for i in range(self.num_agents):
            if i < len(NAMED_CAST):
                c = NAMED_CAST[i]
                aid = c["id"]
                name = c["name"]
                job = c["job"]
                color = c["color"]
                ax, az = c["anchor"]
                strategy = c["strategy"]
                is_named = True
                work_types = ("bank",) if aid == "guy" else ("office", "bank", "hotel")
                radius = 320.0
            else:
                aid = f"cit_{i - len(NAMED_CAST):03d}"
                for _ in range(12):
                    fn = rng.choice(FIRST_NAMES)
                    ln = rng.choice(LAST_NAMES)
                    name = f"{fn} {ln}"
                    if name not in used_names:
                        used_names.add(name)
                        break
                job, jtype = rng.choice(JOBS)
                color = OUTFIT_COLORS[i % len(OUTFIT_COLORS)]
                # Put first 36 visible citizens clustered right around Times Square / Midtown!
                if i < 36:
                    ax, az = rng.uniform(-220, 220), rng.uniform(-220, 220)
                    radius = 290.0
                elif i < 48:
                    # Wall St / FiDi crew around Guy
                    ax, az = -2140.0 + rng.uniform(-220, 220), 5600.0 + rng.uniform(-220, 220)
                    radius = 320.0
                else:
                    ax, az = rng.uniform(-1600, 1400), rng.uniform(-1600, 3200)
                    radius = 450.0
                # Mix strategies inspired by dqn_agents_ref.py (majority adaptive DQN!)
                strategy = "adaptive" if rng.random() < 0.80 else rng.choice(("worker", "survivalist", "risk-taker"))
                is_named = False
                work_types = (jtype, "office", "bank")

            home_v = pick_nearby_venue(self.venues, ("apartment", "park", "hotel"), ax, az, radius, rng)
            work_v = pick_nearby_venue(self.venues, work_types, ax, az, radius, rng)
            food_v = pick_nearby_venue(self.venues, ("grocery", "bodega", "cafe", "pizza", "diner", "bakery"), ax, az, radius, rng)
            rest_v = pick_nearby_venue(self.venues, ("park", "cafe", "apartment"), ax, az, radius, rng)

            start_money = round(rng.uniform(14.0, 58.0), 1)
            start_food = round(rng.uniform(2.0, 8.5), 1)
            start_energy = round(rng.uniform(35.0, 95.0), 1)
            start_health = round(rng.uniform(5.5, 9.8), 1)
            start_action = "work" if i % 3 == 0 else ("buy_food" if i % 3 == 1 else "rest")
            v_map = {"work": work_v, "buy_food": food_v, "rest": rest_v, "ally": food_v}
            tv = v_map[start_action]

            a = {
                "idx": i,
                "id": aid,
                "name": name,
                "isNamed": is_named,
                "visible": i < 40,  # 4 named + 36 visible walking citizens!
                "job": job,
                "color": color,
                "strategy": strategy,
                "money": start_money,
                "food": start_food,
                "energy": start_energy,
                "health": start_health,
                "alive": True,
                "action": start_action,
                "qValues": {"rest": 0.0, "work": 0.0, "buy_food": 0.0, "ally": 0.0},
                "interacted": {},
                "allies": [],
                "playerAlly": False,
                "homeVenue": home_v,
                "workVenue": work_v,
                "foodVenue": food_v,
                "restVenue": rest_v,
                "targetVenue": tv,
                "statusText": self._describe_action(start_action, tv["name"]),
                "recent": [],
                "modelIndex": i % 16,
            }
            self.agents.append(a)
            self.agent_by_id[aid] = a

    def _describe_action(self, action: str, venue_name: str) -> str:
        if action == "work":
            return f"Working shift at {venue_name}"
        if action == "buy_food":
            return f"Getting food at {venue_name}"
        if action == "rest":
            return f"Recharging at {venue_name}"
        return f"Meeting allies near {venue_name}"

    def _compute_reward(
        self,
        action: str,
        m_s: str,
        f_s: str,
        e_s: str,
        h_s: str,
        succeeded: bool,
        num_allies: int,
        num_interacted: int,
        money: float | None = None,
        food: float | None = None,
        energy: float | None = None,
        health: float | None = None,
    ) -> float:
        """Reward shaping faithful to dqn_agents_ref.py with crisp separation on survival edge cases."""
        r = 0.0
        if not succeeded:
            r -= 18.0
        if action == "rest":
            r += {"low_energy": 36, "medium_energy": 2, "high_energy": -16}[e_s]
            r += {"low_health": 24, "medium_health": -2, "high_health": -10}[h_s]
            r += {"low_food": -10, "medium_food": 5, "high_food": 6}[f_s]
            r += {"low_money": -4, "medium_money": 3, "high_money": 6}[m_s]
            if energy is not None and food is not None and energy < 25.0 and food >= 1.0:
                r += 18.0
        elif action == "work":
            r += {"low_money": 30, "medium_money": 12, "high_money": 2}[m_s]
            r += {"low_energy": -28, "medium_energy": 8, "high_energy": 14}[e_s]
            r += {"low_food": -12, "medium_food": 6, "high_food": 10}[f_s]
            r += {"low_health": -16, "medium_health": 8, "high_health": 12}[h_s]
            if money is not None and energy is not None and food is not None:
                if money < 20.0 and energy > 25.0 and food >= 1.0:
                    r += 16.0
        elif action == "buy_food":
            r += {"low_food": 38, "medium_food": -2, "high_food": -30}[f_s]
            r += {"low_money": -14, "medium_money": 8, "high_money": 12}[m_s]
            r += {"low_energy": -16, "medium_energy": 0, "high_energy": 2}[e_s]
            r += {"low_health": 8, "medium_health": 4, "high_health": -2}[h_s]
            if food is not None and food >= 7.5:
                r -= 20.0
            if energy is not None and energy < 12.0:
                r -= 18.0
            if food is not None and money is not None and food < 2.0 and money >= 15.0:
                r += 16.0
        elif action == "ally":
            r += {"low_money": -18, "medium_money": 2, "high_money": 16}[m_s]
            r += {"low_energy": -24, "medium_energy": 2, "high_energy": 16}[e_s]
            r += {"low_food": -10, "medium_food": 4, "high_food": 12}[f_s]
            r += {"low_health": -12, "medium_health": 6, "high_health": 12}[h_s]
            if num_allies < 6 and num_interacted >= 1:
                r += 10.0
            elif num_allies >= 6:
                r += 4.0
            if money is not None and energy is not None and food is not None and health is not None:
                if money >= 35.0 and energy > 45.0 and food >= 5.0 and health >= 5.5:
                    r += 18.0
        return r

    def _populate_synthetic_replay(self, count: int = ANCHOR_REPLAY_SIZE, seed: int = 7, target: str = "replay") -> None:
        """Populate replay or dedicated anchor buffer with broad survival states plus explicit edge-case regimes."""
        rng = np.random.default_rng(seed)
        broad_count = int(count * 0.64)
        edge_count = max(0, count - broad_count)
        per_regime = edge_count // 4
        if target == "anchor":
            self.anchor_replay.clear()

        def append_item(item: tuple) -> None:
            if target == "anchor":
                self.anchor_replay.append(item)
            else:
                self._replay_append(item)

        def add_transition(money: float, food: float, energy: float, health: float, act_idx: int) -> None:
            act = ACTIONS[act_idx]
            m_s, f_s, e_s, h_s = evaluate_state_buckets(money, food, energy, health)
            nm, nf, ne, nh = money, food, energy, health
            ok = False
            if act == "rest" and food >= 0.7:
                nf = max(0.0, food - 0.7)
                ne = min(100.0, energy + 22.0)
                nh = min(10.0, health + 0.9)
                ok = True
            elif act == "work" and health > 1.0 and energy > 12.0 and food >= 0.7:
                nm = min(500.0, money + 14.0)
                nf = max(0.0, food - 0.7)
                ne = max(0.0, energy - 11.5)
                nh = max(0.5, health - 0.25)
                ok = True
            elif act == "buy_food" and money >= 9.0:
                nm = money - 9.0
                nf = min(12.0, food + 4.0)
                ne = max(0.0, energy - 5.0)
                ok = True
            elif act == "ally" and money >= 12.0 and energy > 22.0 and food >= 1.0:
                nm = money - 6.0
                ne = max(0.0, energy - 14.0)
                ok = True
            rew = self._compute_reward(
                act, m_s, f_s, e_s, h_s, ok, int(rng.integers(0, 4)), 3,
                money=money, food=food, energy=energy, health=health,
            )
            append_item((
                norm_state(money, food, energy, health),
                act_idx,
                rew,
                norm_state(nm, nf, ne, nh),
                0.0,
            ))

        for _ in range(broad_count):
            add_transition(
                float(rng.uniform(0.0, 220.0)),
                float(rng.uniform(0.0, 12.0)),
                float(rng.uniform(0.0, 100.0)),
                float(rng.uniform(1.0, 10.0)),
                int(rng.integers(0, 4)),
            )

        # Edge-case regimes covering every canonical action decision across all 4 actions
        for k in range(per_regime):
            act_idx = k % 4
            # 1) Exhausted with plenty of food -> rest
            add_transition(
                float(rng.uniform(10.0, 200.0)),
                float(rng.uniform(7.5, 12.0)),
                float(rng.uniform(0.0, 15.0)),
                float(rng.uniform(2.0, 10.0)),
                act_idx,
            )
            # 2) Hungry with cash on hand -> buy_food
            add_transition(
                float(rng.uniform(15.0, 200.0)),
                float(rng.uniform(0.0, 2.0)),
                float(rng.uniform(20.0, 100.0)),
                float(rng.uniform(2.0, 10.0)),
                act_idx,
            )
            # 3) Low money with high energy -> work
            add_transition(
                float(rng.uniform(0.0, 12.0)),
                float(rng.uniform(1.5, 10.0)),
                float(rng.uniform(40.0, 100.0)),
                float(rng.uniform(3.0, 10.0)),
                act_idx,
            )
            # 4) Surplus cash & healthy vitals -> ally
            add_transition(
                float(rng.uniform(35.0, 200.0)),
                float(rng.uniform(5.0, 12.0)),
                float(rng.uniform(45.0, 100.0)),
                float(rng.uniform(5.5, 10.0)),
                act_idx,
            )

        remainder = count - broad_count - (per_regime * 4)
        for _ in range(remainder):
            add_transition(
                float(rng.uniform(0.0, 220.0)),
                float(rng.uniform(0.0, 12.0)),
                float(rng.uniform(0.0, 100.0)),
                float(rng.uniform(1.0, 10.0)),
                int(rng.integers(0, 4)),
            )

    def _warm_start_dqn(self) -> None:
        """Synthetic experience pre-training on immutable anchor buffer for converged, well-separated Q-values."""
        self._replay_clear()
        self._populate_synthetic_replay(count=ANCHOR_REPLAY_SIZE, seed=7, target="anchor")
        self.model.lr = WARM_START_LR_MAX

        for step in range(WARM_START_STEPS):
            frac = step / max(1, WARM_START_STEPS - 1)
            self.model.lr = WARM_START_LR_MAX + (WARM_START_LR_MIN - WARM_START_LR_MAX) * frac
            self._train_from_replay(mix_anchor=False)
        self.target_model.copy_from(self.model)

        # Drop to a gentler live online learning rate once warm-start has converged
        self.model.lr = LIVE_LR
        self._refresh_agent_q_values()
        sanity = self.check_sanity_states()
        print(
            f"[agent_world] warm-start sanity {self._format_sanity_summary(sanity)} "
            f"(steps={self.training_steps}, loss={self.last_loss:.2f})",
            flush=True,
        )

    def _train_from_replay(self, mix_anchor: bool = True) -> None:
        n_anchor = len(self.anchor_replay)
        n_live = len(self.replay)
        if mix_anchor and n_anchor > 0 and n_live > 0:
            n_anc_take = min(n_anchor, int(round(self.batch_size * ANCHOR_BATCH_RATIO)))
            n_live_take = min(n_live, self.batch_size - n_anc_take)
            if n_anc_take + n_live_take < self.batch_size:
                n_anc_take = min(n_anchor, self.batch_size - n_live_take)
            batch = [self.anchor_replay[i] for i in self.rng.sample(range(n_anchor), n_anc_take)]
            batch.extend(self.replay[i] for i in self.rng.sample(range(n_live), n_live_take))
        elif n_anchor >= self.batch_size and (not mix_anchor or n_live == 0):
            batch = [self.anchor_replay[i] for i in self.rng.sample(range(n_anchor), self.batch_size)]
        elif n_live >= self.batch_size:
            batch = [self.replay[i] for i in self.rng.sample(range(n_live), self.batch_size)]
        else:
            return
        states = np.stack([b[0] for b in batch])
        actions = np.array([b[1] for b in batch], dtype=np.int64)
        rewards = np.array([b[2] for b in batch], dtype=np.float32)
        next_states = np.stack([b[3] for b in batch])
        dones = np.array([b[4] for b in batch], dtype=np.float32)

        next_q = self.target_model.forward(next_states)
        max_next_q = np.max(next_q, axis=1)
        targets = rewards + self.gamma * max_next_q * (1.0 - dones)
        self.last_loss = self.model.train_step(states, actions, targets)
        self.training_steps += 1
        if self.training_steps % self.target_update_freq == 0:
            self.target_model.copy_from(self.model)

    def _choose_action(self, a: dict, q_vec: np.ndarray) -> tuple[int, str]:
        strat = a["strategy"]
        if strat == "worker":
            if (a["energy"] < 20 or a["health"] < 2.5) and a["food"] >= 1:
                return 0, "rest"
            if a["food"] < 1.5 and a["money"] >= 9:
                return 2, "buy_food"
            return 1, "work"
        if strat == "survivalist":
            if (a["energy"] < 48 or a["health"] < 5.0) and a["food"] >= 1:
                return 0, "rest"
            if a["food"] < 3.8 and a["money"] >= 9:
                return 2, "buy_food"
            return 1, "work"
        if strat == "risk-taker":
            if a["money"] >= 14 and a["energy"] > 35 and self.rng.random() < 0.25:
                return 3, "ally"
            if a["energy"] < 10 and a["food"] >= 1:
                return 0, "rest"
            if a["food"] < 1.0 and a["money"] >= 9:
                return 2, "buy_food"
            return 1, "work"

        # Default: live DQN adaptive policy (epsilon-greedy)
        if self.rng.random() < self.epsilon:
            idx = self.rng.randint(0, 3)
        else:
            idx = int(np.argmax(q_vec))
        return idx, ACTIONS[idx]

    def step_world(self) -> None:
        should_save = False
        with self.lock:
            self.tick_count += 1
            alive_count = sum(1 for a in self.agents if a["alive"])
            restock = max(8, round(28 * (alive_count / 120.0)))
            self.food_availability = min(500, self.food_availability + restock)
            if self.tick_count % 30 == 0:
                self.sim_day += 1
                # Subtle living rent/upkeep per sim day so wealthy agents don't pin at $500 forever
                for a in self.agents:
                    if a["alive"] and a["money"] > 25.0:
                        a["money"] = round(max(0.0, a["money"] - 3.5), 1)

            # Batch-evaluate Q-values for all agents (ultra fast in numpy!)
            states = np.stack([norm_state(a["money"], a["food"], a["energy"], a["health"]) for a in self.agents])
            q_all = self.model.forward(states)

            # Advance a subset of 20 citizens per tick so visible agents transition smoothly every ~12-18s
            # while always keeping the 4 named AI stars fresh.
            for idx, a in enumerate(self.agents):
                a["qValues"] = {ACTIONS[k]: round(float(q_all[idx, k]), 2) for k in range(4)}
                if not a["alive"]:
                    # Gentle Free-City respawn so the neighborhood never becomes empty
                    if self.rng.random() < 0.15:
                        a["alive"] = True
                        a["money"] = 22.0
                        a["food"] = 4.0
                        a["energy"] = 65.0
                        a["health"] = 7.5
                    continue

                if not (idx < 4 or ((idx + self.tick_count) % 3 == 0)):
                    continue

                old_money, old_food, old_energy, old_health = a["money"], a["food"], a["energy"], a["health"]
                old_vec = states[idx]
                m_s, f_s, e_s, h_s = evaluate_state_buckets(old_money, old_food, old_energy, old_health)
                act_idx, act = self._choose_action(a, q_all[idx])
                succeeded = False

                if act == "rest":
                    if a["food"] >= 0.7:
                        a["food"] = max(0.0, a["food"] - 0.7)
                        a["energy"] = min(100.0, a["energy"] + 22.0)
                        a["health"] = min(10.0, a["health"] + 0.9)
                        succeeded = True
                    else:
                        a["health"] = max(1.0, a["health"] - 0.4)
                    tv = a["restVenue"]

                elif act == "work":
                    if a["health"] > 1.0 and a["energy"] > 12.0 and a["food"] >= 0.7:
                        pay = 12.0 + (4.0 if a["job"] in ("Financial Analyst", "Trader", "Architect", "Software Dev") else 0.0)
                        a["money"] = min(500.0, a["money"] + pay)
                        a["food"] = max(0.0, a["food"] - 0.7)
                        a["energy"] = max(0.0, a["energy"] - 11.5)
                        a["health"] = max(1.0, a["health"] - 0.25)
                        succeeded = True
                    else:
                        a["energy"] = max(0.0, a["energy"] - 4.0)
                    tv = a["workVenue"]

                elif act == "buy_food":
                    if a["money"] >= 9.0:
                        if self.food_availability >= 4:
                            a["money"] -= 9.0
                            a["food"] = min(12.0, a["food"] + 4.0)
                            a["energy"] = max(0.0, a["energy"] - 5.0)
                            self.food_availability -= 4
                            succeeded = True
                        elif a["money"] >= 12.0:
                            # Peer-to-peer food trade from dqn_agents_ref.py (random offset scan)
                            n_agents = len(self.agents)
                            offset = self.rng.randint(0, n_agents - 1) if n_agents > 0 else 0
                            partner = None
                            for k in range(n_agents):
                                p = self.agents[(offset + k) % n_agents]
                                if p["idx"] != idx and p["alive"] and p["food"] >= 6.0:
                                    partner = p
                                    break
                            if partner:
                                a["money"] -= 12.0
                                a["food"] = min(12.0, a["food"] + 2.5)
                                a["energy"] = max(0.0, a["energy"] - 5.0)
                                partner["money"] = min(500.0, partner["money"] + 12.0)
                                partner["food"] = max(0.0, partner["food"] - 2.5)
                                pid = partner["id"]
                                known = pid in a["interacted"]
                                a["interacted"][pid] = round(a["interacted"].get(pid, 0.0) + 1.0, 1)
                                partner["interacted"][a["id"]] = round(partner["interacted"].get(a["id"], 0.0) + 0.5, 1)
                                self.num_trades += 1
                                if known:
                                    self.num_known_trades += 1
                                succeeded = True
                    tv = a["foodVenue"]

                else:  # ally
                    if a["money"] >= 12.0 and a["energy"] > 22.0 and a["food"] >= 1.0:
                        my_npc_allies = sum(1 for oid in a["allies"] if oid != "player")
                        other = None
                        n_agents = len(self.agents)
                        if my_npc_allies < 8 and n_agents > 1:
                            for _ in range(6):
                                cand = self.agents[self.rng.randint(0, n_agents - 1)]
                                if (
                                    cand["idx"] != idx
                                    and cand["alive"]
                                    and cand["id"] not in a["allies"]
                                    and sum(1 for oid in cand["allies"] if oid != "player") < 8
                                ):
                                    other = cand
                                    break
                        if other is not None:
                            a["money"] -= 6.0
                            a["energy"] = max(0.0, a["energy"] - 14.0)
                            oid = other["id"]
                            a["interacted"][oid] = round(a["interacted"].get(oid, 0.0) + 1.2, 1)
                            other["interacted"][a["id"]] = round(other["interacted"].get(a["id"], 0.0) + 1.2, 1)
                            a["allies"].append(oid)
                            other["allies"].append(a["id"])
                            succeeded = True
                        else:
                            # Already at ally cap or no unmaxed new peer found: free hangout upkeep
                            a["energy"] = max(0.0, a["energy"] - 3.0)
                            npc_existing = [oid for oid in a["allies"] if oid != "player" and oid in self.agent_by_id]
                            if npc_existing:
                                friend = self.agent_by_id[self.rng.choice(npc_existing)]
                                fid = friend["id"]
                                a["interacted"][fid] = round(a["interacted"].get(fid, 0.0) + 0.3, 1)
                                friend["interacted"][a["id"]] = round(friend["interacted"].get(a["id"], 0.0) + 0.3, 1)
                            succeeded = True
                    tv = a["foodVenue"] if self.rng.random() < 0.6 else a["restVenue"]

                # Gentle Free-City baseline rounding & keep simulation vibrant
                a["money"] = round(max(0.0, a["money"]), 1)
                a["food"] = round(max(0.0, min(12.0, a["food"])), 1)
                a["energy"] = round(max(0.0, min(100.0, a["energy"])), 1)
                a["health"] = round(max(0.5, min(10.0, a["health"])), 1)

                a["action"] = act
                a["targetVenue"] = tv
                a["statusText"] = self._describe_action(act, tv["name"])
                a["recent"].append({"t": self.tick_count, "a": act, "ok": succeeded, "v": tv["name"]})
                if len(a["recent"]) > 6:
                    a["recent"].pop(0)

                rew = self._compute_reward(
                    act, m_s, f_s, e_s, h_s, succeeded, len(a["allies"]), len(a["interacted"]),
                    money=old_money, food=old_food, energy=old_energy, health=old_health,
                )
                new_vec = norm_state(a["money"], a["food"], a["energy"], a["health"])
                self._replay_append((old_vec, act_idx, rew, new_vec, 0.0))

            # Run 2 live DQN replay gradient updates per simulation tick & gently decay epsilon
            self._train_from_replay()
            self._train_from_replay()
            self.epsilon = max(MIN_EPSILON, self.epsilon * EPSILON_DECAY)
            self.last_step_at = time.time()
            self._record_economy_snapshot()
            should_save = (self.tick_count % CHECKPOINT_INTERVAL_TICKS == 0)
        if should_save:
            self.save_checkpoint(require_sanity=True)

    def _count_total_allies(self) -> int:
        """Count unique undirected alliances so NPC-player links are never dropped by // 2."""
        edges: set[tuple[str, str]] = set()
        for a in self.agents:
            aid = a["id"]
            for oid in a["allies"]:
                edges.add((aid, oid) if aid < oid else (oid, aid))
        return len(edges)

    def _record_economy_snapshot(self) -> None:
        alive = sum(1 for a in self.agents if a["alive"])
        avg_money = sum(a["money"] for a in self.agents) / max(1, alive)
        total_allies = self._count_total_allies()
        action_counts = {act: 0 for act in ACTIONS}
        for a in self.agents:
            if a["alive"]:
                action_counts[a["action"]] = action_counts.get(a["action"], 0) + 1
        self.economy_history.append({
            "t": int(self.tick_count),
            "day": int(self.sim_day),
            "avgMoney": round(avg_money, 1),
            "foodStock": int(self.food_availability),
            "totalTrades": int(self.num_trades),
            "totalAllies": int(total_allies),
            "rest": int(action_counts["rest"]),
            "work": int(action_counts["work"]),
            "buy_food": int(action_counts["buy_food"]),
            "ally": int(action_counts["ally"]),
            "loss": round(self.last_loss, 3),
        })

    def _find_clerk_for_venue(self, venue_id: str, venue_name: str) -> dict | None:
        alive_agents = [a for a in self.agents if a["alive"]]
        if not alive_agents:
            return None
        vid = venue_id.strip().lower()
        vname = venue_name.strip().lower()
        if vid or vname:
            for a in alive_agents:
                wv = a["workVenue"]
                if (vid and str(wv.get("id", "")).lower() == vid) or (
                    vname and vname in str(wv.get("name", "")).lower()
                ):
                    return a
            for a in alive_agents:
                tv = a["targetVenue"]
                if (vid and str(tv.get("id", "")).lower() == vid) or (
                    vname and vname in str(tv.get("name", "")).lower()
                ):
                    return a
        clerks = [a for a in alive_agents if a["job"] in CLERK_JOBS]
        return self.rng.choice(clerks if clerks else alive_agents)

    def apply_player_action(self, body: dict) -> dict:
        action = str(body.get("action") or "").lower()
        agent_id = str(body.get("agentId") or "")
        raw_amount = body.get("amount")
        try:
            amount = float(raw_amount) if raw_amount is not None else 10.0
        except (TypeError, ValueError):
            amount = 10.0
        if not math.isfinite(amount):
            amount = 10.0
        amount = max(1.0, min(100.0, amount))
        if action == "save":
            ok = self.save_checkpoint()
            if ok:
                return {
                    "ok": True,
                    "message": "DQN checkpoint saved.",
                    "checkpointSaved": True,
                    "checkpointPath": os.path.basename(self.checkpoint_path),
                }
            return {"ok": False, "error": "Failed to save DQN checkpoint."}
        if action == "reset":
            with self.lock:
                self.rng = random.Random(2026)
                self._reset_dqn()
                self._init_agents()
                self._warm_start_dqn()
                self._record_economy_snapshot()
            self.save_checkpoint()
            return {"ok": True, "message": "City economy reset."}
        with self.lock:
            if action == "restock_food":
                self.food_availability = min(500, self.food_availability + 120)
                return {"ok": True, "foodStock": int(self.food_availability)}
            if action == "player_buy":
                venue_id = str(body.get("venueId") or "")
                venue_name = str(body.get("venueName") or body.get("venue") or "")
                if self.food_availability > 0:
                    self.food_availability -= 1
                self.num_trades += 1
                bonus = round(max(2.0, min(15.0, amount * 0.5)), 1) if raw_amount is not None else 5.0
                clerk = self._find_clerk_for_venue(venue_id, venue_name)
                if clerk is not None:
                    clerk["money"] = round(min(500.0, clerk["money"] + bonus), 1)
                    q = self.model.forward(norm_state(clerk["money"], clerk["food"], clerk["energy"], clerk["health"])[None, :])[0]
                    clerk["qValues"] = {ACTIONS[k]: round(float(q[k]), 2) for k in range(4)}
                    place = venue_name or clerk["workVenue"]["name"]
                    msg = f"Player purchase boosted {clerk['name']} (+${bonus:.0f}) at {place}."
                else:
                    msg = "Player purchase stimulated the city market!"
                return {
                    "ok": True,
                    "message": msg,
                    "foodStock": int(self.food_availability),
                    "totalTrades": int(self.num_trades),
                }
            if action == "player_work":
                venue_name = str(body.get("venueName") or body.get("venue") or "").strip()
                self.player_shifts += 1
                self.food_availability = min(500, self.food_availability + 2)
                msg = (
                    f"Shift completed at {venue_name}! City supply +2."
                    if venue_name
                    else f"Player shift #{self.player_shifts} boosted Manhattan activity!"
                )
                return {
                    "ok": True,
                    "message": msg,
                    "foodStock": int(self.food_availability),
                    "totalTrades": int(self.num_trades),
                    "playerShifts": int(self.player_shifts),
                }

            a = self.agent_by_id.get(agent_id)
            if not a:
                return {"ok": False, "error": f"unknown agentId: {agent_id}"}
            if not a["alive"]:
                return {"ok": False, "error": f"agent {a['name']} is currently unavailable"}

            extra: dict = {}
            old_vec = norm_state(a["money"], a["food"], a["energy"], a["health"])
            if action == "tip":
                tip_amt = round(amount, 1)
                a["money"] = round(min(500.0, a["money"] + tip_amt), 1)
                a["health"] = round(min(10.0, a["health"] + 0.5), 1)
                msg = f"Tipped {a['name']} ${int(round(tip_amt))}!"
                act_idx = 1
                rew = 18.0
            elif action == "feed":
                a["food"] = round(min(12.0, a["food"] + 4.0), 1)
                a["energy"] = round(min(100.0, a["energy"] + 18.0), 1)
                a["health"] = round(min(10.0, a["health"] + 1.0), 1)
                msg = f"Bought food for {a['name']}!"
                act_idx = 2
                rew = 22.0
            elif action in ("befriend", "ally"):
                if a.get("playerAlly") or "player" in a["allies"]:
                    return {
                        "ok": True,
                        "alreadyAlly": True,
                        "message": f"Already allies with {a['name']}!",
                        "agent": self._serialize_agent(a),
                    }
                a["playerAlly"] = True
                if "player" not in a["allies"]:
                    a["allies"].append("player")
                a["energy"] = round(min(100.0, a["energy"] + 10.0), 1)
                msg = f"You and {a['name']} are now allies!"
                act_idx = 3
                rew = 20.0
                extra["alreadyAlly"] = False
            else:
                return {"ok": False, "error": f"unsupported action: {action}"}

            new_vec = norm_state(a["money"], a["food"], a["energy"], a["health"])
            self._replay_append((old_vec, act_idx, rew, new_vec, 0.0))
            self._train_from_replay()
            q = self.model.forward(new_vec[None, :])[0]
            a["qValues"] = {ACTIONS[k]: round(float(q[k]), 2) for k in range(4)}
            return {"ok": True, **extra, "message": msg, "agent": self._serialize_agent(a)}

    def _serialize_agent(self, a: dict, full: bool = False) -> dict:
        tv = a["targetVenue"]
        is_player_ally = bool(a.get("playerAlly") or "player" in a["allies"])
        npc_allies = [oid for oid in a["allies"] if oid != "player"]
        ally_names = (["You"] if is_player_ally else []) + [
            self.agent_by_id[aid]["name"] if aid in self.agent_by_id else aid
            for aid in npc_allies[: (5 if is_player_ally else 6)]
        ]
        out = {
            "id": a["id"],
            "name": a["name"],
            "isNamed": a["isNamed"],
            "job": a["job"],
            "color": a["color"],
            "strategy": a["strategy"],
            "money": a["money"],
            "food": a["food"],
            "energy": a["energy"],
            "health": a["health"],
            "alive": a["alive"],
            "action": a["action"],
            "actionLabel": ACTION_LABELS.get(a["action"], a["action"].upper()),
            "qValues": a["qValues"],
            "statusText": a["statusText"],
            "targetVenue": {
                "id": tv["id"],
                "name": tv["name"],
                "type": tv["type"],
                "x": tv.get("sidewalkX", tv["x"]),
                "z": tv.get("sidewalkZ", tv["z"]),
            },
            "allies": ally_names,
            "allyCount": len(npc_allies) + (1 if is_player_ally else 0),
            "playerAlly": is_player_ally,
            "modelIndex": a["modelIndex"],
        }
        if full:
            out["recent"] = a["recent"]
            out["interactedCount"] = len(a["interacted"])
        return out

    def get_summary(self) -> dict:
        with self.lock:
            alive = sum(1 for a in self.agents if a["alive"])
            avg_money = sum(a["money"] for a in self.agents) / max(1, alive)
            total_allies = self._count_total_allies()
            avg_allies = sum(len(a["allies"]) for a in self.agents if a["alive"]) / max(1, alive)
            action_counts = {act: 0 for act in ACTIONS}
            for a in self.agents:
                if a["alive"]:
                    action_counts[a["action"]] = action_counts.get(a["action"], 0) + 1
            return {
                "ok": True,
                "ready": True,
                "engine": "numpy-dqn-4-32-32-4",
                "source": "bestcoder99/Deep-Q-Network",
                "tick": self.tick_count,
                "day": self.sim_day,
                "totalAgents": self.num_agents,
                "alive": alive,
                "avgMoney": round(avg_money, 1),
                "foodStock": int(self.food_availability),
                "totalTrades": self.num_trades,
                "knownTrades": self.num_known_trades,
                "totalAllies": total_allies,
                "avgAllies": round(avg_allies, 1),
                "trainingSteps": self.training_steps,
                "loss": round(self.last_loss, 3),
                "epsilon": round(self.epsilon, 4),
                "checkpointSaved": bool(self._checkpoint_saved),
                "playerShifts": int(self.player_shifts),
                "actionCounts": action_counts,
                "venueCount": len(self.venues),
            }

    def get_economy_history(self) -> dict:
        with self.lock:
            return {
                "ok": True,
                "history": list(self.economy_history),
                "checkpointSaved": bool(self._checkpoint_saved),
                "checkpointPath": os.path.basename(self.checkpoint_path),
            }

    def get_world_state(self) -> dict:
        with self.lock:
            visible = [self._serialize_agent(a) for a in self.agents if a["visible"]]
            return {**self.get_summary(), "agents": visible}

    def get_agent(self, agent_id: str) -> dict | None:
        with self.lock:
            a = self.agent_by_id.get(agent_id)
            return self._serialize_agent(a, full=True) if a else None


WORLD: ManhattanAgentWorld | None = None


class AgentWorldHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def _send_json(self, code: int, payload: dict) -> None:
        data = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        try:
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, TimeoutError, OSError):
            pass

    def do_OPTIONS(self) -> None:
        try:
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "close")
            self.end_headers()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, TimeoutError, OSError):
            pass

    def do_GET(self) -> None:
        clean = urllib.parse.urlparse(self.path).path
        if WORLD is None:
            self._send_json(503, {"ok": False, "ready": False})
            return
        if clean == "/health-world":
            self._send_json(200, WORLD.get_summary())
            return
        if clean == "/world-state":
            self._send_json(200, WORLD.get_world_state())
            return
        if clean == "/economy-history":
            self._send_json(200, WORLD.get_economy_history())
            return
        if clean.startswith("/agent/"):
            aid = urllib.parse.unquote(clean[len("/agent/"):])
            rec = WORLD.get_agent(aid)
            if rec:
                self._send_json(200, {"ok": True, "agent": rec})
            else:
                self._send_json(404, {"ok": False, "error": "agent not found"})
            return
        self._send_json(404, {"ok": False, "error": "not found"})

    def do_POST(self) -> None:
        clean = urllib.parse.urlparse(self.path).path
        if clean == "/world-action" and WORLD is not None:
            raw_len = self.headers.get("Content-Length", "0")
            try:
                length = int(raw_len)
            except (TypeError, ValueError):
                self._send_json(400, {"ok": False, "error": "invalid Content-Length"})
                return
            if length < 0:
                self._send_json(400, {"ok": False, "error": "negative Content-Length"})
                return
            if length > 65536:
                self._send_json(413, {"ok": False, "error": "payload too large"})
                return
            try:
                raw = self.rfile.read(length) if length > 0 else b"{}"
                body = json.loads(raw.decode("utf-8"))
                if not isinstance(body, dict):
                    raise ValueError("json body must be an object")
            except Exception:
                self._send_json(400, {"ok": False, "error": "invalid json"})
                return
            res = WORLD.apply_player_action(body)
            self._send_json(200 if res.get("ok") else 400, res)
            return
        self._send_json(404, {"ok": False, "error": "not found"})

    def log_message(self, fmt: str, *args) -> None:
        pass


class ThreadedHTTPServer(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def _sim_loop(interval_s: float) -> None:
    while True:
        time.sleep(interval_s)
        if WORLD is not None:
            try:
                WORLD.step_world()
            except Exception as exc:
                print(f"[agent_world] tick error: {exc}", flush=True)


def main() -> None:
    global WORLD
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8768)
    ap.add_argument("--agents", type=int, default=120)
    ap.add_argument("--tick-secs", type=float, default=2.2)
    ap.add_argument("--retrain", action="store_true", help="Ignore saved DQN checkpoint and retrain warm-start policy")
    args = ap.parse_args()

    t0 = time.time()
    WORLD = ManhattanAgentWorld(num_agents=args.agents, retrain=args.retrain)
    # Run a few live steps so alliances & trades exist right when the player loads in
    for _ in range(12):
        WORLD.step_world()
    ckpt_status = "loaded/saved" if WORLD.checkpoint_saved else "unsaved"
    print(
        f"[agent_world] LIVE at http://{args.host}:{args.port}/ "
        f"({args.agents} DQN citizens, {len(WORLD.venues)} Manhattan venues, "
        f"steps={WORLD.training_steps}, loss={WORLD.last_loss:.3f}, eps={WORLD.epsilon:.3f}, "
        f"checkpoint={ckpt_status}, ready in {time.time() - t0:.2f}s)",
        flush=True,
    )

    bg = threading.Thread(target=_sim_loop, args=(args.tick_secs,), daemon=True)
    bg.start()

    srv = ThreadedHTTPServer((args.host, args.port), AgentWorldHandler)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        saved = WORLD.save_checkpoint(require_sanity=True) if WORLD is not None else False
        print(f"\n[agent_world] stopped (checkpoint saved={saved}).", flush=True)


if __name__ == "__main__":
    main()
