"""Tests for the wake model pipeline: python3 -m unittest -v (numpy only)."""
import json
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np

import hey_hafize as hh


class PipelineTest(unittest.TestCase):
    def test_consent_licence_and_speaker_checks_leave_samples_out(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            hh.write_wav(root / "a.wav", np.zeros(hh.SAMPLE_RATE, np.int16))
            rows = [
                {"path": "a.wav", "label": "positive", "speaker": "p1", "consent": True, "consentAt": "2026-12-16", "source": "own-recording"},
                {"path": "a.wav", "label": "positive", "speaker": "p2", "source": "own-recording"},
                {"path": "a.wav", "label": "negative", "speaker": "p3", "consent": True, "consentAt": "2026-12-16", "source": "corpus"},
                {"path": "a.wav", "label": "positive", "consent": True, "consentAt": "2026-12-16", "source": "own-recording"},
                {"path": "gone.wav", "label": "negative", "speaker": "p4", "consent": True, "consentAt": "2026-12-16", "source": "own-recording"},
                {"path": "a.wav", "label": "noise", "source": "corpus", "license": "CC0"},
                {"path": "a.wav", "label": "cough"},
            ]
            (root / "m.jsonl").write_text("\n".join(json.dumps(r) for r in rows) + "\nnot json\n")
            samples, problems = hh.check_manifest(root / "m.jsonl")
            self.assertEqual([(s.label, s.speaker) for s in samples], [("positive", "p1"), ("noise", "noise")])
            self.assertEqual(len(problems), 6)

    def test_split_keeps_each_speaker_on_one_side(self):
        samples = [hh.Sample(Path("x"), "positive", f"sp{i}", "own-recording", False) for i in range(50)]
        split = hh.speaker_split(samples + samples)
        self.assertEqual(len(split), 50)
        self.assertTrue(0 < list(split.values()).count("test") < 50)

    def test_mfcc_is_finite_and_pooling_has_the_right_shape(self):
        audio = hh.synthetic_audio("positive", 1.6, np.random.default_rng(1))
        feats = hh.features_of(audio)
        self.assertEqual(feats.shape, (80, hh.COEFFS))
        self.assertTrue(np.isfinite(feats).all())
        self.assertEqual(hh.pooled(feats[-hh.WINDOW:]).shape, (hh.FEATURE_DIM,))

    def test_encoding_round_trips_through_int8(self):
        rng = np.random.default_rng(2)
        x = rng.normal(0, 1, (40, hh.FEATURE_DIM)).astype(np.float32)
        model = hh.train_model(x, (rng.random(40) > 0.5).astype(float), epochs=5)
        data = hh.encode(model)
        self.assertEqual(data[:4], b"HKWS")
        self.assertEqual(struct.unpack(">iiiii", data[4:24]), (1, hh.WINDOW, hh.SEGMENTS, hh.COEFFS, hh.HIDDEN))
        drift = np.abs(hh.dequantized(model).score(x) - model.score(x)).max()
        self.assertLess(drift, 0.05)

    def test_wake_rule_needs_three_frames_and_a_cooldown(self):
        self.assertEqual(hh.wakes(np.array([0.9, 0.9, 0.1, 0.9]), 0.8), 0)
        self.assertEqual(hh.wakes(np.array([0.9] * 3 + [0.9] * 60 + [0.9] * 3), 0.8), 2)
        self.assertEqual(hh.wakes(np.array([0.9] * 70), 0.8, cooldown=100), 1)

    def test_a_synthetic_run_exports_but_is_never_ready(self):
        with tempfile.TemporaryDirectory() as tmp:
            card = hh.selftest(Path(tmp))
            self.assertFalse(card["ready"])
            self.assertIn("synthetic data", card["notReadyBecause"])
            text = (Path(tmp) / "build" / "hey-hafize.card").read_text()
            self.assertIn("synthetic=true", text)
            blob = (Path(tmp) / "build" / "hey-hafize.hkws").read_bytes()
            self.assertIn("sha256=" + __import__("hashlib").sha256(blob).hexdigest(), text)

    def test_gates_list_every_reason(self):
        card = hh.card_for(b"x", {"synthetic": False, "positiveSpeakers": 25, "positiveTestClips": 120, "negativeHours": 6.0}, {"falseRejectRate": 0.05, "falseAcceptsPerHour": 0.2, "threshold": 0.8})
        self.assertTrue(card["ready"])
        card = hh.card_for(b"x", {"synthetic": False, "positiveSpeakers": 25, "positiveTestClips": 120, "negativeHours": 6.0}, {"falseRejectRate": 0.2, "falseAcceptsPerHour": 0.9, "threshold": 0.8})
        self.assertFalse(card["ready"])
        self.assertEqual(len(card["notReadyBecause"]), 2)


if __name__ == "__main__":
    unittest.main()
