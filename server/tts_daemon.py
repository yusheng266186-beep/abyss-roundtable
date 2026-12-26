"""盐湖之下的离线语音服务，模型加载和全部推理同驻一个工作线程。"""
import argparse
import asyncio
import json
import os
from pathlib import Path
import re
import signal
from concurrent.futures import ThreadPoolExecutor
from collections import OrderedDict
from secrets import compare_digest, token_hex
from threading import Event, Lock
from stat import S_ISLNK
from time import perf_counter

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT.parent / "tts-voice-test/hf_cache"
if CACHE.exists():
    os.environ.setdefault("HF_HOME", str(CACHE))
os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")

MODEL = os.environ.get("WEREWOLF_TTS_MODEL", "mlx-community/Ming-3.0-tts-0.5B-bf16")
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


class Cancelled(Exception):
    pass


def check(active):
    if active.is_set():
        raise Cancelled()


def valid_game(game):
    return isinstance(game, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,100}", game)


def write_audio(game, file, audio, cancelled, publishing):
    import soundfile as sf
    # 目录仅由裁判创建。逐层固定目录描述符，拒绝链接，录像删除后不能自行重建。
    root = os.environ.get("WEREWOLF_REPLAY_ROOT", ROOT / "replays")
    flags = os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW
    directory = os.open(root, flags)
    try:
        for part in (game, "audio"):
            child = os.open(part, flags, dir_fd=directory)
            os.close(directory)
            directory = child
        try:
            if S_ISLNK(os.stat(file, dir_fd=directory, follow_symlinks=False).st_mode):
                raise ValueError("禁止链接")
        except FileNotFoundError:
            pass
        check(cancelled)
        name = token_hex(16) + ".tmp"
        fd = os.open(name, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600, dir_fd=directory)
        try:
            with os.fdopen(fd, "wb") as temp:
                sf.write(temp, audio, RATE, format="WAV", subtype="PCM_16")
            with publishing:
                check(cancelled)
                os.replace(name, file, src_dir_fd=directory, dst_dir_fd=directory)
        finally:
            try:
                os.unlink(name, dir_fd=directory)
            except FileNotFoundError:
                pass
    finally:
        os.close(directory)


def synthesize(model, *, gameId, file, text=None, voice=None, emotion=None, segments=None,
               pauseMs=140, cache=None, cancelled=None, publishing=None):
    import numpy as np
    start = perf_counter()
    if not valid_game(gameId) or not re.fullmatch(r"(?:p-(?:[1-9]|1[0-2])|d-[1-9]\d*-0|[1-9]\d*-(?:[0-9]|1[0-2]))\.wav", file):
        raise ValueError("录音位置无效")
    if not 0 <= pauseMs <= 5000:
        raise ValueError("停顿无效")
    if segments is None:
        segments = [dict(text=text, voice=voice, emotion=emotion)]
    elif text is not None or not isinstance(segments, list) or not 1 <= len(segments) <= 12:
        raise ValueError("声段格式无效")
    cancelled = cancelled or Event()
    check(cancelled)
    pause = np.zeros(round(RATE * pauseMs / 1000), dtype=np.float32)
    chunks, cues, count = [], [], 0
    for part in segments:
        if not isinstance(part, dict) or not isinstance(part.get("text"), str):
            raise ValueError("正文无效")
        base = part.get("voice")
        if base not in VOICES:
            base = ROSTER["judgeVoice"]
        mood = part.get("emotion")
        selected = f"{base}_{mood}" if mood in VOICES[base] else base
        for sentence, caption in split_text(part["text"]):
            check(cancelled)
            key = (base, mood, sentence)
            samples = cache.get(key) if cache is not None else None
            if samples is None:
                try:
                    samples = render(model, sentence, selected)
                except Exception:
                    if selected == base:
                        raise
                    selected = base
                    samples = render(model, sentence, base)
                # 逐句匹配均方根响度，整轨再限制峰值。缓存只保留短句采样。
                samples = samples * (0.1 / np.sqrt(np.mean(samples ** 2)))
                if cache is not None and len(sentence) <= 16 and len(samples) <= RATE * 10:
                    cache[key] = samples
                    if len(cache) > 96:
                        cache.popitem(last=False)
            else:
                cache.move_to_end(key)
            if chunks:
                chunks.append(pause)
                count += len(pause)
            cues.append([count / RATE, caption])
            chunks.append(samples)
            count += len(samples)
    check(cancelled)
    audio = np.concatenate(chunks)
    audio *= 10 ** (-1.5 / 20) / np.max(np.abs(audio))
    write_audio(gameId, file, audio, cancelled, publishing or Lock())
    duration, elapsed = count / RATE, perf_counter() - start
    return dict(ok=True, cues=cues, duration=duration, sampleRate=RATE,
                genSec=elapsed, rtf=elapsed / duration)


def offline_snapshot():
    # 只核对推理文件，外置盘的离线缓存不含仓库说明等附属文件。
    if Path(MODEL).is_absolute() and Path(MODEL).is_dir():
        return Path(MODEL)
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
    secret = os.environ.pop("WEREWOLF_TTS_TOKEN", "")
    if not secret:
        raise RuntimeError("语音密钥未配置")
    jobs, cache = {}, OrderedDict()
    cancelled = OrderedDict()
    publishing = Lock()

    @web.middleware
    async def authorize(request, handler):
        if not compare_digest(request.headers.get("X-TTS-Token", "").encode(), secret.encode()):
            raise web.HTTPForbidden()
        return await handler(request)

    status = dict(ok=True, ready=False, model=MODEL, queueLength=0, device=None)

    async def warmup():
        nonlocal model
        model, device = await loop.run_in_executor(worker, load)
        status.update(ready=True, device=device)
        return status.copy()

    async def health(request):
        return web.json_response(status)

    async def generate(request):
        if request.content_type != "application/json":
            raise web.HTTPUnsupportedMediaType()
        try:
            data = await request.json()
            game = data.get("gameId")
            if not valid_game(game):
                raise ValueError()
            if request.path == "/cancel":
                with publishing:
                    cancelled[game] = True
                    if len(cancelled) > 256:
                        cancelled.popitem(last=False)
                    for flag in jobs.get(game, {}).values():
                        flag.set()
                await asyncio.gather(*jobs.get(game, {}), return_exceptions=True)
                return web.json_response(dict(ok=True))
            if game in cancelled:
                raise Cancelled()
            if not status["ready"]:
                raise web.HTTPServiceUnavailable()
            flag = Event()
            task = loop.run_in_executor(worker, lambda: synthesize(
                model, **data, cancelled=flag, cache=cache, publishing=publishing))
            jobs.setdefault(game, {})[task] = flag
            status["queueLength"] += 1

            def finished(future):
                status["queueLength"] -= 1
                del jobs[game][future]
                if not jobs[game]:
                    del jobs[game]
                future.exception()

            task.add_done_callback(finished)
            result = await asyncio.shield(task)
        except Cancelled:
            return web.json_response(dict(ok=False, error="本局已取消"), status=409)
        except (TypeError, ValueError, AttributeError, OSError):
            return web.json_response(dict(ok=False, error="合成参数或录音位置有误"), status=400)
        except web.HTTPException:
            raise
        except Exception as error:
            print("语音生成失败", type(error).__name__, flush=True)
            return web.json_response(dict(ok=False, error="语音生成失败"), status=500)
        return web.json_response(result)

    app = web.Application(middlewares=[authorize], client_max_size=2 * 1024 * 1024)
    app.add_routes([web.get("/health", health), web.post("/synthesize", generate), web.post("/cancel", generate)])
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
