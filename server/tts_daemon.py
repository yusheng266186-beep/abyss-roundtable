"""盐湖之下的离线语音服务，模型加载和全部推理同驻一个工作线程。"""
import argparse
import asyncio
import json
import os
from pathlib import Path
import re
import signal
from concurrent.futures import ThreadPoolExecutor
from tempfile import NamedTemporaryFile
from time import perf_counter

os.environ.update(
    HF_HOME="/Volumes/TiPlus7100/Documents/antigravity-scratch/tts-voice-test/hf_cache",
    HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1",
)

MODEL = "mlx-community/Ming-3.0-tts-0.5B-bf16"
RATE = 44100
ROSTER = json.loads((Path(__file__).resolve().parents[1] / "config/roster.json").read_text("utf8"))
VOICES = {s["voice"]: s["emotions"] for s in ROSTER["seats"]}
VOICES[ROSTER["judgeVoice"]] = []
TAGS = set(ROSTER["tags"])
TAG = re.compile(r"\[[A-Za-z][\w -]*\]")
DIGITS = "零一二三四五六七八九"


def read_number(value):
    whole, _, fraction = value.partition(".")
    def digits(s):
        return "".join(DIGITS[int(c)] for c in s)

    if len(whole) > 4 or whole.startswith("0"):
        result = digits(whole)
    else:
        result = ""
        for i, c in enumerate(whole):
            if c != "0":
                if i and whole[i - 1] == "0":
                    result += "零"
                result += DIGITS[int(c)] + ("", "十", "百", "千")[len(whole) - i - 1]
        if result.startswith("一十"):
            result = result[1:]
    return result + ("点" + digits(fraction) if fraction else "")


def spoken(text):
    text = re.sub(r"(?<=\d)\s*[vV][sS]?\s*(?=\d)", "对", text)
    return re.sub(r"[0-9]+(?:\.[0-9]+)?", lambda m: read_number(m[0]), text)


def clean(text):
    text = re.sub(r"!?\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"(?m)^\s*(?:[-+>]\s*|\d+\.\s+)", "", text)
    text = re.sub(r"[*#`_~|]", "", text)
    text = TAG.sub(lambda m: m[0] if m[0] in TAGS else "", text)
    return " ".join(text.split())


def split_text(text):
    """按字幕长度选全篇断点，避免短尾句。标签跟随后文，座号和小数不拆。"""
    text = clean(text)
    units, pending = [], ""
    for token in re.findall(TAG.pattern + r"|\d{1,8}(?:[.vV]\d{1,8})?[号票]?|.", text):
        if token in TAGS or token.isspace():
            pending += token
        else:
            units.append((pending + token, token))
            pending = ""
    if not units:
        raise ValueError("没有可朗读的正文")
    size = len(units)
    cost = [float("inf")] * size + [0]
    end = [0] * size
    for i in range(size - 1, -1, -1):
        length = 0
        for j in range(i, size):
            token = units[j][1]
            length += len(token)
            if length > 40:
                break
            penalty = 0 if j + 1 == size or token in "。！？!?；…" else 12 if token in "，、：,;" else 80
            if j + 1 < size and units[j + 1][1] in "。，、！？；：…!?,”」）":
                penalty += 200
            score = cost[j + 1] + penalty + abs(32 - length) + 500 * max(0, 25 - length)
            if score < cost[i]:
                cost[i], end[i] = score, j + 1
    parts = []
    i = 0
    while i < size:
        j = end[i]
        raw = "".join(unit for unit, _ in units[i:j]) + (pending if j == size else "")
        parts.append((spoken(raw.strip()), TAG.sub("", raw).strip()))
        i = j
    return parts


def render(model, text, voice):
    import numpy as np
    result = next(model.generate(text=text, voice=voice, lang_code="zh", raw_text=True, trim_silence=False))
    if result.sample_rate != RATE:
        raise RuntimeError("模型采样率不匹配")
    samples = np.array(result.audio, dtype=np.float32).reshape(-1)
    if not samples.size or not np.isfinite(samples).all():
        raise RuntimeError("语音采样无效")
    samples -= samples.mean()
    active = np.flatnonzero(np.abs(samples) > max(0.001, np.max(np.abs(samples)) * 0.01))
    if not active.size:
        raise RuntimeError("模型仅返回静音")
    margin = round(RATE * 0.06)
    return samples[max(0, active[0] - margin):active[-1] + 1 + margin]


def synthesize(model, *, text, voice, outputPath, emotion=None, pauseMs=140):
    import numpy as np
    import soundfile as sf
    start = perf_counter()
    path = Path(outputPath)
    if path.suffix.lower() != ".wav" or not 0 <= pauseMs <= 5000:
        raise ValueError("请提供 WAV 路径与有效停顿")
    base = voice if voice in VOICES else ROSTER["judgeVoice"]
    selected = f"{base}_{emotion}" if emotion in VOICES[base] else base
    pause = np.zeros(round(RATE * pauseMs / 1000), dtype=np.float32)
    chunks, cues, count = [], [], 0
    for sentence, caption in split_text(text):
        try:
            samples = render(model, sentence, selected)
        except Exception:
            if selected == base:
                raise
            selected = base
            samples = render(model, sentence, base)
        if chunks:
            chunks.append(pause)
            count += len(pause)
        cues.append([count / RATE, caption])
        chunks.append(samples)
        count += len(samples)
    audio = np.concatenate(chunks)
    audio *= 10 ** (-1.5 / 20) / np.max(np.abs(audio))
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, suffix=".wav", delete=False) as temp:
        try:
            sf.write(temp.name, audio, RATE, subtype="PCM_16")
            os.replace(temp.name, path)
        finally:
            Path(temp.name).unlink(missing_ok=True)
    duration, elapsed = count / RATE, perf_counter() - start
    return dict(ok=True, cues=cues, duration=duration, sampleRate=RATE,
                genSec=elapsed, rtf=elapsed / duration)


