"""盐湖之下的离线语音服务，模型加载和全部推理同驻一个工作线程。"""
import argparse
import asyncio
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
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

MODEL = os.environ.get("WEREWOLF_TTS_MODEL", "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-8bit")
RATE = 44100
SEAT_MAX_CPS, SEAT_TARGET_CPS = 4.5, 4.2
JUDGE_MAX_CPS, JUDGE_TARGET_CPS = 4.1, 3.85
ROSTER = json.loads((ROOT / "config/roster.json").read_text("utf8"))
VOICE_DIR = ROOT / "server/voices"
VOICES = {s["voice"] for s in ROSTER["seats"]} | {ROSTER["judgeVoice"]}
REFERENCES = {}
TAGS = set(ROSTER["tags"])
TAG = re.compile(r"\[[A-Za-z][\w -]*\]")
DIGITS = "零一二三四五六七八九"


def voice_manifest():
    items = json.loads((VOICE_DIR / "manifest.json").read_text("utf8"))
    expected = {ROSTER["judgeVoice"]: ("judge", "ref-judge.wav", "male")}
    expected.update({s["voice"]: ("seat", f'ref-{s["id"]}.wav', s["gender"]) for s in ROSTER["seats"]})
    if any(v.get("gender") not in ("male", "female") for v in items):
        raise ValueError("声纹性别无效")
    if len(items) != len(expected) or {v["id"]: (v["role"], v["file"], v["gender"]) for v in items} != expected:
        raise ValueError("声纹清单与席位配置不一致")
    return items


def load_references(directory=VOICE_DIR, convert=None, target_rate=RATE):
    """只在预热或重建完成时换入整组锚点，逐句推理不读盘。"""
    import numpy as np
    import soundfile as sf
    anchors = {}
    for item in voice_manifest():
        path = directory / item["file"]
        if not path.is_file():
            continue
        data, rate = sf.read(path, dtype="float32", always_2d=True)
        mono = data.mean(axis=1)
        if rate != target_rate:
            from scipy.signal import resample_poly
            mono = resample_poly(mono, target_rate, rate).astype(np.float32)
        if not mono.size or not np.isfinite(mono).all() or np.max(np.abs(mono)) < .001:
            raise ValueError("声纹锚点无效：" + item["id"])
        anchors[item["id"]] = dict(ref_audio=convert(mono) if convert else mono, ref_text=item["ref_text"])
    REFERENCES.clear()
    REFERENCES.update(anchors)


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
    widths = [len(TAG.sub("", raw)) for raw, _ in units]
    size = len(units)
    cost = [float("inf")] * size + [0]
    end = [0] * size
    for i in range(size - 1, -1, -1):
        length = 0
        for j in range(i, size):
            token = units[j][1]
            length += widths[j]
            if length > 65 and j > i:
                break
            penalty = 0 if j + 1 == size or token in "。！？!?…" else 22 if token in "，、：；,;" else 85
            if j + 1 < size and units[j + 1][1] in "。，、！？；：…!?,”」）":
                penalty += 200
            # 每次接缝本身也有成本。优先整句，在长句中平衡两端，避免只剩几个字。
            score = cost[j + 1] + penalty + 24 + (length - 49) ** 2 / 18 + 4 * max(0, 38 - length)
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


def compress_silence(samples, rate=RATE):
    """仅缩短内部断层。在静音两端各取半段换气，中间交叉淡化。"""
    import numpy as np
    if not len(samples):
        return samples
    level = np.abs(samples)
    quiet = level <= max(.001, level.max() * .01)
    edges = np.flatnonzero(np.diff(quiet, prepend=False, append=False)).reshape(-1, 2)
    keep, fade = round(rate * .24), max(1, round(rate * .015))
    chunks, offset = [], 0
    for start, end in edges[edges[:, 1] - edges[:, 0] > round(rate * .58)]:
        if start == 0 or end == len(samples):
            continue
        left = start + (keep - fade) // 2
        right = left + (end - start) - keep
        mix = np.linspace(0, 1, fade, dtype=np.float32)
        chunks.extend((samples[offset:left], samples[left:left+fade] * (1-mix) + samples[right:right+fade] * mix))
        offset = right + fade
    return np.concatenate([*chunks, samples[offset:]]) if chunks else samples


