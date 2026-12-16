#!/usr/bin/env python3
"""
"Hey Hafize" wake model pipeline: consent check, features, training, evaluation, int8 export and
model card. Pure numpy, so it runs free on a laptop or a GitHub runner; no audio leaves the machine.

The features are a line-by-line port of MfccExtractor in mobile/android (PersonalKeyword.kt): 16 kHz,
20 ms frames of 320 samples, 512-point FFT, 26 mel bands, MFCC 1..12. A golden file checked by the
Android unit tests keeps both sides identical.

A model is "ready" only when real, consented, multi-speaker data passes the gates below. A run on
synthetic or too little data still exports, but its card says ready: false and why, and the app
then refuses to load it. Gates live here and, independently, in TrainedKeyword.kt.

  python3 hey_hafize.py check  manifest.jsonl                 consent, licence and speaker split
  python3 hey_hafize.py train  manifest.jsonl --out build/     features, augmentation, training, evaluation, export
  python3 hey_hafize.py golden --out ../android/app/src/test/resources/wake-golden.txt
  python3 hey_hafize.py selftest                               synthetic end-to-end run (never ready)
"""
from __future__ import annotations

import argparse
import hashlib
import json
import struct
import sys
import wave
from dataclasses import dataclass
from pathlib import Path

import numpy as np

SAMPLE_RATE = 16_000
FRAME = 320
FFT = 512
MEL_BANDS = 26
COEFFS = 12
WINDOW = 60          # frames scored at once: 1.2 s
SEGMENTS = 6         # time segments pooled inside the window
HIDDEN = 32
MAGIC = b"HKWS"
FORMAT_VERSION = 1

# Release gates. TrainedKeyword.kt holds its own copy; the card cannot lower them.
GATES = {
    "minPositiveSpeakers": 20,
    "minPositiveTestClips": 100,
    "minNegativeHours": 5.0,
    "maxFalseRejectRate": 0.10,
    "maxFalseAcceptsPerHour": 0.5,
}
LABELS = {"positive", "negative", "noise"}
FEATURE_DIM = SEGMENTS * COEFFS + COEFFS


# --- features: port of MfccExtractor -----------------------------------------------------------

def _mel(hz: float) -> float: return 2595.0 * np.log10(1.0 + hz / 700.0)
def _hz(mel: float) -> float: return 700.0 * (10.0 ** (mel / 2595.0) - 1.0)


def _filters() -> np.ndarray:
    bins = FFT // 2 + 1
    low, high = _mel(20.0), _mel(SAMPLE_RATE / 2.0)
    points = [_hz(low + (high - low) * i / (MEL_BANDS + 1)) for i in range(MEL_BANDS + 2)]
    index = [min(bins - 1, int((FFT + 1) * p / SAMPLE_RATE)) for p in points]
    out = np.zeros((MEL_BANDS, bins))
    for m in range(MEL_BANDS):
        left, centre, right = index[m], index[m + 1], index[m + 2]
        for k in range(bins):
            if k < left or k > right: continue
            if k <= centre: out[m, k] = 1.0 if centre == left else (k - left) / (centre - left)
            else: out[m, k] = 1.0 if right == centre else (right - k) / (right - centre)
    return out


FILTERS = _filters()
DCT = np.array([[np.cos(np.pi * (k + 1) * (n + 0.5) / MEL_BANDS) for n in range(MEL_BANDS)] for k in range(COEFFS)])


def mfcc(frame: np.ndarray) -> np.ndarray:
    """MFCC 1..12 of one int16 frame, as MfccExtractor.features computes it."""
    n = min(len(frame), FFT)
    samples = frame[:n].astype(np.float64) / 32768.0
    previous = np.concatenate([[0.0], samples[:-1]])
    emphasised = samples - 0.97 * previous
    window = 0.54 - 0.46 * np.cos(2 * np.pi * np.arange(n) / (n - 1)) if n > 1 else np.ones(n)
    buffer = np.zeros(FFT)
    buffer[:n] = emphasised * window
    spectrum = np.fft.rfft(buffer)
    power = spectrum.real ** 2 + spectrum.imag ** 2
    log_mel = np.log(FILTERS @ power + 1e-10)
    return (DCT @ log_mel).astype(np.float32)