def offline_snapshot():
    # 只核对推理文件，外置盘的离线缓存不含仓库说明等附属文件。
    from huggingface_hub import snapshot_download
    return Path(snapshot_download(MODEL, local_files_only=True,
                                  allow_patterns=["*.safetensors", "*.json", "*.txt"]))


def load():
    path = offline_snapshot()
    import mlx.core as mx
    from mlx_audio.tts.utils import load_model
    model = load_model(path)
    render(model, "天亮了。", ROSTER["judgeVoice"])
    return model, str(mx.default_device())


def create_app(worker):
    from aiohttp import web
    loop = asyncio.get_running_loop()
    model = None
    status = dict(ok=True, ready=False, model=MODEL, queueLength=0, device=None)

    async def warmup():
        nonlocal model
        model, device = await loop.run_in_executor(worker, load)
        status.update(ready=True, device=device)
        return status.copy()

    async def health(request):
        return web.json_response(status)

    async def generate(request):
        if not status["ready"]:
            raise web.HTTPServiceUnavailable()
        if request.content_type != "application/json":
            raise web.HTTPUnsupportedMediaType()
        try:
            data = await request.json()
            status["queueLength"] += 1
            try:
                result = await loop.run_in_executor(worker, lambda: synthesize(model, **data))
            finally:
                status["queueLength"] -= 1
        except (TypeError, ValueError, AttributeError):
            return web.json_response(dict(ok=False, error="合成参数有误"), status=400)
        except Exception as error:
            print("语音生成失败", type(error).__name__, flush=True)
            return web.json_response(dict(ok=False, error="语音生成失败"), status=500)
        return web.json_response(result)

    app = web.Application()
    app.add_routes([web.get("/health", health), web.post("/synthesize", generate)])
    return app, warmup


async def serve(host, port):
    from aiohttp import web
    stopped = asyncio.Event()
    for sig in (signal.SIGINT, signal.SIGTERM):
        asyncio.get_running_loop().add_signal_handler(sig, stopped.set)
    with ThreadPoolExecutor(max_workers=1) as worker:
        app, warmup = create_app(worker)
        runner = web.AppRunner(app, access_log=None)
        await runner.setup()
        try:
            await web.TCPSite(runner, host, port).start()
            print(json.dumps(await warmup()), flush=True)
            await stopped.wait()
        finally:
            await runner.cleanup()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=3911)
    args = parser.parse_args()
    asyncio.run(serve(args.host, args.port))