class InvalidSamples(RuntimeError):
    pass


def trimmed_samples(result, rate=RATE):
    import numpy as np
    if getattr(result, "sample_rate", rate) != rate:
        raise RuntimeError("模型采样率不匹配")
    samples = np.array(result.audio, dtype=np.float32).reshape(-1)
    if not samples.size or not np.isfinite(samples).all():
        raise InvalidSamples("语音采样无效")
    samples -= samples.mean()
    active = np.flatnonzero(np.abs(samples) > max(0.001, np.max(np.abs(samples)) * 0.01))
    if not active.size:
        raise InvalidSamples("模型仅返回静音")
    margin = round(rate * 0.06)
    return samples[max(0, active[0] - margin):active[-1] + 1 + margin]


def ffmpeg_bin():
    found = shutil.which("ffmpeg")
    if found:
        return found
    local = Path.home() / ".local/bin/ffmpeg"
    return str(local) if local.is_file() and os.access(local, os.X_OK) else None


def stretch_tempo(samples, tempo, rate=RATE):
    """保音高轻微调慢语速（基于 ffmpeg atempo 内存流），短词与无效系数直通原采样。"""
    import numpy as np
    if not (0.65 <= tempo < 0.995) or len(samples) < round(rate * .45):
        return samples
    exe = ffmpeg_bin()
    if not exe:
        return samples
    raw = np.ascontiguousarray(samples, dtype=np.float32)
    proc = subprocess.run(
        [exe, "-loglevel", "error", "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "pipe:0",
         "-filter:a", f"atempo={tempo:.4f}", "-f", "f32le", "-ar", str(rate), "-ac", "1", "pipe:1"],
        input=raw.tobytes(), capture_output=True, check=True,
    )
    out = np.frombuffer(proc.stdout, dtype=np.float32).copy()
    return out if out.size and np.isfinite(out).all() else samples


def adaptive_tempo(samples, count, voice, rate=RATE):
    """自适应上限稳速：语速已从容则原生直出，仅当偏快超过上限时保音高平缓回调。"""
    override = os.environ.get("WEREWOLF_TTS_TEMPO", "auto").strip()
    if re.fullmatch(r"(?:\d+(?:\.\d*)?|\.\d+)", override):
        tempo = float(override)
        if .65 <= tempo <= 1:
            return tempo
    if count < 6 or len(samples) < round(rate * .45):
        return 1.0
    cps = count * rate / len(samples)
    ceiling, target = ((JUDGE_MAX_CPS, JUDGE_TARGET_CPS)
                       if voice == ROSTER["judgeVoice"] else (SEAT_MAX_CPS, SEAT_TARGET_CPS))
    if cps <= ceiling:
        return 1.0
    return max(0.72, min(0.96, target / cps))


def is_qwen(model):
    config = getattr(model, "config", None)
    kind = getattr(model, "model_type", "") or (
        config.get("model_type") if isinstance(config, dict) else getattr(config, "model_type", ""))
    # mlx-audio 对 Ming 同时使用 bailingmm 和 ming_omni_tts 两个名字。
    return "qwen3" in (kind or MODEL).lower()


def render(model, text, voice, cancelled=None):
    rate = getattr(model, "sample_rate", RATE)
    identity = REFERENCES.get(voice) or {}
    if is_qwen(model):
        text = TAG.sub("", text).strip()
        params = dict(lang_code="chinese")
        if identity.get("ref_audio") is not None:
            params.update(ref_audio=identity["ref_audio"], ref_text=identity["ref_text"])
    else:
        params = dict(lang_code="zh", raw_text=True, trim_silence=False, **(identity or dict(voice=voice)))
    count = len(re.findall(r"\w", TAG.sub("", text)))
    if count == 0:
        import numpy as np
        # 历史录像中偶见仅含标点的空密谋，输出 0.4 秒自然停顿而非报错。
        return np.zeros(round(rate * .4), dtype=np.float32)
    best = None
    for attempt in range(2 if count >= 8 else 1):
        if attempt and cancelled is not None:
            check(cancelled)
        result = next(model.generate(text=text, **params))
        try:
            samples = compress_silence(trimmed_samples(result, rate), rate)
        except InvalidSamples:
            if count < 8 or attempt and best is None:
                raise
            continue
        if best is None or len(samples) > len(best):
            best = samples
        if len(best) / rate >= max(.35, count / 9.5):
            break
    if "ref_audio" in params:
        best = stretch_tempo(best, adaptive_tempo(best, count, voice, rate), rate)
    return best