def frames_of(audio: np.ndarray) -> list[np.ndarray]:
    return [audio[i:i + FRAME] for i in range(0, len(audio) - FRAME + 1, FRAME)]


def pooled(window: np.ndarray) -> np.ndarray:
    """WINDOW x COEFFS MFCC -> mean-normalised, segment-pooled vector (TrainedKeyword.pool)."""
    centred = window - window.mean(axis=0, keepdims=True)
    size = WINDOW // SEGMENTS
    parts = [centred[s * size:(s + 1) * size].mean(axis=0) for s in range(SEGMENTS)]
    parts.append(centred.std(axis=0))
    return np.concatenate(parts).astype(np.float32)


def windows_of(features: np.ndarray, hop: int = 5) -> np.ndarray:
    if len(features) < WINDOW:
        features = np.concatenate([np.repeat(features[:1], WINDOW - len(features), axis=0), features]) if len(features) else np.zeros((WINDOW, COEFFS), np.float32)
    return np.stack([pooled(features[i:i + WINDOW]) for i in range(0, len(features) - WINDOW + 1, hop)])


def read_wav(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as handle:
        if handle.getframerate() != SAMPLE_RATE or handle.getnchannels() != 1 or handle.getsampwidth() != 2:
            raise ValueError(f"{path}: 16 kHz, mono, 16-bit PCM required")
        return np.frombuffer(handle.readframes(handle.getnframes()), dtype="<i2").copy()


def features_of(audio: np.ndarray) -> np.ndarray:
    frames = frames_of(audio)
    return np.stack([mfcc(f) for f in frames]) if frames else np.zeros((0, COEFFS), np.float32)


# --- data: consent, licence and a speaker split --------------------------------------------------

@dataclass
class Sample:
    path: Path
    label: str
    speaker: str
    source: str
    synthetic: bool


def check_manifest(manifest: Path) -> tuple[list[Sample], list[str]]:
    """Each line: {"path","label","speaker","consent":true,"consentAt","source","license"}."""
    samples, problems = [], []
    for number, line in enumerate(manifest.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip(): continue
        try: row = json.loads(line)
        except json.JSONDecodeError: problems.append(f"line {number}: not JSON"); continue
        label = row.get("label")
        if label not in LABELS: problems.append(f"line {number}: label must be one of {sorted(LABELS)}"); continue
        if label != "noise" and (row.get("consent") is not True or not row.get("consentAt")):
            problems.append(f"line {number}: no recorded consent, sample left out"); continue
        if row.get("source") != "own-recording" and not row.get("license"):
            problems.append(f"line {number}: third-party audio needs a licence, sample left out"); continue
        if label != "noise" and not row.get("speaker"):
            problems.append(f"line {number}: speaker id missing, sample left out"); continue
        path = (manifest.parent / row["path"]).resolve()
        if not path.is_file(): problems.append(f"line {number}: file missing"); continue
        samples.append(Sample(path, label, str(row.get("speaker", "noise")), str(row.get("source", "")), row.get("synthetic") is True))
    return samples, problems


def speaker_split(samples: list[Sample], test_share: float = 0.2) -> dict[str, str]:
    """Deterministic split by speaker id hash: no speaker is in both train and test."""
    speakers = sorted({s.speaker for s in samples if s.label != "noise"})
    return {speaker: ("test" if int(hashlib.sha256(speaker.encode()).hexdigest(), 16) % 100 < test_share * 100 else "train") for speaker in speakers}


def mix(clean: np.ndarray, noise: np.ndarray, snr_db: float, rng: np.random.Generator) -> np.ndarray:
    if len(noise) < len(clean): noise = np.tile(noise, len(clean) // max(1, len(noise)) + 1)
    start = int(rng.integers(0, len(noise) - len(clean) + 1))
    part = noise[start:start + len(clean)].astype(np.float64)
    signal = clean.astype(np.float64)
    gain = np.sqrt((np.mean(signal ** 2) + 1e-9) / ((np.mean(part ** 2) + 1e-9) * 10 ** (snr_db / 10)))
    return np.clip(signal + part * gain, -32768, 32767).astype(np.int16)


# --- model: standardised 84 -> 32 ReLU -> 1 sigmoid ------------------------------------------------

@dataclass
class Model:
    mean: np.ndarray
    scale: np.ndarray
    w1: np.ndarray   # HIDDEN x FEATURE_DIM
    b1: np.ndarray
    w2: np.ndarray   # HIDDEN
    b2: float

    def score(self, x: np.ndarray) -> np.ndarray:
        hidden = np.maximum(0.0, ((x - self.mean) / self.scale) @ self.w1.T + self.b1)
        return 1.0 / (1.0 + np.exp(-(hidden @ self.w2 + self.b2)))


def train_model(x: np.ndarray, y: np.ndarray, epochs: int = 300, rate: float = 0.05, seed: int = 7) -> Model:
    rng = np.random.default_rng(seed)
    mean, scale = x.mean(axis=0), x.std(axis=0) + 1e-6
    z = (x - mean) / scale
    w1 = rng.normal(0, np.sqrt(2.0 / FEATURE_DIM), (HIDDEN, FEATURE_DIM)); b1 = np.zeros(HIDDEN)
    w2 = rng.normal(0, np.sqrt(1.0 / HIDDEN), HIDDEN); b2 = 0.0
    weight = np.where(y > 0.5, 0.5 / max(1, y.sum()), 0.5 / max(1, (1 - y).sum()))
    for _ in range(epochs):
        h_pre = z @ w1.T + b1; h = np.maximum(0.0, h_pre)
        p = 1.0 / (1.0 + np.exp(-(h @ w2 + b2)))
        g = (p - y) * weight
        gw2 = h.T @ g; gb2 = g.sum()
        gh = np.outer(g, w2) * (h_pre > 0)
        gw1 = gh.T @ z; gb1 = gh.sum(axis=0)
        w1 -= rate * gw1 * 10; b1 -= rate * gb1 * 10; w2 -= rate * gw2 * 10; b2 -= rate * gb2 * 10
    return Model(mean.astype(np.float32), scale.astype(np.float32), w1.astype(np.float32), b1.astype(np.float32), w2.astype(np.float32), float(b2))


def quantize(model: Model) -> tuple[np.ndarray, np.ndarray]:
    """Symmetric int8 per hidden unit for the first layer, the bulk of the weights."""
    scales = np.maximum(np.abs(model.w1).max(axis=1), 1e-8) / 127.0
    return np.clip(np.round(model.w1 / scales[:, None]), -127, 127).astype(np.int8), scales.astype(np.float32)


def dequantized(model: Model) -> Model:
    q, scales = quantize(model)
    return Model(model.mean, model.scale, (q.astype(np.float32) * scales[:, None]), model.b1, model.w2, model.b2)


def encode(model: Model) -> bytes:
    """Big-endian, as java.io.DataInputStream reads it in TrainedKeyword.kt."""
    q, scales = quantize(model)
    out = bytearray(MAGIC)
    out += struct.pack(">iiiii", FORMAT_VERSION, WINDOW, SEGMENTS, COEFFS, HIDDEN)
    for array in (model.mean, model.scale): out += struct.pack(f">{FEATURE_DIM}f", *array)
    out += struct.pack(f">{HIDDEN}f", *scales)
    out += q.astype(">i1").tobytes()
    out += struct.pack(f">{HIDDEN}f", *model.b1)
    out += struct.pack(f">{HIDDEN}f", *model.w2)
    out += struct.pack(">f", model.b2)
    return bytes(out)


# --- evaluation and model card ---------------------------------------------------------------------

def stream_scores(model: Model, audio: np.ndarray) -> np.ndarray:
    feats = features_of(audio)
    if len(feats) < WINDOW: return np.zeros(0)
    return model.score(np.stack([pooled(feats[i - WINDOW:i]) for i in range(WINDOW, len(feats) + 1)]))


def wakes(scores: np.ndarray, threshold: float, confirm: int = 3, cooldown: int = 60) -> int:
    """Same rule as WakeVerifier: `confirm` frames in a row, then a cooldown."""
    count = streak = wait = 0
    for score in scores:
        if wait: wait -= 1; streak = 0; continue
        streak = streak + 1 if score >= threshold else 0
        if streak >= confirm: count += 1; streak = 0; wait = cooldown
    return count


def card_for(model_bytes: bytes, data: dict, metrics: dict) -> dict:
    reasons = []
    if data["synthetic"]: reasons.append("synthetic data")
    if data["positiveSpeakers"] < GATES["minPositiveSpeakers"]: reasons.append(f"positive speakers {data['positiveSpeakers']} < {GATES['minPositiveSpeakers']}")
    if data["positiveTestClips"] < GATES["minPositiveTestClips"]: reasons.append(f"positive test clips {data['positiveTestClips']} < {GATES['minPositiveTestClips']}")
    if data["negativeHours"] < GATES["minNegativeHours"]: reasons.append(f"negative audio {data['negativeHours']:.2f} h < {GATES['minNegativeHours']} h")
    if metrics["falseRejectRate"] > GATES["maxFalseRejectRate"]: reasons.append(f"false reject rate {metrics['falseRejectRate']:.3f} > {GATES['maxFalseRejectRate']}")
    if metrics["falseAcceptsPerHour"] > GATES["maxFalseAcceptsPerHour"]: reasons.append(f"false accepts/h {metrics['falseAcceptsPerHour']:.2f} > {GATES['maxFalseAcceptsPerHour']}")
    return {"name": "hey-hafize", "format": FORMAT_VERSION, "sha256": hashlib.sha256(model_bytes).hexdigest(), "bytes": len(model_bytes),
            "data": data, "metrics": metrics, "gates": GATES, "ready": not reasons, "notReadyBecause": reasons}


def card_line(card: dict) -> str:
    """The card in the flat key=value form TrainedKeyword.kt reads (no JSON library on the phone)."""
    d, m = card["data"], card["metrics"]
    return "\n".join([f"format={card['format']}", f"sha256={card['sha256']}", f"synthetic={str(d['synthetic']).lower()}",
                      f"positiveSpeakers={d['positiveSpeakers']}", f"positiveTestClips={d['positiveTestClips']}", f"negativeHours={d['negativeHours']:.4f}",
                      f"falseRejectRate={m['falseRejectRate']:.4f}", f"falseAcceptsPerHour={m['falseAcceptsPerHour']:.4f}", f"threshold={m['threshold']:.4f}"]) + "\n"


def build(samples: list[Sample], out: Path, seed: int = 7) -> dict:
    rng = np.random.default_rng(seed)
    split = speaker_split(samples)
    noise = [read_wav(s.path) for s in samples if s.label == "noise"]
    xs, ys, positive_test, negative_test = [], [], [], []
    for sample in samples:
        if sample.label == "noise": continue
        audio = read_wav(sample.path)
        part = split[sample.speaker]
        if part == "test":
            (positive_test if sample.label == "positive" else negative_test).append(audio); continue
        variants = [audio] + [mix(audio, noise[int(rng.integers(len(noise)))], float(snr), rng) for snr in (20, 10, 5)] if noise else [audio]
        for variant in variants:
            windows = windows_of(features_of(variant))
            if sample.label == "positive": windows = windows[-1:]  # the phrase ends the clip
            xs.append(windows); ys.append(np.full(len(windows), 1.0 if sample.label == "positive" else 0.0))
    if not xs or not positive_test or not negative_test: raise SystemExit("need positive and negative clips from both train and test speakers")
    x, y = np.concatenate(xs), np.concatenate(ys)
    model = dequantized(train_model(x, y, seed=seed))
    threshold = 0.8
    rejected = sum(1 for clip in positive_test if wakes(stream_scores(model, clip), threshold) == 0)
    negative_seconds = sum(len(clip) for clip in negative_test) / SAMPLE_RATE
    false_accepts = sum(wakes(stream_scores(model, clip), threshold) for clip in negative_test)
    metrics = {"threshold": threshold, "falseRejectRate": rejected / len(positive_test), "falseAcceptsPerHour": false_accepts / max(negative_seconds / 3600, 1e-9),
               "positiveTest": len(positive_test), "negativeTestSeconds": round(negative_seconds, 1)}
    data = {"synthetic": any(s.synthetic for s in samples), "positiveSpeakers": len({s.speaker for s in samples if s.label == "positive"}),
            "positiveTestClips": len(positive_test), "negativeHours": negative_seconds / 3600, "trainWindows": int(len(y))}
    model_bytes = encode(model)
    card = card_for(model_bytes, data, metrics)
    out.mkdir(parents=True, exist_ok=True)
    (out / "hey-hafize.hkws").write_bytes(model_bytes)
    (out / "hey-hafize.card").write_text(card_line(card))
    (out / "hey-hafize.card.json").write_text(json.dumps(card, indent=1))
    return card


# --- golden file and synthetic self-test -----------------------------------------------------------

def synthetic_audio(kind: str, seconds: float, rng: np.random.Generator) -> np.ndarray:
    t = np.arange(int(seconds * SAMPLE_RATE)) / SAMPLE_RATE
    if kind == "positive":  # a two-tone chirp standing in for the phrase: NOT speech
        tone = np.sin(2 * np.pi * (400 + 600 * t / seconds) * t) * (t > seconds - 1.1)
    else:
        tone = np.sin(2 * np.pi * rng.uniform(150, 3000) * t) * 0.3
    return np.clip((tone + rng.normal(0, 0.02, len(t))) * 12000, -32768, 32767).astype(np.int16)


def write_wav(path: Path, audio: np.ndarray) -> None:
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(1); handle.setsampwidth(2); handle.setframerate(SAMPLE_RATE); handle.writeframes(audio.astype("<i2").tobytes())


def selftest(root: Path) -> dict:
    rng = np.random.default_rng(3)
    root.mkdir(parents=True, exist_ok=True)
    lines = []
    for speaker in range(8):
        for index in range(4):
            for label in ("positive", "negative"):
                name = f"s{speaker}-{label}-{index}.wav"
                write_wav(root / name, synthetic_audio(label, 1.6 if label == "positive" else 4.0, rng))
                lines.append({"path": name, "label": label, "speaker": f"synthetic-{speaker}", "consent": True, "consentAt": "2026-12-16", "source": "own-recording", "synthetic": True})
    write_wav(root / "noise.wav", (rng.normal(0, 1500, SAMPLE_RATE * 5)).astype(np.int16))
    lines.append({"path": "noise.wav", "label": "noise", "source": "own-recording", "synthetic": True})
    lines.append({"path": "missing-consent.wav", "label": "positive", "speaker": "x", "source": "own-recording"})
    (root / "manifest.jsonl").write_text("\n".join(json.dumps(line) for line in lines) + "\n")
    samples, problems = check_manifest(root / "manifest.jsonl")
    card = build(samples, root / "build")
    card["manifestProblems"] = problems
    return card


def golden(out: Path) -> None:
    """Fixture for the Android unit tests: one frame's MFCC and one window's score through the encoded model."""
    rng = np.random.default_rng(11)
    audio = synthetic_audio("positive", 1.6, rng)
    frames = frames_of(audio)
    feats = np.stack([mfcc(f) for f in frames])
    x = np.stack([pooled(feats[-WINDOW:])])
    model = dequantized(train_model(np.concatenate([x, x + rng.normal(0, 1, x.shape)]), np.array([1.0, 0.0]), epochs=20))
    lines = ["# Generated by mobile/wake-model/hey_hafize.py golden; do not edit.",
             "frame=" + ",".join(str(int(v)) for v in frames[40]),
             "mfcc=" + ",".join(f"{v:.6f}" for v in mfcc(frames[40])),
             "window=" + ";".join(",".join(str(int(v)) for v in f) for f in frames[-WINDOW:]),
             "score=" + f"{float(model.score(x)[0]):.6f}",
             "model=" + encode(model).hex()]
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(lines) + "\n")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    check = sub.add_parser("check"); check.add_argument("manifest", type=Path)
    train = sub.add_parser("train"); train.add_argument("manifest", type=Path); train.add_argument("--out", type=Path, default=Path("build"))
    gold = sub.add_parser("golden"); gold.add_argument("--out", type=Path, required=True)
    test = sub.add_parser("selftest"); test.add_argument("--dir", type=Path, default=Path("build/selftest"))
    args = parser.parse_args(argv)
    if args.command == "check":
        samples, problems = check_manifest(args.manifest)
        split = speaker_split(samples)
        print(json.dumps({"usable": len(samples), "problems": problems, "testSpeakers": sorted(k for k, v in split.items() if v == "test")}, indent=1, ensure_ascii=False))
        return 0 if samples else 1
    if args.command == "train":
        samples, problems = check_manifest(args.manifest)
        for problem in problems: print("left out:", problem, file=sys.stderr)
        card = build(samples, args.out)
        print(json.dumps(card, indent=1, ensure_ascii=False))
        return 0
    if args.command == "golden":
        golden(args.out); return 0
    card = selftest(args.dir)
    print(json.dumps(card, indent=1, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
