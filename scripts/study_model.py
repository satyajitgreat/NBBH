"""Offline multilingual E5 inference for a single-device NBBH Study Room pilot."""
import json
import re
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock
from study_setup import FOLDER, FILES, check

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer


PORT = 4164
MODEL = "multilingual-e5-small"
INDEX = Path(__file__).resolve().parents[1] / "apps/customer/study/questions.json"


# Combine semantic similarity with a small lexical tie-break. For example,
# swapping voltage and resistance can reverse the answer to a physics question.
COMMON = set(("a an and is that will if do in how my it why the can this when what "
              "to me does i are of at on for where would you than there we did have my be "
              "if am will our tell us from which or about explain please so as some "
              "आती आते बनता सकती चाहिए चाहिए बताओ समझाओ बताइए होती दिखती किस वाला मुझे "
              "है हैं क्या कैसे क्यों होता होती होते में पर के की का और यह से तो जब को "
              "हो मुझे मेरे मेरी अगर इसमें हो जाए कभी भी नहीं").split())


def terms(text):
    return set(re.findall(r"[a-z0-9]+|[\u0900-\u0963]+", text.lower())) - COMMON


class Teacher:
    def __init__(self):
        for name, checksum in FILES.items():
            if not check(FOLDER / Path(name).name, checksum):
                raise ValueError("Check the installation with scripts/study_setup.py")
        self.tokenizer = Tokenizer.from_file(str(FOLDER / "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=160)
        self.tokenizer.enable_padding(pad_id=self.tokenizer.token_to_id("<pad>"), pad_token="<pad>")
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        options.inter_op_num_threads = 1
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")
        self.session = ort.InferenceSession(
            str(FOLDER / "model_quantized.onnx"), options, providers=["CPUExecutionProvider"]
        )
        self.lock = Lock()
        self.completed = 0
        self.ids, prompts = [], []
        for topic, sections in json.loads(INDEX.read_text(encoding="utf-8")).items():
            for i, translations in enumerate(sections):
                for question in translations:
                    self.ids.append((topic, i))
                    prompts.append(question)
        # Only public study material is indexed. Incoming questions stay local
        # to a request and never become part of this matrix.
        self.terms = [terms(p) for p in prompts]
        self.matrix = np.concatenate([self.embed(prompts[i:i+6]) for i in range(0, len(prompts), 6)])

    def embed(self, texts):
        batch = self.tokenizer.encode_batch(["query: " + text for text in texts])
        mask = np.array([entry.attention_mask for entry in batch], dtype=np.int64)
        feeds = {
            "input_ids": np.array([entry.ids for entry in batch], dtype=np.int64),
            "attention_mask": mask,
            "token_type_ids": np.zeros_like(mask),
        }
        output = self.session.run(None, {x.name: feeds[x.name] for x in self.session.get_inputs()})[0]
        pooled = (output * mask[:, :, None]).sum(axis=1) / mask.sum(axis=1, keepdims=True)
        return pooled / np.linalg.norm(pooled, axis=1, keepdims=True)

    def match(self, body):
        if not isinstance(body, dict) or set(body) - {"question", "previous", "topic"}:
            raise ValueError
        question, previous, topic = body.get("question"), body.get("previous"), body.get("topic")
        texts = [question] if previous is None else [question, previous]
        if any(not isinstance(s, str) or not 2 <= len(s.strip()) <= 360 for s in texts):
            raise ValueError
        if topic is not None and (not previous or not any(topic == name for name, _ in self.ids)):
            raise ValueError
        scores = self.matrix @ self.embed(texts).T
        self.completed += 1
        base = scores[:, 0]
        words = terms(question)
        overlap = np.array([len(words & other) / max(1, len(words | other))
                            for other in self.terms])
        ranked = base + 0.09 * overlap
        if previous:
            # A related prior topic helps disambiguate a pronoun. A clear,
            # unrelated question should still win on its own similarity.
            prior = topic or self.ids[scores[:, 1].argmax()][0]
            if topic or scores[:, 1].max() >= 0.84:
                ranked += np.array([0.035 if name == prior else 0 for name, _ in self.ids])
        best = ranked.argmax()
        name, index = self.ids[best]
        # Even unrelated questions can have high cosine similarity in E5.
        # Abstain without supporting vocabulary unless similarity is very high.
        evidence = any(words & other for other, key in zip(self.terms, self.ids, strict=True)
                       if key == (name, index))
        score = float(base[best])
        if not words or (not evidence and score < 0.94):
            score = 0.0
        return {"model": MODEL, "topic": name, "section": index,
                "score": round(score, 5)}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # Do not log URLs, questions or responses.

    def setup(self):
        super().setup()
        self.connection.settimeout(5)

    def allowed(self):
        return (self.headers.get("Host") == f"127.0.0.1:{PORT}"
                and not self.headers.get("Origin")
                and self.headers.get("X-NBBH-Tutor") == "1")

    def reply(self, code, data=None):
        content = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        if self.allowed() and self.path == "/health":
            return self.reply(200, {"model": MODEL, "inferences": teacher.completed,
                                    "busy": teacher.lock.locked()})
        self.reply(403)

    def do_POST(self):
        if not self.allowed() or self.path != "/ask":
            return self.reply(403)
        if not teacher.lock.acquire(blocking=False):
            return self.reply(429)
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size <= 12288 or self.headers.get_content_type() != "application/json":
                return self.reply(400)
            self.reply(200, teacher.match(json.loads(self.rfile.read(size))))
        except (ValueError, TypeError, KeyError):
            self.reply(400)
        except TimeoutError:
            self.reply(504)
        except ConnectionError:
            pass
        except Exception:
            self.reply(503)
        finally:
            teacher.lock.release()


if __name__ == "__main__":
    teacher = Teacher()
    with ThreadingHTTPServer(("127.0.0.1", PORT), Handler) as server:
        print(f"{MODEL} ready on 127.0.0.1:{PORT}", flush=True)
        server.serve_forever()