class Cancelled(Exception):
    pass


def check(active):
    if active.is_set():
        raise Cancelled()


def valid_game(game):
    return isinstance(game, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,100}", game)


def write_audio(game, file, audio, cancelled, publishing, rate=RATE, staging=None):
    import soundfile as sf
    # 目录仅由裁判创建。逐层固定目录描述符，拒绝链接，录像删除后不能自行重建。
    root = os.environ.get("WEREWOLF_REPLAY_ROOT", ROOT / "replays")
    flags = os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW
    directory = os.open(root, flags)
    try:
        parts = [game, "audio"]
        if staging is not None:
            if not re.fullmatch(r"\.voice-[0-9a-f]{32}", staging):
                raise ValueError("配音暂存位置无效")
            parts.append(staging)
        for part in parts:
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
                sf.write(temp, audio, rate, format="WAV", subtype="PCM_16")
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
               pauseMs=220, cache=None, cancelled=None, publishing=None, staging=None):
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
    rate = getattr(model, "sample_rate", RATE)
    qwen = is_qwen(model)
    pause = np.zeros(round(rate * pauseMs / 1000), dtype=np.float32)
    chunks, cues, count = [], [], 0
    for part in segments:
        if not isinstance(part, dict) or not isinstance(part.get("text"), str):
            raise ValueError("正文无效")
        base = part.get("voice")
        if base not in VOICES:
            base = ROSTER["judgeVoice"]
        # 旧客户端仍可传 emotion，声线和短句缓存都只认固定身份。
        for sentence, caption in split_text(part["text"]):
            check(cancelled)
            key = (qwen, rate, base, sentence)
            samples = cache.get(key) if cache is not None else None
            if samples is None:
                samples = render(model, sentence, base, cancelled)
                # 逐句匹配均方根响度，整轨再限制峰值。缓存只保留短句采样。
                rms = float(np.sqrt(np.mean(samples ** 2)))
                if rms > 0:
                    samples = samples * (0.1 / rms)
                if cache is not None and len(sentence) <= 16 and len(samples) <= rate * 10:
                    cache[key] = samples
                    if len(cache) > 96:
                        cache.popitem(last=False)
            else:
                cache.move_to_end(key)
            if chunks:
                chunks.append(pause)
                count += len(pause)
            cues.append([count / rate, caption])
            chunks.append(samples)
            count += len(samples)
    check(cancelled)
    audio = np.concatenate(chunks)
    peak = float(np.max(np.abs(audio)))
    if peak > 0:
        audio *= 10 ** (-1.5 / 20) / peak
    write_audio(gameId, file, audio, cancelled, publishing or Lock(), rate, staging)
    duration, elapsed = count / rate, perf_counter() - start
    return dict(ok=True, cues=cues, duration=duration, sampleRate=rate, model=MODEL,
                genSec=elapsed, rtf=elapsed / duration)


def offline_snapshot():
    # 只核对推理文件，外置盘的离线缓存不含仓库说明等附属文件。
    if Path(MODEL).is_absolute() and Path(MODEL).is_dir():
        return Path(MODEL)
    from huggingface_hub import snapshot_download
    return Path(snapshot_download(MODEL, local_files_only=True,
                                  allow_patterns=["*.safetensors", "*.json", "*.txt",
                                                  "*/*.safetensors", "*/*.json"]))


def load():
    path = offline_snapshot()
    import mlx.core as mx
    from mlx_audio.tts.utils import load_model
    model = load_model(path)
    load_references(convert=mx.array, target_rate=getattr(model, "sample_rate", RATE))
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
        status.update(ready=True, device=device, sampleRate=getattr(model, "sample_rate", RATE))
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
            # 直播取消只封存原局的直接写入。补配必须由裁判另建随机暂存目录。
            if game in cancelled and data.get("staging") is None:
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
